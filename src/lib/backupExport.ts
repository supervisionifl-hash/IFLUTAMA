import { collection, getDocs, limit, query } from 'firebase/firestore';
import { db } from './firebase';

function triggerJsonDownload(filename: string, payload: unknown): void {
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const BACKUP_SUBCOLLECTIONS = [
  'admin_members',
  'assignments',
  'responses',
  'email_logs',
  'raport_email_logs',
  'raport_config',
  'raport_inputs',
  'published_raports',
  'events',
  'meetings',
  'login_logs',
  'login_stats',
  'ranking_config',
  'member_rankings',
] as const;

async function collectPeriodPayload(periodId: string): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = { periodId };
  for (const sub of BACKUP_SUBCOLLECTIONS) {
    try {
      const snap = await getDocs(query(collection(db, 'periods', periodId, sub), limit(5000)));
      out[sub] = snap.docs.map((d) => ({ _id: d.id, ...d.data() }));
    } catch {
      out[sub] = [];
    }
  }
  return out;
}

export async function downloadPeriodBackupJson(periodId: string, periodName: string): Promise<void> {
  const data = await collectPeriodPayload(periodId);
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const safeSlug = periodName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || periodId;
  triggerJsonDownload(`cadangan-periode-${safeSlug}-${stamp}.json`, {
    exportedAt: new Date().toISOString(),
    scope: 'single_period',
    periodId,
    periodName,
    data,
  });
}

export async function downloadAllDataBackupJson(): Promise<void> {
  const periodsSnap = await getDocs(query(collection(db, 'periods'), limit(200)));
  const periods: Array<Record<string, unknown>> = [];
  for (const pDoc of periodsSnap.docs) {
    const subData = await collectPeriodPayload(pDoc.id);
    periods.push({
      id: pDoc.id,
      meta: pDoc.data(),
      ...subData,
    });
  }
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  triggerJsonDownload(`cadangan-semua-data-ifl-${stamp}.json`, {
    exportedAt: new Date().toISOString(),
    scope: 'all_data',
    periodCount: periods.length,
    periods,
  });
}
