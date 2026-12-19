import math
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo
from typing import Literal

import httpx
from fastapi import Depends, HTTPException, Query
from pydantic import BaseModel, Field

PRAYERS = {'Subuh': 'Fajr', 'Zuhur': 'Dhuhr', 'Asar': 'Asr', 'Magrib': 'Maghrib', 'Isya': 'Isha'}
# AlAdhan calculation methods (https://aladhan.com/calculation-methods). The client resolves
# the user's choice ("auto" = recommended for the location's timezone) to one of these ids.
CALC_METHODS = {
    0: 'Shia Ithna Ashari', 1: 'Univ. Islamic Sciences Karachi', 2: 'ISNA (North America)',
    3: 'Muslim World League', 4: 'Umm al-Qura, Makkah', 5: 'Egyptian General Authority',
    7: 'Univ. of Tehran', 8: 'Gulf Region', 9: 'Kuwait', 10: 'Qatar', 11: 'MUIS Singapore',
    12: 'UOIF France', 13: 'Diyanet Turkey', 14: 'Spiritual Admin. Russia',
    15: 'Moonsighting Committee', 16: 'Dubai', 17: 'JAKIM Malaysia', 18: 'Tunisia', 19: 'Algeria',
    20: 'Kemenag RI', 21: 'Morocco', 22: 'Lisbon', 23: 'Jordan Awqaf',
}
DEFAULT_METHOD = 20
# Check-ins may be filled in for this many past days (qadha / forgot to log).
BACKFILL_DAYS = 30
QURAN_AYAT_COUNTS = (
    7, 286, 200, 176, 120, 165, 206, 75, 129, 109, 123, 111, 43, 52, 99, 128, 111, 110, 98, 135,
    112, 78, 118, 64, 77, 227, 93, 88, 69, 60, 34, 30, 73, 54, 45, 83, 182, 88, 75, 85,
    54, 53, 89, 59, 37, 35, 38, 29, 18, 45, 60, 49, 62, 55, 78, 96, 29, 22, 24, 13,
    14, 11, 11, 18, 12, 12, 30, 52, 52, 44, 28, 28, 20, 56, 40, 31, 50, 40, 46, 42,
    29, 19, 36, 25, 22, 17, 19, 26, 30, 20, 15, 21, 11, 8, 8, 19, 5, 8, 8, 11,
    11, 8, 3, 9, 5, 4, 7, 3, 6, 3, 5, 4, 5, 6,
)


PrayerStatus = Literal['ontime', 'late', 'qadha']
DELAY_REASONS = ('kerja', 'tidur', 'lupa', 'perjalanan', 'gawai', 'lainnya')
UZUR_MODES = ('haid', 'nifas', 'safar', 'sakit')


class CheckIn(BaseModel):
    date: date
    prayer: Literal['Subuh', 'Zuhur', 'Asar', 'Magrib', 'Isya']
    completed: bool
    # Optional so older clients keep working: a missing status is stored as on time.
    status: PrayerStatus | None = None
    reason: Literal['kerja', 'tidur', 'lupa', 'perjalanan', 'gawai', 'lainnya'] | None = None


class UzurUpdate(BaseModel):
    # None ends the active period. Haid/nifas lift the prayer obligation; safar/sakit are
    # concessions (jamak/qashar, pray as able). All of them pause the blocker and protect the streak.
    mode: Literal['haid', 'nifas', 'safar', 'sakit'] | None = None


def excused_dates(periods: list[dict], today: date) -> set[str]:
    """Every date covered by an uzur period, open periods running through today."""
    days: set[str] = set()
    for period in periods:
        try:
            start = date.fromisoformat(period['start'])
            end = date.fromisoformat(period['end']) if period.get('end') else today
        except (KeyError, TypeError, ValueError):
            continue
        end = min(end, today)
        cursor = start
        # Bound the walk so a corrupt start date cannot loop for years.
        while cursor <= end and len(days) < 4000:
            days.add(cursor.isoformat())
            cursor += timedelta(days=1)
    return days


