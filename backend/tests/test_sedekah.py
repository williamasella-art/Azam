"""Sedekah Jumat: weekly pool, "coming soon" in production, test donations and Friday give-out (fake Mongo, no network)."""
from __future__ import annotations

from copy import deepcopy
from datetime import datetime, timedelta, timezone
import os
from pathlib import Path
import sys
from types import SimpleNamespace

from fastapi import APIRouter, FastAPI, Header
from fastapi.exceptions import RequestValidationError
from fastapi.testclient import TestClient
from pymongo.errors import DuplicateKeyError
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ.setdefault('MONGO_URL', 'mongodb://127.0.0.1:1')
os.environ.setdefault('DB_NAME', 'azam_test')
import sedekah  # noqa: E402
import server  # noqa: E402

# Saturday 19 Dec 2026, 10:00 in Jakarta (UTC+7).
SATURDAY = datetime(2026, 12, 19, 3, 0, tzinfo=timezone.utc)
FLAGS = ('AZAM_SEDEKAH_TEST_PAYMENTS', 'AZAM_DEV_TOOLS', 'AZAM_SEDEKAH_PAYMENTS_LIVE')


def matches(row, query):
    for key, expected in query.items():
        actual = row.get(key)
        if isinstance(expected, dict):
            for operation, value in expected.items():
                if operation == '$lte' and (actual is None or actual > value):
                    return False
                if operation == '$ne' and actual == value:
                    return False
        elif actual != expected:  # like Mongo, None also matches a missing field
            return False
    return True


class Cursor:
    def __init__(self, rows):
        self.rows = deepcopy(rows)

    def sort(self, key, direction):
        self.rows.sort(key=lambda row: row.get(key), reverse=direction == -1)
        return self

    async def to_list(self, limit):
        return self.rows[:limit]


class Collection:
    def __init__(self):
        self.rows = []

    async def create_index(self, *args, **kwargs):
        return None

    async def find_one(self, query, *args):
        return next((deepcopy(row) for row in self.rows if matches(row, query)), None)

    def find(self, query, *args):
        return Cursor([row for row in self.rows if matches(row, query)])

    async def count_documents(self, query):
        return sum(1 for row in self.rows if matches(row, query))

    async def insert_one(self, doc):
        if isinstance(doc.get('client_id'), str) and any(
                row.get('user_id') == doc['user_id'] and row.get('client_id') == doc['client_id'] for row in self.rows):
            raise DuplicateKeyError('duplicate client_id')
        self.rows.append(deepcopy(doc))

    @staticmethod
    def apply(row, update):
        row.update(deepcopy(update.get('$set', {})))
        for key, value in update.get('$inc', {}).items():
            row[key] = row.get(key, 0) + value

    async def update_one(self, query, update, upsert=False):
        row = next((row for row in self.rows if matches(row, query)), None)
        matched = row is not None
        if row is None and upsert:
            row = {key: value for key, value in query.items() if not isinstance(value, dict)}
            row.update(deepcopy(update.get('$setOnInsert', {})))
            self.rows.append(row)
        if row is not None:
            self.apply(row, update)
        return SimpleNamespace(matched_count=int(matched), modified_count=int(row is not None))

    async def update_many(self, query, update):
        rows = [row for row in self.rows if matches(row, query)]
        for row in rows:
            self.apply(row, update)
        return SimpleNamespace(matched_count=len(rows), modified_count=len(rows))


@pytest.fixture
def clock(monkeypatch):
    now = {'value': SATURDAY}
    monkeypatch.setattr(sedekah, 'utcnow', lambda: now['value'])
    return now


@pytest.fixture
def env(monkeypatch):
    for name in FLAGS:
        monkeypatch.delenv(name, raising=False)
    return monkeypatch


@pytest.fixture
def client(clock, env):
    async def user(x_user: str = Header(default='alice')):
        return {'user_id': x_user, 'name': x_user.title(), 'guest': False}

    db = SimpleNamespace(sedekah_weeks=Collection(), sedekah_donations=Collection())
    api = APIRouter(prefix='/api')
    api.include_router(sedekah.sedekah_router(db, user))
    app = FastAPI()
    app.add_exception_handler(RequestValidationError, server.validation_error)
    app.include_router(api)
    return TestClient(app)


def give(client, amount, user='alice', **extra):
    return client.post('/api/sedekah/donate', json={'amount': amount, **extra}, headers={'X-User': user})


def test_pool_is_the_next_friday_in_jakarta():
    assert sedekah.pool_friday(SATURDAY.date()) == '2026-12-25'
    assert sedekah.pool_friday(datetime(2026, 12, 24).date()) == '2026-12-25'  # Thursday
    assert sedekah.pool_friday(datetime(2026, 12, 25).date()) == '2027-01-01'  # a Friday gives to the next week
    thursday_2359 = datetime(2026, 12, 24, 16, 59, tzinfo=timezone.utc)  # 23:59 WIB
    friday_0000 = datetime(2026, 12, 24, 17, 0, tzinfo=timezone.utc)  # 00:00 WIB
    assert sedekah.pool_friday(sedekah.pool_today(thursday_2359)) == '2026-12-25'
    assert sedekah.pool_friday(sedekah.pool_today(friday_0000)) == '2027-01-01'


