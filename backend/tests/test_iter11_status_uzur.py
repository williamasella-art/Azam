"""Iteration 11: prayer status (on time / late / qadha) with delay reasons, uzur mode
(haid, nifas, safar, sakit) that protects the streak, 30-day insights and per-prayer
time offsets in settings.

The helper tests run offline. The API tests need EXPO_BACKEND_URL, like the other suites."""

from __future__ import annotations

import os
import sys
from datetime import date, timedelta
from pathlib import Path

import pytest
import requests

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from worship import build_insights, excused_dates, insight_first_day, streak_stats  # noqa: E402

TODAY = date(2026, 12, 13)


def _days(*offsets: int) -> set[str]:
    return {(TODAY - timedelta(days=o)).isoformat() for o in offsets}


def test_excused_dates_covers_open_and_closed_periods():
    periods = [
        {'mode': 'haid', 'start': '2026-12-01', 'end': '2026-12-03'},
        {'mode': 'safar', 'start': '2026-12-12', 'end': None},
    ]
    days = excused_dates(periods, TODAY)
    assert days == {'2026-12-01', '2026-12-02', '2026-12-03', '2026-12-12', '2026-12-13'}


def test_excused_dates_ignores_corrupt_rows():
    assert excused_dates([{'mode': 'sakit', 'start': 'nope'}, {'mode': 'sakit'}], TODAY) == set()


def test_streak_bridges_excused_days_without_counting_them():
    full = _days(1, 2, 6, 7)
    excused = _days(3, 4, 5)
    streak, best = streak_stats(full, excused, TODAY)
    assert streak == 4
    assert best == 4


def test_streak_still_breaks_on_a_plain_missed_day():
    full = _days(1, 2, 4, 5)
    streak, best = streak_stats(full, set(), TODAY)
    assert streak == 2
    assert best == 2


def test_unfinished_today_never_breaks_the_streak():
    full = _days(1, 2)
    assert streak_stats(full, set(), TODAY)[0] == 2
    assert streak_stats(full | _days(0), set(), TODAY)[0] == 3


def test_excused_today_keeps_yesterdays_streak():
    full = _days(1)
    assert streak_stats(full, _days(0), TODAY)[0] == 1


def test_insights_count_statuses_misses_and_reasons():
    yesterday = (TODAY - timedelta(days=1)).isoformat()
    rows = [
        {'date': yesterday, 'prayer': 'Subuh', 'status': 'late', 'reason': 'tidur'},
        {'date': yesterday, 'prayer': 'Zuhur', 'status': 'ontime'},
        {'date': yesterday, 'prayer': 'Asar'},
        {'date': yesterday, 'prayer': 'Magrib', 'status': 'qadha', 'reason': 'kerja'},
        {'date': TODAY.isoformat(), 'prayer': 'Subuh', 'status': 'late', 'reason': 'tidur'},
    ]
    result = build_insights(rows, TODAY - timedelta(days=1), set(), TODAY)
    assert result['days'] == 1
    assert result['counts'] == {'ontime': 2, 'late': 2, 'qadha': 1, 'missed': 1}
    assert result['missed_by_prayer']['Isya'] == 1
    assert result['missed_by_prayer']['Subuh'] == 0
    assert result['reasons'] == {'tidur': 2, 'kerja': 1}


def test_new_account_starts_its_insight_at_zero():
    # No logs yet: the window starts today, so nothing from before the install counts as missed.
    first = insight_first_day(None, [], TODAY)
    assert first == TODAY
    result = build_insights([], first, set(), TODAY)
    assert result['days'] == 0
    assert result['counts']['missed'] == 0


def test_insight_start_prefers_join_day_then_first_log():
    assert insight_first_day((TODAY - timedelta(days=3)).isoformat(), [(TODAY - timedelta(days=9)).isoformat()], TODAY) == TODAY - timedelta(days=3)
    assert insight_first_day(None, [(TODAY - timedelta(days=2)).isoformat(), (TODAY - timedelta(days=5)).isoformat()], TODAY) == TODAY - timedelta(days=5)
    assert insight_first_day('not-a-date', [], TODAY) == TODAY
    joined_two_days_ago = build_insights([], insight_first_day((TODAY - timedelta(days=2)).isoformat(), [], TODAY), set(), TODAY)
    assert joined_two_days_ago['counts']['missed'] == 10