def repair_candidate(full: set[str], excused: set[str], today: date) -> str | None:
    """The one missed day (yesterday or the day before) whose repair reconnects a running streak."""
    for back in (1, 2):
        day = today - timedelta(days=back)
        key = day.isoformat()
        if key in full or key in excused:
            continue
        before = (day - timedelta(days=1)).isoformat()
        after_ok = all((day + timedelta(days=i)).isoformat() in full | excused for i in range(1, back))
        if (before in full or before in excused) and after_ok:
            return key
        return None
    return None


def streak_stats(full: set[str], excused: set[str], today: date) -> tuple[int, int]:
    """Current and best streak. Excused days neither add to nor break a streak."""
    # Today only counts once it is complete; an unfinished today never breaks the streak.
    cursor = today if today.isoformat() in full else today - timedelta(days=1)
    streak = 0
    while (today - cursor).days <= 5000:
        key = cursor.isoformat()
        if key in full:
            streak += 1
        elif key not in excused:
            break
        cursor -= timedelta(days=1)
    best = run = 0
    previous = None
    for day in sorted(full):
        d = date.fromisoformat(day)
        if previous is not None:
            gap = previous + timedelta(days=1)
            while gap < d and gap.isoformat() in excused:
                gap += timedelta(days=1)
            run = run + 1 if gap == d else 1
        else:
            run = 1
        best = max(best, run)
        previous = d
    return streak, best


def insight_first_day(joined_on: str | None, logged_days, today: date) -> date:
    """The day the user started with Azam: the stored join day, else their first log, else today.

    Days before it never count as missed, so a new account starts its 30-day picture at zero.
    """
    if joined_on:
        try:
            return min(date.fromisoformat(joined_on), today)
        except ValueError:
            pass
    first_log = min(logged_days, default=None)
    return min(date.fromisoformat(first_log), today) if first_log else today


def build_insights(rows: list[dict], first_day: date | None, excused: set[str], today: date, days: int = 30) -> dict:
    """Last-N-day picture: status mix, which prayer is missed most, and why prayers run late."""
    start = today - timedelta(days=days - 1)
    if first_day and first_day > start:
        start = first_day
    by_day: dict[str, dict[str, dict]] = {}
    for row in rows:
        if start.isoformat() <= row['date'] <= today.isoformat():
            by_day.setdefault(row['date'], {})[row['prayer']] = row
    counts = {'ontime': 0, 'late': 0, 'qadha': 0, 'missed': 0}
    missed_by_prayer = {name: 0 for name in PRAYERS}
    reasons: dict[str, int] = {}
    tracked_days = 0
    cursor = start
    # Today is still in progress, so only finished days count as missed.
    while cursor < today:
        key = cursor.isoformat()
        cursor += timedelta(days=1)
        if key in excused:
            continue
        tracked_days += 1
        logs = by_day.get(key, {})
        for name in PRAYERS:
            row = logs.get(name)
            if not row:
                counts['missed'] += 1
                missed_by_prayer[name] += 1
                continue
            counts[row.get('status') or 'ontime'] += 1
            if row.get('reason'):
                reasons[row['reason']] = reasons.get(row['reason'], 0) + 1
    for row in by_day.get(today.isoformat(), {}).values():
        counts[row.get('status') or 'ontime'] += 1
        if row.get('reason'):
            reasons[row['reason']] = reasons.get(row['reason'], 0) + 1
    return {'days': tracked_days, 'counts': counts, 'missed_by_prayer': missed_by_prayer,
            'reasons': dict(sorted(reasons.items(), key=lambda item: -item[1]))}


QURAN_TRANSLATIONS = {'en': 'en.sahih', 'ms': 'ms.basmeih', 'ar': 'ar.muyassar'}


class QuranBookmark(BaseModel):
    surah: int = Field(ge=1, le=114)
    verse: int = Field(ge=1, le=286)


def valid_quran_verse(surah: int, verse: int) -> bool:
    return 1 <= surah <= len(QURAN_AYAT_COUNTS) and 1 <= verse <= QURAN_AYAT_COUNTS[surah - 1]


