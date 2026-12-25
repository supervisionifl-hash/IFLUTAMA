import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  ListChecks,
  Upload,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import {
  formatMeetingDateShort,
  getMeetingParticipants,
  sortEvents,
  sortMeetings,
} from '../../lib/attendanceUtils';
import {
  buildEventAttendanceCsvTemplate,
  parseAndValidateEventAttendanceCsv,
  parseAndValidateEventsCsv,
  parseAndValidateMeetingCsv,
  parseAndValidateMeetingsListCsv,
  type EventAttendanceCsvPreview,
  type EventCsvPreview,
  type MeetingCsvPreview,
  type MeetingListCsvPreview,
} from '../../lib/csvValidation';
import { formatReadableError } from '../../lib/firebase';
import {
  batchSaveMeetingEntries,
  batchUpsertAttendanceEvents,
  batchUpsertAttendanceMeetings,
  saveMeetingEntries,
} from '../../lib/raportService';
import type {
  AdminMember,
  AttendanceEvent,
  AttendanceMeeting,
  MeetingAttendanceEntry,
} from '../../lib/types';
import { downloadCsvFile } from '../../lib/utils';
import { Modal } from '../Modal';

export type MeetingCsvImportTab = 'presensi_event' | 'presensi' | 'pertemuan' | 'event';