def test_insights_skip_excused_days():
    yesterday = TODAY - timedelta(days=1)
    result = build_insights([], yesterday - timedelta(days=1), {yesterday.isoformat()}, TODAY)
    assert result['days'] == 1
    assert result['counts']['missed'] == 5


BASE_URL = (os.environ.get('EXPO_BACKEND_URL') or os.environ.get('EXPO_PUBLIC_BACKEND_URL') or '').rstrip('/')


@pytest.fixture
def auth_client() -> requests.Session:
    if not BASE_URL:
        pytest.skip('EXPO_BACKEND_URL not configured')
    s = requests.Session()
    s.headers.update({'Content-Type': 'application/json'})
    token = s.post(f'{BASE_URL}/api/auth/guest').json()['session_token']
    s.headers.update({'Authorization': f'Bearer {token}'})
    return s


def test_api_checkin_status_and_reason_round_trip(auth_client):
    today = auth_client.get(f'{BASE_URL}/api/progress', params={'month': '2000-01'}).json()['data']['date']
    r = auth_client.put(f'{BASE_URL}/api/checkins', json={'date': today, 'prayer': 'Subuh', 'completed': True, 'status': 'late', 'reason': 'tidur'})
    assert r.status_code == 200 and r.json()['data']['status'] == 'late'
    auth_client.put(f'{BASE_URL}/api/checkins', json={'date': today, 'prayer': 'Zuhur', 'completed': True, 'status': 'ontime', 'reason': 'kerja'})
    data = auth_client.get(f'{BASE_URL}/api/progress', params={'month': today[:7]}).json()['data']
    assert data['statuses'][today]['Subuh'] == {'status': 'late', 'reason': 'tidur'}
    # An on-time log never keeps a delay reason.
    assert data['statuses'][today]['Zuhur'] == {'status': 'ontime', 'reason': None}
    assert data['insights']['counts']['late'] == 1


def test_api_checkin_rejects_unknown_status(auth_client):
    today = auth_client.get(f'{BASE_URL}/api/progress', params={'month': '2000-01'}).json()['data']['date']
    r = auth_client.put(f'{BASE_URL}/api/checkins', json={'date': today, 'prayer': 'Subuh', 'completed': True, 'status': 'whenever'})
    assert r.status_code == 422


def test_api_uzur_start_switch_and_end(auth_client):
    assert auth_client.get(f'{BASE_URL}/api/uzur').json()['data']['active'] is None
    r = auth_client.put(f'{BASE_URL}/api/uzur', json={'mode': 'haid'})
    assert r.json()['data']['active']['mode'] == 'haid'
    r = auth_client.put(f'{BASE_URL}/api/uzur', json={'mode': 'safar'})
    assert r.json()['data']['active']['mode'] == 'safar'
    data = auth_client.get(f'{BASE_URL}/api/progress', params={'month': r.json()['data']['active']['since'][:7]}).json()['data']
    assert data['uzur']['mode'] == 'safar'
    assert data['date'] in data['excused_dates']
    r = auth_client.put(f'{BASE_URL}/api/uzur', json={'mode': None})
    assert r.json()['data']['active'] is None
    assert auth_client.put(f'{BASE_URL}/api/uzur', json={'mode': 'liburan'}).status_code == 422


def test_api_prayer_offsets_are_saved_and_bounded(auth_client):
    current = auth_client.get(f'{BASE_URL}/api/settings').json()
    body = {**current, 'prayer_offsets': {'Subuh': 2, 'Isya': -3}}
    r = auth_client.put(f'{BASE_URL}/api/settings', json=body)
    assert r.status_code == 200 and r.json()['prayer_offsets'] == {'Subuh': 2, 'Isya': -3}
    r = auth_client.put(f'{BASE_URL}/api/settings', json={**current, 'prayer_offsets': {'Subuh': 45}})
    assert r.status_code == 422