def register_routes(router, db, http, current_user, Data, get_settings):
    async def cached(key, url, params=None):
        hit = await db.cache.find_one({'key': key}, {'_id': 0})
        if hit and hit['expires_at'].replace(tzinfo=timezone.utc) > datetime.now(timezone.utc):
            return hit['data']
        try:
            response = await http.get(url, params=params)
            response.raise_for_status()
            payload = response.json()
            if payload.get('code') != 200 or 'data' not in payload:
                raise ValueError('invalid payload')
        except (httpx.HTTPError, ValueError):
            raise HTTPException(503, 'Sumber data belum dapat dijangkau. Silakan coba lagi.')
        await db.cache.update_one({'key': key}, {'$set': {'data': payload['data'], 'expires_at': datetime.now(timezone.utc) + timedelta(days=7)}}, upsert=True)
        return payload['data']

    @router.get('/prayers', response_model=Data)
    async def prayers(latitude: float = Query(ge=-90, le=90), longitude: float = Query(ge=-180, le=180), day: date = Query(),
                      method: int | None = Query(None, ge=0, le=23), school: int = Query(0, ge=0, le=1)):
        # Older clients send no method: keep their Kemenag schedule unchanged.
        method = DEFAULT_METHOD if method is None or method not in CALC_METHODS else method
        if abs((day - date.today()).days) > 400:
            raise HTTPException(422, 'Tanggal di luar jangkauan jadwal.')
        # ~1 km precision changes prayer times by seconds, and keeps the public cache bounded.
        latitude, longitude = round(latitude, 2), round(longitude, 2)
        data = await cached(f'prayers:{day}:{latitude:.2f}:{longitude:.2f}:{method}:{school}',
                            f'https://api.aladhan.com/v1/timings/{day.strftime("%d-%m-%Y")}',
                            {'latitude': latitude, 'longitude': longitude, 'method': method, 'school': school})
        times = [{'name': name, 'time': data['timings'][key][:5]} for name, key in PRAYERS.items()]
        return Data(data={'prayers': times, 'sunrise': data['timings']['Sunrise'][:5],
                          'hijri': data['date']['hijri'], 'timezone': data['meta']['timezone'],
                          'method': f'{CALC_METHODS[method]} · AlAdhan', 'method_id': method,
                          'school': 'hanafi' if school == 1 else 'standard', 'date': day.isoformat()})

    async def with_translation(data, number, lang):
        """equran.id carries the Indonesian translation. For other app languages, swap in a published
        translation (Sahih International, Basmeih, Tafsir al-Muyassar). The field name stays `teksIndonesia`
        so every existing client keeps working; `translation` names the edition. Falls back to Indonesian."""
        edition = QURAN_TRANSLATIONS.get(lang or '')
        if not edition:
            return data
        try:
            other = await cached(f'quran-{number}-{edition}', f'https://api.alquran.cloud/v1/surah/{number}/{edition}')
            texts = {item['numberInSurah']: item['text'] for item in other.get('ayahs', [])}
        except (HTTPException, KeyError, TypeError, AttributeError):
            return data
        ayat = [{**item, 'teksIndonesia': texts.get(item['nomorAyat'], item['teksIndonesia'])} for item in data['ayat']]
        return {**data, 'ayat': ayat, 'translation': edition}

    @router.get('/quran', response_model=Data)
    async def quran():
        return Data(data=await cached('quran-list', 'https://equran.id/api/v2/surat'))

    @router.get('/quran/daily', response_model=Data)
    async def daily(day: date = Query(), lang: str | None = Query(None, max_length=5)):
        choices = [(94, 5), (93, 5), (2, 152), (13, 28), (94, 6), (2, 153), (20, 14), (65, 3), (39, 53), (2, 186), (29, 69), (3, 139), (12, 87), (2, 286), (57, 4), (50, 16), (73, 8), (17, 78), (11, 114), (62, 10), (2, 45), (103, 3), (8, 2), (33, 41)]
        surah, verse = choices[day.toordinal() % len(choices)]
        data = await with_translation(await cached(f'quran-{surah}', f'https://equran.id/api/v2/surat/{surah}'), surah, lang)
        item = next(item for item in data['ayat'] if item['nomorAyat'] == verse)
        return Data(data={**item, 'surah': data['namaLatin'], 'surah_ar': data.get('nama'), 'number': surah})

    @router.get('/quran/bookmarks', response_model=Data)
    async def quran_bookmarks(user=Depends(current_user)):
        bookmarks = await db.quran_bookmarks.find(
            {'user_id': user['user_id']},
            {'_id': 0, 'surah': 1, 'verse': 1, 'created_at': 1},
        ).sort('created_at', -1).to_list(500)
        return Data(data=bookmarks)

    @router.put('/quran/bookmarks', response_model=Data)
    async def add_quran_bookmark(body: QuranBookmark, user=Depends(current_user)):
        if not valid_quran_verse(body.surah, body.verse):
            raise HTTPException(422, 'Nomor ayat tidak valid untuk surah tersebut.')
        key = {'user_id': user['user_id'], 'surah': body.surah, 'verse': body.verse}
        await db.quran_bookmarks.update_one(
            key,
            {'$setOnInsert': {'created_at': datetime.now(timezone.utc).isoformat()}},
            upsert=True,
        )
        return Data(data={**key, 'created_at': (await db.quran_bookmarks.find_one(key, {'_id': 0}))['created_at']})

    @router.delete('/quran/bookmarks/{surah}/{verse}', response_model=Data)
    async def remove_quran_bookmark(surah: int, verse: int, user=Depends(current_user)):
        if not valid_quran_verse(surah, verse):
            raise HTTPException(422, 'Nomor ayat tidak valid untuk surah tersebut.')
        await db.quran_bookmarks.delete_one({'user_id': user['user_id'], 'surah': surah, 'verse': verse})
        return Data(data={'ok': True, 'surah': surah, 'verse': verse})

    @router.get('/quran/{number}', response_model=Data)
    async def surah(number: int, lang: str | None = Query(None, max_length=5)):
        if not 1 <= number <= 114:
            raise HTTPException(422, 'Nomor surah harus 1–114.')
        return Data(data=await with_translation(await cached(f'quran-{number}', f'https://equran.id/api/v2/surat/{number}'), number, lang))

    @router.get('/qibla', response_model=Data)
    async def qibla(latitude: float = Query(ge=-90, le=90), longitude: float = Query(ge=-180, le=180)):
        lat, lon, kaaba_lat, kaaba_lon = map(math.radians, [latitude, longitude, 21.422487, 39.826206])
        delta = kaaba_lon - lon
        bearing = (math.degrees(math.atan2(math.sin(delta), math.cos(lat) * math.tan(kaaba_lat) - math.sin(lat) * math.cos(delta))) + 360) % 360
        a = math.sin((kaaba_lat-lat)/2)**2 + math.cos(lat)*math.cos(kaaba_lat)*math.sin(delta/2)**2
        distance = 6371 * 2 * math.atan2(math.sqrt(a), math.sqrt(max(0, 1-a)))
        return Data(data={'bearing': round(bearing, 1), 'distance_km': round(distance)})

    @router.put('/checkins', response_model=Data)
    async def checkin(body: CheckIn, user=Depends(current_user)):
        settings = await get_settings(user)
        today = datetime.now(ZoneInfo(settings.timezone)).date()
        if body.date > today:
            raise HTTPException(422, 'Salat di masa depan belum dapat dicatat.')
        if body.date < today - timedelta(days=BACKFILL_DAYS):
            raise HTTPException(422, f'Salat hanya dapat dicatat hingga {BACKFILL_DAYS} hari ke belakang.')
        key = {'user_id': user['user_id'], 'date': body.date.isoformat(), 'prayer': body.prayer}
        if body.completed:
            status = body.status or 'ontime'
            # A reason only explains a delay, so an on-time log never keeps one.
            reason = body.reason if status != 'ontime' else None
            await db.logs.update_one(key, {'$set': {'completed_at': datetime.now(timezone.utc).isoformat(),
                                                    'status': status, 'reason': reason}}, upsert=True)
        else:
            await db.logs.delete_one(key)
        return Data(data={'ok': True, 'completed': body.completed, 'status': (body.status or 'ontime') if body.completed else None})

    async def uzur_periods(user_id: str) -> list[dict]:
        # Newest 500 (an open period is always among them), returned oldest-first.
        rows = await db.uzur.find({'user_id': user_id}, {'_id': 0}).sort([('start', -1), ('created_at', -1)]).to_list(length=500)
        return list(reversed(rows))

    def active_uzur(periods: list[dict]) -> dict | None:
        open_periods = [p for p in periods if not p.get('end')]
        return {'mode': open_periods[-1]['mode'], 'since': open_periods[-1]['start']} if open_periods else None

    @router.get('/uzur', response_model=Data)
    async def get_uzur(user=Depends(current_user)):
        periods = await uzur_periods(user['user_id'])
        return Data(data={'active': active_uzur(periods), 'periods': periods[-30:]})

    @router.put('/uzur', response_model=Data)
    async def set_uzur(body: UzurUpdate, user=Depends(current_user)):
        settings = await get_settings(user)
        today = datetime.now(ZoneInfo(settings.timezone)).date().isoformat()
        periods = await uzur_periods(user['user_id'])
        current = active_uzur(periods)
        if current and current['mode'] == body.mode:
            return Data(data={'active': current})
        if current:
            # Ending today keeps today protected; a period opened and closed the same day still covers it.
            await db.uzur.update_many({'user_id': user['user_id'], 'end': None}, {'$set': {'end': today}})
        if body.mode:
            await db.uzur.insert_one({'user_id': user['user_id'], 'mode': body.mode, 'start': today, 'end': None,
                                      'created_at': datetime.now(timezone.utc).isoformat()})
        periods = await uzur_periods(user['user_id'])
        return Data(data={'active': active_uzur(periods)})

    class StreakRepair(BaseModel):
        date: date

    @router.post('/streak/repair', response_model=Data)
    async def streak_repair(body: StreakRepair, user=Depends(current_user)):
        """Free once per calendar month: bridge one missed day so a long streak survives a bad day."""
        settings = await get_settings(user)
        today = datetime.now(ZoneInfo(settings.timezone)).date()
        month = today.isoformat()[:7]
        if await db.streak_repairs.find_one({'user_id': user['user_id'], 'month': month}):
            raise HTTPException(409, 'Pemulihan streak bulan ini sudah dipakai.')
        rows = await db.logs.aggregate([
            {'$match': {'user_id': user['user_id'], 'date': {'$gte': (today - timedelta(days=4)).isoformat()}}},
            {'$group': {'_id': '$date', 'prayers': {'$addToSet': '$prayer'}}},
        ]).to_list(length=10)
        full = {row['_id'] for row in rows if set(PRAYERS) <= set(row['prayers'])}
        periods = await uzur_periods(user['user_id'])
        previous = await db.streak_repairs.find({'user_id': user['user_id']}, {'_id': 0, 'date': 1}).to_list(length=200)
        excused = excused_dates(periods, today) | {row['date'] for row in previous}
        if repair_candidate(full, excused, today) != body.date.isoformat():
            raise HTTPException(422, 'Hari ini tidak dapat dipulihkan.')
        try:
            await db.streak_repairs.insert_one({'user_id': user['user_id'], 'date': body.date.isoformat(), 'month': month,
                                                'created_at': datetime.now(timezone.utc).isoformat()})
        except Exception:
            raise HTTPException(409, 'Pemulihan streak bulan ini sudah dipakai.')
        return Data(data={'ok': True, 'date': body.date.isoformat()})

    @router.get('/progress', response_model=Data)
    async def progress(month: str = Query(pattern=r'^\d{4}-\d{2}$'), user=Depends(current_user)):
        try:
            month_start = date.fromisoformat(f'{month}-01')
        except ValueError:
            raise HTTPException(422, 'Bulan tidak valid.')
        if not 2000 <= month_start.year <= 2100:
            raise HTTPException(422, 'Bulan tidak valid.')

        # Aggregate to one row per date instead of loading every log into the
        # API process. This keeps the response correct for long-lived accounts
        # and avoids the old 50,000-log truncation.
        day_rows = await db.logs.aggregate([
            {'$match': {'user_id': user['user_id']}},
            {'$group': {
                '_id': '$date',
                'prayers': {'$addToSet': '$prayer'},
                'count': {'$sum': 1},
            }},
            {'$project': {'_id': 0, 'date': '$_id', 'prayers': 1, 'count': 1}},
        ]).to_list(length=None)
        settings = await get_settings(user)
        today = datetime.now(ZoneInfo(settings.timezone)).date()
        periods = await uzur_periods(user['user_id'])
        repairs = await db.streak_repairs.find({'user_id': user['user_id']}, {'_id': 0, 'date': 1, 'month': 1}).sort('date', -1).to_list(length=200)
        excused = excused_dates(periods, today) | {row['date'] for row in repairs}
        first_day = insight_first_day(user.get('joined_on'), (row['date'] for row in day_rows), today)
        if not user.get('joined_on'):
            # Accounts made before joined_on existed get it on their first visit here: the first
            # logged day if there is one, otherwise today.
            await db.users.update_one({'user_id': user['user_id'], 'joined_on': {'$exists': False}},
                                      {'$set': {'joined_on': first_day.isoformat()}})
        # Status and reason only for the visible month and the 30-day insight window.
        month_end = (month_start.replace(day=28) + timedelta(days=4)).replace(day=1)
        recent_start = (today - timedelta(days=29)).isoformat()
        detail_rows = await db.logs.find(
            {'user_id': user['user_id'], '$or': [
                {'date': {'$gte': month_start.isoformat(), '$lt': month_end.isoformat()}},
                {'date': {'$gte': recent_start, '$lte': today.isoformat()}},
            ]},
            {'_id': 0, 'date': 1, 'prayer': 1, 'status': 1, 'reason': 1},
        ).to_list(length=1000)

        grouped = {}
        total = 0
        for row in day_rows:
            names = set(row.get('prayers') or [])
            grouped[row['date']] = [name for name in PRAYERS if name in names]
            total += int(row.get('count') or 0)

        full = {
            day for day, names in grouped.items()
            if set(names) == set(PRAYERS) and len(names) == len(PRAYERS)
        }
        streak, best = streak_stats(full, excused, today)
        levels = [{'name': 'Awan', 'days': 1, 'icon': 'cloud'}, {'name': 'Bintang', 'days': 7, 'icon': 'star'},
                  {'name': 'Purnama', 'days': 30, 'icon': 'moon'}, {'name': 'Syams', 'days': 100, 'icon': 'sunny'}]
        next_month = (month_start.replace(day=28) + timedelta(days=4)).replace(day=1)
        month_start_key = month_start.isoformat()
        next_month_key = next_month.isoformat()
        recent_start_key = (today - timedelta(days=6)).isoformat()
        statuses: dict[str, dict[str, dict]] = {}
        for row in detail_rows:
            if month_start_key <= row['date'] < next_month_key or recent_start_key <= row['date']:
                statuses.setdefault(row['date'], {})[row['prayer']] = {'status': row.get('status') or 'ontime', 'reason': row.get('reason')}
        return Data(data={'streak': streak, 'best': best, 'total': total, 'complete_days': len(full),
                          'today': grouped.get(today.isoformat(), []), 'date': today.isoformat(),
                          'recent': {d: p for d, p in grouped.items() if recent_start_key <= d <= today.isoformat()},
                          'calendar': {d: p for d, p in grouped.items() if month_start_key <= d < next_month_key},
                          'completed_dates': sorted(full),
                          'statuses': statuses,
                          # The client recomputes the streak offline, so it needs every excused day a streak can bridge.
                          'repair': {
                              'day': repair_candidate(full, excused, today),
                              'available': not any(row.get('month') == today.isoformat()[:7] for row in repairs),
                              'repaired': sorted(row['date'] for row in repairs if row['date'] >= (today - timedelta(days=60)).isoformat()),
                          },
                          'excused_dates': sorted(d for d in excused if month_start_key <= d < next_month_key or (today - timedelta(days=400)).isoformat() <= d),
                          'uzur': active_uzur(periods),
                          'insights': build_insights(detail_rows, first_day, excused, today),
                          'levels': [{**level, 'unlocked': best >= level['days']} for level in levels]})
