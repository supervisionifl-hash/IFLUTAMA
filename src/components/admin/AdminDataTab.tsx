import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  UserCheck,
  UserX,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  getMemberCategory,
  getMemberEventIds,
  MEMBER_CATEGORY_LABELS,
  sortEvents,
} from '../../lib/attendanceUtils';
import {
  buildCsvFingerprint,
  clearBulkCheckpoint,
  readBulkCheckpoint,
  saveBulkCheckpoint,
  type BulkJobFailure,
  type BulkJobProgress,
} from '../../lib/bulkJobState';
import {
  parseAndValidateAssignmentsCsv,
  parseAndValidateMembersCsv,
  type AssignmentCsvPreview,
  type MemberCsvPreview,
} from '../../lib/csvValidation';
import { RELATIONSHIP_OPTIONS } from '../../lib/constants';
import { formatReadableError } from '../../lib/firebase';
import {
  addOrUpdateAssignment,
  clearMemberRatersCache,
  deleteSingleMember,
  importAssignmentsFromPreview,
  importMembersFromPreview,
  removeAssignment,
  saveMember,
  syncRaterStatusesForPeriod,
} from '../../lib/firestoreService';
import {
  detectMemberLevel,
  MEMBER_LEVEL_OPTIONS,
  resolveMemberLevel,
} from '../../lib/rankingUtils';
import { loadAttendanceEvents } from '../../lib/raportService';
import type {
  AdminDashboardData,
  AdminMember,
  AttendanceEvent,
  MemberCategory,
  MemberLevel,
  RelationshipRole,
} from '../../lib/types';
import { downloadCsvFile, generateRandomAccessCode } from '../../lib/utils';
import { ConfirmModal } from '../ConfirmModal';
import { Modal } from '../Modal';