def test_server_registers_the_routes():
    paths = {route.path for route in server.app.routes}
    assert {'/api/sedekah', '/api/sedekah/donate', '/api/dev/sedekah/give-now'} <= paths


def test_production_is_coming_soon_and_collects_nothing(client):
    state = client.get('/api/sedekah').json()
    assert state == {'payments_live': False, 'test_mode': False, 'week': {'friday': '2026-12-25', 'total': 0, 'donors': 0},
                     'mine': [], 'last_given': None}
    response = give(client, 10_000)
    assert response.status_code == 503 and response.json()['detail'] == 'Sedekah Jumat segera hadir.'
    assert client.post('/api/dev/sedekah/give-now').status_code == 404
    assert client.get('/api/sedekah').json()['week']['total'] == 0


def test_live_switch_alone_cannot_take_money_without_a_gateway(client, env):
    env.setenv('AZAM_SEDEKAH_PAYMENTS_LIVE', '1')
    assert client.get('/api/sedekah').json()['payments_live'] is False
    assert give(client, 10_000).status_code == 503


@pytest.mark.parametrize('flag', ['AZAM_SEDEKAH_TEST_PAYMENTS', 'AZAM_DEV_TOOLS'])
def test_test_mode_records_donations_into_the_weekly_pool(client, env, clock, flag):
    env.setenv(flag, '1')
    first = give(client, 10_000)
    assert first.status_code == 200, first.text
    assert first.json()['donation']['test'] is True and first.json()['donation']['friday'] == '2026-12-25'
    clock['value'] = SATURDAY + timedelta(hours=1)
    assert give(client, 25_000).status_code == 200
    assert give(client, 50_000, user='bob').status_code == 200
    state = client.get('/api/sedekah').json()
    assert state['test_mode'] is True and state['payments_live'] is False
    assert state['week'] == {'friday': '2026-12-25', 'total': 85_000, 'donors': 2}
    assert [d['amount'] for d in state['mine']] == [25_000, 10_000]
    assert all(d['test'] for d in state['mine']) and set(state['mine'][0]) == {'id', 'amount', 'created_at', 'friday', 'test'}
    bob = client.get('/api/sedekah', headers={'X-User': 'bob'}).json()
    assert [d['amount'] for d in bob['mine']] == [50_000]


def test_history_is_newest_first_and_capped_at_ten(client, env, clock):
    env.setenv('AZAM_SEDEKAH_TEST_PAYMENTS', '1')
    for n in range(12):
        clock['value'] = SATURDAY + timedelta(minutes=n)
        assert give(client, 5_000 + n).status_code == 200
    mine = client.get('/api/sedekah').json()['mine']
    assert len(mine) == 10 and mine[0]['amount'] == 5_011 and mine[-1]['amount'] == 5_002


def test_amount_limits_are_explained_in_indonesian(client, env):
    env.setenv('AZAM_SEDEKAH_TEST_PAYMENTS', '1')
    low, high = give(client, 4_999), give(client, 10_000_001)
    assert low.status_code == 422 and low.json()['detail'] == 'Minimal sedekah Rp5.000.'
    assert high.status_code == 422 and 'Maksimal' in high.json()['detail']
    assert give(client, 5_000).status_code == 200 and give(client, 10_000_000).status_code == 200


def test_a_retried_attempt_counts_once(client, env):
    env.setenv('AZAM_SEDEKAH_TEST_PAYMENTS', '1')
    one = give(client, 20_000, client_id='attempt-1').json()['donation']
    again = give(client, 20_000, client_id='attempt-1').json()['donation']
    assert one['id'] == again['id']
    assert client.get('/api/sedekah').json()['week'] == {'friday': '2026-12-25', 'total': 20_000, 'donors': 1}


def test_the_week_is_given_out_on_friday(client, env, clock):
    env.setenv('AZAM_SEDEKAH_TEST_PAYMENTS', '1')
    give(client, 30_000)
    give(client, 20_000, user='bob')
    clock['value'] = datetime(2026, 12, 24, 16, 59, tzinfo=timezone.utc)  # Thursday 23:59 WIB: still open
    assert client.get('/api/sedekah').json()['last_given'] is None
    clock['value'] = datetime(2026, 12, 25, 1, 0, tzinfo=timezone.utc)  # Friday 08:00 WIB
    state = client.get('/api/sedekah').json()
    assert state['last_given'] == {'friday': '2026-12-25', 'total': 50_000, 'donors': 2, 'given_at': clock['value'].isoformat()}
    assert state['week'] == {'friday': '2027-01-01', 'total': 0, 'donors': 0}
    # A Friday donation already belongs to next week.
    assert give(client, 10_000).json()['donation']['friday'] == '2027-01-01'


def test_dev_give_now_closes_this_week_and_opens_the_next(client, env):
    env.setenv('AZAM_DEV_TOOLS', '1')
    give(client, 15_000)
    closed = client.post('/api/dev/sedekah/give-now').json()
    assert closed['closed'] is True
    assert closed['last_given']['friday'] == '2026-12-25' and closed['last_given']['total'] == 15_000
    assert closed['week'] == {'friday': '2027-01-01', 'total': 0, 'donors': 0}
    assert give(client, 5_000).json()['donation']['friday'] == '2027-01-01'
    assert client.post('/api/dev/sedekah/give-now').json()['last_given']['friday'] == '2027-01-01'