interface MeetingCsvImportModalProps {
  open: boolean;
  initialTab: MeetingCsvImportTab;
  initialMeetingId?: string | null;
  initialScopeKey?: string | null;
  periodId: string;
  members: AdminMember[];
  events: AttendanceEvent[];
  meetings: AttendanceMeeting[];
  onClose: () => void;
  onDataChanged: (next: { events?: AttendanceEvent[]; meetings?: AttendanceMeeting[] }) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export function MeetingCsvImportModal({
  open,
  initialTab,
  initialMeetingId,
  initialScopeKey,
  periodId,
  members,
  events,
  meetings,
  onClose,
  onDataChanged,
  onNotify,
}: MeetingCsvImportModalProps) {
  const sortedEvents = useMemo(() => sortEvents(events), [events]);
  const sortedMeetings = useMemo(() => sortMeetings(meetings), [meetings]);
  const eventById = useMemo(
    () => new Map(sortedEvents.map((e) => [e.id, e])),
    [sortedEvents]
  );

  // Scopes for Presensi per Event: every Program/Projek event + Bersama + Dirman
  const scopeOptions = useMemo(() => {
    const opts: Array<{ key: string; label: string; group: string; meetings: AttendanceMeeting[] }> = [];
    for (const ev of sortedEvents) {
      opts.push({
        key: `event:${ev.id}`,
        label: ev.name,
        group: ev.type === 'program' ? 'Program' : 'Projek',
        meetings: sortedMeetings.filter(
          (mt) => mt.jenis === 'event' && (mt.eventIds ?? []).includes(ev.id)
        ),
      });
    }
    opts.push({
      key: 'bersama',
      label: 'Event Bersama (Semua Staf)',
      group: 'Umum',
      meetings: sortedMeetings.filter((mt) => mt.jenis === 'bersama'),
    });
    opts.push({
      key: 'dirman',
      label: 'Direktur & Manajer (Dirman)',
      group: 'Umum',
      meetings: sortedMeetings.filter((mt) => mt.jenis === 'dirman'),
    });
    return opts;
  }, [sortedEvents, sortedMeetings]);

  const [tab, setTab] = useState<MeetingCsvImportTab>(initialTab);
  const [selectedMeetingId, setSelectedMeetingId] = useState<string>('');
  const [selectedScopeKey, setSelectedScopeKey] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [eventAttPreview, setEventAttPreview] = useState<EventAttendanceCsvPreview | null>(null);
  const [attPreview, setAttPreview] = useState<MeetingCsvPreview | null>(null);
  const [meetingPreview, setMeetingPreview] = useState<MeetingListCsvPreview | null>(null);
  const [eventPreview, setEventPreview] = useState<EventCsvPreview | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setErrorMsg(null);
    setEventAttPreview(null);
    setAttPreview(null);
    setMeetingPreview(null);
    setEventPreview(null);
    if (initialMeetingId && sortedMeetings.some((m) => m.id === initialMeetingId)) {
      setSelectedMeetingId(initialMeetingId);
    } else if (sortedMeetings.length > 0) {
      setSelectedMeetingId((prev) =>
        prev && sortedMeetings.some((m) => m.id === prev) ? prev : sortedMeetings[0].id
      );
    } else {
      setSelectedMeetingId('');
    }
    if (initialScopeKey && scopeOptions.some((s) => s.key === initialScopeKey)) {
      setSelectedScopeKey(initialScopeKey);
    } else if (scopeOptions.length > 0) {
      const firstWithMt = scopeOptions.find((s) => s.meetings.length > 0) ?? scopeOptions[0];
      setSelectedScopeKey((prev) =>
        prev && scopeOptions.some((s) => s.key === prev) ? prev : firstWithMt.key
      );
    } else {
      setSelectedScopeKey('');
    }
  }, [open, initialTab, initialMeetingId, initialScopeKey, sortedMeetings, scopeOptions]);

  const selectedScope = useMemo(
    () => scopeOptions.find((s) => s.key === selectedScopeKey) ?? null,
    [scopeOptions, selectedScopeKey]
  );

  const selectedScopeTemplate = useMemo(
    () =>
      selectedScope
        ? buildEventAttendanceCsvTemplate(selectedScope.meetings, members)
        : null,
    [selectedScope, members]
  );

  const selectedMeeting = useMemo(
    () => sortedMeetings.find((m) => m.id === selectedMeetingId) ?? null,
    [sortedMeetings, selectedMeetingId]
  );

  const selectedParticipants = useMemo(
    () => (selectedMeeting ? getMeetingParticipants(members, selectedMeeting) : []),
    [members, selectedMeeting]
  );

  const switchTab = (nextTab: MeetingCsvImportTab) => {
    setTab(nextTab);
    setErrorMsg(null);
  };

  // --- Downloads ---
  const handleDownloadEventTemplate = (includeExisting: boolean) => {
    const rows =
      includeExisting && sortedEvents.length > 0
        ? sortedEvents.map((e) => [e.name, e.type, e.order])
        : [
            ['Aku Pintar 1', 'program', 1],
            ['Aku Pintar 2', 'program', 2],
            ['GTG', 'projek', 1],
            ['GTC x YQ', 'projek', 2],
          ];
    downloadCsvFile(
      includeExisting ? 'daftar-event-saat-ini.csv' : 'template-event.csv',
      ['nama', 'jenis', 'urutan'],
      rows
    );
    onNotify('success', includeExisting ? 'Daftar event saat ini diekspor.' : 'Template CSV event diunduh.');
  };

  const handleDownloadMeetingListTemplate = (includeExisting: boolean) => {
    if (includeExisting && sortedMeetings.length > 0) {
      downloadCsvFile(
        'daftar-pertemuan-saat-ini.csv',
        ['nama', 'tanggal', 'urutan', 'jenis', 'event', 'sifat', 'dirman_ikut', 'status'],
        sortedMeetings.map((mt) => [
          mt.name,
          mt.date || '',
          mt.order,
          mt.jenis,
          mt.jenis === 'event'
            ? (mt.eventIds ?? [])
                .map((id) => eventById.get(id)?.name)
                .filter(Boolean)
                .join('|')
            : '',
          mt.sifat === 'tidak_wajib' ? 'tidak wajib' : 'wajib',
          mt.jenis === 'bersama' && mt.includeDirman ? 'ya' : 'tidak',
          mt.status,
        ])
      );
      onNotify('success', 'Daftar pertemuan saat ini diekspor.');
      return;
    }

    const firstEvent = sortedEvents[0]?.name || 'Aku Pintar 1';
    const secondEvent = sortedEvents[1]?.name || sortedEvents[0]?.name || 'GTG';
    downloadCsvFile(
      'template-pertemuan.csv',
      ['nama', 'tanggal', 'urutan', 'jenis', 'event', 'sifat', 'dirman_ikut', 'status'],
      [
        ['Pertemuan 1 - First Gathering', '2026-02-10', 1, 'event', firstEvent, 'wajib', 'tidak', 'draf'],
        ['Pertemuan Gabungan Event', '2026-02-17', 2, 'event', `${firstEvent}|${secondEvent}`, 'wajib', 'tidak', 'draf'],
        ['Rapat Bersama Staf', '2026-02-24', 3, 'bersama', '', 'wajib', 'ya', 'draf'],
        ['Kegiatan Opsional Bersama', '2026-03-03', 4, 'bersama', '', 'tidak wajib', 'tidak', 'draf'],
        ['Koordinasi Dirman', '2026-03-10', 5, 'dirman', '', 'wajib', 'tidak', 'draf'],
      ]
    );
    onNotify('success', 'Template CSV daftar pertemuan diunduh.');
  };

  const handleDownloadAttendanceTemplate = () => {
    if (!selectedMeeting) return;
    const participants = getMeetingParticipants(members, selectedMeeting);
    const safeFile =
      selectedMeeting.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') ||
      selectedMeeting.id;
    if (selectedMeeting.sifat === 'wajib') {
      downloadCsvFile(
        `presensi-${safeFile}.csv`,
        ['kode', 'nama', 'nilai_kehadiran', 'nilai_keaktifan'],
        participants.map((p) => {
          const e = selectedMeeting.entries?.[p.id];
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
        participants.map((p) => [
          p.code,
          p.name,
          selectedMeeting.entries?.[p.id]?.present === true ? 'ya' : '',
        ])
      );
    }
    onNotify(
      'success',
      `Template CSV presensi "${selectedMeeting.name}" (${participants.length} peserta) diunduh.`
    );
  };

  const handleDownloadEventAttendanceTemplate = () => {
    if (!selectedScope || !selectedScopeTemplate) return;
    if (selectedScope.meetings.length === 0) {
      onNotify('error', `Belum ada pertemuan di "${selectedScope.label}".`);
      return;
    }
    const safeFile =
      selectedScope.label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'event';
    downloadCsvFile(
      `presensi-event-${safeFile}.csv`,
      selectedScopeTemplate.headers,
      selectedScopeTemplate.rows
    );
    onNotify(
      'success',
      `Template CSV "${selectedScope.label}" (${selectedScope.meetings.length} pertemuan, ${selectedScopeTemplate.participantCount} peserta) diunduh.`
    );
  };

  // --- File Handlers ---
  const handleEventAttendanceFile = (e: ChangeEvent<HTMLInputElement>) => {
    if (!selectedScope) return;
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setErrorMsg(null);
      setEventAttPreview(
        parseAndValidateEventAttendanceCsv(
          String(reader.result ?? ''),
          selectedScope.meetings,
          members
        )
      );
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const handleEventFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setErrorMsg(null);
      setEventPreview(parseAndValidateEventsCsv(String(reader.result ?? ''), sortedEvents));
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const handleMeetingListFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setErrorMsg(null);
      setMeetingPreview(
        parseAndValidateMeetingsListCsv(String(reader.result ?? ''), sortedEvents, sortedMeetings)
      );
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const handleAttendanceFile = (e: ChangeEvent<HTMLInputElement>) => {
    if (!selectedMeeting) return;
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setErrorMsg(null);
      setAttPreview(
        parseAndValidateMeetingCsv(String(reader.result ?? ''), selectedMeeting, members)
      );
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  // --- Commit Handlers ---
  const handleSaveEvents = async () => {
    if (!eventPreview) return;
    const valid = eventPreview.rows.filter((r) => r.errors.length === 0);
    if (valid.length === 0) {
      setErrorMsg('Tidak ada baris event valid untuk disimpan.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const next = await batchUpsertAttendanceEvents(periodId, valid, sortedEvents);
      onDataChanged({ events: next });
      setEventPreview(null);
      onNotify('success', `${valid.length} event berhasil diimpor.`);
    } catch (err) {
      const msg = formatReadableError(err);
      setErrorMsg(msg);
      onNotify('error', msg);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMeetings = async () => {
    if (!meetingPreview) return;
    const valid = meetingPreview.rows.filter((r) => r.errors.length === 0);
    if (valid.length === 0) {
      setErrorMsg('Tidak ada baris pertemuan valid untuk disimpan.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const next = await batchUpsertAttendanceMeetings(periodId, valid, sortedMeetings);
      onDataChanged({ meetings: next });
      setMeetingPreview(null);
      onNotify('success', `${valid.length} pertemuan berhasil diimpor.`);
    } catch (err) {
      const msg = formatReadableError(err);
      setErrorMsg(msg);
      onNotify('error', msg);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAttendance = async () => {
    if (!selectedMeeting || !attPreview) return;
    const valid = attPreview.rows.filter((r) => r.errors.length === 0 && r.memberId);
    if (valid.length === 0) {
      setErrorMsg('Tidak ada baris presensi valid untuk disimpan.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const nextEntries: Record<string, MeetingAttendanceEntry> = {
        ...(selectedMeeting.entries ?? {}),
      };
      for (const r of valid) {
        const mid = r.memberId!;
        if (selectedMeeting.sifat === 'wajib') {
          nextEntries[mid] = {
            attendance: r.attendance,
            activeness: r.activeness,
            present: null,
          };
        } else {
          nextEntries[mid] = {
            attendance: null,
            activeness: null,
            present: r.present === true,
          };
        }
      }
      const saved = await saveMeetingEntries(periodId, selectedMeeting, nextEntries);
      onDataChanged({
        meetings: sortMeetings(sortedMeetings.map((mt) => (mt.id === saved.id ? saved : mt))),
      });
      setAttPreview(null);
      onNotify(
        'success',
        `${valid.length} baris presensi berhasil diimpor ke "${selectedMeeting.name}".`
      );
    } catch (err) {
      const msg = formatReadableError(err);
      setErrorMsg(msg);
      onNotify('error', msg);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEventAttendance = async () => {
    if (!selectedScope || !eventAttPreview) return;
    const valid = eventAttPreview.rows.filter((r) => r.errors.length === 0 && r.memberId);
    if (valid.length === 0) {
      setErrorMsg('Tidak ada baris presensi event valid untuk disimpan.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const updates: Array<{
        meeting: AttendanceMeeting;
        entries: Record<string, MeetingAttendanceEntry>;
      }> = [];

      for (const col of eventAttPreview.columns) {
        const mt = selectedScope.meetings.find((m) => m.id === col.meetingId);
        if (!mt) continue;
        const nextEntries: Record<string, MeetingAttendanceEntry> = { ...(mt.entries ?? {}) };
        let touched = false;
        for (const row of valid) {
          const mid = row.memberId!;
          const cell = row.cells[col.meetingId];
          if (!cell || !cell.isParticipant || cell.skipped) continue;
          const prev = nextEntries[mid];
          if (col.sifat === 'wajib') {
            nextEntries[mid] = {
              attendance: col.attendanceColIdx !== -1 ? cell.attendance : (prev?.attendance ?? null),
              activeness: col.activenessColIdx !== -1 ? cell.activeness : (prev?.activeness ?? null),
              present: null,
            };
          } else {
            nextEntries[mid] = {
              attendance: null,
              activeness: null,
              present: cell.present === true,
            };
          }
          touched = true;
        }
        if (touched) {
          updates.push({ meeting: mt, entries: nextEntries });
        }
      }

      const nextMeetings = await batchSaveMeetingEntries(periodId, updates);
      onDataChanged({ meetings: nextMeetings });
      setEventAttPreview(null);
      onNotify(
        'success',
        `${valid.length} peserta berhasil diimpor ke ${updates.length} pertemuan pada "${selectedScope.label}".`
      );
    } catch (err) {
      const msg = formatReadableError(err);
      setErrorMsg(msg);
      onNotify('error', msg);
    } finally {
      setBusy(false);
    }
  };

  const validEventAttCount = eventAttPreview
    ? eventAttPreview.rows.filter((r) => r.errors.length === 0 && r.memberId).length
    : 0;
  const validAttCount = attPreview ? attPreview.rows.filter((r) => r.errors.length === 0 && r.memberId).length : 0;
  const validMeetingCount = meetingPreview ? meetingPreview.rows.filter((r) => r.errors.length === 0).length : 0;
  const validEventCount = eventPreview ? eventPreview.rows.filter((r) => r.errors.length === 0).length : 0;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Impor CSV Pertemuan & Kehadiran"
      subtitle="Impor presensi sekaligus per event, per pertemuan, daftar pertemuan massal, atau daftar event."
      size="4xl"
      busy={busy}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-[#64748B]">
            Format file: UTF-8, pemisah koma (<span className="font-mono">,</span>) atau titik koma (<span className="font-mono">;</span>).
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="ios-btn ios-btn-secondary min-h-[40px]"
            >
              Tutup
            </button>
            {tab === 'presensi_event' && eventAttPreview && !eventAttPreview.headerError && (
              <button
                type="button"
                disabled={busy || validEventAttCount === 0}
                onClick={handleSaveEventAttendance}
                className="ios-btn ios-btn-primary min-h-[40px]"
              >
                {busy ? 'Menyimpan...' : `Simpan ${validEventAttCount} Peserta Valid`}
              </button>
            )}
            {tab === 'presensi' && attPreview && !attPreview.headerError && (
              <button
                type="button"
                disabled={busy || validAttCount === 0}
                onClick={handleSaveAttendance}
                className="ios-btn ios-btn-primary min-h-[40px]"
              >
                {busy ? 'Menyimpan...' : `Simpan ${validAttCount} Baris Valid`}
              </button>
            )}
            {tab === 'pertemuan' && meetingPreview && !meetingPreview.headerError && (
              <button
                type="button"
                disabled={busy || validMeetingCount === 0}
                onClick={handleSaveMeetings}
                className="ios-btn ios-btn-primary min-h-[40px]"
              >
                {busy ? 'Menyimpan...' : `Simpan ${validMeetingCount} Pertemuan Valid`}
              </button>
            )}
            {tab === 'event' && eventPreview && !eventPreview.headerError && (
              <button
                type="button"
                disabled={busy || validEventCount === 0}
                onClick={handleSaveEvents}
                className="ios-btn ios-btn-primary min-h-[40px]"
              >
                {busy ? 'Menyimpan...' : `Simpan ${validEventCount} Event Valid`}
              </button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-[#E2E8F0] pb-3">
          {(
            [
              { key: 'presensi_event', label: 'Presensi per Event', icon: FileSpreadsheet },
              { key: 'presensi', label: 'Presensi per Pertemuan', icon: Users },
              { key: 'pertemuan', label: 'Daftar Pertemuan', icon: Calendar },
              { key: 'event', label: 'Daftar Event', icon: ListChecks },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => switchTab(item.key)}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer border transition-colors ${
                  active
                    ? 'bg-[#0F2544] border-[#0F2544] text-white'
                    : 'bg-white border-[#CBD5E1] text-[#334E68] hover:bg-[#F8FAFC]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs font-semibold text-[#B91C1C] flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* === TAB 0: PRESENSI PER EVENT (MATRIX SEMUA PERTEMUAN) === */}
        {tab === 'presensi_event' && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-3">
              <div>
                <label className="block text-xs font-bold text-[#0F2544] mb-1">
                  Pilih Event / Kelompok
                </label>
                <select
                  value={selectedScopeKey}
                  onChange={(e) => {
                    setSelectedScopeKey(e.target.value);
                    setEventAttPreview(null);
                    setErrorMsg(null);
                  }}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-[#CBD5E1] bg-white text-sm"
                >
                  {(['Program', 'Projek', 'Umum'] as const).map((grp) => {
                    const items = scopeOptions.filter((o) => o.group === grp);
                    if (items.length === 0) return null;
                    return (
                      <optgroup key={grp} label={grp}>
                        {items.map((opt) => (
                          <option key={opt.key} value={opt.key}>
                            {opt.label} ({opt.meetings.length} pertemuan)
                          </option>
                        ))}
                      </optgroup>
                    );
                  })}
                </select>
              </div>

              {selectedScope && selectedScope.meetings.length === 0 ? (
                <div className="p-3 rounded-lg bg-white border border-[#E2E8F0] text-xs text-[#64748B] flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Belum ada pertemuan untuk <strong>{selectedScope.label}</strong>. Tambah pertemuan terlebih dahulu agar template kolom dapat dibuat.
                  </span>
                  <button
                    type="button"
                    onClick={() => switchTab('pertemuan')}
                    className="min-h-[32px] px-3 rounded-lg bg-[#0D9488] text-white font-semibold cursor-pointer"
                  >
                    Impor Daftar Pertemuan
                  </button>
                </div>
              ) : selectedScope && selectedScopeTemplate ? (
                <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
                  <div className="text-xs text-[#475569] space-y-1 max-w-xl">
                    <p>
                      Mencakup <strong>{selectedScope.meetings.length} pertemuan</strong> dan{' '}
                      <strong>{selectedScopeTemplate.participantCount} peserta unik</strong> (nilai yang sudah tersimpan ikut terisi di template).
                    </p>
                    <p className="text-[11px] text-[#64748B]">
                      Satu baris per anggota dengan kolom per pertemuan: <span className="font-mono">Nama Pertemuan | Kehadiran</span> &amp; <span className="font-mono">| Keaktifan</span> (wajib, kosong = 0*), atau <span className="font-mono">| Hadir</span> (tidak wajib, isi &quot;ya&quot;/kosong). Sel non-peserta bertanda <span className="font-mono">-</span> dan dilewati otomatis.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadEventAttendanceTemplate}
                      className="min-h-[38px] px-3 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#0F2544] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Unduh Template Event</span>
                    </button>
                    <label className="min-h-[38px] px-3.5 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>Pilih File CSV Event</span>
                      <input
                        type="file"
                        accept=".csv,text/csv"
                        className="hidden"
                        onChange={handleEventAttendanceFile}
                      />
                    </label>
                  </div>
                </div>
              ) : null}
            </div>

            {eventAttPreview && selectedScope && (
              <div className="p-3.5 rounded-xl border border-[#0D9488]/40 bg-[#ECFDF9]/40 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-[#0F2544]">
                      Pratinjau Presensi Event · {selectedScope.label}
                    </p>
                    {!eventAttPreview.headerError && (
                      <p className="text-xs text-[#334E68]">
                        {eventAttPreview.matchedMeetingsCount} dari {selectedScope.meetings.length} pertemuan cocok ·{' '}
                        {validEventAttCount} peserta valid · {eventAttPreview.errorCount} error ·{' '}
                        {eventAttPreview.warningCount} peringatan
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setEventAttPreview(null)}
                    className="min-h-[32px] px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs font-semibold cursor-pointer"
                  >
                    Bersihkan
                  </button>
                </div>

                {eventAttPreview.headerError ? (
                  <p className="text-xs font-semibold text-[#B91C1C]">{eventAttPreview.headerError}</p>
                ) : (
                  <div className="overflow-x-auto max-h-72 bg-white rounded-lg border border-[#DCE3EC]">
                    <table className="w-full text-left text-xs border-collapse whitespace-nowrap">
                      <thead className="bg-[#F8FAFC] sticky top-0 border-b border-[#DCE3EC] z-10">
                        <tr>
                          <th className="py-2 px-2.5">Baris</th>
                          <th className="py-2 px-2.5">Kode</th>
                          <th className="py-2 px-2.5">Nama</th>
                          {eventAttPreview.columns.map((col) => (
                            <th key={col.meetingId} className="py-2 px-2.5 text-center border-l border-[#E2E8F0]">
                              <div className="font-semibold text-[#0F2544]">{col.meetingName}</div>
                              <div className="text-[10px] font-normal text-[#64748B]">
                                {col.sifat === 'wajib' ? 'Hadir / Aktif' : 'Hadir'}
                              </div>
                            </th>
                          ))}
                          <th className="py-2 px-2.5 border-l border-[#E2E8F0]">Validasi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EDF2F7]">
                        {eventAttPreview.rows.map((r) => (
                          <tr key={r.rowIndex} className={r.errors.length > 0 ? 'bg-[#FEF2F2]/70' : ''}>
                            <td className="py-1.5 px-2.5 font-mono">{r.rowIndex}</td>
                            <td className="py-1.5 px-2.5 font-mono">{r.kode}</td>
                            <td className="py-1.5 px-2.5 font-medium text-[#0F2544]">{r.nama}</td>
                            {eventAttPreview.columns.map((col) => {
                              const cell = r.cells[col.meetingId];
                              if (!cell || cell.skipped) {
                                return (
                                  <td
                                    key={col.meetingId}
                                    className="py-1.5 px-2.5 text-center text-[#94A3B8] border-l border-[#EDF2F7]"
                                  >
                                    -
                                  </td>
                                );
                              }
                              if (col.sifat === 'wajib') {
                                const attText = cell.attendance !== null ? String(cell.attendance) : '0*';
                                const actText = cell.activeness !== null ? String(cell.activeness) : '0*';
                                return (
                                  <td
                                    key={col.meetingId}
                                    className="py-1.5 px-2.5 text-center font-mono border-l border-[#EDF2F7]"
                                  >
                                    {attText} / {actText}
                                  </td>
                                );
                              }
                              return (
                                <td
                                  key={col.meetingId}
                                  className="py-1.5 px-2.5 text-center border-l border-[#EDF2F7]"
                                >
                                  {cell.present === true ? 'Ya' : cell.present === false ? '-' : 'Invalid'}
                                </td>
                              );
                            })}
                            <td className="py-1.5 px-2.5 border-l border-[#EDF2F7] whitespace-normal min-w-[180px]">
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
          </div>
        )}

        {/* === TAB 1: PRESENSI PER PERTEMUAN === */}
        {tab === 'presensi' && (
          <div className="space-y-4">
            {sortedMeetings.length === 0 ? (
              <div className="p-6 text-center rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] space-y-2">
                <FileSpreadsheet className="w-7 h-7 text-[#64748B] mx-auto" />
                <p className="text-sm font-semibold text-[#0F2544]">Belum ada pertemuan</p>
                <p className="text-xs text-[#64748B]">
                  Buat pertemuan secara manual atau impor sekaligus lewat tab <strong>Daftar Pertemuan</strong>.
                </p>
                <button
                  type="button"
                  onClick={() => switchTab('pertemuan')}
                  className="mt-1 min-h-[36px] px-3.5 rounded-lg bg-[#0D9488] text-white text-xs font-semibold cursor-pointer"
                >
                  Buka Impor Daftar Pertemuan
                </button>
              </div>
            ) : (
              <>
                <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-[#0F2544] mb-1">
                      Pilih Pertemuan Tujuan
                    </label>
                    <select
                      value={selectedMeetingId}
                      onChange={(e) => {
                        setSelectedMeetingId(e.target.value);
                        setAttPreview(null);
                        setErrorMsg(null);
                      }}
                      className="w-full min-h-[42px] px-3 rounded-xl border border-[#CBD5E1] bg-white text-sm"
                    >
                      {sortedMeetings.map((mt) => (
                        <option key={mt.id} value={mt.id}>
                          {mt.name} — {mt.sifat === 'wajib' ? 'Wajib' : 'Tidak Wajib'} ({mt.status === 'selesai' ? 'Selesai' : 'Draf'})
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedMeeting && (
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <div className="text-xs text-[#475569] space-y-0.5">
                        <p>
                          Tanggal: <strong>{formatMeetingDateShort(selectedMeeting.date)}</strong> · Peserta:{' '}
                          <strong>{selectedParticipants.length} anggota</strong>
                        </p>
                        <p>
                          Kolom CSV:{' '}
                          {selectedMeeting.sifat === 'wajib' ? (
                            <span className="font-mono text-[#0F2544]">
                              kode, nama, nilai_kehadiran, nilai_keaktifan
                            </span>
                          ) : (
                            <span className="font-mono text-[#0F2544]">
                              kode, nama, hadir
                            </span>
                          )}{' '}
                          {selectedMeeting.sifat === 'wajib'
                            ? '(kosong dihitung 0*)'
                            : '(isi "ya" jika hadir, kosongkan jika tidak)'}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleDownloadAttendanceTemplate}
                          className="min-h-[38px] px-3 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#0F2544] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Unduh Template Peserta</span>
                        </button>
                        <label className="min-h-[38px] px-3.5 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                          <Upload className="w-3.5 h-3.5" />
                          <span>Pilih File CSV</span>
                          <input type="file" accept=".csv,text/csv" className="hidden" onChange={handleAttendanceFile} />
                        </label>
                      </div>
                    </div>
                  )}
                </div>

                {attPreview && selectedMeeting && (
                  <div className="p-3.5 rounded-xl border border-[#0D9488]/40 bg-[#ECFDF9]/40 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-[#0F2544]">
                          Pratinjau Presensi · {selectedMeeting.name}
                        </p>
                        {!attPreview.headerError && (
                          <p className="text-xs text-[#334E68]">
                            {validAttCount} valid · {attPreview.errorCount} error · {attPreview.warningCount} peringatan
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setAttPreview(null)}
                        className="min-h-[32px] px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs font-semibold cursor-pointer"
                      >
                        Bersihkan
                      </button>
                    </div>

                    {attPreview.headerError ? (
                      <p className="text-xs font-semibold text-[#B91C1C]">{attPreview.headerError}</p>
                    ) : (
                      <div className="overflow-x-auto max-h-64 bg-white rounded-lg border border-[#DCE3EC]">
                        <table className="w-full text-left text-xs border-collapse">
                          <thead className="bg-[#F8FAFC] sticky top-0 border-b border-[#DCE3EC]">
                            <tr>
                              <th className="py-2 px-2.5">Baris</th>
                              <th className="py-2 px-2.5">Kode</th>
                              <th className="py-2 px-2.5">Nama</th>
                              {selectedMeeting.sifat === 'wajib' ? (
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
                            {attPreview.rows.map((r) => (
                              <tr key={r.rowIndex} className={r.errors.length > 0 ? 'bg-[#FEF2F2]/70' : ''}>
                                <td className="py-1.5 px-2.5 font-mono">{r.rowIndex}</td>
                                <td className="py-1.5 px-2.5 font-mono">{r.kode}</td>
                                <td className="py-1.5 px-2.5">{r.nama}</td>
                                {selectedMeeting.sifat === 'wajib' ? (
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
              </>
            )}
          </div>
        )}

        {/* === TAB 2: DAFTAR PERTEMUAN === */}
        {tab === 'pertemuan' && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-3">
              <div className="text-xs text-[#334E68] space-y-1">
                <p className="font-bold text-[#0F2544]">Kolom CSV Daftar Pertemuan:</p>
                <p className="font-mono text-[11px] bg-white border border-[#DCE3EC] rounded-lg px-2.5 py-1.5">
                  nama, tanggal, urutan, jenis, event, sifat, dirman_ikut, status
                </p>
                <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-[#475569]">
                  <li><strong>jenis</strong>: <span className="font-mono">event</span>, <span className="font-mono">bersama</span>, atau <span className="font-mono">dirman</span>.</li>
                  <li><strong>event</strong>: wajib jika jenis <span className="font-mono">event</span>; pisahkan beberapa event dengan <span className="font-mono">|</span> (mis. <span className="font-mono">Aku Pintar 1|GTG</span>). Pastikan event sudah ada.</li>
                  <li><strong>tanggal</strong>: <span className="font-mono">YYYY-MM-DD</span> atau <span className="font-mono">DD/MM/YYYY</span> (boleh kosong).</li>
                  <li><strong>sifat</strong>: <span className="font-mono">wajib</span> atau <span className="font-mono">tidak wajib</span> (jenis <span className="font-mono">event</span> &amp; <span className="font-mono">dirman</span> selalu wajib).</li>
                  <li><strong>dirman_ikut</strong>: <span className="font-mono">ya</span> / <span className="font-mono">tidak</span> (khusus jenis <span className="font-mono">bersama</span>). <strong>status</strong>: <span className="font-mono">draf</span> atau <span className="font-mono">selesai</span>.</li>
                  <li>Pertemuan dengan nama &amp; jenis yang sama akan diperbarui tanpa menghapus nilai presensi yang sudah ada.</li>
                </ul>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleDownloadMeetingListTemplate(false)}
                  className="min-h-[38px] px-3 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#0F2544] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh Template</span>
                </button>
                {sortedMeetings.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleDownloadMeetingListTemplate(true)}
                    className="min-h-[38px] px-3 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#0F2544] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Ekspor Daftar Saat Ini</span>
                  </button>
                )}
                <label className="min-h-[38px] px-3.5 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Pilih File CSV Pertemuan</span>
                  <input type="file" accept=".csv,text/csv" className="hidden" onChange={handleMeetingListFile} />
                </label>
              </div>
            </div>

            {meetingPreview && (
              <div className="p-3.5 rounded-xl border border-[#0D9488]/40 bg-[#ECFDF9]/40 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-[#0F2544]">Pratinjau Daftar Pertemuan</p>
                    {!meetingPreview.headerError && (
                      <p className="text-xs text-[#334E68]">
                        {validMeetingCount} valid · {meetingPreview.errorCount} error · {meetingPreview.warningCount} peringatan
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setMeetingPreview(null)}
                    className="min-h-[32px] px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs font-semibold cursor-pointer"
                  >
                    Bersihkan
                  </button>
                </div>

                {meetingPreview.headerError ? (
                  <p className="text-xs font-semibold text-[#B91C1C]">{meetingPreview.headerError}</p>
                ) : (
                  <div className="overflow-x-auto max-h-72 bg-white rounded-lg border border-[#DCE3EC]">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-[#F8FAFC] sticky top-0 border-b border-[#DCE3EC]">
                        <tr>
                          <th className="py-2 px-2.5">Baris</th>
                          <th className="py-2 px-2.5">Aksi</th>
                          <th className="py-2 px-2.5">Nama</th>
                          <th className="py-2 px-2.5">Tanggal</th>
                          <th className="py-2 px-2.5">Jenis / Event</th>
                          <th className="py-2 px-2.5">Sifat</th>
                          <th className="py-2 px-2.5">Status</th>
                          <th className="py-2 px-2.5">Validasi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EDF2F7]">
                        {meetingPreview.rows.map((r) => (
                          <tr key={r.rowIndex} className={r.errors.length > 0 ? 'bg-[#FEF2F2]/70' : ''}>
                            <td className="py-1.5 px-2.5 font-mono">{r.rowIndex}</td>
                            <td className="py-1.5 px-2.5">
                              {r.errors.length === 0 ? (
                                <span
                                  className={`font-semibold ${
                                    r.action === 'update' ? 'text-[#B45309]' : 'text-[#0F766E]'
                                  }`}
                                >
                                  {r.action === 'update' ? 'Perbarui' : 'Baru'}
                                </span>
                              ) : (
                                <span className="text-[#B91C1C] font-semibold">Tolak</span>
                              )}
                            </td>
                            <td className="py-1.5 px-2.5 font-medium text-[#0F2544]">{r.name || '—'}</td>
                            <td className="py-1.5 px-2.5 font-mono">{r.date || '—'}</td>
                            <td className="py-1.5 px-2.5">
                              <span className="capitalize">{r.jenis}</span>
                              {r.eventNames.length > 0 && (
                                <span className="text-[#64748B]"> ({r.eventNames.join(', ')})</span>
                              )}
                              {r.jenis === 'bersama' && r.includeDirman && (
                                <span className="text-[#64748B]"> (+Dirman)</span>
                              )}
                            </td>
                            <td className="py-1.5 px-2.5">{r.sifat === 'wajib' ? 'Wajib' : 'Tidak Wajib'}</td>
                            <td className="py-1.5 px-2.5 capitalize">{r.status}</td>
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
          </div>
        )}

        {/* === TAB 3: DAFTAR EVENT === */}
        {tab === 'event' && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-3">
              <div className="text-xs text-[#334E68] space-y-1">
                <p className="font-bold text-[#0F2544]">Kolom CSV Daftar Event (Program &amp; Projek):</p>
                <p className="font-mono text-[11px] bg-white border border-[#DCE3EC] rounded-lg px-2.5 py-1.5">
                  nama, jenis, urutan
                </p>
                <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-[#475569]">
                  <li><strong>jenis</strong>: <span className="font-mono">program</span> atau <span className="font-mono">projek</span>.</li>
                  <li><strong>urutan</strong>: angka urutan tampil (opsional; otomatis berurutan jika kosong).</li>
                  <li>Event dengan nama yang sama akan diperbarui tanpa menghapus anggota atau pertemuan yang sudah terhubung.</li>
                </ul>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleDownloadEventTemplate(false)}
                  className="min-h-[38px] px-3 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#0F2544] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh Template</span>
                </button>
                {sortedEvents.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleDownloadEventTemplate(true)}
                    className="min-h-[38px] px-3 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#0F2544] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Ekspor Event Saat Ini</span>
                  </button>
                )}
                <label className="min-h-[38px] px-3.5 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Pilih File CSV Event</span>
                  <input type="file" accept=".csv,text/csv" className="hidden" onChange={handleEventFile} />
                </label>
              </div>
            </div>

            {eventPreview && (
              <div className="p-3.5 rounded-xl border border-[#0D9488]/40 bg-[#ECFDF9]/40 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-[#0F2544]">Pratinjau Daftar Event</p>
                    {!eventPreview.headerError && (
                      <p className="text-xs text-[#334E68]">
                        {validEventCount} valid · {eventPreview.errorCount} error · {eventPreview.warningCount} peringatan
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setEventPreview(null)}
                    className="min-h-[32px] px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs font-semibold cursor-pointer"
                  >
                    Bersihkan
                  </button>
                </div>

                {eventPreview.headerError ? (
                  <p className="text-xs font-semibold text-[#B91C1C]">{eventPreview.headerError}</p>
                ) : (
                  <div className="overflow-x-auto max-h-64 bg-white rounded-lg border border-[#DCE3EC]">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-[#F8FAFC] sticky top-0 border-b border-[#DCE3EC]">
                        <tr>
                          <th className="py-2 px-2.5">Baris</th>
                          <th className="py-2 px-2.5">Aksi</th>
                          <th className="py-2 px-2.5">Nama Event</th>
                          <th className="py-2 px-2.5">Jenis</th>
                          <th className="py-2 px-2.5 text-right">Urutan</th>
                          <th className="py-2 px-2.5">Validasi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EDF2F7]">
                        {eventPreview.rows.map((r) => (
                          <tr key={r.rowIndex} className={r.errors.length > 0 ? 'bg-[#FEF2F2]/70' : ''}>
                            <td className="py-1.5 px-2.5 font-mono">{r.rowIndex}</td>
                            <td className="py-1.5 px-2.5">
                              {r.errors.length === 0 ? (
                                <span
                                  className={`font-semibold ${
                                    r.action === 'update' ? 'text-[#B45309]' : 'text-[#0F766E]'
                                  }`}
                                >
                                  {r.action === 'update' ? 'Perbarui' : 'Baru'}
                                </span>
                              ) : (
                                <span className="text-[#B91C1C] font-semibold">Tolak</span>
                              )}
                            </td>
                            <td className="py-1.5 px-2.5 font-medium text-[#0F2544]">{r.name || '—'}</td>
                            <td className="py-1.5 px-2.5 capitalize">{r.typeRaw || r.type}</td>
                            <td className="py-1.5 px-2.5 text-right font-mono">{r.order}</td>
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
          </div>
        )}
      </div>
    </Modal>
  );
}
