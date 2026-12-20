"""Unit tests for Firebase Google identity validation without network access."""

from __future__ import annotations

import pytest
from firebase_admin import auth as firebase_admin_auth

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import firebase_auth
from firebase_auth import FirebaseAuthError, verify_google_id_token


def _patch_verifier(monkeypatch, claims: dict):
    monkeypatch.setattr(firebase_auth, '_firebase_app', lambda: object())
    monkeypatch.setattr(firebase_admin_auth, 'verify_id_token', lambda _token, app: claims)


def test_google_token_returns_only_trusted_identity(monkeypatch):
    _patch_verifier(monkeypatch, {
        'uid': 'firebase-user-1',
        'email': 'User@example.com',
        'name': 'User Azam',
        'email_verified': True,
        'firebase': {'sign_in_provider': 'google.com'},
    })

    assert verify_google_id_token('firebase-token') == {
        'uid': 'firebase-user-1',
        'email': 'user@example.com',
        'name': 'User Azam',
    }


@pytest.mark.parametrize('claims', [
    {'uid': 'uid', 'email': 'user@example.com', 'email_verified': True, 'firebase': {'sign_in_provider': 'password'}},
    {'uid': 'uid', 'email': 'user@example.com', 'email_verified': False, 'firebase': {'sign_in_provider': 'google.com'}},
])
def test_non_google_or_unverified_identity_is_rejected(monkeypatch, claims):
    _patch_verifier(monkeypatch, claims)

    with pytest.raises(FirebaseAuthError, match='Akun Google belum dapat diverifikasi'):
        verify_google_id_token('firebase-token')


def test_empty_token_is_rejected_before_verification():
    with pytest.raises(FirebaseAuthError, match='Token login Google tidak valid'):
        verify_google_id_token('')


class _FakeFirebase:
    """Stands in for firebase_admin.initialize_app/get_app without touching the network."""

    def __init__(self, monkeypatch):
        import firebase_admin
        from firebase_admin import credentials
        self.calls = []
        def no_app():
            raise ValueError('no app yet')
        monkeypatch.setattr(firebase_admin, 'get_app', no_app)
        monkeypatch.setattr(firebase_admin, 'initialize_app',
                            lambda credential, options: self.calls.append((credential, options)) or 'app')
        self.credentials = credentials


def test_project_id_alone_uses_the_runtime_identity(monkeypatch):
    fake = _FakeFirebase(monkeypatch)
    monkeypatch.setenv('FIREBASE_PROJECT_ID', 'azam-play-billing')
    monkeypatch.delenv('FIREBASE_CLIENT_EMAIL', raising=False)
    monkeypatch.delenv('FIREBASE_PRIVATE_KEY', raising=False)
    assert firebase_auth._firebase_app() == 'app'
    (credential, options), = fake.calls
    assert isinstance(credential, fake.credentials.ApplicationDefault)
    assert options == {'projectId': 'azam-play-billing'}


def test_key_pair_still_uses_the_key(monkeypatch):
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    fake = _FakeFirebase(monkeypatch)
    pem = rsa.generate_private_key(public_exponent=65537, key_size=2048).private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()
    monkeypatch.setenv('FIREBASE_PROJECT_ID', 'azam-play-billing')
    monkeypatch.setenv('FIREBASE_CLIENT_EMAIL', 'firebase-adminsdk@azam-play-billing.iam.gserviceaccount.com')
    monkeypatch.setenv('FIREBASE_PRIVATE_KEY', pem.replace('\n', '\\n'))
    firebase_auth._firebase_app()
    (credential, _options), = fake.calls
    assert isinstance(credential, fake.credentials.Certificate)
    assert credential.service_account_email.startswith('firebase-adminsdk@')


@pytest.mark.parametrize('env', [
    {'FIREBASE_PROJECT_ID': ''},
    {'FIREBASE_PROJECT_ID': 'azam-play-billing', 'FIREBASE_CLIENT_EMAIL': 'only-half@example.com'},
    {'FIREBASE_PROJECT_ID': 'azam-play-billing', 'FIREBASE_PRIVATE_KEY': 'only-half'},
])
def test_missing_or_half_configuration_is_rejected(monkeypatch, env):
    fake = _FakeFirebase(monkeypatch)
    for name in ('FIREBASE_PROJECT_ID', 'FIREBASE_CLIENT_EMAIL', 'FIREBASE_PRIVATE_KEY'):
        monkeypatch.delenv(name, raising=False)
    for name, value in env.items():
        monkeypatch.setenv(name, value)
    with pytest.raises(FirebaseAuthError, match='belum dikonfigurasi'):
        firebase_auth._firebase_app()
    assert fake.calls == []


def test_no_runtime_identity_is_reported_as_server_setup(monkeypatch):
    from google.auth.exceptions import DefaultCredentialsError
    monkeypatch.setattr(firebase_auth, '_firebase_app', lambda: object())
    def missing(_token, app):
        raise DefaultCredentialsError('no identity on this machine')
    monkeypatch.setattr(firebase_admin_auth, 'verify_id_token', missing)
    with pytest.raises(FirebaseAuthError, match='belum dikonfigurasi'):
        verify_google_id_token('firebase-token')
