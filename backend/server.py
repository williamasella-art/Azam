import hashlib
import hmac
import logging
import os
import re
import secrets
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Annotated, Any, Literal
from uuid import uuid4
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import httpx
from dotenv import load_dotenv
from fastapi import APIRouter, Body, Depends, FastAPI, File, Header, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from hijridate import Gregorian, Hijri
from motor.motor_asyncio import AsyncIOMotorClient
from bson import Binary
from pymongo.errors import DuplicateKeyError
from pydantic import BaseModel, Field, model_validator

logger = logging.getLogger('azam')

from firebase_auth import FirebaseAuthError, delete_firebase_user, verify_google_id_token
from billing import BillingService, ProEntitlement, authenticate_google_job, dev_tools_enabled, iso, review_access_code, utcnow

load_dotenv(Path(__file__).parent / '.env')
client = AsyncIOMotorClient(os.environ['MONGO_URL'])
db = client[os.environ['DB_NAME']]
http = httpx.AsyncClient(timeout=20, follow_redirects=True)
billing = BillingService(db, http)

# ---- Emergent managed push (SuprSend relay). Only the backend talks to the relay. ----
PUSH_BASE_URL = 'https://integrations.emergentagent.com'
push_http = httpx.AsyncClient(base_url=PUSH_BASE_URL, headers={'X-Push-Key': os.environ.get('EMERGENT_PUSH_KEY', 'placeholder')}, timeout=10.0)


async def send_push(recipients: list[str], data: dict, idempotency_key: str | None = None) -> None:
    if not recipients:
        return
    if 'title' not in data or 'message' not in data:
        raise ValueError('data must include title and message')
    payload: dict = {'recipients': recipients[:100], 'data': data}
    if idempotency_key:
        payload['$idempotency_key'] = idempotency_key
    resp = await push_http.post('/api/v1/push/trigger', json=payload)
    if resp.status_code == 401:
        raise HTTPException(500, 'EMERGENT_PUSH_KEY missing or invalid')
    if resp.status_code >= 500:
        raise HTTPException(502, 'Push provider unavailable')
    resp.raise_for_status()


@asynccontextmanager
async def lifespan(_app):
    await db.users.create_index('user_id', unique=True)
    await db.users.create_index('email', unique=True, sparse=True)
    await db.users.create_index('firebase_uid', unique=True, sparse=True)
    await db.sessions.create_index('session_token', unique=True)
    await db.sessions.create_index('expires_at', expireAfterSeconds=0)
    await db.logs.create_index([('user_id', 1), ('date', 1), ('prayer', 1)], unique=True)
    await db.cache.create_index('key', unique=True)
    await db.cache.create_index('expires_at', expireAfterSeconds=0)
    await db.alarms.create_index([('user_id', 1), ('id', 1)], unique=True)
    await db.photos.create_index([('user_id', 1), ('path', 1)], unique=True)
    await db.sunnah_logs.create_index([('user_id', 1), ('date', 1), ('key', 1)], unique=True)
    await db.quran_bookmarks.create_index([('user_id', 1), ('surah', 1), ('verse', 1)], unique=True)
    await db.quran_bookmarks.create_index([('user_id', 1), ('created_at', -1)])
    await db.streak_repairs.create_index([('user_id', 1), ('month', 1)], unique=True)
    await db.circles.create_index('code', unique=True)
    await db.circles.create_index('members')
    await db.circle_nudges.create_index([('circle', 1), ('from', 1), ('to', 1), ('date', 1)], unique=True)
    await billing.indexes()
    if os.environ.get('EMERGENT_LLM_KEY'):
        try:
            await run_in_threadpool(init_storage)
        except Exception as e:  # storage stays lazy-initialised on first upload
            print('object storage init deferred:', e)
    else:
        print('object storage key not configured; profile photos use MongoDB fallback')
    yield
    await http.aclose()
    await push_http.aclose()
    client.close()


app = FastAPI(title='Azam API', lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=['*'], allow_methods=['*'], allow_headers=['*'])


@app.exception_handler(RequestValidationError)
async def validation_error(_request, exc: RequestValidationError):
    first = exc.errors()[0] if exc.errors() else {}
    message = str(first.get('msg', 'Periksa isian Anda.')).replace('Value error, ', '')
    return JSONResponse(status_code=422, content={'detail': message})

router = APIRouter(prefix='/api')


class Data(BaseModel):
    data: Any


FILE_URL_SECRET = (os.environ.get('FILE_URL_SECRET') or hashlib.sha256(f"azam-files:{os.environ.get('MONGO_URL', '')}:{os.environ.get('DB_NAME', '')}".encode()).hexdigest()).encode()
FILE_SIG_DAYS = 7


def sign_file(user_id: str, path: str, now: datetime | None = None) -> str:
    """Short-lived capability for one stored file, so <img> URLs never carry the session token."""
    expires = int(((now or datetime.now(timezone.utc)) + timedelta(days=FILE_SIG_DAYS)).timestamp())
    mac = hmac.new(FILE_URL_SECRET, f'{user_id}|{path}|{expires}'.encode(), hashlib.sha256).hexdigest()[:32]
    return f'{expires}.{mac}'


def file_sig_valid(user_id: str, path: str, sig: str) -> bool:
    try:
        expires_raw, mac = sig.split('.', 1)
        expires = int(expires_raw)
    except (ValueError, AttributeError):
        return False
    if expires < datetime.now(timezone.utc).timestamp():
        return False
    expected = hmac.new(FILE_URL_SECRET, f'{user_id}|{path}|{expires}'.encode(), hashlib.sha256).hexdigest()[:32]
    return hmac.compare_digest(mac, expected)


class User(BaseModel):
    user_id: str
    name: str
    guest: bool = True
    email: str | None = None
    photo_path: str | None = None
    photo_sig: str | None = None

    @model_validator(mode='after')
    def _sign_photo(self):
        self.photo_sig = sign_file(self.user_id, self.photo_path) if self.photo_path else None
        return self


