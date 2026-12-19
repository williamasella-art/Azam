import { getApps } from '@react-native-firebase/app';
import { getAuth, GoogleAuthProvider, signInWithCredential, signOut } from '@react-native-firebase/auth';
import {
  GoogleOneTapSignIn,
  isNoSavedCredentialFoundResponse,
  isSuccessResponse,
} from 'react-native-nitro-google-signin';
import type { GoogleAuthResult } from './firebase';
import { translate } from '../i18n';

let configured = false;

function configureGoogle() {
  if (!configured) {
    GoogleOneTapSignIn.configure({ webClientId: 'autoDetect' });
    configured = true;
  }
}

// A build made without the app's google-services.json (GOOGLE_SERVICES_FILE at prebuild) links the native modules
// but has no Firebase app and no web client id: say so plainly instead of a native error code.
function firebaseConfigured() {
  try { return getApps().length > 0; } catch { return false; }
}

export async function signInWithGoogle(): Promise<GoogleAuthResult> {
  if (!firebaseConfigured()) throw new Error(translate('auth.notConfigured'));
  try {
    configureGoogle();
    await GoogleOneTapSignIn.checkPlayServices();
    let result = await GoogleOneTapSignIn.signIn();
    if (isNoSavedCredentialFoundResponse(result)) {
      result = await GoogleOneTapSignIn.presentExplicitSignIn();
    }
    if (!isSuccessResponse(result) || !result.data.idToken) {
      throw new Error(translate('auth.cancelled'));
    }

    const credential = GoogleAuthProvider.credential(result.data.idToken);
    const firebaseUser = await signInWithCredential(getAuth(), credential);
    return { idToken: await firebaseUser.user.getIdToken() };
  } catch (error: any) {
    if (error?.message === translate('auth.cancelled')) throw error;
    if (error?.code === 'SIGN_IN_CANCELLED' || error?.code === '12501') {
      throw new Error(translate('auth.cancelled'));
    }
    throw new Error(error?.message || translate('auth.failed'));
  }
}

export async function signOutGoogle(): Promise<void> {
  try { await signOut(getAuth()); } catch { /* Firebase may not be configured yet. */ }
  try { await GoogleOneTapSignIn.signOut(); } catch { /* No native Google session is fine. */ }
}
