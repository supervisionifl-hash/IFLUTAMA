/**
 * Firebase Emulator Security Rules Tests (Tahap A7 — covers A3, A4, A5, A6)
 *
 * Cara menjalankan di mesin yang memiliki Java (JDK 17+) dan paket @firebase/rules-unit-testing:
 *   npm i -D @firebase/rules-unit-testing
 *   firebase emulators:exec --only firestore "npx tsx firestore.rules.test.ts"
 *
 * Catatan: Kontainer AI Studio tidak memiliki Java terinstal sehingga file ini
 * disiapkan untuk dijalankan secara lokal / di CI.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';

const PROJECT_ID = 'ifl-portal-rules-test';
const PERIOD_ID = 'periode-uji';
const CODE_HASH_A = 'a'.repeat(64);
const CODE_HASH_B = 'b'.repeat(64);
const ASG_A_TO_B = 'asg-a-to-b';
const ASG_B_TO_A = 'asg-b-to-a';
const SCALE_IDS = ['q1', 'q2', 'q3'];

function validScores(): Record<string, number> {
  return { q1: 4, q2: 5, q3: 3 };
}

function validResponsePayload(overrides: Record<string, unknown> = {}) {
  return {
    assignmentId: ASG_A_TO_B,
    evaluatorId: 'mbr-a',
    evaluateeId: 'mbr-b',
    relationship: 'Teman Sebaya',
    codeHash: CODE_HASH_A,
    scores: validScores(),
    comment: 'Kerja sama sangat baik dan tepat waktu.',
    submittedAt: serverTimestamp(),
    ...overrides,
  };
}

async function seedFixture(env: RulesTestEnvironment) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'periods', PERIOD_ID), {
      id: PERIOD_ID,
      name: 'Periode Uji',
      isOpen: true,
      deadline: '2026-12-31',
      questions: ['Q1', 'Q2', 'Q3'],
      scaleQuestionIds: SCALE_IDS,
      openQuestion: 'Komentar',
      memberCount: 2,
      assignmentCount: 2,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'periods', PERIOD_ID, 'assignments', ASG_A_TO_B), {
      id: ASG_A_TO_B,
      evaluatorId: 'mbr-a',
      evaluatorName: 'Anggota A',
      evaluateeId: 'mbr-b',
      evaluateeName: 'Anggota B',
      relationship: 'Teman Sebaya',
      createdAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'periods', PERIOD_ID, 'assignments', ASG_B_TO_A), {
      id: ASG_B_TO_A,
      evaluatorId: 'mbr-b',
      evaluatorName: 'Anggota B',
      evaluateeId: 'mbr-a',
      evaluateeName: 'Anggota A',
      relationship: 'Atasan',
      createdAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'periods', PERIOD_ID, 'member_portals', CODE_HASH_A), {
      evaluatorId: 'mbr-a',
      evaluatorName: 'Anggota A',
      role: 'Staf',
      department: 'HRD',
      division: 'S&R',
      active: true,
      allowedAssignmentIds: [ASG_A_TO_B],
      assignments: [],
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'periods', PERIOD_ID, 'member_portals', CODE_HASH_B), {
      evaluatorId: 'mbr-b',
      evaluatorName: 'Anggota B',
      role: 'Manajer',
      department: 'HRD',
      division: 'S&R',
      active: true,
      allowedAssignmentIds: [ASG_B_TO_A],
      assignments: [],
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'periods', PERIOD_ID, 'portal_progress', CODE_HASH_A), {
      submittedIds: [],
      updatedAt: serverTimestamp(),
    });
  });
}

async function runTests() {
  const testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync('firestore.rules', 'utf8'),
      host: '127.0.0.1',
      port: 8080,
    },
  });

  try {
    // --- A3, A4, A5: Valid atomic submission ---
    await testEnv.clearFirestore();
    await seedFixture(testEnv);
    const anonDb = testEnv.unauthenticatedContext().firestore();

    const okBatch = writeBatch(anonDb);
    okBatch.set(
      doc(anonDb, 'periods', PERIOD_ID, 'responses', ASG_A_TO_B),
      validResponsePayload()
    );
    okBatch.update(doc(anonDb, 'periods', PERIOD_ID, 'portal_progress', CODE_HASH_A), {
      submittedIds: [ASG_A_TO_B],
      updatedAt: serverTimestamp(),
    });
    okBatch.set(doc(anonDb, 'periods', PERIOD_ID, 'rating_status', ASG_A_TO_B), {
      completed: true,
    });
    await assertSucceeds(okBatch.commit());

    // Duplicate response must fail
    await assertFails(
      setDoc(doc(anonDb, 'periods', PERIOD_ID, 'responses', ASG_A_TO_B), validResponsePayload())
    );
    // Update on existing response must fail
    await assertFails(
      updateDoc(doc(anonDb, 'periods', PERIOD_ID, 'responses', ASG_A_TO_B), {
        comment: 'Percobaan ubah',
      })
    );

    // --- A3: Mismatch against assignments/{assignmentId} ---
    await testEnv.clearFirestore();
    await seedFixture(testEnv);
    await assertFails(
      setDoc(
        doc(anonDb, 'periods', PERIOD_ID, 'responses', ASG_A_TO_B),
        validResponsePayload({ evaluateeId: 'mbr-c' })
      )
    );
    await assertFails(
      setDoc(
        doc(anonDb, 'periods', PERIOD_ID, 'responses', ASG_A_TO_B),
        validResponsePayload({ relationship: 'Atasan' })
      )
    );

    // --- A4: scores map & comment validation ---
    // Missing scale question
    await assertFails(
      setDoc(
        doc(anonDb, 'periods', PERIOD_ID, 'responses', ASG_A_TO_B),
        validResponsePayload({ scores: { q1: 4, q2: 5 } })
      )
    );
    // Extra key in scores
    await assertFails(
      setDoc(
        doc(anonDb, 'periods', PERIOD_ID, 'responses', ASG_A_TO_B),
        validResponsePayload({ scores: { q1: 4, q2: 5, q3: 3, q99: 5 } })
      )
    );
    // Out of range / non-integer values
    for (const bad of [0, 6, 3.5, '5']) {
      await assertFails(
        setDoc(
          doc(anonDb, 'periods', PERIOD_ID, 'responses', ASG_A_TO_B),
          validResponsePayload({ scores: { q1: bad, q2: 5, q3: 3 } })
        )
      );
    }
    // Disallowed comments
    for (const badComment of ['-', 'tidak ada', 'ab', 'x'.repeat(3001)]) {
      await assertFails(
        setDoc(
          doc(anonDb, 'periods', PERIOD_ID, 'responses', ASG_A_TO_B),
          validResponsePayload({ comment: badComment })
        )
      );
    }
    // Shadow / legacy fields rejected on create
    await assertFails(
      setDoc(
        doc(anonDb, 'periods', PERIOD_ID, 'responses', ASG_A_TO_B),
        validResponsePayload({ answers: { q1: 4 } })
      )
    );

    // --- A5: portal_progress requires atomic response creation for own assignmentId ---
    await assertFails(
      updateDoc(doc(anonDb, 'periods', PERIOD_ID, 'portal_progress', CODE_HASH_A), {
        submittedIds: [ASG_A_TO_B],
        updatedAt: serverTimestamp(),
      })
    );
    const crossUserBatch = writeBatch(anonDb);
    crossUserBatch.set(
      doc(anonDb, 'periods', PERIOD_ID, 'responses', ASG_B_TO_A),
      validResponsePayload({
        assignmentId: ASG_B_TO_A,
        evaluatorId: 'mbr-b',
        evaluateeId: 'mbr-a',
        relationship: 'Atasan',
        codeHash: CODE_HASH_B,
      })
    );
    crossUserBatch.update(doc(anonDb, 'periods', PERIOD_ID, 'portal_progress', CODE_HASH_A), {
      submittedIds: [ASG_B_TO_A],
      updatedAt: serverTimestamp(),
    });
    await assertFails(crossUserBatch.commit());

    // --- A6: Dual primary admins & unverified email rejection ---
    const primary1 = testEnv
      .authenticatedContext('p1', { email: 'supervision.ifl@gmail.com', email_verified: true })
      .firestore();
    const primary2 = testEnv
      .authenticatedContext('p2', { email: 'supervisioniflmalang@gmail.com', email_verified: true })
      .firestore();
    const unverified = testEnv
      .authenticatedContext('uv', { email: 'supervision.ifl@gmail.com', email_verified: false })
      .firestore();
    const stranger = testEnv
      .authenticatedContext('st', { email: 'bukan.admin@gmail.com', email_verified: true })
      .firestore();

    await assertSucceeds(
      setDoc(doc(primary1, 'admins', 'panitia1@gmail.com'), {
        email: 'panitia1@gmail.com',
        addedBy: 'supervision.ifl@gmail.com',
        createdAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      setDoc(doc(primary2, 'admins', 'panitia2@gmail.com'), {
        email: 'panitia2@gmail.com',
        addedBy: 'supervisioniflmalang@gmail.com',
        createdAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(unverified, 'admins', 'hack@gmail.com'), {
        email: 'hack@gmail.com',
        addedBy: 'supervision.ifl@gmail.com',
        createdAt: serverTimestamp(),
      })
    );
    await assertFails(getDoc(doc(stranger, 'periods', PERIOD_ID, 'assignments', ASG_A_TO_B)));

    // --- Tolak kode lama 5 digit pada admin_members ---
    await assertFails(
      setDoc(doc(primary1, 'periods', PERIOD_ID, 'admin_members', 'mbr-old'), {
        id: 'mbr-old',
        code: '00101',
        codeHash: 'c'.repeat(64),
        name: 'Anggota Lama',
        role: 'Staf',
        department: 'HRD',
        division: 'S&R',
        email: 'old@example.com',
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // --- Kunci otomatis setelah deadlineAt lewat (meski isOpen == true) ---
    await testEnv.clearFirestore();
    await seedFixture(testEnv);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), 'periods', PERIOD_ID), {
        isOpen: true,
        deadlineAt: Timestamp.fromMillis(Date.now() - 60_000),
      });
    });
    const expiredBatch = writeBatch(anonDb);
    expiredBatch.set(
      doc(anonDb, 'periods', PERIOD_ID, 'responses', ASG_A_TO_B),
      validResponsePayload()
    );
    expiredBatch.update(doc(anonDb, 'periods', PERIOD_ID, 'portal_progress', CODE_HASH_A), {
      submittedIds: [ASG_A_TO_B],
      updatedAt: serverTimestamp(),
    });
    await assertFails(expiredBatch.commit());

    // --- login_logs: create 1x/hari UTC, tanpa update/get/list/delete non-admin ---
    const utcNow = new Date();
    const utcKey = `${utcNow.getUTCFullYear()}-${String(utcNow.getUTCMonth() + 1).padStart(2, '0')}-${String(
      utcNow.getUTCDate()
    ).padStart(2, '0')}`;
    const validLogId = `${CODE_HASH_A}_${utcKey}`;
    await assertSucceeds(
      setDoc(doc(anonDb, 'periods', PERIOD_ID, 'login_logs', validLogId), {
        codeHash: CODE_HASH_A,
        loggedInAt: serverTimestamp(),
      })
    );
    // Duplikat / update di hari yang sama ditolak
    await assertFails(
      setDoc(doc(anonDb, 'periods', PERIOD_ID, 'login_logs', validLogId), {
        codeHash: CODE_HASH_A,
        loggedInAt: serverTimestamp(),
      })
    );
    // Hash tak dikenal ditolak
    await assertFails(
      setDoc(doc(anonDb, 'periods', PERIOD_ID, 'login_logs', `${'f'.repeat(64)}_${utcKey}`), {
        codeHash: 'f'.repeat(64),
        loggedInAt: serverTimestamp(),
      })
    );
    // Tanggal ID salah ditolak
    await assertFails(
      setDoc(doc(anonDb, 'periods', PERIOD_ID, 'login_logs', `${CODE_HASH_B}_2020-01-01`), {
        codeHash: CODE_HASH_B,
        loggedInAt: serverTimestamp(),
      })
    );
    // Non-admin tidak boleh get / list
    await assertFails(getDoc(doc(anonDb, 'periods', PERIOD_ID, 'login_logs', validLogId)));
    await assertFails(getDocs(collection(anonDb, 'periods', PERIOD_ID, 'login_logs')));
    // Admin boleh list & baca
    await assertSucceeds(getDocs(collection(primary1, 'periods', PERIOD_ID, 'login_logs')));

    assert.ok(true, 'All Firestore rules assertions passed');
    console.log('PASS: Semua tes Firestore Rules (A3–A6, 5-digit reject, deadlineAt, login_logs) lulus.');
  } finally {
    await testEnv.cleanup();
  }
}

runTests().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
