"""Account deletion (Google Play requires it in the app): everything tied to the user goes, nothing else."""
from __future__ import annotations

import asyncio
import os

os.environ.setdefault('MONGO_URL', 'mongodb://127.0.0.1:1')
os.environ.setdefault('DB_NAME', 'azam_test')

from mongomock_motor import AsyncMongoMockClient
import pytest

import server


@pytest.fixture
def db(monkeypatch):
    database = AsyncMongoMockClient()['azam_delete_test']
    monkeypatch.setattr(server, 'db', database)
    monkeypatch.setattr(server.billing, 'db', database)
    monkeypatch.setattr(server, 'delete_firebase_user', lambda uid: uid == 'fb-alice')
    return database


async def seed(db):
    for uid, extra in (('alice', {'firebase_uid': 'fb-alice', 'email': 'alice@example.com'}), ('bob', {})):
        await db.users.insert_one({'user_id': uid, 'name': uid.title(), 'guest': not extra, **extra})
        await db.settings.insert_one({'user_id': uid, 'latitude': -6.2, 'longitude': 106.8, 'blocked_packages': ['com.x']})
        await db.logs.insert_one({'user_id': uid, 'date': '2026-12-20', 'prayer': 'fajr'})
        await db.uzur.insert_one({'user_id': uid, 'mode': 'haid', 'start': '2026-12-01', 'end': None})
        await db.sunnah_logs.insert_one({'user_id': uid, 'date': '2026-12-20'})
        await db.alarms.insert_one({'user_id': uid, 'id': f'a-{uid}', 'deleted_at': None})
        await db.quran_bookmarks.insert_one({'user_id': uid, 'surah': 1, 'verse': 1})
        await db.streak_repairs.insert_one({'user_id': uid, 'month': '2026-12'})
        await db.photos.insert_one({'user_id': uid, 'path': f'p/{uid}.jpg', 'deleted_at': None})
        await db.sedekah_donations.insert_one({'user_id': uid, 'friday': '2026-12-18'})
        await db.sessions.insert_one({'user_id': uid, 'session_token': f't-{uid}'})
        await db.sessions.insert_one({'user_id': uid, 'session_token': f't2-{uid}'})
        await db.sunnah_nudges.insert_one({'_id': f'{uid}:2026-12-20:tahajud'})
        await db.play_subscriptions.insert_one({'user_id': uid, 'token_hash': f'h-{uid}', 'state': 'SUBSCRIPTION_STATE_ACTIVE'})
    # alice owns a circle with bob, and is alone in another one.
    await db.circles.insert_one({'id': 'c1', 'owner': 'alice', 'members': ['alice', 'bob']})
    await db.circles.insert_one({'id': 'c2', 'owner': 'alice', 'members': ['alice']})
    await db.circle_nudges.insert_many([{'circle': 'c1', 'from': 'alice', 'to': 'bob'}, {'circle': 'c1', 'from': 'bob', 'to': 'alice'},
                                         {'circle': 'c2', 'from': 'x', 'to': 'y'}, {'circle': 'c9', 'from': 'bob', 'to': 'carol'}])


def test_delete_account_erases_the_user_and_only_the_user(db):
    async def run():
        await seed(db)
        result = await server.delete_account(user={'user_id': 'alice'})
        assert result.data == {'ok': True}
        for name in server.USER_COLLECTIONS + ('users',):
            assert await db[name].count_documents({'user_id': 'alice'}) == 0, name
            assert await db[name].count_documents({'user_id': 'bob'}) >= 1, f'{name}: bob untouched'
        assert await db.sunnah_nudges.count_documents({}) == 1
        assert await db.circle_nudges.count_documents({'$or': [{'from': 'alice'}, {'to': 'alice'}]}) == 0
        assert await db.circle_nudges.count_documents({'circle': 'c2'}) == 0, 'an emptied circle loses its nudges'
        assert await db.circle_nudges.count_documents({'circle': 'c9'}) == 1
        shared = await db.circles.find_one({'id': 'c1'})
        assert shared['members'] == ['bob'] and shared['owner'] == 'bob'
        assert await db.circles.find_one({'id': 'c2'}) is None
        # Kept: the purchase record, so a running Play subscription can be restored to a new account.
        assert await db.play_subscriptions.count_documents({'user_id': 'alice'}) == 1
    asyncio.run(run())


def test_delete_account_reports_firebase_cleanup_and_works_for_guests(db):
    async def run():
        await seed(db)
        assert (await server.delete_user_data('alice'))['firebase'] is True
        removed = await server.delete_user_data('bob')
        assert 'firebase' not in removed and removed['users'] == 1
        assert await db.users.count_documents({}) == 0
        assert await db.sessions.count_documents({}) == 0
    asyncio.run(run())


def test_a_deleted_accounts_session_no_longer_works(db):
    async def run():
        await seed(db)
        await server.delete_account(user={'user_id': 'alice'})
        with pytest.raises(server.HTTPException) as error:
            await server.current_user(authorization='Bearer t-alice')
        assert error.value.status_code == 401
    asyncio.run(run())


def test_the_route_is_registered():
    assert any(route.path == '/api/account' and 'DELETE' in route.methods for route in server.app.routes)


def test_http_flow_guest_signs_up_saves_and_deletes(db):
    from fastapi.testclient import TestClient

    client = TestClient(server.app)
    session = client.post('/api/auth/guest').json()
    headers = {'Authorization': f"Bearer {session['session_token']}"}
    assert client.put('/api/settings', json={'city': 'Bandung', 'latitude': -6.9, 'longitude': 107.6}, headers=headers).status_code == 200
    assert client.get('/api/auth/me', headers=headers).status_code == 200
    response = client.delete('/api/account', headers=headers)
    assert response.status_code == 200 and response.json()['data'] == {'ok': True}
    assert client.get('/api/auth/me', headers=headers).status_code == 401
    assert client.delete('/api/account', headers=headers).status_code == 401
    assert asyncio.run(db.settings.count_documents({})) == 0 and asyncio.run(db.users.count_documents({})) == 0
