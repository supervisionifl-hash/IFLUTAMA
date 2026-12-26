import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Calendar,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  Plus,
  Save,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  DEFAULT_ATTENDANCE_EVENTS,
  formatMeetingDateShort,
  getMeetingParticipants,
  getMemberCategory,
  getMemberEventIds,
  isMeetingBeforeJoinDate,
  MEMBER_CATEGORY_LABELS,
  sortEvents,
  sortMeetings,
} from '../../lib/attendanceUtils';
import { parseAndValidateMeetingCsv, type MeetingCsvPreview } from '../../lib/csvValidation';
import { formatReadableError } from '../../lib/firebase';
import {
  deleteAttendanceEvent,
  deleteAttendanceMeeting,
  duplicateAttendanceMeeting,
  reorderAttendanceEvents,
  reorderAttendanceMeetings,
  saveAttendanceEvent,
  saveAttendanceMeeting,
  saveMeetingEntries,
  seedDefaultAttendanceEvents,
} from '../../lib/raportService';
import type {
  AdminMember,
  AttendanceEvent,
  AttendanceEventType,
  AttendanceMeeting,
  MeetingAttendanceEntry,
  MeetingRequirement,
  MeetingStatus,
  MeetingType,
} from '../../lib/types';
import { downloadCsvFile } from '../../lib/utils';
import { ConfirmModal } from '../ConfirmModal';
import { Modal } from '../Modal';
import { MeetingCsvImportModal, type MeetingCsvImportTab } from './MeetingCsvImportModal';

interface AdminMeetingsSubTabProps {
  periodId: string;
  members: AdminMember[];
  events: AttendanceEvent[];
  meetings: AttendanceMeeting[];
  onDataChanged: (next: { events?: AttendanceEvent[]; meetings?: AttendanceMeeting[] }) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

interface EntryDraft {
  attendance: string;
  activeness: string;
  present: boolean;
  excluded: boolean;
}

export function AdminMeetingsSubTab({
  periodId,
  members,
  events,
  meetings,
  onDataChanged,
  onNotify,
}: AdminMeetingsSubTabProps) {
  const sortedEvents = useMemo(() => sortEvents(events), [events]);
  const sortedMeetings = useMemo(() => sortMeetings(meetings), [meetings]);
  const eventById = useMemo(
    () => new Map(sortedEvents.map((e) => [e.id, e])),
    [sortedEvents]
  );

  // --- Event Management State ---
  const [showEventsManager, setShowEventsManager] = useState(true);
  const [showEventModal, setShowEventModal] = useState(false);
  const [editingEvent, setEditingEvent] = useState<AttendanceEvent | null>(null);
  const [evName, setEvName] = useState('');
  const [evType, setEvType] = useState<AttendanceEventType>('program');
  const [savingEvent, setSavingEvent] = useState(false);
  const [seedingEvents, setSeedingEvents] = useState(false);
  const [deleteEventTarget, setDeleteEventTarget] = useState<AttendanceEvent | null>(null);
  const [deletingEvent, setDeletingEvent] = useState(false);

  const missingDefaults = useMemo(() => {
    const names = new Set(sortedEvents.map((e) => e.name.trim().toLowerCase()));
    const ids = new Set(sortedEvents.map((e) => e.id));
    return DEFAULT_ATTENDANCE_EVENTS.filter(
      (def) => !names.has(def.name.toLowerCase()) && !ids.has(def.id)
    );
  }, [sortedEvents]);

  const eventUsage = useMemo(() => {
    const map = new Map<string, { members: number; meetings: number }>();
    for (const ev of sortedEvents) {
      const mCount = members.filter(
        (m) => getMemberCategory(m) === 'staf' && getMemberEventIds(m).includes(ev.id)
      ).length;
      const mtCount = sortedMeetings.filter((mt) => (mt.eventIds ?? []).includes(ev.id)).length;
      map.set(ev.id, { members: mCount, meetings: mtCount });
    }
    return map;
  }, [sortedEvents, members, sortedMeetings]);

  // --- Meeting Modal State ---
  const [showMeetingModal, setShowMeetingModal] = useState(false);
  const [editingMeeting, setEditingMeeting] = useState<AttendanceMeeting | null>(null);
  const [mtName, setMtName] = useState('');
  const [mtDate, setMtDate] = useState('');
  const [mtOrder, setMtOrder] = useState('1');
  const [mtJenis, setMtJenis] = useState<MeetingType>('event');
  const [mtEventIds, setMtEventIds] = useState<string[]>([]);
  const [mtSifat, setMtSifat] = useState<MeetingRequirement>('wajib');
  const [mtIncludeDirman, setMtIncludeDirman] = useState(false);
  const [mtStatus, setMtStatus] = useState<MeetingStatus>('draf');
  const [savingMeeting, setSavingMeeting] = useState(false);
  const [deleteMeetingTarget, setDeleteMeetingTarget] = useState<AttendanceMeeting | null>(null);
  const [deletingMeeting, setDeletingMeeting] = useState(false);

  // --- Active Meeting Input Panel State ---
  const [activeMeetingId, setActiveMeetingId] = useState<string | null>(null);
  const activeMeeting = useMemo(
    () => sortedMeetings.find((m) => m.id === activeMeetingId) ?? null,
    [sortedMeetings, activeMeetingId]
  );
  const activeParticipants = useMemo(
    () => (activeMeeting ? getMeetingParticipants(members, activeMeeting) : []),
    [members, activeMeeting]
  );
  const [entryDrafts, setEntryDrafts] = useState<Record<string, EntryDraft>>({});
  const [bulkAtt, setBulkAtt] = useState('');
  const [bulkAct, setBulkAct] = useState('');
  const [savingEntries, setSavingEntries] = useState(false);

  // --- Meeting CSV Import State ---
  const [csvPreview, setCsvPreview] = useState<MeetingCsvPreview | null>(null);
  const [savingCsv, setSavingCsv] = useState(false);
  const [csvError, setCsvError] = useState<string | null>(null);

  // --- Unified Impor CSV Menu Modal State ---
  const [showCsvImportModal, setShowCsvImportModal] = useState(false);
  const [csvImportTab, setCsvImportTab] = useState<MeetingCsvImportTab>('presensi_event');
  const [csvImportMeetingId, setCsvImportMeetingId] = useState<string | null>(null);
  const [csvImportScopeKey, setCsvImportScopeKey] = useState<string | null>(null);

  const openCsvImportMenu = (
    tab: MeetingCsvImportTab,
    meetingId?: string,
    scopeKey?: string
  ) => {
    setCsvImportTab(tab);
    setCsvImportMeetingId(meetingId ?? null);
    setCsvImportScopeKey(scopeKey ?? null);
    setShowCsvImportModal(true);
  };

  const openEntryModal = (mt: AttendanceMeeting) => {
    const participants = getMeetingParticipants(members, mt);
    const nextDrafts: Record<string, EntryDraft> = {};
    for (const m of participants) {
      const existing = mt.entries?.[m.id];
      nextDrafts[m.id] = {
        attendance:
          existing?.attendance !== null && existing?.attendance !== undefined
            ? String(existing.attendance).replace('.', ',')
            : '',
        activeness:
          existing?.activeness !== null && existing?.activeness !== undefined
            ? String(existing.activeness).replace('.', ',')
            : '',
        present: existing?.present === true,
        excluded: existing?.excluded === true,
      };
    }
    setEntryDrafts(nextDrafts);
    setBulkAtt('');
    setBulkAct('');
    setCsvPreview(null);
    setCsvError(null);
    setActiveMeetingId(mt.id);
  };

  // --- Grouped meetings: Program, Projek, Bersama, Dirman ---
  const groupedMeetings = useMemo(() => {
    const program: AttendanceMeeting[] = [];
    const projek: AttendanceMeeting[] = [];
    const bersama: AttendanceMeeting[] = [];
    const dirman: AttendanceMeeting[] = [];

    for (const mt of sortedMeetings) {
      if (mt.jenis === 'bersama') {
        bersama.push(mt);
      } else if (mt.jenis === 'dirman') {
        dirman.push(mt);
      } else {
        const types = (mt.eventIds ?? [])
          .map((id) => eventById.get(id)?.type)
          .filter((t): t is AttendanceEventType => Boolean(t));
        if (types.includes('program')) {
          program.push(mt);
        } else {
          projek.push(mt);
        }
      }
    }

    return [
      {
        key: 'program',
        title: 'Program',
        subtitle: 'Pertemuan untuk staf yang tergabung di event Program (selalu wajib).',
        items: program,
      },
      {
        key: 'projek',
        title: 'Projek',
        subtitle: 'Pertemuan untuk staf yang tergabung di event Projek (selalu wajib).',
        items: projek,
      },
      {
        key: 'bersama',
        title: 'Event Bersama',
        subtitle: 'Untuk seluruh staf; sifat wajib/tidak wajib dan keikutsertaan Dirman dipilih admin.',
        items: bersama,
      },
      {
        key: 'dirman',
        title: 'Direktur & Manajer (Dirman)',
        subtitle: 'Pertemuan khusus Direktur dan Manajer (selalu wajib).',
        items: dirman,
      },
    ];
  }, [sortedMeetings, eventById]);

  // --- Event Handlers ---
  const openAddEvent = (type: AttendanceEventType) => {
    setEditingEvent(null);
    setEvName('');
    setEvType(type);
    setShowEventModal(true);
  };

  const openEditEvent = (ev: AttendanceEvent) => {
    setEditingEvent(ev);
    setEvName(ev.name);
    setEvType(ev.type);
    setShowEventModal(true);
  };

  const handleSaveEvent = async (e: FormEvent) => {
    e.preventDefault();
    if (!evName.trim()) {
      onNotify('error', 'Nama event wajib diisi.');
      return;
    }
    const dup = sortedEvents.find(
      (ev) =>
        ev.id !== editingEvent?.id &&
        ev.name.trim().toLowerCase() === evName.trim().toLowerCase()
    );
    if (dup) {
      onNotify('error', `Event "${evName.trim()}" sudah ada.`);
      return;
    }
    setSavingEvent(true);
    try {
      const sameTypeCount = sortedEvents.filter((ev) => ev.type === evType).length;
      const saved = await saveAttendanceEvent(
        periodId,
        {
          id: editingEvent?.id,
          name: evName.trim(),
          type: evType,
          order: editingEvent ? editingEvent.order : sameTypeCount + 1,
        },
        editingEvent ?? undefined
      );
      const next = editingEvent
        ? sortedEvents.map((ev) => (ev.id === saved.id ? saved : ev))
        : [...sortedEvents, saved];
      onDataChanged({ events: sortEvents(next) });
      setShowEventModal(false);
      onNotify('success', editingEvent ? 'Event diperbarui.' : `Event "${saved.name}" ditambahkan.`);
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setSavingEvent(false);
    }
  };

  const handleSeedDefaultEvents = async () => {
    setSeedingEvents(true);
    try {
      const next = await seedDefaultAttendanceEvents(periodId, sortedEvents);
      onDataChanged({ events: next });
      onNotify('success', 'Event bawaan (Aku Pintar 1, Aku Pintar 2, GTG, GTC x YQ) siap digunakan.');
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setSeedingEvents(false);
    }
  };

  const handleMoveEvent = async (ev: AttendanceEvent, direction: -1 | 1) => {
    const sameType = sortedEvents.filter((item) => item.type === ev.type);
    const idx = sameType.findIndex((item) => item.id === ev.id);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= sameType.length) return;
    const swapped = [...sameType];
    const [moved] = swapped.splice(idx, 1);
    swapped.splice(targetIdx, 0, moved);
    try {
      await reorderAttendanceEvents(periodId, swapped);
      const reorderedMap = new Map(swapped.map((item, i) => [item.id, { ...item, order: i + 1 }]));
      const nextAll = sortedEvents.map((item) => reorderedMap.get(item.id) ?? item);
      onDataChanged({ events: sortEvents(nextAll) });
    } catch (err) {
      onNotify('error', formatReadableError(err));
    }
  };