interface AdminDataTabProps {
  data: AdminDashboardData;
  initialSubTab?: 'import' | 'members' | 'assignments';
  mode?: 'full' | 'members_only' | 'assignments_only';
  onRefresh: () => Promise<void>;
  onPatchData?: (updater: (prev: AdminDashboardData) => AdminDashboardData) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

type SubTab = 'import' | 'members' | 'assignments';

export function AdminDataTab({
  data,
  initialSubTab = 'members',
  mode = 'full',
  onRefresh,
  onPatchData,
  onNotify,
}: AdminDataTabProps) {
  const { period, members, assignments, responses } = data;
  const resolveInitialTab = (tab: SubTab): SubTab => {
    if (mode === 'members_only') return tab === 'import' ? 'import' : 'members';
    if (mode === 'assignments_only') return tab === 'import' ? 'import' : 'assignments';
    return tab;
  };
  const [subTab, setSubTab] = useState<SubTab>(() => resolveInitialTab(initialSubTab));

  useEffect(() => {
    setSubTab(resolveInitialTab(initialSubTab));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSubTab, mode]);

  // --- Attendance Events State ---
  const [events, setEvents] = useState<AttendanceEvent[]>([]);
  useEffect(() => {
    let active = true;
    loadAttendanceEvents(period.id)
      .then((list) => {
        if (active) setEvents(list);
      })
      .catch(() => {
        if (active) setEvents([]);
      });
    return () => {
      active = false;
    };
  }, [period.id, subTab]);

  const sortedEvents = useMemo(() => sortEvents(events), [events]);
  const eventNameById = useMemo(
    () => new Map(sortedEvents.map((ev) => [ev.id, ev.name])),
    [sortedEvents]
  );

  // --- Member Table Filter State ---
  const [memberSearch, setMemberSearch] = useState('');
  const [kategoriFilter, setKategoriFilter] = useState<'all' | MemberCategory>('all');
  const [eventFilter, setEventFilter] = useState<string>('all');

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    return members.filter((m) => {
      const cat = getMemberCategory(m);
      const evIds = getMemberEventIds(m);
      if (kategoriFilter !== 'all' && cat !== kategoriFilter) return false;
      if (eventFilter === '__none__') {
        if (evIds.length > 0) return false;
      } else if (eventFilter !== 'all') {
        if (!evIds.includes(eventFilter)) return false;
      }
      if (q) {
        const evNames = evIds.map((id) => eventNameById.get(id) ?? '').join(' ');
        const hay = `${m.name} ${m.role} ${m.department} ${m.division} ${m.email} ${m.code} ${MEMBER_CATEGORY_LABELS[cat]} ${evNames}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [members, memberSearch, kategoriFilter, eventFilter, eventNameById]);

  // --- CSV Member Import State ---
  const [memberCsvText, setMemberCsvText] = useState('');
  const [memberReplace, setMemberReplace] = useState(false);
  const [memberPreview, setMemberPreview] = useState<MemberCsvPreview | null>(null);
  const [savingMembers, setSavingMembers] = useState(false);
  const [memberProgress, setMemberProgress] = useState<BulkJobProgress | null>(null);
  const [memberReport, setMemberReport] = useState<{
    succeeded: number;
    skipped: number;
    movedRaports: number;
    failed: BulkJobFailure[];
  } | null>(null);

  // --- CSV Assignment Import State ---
  const [assignCsvText, setAssignCsvText] = useState('');
  const [assignReplace, setAssignReplace] = useState(true);
  const [assignPreview, setAssignPreview] = useState<AssignmentCsvPreview | null>(null);
  const [savingAssigns, setSavingAssigns] = useState(false);
  const [assignProgress, setAssignProgress] = useState<BulkJobProgress | null>(null);
  const [assignReport, setAssignReport] = useState<{
    succeeded: number;
    skipped: number;
    failed: BulkJobFailure[];
  } | null>(null);

  // --- Manual Member Form ---
  const [editingMember, setEditingMember] = useState<AdminMember | null>(null);
  const [showMemberForm, setShowMemberForm] = useState(false);
  const [mCode, setMCode] = useState('');
  const [mName, setMName] = useState('');
  const [mRole, setMRole] = useState('');
  const [mDept, setMDept] = useState('');
  const [mDiv, setMDiv] = useState('');
  const [mEmail, setMEmail] = useState('');
  const [mWhatsapp, setMWhatsapp] = useState('');
  const [mKategori, setMKategori] = useState<MemberCategory>('staf');
  const [mLevel, setMLevel] = useState<MemberLevel | ''>('');
  const [mEventIds, setMEventIds] = useState<string[]>([]);
  const [mJoinDate, setMJoinDate] = useState('');
  const [mActive, setMActive] = useState(true);
  const [mInitialSnapshot, setMInitialSnapshot] = useState('');
  const [savingSingleMember, setSavingSingleMember] = useState(false);

  const memberFormDirty = useMemo(() => {
    if (!showMemberForm) return false;
    const current = JSON.stringify({
      code: mCode,
      name: mName,
      role: mRole,
      dept: mDept,
      div: mDiv,
      email: mEmail,
      wa: mWhatsapp,
      kategori: mKategori,
      level: mLevel,
      eventIds: [...mEventIds].sort(),
      joinDate: mJoinDate,
      active: mActive,
    });
    return current !== mInitialSnapshot;
  }, [showMemberForm, mCode, mName, mRole, mDept, mDiv, mEmail, mWhatsapp, mKategori, mLevel, mEventIds, mJoinDate, mActive, mInitialSnapshot]);

  // --- Manual Assignment Form ---
  const [newEvId, setNewEvId] = useState('');
  const [newEeId, setNewEeId] = useState('');
  const [newRel, setNewRel] = useState<RelationshipRole>('Teman Sebaya');
  const [savingSingleAsg, setSavingSingleAsg] = useState(false);
  const [asgSearch, setAsgSearch] = useState('');

  // --- Delete Single Member ---
  const [deleteTarget, setDeleteTarget] = useState<AdminMember | null>(null);
  const [deletingSingle, setDeletingSingle] = useState(false);
  const [syncingRaters, setSyncingRaters] = useState(false);

  const handleSyncRaters = async () => {
    setSyncingRaters(true);
    try {
      const result = await syncRaterStatusesForPeriod({
        periodId: period.id,
        members,
        assignments,
        responses,
      });
      clearMemberRatersCache();
      onNotify(
        'success',
        `Sinkronisasi selesai: ${result.raterLists} daftar penilai dan ${result.completedStatuses} status selesai diperbarui.`
      );
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setSyncingRaters(false);
    }
  };

  const handleDownloadMemberTemplate = () => {
    const sampleEv1 = sortedEvents[0]?.name ?? 'Aku Pintar 1';
    const sampleEv2 = sortedEvents.find((e) => e.type === 'projek')?.name ?? 'GTG';
    const sampleCombo = sampleEv1 && sampleEv2 && sampleEv1 !== sampleEv2 ? `${sampleEv1}|${sampleEv2}` : sampleEv1;
    downloadCsvFile(
      'template-anggota.csv',
      ['kode', 'nama', 'jabatan', 'departemen', 'divisi', 'email', 'whatsapp', 'kategori', 'event', 'tanggal_bergabung'],
      [
        ['7K3M-9P2X-4W8Q', 'Contoh Nama Satu', 'Executive Director', 'Board of Directors', 'Executive', 'nama1@gmail.com', '081234567890', 'tidak_dinilai', '', ''],
        ['8M4P-2R7T-9V3W', 'Contoh Direktur', 'Manager S&R', 'Human Resources', 'Supervision & Recruitment', 'dir@gmail.com', '081234567891', 'dirman', '', '2026-01-10'],
        ['9N5Q-3S8U-2X4Y', 'Contoh Nama Dua', 'Staff S&R', 'Human Resources', 'Supervision & Recruitment', 'nama2@gmail.com', '628987654321', 'staf', sampleCombo, '2026-02-01'],
      ]
    );
    onNotify('success', 'Template anggota.csv berhasil diunduh.');
  };

  const handleDownloadAssignmentTemplate = () => {
    downloadCsvFile(
      'template-pembagian.csv',
      ['nama_penilai', 'nama_dinilai', 'peran_yang_dinilai'],
      [
        ['Contoh Nama Satu', 'Contoh Nama Dua', 'Bawahan'],
        ['Contoh Nama Dua', 'Contoh Nama Satu', 'Atasan'],
      ]
    );
    onNotify('success', 'Template pembagian.csv berhasil diunduh.');
  };

  const handleConfirmDeleteSingle = async () => {
    if (!deleteTarget) return;
    setDeletingSingle(true);
    try {
      const target = deleteTarget;
      await deleteSingleMember({
        periodId: period.id,
        targetMember: target,
        allMembers: members,
        allAssignments: assignments,
        allResponses: responses,
      });
      clearMemberRatersCache();
      setDeleteTarget(null);
      if (onPatchData) {
        onPatchData((prev) => {
          const affectedIds = new Set(
            prev.assignments
              .filter((a) => a.evaluatorId === target.id || a.evaluateeId === target.id)
              .map((a) => a.id)
          );
          const nextMembers = prev.members.filter((m) => m.id !== target.id);
          const nextAssignments = prev.assignments.filter((a) => !affectedIds.has(a.id));
          const nextResponses = prev.responses.filter((r) => !affectedIds.has(r.assignmentId));
          const nextEmailLogs = { ...prev.emailLogs };
          delete nextEmailLogs[target.id];
          return {
            ...prev,
            period: {
              ...prev.period,
              memberCount: nextMembers.length,
              assignmentCount: nextAssignments.length,
            },
            members: nextMembers,
            assignments: nextAssignments,
            responses: nextResponses,
            emailLogs: nextEmailLogs,
          };
        });
      } else {
        await onRefresh();
      }
      onNotify('success', `Anggota "${target.name}" dan pembagian terkait berhasil dihapus.`);
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setDeletingSingle(false);
    }
  };

  const handleMemberFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? '');
      setMemberCsvText(text);
      setMemberPreview(parseAndValidateMembersCsv(text, members, memberReplace, sortedEvents));
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const handleAssignFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? '');
      setAssignCsvText(text);
      setAssignPreview(parseAndValidateAssignmentsCsv(text, members));
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const handleSaveMembersCsv = async (resume = false) => {
    if (!memberPreview || memberPreview.rows.length === 0) return;
    const validRows = memberPreview.rows.filter((r) => r.errors.length === 0);
    if (validRows.length === 0) {
      onNotify('error', 'Tidak ada baris valid untuk disimpan.');
      return;
    }
    const fingerprint = buildCsvFingerprint(memberCsvText, memberReplace ? 'replace' : 'merge');
    const saved = readBulkCheckpoint(period.id, 'members_csv');
    const skipKeys =
      saved && saved.fingerprint === fingerprint && (resume || saved.completedKeys.length > 0)
        ? new Set(saved.completedKeys)
        : new Set<string>();

    setSavingMembers(true);
    setMemberReport(null);
    setMemberProgress({ done: skipKeys.size, total: validRows.length, succeeded: 0, skipped: skipKeys.size, failed: 0, phase: 'Menyiapkan impor anggota' });
    try {
      const result = await importMembersFromPreview({
        periodId: period.id,
        rows: validRows,
        existingMembers: members,
        existingAssignments: assignments,
        existingResponses: responses,
        replaceExisting: memberReplace,
        skipKeys,
        onProgress: (p) => setMemberProgress(p),
        onChunkDone: (completedKeys, failed) => {
          saveBulkCheckpoint({
            periodId: period.id,
            jobType: 'members_csv',
            fingerprint,
            total: validRows.length,
            completedKeys,
            failed,
          });
        },
      });
      clearMemberRatersCache();
      if (onPatchData) {
        onPatchData((prev) => ({
          ...prev,
          period: {
            ...prev.period,
            memberCount: result.nextMembers.length,
            assignmentCount: result.nextAssignments.length,
          },
          members: result.nextMembers,
          assignments: result.nextAssignments,
        }));
      } else {
        await onRefresh();
      }
      if (result.failed.length > 0) {
        setMemberReport({
          succeeded: result.succeeded,
          skipped: result.skipped,
          movedRaports: result.movedRaports,
          failed: result.failed,
        });
        onNotify(
          'error',
          `${result.failed.length} baris anggota gagal disimpan. Klik "Lanjutkan" untuk mengulang bagian yang gagal.`
        );
      } else {
        clearBulkCheckpoint(period.id, 'members_csv');
        setMemberPreview(null);
        setMemberCsvText('');
        setMemberReport(null);
        const extraMoved = result.movedRaports > 0 ? ` (${result.movedRaports} raport terbit ikut dipindahkan)` : '';
        const extraSkip = result.skipped > 0 ? `, ${result.skipped} dilewati (sudah tersimpan sebelumnya)` : '';
        onNotify('success', `${result.succeeded} anggota berhasil disimpan${extraSkip}${extraMoved}.`);
      }
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setSavingMembers(false);
      setMemberProgress(null);
    }
  };

  const handleSaveAssignsCsv = async (resume = false) => {
    if (!assignPreview || assignPreview.rows.length === 0) return;
    const validRows = assignPreview.rows.filter((r) => r.errors.length === 0);
    if (validRows.length === 0) {
      onNotify('error', 'Tidak ada baris pembagian valid untuk disimpan.');
      return;
    }
    const fingerprint = buildCsvFingerprint(assignCsvText, assignReplace ? 'replace' : 'merge');
    const saved = readBulkCheckpoint(period.id, 'assignments_csv');
    const skipKeys =
      saved && saved.fingerprint === fingerprint && (resume || saved.completedKeys.length > 0)
        ? new Set(saved.completedKeys)
        : new Set<string>();

    setSavingAssigns(true);
    setAssignReport(null);
    setAssignProgress({ done: skipKeys.size, total: validRows.length, succeeded: 0, skipped: skipKeys.size, failed: 0, phase: 'Menyiapkan impor pembagian' });
    try {
      const result = await importAssignmentsFromPreview({
        periodId: period.id,
        rows: validRows,
        members,
        existingAssignments: assignments,
        existingResponses: responses,
        replaceExisting: assignReplace,
        skipKeys,
        onProgress: (p) => setAssignProgress(p),
        onChunkDone: (completedKeys, failed) => {
          saveBulkCheckpoint({
            periodId: period.id,
            jobType: 'assignments_csv',
            fingerprint,
            total: validRows.length,
            completedKeys,
            failed,
          });
        },
      });
      clearMemberRatersCache();
      if (onPatchData) {
        onPatchData((prev) => ({
          ...prev,
          period: {
            ...prev.period,
            assignmentCount: result.nextAssignments.length,
          },
          assignments: result.nextAssignments,
        }));
      } else {
        await onRefresh();
      }
      if (result.failed.length > 0) {
        setAssignReport({
          succeeded: result.succeeded,
          skipped: result.skipped,
          failed: result.failed,
        });
        onNotify(
          'error',
          `${result.failed.length} pembagian gagal disimpan. Klik "Lanjutkan" untuk mengulang bagian yang gagal.`
        );
      } else {
        clearBulkCheckpoint(period.id, 'assignments_csv');
        setAssignPreview(null);
        setAssignCsvText('');
        setAssignReport(null);
        const extraSkip = result.skipped > 0 ? ` (${result.skipped} dilewati karena sudah tersimpan sebelumnya)` : '';
        onNotify('success', `${result.succeeded} pembagian penilai-dinilai berhasil disimpan${extraSkip}.`);
      }
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setSavingAssigns(false);
      setAssignProgress(null);
    }
  };

  const openAddMember = () => {
    const used = new Set(members.map((m) => m.code));
    const code = generateRandomAccessCode(used);
    setEditingMember(null);
    setMCode(code);
    setMName('');
    setMRole('');
    setMDept('');
    setMDiv('');
    setMEmail('');
    setMWhatsapp('');
    setMKategori('staf');
    setMLevel('');
    setMEventIds([]);
    setMJoinDate('');
    setMActive(true);
    setMInitialSnapshot(
      JSON.stringify({
        code,
        name: '',
        role: '',
        dept: '',
        div: '',
        email: '',
        wa: '',
        kategori: 'staf',
        level: '',
        eventIds: [],
        joinDate: '',
        active: true,
      })
    );
    setShowMemberForm(true);
  };

  const openEditMember = (m: AdminMember) => {
    const cat = getMemberCategory(m);
    const resolvedLvl = resolveMemberLevel(m);
    const evIds = cat === 'staf' ? getMemberEventIds(m) : [];
    const jDate = m.joinDate ?? '';
    setEditingMember(m);
    setMCode(m.code);
    setMName(m.name);
    setMRole(m.role);
    setMDept(m.department);
    setMDiv(m.division);
    setMEmail(m.email);
    setMWhatsapp(m.whatsapp ?? '');
    setMKategori(cat);
    setMLevel(resolvedLvl);
    setMEventIds(evIds);
    setMJoinDate(jDate);
    setMActive(m.active);
    setMInitialSnapshot(
      JSON.stringify({
        code: m.code,
        name: m.name,
        role: m.role,
        dept: m.department,
        div: m.division,
        email: m.email,
        wa: m.whatsapp ?? '',
        kategori: cat,
        level: resolvedLvl,
        eventIds: [...evIds].sort(),
        joinDate: jDate,
        active: m.active,
      })
    );
    setShowMemberForm(true);
  };

  const handleSaveSingleMember = async (e: FormEvent) => {
    e.preventDefault();
    if (!mName.trim()) {
      onNotify('error', 'Nama anggota wajib diisi.');
      return;
    }
    setSavingSingleMember(true);
    try {
      const updatedMember = await saveMember({
        periodId: period.id,
        member: {
          id: editingMember?.id,
          code: mCode.trim(),
          name: mName.trim(),
          role: mRole.trim(),
          department: mDept.trim(),
          division: mDiv.trim(),
          email: mEmail.trim(),
          whatsapp: mWhatsapp.trim(),
          kategori: mKategori,
          level: mLevel,
          eventIds: mKategori === 'staf' ? mEventIds : [],
          joinDate: mJoinDate.trim(),
          active: mActive,
        },
        allMembers: members,
        allAssignments: assignments,
        allResponses: responses,
      });
      clearMemberRatersCache();
      setShowMemberForm(false);
      if (onPatchData) {
        onPatchData((prev) => {
          const exists = prev.members.some((m) => m.id === updatedMember.id);
          const nextMembers = (
            exists
              ? prev.members.map((m) => (m.id === updatedMember.id ? updatedMember : m))
              : [...prev.members, updatedMember]
          ).sort((a, b) => a.name.localeCompare(b.name, 'id'));
          return {
            ...prev,
            period: { ...prev.period, memberCount: nextMembers.length },
            members: nextMembers,
          };
        });
      } else {
        await onRefresh();
      }
      onNotify('success', editingMember ? 'Data anggota diperbarui.' : 'Anggota baru ditambahkan.');
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setSavingSingleMember(false);
    }
  };

  const handleToggleActive = async (m: AdminMember) => {
    try {
      const updatedMember = await saveMember({
        periodId: period.id,
        member: {
          id: m.id,
          code: m.code,
          name: m.name,
          role: m.role,
          department: m.department,
          division: m.division,
          email: m.email,
          whatsapp: m.whatsapp ?? '',
          kategori: getMemberCategory(m),
          level: m.level,
          eventIds: getMemberEventIds(m),
          joinDate: m.joinDate ?? '',
          active: !m.active,
        },
        allMembers: members,
        allAssignments: assignments,
        allResponses: responses,
      });
      if (onPatchData) {
        onPatchData((prev) => ({
          ...prev,
          members: prev.members.map((item) => (item.id === updatedMember.id ? updatedMember : item)),
        }));
      } else {
        await onRefresh();
      }
      onNotify('success', `${m.name} kini ${!m.active ? 'aktif' : 'nonaktif'}.`);
    } catch (err) {
      onNotify('error', formatReadableError(err));
    }
  };

  const handleAddManualAssignment = async (e: FormEvent) => {
    e.preventDefault();
    const ev = members.find((m) => m.id === newEvId);
    const ee = members.find((m) => m.id === newEeId);
    if (!ev || !ee) {
      onNotify('error', 'Pilih penilai dan yang dinilai.');
      return;
    }
    setSavingSingleAsg(true);
    try {
      const nextObj = await addOrUpdateAssignment({
        periodId: period.id,
        evaluator: ev,
        evaluatee: ee,
        relationship: newRel,
        allMembers: members,
        allAssignments: assignments,
        allResponses: responses,
      });
      clearMemberRatersCache();
      setNewEeId('');
      if (onPatchData) {
        onPatchData((prev) => {
          const exists = prev.assignments.some((a) => a.id === nextObj.id);
          const nextAssignments = (
            exists
              ? prev.assignments.map((a) => (a.id === nextObj.id ? nextObj : a))
              : [...prev.assignments, nextObj]
          ).sort((a, b) => a.evaluatorName.localeCompare(b.evaluatorName, 'id'));
          return {
            ...prev,
            period: { ...prev.period, assignmentCount: nextAssignments.length },
            assignments: nextAssignments,
          };
        });
      } else {
        await onRefresh();
      }
      onNotify('success', `Pembagian ${ev.name} → ${ee.name} disimpan.`);
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setSavingSingleAsg(false);
    }
  };

  const handleDeleteAssignment = async (assignmentId: string) => {
    try {
      await removeAssignment({
        periodId: period.id,
        assignmentId,
        allMembers: members,
        allAssignments: assignments,
        allResponses: responses,
      });
      clearMemberRatersCache();
      if (onPatchData) {
        onPatchData((prev) => {
          const nextAssignments = prev.assignments.filter((a) => a.id !== assignmentId);
          return {
            ...prev,
            period: { ...prev.period, assignmentCount: nextAssignments.length },
            assignments: nextAssignments,
          };
        });
      } else {
        await onRefresh();
      }
      onNotify('success', 'Pasangan pembagian dihapus.');
    } catch (err) {
      onNotify('error', formatReadableError(err));
    }
  };

  const filteredAssignments = useMemo(() => {
    const q = asgSearch.trim().toLowerCase();
    if (!q) return assignments;
    return assignments.filter(
      (a) =>
        a.evaluatorName.toLowerCase().includes(q) ||
        a.evaluateeName.toLowerCase().includes(q) ||
        a.relationship.toLowerCase().includes(q)
    );
  }, [assignments, asgSearch]);

  return (
    <div className="space-y-5">
      {/* Sub-navigation tabs + Sync button */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-[#E8EEF6] rounded-xl">
          {(mode === 'members_only'
            ? ([
                { key: 'members', label: `Anggota (${members.length})` },
                { key: 'import', label: 'Impor CSV Anggota' },
              ] as const)
            : mode === 'assignments_only'
              ? ([
                  { key: 'assignments', label: `Pembagian (${assignments.length})` },
                  { key: 'import', label: 'Impor CSV Pembagian' },
                ] as const)
              : ([
                  { key: 'import', label: 'Impor CSV' },
                  { key: 'members', label: `Anggota (${members.length})` },
                  { key: 'assignments', label: `Pembagian (${assignments.length})` },
                ] as const)
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setSubTab(tab.key)}
              className={`min-h-[36px] px-4 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                subTab === tab.key ? 'bg-white text-[#0F2544] shadow-sm' : 'text-[#334E68] hover:text-[#0F2544]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={handleSyncRaters}
          disabled={syncingRaters || members.length === 0}
          className="min-h-[40px] px-4 rounded-xl border border-[#0B6B63]/40 bg-[#ECFDF9] hover:bg-[#CCFBF1] text-[#0B6B63] text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
          title="Sinkronkan daftar penilai dan status selesai ke seluruh anggota termasuk data lama"
        >
          <RefreshCw className={`w-4 h-4 ${syncingRaters ? 'animate-spin' : ''}`} />
          <span>{syncingRaters ? 'Menyinkronkan...' : 'Sinkronkan'}</span>
        </button>
      </div>

      {/* --- SUB TAB 1: IMPOR CSV --- */}
      {subTab === 'import' && (
        <div className="space-y-6">
          {/* Import anggota.csv */}
          {mode !== 'assignments_only' && (
          <section className="ios-card-form p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[#0F2544]">
                  {mode === 'members_only' ? 'Impor Data Anggota (anggota.csv)' : '1. Impor Data Anggota (anggota.csv)'}
                </h3>
                <p className="mt-1 text-xs sm:text-sm text-[#4A607A]">
                  Format kolom: <span className="font-mono text-xs">kode, nama, jabatan, departemen, divisi, email, whatsapp, kategori, event</span>.
                  Kategori: <span className="font-mono text-xs">staf</span> / <span className="font-mono text-xs">dirman</span> / <span className="font-mono text-xs">tidak_dinilai</span>.
                  Beberapa event dipisah tanda <span className="font-mono text-xs">|</span> (mis. <span className="font-mono text-xs">Aku Pintar 1|GTG</span>).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleDownloadMemberTemplate}
                  className="min-h-[42px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#0F2544] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Download className="w-4 h-4" />
                  <span>Unduh Template</span>
                </button>
                <label className="min-h-[42px] px-4 rounded-xl bg-[#0F2544] hover:bg-[#17345D] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors">
                  <Upload className="w-4 h-4" />
                  <span>Pilih File CSV</span>
                  <input type="file" accept=".csv,text/csv" className="hidden" onChange={handleMemberFile} />
                </label>
              </div>
            </div>

            <p className="text-[11px] text-[#64748B] leading-relaxed">
              Tips Excel/Sheets: format kolom <strong>kode</strong> sebagai <em>Teks (Plain Text)</em> agar angka 0 di depan tidak hilang.
              {sortedEvents.length === 0 ? (
                <span className="text-[#B45309]"> Belum ada event terdaftar di periode ini — tambahkan event di tab Raport → Pertemuan sebelum mengisi kolom event.</span>
              ) : (
                <span> Event terdaftar: <strong>{sortedEvents.map((e) => e.name).join(', ')}</strong>.</span>
              )}
            </p>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#4A607A]">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={memberReplace}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setMemberReplace(checked);
                    if (memberCsvText.trim()) {
                      setMemberPreview(parseAndValidateMembersCsv(memberCsvText, members, checked, sortedEvents));
                    }
                  }}
                  className="rounded border-[#CBD5E1] text-[#0D9488] focus:ring-[#0D9488]"
                />
                <span>Ganti seluruh daftar anggota yang ada (tidak disarankan jika sudah ada nilai masuk)</span>
              </label>
            </div>

            <Modal
              open={Boolean(memberPreview)}
              onClose={() => setMemberPreview(null)}
              title="Pratinjau Impor Anggota (CSV)"
              subtitle={
                memberPreview && !memberPreview.headerError
                  ? `${memberPreview.rows.filter((r) => r.errors.length === 0).length} valid · ${memberPreview.errorCount} error · ${memberPreview.warningCount} peringatan`
                  : 'Periksa validasi berkas CSV sebelum menyimpan.'
              }
              size="4xl"
              busy={savingMembers}
              footer={
                memberPreview && !memberPreview.headerError ? (
                  <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm">
                      <span className="inline-flex items-center gap-1.5 text-[#0F766E] font-semibold">
                        <CheckCircle2 className="w-4 h-4" />
                        {memberPreview.rows.filter((r) => r.errors.length === 0).length} valid
                      </span>
                      {memberPreview.errorCount > 0 && (
                        <span className="inline-flex items-center gap-1.5 text-[#B91C1C] font-semibold">
                          <AlertCircle className="w-4 h-4" />
                          {memberPreview.errorCount} error
                        </span>
                      )}
                      {memberPreview.warningCount > 0 && (
                        <span className="inline-flex items-center gap-1.5 text-[#B45309] font-semibold">
                          <AlertTriangle className="w-4 h-4" />
                          {memberPreview.warningCount} peringatan
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={savingMembers}
                        onClick={() => {
                          if (memberReport?.failed.length) {
                            clearBulkCheckpoint(period.id, 'members_csv');
                          }
                          setMemberReport(null);
                          setMemberPreview(null);
                        }}
                        className="min-h-[40px] px-4 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-sm font-medium text-[#334E68] cursor-pointer disabled:opacity-50"
                      >
                        {memberReport?.failed.length ? 'Tutup & Reset' : 'Batal'}
                      </button>
                      <button
                        type="button"
                        disabled={
                          savingMembers ||
                          memberPreview.rows.filter((r) => r.errors.length === 0).length === 0
                        }
                        onClick={() => handleSaveMembersCsv(Boolean(memberReport?.failed.length))}
                        className="min-h-[40px] px-5 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {savingMembers
                          ? `Menyimpan ${memberProgress ? `${memberProgress.done}/${memberProgress.total}` : '...'}`
                          : memberReport?.failed.length
                            ? `Lanjutkan (${memberReport.failed.length} gagal)`
                            : 'Simpan Baris Valid'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setMemberPreview(null)}
                      className="min-h-[40px] px-4 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-sm font-medium text-[#334E68] cursor-pointer"
                    >
                      Tutup
                    </button>
                  </div>
                )
              }
            >
              {memberPreview?.headerError ? (
                <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#991B1B] flex items-start gap-2.5">
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                  <span>{memberPreview.headerError}</span>
                </div>
              ) : memberPreview ? (
                <div className="space-y-3">
                  {memberProgress && (
                    <div className="p-3 rounded-xl bg-[#F0FDFA] border border-[#99F6E4] space-y-1.5 text-xs text-[#0F766E]">
                      <div className="flex items-center justify-between font-semibold tabular-nums">
                        <span>{memberProgress.phase}...</span>
                        <span>{memberProgress.done}/{memberProgress.total}</span>
                      </div>
                      <div className="h-2 rounded-full bg-[#CCFBF1] overflow-hidden">
                        <div
                          className="h-full bg-[#0D9488] transition-all"
                          style={{ width: `${memberProgress.total > 0 ? Math.min(100, Math.round((memberProgress.done / memberProgress.total) * 100)) : 0}%` }}
                        />
                      </div>
                    </div>
                  )}
                  {memberReport && memberReport.failed.length > 0 && (
                    <div className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] space-y-2 text-xs text-[#991B1B]">
                      <div className="font-semibold">
                        Sebagian belum tersimpan: {memberReport.succeeded} berhasil, {memberReport.skipped} dilewati, {memberReport.failed.length} gagal. Klik <em>Lanjutkan</em> untuk mencoba ulang bagian yang gagal saja (tanpa duplikat).
                      </div>
                      <ul className="max-h-32 overflow-y-auto list-disc pl-4 space-y-0.5">
                        {memberReport.failed.map((f) => (
                          <li key={f.id}>
                            <strong>{f.label}:</strong> {f.error}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <div className="overflow-x-auto border border-[#DCE3EC] rounded-xl bg-white">
                  <table className="w-full text-left text-xs sm:text-sm border-collapse">
                    <thead className="bg-[#F8FAFC] sticky top-0 border-b border-[#DCE3EC]">
                      <tr>
                        <th className="py-2.5 px-3 font-semibold text-[#334E68]">Baris</th>
                        <th className="py-2.5 px-3 font-semibold text-[#334E68]">Kode</th>
                        <th className="py-2.5 px-3 font-semibold text-[#334E68]">Nama</th>
                        <th className="py-2.5 px-3 font-semibold text-[#334E68]">Kategori</th>
                        <th className="py-2.5 px-3 font-semibold text-[#334E68]">Event</th>
                        <th className="py-2.5 px-3 font-semibold text-[#334E68]">Tgl Gabung</th>
                        <th className="py-2.5 px-3 font-semibold text-[#334E68]">Dept / Divisi</th>
                        <th className="py-2.5 px-3 font-semibold text-[#334E68]">Validasi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EDF2F7]">
                      {memberPreview.rows.map((r) => (
                        <tr key={r.rowIndex} className={r.errors.length > 0 ? 'bg-[#FEF2F2]/75' : ''}>
                          <td className="py-2.5 px-3 font-mono tabular-nums">{r.rowIndex}</td>
                          <td className="py-2.5 px-3 font-mono font-semibold text-[#0F2544]">{r.kode}</td>
                          <td className="py-2.5 px-3 font-medium text-[#0F2544]">{r.nama}</td>
                          <td className="py-2.5 px-3 text-[#334E68] whitespace-nowrap">
                            {MEMBER_CATEGORY_LABELS[r.kategori] ?? r.kategoriRaw}
                          </td>
                          <td className="py-2.5 px-3 text-[#4A607A]">
                            {r.eventNames.length > 0 ? r.eventNames.join(', ') : r.eventRaw || '—'}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-xs text-[#4A607A] whitespace-nowrap">
                            {r.joinDate || 'Sejak awal'}
                          </td>
                          <td className="py-2.5 px-3 text-[#4A607A]">
                            {r.departemen}
                            {r.divisi ? ` / ${r.divisi}` : ''}
                          </td>
                          <td className="py-2.5 px-3">
                            {r.errors.length > 0 ? (
                              <span className="text-[#B91C1C] font-medium">{r.errors.join(' ')}</span>
                            ) : r.warnings.length > 0 ? (
                              <span className="text-[#B45309]">{r.warnings.join(' ')}</span>
                            ) : (
                              <span className="text-[#0F766E] font-medium">Siap disimpan</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                </div>
              ) : null}
            </Modal>
          </section>
          )}

          {/* Import pembagian.csv */}
          {mode !== 'members_only' && (
          <section className="ios-card-form p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[#0F2544]">
                  {mode === 'assignments_only' ? 'Impor Pembagian Penilai (pembagian.csv)' : '2. Impor Pembagian Penilai (pembagian.csv)'}
                </h3>
                <p className="mt-1 text-xs sm:text-sm text-[#4A607A]">
                  Format kolom: <span className="font-mono text-xs">nama_penilai, nama_dinilai, peran_yang_dinilai</span>{' '}
                  (Atasan / Teman Sebaya / Bawahan). Sistem mengikuti isi file persis tanpa membuat aturan sendiri.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleDownloadAssignmentTemplate}
                  className="min-h-[42px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#0F2544] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Download className="w-4 h-4" />
                  <span>Unduh Template</span>
                </button>
                <label
                  className={`min-h-[42px] px-4 rounded-xl text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
                    members.length === 0
                      ? 'bg-[#94A3B8] cursor-not-allowed'
                      : 'bg-[#0F2544] hover:bg-[#17345D] cursor-pointer'
                  }`}
                >
                  <Upload className="w-4 h-4" />
                  <span>Pilih File CSV</span>
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    disabled={members.length === 0}
                    className="hidden"
                    onChange={handleAssignFile}
                  />
                </label>
              </div>
            </div>

            {members.length === 0 && (
              <p className="text-xs text-[#B45309]">
                Unggah data anggota terlebih dahulu agar nama penilai &amp; yang dinilai dapat divalidasi.
              </p>
            )}

            <label className="inline-flex items-center gap-2 text-xs text-[#4A607A] cursor-pointer">
              <input
                type="checkbox"
                checked={assignReplace}
                onChange={(e) => setAssignReplace(e.target.checked)}
                className="rounded border-[#CBD5E1] text-[#0D9488] focus:ring-[#0D9488]"
              />
              <span>Ganti seluruh daftar pembagian sebelumnya dengan isi CSV ini</span>
            </label>

            <Modal
              open={Boolean(assignPreview)}
              onClose={() => setAssignPreview(null)}
              title="Pratinjau Impor Pembagian Penilai (CSV)"
              subtitle={
                assignPreview && !assignPreview.headerError
                  ? `${assignPreview.rows.filter((r) => r.errors.length === 0).length} valid · ${assignPreview.errorCount} error`
                  : 'Periksa validasi pembagian penilai sebelum menyimpan.'
              }
              size="4xl"
              busy={savingAssigns}
              footer={
                assignPreview && !assignPreview.headerError ? (
                  <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm">
                      <span className="inline-flex items-center gap-1.5 text-[#0F766E] font-semibold">
                        <CheckCircle2 className="w-4 h-4" />
                        {assignPreview.rows.filter((r) => r.errors.length === 0).length} valid
                      </span>
                      {assignPreview.errorCount > 0 && (
                        <span className="inline-flex items-center gap-1.5 text-[#B91C1C] font-semibold">
                          <AlertCircle className="w-4 h-4" />
                          {assignPreview.errorCount} error
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={savingAssigns}
                        onClick={() => {
                          if (assignReport?.failed.length) {
                            clearBulkCheckpoint(period.id, 'assignments_csv');
                          }
                          setAssignReport(null);
                          setAssignPreview(null);
                        }}
                        className="min-h-[40px] px-4 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-sm font-medium text-[#334E68] cursor-pointer disabled:opacity-50"
                      >
                        {assignReport?.failed.length ? 'Tutup & Reset' : 'Batal'}
                      </button>
                      <button
                        type="button"
                        disabled={
                          savingAssigns ||
                          assignPreview.rows.filter((r) => r.errors.length === 0).length === 0
                        }
                        onClick={() => handleSaveAssignsCsv(Boolean(assignReport?.failed.length))}
                        className="min-h-[40px] px-5 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {savingAssigns
                          ? `Menyimpan ${assignProgress ? `${assignProgress.done}/${assignProgress.total}` : '...'}`
                          : assignReport?.failed.length
                            ? `Lanjutkan (${assignReport.failed.length} gagal)`
                            : 'Simpan Pembagian Valid'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setAssignPreview(null)}
                      className="min-h-[40px] px-4 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-sm font-medium text-[#334E68] cursor-pointer"
                    >
                      Tutup
                    </button>
                  </div>
                )
              }
            >
              {assignPreview?.headerError ? (
                <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#991B1B] flex items-start gap-2.5">
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                  <span>{assignPreview.headerError}</span>
                </div>
              ) : assignPreview ? (
                <div className="space-y-3">
                  {assignProgress && (
                    <div className="p-3 rounded-xl bg-[#F0FDFA] border border-[#99F6E4] space-y-1.5 text-xs text-[#0F766E]">
                      <div className="flex items-center justify-between font-semibold tabular-nums">
                        <span>{assignProgress.phase}...</span>
                        <span>{assignProgress.done}/{assignProgress.total}</span>
                      </div>
                      <div className="h-2 rounded-full bg-[#CCFBF1] overflow-hidden">
                        <div
                          className="h-full bg-[#0D9488] transition-all"
                          style={{ width: `${assignProgress.total > 0 ? Math.min(100, Math.round((assignProgress.done / assignProgress.total) * 100)) : 0}%` }}
                        />
                      </div>
                    </div>
                  )}
                  {assignReport && assignReport.failed.length > 0 && (
                    <div className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] space-y-2 text-xs text-[#991B1B]">
                      <div className="font-semibold">
                        Sebagian belum tersimpan: {assignReport.succeeded} berhasil, {assignReport.skipped} dilewati, {assignReport.failed.length} gagal. Klik <em>Lanjutkan</em> untuk mencoba ulang bagian yang gagal saja (tanpa duplikat).
                      </div>
                      <ul className="max-h-32 overflow-y-auto list-disc pl-4 space-y-0.5">
                        {assignReport.failed.map((f) => (
                          <li key={f.id}>
                            <strong>{f.label}:</strong> {f.error}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <div className="overflow-x-auto border border-[#DCE3EC] rounded-xl bg-white">
                  <table className="w-full text-left text-xs sm:text-sm border-collapse">
                    <thead className="bg-[#F8FAFC] sticky top-0 border-b border-[#DCE3EC]">
                      <tr>
                        <th className="py-2.5 px-3 font-semibold text-[#334E68]">Baris</th>
                        <th className="py-2.5 px-3 font-semibold text-[#334E68]">Penilai</th>
                        <th className="py-2.5 px-3 font-semibold text-[#334E68]">Yang Dinilai</th>
                        <th className="py-2.5 px-3 font-semibold text-[#334E68]">Peran</th>
                        <th className="py-2.5 px-3 font-semibold text-[#334E68]">Validasi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EDF2F7]">
                      {assignPreview.rows.map((r) => (
                        <tr key={r.rowIndex} className={r.errors.length > 0 ? 'bg-[#FEF2F2]/60' : ''}>
                          <td className="py-2.5 px-3 font-mono tabular-nums">{r.rowIndex}</td>
                          <td className="py-2.5 px-3 font-medium text-[#0F2544]">{r.nama_penilai}</td>
                          <td className="py-2.5 px-3 font-medium text-[#0F2544]">{r.nama_dinilai}</td>
                          <td className="py-2.5 px-3 text-[#4A607A]">{r.normalizedRole ?? r.peran_yang_dinilai}</td>
                          <td className="py-2.5 px-3">
                            {r.errors.length > 0 ? (
                              <span className="text-[#B91C1C] font-medium">{r.errors.join(' ')}</span>
                            ) : r.warnings.length > 0 ? (
                              <span className="text-[#B45309]">{r.warnings.join(' ')}</span>
                            ) : (
                              <span className="text-[#0F766E] font-medium">Siap disimpan</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                </div>
              ) : null}
            </Modal>
          </section>
          )}
        </div>
      )}

      {/* --- SUB TAB 2: KELOLA ANGGOTA --- */}
      {subTab === 'members' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-bold text-[#0F2544]">Kelola Anggota</h3>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={openAddMember}
                className="min-h-[40px] px-4 rounded-xl bg-[#0F2544] hover:bg-[#17345D] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Tambah Anggota</span>
              </button>
            </div>
          </div>

          <Modal
            open={showMemberForm}
            onClose={() => setShowMemberForm(false)}
            title={editingMember ? 'Ubah Data Anggota' : 'Tambah Anggota Baru'}
            subtitle={editingMember ? `${editingMember.name} · Kode ${editingMember.code}` : 'Isi identitas dan kode akses XXXX-XXXX-XXXX.'}
            size="2xl"
            busy={savingSingleMember}
            isDirty={memberFormDirty}
            footer={
              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-[14px] font-medium text-[#0F2544] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={mActive}
                    onChange={(e) => setMActive(e.target.checked)}
                    className="w-4 h-4 accent-[#0D9488]"
                  />
                  <span>Anggota Aktif</span>
                </label>
                <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2.5">
                  <button
                    type="button"
                    disabled={savingSingleMember}
                    onClick={() => setShowMemberForm(false)}
                    className="ios-btn ios-btn-secondary w-full sm:w-auto min-h-[44px]"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    form="member-edit-form"
                    disabled={savingSingleMember}
                    className="ios-btn ios-btn-primary w-full sm:w-auto min-h-[44px]"
                  >
                    {savingSingleMember ? 'Menyimpan...' : 'Simpan'}
                  </button>
                </div>
              </div>
            }
          >
            <form id="member-edit-form" onSubmit={handleSaveSingleMember} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[14px] font-semibold text-[#0F2544] mb-1">Kode Akses (XXXX-XXXX-XXXX) *</label>
                  <input
                    required
                    maxLength={24}
                    value={mCode}
                    onChange={(e) => setMCode(e.target.value.replace(/[^a-zA-Z0-9\s-]/g, '').toUpperCase().slice(0, 24))}
                    placeholder="7K3M-9P2X-4W8Q"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white font-mono text-[15px] text-[#0F2544] focus:outline-none focus:border-[#0D9488]"
                  />
                </div>
                <div>
                  <label className="block text-[14px] font-semibold text-[#0F2544] mb-1">Nama Lengkap *</label>
                  <input
                    required
                    value={mName}
                    onChange={(e) => setMName(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white text-[16px] text-[#0F2544] focus:outline-none focus:border-[#0D9488]"
                  />
                </div>
                <div>
                  <label className="block text-[14px] font-semibold text-[#0F2544] mb-1">Jabatan</label>
                  <input
                    value={mRole}
                    onChange={(e) => setMRole(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white text-[16px] text-[#0F2544] focus:outline-none focus:border-[#0D9488]"
                  />
                </div>
                <div>
                  <label className="block text-[14px] font-semibold text-[#0F2544] mb-1">Departemen</label>
                  <input
                    value={mDept}
                    onChange={(e) => setMDept(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white text-[16px] text-[#0F2544] focus:outline-none focus:border-[#0D9488]"
                  />
                </div>
                <div>
                  <label className="block text-[14px] font-semibold text-[#0F2544] mb-1">Divisi</label>
                  <input
                    value={mDiv}
                    onChange={(e) => setMDiv(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white text-[16px] text-[#0F2544] focus:outline-none focus:border-[#0D9488]"
                  />
                </div>
                <div>
                  <label className="block text-[14px] font-semibold text-[#0F2544] mb-1">Email</label>
                  <input
                    type="email"
                    value={mEmail}
                    onChange={(e) => setMEmail(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white text-[16px] text-[#0F2544] focus:outline-none focus:border-[#0D9488]"
                  />
                </div>
                <div>
                  <label className="block text-[14px] font-semibold text-[#0F2544] mb-1">
                    WhatsApp (opsional)
                  </label>
                  <input
                    type="tel"
                    inputMode="tel"
                    value={mWhatsapp}
                    onChange={(e) => setMWhatsapp(e.target.value)}
                    placeholder="081234567890"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white font-mono text-[16px] text-[#0F2544] focus:outline-none focus:border-[#0D9488]"
                  />
                </div>
                <div>
                  <label className="block text-[14px] font-semibold text-[#0F2544] mb-1">
                    Tanggal Bergabung (opsional)
                  </label>
                  <input
                    type="date"
                    value={mJoinDate}
                    onChange={(e) => setMJoinDate(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white text-[15px] text-[#0F2544] focus:outline-none focus:border-[#0D9488]"
                  />
                  <p className="mt-1 text-[11px] text-[#64748B]">
                    Kosong = sejak awal periode. Pertemuan sebelum tanggal ini tidak dihitung.
                  </p>
                </div>
                <div className="sm:col-span-2 pt-2 border-t border-[#E2E8F0]">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-[14px] font-semibold text-[#0F2544]">
                      Level Jabatan (untuk Peringkat)
                    </label>
                    <button
                      type="button"
                      onClick={() => setMLevel(detectMemberLevel(mRole))}
                      className="text-xs font-semibold text-[#0B6B63] underline cursor-pointer"
                    >
                      Deteksi dari jabatan
                    </button>
                  </div>
                  <select
                    value={mLevel}
                    onChange={(e) => setMLevel(e.target.value as MemberLevel | '')}
                    className={`w-full min-h-[44px] px-3.5 rounded-xl border bg-white text-[15px] text-[#0F2544] focus:outline-none focus:border-[#0D9488] ${
                      !mLevel && mKategori !== 'tidak_dinilai' ? 'border-[#D97706] bg-[#FFFBEB]' : 'border-[#CBD5E1]'
                    }`}
                  >
                    <option value="">Belum dikenali — pilih manual</option>
                    {MEMBER_LEVEL_OPTIONS.map((lvl) => (
                      <option key={lvl} value={lvl}>
                        {lvl}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[12px] text-[#52637A]">
                    {mLevel === 'Executive Director'
                      ? 'Executive Director hanya ikut Anggota Terbaik (tidak ikut Direktur, Staff, atau Departemen).'
                      : !mLevel && mKategori !== 'tidak_dinilai'
                        ? 'Jabatan belum dikenali otomatis. Silakan pilih level yang sesuai.'
                        : 'Diisi otomatis dari jabatan dan bisa diubah bila diperlukan.'}
                  </p>
                </div>
                <div className="sm:col-span-2 pt-2 border-t border-[#E2E8F0]">
                  <label className="block text-[14px] font-semibold text-[#0F2544] mb-1.5">
                    Kategori Kehadiran &amp; Keaktifan
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(['staf', 'dirman', 'tidak_dinilai'] as const).map((cat) => (
                      <label
                        key={cat}
                        className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-sm font-medium cursor-pointer transition-colors ${
                          mKategori === cat
                            ? 'border-[#0D9488] bg-[#ECFDF9] text-[#0F2544]'
                            : 'border-[#CBD5E1] bg-white text-[#4A607A] hover:bg-[#F8FAFC]'
                        }`}
                      >
                        <input
                          type="radio"
                          name="member-kategori"
                          checked={mKategori === cat}
                          onChange={() => {
                            setMKategori(cat);
                            if (cat !== 'staf') setMEventIds([]);
                          }}
                          className="accent-[#0D9488]"
                        />
                        <span>{MEMBER_CATEGORY_LABELS[cat]}</span>
                      </label>
                    ))}
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[14px] font-semibold text-[#0F2544] mb-1.5">
                    Event yang Diikuti (Program &amp; Projek)
                  </label>
                  {mKategori !== 'staf' ? (
                    <p className="text-xs text-[#64748B] bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3.5 py-2.5">
                      {mKategori === 'dirman'
                        ? 'Direktur & Manajer tidak mengikuti event Program maupun Projek.'
                        : 'Anggota dengan kategori Tidak Dinilai tidak mengikuti perhitungan pertemuan.'}
                    </p>
                  ) : sortedEvents.length === 0 ? (
                    <p className="text-xs text-[#64748B] bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3.5 py-2.5">
                      Belum ada event di periode ini. Tambahkan event terlebih dahulu melalui tab Raport → Pertemuan.
                    </p>
                  ) : (
                    <div className="space-y-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-3.5">
                      {(['program', 'projek'] as const).map((typeKey) => {
                        const groupEvents = sortedEvents.filter((ev) => ev.type === typeKey);
                        if (groupEvents.length === 0) return null;
                        return (
                          <div key={typeKey}>
                            <p className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] mb-1.5">
                              {typeKey === 'program' ? 'Program' : 'Projek'}
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {groupEvents.map((ev) => {
                                const checked = mEventIds.includes(ev.id);
                                return (
                                  <label
                                    key={ev.id}
                                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                                      checked
                                        ? 'border-[#0D9488] bg-white text-[#0F2544]'
                                        : 'border-[#CBD5E1] bg-white/70 text-[#4A607A] hover:bg-white'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={(e) => {
                                        if (e.target.checked) {
                                          setMEventIds((prev) => Array.from(new Set([...prev, ev.id])));
                                        } else {
                                          setMEventIds((prev) => prev.filter((id) => id !== ev.id));
                                        }
                                      }}
                                      className="accent-[#0D9488]"
                                    />
                                    <span>{ev.name}</span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                      <p className="text-[11px] text-[#64748B]">
                        Staf dapat mengikuti 0, 1, atau banyak event sekaligus (Program maupun Projek).
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </form>
          </Modal>

          {/* Filter Bar */}
          {members.length > 0 && (
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                type="search"
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                placeholder="Cari nama, kode, jabatan, event..."
                className="w-full sm:w-64 min-h-[38px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white text-xs sm:text-sm"
              />
              <select
                value={kategoriFilter}
                onChange={(e) => setKategoriFilter(e.target.value as 'all' | MemberCategory)}
                className="min-h-[38px] px-3 rounded-xl border border-[#CBD5E1] bg-white text-xs sm:text-sm text-[#0F2544]"
                aria-label="Filter kategori anggota"
              >
                <option value="all">Semua Kategori</option>
                <option value="staf">Staf</option>
                <option value="dirman">Direktur/Manajer</option>
                <option value="tidak_dinilai">Tidak Dinilai</option>
              </select>
              <select
                value={eventFilter}
                onChange={(e) => setEventFilter(e.target.value)}
                className="min-h-[38px] px-3 rounded-xl border border-[#CBD5E1] bg-white text-xs sm:text-sm text-[#0F2544]"
                aria-label="Filter event anggota"
              >
                <option value="all">Semua Event</option>
                <option value="__none__">Tanpa Event</option>
                {sortedEvents.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.type === 'program' ? 'Program' : 'Projek'} — {ev.name}
                  </option>
                ))}
              </select>
              <span className="text-xs text-[#64748B] tabular-nums ml-auto">
                {filteredMembers.length} dari {members.length} anggota
              </span>
            </div>
          )}

          <div className="ios-card-form overflow-hidden">
            {members.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#64748B]">Belum ada anggota terdaftar.</div>
            ) : filteredMembers.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#64748B]">Tidak ada anggota yang cocok dengan filter.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead className="bg-white/55 border-b border-[#0F2544]/10 text-xs font-semibold text-[#4A607A]">
                    <tr>
                      <th className="py-3 px-4">Nama &amp; Jabatan</th>
                      <th className="py-3 px-4">Kategori &amp; Event</th>
                      <th className="py-3 px-4 hidden md:table-cell">Dept / Divisi</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#0F2544]/[0.06]">
                    {filteredMembers.map((m) => {
                      const cat = getMemberCategory(m);
                      const evNames = getMemberEventIds(m)
                        .map((id) => eventNameById.get(id))
                        .filter((n): n is string => Boolean(n));
                      return (
                        <tr key={m.id} className="hover:bg-white/55">
                          <td className="py-3 px-4">
                            <p className="font-semibold text-[#0F2544]">{m.name}</p>
                            <p className="text-xs text-[#64748B]">
                              {m.role || 'Anggota'}
                              {m.email ? ` · ${m.email}` : ''}
                            </p>
                            {(() => {
                              const lvl = resolveMemberLevel(m);
                              const isTidak = getMemberCategory(m) === 'tidak_dinilai';
                              if (isTidak) return null;
                              if (!lvl) {
                                return (
                                  <p className="text-[12px] font-semibold text-[#B45309] mt-0.5">
                                    Level belum dikenali — klik Ubah
                                  </p>
                                );
                              }
                              return (
                                <p className="text-[12px] text-[#0B6B63] font-medium mt-0.5">
                                  Level: {lvl}
                                </p>
                              );
                            })()}
                          </td>
                          <td className="py-3 px-4 text-xs">
                            <p className={`font-semibold ${cat === 'dirman' ? 'text-[#1D4ED8]' : cat === 'tidak_dinilai' ? 'text-[#64748B]' : 'text-[#0F2544]'}`}>
                              {MEMBER_CATEGORY_LABELS[cat]}
                            </p>
                            <p className="text-[#64748B] mt-0.5">
                              {cat !== 'staf' ? '—' : evNames.length > 0 ? evNames.join(', ') : 'Tanpa event'}
                            </p>
                            {m.joinDate && (
                              <p className="text-[11px] text-[#0F766E] mt-0.5 font-mono">
                                Gabung: {m.joinDate}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-4 hidden md:table-cell text-xs text-[#4A607A]">
                            {m.department || '—'}
                            {m.division ? ` · ${m.division}` : ''}
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`text-xs font-semibold ${
                                m.active ? 'text-[#0F766E]' : 'text-[#64748B]'
                              }`}
                            >
                              {m.active ? 'Aktif' : 'Nonaktif'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                            <button
                              type="button"
                              onClick={() => openEditMember(m)}
                              className="min-h-[32px] px-3 rounded-lg border border-[#CBD5E1] text-xs font-semibold text-[#334E68] hover:bg-[#F4F7FA] cursor-pointer"
                            >
                              Ubah
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleActive(m)}
                              className={`min-h-[32px] px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                                m.active
                                  ? 'border-[#E2E8F0] text-[#4A607A] hover:bg-[#F4F7FA]'
                                  : 'border-[#99F6E4] text-[#0F766E] hover:bg-[#ECFDF9]'
                              }`}
                            >
                              {m.active ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                              <span className="hidden sm:inline">{m.active ? 'Nonaktifkan' : 'Aktifkan'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(m)}
                              className="min-h-[32px] px-2 rounded-lg border border-[#FECACA] text-[#B91C1C] hover:bg-[#FEF2F2] inline-flex items-center justify-center cursor-pointer"
                              aria-label={`Hapus anggota ${m.name}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* --- SUB TAB 3: KELOLA PEMBAGIAN --- */}
      {subTab === 'assignments' && (
        <div className="space-y-4">
          <form
            onSubmit={handleAddManualAssignment}
            className="ios-card-form p-5 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
          >
            <div>
              <label className="block text-xs font-semibold text-[#334E68] mb-1">Penilai</label>
              <select
                value={newEvId}
                onChange={(e) => setNewEvId(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-xl border border-[#CBD5E1] text-sm bg-white"
              >
                <option value="">Pilih penilai...</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334E68] mb-1">Yang Dinilai</label>
              <select
                value={newEeId}
                onChange={(e) => setNewEeId(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-xl border border-[#CBD5E1] text-sm bg-white"
              >
                <option value="">Pilih dinilai...</option>
                {members
                  .filter((m) => m.id !== newEvId)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334E68] mb-1">Peran</label>
              <select
                value={newRel}
                onChange={(e) => setNewRel(e.target.value as RelationshipRole)}
                className="w-full min-h-[40px] px-3 rounded-xl border border-[#CBD5E1] text-sm bg-white"
              >
                {RELATIONSHIP_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              disabled={savingSingleAsg || !newEvId || !newEeId}
              className="min-h-[40px] px-4 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              {savingSingleAsg ? 'Menyimpan...' : 'Tambah Pasangan'}
            </button>
          </form>

          <div className="flex items-center justify-between gap-3">
            <input
              type="search"
              value={asgSearch}
              onChange={(e) => setAsgSearch(e.target.value)}
              placeholder="Cari penilai / yang dinilai..."
              className="w-full sm:w-72 min-h-[40px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white text-sm"
            />
            <span className="text-xs text-[#64748B] tabular-nums shrink-0">
              {filteredAssignments.length} pasangan
            </span>
          </div>

          <div className="ios-card-form overflow-hidden">
            {assignments.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#64748B]">Belum ada pembagian tugas penilaian.</div>
            ) : (
              <div className="overflow-x-auto max-h-[500px]">
                <table className="w-full text-left border-collapse text-sm">
                  <thead className="bg-[#F8FAFC] border-b border-[#DCE3EC] text-xs font-semibold text-[#4A607A] sticky top-0">
                    <tr>
                      <th className="py-3 px-4">Penilai</th>
                      <th className="py-3 px-4">Yang Dinilai</th>
                      <th className="py-3 px-4">Peran</th>
                      <th className="py-3 px-4 text-right">Hapus</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF2F7]">
                    {filteredAssignments.map((a) => (
                      <tr key={a.id} className="hover:bg-[#F8FAFC]">
                        <td className="py-3 px-4 font-medium text-[#0F2544]">{a.evaluatorName}</td>
                        <td className="py-3 px-4 text-[#0F2544]">{a.evaluateeName}</td>
                        <td className="py-3 px-4 text-xs font-medium text-[#4A607A]">{a.relationship}</td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteAssignment(a.id)}
                            className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer"
                            aria-label={`Hapus pembagian ${a.evaluatorName} menilai ${a.evaluateeName}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Anggota?"
        description={
          deleteTarget
            ? `Hapus "${deleteTarget.name}" beserta seluruh pembagian dan jawaban penilaian yang terkait dengannya?`
            : ''
        }
        confirmLabel="Ya, Hapus Anggota"
        danger
        loading={deletingSingle}
        onConfirm={handleConfirmDeleteSingle}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
