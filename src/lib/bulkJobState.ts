export interface BulkJobFailure {
  id: string;
  label: string;
  error: string;
}

export interface BulkJobProgress {
  done: number;
  total: number;
  succeeded: number;
  skipped: number;
  failed: number;
  phase: string;
}

export interface RegenAllPlanItem {
  memberId: string;
  name: string;
  oldHash: string;
  newCode: string;
  newHash: string;
}

export interface BulkJobCheckpoint<TPlan = unknown> {
  version: 1;
  periodId: string;
  jobType: 'members_csv' | 'assignments_csv' | 'regen_codes';
  fingerprint: string;
  total: number;
  completedKeys: string[];
  failed: BulkJobFailure[];
  plan?: TPlan;
  updatedAt: number;
}

const CHECKPOINT_PREFIX = 'ifl_bulk_checkpoint_v1_';

function storageKey(periodId: string, jobType: BulkJobCheckpoint['jobType']): string {
  return `${CHECKPOINT_PREFIX}${periodId}_${jobType}`;
}

export function buildCsvFingerprint(text: string, extra = ''): string {
  const src = `${extra}|${text.trim()}`;
  let h1 = 0x811c9dc5;
  for (let i = 0; i < src.length; i++) {
    h1 ^= src.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
  }
  return `${(h1 >>> 0).toString(16)}_${src.length}`;
}

export function readBulkCheckpoint<TPlan = unknown>(
  periodId: string,
  jobType: BulkJobCheckpoint['jobType']
): BulkJobCheckpoint<TPlan> | null {
  try {
    const raw = localStorage.getItem(storageKey(periodId, jobType));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BulkJobCheckpoint<TPlan>>;
    if (
      parsed.version !== 1 ||
      parsed.periodId !== periodId ||
      parsed.jobType !== jobType ||
      !Array.isArray(parsed.completedKeys)
    ) {
      return null;
    }
    return {
      version: 1,
      periodId,
      jobType,
      fingerprint: String(parsed.fingerprint ?? ''),
      total: Number(parsed.total ?? 0),
      completedKeys: parsed.completedKeys.filter((k): k is string => typeof k === 'string'),
      failed: Array.isArray(parsed.failed) ? parsed.failed : [],
      plan: parsed.plan,
      updatedAt: Number(parsed.updatedAt ?? Date.now()),
    };
  } catch {
    return null;
  }
}

export function saveBulkCheckpoint<TPlan = unknown>(
  checkpoint: Omit<BulkJobCheckpoint<TPlan>, 'version' | 'updatedAt'>
): void {
  try {
    const full: BulkJobCheckpoint<TPlan> = {
      ...checkpoint,
      version: 1,
      updatedAt: Date.now(),
    };
    localStorage.setItem(storageKey(checkpoint.periodId, checkpoint.jobType), JSON.stringify(full));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearBulkCheckpoint(
  periodId: string,
  jobType: BulkJobCheckpoint['jobType']
): void {
  try {
    localStorage.removeItem(storageKey(periodId, jobType));
  } catch {
    // Ignore
  }
}
