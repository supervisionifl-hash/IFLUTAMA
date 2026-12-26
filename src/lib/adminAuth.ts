import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup } from 'firebase/auth';
import { app, setFirestoreAuthInfoGetter } from './firebase';

export const WORKSPACE_SCOPES = ['https://www.googleapis.com/auth/gmail.send'];

export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

const gmailProvider = new GoogleAuthProvider();
gmailProvider.setCustomParameters({ prompt: 'select_account' });
WORKSPACE_SCOPES.forEach((scope) => gmailProvider.addScope(scope));

// Strictly in-memory OAuth access token cache (never stored in localStorage/sessionStorage)
let cachedGmailAccessToken: string | null = null;

setFirestoreAuthInfoGetter(() => ({
  userId: auth.currentUser?.uid,
  email: auth.currentUser?.email,
  emailVerified: auth.currentUser?.emailVerified,
  isAnonymous: auth.currentUser?.isAnonymous,
  tenantId: auth.currentUser?.tenantId,
  providerInfo:
    auth.currentUser?.providerData?.map((provider) => ({
      providerId: provider.providerId,
      email: provider.email,
    })) || [],
}));

onAuthStateChanged(auth, (user) => {
  if (!user) {
    cachedGmailAccessToken = null;
  }
});

export function getCachedGmailToken(): string | null {
  return cachedGmailAccessToken;
}

export function clearCachedGmailToken(): void {
  cachedGmailAccessToken = null;
}

export function setCachedGmailToken(token: string | null): void {
  cachedGmailAccessToken = token;
}

export async function signInAdminWithGoogle(): Promise<{ accessToken: string | null }> {
  const result = await signInWithPopup(auth, googleProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  return { accessToken: credential?.accessToken ?? null };
}

export async function connectGmailWithPopup(): Promise<string> {
  if (auth.currentUser?.email) {
    gmailProvider.setCustomParameters({
      prompt: 'select_account',
      login_hint: auth.currentUser.email,
    });
  }
  const result = await signInWithPopup(auth, gmailProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Gagal mendapatkan izin kirim email dari akun Google.');
  }
  cachedGmailAccessToken = credential.accessToken;
  return cachedGmailAccessToken;
}
