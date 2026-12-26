import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  buildPublishedMemberRankingSnapshot,
  DEFAULT_RANKING_CONFIG,
} from './rankingUtils';
import type {
  AdminMember,
  ComputedRankings,
  RankingConfig,
} from './types';

function rankingConfigRef(periodId: string) {
  return doc(db, 'periods', periodId, 'ranking_config', 'main');
}

export async function loadRankingConfig(periodId: string): Promise<RankingConfig> {
  try {
    const snap = await getDoc(rankingConfigRef(periodId));
    if (!snap.exists()) {
      return { ...DEFAULT_RANKING_CONFIG, memberOverrides: {}, categoryOverrides: {} };
    }
    const raw = snap.data() as Partial<RankingConfig>;
    return {
      deptFormula: raw.deptFormula === 'split_staff_dirman' ? 'split_staff_dirman' : 'all_members',
      displayMode: raw.displayMode === 'top3' ? 'top3' : 'full',
      showScores: typeof raw.showScores === 'boolean' ? raw.showScores : true,
      includeIncompleteByDefault: Boolean(raw.includeIncompleteByDefault),
      memberOverrides: raw.memberOverrides ?? {},
      categoryOverrides: raw.categoryOverrides ?? {},
      isPublished: Boolean(raw.isPublished),
      publishedAt: raw.publishedAt ?? null,
      publishedBy: raw.publishedBy ?? '',
      publishedSignature: raw.publishedSignature ?? '',
      updatedAt: raw.updatedAt,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `periods/${periodId}/ranking_config/main`);
  }
}

export async function saveRankingConfig(
  periodId: string,
  config: RankingConfig
): Promise<void> {
  try {
    await setDoc(rankingConfigRef(periodId), {
      deptFormula: config.deptFormula,
      displayMode: config.displayMode,
      showScores: config.showScores,
      includeIncompleteByDefault: config.includeIncompleteByDefault,
      memberOverrides: config.memberOverrides ?? {},
      categoryOverrides: config.categoryOverrides ?? {},
      isPublished: Boolean(config.isPublished),
      publishedAt: config.publishedAt ?? null,
      publishedBy: config.publishedBy ?? '',
      publishedSignature: config.publishedSignature ?? '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `periods/${periodId}/ranking_config/main`);
  }
}

async function commitOpsInChunks(
  ops: Array<(batch: ReturnType<typeof writeBatch>) => void>,
  chunkSize = 350
): Promise<void> {
  for (let i = 0; i < ops.length; i += chunkSize) {
    const batch = writeBatch(db);
    for (const op of ops.slice(i, i + chunkSize)) {
      op(batch);
    }
    await batch.commit();
  }
}

/**
 * Menerbitkan snapshot peringkat per anggota ke `member_rankings/{codeHash}`
 * dan menandai `ranking_config/main` sebagai published.
 * Snapshot yang dikirim ke anggota SUDAH DIPOTONG sesuai `displayMode` dan `showScores`.
 */
export async function publishRankingSnapshots(params: {
  periodId: string;
  periodName: string;
  members: AdminMember[];
  computed: ComputedRankings;
  config: RankingConfig;
  adminEmail: string;
}): Promise<number> {
  const { periodId, periodName, members, computed, config, adminEmail } = params;
  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  const validHashes = new Set<string>();

  for (const member of members) {
    if (!member.codeHash) continue;
    validHashes.add(member.codeHash);
    const snapshot = buildPublishedMemberRankingSnapshot({
      periodId,
      periodName,
      member,
      computed,
      config,
      publishedBy: adminEmail,
    });
    const ref = doc(db, 'periods', periodId, 'member_rankings', member.codeHash);
    ops.push((batch) => {
      batch.set(ref, {
        ...snapshot,
        publishedAt: serverTimestamp(),
      });
    });
  }

  // Bersihkan snapshot lama milik hash yang sudah tidak ada
  try {
    const existingSnap = await getDocs(
      query(collection(db, 'periods', periodId, 'member_rankings'), limit(2000))
    );
    for (const d of existingSnap.docs) {
      if (!validHashes.has(d.id)) {
        const ref = d.ref;
        ops.push((batch) => batch.delete(ref));
      }
    }
  } catch {
    // Tetap lanjut menerbitkan
  }

  // Simpan status terbit di ranking_config/main
  ops.push((batch) => {
    batch.set(rankingConfigRef(periodId), {
      deptFormula: config.deptFormula,
      displayMode: config.displayMode,
      showScores: config.showScores,
      includeIncompleteByDefault: config.includeIncompleteByDefault,
      memberOverrides: config.memberOverrides ?? {},
      categoryOverrides: config.categoryOverrides ?? {},
      isPublished: true,
      publishedAt: serverTimestamp(),
      publishedBy: adminEmail,
      publishedSignature: computed.signature,
      updatedAt: serverTimestamp(),
    });
  });

  try {
    await commitOpsInChunks(ops);
    return validHashes.size;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `periods/${periodId}/member_rankings`);
  }
}

/** Menarik kembali peringkat terbit (menghapus semua member_rankings/{codeHash}). */
export async function unpublishRankings(periodId: string, config: RankingConfig): Promise<void> {
  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  try {
    const snap = await getDocs(
      query(collection(db, 'periods', periodId, 'member_rankings'), limit(2000))
    );
    for (const d of snap.docs) {
      const ref = d.ref;
      ops.push((batch) => batch.delete(ref));
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `periods/${periodId}/member_rankings`);
  }

  ops.push((batch) => {
    batch.set(rankingConfigRef(periodId), {
      deptFormula: config.deptFormula,
      displayMode: config.displayMode,
      showScores: config.showScores,
      includeIncompleteByDefault: config.includeIncompleteByDefault,
      memberOverrides: config.memberOverrides ?? {},
      categoryOverrides: config.categoryOverrides ?? {},
      isPublished: false,
      publishedAt: null,
      publishedBy: '',
      publishedSignature: '',
      updatedAt: serverTimestamp(),
    });
  });

  try {
    await commitOpsInChunks(ops);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `periods/${periodId}/member_rankings`);
  }
}
