"""Firebase Authentication helpers used by the Azam API.

The Firebase Admin SDK is intentionally imported lazily. This keeps the API
health and guest-login paths importable while a local environment is being
configured, and gives callers a clear configuration error for Google login.
"""

from __future__ import annotations

import os
from typing import Any


class FirebaseAuthError(Exception):
    """Raised when Firebase configuration or token verification fails."""


def _firebase_app():
    try:
        import firebase_admin
        from firebase_admin import credentials
    except ImportError as exc:  # pragma: no cover - requirements installs this
        raise FirebaseAuthError('Layanan login Google belum dikonfigurasi di server.') from exc

    project_id = os.environ.get('FIREBASE_PROJECT_ID', '').strip()
    client_email = os.environ.get('FIREBASE_CLIENT_EMAIL', '').strip()
    private_key = os.environ.get('FIREBASE_PRIVATE_KEY', '').replace('\\n', '\n').strip()
    # The key pair is optional, but half of one is a configuration mistake.
    if not project_id or bool(client_email) != bool(private_key):
        raise FirebaseAuthError('Layanan login Google belum dikonfigurasi di server.')

    try:
        return firebase_admin.get_app()
    except ValueError:
        try:
            if private_key:
                credential = credentials.Certificate({
                    'type': 'service_account',
                    'project_id': project_id,
                    'client_email': client_email,
                    'private_key': private_key,
                    'token_uri': 'https://oauth2.googleapis.com/token',
                })
            else:
                # No key: use the runtime's own identity (Cloud Run's service account via
                # Application Default Credentials). Checking an ID token only needs the
                # project id and Google's public keys, so no key file has to exist.
                credential = credentials.ApplicationDefault()
            return firebase_admin.initialize_app(credential, {'projectId': project_id})
        except Exception as exc:
            raise FirebaseAuthError('Layanan login Google belum dikonfigurasi di server.') from exc


def verify_google_id_token(id_token: str) -> dict[str, Any]:
    """Verify a Firebase ID token and return trusted Google identity claims."""

    if not id_token or len(id_token) > 16_384:
        raise FirebaseAuthError('Token login Google tidak valid.')

    try:
        from firebase_admin import auth
        from google.auth.exceptions import DefaultCredentialsError

        decoded = auth.verify_id_token(id_token, app=_firebase_app())
    except FirebaseAuthError:
        raise
    except DefaultCredentialsError as exc:
        # No key and no runtime identity (e.g. a local machine): a server problem, not the user's token.
        raise FirebaseAuthError('Layanan login Google belum dikonfigurasi di server.') from exc
    except Exception as exc:
        raise FirebaseAuthError('Login Google kedaluwarsa atau tidak valid.') from exc

    provider = (decoded.get('firebase') or {}).get('sign_in_provider')
    uid = str(decoded.get('uid') or decoded.get('sub') or '').strip()
    email = str(decoded.get('email') or '').strip().lower()
    name = str(decoded.get('name') or '').strip()

    if provider != 'google.com' or not uid or not email or decoded.get('email_verified') is not True:
        raise FirebaseAuthError('Akun Google belum dapat diverifikasi.')

    return {'uid': uid, 'email': email, 'name': name or 'Sahabat Azam'}


def delete_firebase_user(uid: str) -> bool:
    """Best effort: remove the Google sign-in record of a deleted Azam account from Firebase Auth.

    Returns False instead of raising when the server cannot reach Firebase (no credentials, or the
    runtime identity lacks Firebase Auth admin rights); the account's Azam data is deleted either way.
    """

    if not uid:
        return False
    try:
        from firebase_admin import auth

        auth.delete_user(uid, app=_firebase_app())
        return True
    except Exception as exc:
        if type(exc).__name__ == 'UserNotFoundError':
            return True
        return False
