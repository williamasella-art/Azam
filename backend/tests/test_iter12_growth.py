"""Pure-logic tests for streak repair, Prayer Circle helpers and signed file URLs (no database)."""
import os
from datetime import date, datetime, timedelta, timezone

os.environ.setdefault('MONGO_URL', 'mongodb://127.0.0.1:1')
os.environ.setdefault('DB_NAME', 'azam_test')

import circles  # noqa: E402
import server  # noqa: E402
from worship import repair_candidate, streak_stats  # noqa: E402

TODAY = date(2026, 12, 14)


def days(*offsets):
    return {(TODAY - timedelta(days=o)).isoformat() for o in offsets}


def test_repair_bridges_yesterday_when_the_day_before_was_full():
    full = days(2, 3, 4, 5)
    assert repair_candidate(full, set(), TODAY) == (TODAY - timedelta(days=1)).isoformat()


def test_repair_bridges_the_day_before_yesterday_when_yesterday_was_full():
    full = days(1, 3, 4)
    assert repair_candidate(full, set(), TODAY) == (TODAY - timedelta(days=2)).isoformat()


def test_no_repair_for_two_missed_days_or_no_streak():
    assert repair_candidate(days(3, 4, 5), set(), TODAY) is None  # yesterday and the day before both missed
    assert repair_candidate(set(), set(), TODAY) is None
    assert repair_candidate(days(1, 2, 3), set(), TODAY) is None  # nothing to repair


def test_repaired_day_reconnects_the_streak():
    full = days(2, 3, 4, 5)
    before, _ = streak_stats(full, set(), TODAY)
    after, _ = streak_stats(full, {repair_candidate(full, set(), TODAY)}, TODAY)
    assert before == 0 and after == 4


def test_circle_code_and_names():
    code = circles.new_code()
    assert len(code) == 6 and all(ch in circles.CODE_ALPHABET for ch in code)
    assert circles.first_name('Ahmad Fauzi') == 'Ahmad'
    assert circles.first_name('') == 'Sahabat'
    assert circles.local_today('Not/AZone')  # falls back instead of raising


def test_file_signature_is_bound_to_owner_path_and_time():
    sig = server.sign_file('user_a', 'photos/a.jpg')
    assert server.file_sig_valid('user_a', 'photos/a.jpg', sig)
    assert not server.file_sig_valid('user_b', 'photos/a.jpg', sig)
    assert not server.file_sig_valid('user_a', 'photos/b.jpg', sig)
    assert not server.file_sig_valid('user_a', 'photos/a.jpg', 'garbage')
    old = server.sign_file('user_a', 'photos/a.jpg', now=datetime.now(timezone.utc) - timedelta(days=30))
    assert not server.file_sig_valid('user_a', 'photos/a.jpg', old)


def test_user_model_signs_photo():
    assert server.User(user_id='u', name='A', photo_path='p.jpg').photo_sig
    assert server.User(user_id='u', name='A').photo_sig is None


def test_new_settings_have_safe_defaults():
    s = server.Settings()
    assert s.blocker_emergency_skips == 2 and s.subuh_mode is False and s.subuh_offset == 10



def test_prayers_accepts_school_and_method_as_query_strings():
    """Query values arrive as strings: school=0/1 must validate (regression: Literal[0, 1] rejected "0")."""
    import pytest
    import requests
    base = (os.environ.get('EXPO_BACKEND_URL') or os.environ.get('EXPO_PUBLIC_BACKEND_URL') or '').rstrip('/')
    if not base:
        pytest.skip('EXPO_BACKEND_URL not configured')
    for school in ('0', '1'):
        r = requests.get(f'{base}/api/prayers?latitude=-6.2&longitude=106.8&day=2026-12-14&method=20&school={school}', timeout=30)
        assert r.status_code != 422, r.text
    assert requests.get(f'{base}/api/prayers?latitude=-6.2&longitude=106.8&day=2026-12-14&school=2', timeout=30).status_code == 422


def test_daily_verse_follows_app_language():
    import pytest
    import requests
    base = (os.environ.get('EXPO_BACKEND_URL') or os.environ.get('EXPO_PUBLIC_BACKEND_URL') or '').rstrip('/')
    if not base:
        pytest.skip('EXPO_BACKEND_URL not configured')
    texts = {}
    for lang in ('id', 'en', 'xx'):
        r = requests.get(f'{base}/api/quran/daily?day=2026-12-14&lang={lang}', timeout=60)
        assert r.status_code == 200, r.text
        texts[lang] = r.json()['data']['teksIndonesia']
    assert texts['en'] != texts['id']
    assert texts['xx'] == texts['id']  # unknown language keeps the Indonesian text
