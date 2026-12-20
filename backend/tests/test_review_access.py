"""Google Play reviewers cannot buy Pro: a server-only code unlocks it for 30 days, and nothing else does."""
from __future__ import annotations

import os

os.environ.setdefault('MONGO_URL', 'mongodb://127.0.0.1:1')
os.environ.setdefault('DB_NAME', 'azam_test')

from fastapi.testclient import TestClient
from mongomock_motor import AsyncMongoMockClient
import pytest

import server


@pytest.fixture
def client(monkeypatch):
    database = AsyncMongoMockClient()['azam_review_test']
    monkeypatch.setattr(server, 'db', database)
    monkeypatch.setattr(server.billing, 'db', database)
    monkeypatch.setattr(server, 'REVIEW_ATTEMPTS', {})
    monkeypatch.delenv('REVIEW_ACCESS_CODE', raising=False)
    monkeypatch.delenv('AZAM_DEV_TOOLS', raising=False)
    return TestClient(server.app)


def guest(client):
    token = client.post('/api/auth/guest').json()['session_token']
    return {'Authorization': f'Bearer {token}'}


def test_off_until_the_server_has_a_code(client):
    headers = guest(client)
    assert client.post('/api/review-access', json={'code': 'anything'}, headers=headers).status_code == 404
    assert client.get('/api/pro/status', headers=headers).json()['active'] is False


def test_right_code_unlocks_pro_for_thirty_days(client, monkeypatch):
    monkeypatch.setenv('REVIEW_ACCESS_CODE', 'AZAM-REVIEW-7Q2K')
    headers = guest(client)
    response = client.post('/api/review-access', json={'code': ' azam-review-7q2k '}, headers=headers)
    assert response.status_code == 200
    body = response.json()
    assert body['active'] is True and body['state'] == 'REVIEW_ACCESS' and body['auto_renew'] is False
    assert client.get('/api/pro/status', headers=headers).json()['active'] is True
    # Removing the code from the server ends every review grant at once.
    monkeypatch.delenv('REVIEW_ACCESS_CODE')
    assert client.get('/api/pro/status', headers=headers).json()['active'] is False


def test_wrong_codes_are_refused_and_limited(client, monkeypatch):
    monkeypatch.setenv('REVIEW_ACCESS_CODE', 'AZAM-REVIEW-7Q2K')
    headers = guest(client)
    for _ in range(5):
        assert client.post('/api/review-access', json={'code': 'AZAM-REVIEW-0000'}, headers=headers).status_code == 403
    assert client.post('/api/review-access', json={'code': 'AZAM-REVIEW-7Q2K'}, headers=headers).status_code == 429
    assert client.get('/api/pro/status', headers=headers).json()['active'] is False


def test_needs_a_session(client, monkeypatch):
    monkeypatch.setenv('REVIEW_ACCESS_CODE', 'AZAM-REVIEW-7Q2K')
    assert client.post('/api/review-access', json={'code': 'AZAM-REVIEW-7Q2K'}).status_code == 401