  const handleConfirmDeleteEvent = async () => {
    if (!deleteEventTarget) return;
    setDeletingEvent(true);
    try {
      await deleteAttendanceEvent(periodId, deleteEventTarget.id, members, sortedMeetings);
      const next = sortedEvents.filter((ev) => ev.id !== deleteEventTarget.id);
      onDataChanged({ events: next });
      setDeleteEventTarget(null);
      onNotify('success', `Event "${deleteEventTarget.name}" dihapus.`);
    } catch (err) {
      onNotify('error', formatReadableError(err));
      setDeleteEventTarget(null);
    } finally {
      setDeletingEvent(false);
    }
  };

  // --- Meeting Handlers ---
  const openAddMeeting = (defaultJenis: MeetingType = 'event') => {
    setEditingMeeting(null);
    setMtName('');
    setMtDate('');
    setMtOrder(String(sortedMeetings.length + 1));
    setMtJenis(defaultJenis);
    setMtEventIds(
      defaultJenis === 'event' && sortedEvents[0] ? [sortedEvents[0].id] : []
    );
    setMtSifat('wajib');
    setMtIncludeDirman(false);
    setMtStatus('draf');
    setShowMeetingModal(true);
  };

  const openEditMeeting = (mt: AttendanceMeeting) => {
    setEditingMeeting(mt);
    setMtName(mt.name);
    setMtDate(mt.date || '');
    setMtOrder(String(mt.order || 1));
    setMtJenis(mt.jenis);
    setMtEventIds(mt.jenis === 'event' ? [...(mt.eventIds ?? [])] : []);
    setMtSifat(mt.jenis === 'bersama' ? mt.sifat : 'wajib');
    setMtIncludeDirman(mt.jenis === 'bersama' ? Boolean(mt.includeDirman) : false);
    setMtStatus(mt.status);
    setShowMeetingModal(true);
  };

