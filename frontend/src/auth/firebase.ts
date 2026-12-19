import { translate } from '../i18n';

export type GoogleAuthResult = { idToken: string };

// Metro resolves firebase.web.ts or firebase.native.ts for the actual app.
// This fallback keeps TypeScript and non-platform tooling aware of the API.
export async function signInWithGoogle(): Promise<GoogleAuthResult> {
  throw new Error(translate('auth.unsupported'));
}

export async function signOutGoogle(): Promise<void> {}