class Profile(BaseModel):
    name: str = Field(min_length=1, max_length=60)


class Session(BaseModel):
    session_token: str
    user: User


class Exchange(BaseModel):
    session_id: str = Field(min_length=1, max_length=2048)


class FirebaseLogin(BaseModel):
    id_token: str = Field(min_length=1, max_length=16_384)


class CustomApp(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    category: Literal['Sosmed', 'Game', 'Video', 'Belanja', 'Lainnya'] = 'Lainnya'
    package: str = Field(default='', max_length=120)


class Settings(BaseModel):
    city: str = Field(default='Jakarta', min_length=1, max_length=80)
    latitude: float = Field(default=-6.2088, ge=-90, le=90)
    longitude: float = Field(default=106.8456, ge=-180, le=180)
    timezone: str = Field(default='Asia/Jakarta', min_length=1, max_length=64)
    location_set: bool = False
    onboarded: bool = False
    dark: bool = False
    pro_preview: bool = False
    notifications: bool = False
    blocker_enabled: bool = False
    blocked_apps: list[str] = Field(default_factory=list, max_length=30)
    blocked_packages: list[str] = Field(default_factory=list, max_length=30)
    blocked_prayers: list[Literal['Subuh', 'Zuhur', 'Asar', 'Magrib', 'Isya']] = Field(default_factory=lambda: ['Subuh', 'Zuhur', 'Asar', 'Magrib', 'Isya'])
    alarm_enabled: bool = False
    alarm_time: str = Field(default='04:30', pattern=r'^([01]\d|2[0-3]):[0-5]\d$')
    alarm_phrase: str = Field(default='Alhamdulillah', min_length=1, max_length=80)
    translation: bool = True
    latin: bool = True
    custom_apps: list[CustomApp] = Field(default_factory=list, max_length=60)
    gender: Literal['', 'pria', 'wanita'] = ''
    reminder_minutes: Literal[5, 10, 15, 30] = 5
    ambient: str = Field(default='none', max_length=40)
    rain_volume: float = Field(default=0.5, ge=0, le=1)
    cat_volume: float = Field(default=0.5, ge=0, le=1)
    adhan_sound: bool = True
    hajj_done: list[str] = Field(default_factory=list, max_length=120)
    last_surah: int = Field(default=1, ge=1, le=114)
    last_verse: int = Field(default=1, ge=1, le=286)
    quran_qari_id: str = Field(default='05', min_length=1, max_length=20)
    quran_font_size: Literal['small', 'medium', 'large'] = 'medium'
    language: Literal['id', 'en', 'ms', 'ar'] = 'id'
    sunnah_reminders: list[Literal['tahajud', 'dhuha', 'witir', 'rawatib']] = Field(default_factory=list, max_length=4)
    sunnah_since: str | None = None
    # Home header shows the profile photo instead of the Azam logo (default: logo).
    home_photo: bool = False
    # Per-prayer manual correction in minutes (match the local mosque). Applied on the client.
    # Prayer time calculation: 'auto' = recommended for the location (resolved on the client).
    calc_method: Literal['auto', 'kemenag', 'jakim', 'muis', 'mwl', 'isna', 'egypt', 'umm_al_qura', 'karachi', 'diyanet',
                         'dubai', 'qatar', 'kuwait', 'gulf', 'tehran', 'france', 'russia', 'morocco', 'algeria', 'tunisia',
                         'jordan', 'lisbon', 'moonsighting', 'jafari'] = 'auto'
    # Asr shadow length: standard (Syafi'i, Maliki, Hanbali) or Hanafi; 'auto' = recommended for the location.
    asr_madhab: Literal['auto', 'standard', 'hanafi'] = 'auto'
    # Reminder controls (anti-spam): which prayers, an early heads-up, a follow-up if not yet
    # logged, the tone, and in-app sound effects.
    notif_prayers: list[Literal['Subuh', 'Zuhur', 'Asar', 'Magrib', 'Isya']] = Field(default_factory=lambda: ['Subuh', 'Zuhur', 'Asar', 'Magrib', 'Isya'])
    notif_before: Literal[0, 5, 10, 15, 20, 30] = 5
    # On by default: "Prayed X yet?" 30 min after the adhan if it is not logged. With the app open, its own
    # question at 20 min (AdhanPlayer) comes first and cancels this one, so it is never asked twice.
    notif_followup: Literal[0, 15, 30, 60] = 30
    # After Isya, one recap of the day's prayers not logged yet (qadha or forgot to log), so the streak is not lost unnoticed.
    notif_recap: bool = True
    notif_sound: Literal['soft', 'chime', 'dawn', 'system', 'silent', 'embun', 'senandung', 'teduh'] = 'soft'
    ui_sounds: bool = True
    # Emergency skips per day on the Android pause screen (0 = Strict Mode).
    blocker_emergency_skips: Literal[0, 1, 2, 3] = 2
    # Subuh Mode (Pro): a wake alarm that follows each day's Subuh time, then opens check-in.
    subuh_mode: bool = False
    subuh_offset: Literal[0, 10, 20, 30] = 10
    subuh_phrase: str = Field('', max_length=80)
    prayer_offsets: dict[Literal['Subuh', 'Zuhur', 'Asar', 'Magrib', 'Isya'], Annotated[int, Field(ge=-30, le=30)]] = Field(default_factory=dict)
    # Historical legacy trial start (UTC ISO): preserved, never client-activated or reset.
    pro_trial_started: str | None = None
    # Fasting mode: Ramadan is automatic; these are the opt-in sunnah fasts and reminder choices.
    fast_kinds: list[Literal['senin_kamis', 'ayyamul_bidh', 'arafah', 'asyura', 'syawal']] = Field(default_factory=list, max_length=5)
    fast_sahur: Literal[0, 15, 30, 45, 60] = 30
    fast_iftar: bool = True
    fast_niat: bool = True
    # Reels counter (Android): count short videos, stop at the limit; locking the app needs Pro on the device.
    reels_enabled: bool = True
    reels_limit: Literal[15, 20, 30, 50, 100] = 15
    # Pro: daily minutes in the chosen apps; once spent, the device locks them until midnight.
    time_limit_enabled: bool = False
    time_limit_minutes: Literal[15, 30, 45, 60, 90, 120] = 30
    # What happens when the minutes are spent: breaks that grow longer each time ('steps') or locked until tomorrow ('day').
    time_limit_mode: Literal['steps', 'day'] = 'steps'
    time_limit_apps: list[Literal['Instagram', 'TikTok', 'YouTube', 'Facebook', 'X']] = Field(
        default_factory=lambda: ['Instagram', 'TikTok', 'YouTube', 'Facebook'], max_length=5)
    # Any installed apps picked on the phone (Android package names); when empty the named apps above apply.
    time_limit_packages: list[Annotated[str, Field(pattern=r'^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$', max_length=120)]] = Field(
        default_factory=list, max_length=30)


SUNNAH_KEYS = ('tahajud', 'dhuha', 'witir', 'rawatib')


class SunnahCheckin(BaseModel):
    key: Literal['tahajud', 'dhuha', 'witir', 'rawatib']
    day: str = Field(pattern=r'^\d{4}-\d{2}-\d{2}$')
    # Optional for backwards compatibility. When omitted, the endpoint keeps
    # its original toggle behaviour; when supplied, retries are idempotent.
    done: bool | None = None


GUEST_SESSION = timedelta(days=90)


async def current_user(authorization: str | None = Header(default=None)):
    if not authorization or not authorization.startswith('Bearer '):
        raise HTTPException(401, 'Silakan masuk kembali.')
    session = await db.sessions.find_one({'session_token': authorization[7:]}, {'_id': 0})
    now = datetime.now(timezone.utc)
    expires = session['expires_at'].replace(tzinfo=timezone.utc) if session else now
    if not session or expires <= now:
        raise HTTPException(401, 'Sesi berakhir. Silakan masuk kembali.')
    user = await db.users.find_one({'user_id': session['user_id']}, {'_id': 0})
    if not user:
        raise HTTPException(401, 'Akun tidak ditemukan.')
    # A guest cannot sign back in, so its session slides while the app is used (one write per ~30 days of use).
    if user.get('guest') and expires - now < GUEST_SESSION - timedelta(days=30):
        await db.sessions.update_one({'session_token': authorization[7:]}, {'$set': {'expires_at': now + GUEST_SESSION}})
    return user


async def persisted_user(user=Depends(current_user)):
    """Profile identity changes require a recoverable Google-backed account."""
    if user.get('guest'):
        raise HTTPException(403, 'Hubungkan akun Google terlebih dahulu untuk mengubah profil.')
    return user


async def issue_session(user):
    token = secrets.token_urlsafe(40)
    await db.sessions.update_one({'session_token': token}, {'$set': {
        'user_id': user['user_id'], 'created_at': datetime.now(timezone.utc),
        'expires_at': datetime.now(timezone.utc) + (GUEST_SESSION if user.get('guest') else timedelta(days=7))
    }}, upsert=True)
    return Session(session_token=token, user=User(**user))


@router.get('/')
async def health():
    return {'status': 'ok', 'app': 'Azam'}


@router.post('/auth/guest', response_model=Session)
async def guest():
    user = {'user_id': f'user_{uuid4().hex}', 'name': 'Sahabat Azam', 'guest': True}
    await db.users.insert_one(user.copy())
    return await issue_session(user)


@router.post('/auth/firebase', response_model=Session)
async def firebase_login(body: FirebaseLogin):
    try:
        identity = verify_google_id_token(body.id_token)
    except FirebaseAuthError as exc:
        raise HTTPException(401, str(exc)) from exc

    existing = await db.users.find_one({'firebase_uid': identity['uid']}, {'_id': 0})
    if not existing:
        # Existing non-guest users were created by the former Google provider.
        # A verified Google email is enough to attach Firebase to that legacy
        # record without creating a duplicate account.
        existing = await db.users.find_one({'email': identity['email'], 'guest': False}, {'_id': 0})

    if existing:
        user_id = existing['user_id']
        await db.users.update_one({'user_id': user_id}, {'$set': {
            'firebase_uid': identity['uid'], 'auth_provider': 'google',
            'email': identity['email'], 'name': identity['name'], 'guest': False,
        }})
    else:
        user_id = f'user_{uuid4().hex}'
        try:
            await db.users.insert_one({
                'user_id': user_id, 'firebase_uid': identity['uid'],
                'auth_provider': 'google', 'email': identity['email'],
                'name': identity['name'], 'guest': False,
            })
        except DuplicateKeyError as exc:
            # A simultaneous login may have inserted the same email or UID.
            # Resolve it through the unique indexes instead of creating a second user.
            existing = await db.users.find_one({'$or': [
                {'firebase_uid': identity['uid']}, {'email': identity['email']}
            ]}, {'_id': 0})
            if not existing:
                raise HTTPException(503, 'Akun belum dapat disimpan. Silakan coba lagi.') from exc
            user_id = existing['user_id']
            await db.users.update_one({'user_id': user_id}, {'$set': {
                'firebase_uid': identity['uid'], 'auth_provider': 'google',
                'email': identity['email'], 'name': identity['name'], 'guest': False,
            }})

    user = await db.users.find_one({'user_id': user_id}, {'_id': 0})
    return await issue_session(user)


@router.post('/auth/firebase/link', response_model=Session)
async def link_firebase(body: FirebaseLogin, current=Depends(current_user)):
    if not current.get('guest'):
        raise HTTPException(409, 'Akun ini sudah terhubung dengan Google.')
    try:
        identity = verify_google_id_token(body.id_token)
    except FirebaseAuthError as exc:
        raise HTTPException(401, str(exc)) from exc

    by_uid = await db.users.find_one({'firebase_uid': identity['uid']}, {'_id': 0})
    if by_uid and by_uid['user_id'] != current['user_id']:
        raise HTTPException(409, 'Akun Google sudah terhubung ke pengguna lain.')
    by_email = await db.users.find_one({'email': identity['email']}, {'_id': 0})
    if by_email and by_email['user_id'] != current['user_id']:
        raise HTTPException(409, 'Email Google sudah digunakan akun lain.')

    await db.users.update_one({'user_id': current['user_id'], 'guest': True}, {'$set': {
        'firebase_uid': identity['uid'], 'auth_provider': 'google',
        'email': identity['email'], 'name': identity['name'], 'guest': False,
    }})
    user = await db.users.find_one({'user_id': current['user_id']}, {'_id': 0})
    if not user or user.get('guest'):
        raise HTTPException(409, 'Akun tamu tidak dapat ditautkan. Silakan coba lagi.')
    return await issue_session(user)


@router.post('/auth/session', response_model=Data)
async def deprecated_session(_body: Exchange):
    raise HTTPException(410, 'Metode login lama sudah tidak tersedia. Gunakan Login Google terbaru.')


@router.get('/auth/me', response_model=User)
async def me(user=Depends(current_user)):
    return User(**user)


@router.post('/auth/logout', response_model=Data)
async def logout(user=Depends(current_user), authorization: str = Header()):
    await db.sessions.delete_one({'session_token': authorization[7:]})
    return Data(data={'ok': True})


# Collections holding a user's own data, keyed by `user_id`. Deleted with the account.
USER_COLLECTIONS = ('settings', 'logs', 'uzur', 'sunnah_logs', 'alarms', 'quran_bookmarks', 'streak_repairs',
                    'photos', 'sedekah_donations', 'sessions')


async def delete_user_data(user_id: str) -> dict:
    """Erase an Azam account and everything tied to it (Play policy: in-app account deletion).

    Kept on purpose: Google Play subscription records (encrypted purchase token and its state). They hold no
    profile or prayer data, and keeping them lets a subscription that is still running in Google Play be
    restored to a new Azam account (verify() hands it over because its owner no longer exists).
    """
    user = await db.users.find_one({'user_id': user_id}, {'_id': 0}) or {}
    removed = {}
    for name in USER_COLLECTIONS:
        result = await db[name].delete_many({'user_id': user_id})
        removed[name] = result.deleted_count
    removed['sunnah_nudges'] = (await db.sunnah_nudges.delete_many({'_id': {'$regex': f'^{re.escape(user_id)}:'}})).deleted_count
    removed['circle_nudges'] = (await db.circle_nudges.delete_many({'$or': [{'from': user_id}, {'to': user_id}]})).deleted_count
    left = 0
    async for circle in db.circles.find({'members': user_id}, {'_id': 0, 'id': 1, 'owner': 1, 'members': 1}):
        rest = [member for member in circle['members'] if member != user_id]
        if rest:
            await db.circles.update_one({'id': circle['id']}, {'$pull': {'members': user_id},
                                                                '$set': {'owner': circle['owner'] if circle['owner'] != user_id else rest[0]}})
        else:
            await db.circles.delete_one({'id': circle['id']})
            await db.circle_nudges.delete_many({'circle': circle['id']})
        left += 1
    removed['circles_left'] = left
    removed['users'] = (await db.users.delete_one({'user_id': user_id})).deleted_count
    if user.get('firebase_uid'):
        removed['firebase'] = await run_in_threadpool(delete_firebase_user, user['firebase_uid'])
    return removed


@router.delete('/account', response_model=Data)
async def delete_account(user=Depends(current_user)):
    removed = await delete_user_data(user['user_id'])
    if removed.get('firebase') is False:
        logger.warning('Account deleted but its Firebase sign-in record could not be removed (check the runtime identity).')
    return Data(data={'ok': True})


# ---- Profile: display name + private photo storage (served only to its owner). ----
from storage import get_object, init_storage, put_object  # noqa: E402

IMAGE_TYPES = {'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic'}


@router.put('/profile', response_model=User)
async def update_profile(body: Profile, user=Depends(persisted_user)):
    await db.users.update_one({'user_id': user['user_id']}, {'$set': {'name': body.name.strip()}})
    return User(**{**user, 'name': body.name.strip()})


@router.post('/profile/photo', response_model=User)
async def upload_photo(file: UploadFile = File(...), user=Depends(persisted_user)):
    content_type = (file.content_type or '').split(';')[0].strip().lower()
    if content_type not in IMAGE_TYPES:
        raise HTTPException(422, 'Gunakan foto JPG, PNG, atau WEBP.')
    data = await file.read(6 * 1024 * 1024 + 1)
    if len(data) > 6 * 1024 * 1024:
        raise HTTPException(422, 'Ukuran foto maksimal 6 MB.')
    path = f'azam-app-blocker/uploads/{user["user_id"]}/{uuid4().hex}.{IMAGE_TYPES[content_type]}'
    result = None
    storage_error = None
    # Keep managed object storage when configured. Local/Vercel deployments that
    # do not have the integration key use MongoDB as a private, durable fallback.
    if os.environ.get('EMERGENT_LLM_KEY'):
        try:
            result = await run_in_threadpool(put_object, path, data, content_type)
        except Exception as e:  # requests.HTTPError or connection error
            storage_error = e
            status = getattr(getattr(e, 'response', None), 'status_code', None)
            if status == 402:
                raise HTTPException(402, 'Kuota penyimpanan habis.') from e

    photo_path = result['path'] if result else path
    photo_doc = {
        'user_id': user['user_id'], 'path': photo_path, 'content_type': content_type,
        'size': len(data), 'created_at': datetime.now(timezone.utc).isoformat(),
        'deleted_at': None, 'storage': 'managed' if result else 'mongo',
    }
    if not result:
        photo_doc['data'] = Binary(data)
    try:
        await db.photos.insert_one(photo_doc)
        await db.users.update_one({'user_id': user['user_id']}, {'$set': {'photo_path': photo_path}})
        # Older photos are no longer shown anywhere: keep the record, drop the bytes.
        await db.photos.update_many({'user_id': user['user_id'], 'path': {'$ne': photo_path}, 'deleted_at': None},
                                    {'$set': {'deleted_at': datetime.now(timezone.utc).isoformat()}, '$unset': {'data': ''}})
    except Exception as e:
        # Do not replace a working photo if neither storage backend could save
        # the new one. The existing profile remains untouched.
        raise HTTPException(503, 'Foto belum dapat diunggah. Coba lagi sebentar.') from (storage_error or e)
    return User(**{**user, 'photo_path': photo_path})


@router.delete('/profile/photo', response_model=User)
async def remove_photo(user=Depends(persisted_user)):
    await db.users.update_one({'user_id': user['user_id']}, {'$set': {'photo_path': None}})
    await db.photos.update_many({'user_id': user['user_id'], 'deleted_at': None}, {'$set': {'deleted_at': datetime.now(timezone.utc).isoformat()}, '$unset': {'data': ''}})
    return User(**{**user, 'photo_path': None})


@router.get('/files/{path:path}')
async def get_file(path: str, sig: str | None = None, token: str | None = None, authorization: str | None = Header(default=None)):
    """Serves a stored object: with a signed ?sig= (preferred), a Bearer header, or (old clients) ?token=."""
    if sig:
        owned = await db.photos.find_one({'path': path, 'deleted_at': None}, {'_id': 0})
        if not owned or not file_sig_valid(owned['user_id'], path, sig):
            raise HTTPException(404, 'Berkas tidak ditemukan.')
    else:
        user = await current_user(f'Bearer {token}' if token else authorization)
        owned = await db.photos.find_one({'user_id': user['user_id'], 'path': path, 'deleted_at': None}, {'_id': 0})
    if not owned:
        raise HTTPException(404, 'Berkas tidak ditemukan.')
    if owned.get('storage') == 'mongo':
        data = owned.get('data')
        if data is None:
            raise HTTPException(404, 'Berkas tidak ditemukan.')
        return Response(content=bytes(data), media_type=owned.get('content_type') or 'application/octet-stream', headers={'Cache-Control': 'private, max-age=3600'})
    try:
        content, content_type = await run_in_threadpool(get_object, path)
    except Exception:
        raise HTTPException(503, 'Berkas belum dapat dimuat.')
    return Response(content=content, media_type=content_type, headers={'Cache-Control': 'private, max-age=86400'})


async def stored_settings(user) -> Settings:
    """Settings as stored, without the billing lookup: enough for timezone/language and cheap on every check-in."""
    doc = await db.settings.find_one({'user_id': user['user_id']}, {'_id': 0})
    return Settings(**(doc or {}))


@router.get('/settings', response_model=Settings)
async def get_settings(user=Depends(current_user)):
    doc = await db.settings.find_one({'user_id': user['user_id']}, {'_id': 0})
    settings = Settings(**(doc or {}))
    entitlement = await billing.status(user, doc or {})
    settings.pro_preview = entitlement['active']
    return settings


@router.put('/settings', response_model=Settings)
async def save_settings(body: Settings, user=Depends(current_user)):
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
    try:
        ZoneInfo(body.timezone)
    except (ZoneInfoNotFoundError, ValueError):
        raise HTTPException(422, 'Zona waktu tidak valid.')
    # The trial start date is owned by the server: clients can neither set nor reset it.
    existing = await db.settings.find_one({'user_id': user['user_id']}, {'_id': 0})
    body.pro_trial_started = (existing or {}).get('pro_trial_started')
    # The new backend never starts legacy trials. A sales kill switch must not
    # reopen the old settings-based grant path; existing trial dates still finish.
    entitlement = await billing.status(user, {**(existing or {}), 'pro_trial_started': body.pro_trial_started})
    body.pro_preview = entitlement['active']
    await db.settings.update_one({'user_id': user['user_id']}, {'$set': body.model_dump()}, upsert=True)
    return body


class BillingPrepare(BaseModel):
    plan: Literal['monthly', 'semiannual', 'annual']


class BillingVerify(BaseModel):
    purchase_token: str = Field(min_length=1, max_length=8192)


@router.get('/pro/status', response_model=ProEntitlement)
async def pro_status(user=Depends(current_user)):
    return await billing.status(user)


@router.post('/dev/pro', response_model=ProEntitlement)
async def dev_pro(body: dict = Body(default_factory=dict), user=Depends(current_user)):
    """Local testing only: grant (or revoke) 30 days of Pro. 404 unless AZAM_DEV_TOOLS=1."""
    if not dev_tools_enabled():
        raise HTTPException(404, 'Not Found')
    until = iso(utcnow() + timedelta(days=30)) if body.get('enabled', True) else None
    await db.settings.update_one({'user_id': user['user_id']}, {'$set': {'dev_pro_until': until}}, upsert=True)
    return await billing.status(user)


REVIEW_ATTEMPTS: dict[str, list[datetime]] = {}


@router.post('/review-access', response_model=ProEntitlement)
async def review_access(body: dict = Body(default_factory=dict), user=Depends(current_user)):
    """Google Play app review: the server-only REVIEW_ACCESS_CODE unlocks Pro for 30 days. 404 while it is unset."""
    expected = review_access_code()
    if not expected:
        raise HTTPException(404, 'Not Found')
    now = utcnow()
    hour_ago = now - timedelta(hours=1)
    mine = [at for at in REVIEW_ATTEMPTS.get(user['user_id'], []) if at > hour_ago]
    everyone = [at for at in REVIEW_ATTEMPTS.get('*', []) if at > hour_ago]
    if len(mine) >= 5 or len(everyone) >= 100:
        raise HTTPException(429, 'Terlalu banyak percobaan. Coba lagi nanti.')
    given = str(body.get('code') or '').strip().upper()
    if not hmac.compare_digest(given.encode(), expected.upper().encode()):
        REVIEW_ATTEMPTS[user['user_id']] = mine + [now]
        REVIEW_ATTEMPTS['*'] = everyone + [now]
        raise HTTPException(403, 'Kode tidak cocok.')
    await db.settings.update_one({'user_id': user['user_id']}, {'$set': {'review_pro_until': iso(now + timedelta(days=30))}}, upsert=True)
    return await billing.status(user)


@router.post('/billing/prepare')
async def billing_prepare(body: BillingPrepare, user=Depends(current_user)):
    return await billing.prepare(user, body.plan)


@router.post('/billing/verify', response_model=ProEntitlement)
async def billing_verify(body: BillingVerify, user=Depends(current_user)):
    return await billing.verify(body.purchase_token, user)


@router.post('/billing/google-play/rtdn')
async def billing_rtdn(body: dict, authorization: str | None = Header(default=None)):
    await authenticate_google_job(authorization, 'PLAY_RTDN_AUDIENCE', 'PLAY_RTDN_SERVICE_ACCOUNT_EMAIL')
    try:
        return await billing.rtdn(body)
    except HTTPException as exc:
        if exc.status_code in (409, 503) or exc.status_code >= 500 or exc.status_code in (408, 425, 429):
            raise HTTPException(503, 'Pemrosesan pembayaran perlu diulang.') from exc
        # A permanently bad message (malformed, other package, token gone) will never succeed:
        # acknowledge it so Pub/Sub stops redelivering it for days.
        logger.warning('RTDN message ignored: %s', exc.status_code)
        return {'processed': False, 'ignored': True}


@router.post('/billing/reconcile')
async def billing_reconcile(authorization: str | None = Header(default=None)):
    await authenticate_google_job(authorization, 'PLAY_SCHEDULER_AUDIENCE', 'PLAY_SCHEDULER_SERVICE_ACCOUNT_EMAIL')
    return await billing.reconcile()


# ---- Alarms: date + time + label, once/daily/weekly, on/off, snooze. Soft-deleted, never destroyed. ----
class AlarmInput(BaseModel):
    label: str = Field(default='Bangun dzikir', min_length=1, max_length=60)
    time: str = Field(default='04:30', pattern=r'^([01]\d|2[0-3]):[0-5]\d$')
    repeat: Literal['once', 'daily', 'weekly'] = 'once'
    date: str | None = Field(default=None, pattern=r'^\d{4}-\d{2}-\d{2}$')
    weekdays: list[int] = Field(default_factory=list, max_length=7)
    enabled: bool = True
    phrase: str = Field(default='Alhamdulillah', min_length=1, max_length=80)
    snooze_minutes: Literal[5, 10, 15] = 5
    timezone: str = Field(default='Asia/Jakarta', min_length=1, max_length=64)

    @model_validator(mode='after')
    def check_schedule(self):
        if self.repeat == 'once':
            if not self.date:
                raise ValueError('Pilih tanggal untuk alarm sekali.')
            try:
                datetime.strptime(self.date, '%Y-%m-%d')
            except ValueError:
                raise ValueError('Tanggal tidak valid.')
        if self.repeat == 'weekly':
            self.weekdays = sorted({d for d in self.weekdays if 0 <= d <= 6})
            if not self.weekdays:
                raise ValueError('Pilih minimal satu hari untuk alarm mingguan.')
        return self


def validate_alarm_timezone_and_date(body: AlarmInput) -> None:
    """Validate device-local scheduling inputs at the API boundary.

    Existing documents are still readable through the model default. New or
    edited active one-time alarms, however, must not be scheduled in the past
    according to the timezone supplied by the device.
    """
    try:
        zone = ZoneInfo(body.timezone)
    except (ZoneInfoNotFoundError, ValueError):
        raise HTTPException(422, 'Timezone tidak valid. Gunakan nama timezone IANA, misalnya Asia/Jakarta.')
    if body.repeat == 'once' and body.enabled and body.date:
        if datetime.strptime(body.date, '%Y-%m-%d').date() < datetime.now(zone).date():
            raise HTTPException(422, 'Tanggal alarm sekali sudah lewat berdasarkan timezone perangkat.')


class AlarmCreateInput(AlarmInput):
    # Generated by the client for offline-created alarms. The server keeps it
    # as the alarm id so replaying the same POST cannot create a duplicate.
    client_id: str | None = Field(default=None, min_length=1, max_length=120)


class Alarm(AlarmInput):
    id: str
    created_at: str
    updated_at: str


# ---- Islamic calendar: upcoming observances computed with the Umm al-Qura calendar (hijridate). ----
ISLAMIC_EVENTS = [
    (1, 1, 'Tahun Baru Hijriah', 'Awal tahun baru Islam. Waktu bermuhasabah dan memperbarui niat.', 'moon-outline'),
    (1, 10, 'Hari Asyura', 'Puasa sunnah 9–10 Muharram menghapus dosa setahun yang lalu.', 'water-outline'),
    (3, 12, 'Maulid Nabi Muhammad ﷺ', 'Mengenang kelahiran Rasulullah ﷺ dengan salawat dan meneladani akhlaknya.', 'heart-outline'),
    (7, 27, 'Isra Mi’raj', 'Perjalanan malam Rasulullah ﷺ dan turunnya perintah salat lima waktu.', 'rocket-outline'),
    (8, 15, 'Nisfu Sya’ban', 'Malam pertengahan Sya’ban, perbanyak doa dan istighfar.', 'sparkles-outline'),
    (9, 1, 'Awal Ramadan', 'Bulan puasa dimulai. Marhaban ya Ramadan!', 'sunny-outline'),
    (9, 17, 'Nuzulul Qur’an', 'Peringatan turunnya Al-Qur’an. Perbanyak tilawah.', 'book-outline'),
    (9, 21, 'Sepuluh Malam Terakhir', 'Berburu Lailatul Qadar: iktikaf, qiyam, dan doa.', 'star-outline'),
    (10, 1, 'Idul Fitri', 'Hari raya kemenangan setelah sebulan berpuasa. Taqabbalallahu minna wa minkum.', 'gift-outline'),
    (12, 8, 'Hari Tarwiyah', 'Jemaah haji bergerak menuju Mina. Sunnah puasa bagi yang tidak berhaji.', 'walk-outline'),
    (12, 9, 'Hari Arafah', 'Puncak haji. Puasa Arafah menghapus dosa dua tahun.', 'flag-outline'),
    (12, 10, 'Idul Adha', 'Hari raya kurban, meneladani keikhlasan Nabi Ibrahim.', 'ribbon-outline'),
    (12, 11, 'Hari Tasyrik', 'Tiga hari (11–13 Dzulhijjah) penyembelihan kurban dan takbir.', 'flame-outline'),
]
HIJRI_MONTHS = ['Muharram', 'Safar', 'Rabiul Awal', 'Rabiul Akhir', 'Jumadil Awal', 'Jumadil Akhir', 'Rajab', 'Sya’ban', 'Ramadan', 'Syawal', 'Dzulkaidah', 'Dzulhijjah']


@router.get('/islamic-events', response_model=Data)
async def islamic_events(start: str | None = None, days: int = 400):
    """Upcoming observances from `start` (YYYY-MM-DD, default today) across the next `days` days."""
    try:
        origin = datetime.strptime(start, '%Y-%m-%d').date() if start else datetime.now(timezone.utc).date()
    except ValueError:
        raise HTTPException(422, 'Tanggal tidak valid.')
    if not 1940 <= origin.year <= 2075:  # range of the Umm al-Qura tables
        raise HTTPException(422, 'Tanggal di luar jangkauan kalender.')
    days = max(1, min(days, 800))
    hijri_year = Gregorian(origin.year, origin.month, origin.day).to_hijri().year
    events = []
    for year in (hijri_year - 1, hijri_year, hijri_year + 1):
        for month, day, name, description, icon in ISLAMIC_EVENTS:
            try:
                g = Hijri(year, month, day).to_gregorian()
            except (ValueError, OverflowError):
                continue
            g_date = date(g.year, g.month, g.day)
            offset = (g_date - origin).days
            if -1 <= offset <= days:
                events.append({'key': f'{year}-{month}-{day}', 'name': name, 'description': description, 'icon': icon, 'date': g_date.isoformat(),
                               'hijri': f'{day} {HIJRI_MONTHS[month - 1]} {year} H', 'days_until': offset})
    events.sort(key=lambda e: e['date'])
    return Data(data=events)


def alarm_query(user, alarm_id=None):
    query = {'user_id': user['user_id'], 'deleted_at': None}
    if alarm_id:
        query['id'] = alarm_id
    return query


@router.get('/alarms', response_model=Data)
async def list_alarms(user=Depends(current_user)):
    docs = await db.alarms.find(alarm_query(user), {'_id': 0, 'user_id': 0, 'deleted_at': 0}).sort('time', 1).to_list(50)
    return Data(data=[Alarm(**doc).model_dump() for doc in docs])


@router.post('/alarms', response_model=Alarm)
async def create_alarm(body: AlarmCreateInput, user=Depends(current_user)):
    validate_alarm_timezone_and_date(body)
    alarm_id = body.client_id or f'alarm_{uuid4().hex}'
    existing = await db.alarms.find_one({'user_id': user['user_id'], 'id': alarm_id, 'deleted_at': None}, {'_id': 0})
    if existing:
        return Alarm(**existing)
    if await db.alarms.count_documents(alarm_query(user)) >= 20:
        raise HTTPException(422, 'Maksimal 20 alarm. Hapus alarm lama terlebih dahulu.')
    now = datetime.now(timezone.utc).isoformat()
    alarm = Alarm(id=alarm_id, created_at=now, updated_at=now, **body.model_dump(exclude={'client_id'}))
    try:
        await db.alarms.insert_one({**alarm.model_dump(), 'user_id': user['user_id'], 'deleted_at': None})
    except DuplicateKeyError:
        raise HTTPException(410, 'Alarm ini sudah dihapus.')
    return alarm


@router.put('/alarms/{alarm_id}', response_model=Alarm)
async def update_alarm(alarm_id: str, body: AlarmInput, user=Depends(current_user)):
    validate_alarm_timezone_and_date(body)
    existing = await db.alarms.find_one(alarm_query(user, alarm_id), {'_id': 0})
    if not existing:
        raise HTTPException(404, 'Alarm tidak ditemukan.')
    alarm = Alarm(id=alarm_id, created_at=existing['created_at'], updated_at=datetime.now(timezone.utc).isoformat(), **body.model_dump(exclude={'client_id'}))
    await db.alarms.update_one(alarm_query(user, alarm_id), {'$set': alarm.model_dump()})
    return alarm


@router.delete('/alarms/{alarm_id}', response_model=Data)
async def delete_alarm(alarm_id: str, user=Depends(current_user)):
    result = await db.alarms.update_one(alarm_query(user, alarm_id), {'$set': {'deleted_at': datetime.now(timezone.utc).isoformat()}})
    if not result.matched_count:
        raise HTTPException(404, 'Alarm tidak ditemukan.')
    return Data(data={'ok': True})


# Import route registration after shared database and auth definitions.
from worship import register_routes  # noqa: E402
from circles import register_circle_routes  # noqa: E402
from sedekah import sedekah_router  # noqa: E402
register_routes(router, db, http, current_user, Data, stored_settings)
register_circle_routes(router, db, current_user, Data, send_push)
router.include_router(sedekah_router(db, current_user))


# ---- Push registration + smart sunnah nudges (missed Tahajud/Dhuha two days running). ----
class RegisterPushBody(BaseModel):
    # Ignored: the user always comes from the session (kept optional for older clients).
    user_id: str | None = Field(default=None, max_length=120)
    platform: Literal['android', 'ios', 'web']
    device_token: str = Field(min_length=1, max_length=4096)


@router.post('/register-push', status_code=201)
async def register_push(body: RegisterPushBody, user=Depends(current_user)):
    resp = await push_http.post('/api/v1/push/users/register', json={**body.model_dump(), 'user_id': user['user_id']})
    if resp.status_code == 401:
        raise HTTPException(500, 'EMERGENT_PUSH_KEY missing or invalid')
    if resp.status_code >= 500:
        raise HTTPException(502, 'Push provider unavailable')
    resp.raise_for_status()
    return {'status': 'registered'}


@router.put('/sunnah/checkin', response_model=Data)
async def sunnah_checkin(body: SunnahCheckin, user=Depends(current_user)):
    settings = await stored_settings(user)
    from zoneinfo import ZoneInfo
    today = datetime.now(ZoneInfo(settings.timezone)).date().isoformat()
    try:
        day = date.fromisoformat(body.day)
    except ValueError:
        raise HTTPException(422, 'Tanggal tidak valid.')
    if body.day > today:
        raise HTTPException(422, 'Belum bisa dicatat untuk hari mendatang.')
    if (date.fromisoformat(today) - day).days > 30:
        raise HTTPException(422, 'Hanya dapat dicatat hingga 30 hari ke belakang.')
    key = {'user_id': user['user_id'], 'date': body.day, 'key': body.key}
    existing = await db.sunnah_logs.find_one(key, {'_id': 0})
    if body.done is not None:
        if body.done and not existing:
            await db.sunnah_logs.update_one(key, {'$set': {'completed_at': datetime.now(timezone.utc).isoformat()}}, upsert=True)
        elif not body.done and existing:
            await db.sunnah_logs.delete_one(key)
        return Data(data={'done': body.done})
    if existing:
        await db.sunnah_logs.delete_one(key)
        return Data(data={'done': False})
    await db.sunnah_logs.update_one(key, {'$set': {'completed_at': datetime.now(timezone.utc).isoformat()}}, upsert=True)
    return Data(data={'done': True})


@router.get('/sunnah/status', response_model=Data)
async def sunnah_status(user=Depends(current_user)):
    from zoneinfo import ZoneInfo
    settings = await stored_settings(user)
    today = datetime.now(ZoneInfo(settings.timezone)).date()
    since = (today - timedelta(days=8)).isoformat()
    logs = await db.sunnah_logs.find({'user_id': user['user_id'], 'date': {'$gte': since}}, {'_id': 0}).to_list(200)
    by_day: dict = {}
    for log in logs:
        by_day.setdefault(log['date'], []).append(log['key'])
    return Data(data={'today': by_day.get(today.isoformat(), []), 'recent': by_day, 'date': today.isoformat()})


NUDGE_COPY = {
    'tahajud': {
        'id': ('Rindu sepertiga malam?', 'Dua malam terlewat. Malam ini, bangun sebentar untuk Tahajud — cukup dua rakaat.'),
        'en': ('Missing the last third of the night?', 'Two nights passed. Tonight, rise for a short Tahajjud — just two rak’ahs.'),
        'ms': ('Rindu sepertiga malam?', 'Dua malam terlepas. Malam ini, bangun sebentar untuk Tahajud — cukup dua rakaat.'),
        'ar': ('اشتقت إلى قيام الليل؟', 'مرّت ليلتان. الليلة، قم لتهجّد قصير — ركعتان تكفيان.'),
    },
    'dhuha': {
        'id': ('Pembuka rezeki menantimu', 'Dua pagi terlewat. Selipkan dua rakaat Dhuha hari ini, pembuka pintu rezeki.'),
        'en': ('An opener of provision awaits', 'Two mornings passed. Slip in two rak’ahs of Duha today — an opener of provision.'),
        'ms': ('Pembuka rezeki menanti', 'Dua pagi terlepas. Selitkan dua rakaat Dhuha hari ini, pembuka pintu rezeki.'),
        'ar': ('فاتحة الرزق تنتظرك', 'مرّ صباحان. صلِّ ركعتي الضحى اليوم — فاتحة للرزق.'),
    },
}


@router.post('/sunnah/nudge-check', response_model=Data)
async def sunnah_nudge_check(user=Depends(current_user)):
    """On app open: if Tahajud/Dhuha reminders are on but missed two days running, send one gentle push (deduped per day)."""
    from zoneinfo import ZoneInfo
    settings = await get_settings(user)
    if not settings.pro_preview:
        return Data(data={'nudged': []})
    lang = settings.language if settings.language in ('id', 'en', 'ms', 'ar') else 'id'
    reminders = set(settings.sunnah_reminders or [])
    today = datetime.now(ZoneInfo(settings.timezone)).date()
    d1, d2 = (today - timedelta(days=1)).isoformat(), (today - timedelta(days=2)).isoformat()
    # Not during uzur (haid/nifas/sick/travel), and not before the reminders were switched on.
    from worship import excused_dates
    recent_uzur = await db.uzur.find({'user_id': user['user_id'], '$or': [{'end': None}, {'end': {'$exists': False}}, {'end': {'$gte': d2}}]}, {'_id': 0}).to_list(length=20)
    if {d1, d2, today.isoformat()} & excused_dates(recent_uzur, today):
        return Data(data={'nudged': []})
    if settings.sunnah_since and settings.sunnah_since[:10] > d2:
        return Data(data={'nudged': []})
    logged = {(log['date'], log['key']) for log in await db.sunnah_logs.find({'user_id': user['user_id'], 'date': {'$in': [d1, d2]}}, {'_id': 0}).to_list(50)}
    sent = []
    for key in ('tahajud', 'dhuha'):
        if key not in reminders:
            continue
        if (d1, key) in logged or (d2, key) in logged:
            continue  # kept it up at least once in the last two days
        nudge_id = f'{user["user_id"]}:{today.isoformat()}:{key}'
        if await db.sunnah_nudges.find_one({'_id': nudge_id}):
            continue
        title, message = NUDGE_COPY[key][lang]
        try:
            await send_push([user['user_id']], {'title': title, 'message': message, 'action_url': '/sunnah'}, idempotency_key=nudge_id)
            await db.sunnah_nudges.insert_one({'_id': nudge_id, 'created_at': datetime.now(timezone.utc).isoformat()})
            sent.append(key)
        except Exception as e:  # push failure must never block app open
            print('sunnah nudge push failed (non-blocking):', e)
    return Data(data={'nudged': sent})


app.include_router(router)