  const handleSaveMeeting = async (e: FormEvent) => {
    e.preventDefault();
    if (!mtName.trim()) {
      onNotify('error', 'Nama pertemuan wajib diisi.');
      return;
    }
    if (mtJenis === 'event' && mtEventIds.length === 0) {
      onNotify('error', 'Pilih minimal satu event untuk pertemuan jenis Event.');
      return;
    }
    setSavingMeeting(true);
    try {
      const saved = await saveAttendanceMeeting(
        periodId,
        {
          id: editingMeeting?.id,
          name: mtName.trim(),
          date: mtDate.trim(),
          order: Math.max(0, Math.trunc(Number(mtOrder) || 0)),
          jenis: mtJenis,
          eventIds: mtJenis === 'event' ? mtEventIds : [],
          sifat: mtJenis === 'bersama' ? mtSifat : 'wajib',
          includeDirman: mtJenis === 'bersama' ? mtIncludeDirman : false,
          status: mtStatus,
          entries: editingMeeting?.entries,
        },
        editingMeeting ?? undefined
      );
      const next = editingMeeting
        ? sortedMeetings.map((mt) => (mt.id === saved.id ? saved : mt))
        : [...sortedMeetings, saved];
      onDataChanged({ meetings: sortMeetings(next) });
      setShowMeetingModal(false);
      onNotify('success', editingMeeting ? 'Pertemuan diperbarui.' : `Pertemuan "${saved.name}" ditambahkan.`);
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setSavingMeeting(false);
    }
  };

  const handleDuplicateMeeting = async (mt: AttendanceMeeting) => {
    try {
      const copyMt = await duplicateAttendanceMeeting(periodId, mt, sortedMeetings.length + 1);
      onDataChanged({ meetings: sortMeetings([...sortedMeetings, copyMt]) });
      onNotify('success', `Pertemuan "${mt.name}" diduplikat sebagai Draf.`);
    } catch (err) {
      onNotify('error', formatReadableError(err));
    }
  };

  const handleToggleMeetingStatus = async (mt: AttendanceMeeting) => {
    const nextStatus: MeetingStatus = mt.status === 'selesai' ? 'draf' : 'selesai';
    try {
      const saved = await saveAttendanceMeeting(
        periodId,
        {
          id: mt.id,
          name: mt.name,
          date: mt.date,
          order: mt.order,
          jenis: mt.jenis,
          eventIds: mt.eventIds,
          sifat: mt.sifat,
          includeDirman: mt.includeDirman,
          status: nextStatus,
          entries: mt.entries,
        },
        mt
      );
      onDataChanged({
        meetings: sortMeetings(sortedMeetings.map((item) => (item.id === saved.id ? saved : item))),
      });
      onNotify(
        'success',
        nextStatus === 'selesai'
          ? `"${mt.name}" ditandai Selesai dan kini masuk perhitungan.`
          : `"${mt.name}" dikembalikan ke Draf (tidak dihitung sementara).`
      );
    } catch (err) {
      onNotify('error', formatReadableError(err));
    }
  };

