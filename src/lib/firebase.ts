import { initializeApp } from 'firebase/app';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

let authInfoGetter: (() => FirestoreErrorInfo['authInfo']) | null = null;

export function setFirestoreAuthInfoGetter(getter: () => FirestoreErrorInfo['authInfo']): void {
  authInfoGetter = getter;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: authInfoGetter ? authInfoGetter() : { providerInfo: [] },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatReadableError(error: unknown): string {
  if (!(error instanceof Error)) return 'Terjadi kesalahan. Silakan coba lagi.';
  const raw = error.message;
  if (raw.includes('Quota exceeded')) {
    return 'Kuota harian Firestore sedang habis. Coba lagi besok setelah reset (00:00 waktu Pasifik).';
  }
  if (raw.includes('permission-denied') || raw.includes('Missing or insufficient permissions')) {
    return 'Akses ditolak oleh aturan keamanan database.';
  }
  if (raw.includes('the client is offline')) {
    return 'Tidak dapat terhubung ke server database. Periksa koneksi internet Anda.';
  }
  if (raw.includes('already-exists')) {
    return 'Penilaian untuk rekan ini sudah pernah dikirim sebelumnya.';
  }
  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    if (parsed.error) return formatReadableError(new Error(parsed.error));
  } catch {
    // Plain error message
  }
  return raw;
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    return true;
  }
}