  const handleMoveMeeting = async (mt: AttendanceMeeting, direction: -1 | 1) => {
    const idx = sortedMeetings.findIndex((item) => item.id === mt.id);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= sortedMeetings.length) return;
    const swapped = [...sortedMeetings];
    const [moved] = swapped.splice(idx, 1);
    swapped.splice(targetIdx, 0, moved);
    try {
      const next = await reorderAttendanceMeetings(periodId, swapped);
      onDataChanged({ meetings: next });
    } catch (err) {
      onNotify('error', formatReadableError(err));
    }
  };

  const handleConfirmDeleteMeeting = async () => {
    if (!deleteMeetingTarget) return;
    setDeletingMeeting(true);
    try {
      await deleteAttendanceMeeting(periodId, deleteMeetingTarget.id);
      const next = sortedMeetings.filter((mt) => mt.id !== deleteMeetingTarget.id);
      onDataChanged({ meetings: next });
      if (activeMeetingId === deleteMeetingTarget.id) setActiveMeetingId(null);
      setDeleteMeetingTarget(null);
      onNotify('success', `Pertemuan "${deleteMeetingTarget.name}" dihapus.`);
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setDeletingMeeting(false);
    }
  };

  // --- Entries Handlers ---
  const parseInputScore = (raw: string, label: string): { value: number | null; err?: string } => {
    const cleaned = raw.trim().replace(',', '.');
    if (!cleaned) return { value: null };
    const n = Number(cleaned);
    if (!Number.isFinite(n) || n < 0 || n > 100) {
      return { value: null, err: `${label} harus di antara 0–100.` };
    }
    return { value: n };
  };

  const handleApplyBulkMandatory = (field: 'attendance' | 'activeness') => {
    const raw = field === 'attendance' ? bulkAtt : bulkAct;
    const check = parseInputScore(raw, field === 'attendance' ? 'Kehadiran' : 'Keaktifan');
    if (check.err) {
      onNotify('error', check.err);
      return;
    }
    setEntryDrafts((prev) => {
      const next = { ...prev };
      for (const p of activeParticipants) {
        if (activeMeeting && isMeetingBeforeJoinDate(p, activeMeeting)) continue;
        const curr = next[p.id] ?? { attendance: '', activeness: '', present: false, excluded: false };
        if (curr.excluded) continue;
        next[p.id] = {
          ...curr,
          [field]: raw.trim(),
        };
      }
      return next;
    });
  };

  const handleSaveEntries = async () => {
    if (!activeMeeting) return;
    const nextEntries: Record<string, MeetingAttendanceEntry> = { ...(activeMeeting.entries ?? {}) };

    for (const p of activeParticipants) {
      const d = entryDrafts[p.id] ?? { attendance: '', activeness: '', present: false, excluded: false };
      if (d.excluded) {
        nextEntries[p.id] = { attendance: null, activeness: null, present: null, excluded: true };
        continue;
      }
      if (activeMeeting.sifat === 'wajib') {
        const att = parseInputScore(d.attendance, `Kehadiran ${p.name}`);
        if (att.err) {
          onNotify('error', att.err);
          return;
        }
        const act = parseInputScore(d.activeness, `Keaktifan ${p.name}`);
        if (act.err) {
          onNotify('error', act.err);
          return;
        }
        nextEntries[p.id] = {
          attendance: att.value,
          activeness: act.value,
          present: null,
          excluded: false,
        };
      } else {
        nextEntries[p.id] = {
          attendance: null,
          activeness: null,
          present: d.present,
          excluded: false,
        };
      }
    }

    setSavingEntries(true);
    try {
      const saved = await saveMeetingEntries(periodId, activeMeeting, nextEntries);
      onDataChanged({
        meetings: sortMeetings(sortedMeetings.map((mt) => (mt.id === saved.id ? saved : mt))),
      });
      onNotify('success', `Nilai pertemuan "${activeMeeting.name}" berhasil disimpan.`);
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setSavingEntries(false);
    }
  };

  // --- Per-Meeting CSV Template & Import ---
  const handleDownloadMeetingCsv = (mt: AttendanceMeeting) => {
    const participants = getMeetingParticipants(members, mt);
    const safeFile = mt.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || mt.id;
    if (mt.sifat === 'wajib') {
      downloadCsvFile(
        `presensi-${safeFile}.csv`,
        ['kode', 'nama', 'nilai_kehadiran', 'nilai_keaktifan'],
        participants.map((p) => {
          const e = mt.entries?.[p.id];
          return [
            p.code,
            p.name,
            e?.attendance !== null && e?.attendance !== undefined ? e.attendance : '',
            e?.activeness !== null && e?.activeness !== undefined ? e.activeness : '',
          ];
        })
      );
    } else {
      downloadCsvFile(
        `presensi-${safeFile}.csv`,
        ['kode', 'nama', 'hadir'],
        participants.map((p) => [p.code, p.name, mt.entries?.[p.id]?.present === true ? 'ya' : ''])
      );
    }
    onNotify('success', `Template CSV untuk "${mt.name}" (${participants.length} peserta) berhasil diunduh.`);
  };

  const handleMeetingCsvFile = (e: ChangeEvent<HTMLInputElement>) => {
    if (!activeMeeting) return;
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCsvError(null);
      setCsvPreview(parseAndValidateMeetingCsv(String(reader.result ?? ''), activeMeeting, members));
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const handleApplyMeetingCsv = async () => {
    if (!activeMeeting || !csvPreview) return;
    const valid = csvPreview.rows.filter((r) => r.errors.length === 0 && r.memberId);
    if (valid.length === 0) {
      setCsvError('Tidak ada baris valid untuk disimpan.');
      return;
    }
    setSavingCsv(true);
    setCsvError(null);
    try {
      const nextEntries: Record<string, MeetingAttendanceEntry> = { ...(activeMeeting.entries ?? {}) };
      const nextDrafts = { ...entryDrafts };
      for (const r of valid) {
        const mid = r.memberId!;
        if (activeMeeting.sifat === 'wajib') {
          const prevExcluded = activeMeeting.entries?.[mid]?.excluded === true;
          const keepExcluded = prevExcluded && r.attendance === null && r.activeness === null;
          nextEntries[mid] = keepExcluded
            ? { attendance: null, activeness: null, present: null, excluded: true }
            : {
                attendance: r.attendance,
                activeness: r.activeness,
                present: null,
                excluded: false,
              };
          nextDrafts[mid] = {
            attendance: r.attendance !== null ? String(r.attendance).replace('.', ',') : '',
            activeness: r.activeness !== null ? String(r.activeness).replace('.', ',') : '',
            present: false,
            excluded: keepExcluded,
          };
        } else {
          const prevExcluded = activeMeeting.entries?.[mid]?.excluded === true;
          const keepExcluded = prevExcluded && !r.present;
          nextEntries[mid] = keepExcluded
            ? { attendance: null, activeness: null, present: null, excluded: true }
            : {
                attendance: null,
                activeness: null,
                present: r.present === true,
                excluded: false,
              };
          nextDrafts[mid] = {
            attendance: '',
            activeness: '',
            present: r.present === true,
            excluded: keepExcluded,
          };
        }
      }
      const saved = await saveMeetingEntries(periodId, activeMeeting, nextEntries);
      setEntryDrafts(nextDrafts);
      onDataChanged({
        meetings: sortMeetings(sortedMeetings.map((mt) => (mt.id === saved.id ? saved : mt))),
      });
      setCsvPreview(null);
      onNotify('success', `${valid.length} baris berhasil diimpor ke "${activeMeeting.name}".`);
    } catch (err) {
      const msg = formatReadableError(err);
      setCsvError(msg);
      onNotify('error', msg);
    } finally {
      setSavingCsv(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* === 1. KELOLA EVENT (PROGRAM & PROJEK) === */}
      <section className="bg-white border border-[#DCE3EC] rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[#0F2544]">Kelola Event (Program &amp; Projek)</h3>
            <p className="text-xs text-[#64748B] mt-0.5">
              Struktur: Jenis → Event → Pertemuan. Event yang masih memiliki anggota atau pertemuan tidak dapat dihapus.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {missingDefaults.length > 0 && (
              <button
                type="button"
                disabled={seedingEvents}
                onClick={handleSeedDefaultEvents}
                className="min-h-[36px] px-3 rounded-xl border border-[#0D9488] bg-[#ECFDF9] hover:bg-[#CCFBF1] text-[#0B6B63] text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {seedingEvents ? 'Menambahkan...' : 'Muat Event Bawaan'}
              </button>
            )}
            <button
              type="button"
              onClick={() => openCsvImportMenu('event')}
              className="min-h-[36px] px-3 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#0F2544] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Impor CSV</span>
            </button>
            <button
              type="button"
              onClick={() => openAddEvent('program')}
              className="min-h-[36px] px-3 rounded-xl bg-[#0F2544] hover:bg-[#17345D] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Event</span>
            </button>
            <button
              type="button"
              onClick={() => setShowEventsManager((v) => !v)}
              className="min-h-[36px] px-3 rounded-xl border border-[#CBD5E1] text-xs font-semibold text-[#334E68] hover:bg-[#F8FAFC] cursor-pointer"
            >
              {showEventsManager ? 'Sembunyikan' : 'Tampilkan'}
            </button>
          </div>
        </div>

        {showEventsManager && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(['program', 'projek'] as const).map((typeKey) => {
              const items = sortedEvents.filter((ev) => ev.type === typeKey);
              return (
                <div key={typeKey} className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#334E68]">
                      {typeKey === 'program' ? 'Program' : 'Projek'} ({items.length})
                    </h4>
                    <button
                      type="button"
                      onClick={() => openAddEvent(typeKey)}
                      className="text-xs font-semibold text-[#0D9488] hover:underline cursor-pointer"
                    >
                      + Tambah
                    </button>
                  </div>
                  {items.length === 0 ? (
                    <p className="text-xs text-[#64748B] italic py-2">
                      Belum ada event {typeKey}.
                    </p>
                  ) : (
                    <ul className="space-y-1.5">
                      {items.map((ev, idx) => {
                        const usage = eventUsage.get(ev.id) ?? { members: 0, meetings: 0 };
                        const canDelete = usage.members === 0 && usage.meetings === 0;
                        return (
                          <li
                            key={ev.id}
                            className="bg-white border border-[#E2E8F0] rounded-lg px-3 py-2 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-[#0F2544] truncate">{ev.name}</p>
                              <p className="text-[11px] text-[#64748B] tabular-nums">
                                Urutan {ev.order} · {usage.members} anggota · {usage.meetings} pertemuan
                              </p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  openCsvImportMenu('presensi_event', undefined, `event:${ev.id}`)
                                }
                                className="w-7 h-7 rounded-md border border-[#0D9488]/50 bg-[#ECFDF9] inline-flex items-center justify-center text-[#0B6B63] hover:bg-[#CCFBF1] cursor-pointer"
                                title={`Impor CSV presensi untuk event ${ev.name}`}
                              >
                                <Upload className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => handleMoveEvent(ev, -1)}
                                className="w-7 h-7 rounded-md border border-[#E2E8F0] inline-flex items-center justify-center text-[#4A607A] hover:bg-[#F8FAFC] disabled:opacity-30 cursor-pointer"
                                title="Naikkan urutan"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === items.length - 1}
                                onClick={() => handleMoveEvent(ev, 1)}
                                className="w-7 h-7 rounded-md border border-[#E2E8F0] inline-flex items-center justify-center text-[#4A607A] hover:bg-[#F8FAFC] disabled:opacity-30 cursor-pointer"
                                title="Turunkan urutan"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditEvent(ev)}
                                className="w-7 h-7 rounded-md border border-[#E2E8F0] inline-flex items-center justify-center text-[#0F2544] hover:bg-[#F8FAFC] cursor-pointer"
                                title="Ubah nama event"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={!canDelete}
                                onClick={() => setDeleteEventTarget(ev)}
                                className="w-7 h-7 rounded-md border border-[#FECACA] inline-flex items-center justify-center text-[#B91C1C] hover:bg-[#FEF2F2] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                                title={
                                  canDelete
                                    ? 'Hapus event'
                                    : 'Tidak dapat dihapus karena masih memiliki anggota atau pertemuan'
                                }
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* === 2. DAFTAR PERTEMUAN === */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[#0F2544]">Daftar Pertemuan</h3>
            <p className="text-xs text-[#64748B] mt-0.5">
              Hanya pertemuan berstatus <strong>Selesai</strong> yang masuk ke perhitungan nilai akhir anggota.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                openCsvImportMenu(sortedMeetings.length > 0 ? 'presensi_event' : 'pertemuan')
              }
              className="min-h-[40px] px-3.5 rounded-xl border border-[#0D9488] bg-[#ECFDF9] hover:bg-[#CCFBF1] text-[#0B6B63] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span>Impor CSV</span>
            </button>
            <button
              type="button"
              onClick={() => openAddMeeting('event')}
              className="min-h-[40px] px-4 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Pertemuan</span>
            </button>
          </div>
        </div>

        <div className="space-y-4">
          {groupedMeetings.map((grp) => (
            <div key={grp.key} className="bg-white border border-[#DCE3EC] rounded-2xl overflow-hidden">
              <div className="px-4 py-3 bg-[#F8FAFC] border-b border-[#DCE3EC] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-[#0F2544]">
                    {grp.title} ({grp.items.length})
                  </h4>
                  <p className="text-[11px] text-[#64748B]">{grp.subtitle}</p>
                </div>
                <div className="flex items-center gap-3">
                  {(grp.key === 'bersama' || grp.key === 'dirman') && grp.items.length > 0 && (
                    <button
                      type="button"
                      onClick={() => openCsvImportMenu('presensi_event', undefined, grp.key)}
                      className="text-xs font-semibold text-[#0F2544] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Upload className="w-3 h-3" />
                      <span>Impor CSV</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      openAddMeeting(
                        grp.key === 'bersama' ? 'bersama' : grp.key === 'dirman' ? 'dirman' : 'event'
                      )
                    }
                    className="text-xs font-semibold text-[#0D9488] hover:underline cursor-pointer"
                  >
                    + Tambah di {grp.title}
                  </button>
                </div>
              </div>
              {grp.items.length === 0 ? (
                <div className="px-4 py-5 text-xs text-[#64748B] italic">
                  Belum ada pertemuan pada kelompok {grp.title}.
                </div>
              ) : (
                <div className="divide-y divide-[#EDF2F7]">
                  {grp.items.map((mt) => {
                    const participants = getMeetingParticipants(members, mt);
                    const evNames = (mt.eventIds ?? [])
                      .map((id) => eventById.get(id)?.name)
                      .filter((n): n is string => Boolean(n));
                    const globalIdx = sortedMeetings.findIndex((item) => item.id === mt.id);
                    const filledCount = participants.filter((p) => {
                      const e = mt.entries?.[p.id];
                      if (!e) return false;
                      if (mt.sifat === 'wajib') {
                        return e.attendance !== null || e.activeness !== null;
                      }
                      return e.present === true;
                    }).length;

                    return (
                      <div
                        key={mt.id}
                        className="px-4 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-[#F8FAFC]/70"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-bold text-[#0F2544]">{mt.name}</p>
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                                mt.status === 'selesai'
                                  ? 'bg-[#ECFDF9] text-[#0F766E] border border-[#99F6E4]'
                                  : 'bg-[#F1F5F9] text-[#475569] border border-[#CBD5E1]'
                              }`}
                            >
                              {mt.status === 'selesai' ? 'Selesai (Dihitung)' : 'Draf'}
                            </span>
                            <span className="text-[11px] font-semibold text-[#334E68]">
                              {mt.sifat === 'wajib' ? 'Wajib' : 'Tidak Wajib'}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#64748B]">
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="w-3.5 h-3.5" />
                              {formatMeetingDateShort(mt.date)}
                            </span>
                            {mt.jenis === 'event' && evNames.length > 0 && (
                              <span>Event: <strong>{evNames.join(', ')}</strong></span>
                            )}
                            {mt.jenis === 'bersama' && (
                              <span>{mt.includeDirman ? 'Staf & Dirman' : 'Hanya Staf'}</span>
                            )}
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Users className="w-3.5 h-3.5" />
                              {participants.length} peserta · {filledCount} terisi
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEntryModal(mt)}
                            className="min-h-[34px] px-3 rounded-lg bg-[#0F2544] hover:bg-[#17345D] text-white text-xs font-semibold cursor-pointer"
                          >
                            Isi Nilai
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleMeetingStatus(mt)}
                            className="min-h-[34px] px-2.5 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#0F2544] cursor-pointer"
                          >
                            {mt.status === 'selesai' ? 'Jadikan Draf' : 'Tandai Selesai'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadMeetingCsv(mt)}
                            className="min-h-[34px] w-[34px] rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] inline-flex items-center justify-center text-[#0F2544] cursor-pointer"
                            title="Unduh template CSV peserta pertemuan ini"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openCsvImportMenu('presensi', mt.id)}
                            className="min-h-[34px] w-[34px] rounded-lg border border-[#0D9488]/50 bg-[#ECFDF9] hover:bg-[#CCFBF1] inline-flex items-center justify-center text-[#0B6B63] cursor-pointer"
                            title="Impor CSV presensi pertemuan ini"
                          >
                            <Upload className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={globalIdx <= 0}
                            onClick={() => handleMoveMeeting(mt, -1)}
                            className="min-h-[34px] w-[34px] rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] inline-flex items-center justify-center text-[#4A607A] disabled:opacity-30 cursor-pointer"
                            title="Naikkan urutan"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={globalIdx >= sortedMeetings.length - 1}
                            onClick={() => handleMoveMeeting(mt, 1)}
                            className="min-h-[34px] w-[34px] rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] inline-flex items-center justify-center text-[#4A607A] disabled:opacity-30 cursor-pointer"
                            title="Turunkan urutan"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDuplicateMeeting(mt)}
                            className="min-h-[34px] w-[34px] rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] inline-flex items-center justify-center text-[#0F2544] cursor-pointer"
                            title="Duplikat pertemuan"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditMeeting(mt)}
                            className="min-h-[34px] w-[34px] rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] inline-flex items-center justify-center text-[#0F2544] cursor-pointer"
                            title="Ubah pengaturan pertemuan"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteMeetingTarget(mt)}
                            className="min-h-[34px] w-[34px] rounded-lg border border-[#FECACA] bg-white hover:bg-[#FEF2F2] inline-flex items-center justify-center text-[#B91C1C] cursor-pointer"
                            title="Hapus pertemuan"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* === MODAL: ADD / EDIT EVENT === */}
      <Modal
        open={showEventModal}
        onClose={() => setShowEventModal(false)}
        title={editingEvent ? 'Ubah Event' : 'Tambah Event Baru'}
        size="md"
        busy={savingEvent}
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={savingEvent}
              onClick={() => setShowEventModal(false)}
              className="ios-btn ios-btn-secondary min-h-[40px]"
            >
              Batal
            </button>
            <button
              type="submit"
              form="event-form"
              disabled={savingEvent}
              className="ios-btn ios-btn-primary min-h-[40px]"
            >
              {savingEvent ? 'Menyimpan...' : 'Simpan'}
            </button>
          </div>
        }
      >
        <form id="event-form" onSubmit={handleSaveEvent} className="space-y-4">
          <div>
            <label className="block text-sm font-semibold text-[#0F2544] mb-1">Jenis Event</label>
            <select
              value={evType}
              onChange={(e) => setEvType(e.target.value as AttendanceEventType)}
              className="w-full min-h-[42px] px-3 rounded-xl border border-[#CBD5E1] bg-white text-sm"
            >
              <option value="program">Program</option>
              <option value="projek">Projek</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-semibold text-[#0F2544] mb-1">Nama Event *</label>
            <input
              required
              value={evName}
              onChange={(e) => setEvName(e.target.value)}
              placeholder="Mis. Aku Pintar 1 atau GTG"
              className="w-full min-h-[42px] px-3 rounded-xl border border-[#CBD5E1] bg-white text-sm"
            />
          </div>
        </form>
      </Modal>

      {/* === MODAL: ADD / EDIT MEETING === */}
      <Modal
        open={showMeetingModal}
        onClose={() => setShowMeetingModal(false)}
        title={editingMeeting ? 'Ubah Pertemuan' : 'Tambah Pertemuan Baru'}
        size="lg"
        busy={savingMeeting}
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={savingMeeting}
              onClick={() => setShowMeetingModal(false)}
              className="ios-btn ios-btn-secondary min-h-[40px]"
            >
              Batal
            </button>
            <button
              type="submit"
              form="meeting-form"
              disabled={savingMeeting}
              className="ios-btn ios-btn-primary min-h-[40px]"
            >
              {savingMeeting ? 'Menyimpan...' : 'Simpan'}
            </button>
          </div>
        }
      >
        <form id="meeting-form" onSubmit={handleSaveMeeting} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="sm:col-span-2">
              <label className="block text-sm font-semibold text-[#0F2544] mb-1">Nama Pertemuan *</label>
              <input
                required
                value={mtName}
                onChange={(e) => setMtName(e.target.value)}
                placeholder="Mis. Pertemuan 1 - First Gathering"
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#CBD5E1] bg-white text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#0F2544] mb-1">Tanggal</label>
              <input
                type="date"
                value={mtDate}
                onChange={(e) => setMtDate(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#CBD5E1] bg-white text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#0F2544] mb-1">Urutan</label>
              <input
                type="number"
                min={0}
                max={10000}
                value={mtOrder}
                onChange={(e) => setMtOrder(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#CBD5E1] bg-white text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#0F2544] mb-1">Jenis Pertemuan</label>
              <select
                value={mtJenis}
                onChange={(e) => {
                  const val = e.target.value as MeetingType;
                  setMtJenis(val);
                  if (val !== 'bersama') {
                    setMtSifat('wajib');
                    setMtIncludeDirman(false);
                  }
                  if (val !== 'event') {
                    setMtEventIds([]);
                  }
                }}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#CBD5E1] bg-white text-sm"
              >
                <option value="event">Event (Program / Projek)</option>
                <option value="bersama">Event Bersama (Semua Staf)</option>
                <option value="dirman">Khusus Direktur &amp; Manajer</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#0F2544] mb-1">Status</label>
              <select
                value={mtStatus}
                onChange={(e) => setMtStatus(e.target.value as MeetingStatus)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#CBD5E1] bg-white text-sm"
              >
                <option value="draf">Draf (belum dihitung)</option>
                <option value="selesai">Selesai (dihitung ke raport)</option>
              </select>
            </div>
          </div>

          {mtJenis === 'event' && (
            <div className="space-y-2 p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
              <p className="text-xs font-bold text-[#0F2544]">Pilih Event (bisa 1 atau beberapa):</p>
              {sortedEvents.length === 0 ? (
                <p className="text-xs text-[#B45309]">Belum ada event. Tambahkan event terlebih dahulu.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {sortedEvents.map((ev) => {
                    const checked = mtEventIds.includes(ev.id);
                    return (
                      <label
                        key={ev.id}
                        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                          checked ? 'border-[#0D9488] bg-white text-[#0F2544]' : 'border-[#CBD5E1] bg-white/70 text-[#4A607A]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setMtEventIds((prev) => Array.from(new Set([...prev, ev.id])));
                            } else {
                              setMtEventIds((prev) => prev.filter((id) => id !== ev.id));
                            }
                          }}
                          className="accent-[#0D9488]"
                        />
                        <span>
                          {ev.name} ({ev.type === 'program' ? 'Program' : 'Projek'})
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
              <p className="text-[11px] text-[#64748B]">Pertemuan jenis Event selalu bersifat <strong>Wajib</strong>.</p>
            </div>
          )}

          {mtJenis === 'bersama' && (
            <div className="space-y-3 p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
              <div>
                <label className="block text-xs font-bold text-[#0F2544] mb-1.5">Sifat Pertemuan</label>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { key: 'wajib', label: 'Wajib (input Kehadiran & Keaktifan 0–100)' },
                      { key: 'tidak_wajib', label: 'Tidak Wajib (input centang Hadir)' },
                    ] as const
                  ).map((opt) => (
                    <label
                      key={opt.key}
                      className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-medium cursor-pointer ${
                        mtSifat === opt.key ? 'border-[#0D9488] bg-white text-[#0F2544]' : 'border-[#CBD5E1] bg-white/70 text-[#4A607A]'
                      }`}
                    >
                      <input
                        type="radio"
                        name="mt-sifat"
                        checked={mtSifat === opt.key}
                        onChange={() => setMtSifat(opt.key)}
                        className="accent-[#0D9488]"
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[#0F2544] cursor-pointer">
                <input
                  type="checkbox"
                  checked={mtIncludeDirman}
                  onChange={(e) => setMtIncludeDirman(e.target.checked)}
                  className="accent-[#0D9488]"
                />
                <span>Dirman ikut dinilai pada pertemuan bersama ini</span>
              </label>
            </div>
          )}

          {mtJenis === 'dirman' && (
            <p className="text-xs text-[#64748B] p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
              Pertemuan khusus Direktur &amp; Manajer selalu bersifat <strong>Wajib</strong> dan hanya menampilkan anggota kategori Dirman.
            </p>
          )}
        </form>
      </Modal>

      {/* === MODAL: PARTICIPANT ATTENDANCE INPUT === */}
      <Modal
        open={Boolean(activeMeeting)}
        onClose={() => {
          setActiveMeetingId(null);
          setCsvPreview(null);
        }}
        title={activeMeeting ? `Input Nilai · ${activeMeeting.name}` : ''}
        subtitle={
          activeMeeting
            ? `${activeMeeting.sifat === 'wajib' ? 'Wajib (0–100, kosong dihitung 0*)' : 'Tidak Wajib (Hadir = 100/100, tidak hadir = "-")'} · ${activeParticipants.length} peserta · Status: ${activeMeeting.status === 'selesai' ? 'Selesai' : 'Draf'}`
            : ''
        }
        size="4xl"
        busy={savingEntries || savingCsv}
        footer={
          activeMeeting ? (
            <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleDownloadMeetingCsv(activeMeeting)}
                  className="min-h-[38px] px-3 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#0F2544] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Template CSV</span>
                </button>
                <label className="min-h-[38px] px-3 rounded-xl border border-[#0D9488] bg-[#ECFDF9] hover:bg-[#CCFBF1] text-xs font-semibold text-[#0B6B63] inline-flex items-center gap-1.5 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Impor CSV</span>
                  <input type="file" accept=".csv,text/csv" className="hidden" onChange={handleMeetingCsvFile} />
                </label>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={savingEntries}
                  onClick={() => setActiveMeetingId(null)}
                  className="ios-btn ios-btn-secondary min-h-[40px]"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  disabled={savingEntries || activeParticipants.length === 0}
                  onClick={handleSaveEntries}
                  className="ios-btn ios-btn-primary min-h-[40px] inline-flex items-center gap-1.5"
                >
                  <Save className="w-4 h-4" />
                  <span>{savingEntries ? 'Menyimpan...' : 'Simpan Nilai'}</span>
                </button>
              </div>
            </div>
          ) : null
        }
      >
        {activeMeeting && (
          <div className="space-y-4">
            {/* Bulk fill bar */}
            {activeParticipants.length > 0 && activeMeeting.sifat === 'wajib' && (
              <div className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex flex-wrap items-center gap-2.5 text-xs">
                <span className="font-bold text-[#0F2544]">Isi Massal:</span>
                <div className="inline-flex items-center gap-1">
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="Kehadiran"
                    value={bulkAtt}
                    onChange={(e) => setBulkAtt(e.target.value)}
                    className="w-24 min-h-[34px] px-2.5 rounded-lg border border-[#CBD5E1] bg-white font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => handleApplyBulkMandatory('attendance')}
                    className="min-h-[34px] px-2.5 rounded-lg bg-[#0F2544] text-white font-semibold cursor-pointer"
                  >
                    Terapkan
                  </button>
                </div>
                <div className="inline-flex items-center gap-1">
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="Keaktifan"
                    value={bulkAct}
                    onChange={(e) => setBulkAct(e.target.value)}
                    className="w-24 min-h-[34px] px-2.5 rounded-lg border border-[#CBD5E1] bg-white font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => handleApplyBulkMandatory('activeness')}
                    className="min-h-[34px] px-2.5 rounded-lg bg-[#0F2544] text-white font-semibold cursor-pointer"
                  >
                    Terapkan
                  </button>
                </div>
              </div>
            )}

            {activeParticipants.length > 0 && activeMeeting.sifat === 'tidak_wajib' && (
              <div className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold text-[#0F2544]">Isi Massal:</span>
                <button
                  type="button"
                  onClick={() => {
                    setEntryDrafts((prev) => {
                      const next = { ...prev };
                      for (const p of activeParticipants) {
                        if (isMeetingBeforeJoinDate(p, activeMeeting)) continue;
                        const curr = next[p.id] ?? { attendance: '', activeness: '', present: false, excluded: false };
                        if (curr.excluded) continue;
                        next[p.id] = { ...curr, attendance: '', activeness: '', present: true };
                      }
                      return next;
                    });
                  }}
                  className="min-h-[34px] px-3 rounded-lg bg-[#0D9488] text-white font-semibold cursor-pointer"
                >
                  Tandai Semua Hadir
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEntryDrafts((prev) => {
                      const next = { ...prev };
                      for (const p of activeParticipants) {
                        if (isMeetingBeforeJoinDate(p, activeMeeting)) continue;
                        const curr = next[p.id] ?? { attendance: '', activeness: '', present: false, excluded: false };
                        if (curr.excluded) continue;
                        next[p.id] = { ...curr, attendance: '', activeness: '', present: false };
                      }
                      return next;
                    });
                  }}
                  className="min-h-[34px] px-3 rounded-lg border border-[#CBD5E1] bg-white text-[#334E68] font-semibold cursor-pointer"
                >
                  Kosongkan Semua
                </button>
              </div>
            )}

            {/* CSV Preview inline block */}
            {csvPreview && (
              <div className="p-3.5 rounded-xl border border-[#0D9488]/40 bg-[#ECFDF9]/40 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-[#0F2544]">Pratinjau Impor CSV Pertemuan</p>
                    {!csvPreview.headerError && (
                      <p className="text-xs text-[#334E68]">
                        {csvPreview.rows.filter((r) => r.errors.length === 0).length} valid ·{' '}
                        {csvPreview.errorCount} error · {csvPreview.warningCount} peringatan
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCsvPreview(null)}
                      className="min-h-[34px] px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs font-semibold cursor-pointer"
                    >
                      Batal
                    </button>
                    {!csvPreview.headerError && (
                      <button
                        type="button"
                        disabled={
                          savingCsv ||
                          csvPreview.rows.filter((r) => r.errors.length === 0).length === 0
                        }
                        onClick={handleApplyMeetingCsv}
                        className="min-h-[34px] px-3.5 rounded-lg bg-[#0D9488] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {savingCsv ? 'Menyimpan...' : 'Simpan Baris Valid'}
                      </button>
                    )}
                  </div>
                </div>
                {csvError && (
                  <p className="text-xs font-semibold text-[#B91C1C] flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4" />
                    {csvError}
                  </p>
                )}
                {csvPreview.headerError ? (
                  <p className="text-xs font-semibold text-[#B91C1C]">{csvPreview.headerError}</p>
                ) : (
                  <div className="overflow-x-auto max-h-56 bg-white rounded-lg border border-[#DCE3EC]">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-[#F8FAFC] sticky top-0 border-b border-[#DCE3EC]">
                        <tr>
                          <th className="py-2 px-2.5">Baris</th>
                          <th className="py-2 px-2.5">Kode</th>
                          <th className="py-2 px-2.5">Nama</th>
                          {activeMeeting.sifat === 'wajib' ? (
                            <>
                              <th className="py-2 px-2.5 text-right">Kehadiran</th>
                              <th className="py-2 px-2.5 text-right">Keaktifan</th>
                            </>
                          ) : (
                            <th className="py-2 px-2.5 text-center">Hadir</th>
                          )}
                          <th className="py-2 px-2.5">Validasi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EDF2F7]">
                        {csvPreview.rows.map((r) => (
                          <tr key={r.rowIndex} className={r.errors.length > 0 ? 'bg-[#FEF2F2]/70' : ''}>
                            <td className="py-1.5 px-2.5 font-mono">{r.rowIndex}</td>
                            <td className="py-1.5 px-2.5 font-mono">{r.kode}</td>
                            <td className="py-1.5 px-2.5">{r.nama}</td>
                            {activeMeeting.sifat === 'wajib' ? (
                              <>
                                <td className="py-1.5 px-2.5 text-right font-mono">{r.rawAtt || '—'}</td>
                                <td className="py-1.5 px-2.5 text-right font-mono">{r.rawAct || '—'}</td>
                              </>
                            ) : (
                              <td className="py-1.5 px-2.5 text-center">{r.rawHadir || '—'}</td>
                            )}
                            <td className="py-1.5 px-2.5">
                              {r.errors.length > 0 ? (
                                <span className="text-[#B91C1C] font-medium inline-flex items-center gap-1">
                                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                  {r.errors.join(' ')}
                                </span>
                              ) : r.warnings.length > 0 ? (
                                <span className="text-[#B45309] inline-flex items-center gap-1">
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                  {r.warnings.join(' ')}
                                </span>
                              ) : (
                                <span className="text-[#0F766E] inline-flex items-center gap-1 font-medium">
                                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                  Siap
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* Participants Table */}
            {activeParticipants.length === 0 ? (
              <div className="p-6 text-center text-sm text-[#64748B] border border-[#E2E8F0] rounded-xl">
                Tidak ada peserta untuk pertemuan ini. Pastikan kategori dan keanggotaan event anggota sudah diatur di tab Data → Anggota.
              </div>
            ) : (
              <div className="overflow-x-auto border border-[#DCE3EC] rounded-xl bg-white max-h-[55vh]">
                <table className="w-full text-left text-xs sm:text-sm border-collapse">
                  <thead className="bg-[#F8FAFC] border-b border-[#DCE3EC] sticky top-0 z-10">
                    <tr>
                      <th className="py-2.5 px-3 font-semibold text-[#334E68]">Kode</th>
                      <th className="py-2.5 px-3 font-semibold text-[#334E68]">Nama Peserta</th>
                      <th className="py-2.5 px-3 font-semibold text-[#334E68]">Kategori</th>
                      {activeMeeting.sifat === 'wajib' ? (
                        <>
                          <th className="py-2.5 px-3 font-semibold text-[#334E68] text-right">Kehadiran (0–100)</th>
                          <th className="py-2.5 px-3 font-semibold text-[#334E68] text-right">Keaktifan (0–100)</th>
                        </>
                      ) : (
                        <th className="py-2.5 px-3 font-semibold text-[#334E68] text-center">Hadir</th>
                      )}
                      <th className="py-2.5 px-3 font-semibold text-[#334E68] text-center">Dikecualikan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF2F7]">
                    {activeParticipants.map((p) => {
                      const d = entryDrafts[p.id] ?? { attendance: '', activeness: '', present: false, excluded: false };
                      const beforeJoin = isMeetingBeforeJoinDate(p, activeMeeting);
                      const disabledInput = d.excluded || beforeJoin;
                      return (
                        <tr key={p.id} className={disabledInput ? 'bg-[#F8FAFC] opacity-75' : 'hover:bg-[#F8FAFC]'}>
                          <td className="py-2 px-3 font-mono text-xs text-[#4A607A]">{p.code}</td>
                          <td className="py-2 px-3 font-semibold text-[#0F2544]">
                            <div>{p.name}</div>
                            {beforeJoin && (
                              <div className="text-[11px] font-medium text-[#64748B]">
                                Sebelum bergabung ({p.joinDate}) — tidak dihitung
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-3 text-xs text-[#64748B]">
                            {MEMBER_CATEGORY_LABELS[getMemberCategory(p)]}
                          </td>
                          {activeMeeting.sifat === 'wajib' ? (
                            <>
                              <td className="py-2 px-3 text-right">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  disabled={disabledInput}
                                  placeholder={disabledInput ? '-' : '0*'}
                                  value={disabledInput ? '' : d.attendance}
                                  onChange={(e) =>
                                    setEntryDrafts((prev) => ({
                                      ...prev,
                                      [p.id]: { ...d, attendance: e.target.value },
                                    }))
                                  }
                                  className="w-24 min-h-[34px] px-2.5 text-right rounded-lg border border-[#CBD5E1] bg-white disabled:bg-[#F1F5F9] font-mono text-sm"
                                />
                              </td>
                              <td className="py-2 px-3 text-right">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  disabled={disabledInput}
                                  placeholder={disabledInput ? '-' : '0*'}
                                  value={disabledInput ? '' : d.activeness}
                                  onChange={(e) =>
                                    setEntryDrafts((prev) => ({
                                      ...prev,
                                      [p.id]: { ...d, activeness: e.target.value },
                                    }))
                                  }
                                  className="w-24 min-h-[34px] px-2.5 text-right rounded-lg border border-[#CBD5E1] bg-white disabled:bg-[#F1F5F9] font-mono text-sm"
                                />
                              </td>
                            </>
                          ) : (
                            <td className="py-2 px-3 text-center">
                              <label className={`inline-flex items-center gap-2 ${disabledInput ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                                <input
                                  type="checkbox"
                                  disabled={disabledInput}
                                  checked={!disabledInput && d.present}
                                  onChange={(e) =>
                                    setEntryDrafts((prev) => ({
                                      ...prev,
                                      [p.id]: { ...d, present: e.target.checked },
                                    }))
                                  }
                                  className="w-4 h-4 accent-[#0D9488]"
                                />
                                <span className="text-xs font-medium text-[#334E68]">
                                  {beforeJoin ? '-' : d.excluded ? '-' : d.present ? 'Hadir (100/100)' : 'Tidak (-)'}
                                </span>
                              </label>
                            </td>
                          )}
                          <td className="py-2 px-3 text-center">
                            <input
                              type="checkbox"
                              disabled={beforeJoin}
                              checked={d.excluded}
                              aria-label={`Kecualikan ${p.name}`}
                              onChange={(e) =>
                                setEntryDrafts((prev) => ({
                                  ...prev,
                                  [p.id]: {
                                    ...d,
                                    excluded: e.target.checked,
                                    attendance: e.target.checked ? '' : d.attendance,
                                    activeness: e.target.checked ? '' : d.activeness,
                                    present: e.target.checked ? false : d.present,
                                  },
                                }))
                              }
                              className="w-4 h-4 accent-[#B45309] cursor-pointer disabled:cursor-not-allowed"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={Boolean(deleteEventTarget)}
        title="Hapus Event?"
        description={
          deleteEventTarget
            ? `Hapus event "${deleteEventTarget.name}" secara permanen? Tindakan ini hanya berhasil jika tidak ada anggota maupun pertemuan yang masih menggunakan event ini.`
            : ''
        }
        confirmLabel="Ya, Hapus Event"
        danger
        loading={deletingEvent}
        onConfirm={handleConfirmDeleteEvent}
        onCancel={() => setDeleteEventTarget(null)}
      />

      <ConfirmModal
        open={Boolean(deleteMeetingTarget)}
        title="Hapus Pertemuan?"
        description={
          deleteMeetingTarget
            ? `Hapus pertemuan "${deleteMeetingTarget.name}" beserta seluruh data kehadirannya? Perhitungan raport akan menyesuaikan setelah diterbitkan ulang.`
            : ''
        }
        confirmLabel="Ya, Hapus Pertemuan"
        danger
        loading={deletingMeeting}
        onConfirm={handleConfirmDeleteMeeting}
        onCancel={() => setDeleteMeetingTarget(null)}
      />

      <MeetingCsvImportModal
        open={showCsvImportModal}
        initialTab={csvImportTab}
        initialMeetingId={csvImportMeetingId}
        initialScopeKey={csvImportScopeKey}
        periodId={periodId}
        members={members}
        events={sortedEvents}
        meetings={sortedMeetings}
        onClose={() => setShowCsvImportModal(false)}
        onDataChanged={onDataChanged}
        onNotify={onNotify}
      />
    </div>
  );
}
