import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FileArchive,
  KeyRound,
  Link2,
  Lock,
  Mail,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { useAppearance } from '../../lib/AppearanceContext';
import { DEFAULT_PORTAL_URL } from '../../lib/constants';
import { buildAppearancePdfOptions } from '../../lib/appearanceService';
import { useBranding } from '../../lib/BrandingContext';
import { useCopy } from '../../lib/CopyContext';
import { getPdfCopySubset } from '../../lib/copyDefaults';
import { Modal } from '../Modal';
import { ConfirmModal } from '../ConfirmModal';
import { ContentCardSkeleton } from '../Skeleton';
import {
  auth,
  clearCachedGmailToken,
  connectGmailWithPopup,
  getCachedGmailToken,
} from '../../lib/adminAuth';
import { formatReadableError } from '../../lib/firebase';
import {
  cloneDefaultEmailSettings,
  fetchEmailSettings,
  type EmailSettingsDoc,
} from '../../lib/emailConfig';
import { loadRaportEmailLogs, saveRaportEmailLog } from '../../lib/firestoreService';
import {
  buildRaportPublishedEmail,
  GmailAuthExpiredError,
  isValidRecipientEmail,
  MAX_EMAILS_PER_RUN,
  sendRaportEmailViaGmail,
} from '../../lib/gmailService';
import {
  computeDirmanRecap,
  computeEventRecaps,
  formatMeetingDateShort,
  formatNumId,
  getMeetingEffectiveLabel,
  getMemberCategory,
  getMemberEventIds,
  getUnfilledMandatoryMeetings,
  hasCompletedMeetings,
  MEMBER_CATEGORY_LABELS,
  sortEvents,
  sortMeetings,
} from '../../lib/attendanceUtils';
import {
  batchUpsertKpiInputs,
  getRaportConfig,
  loadAllPublishedRaports,
  loadAllRaportInputs,
  loadAttendanceEvents,
  loadAttendanceMeetings,
  publishRaportSnapshots,
  saveRaportConfig,
  saveSingleRaportInput,
  syncBrandingToPublishedRaports,
  unpublishRaportSnapshot,
  unpublishRaportSnapshotsWithProgress,
  type UnpublishFailure,
  type UnpublishTarget,
} from '../../lib/raportService';
import { loadRankingConfig, unpublishRankings } from '../../lib/rankingService';
import {
  buildPublishedSnapshot,
  computeKpiMonthlyAverage,
  computeRaportForMember,
  DEFAULT_RAPORT_CONFIG,
  formatRaportScore,
  formatWeightPct,
  hasUnpublishedRaportChanges,
  isValidHttpUrl,
  parseAndValidateKpiCsv,
  resolveLogoDisplayConfig,
  truncate2,
} from '../../lib/raportUtils';
import {
  formatKpiMonthKey,
  getKpiMonthsForPeriod,
  getSortedKpiMonthlyEntries,
  readKpiMonthValue,
} from '../../lib/termRaport';
import type {
  AdminDashboardData,
  AttendanceEvent,
  AttendanceMeeting,
  ComputedRaport,
  DepartmentDriveLinks,
  EmailLog,
  GradeThreshold,
  MemberCategory,
  ParsedKpiCsvRow,
  PublishedRaport,
  RaportAttachment,
  RaportConfig,
  RaportInput,
} from '../../lib/types';
import { downloadCsvFile } from '../../lib/utils';
const AdminEmailTemplateEditor = lazy(() =>
  import('./AdminEmailTemplateEditor').then((m) => ({
    default: m.AdminEmailTemplateEditor,
  })),
);
import { AdminMeetingsSubTab } from './AdminMeetingsSubTab';
import { AdminRankingsTab } from './AdminRankingsTab';

interface AdminRaportTabProps {
  data: AdminDashboardData;
  currentAdminEmail: string;
  sectionMode?: 'full' | 'attendance' | 'kpi' | 'raport';
  onNotify: (type: 'success' | 'error', text: string) => void;
}

type SubTab = 'rekap' | 'pertemuan' | 'import' | 'config' | 'links' | 'email_raport' | 'peringkat';
type StatusFilter = 'all' | 'published' | 'draft' | 'incomplete';

export function AdminRaportTab({
  data,
  currentAdminEmail,
  sectionMode = 'full',
  onNotify,
}: AdminRaportTabProps) {
  const { period, members, assignments, responses } = data;
  const { branding } = useBranding();
  const { copy } = useCopy();
  const { config: appearanceConfig, photos: appearancePhotos } = useAppearance();
  const periodMonths = useMemo(() => getKpiMonthsForPeriod(period.name), [period.name]);
  const [subTab, setSubTab] = useState<SubTab>(() =>
    sectionMode === 'attendance' ? 'pertemuan' : sectionMode === 'kpi' ? 'import' : 'rekap'
  );

  useEffect(() => {
    if (sectionMode === 'attendance') setSubTab('pertemuan');
    else if (sectionMode === 'kpi') setSubTab('import');
    else if (sectionMode === 'raport' && (subTab === 'pertemuan' || subTab === 'import')) {
      setSubTab('rekap');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sectionMode]);

  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<RaportConfig>(DEFAULT_RAPORT_CONFIG);
  const [inputs, setInputs] = useState<Record<string, RaportInput>>({});
  const [publishedMap, setPublishedMap] = useState<Record<string, PublishedRaport>>({});
  const [events, setEvents] = useState<AttendanceEvent[]>([]);
  const [meetings, setMeetings] = useState<AttendanceMeeting[]>([]);
  const [syncingLogos, setSyncingLogos] = useState(false);

  // Rekap filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [kategoriFilter, setKategoriFilter] = useState<'all' | MemberCategory>('all');
  const [eventTypeFilter, setEventTypeFilter] = useState<'all' | 'program' | 'projek'>('all');
  const [eventFilter, setEventFilter] = useState<string>('all');

  // Edit single member input modal
  const [editMemberId, setEditMemberId] = useState<string | null>(null);
  const [editKpi, setEditKpi] = useState('');
  const [editKpiMonthly, setEditKpiMonthly] = useState<Record<string, string>>({});
  const [newKpiMonth, setNewKpiMonth] = useState<number>(() => new Date().getMonth() + 1);
  const [newKpiYear, setNewKpiYear] = useState<string>(() => String(new Date().getFullYear()));
  const [editKpiNote, setEditKpiNote] = useState('');
  const [editAttendance, setEditAttendance] = useState('');
  const [editActiveness, setEditActiveness] = useState('');
  const [editPeerOverride, setEditPeerOverride] = useState('');
  const [editIndividualAttachments, setEditIndividualAttachments] = useState<RaportAttachment[]>([]);
  const [editError, setEditError] = useState<string | null>(null);
  const [editInitialSnapshot, setEditInitialSnapshot] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const editFormDirty = useMemo(() => {
    if (!editMemberId) return false;
    const current = JSON.stringify({
      kpi: editKpi,
      kpiMonthly: editKpiMonthly,
      note: editKpiNote,
      att: editAttendance,
      act: editActiveness,
      peer: editPeerOverride,
      atts: editIndividualAttachments,
    });
    return current !== editInitialSnapshot;
  }, [
    editMemberId,
    editKpi,
    editKpiMonthly,
    editKpiNote,
    editAttendance,
    editActiveness,
    editPeerOverride,
    editIndividualAttachments,
    editInitialSnapshot,
  ]);

  // CSV imports
  const [kpiPreview, setKpiPreview] = useState<{
    headerError?: string;
    rows: ParsedKpiCsvRow[];
    errorCount: number;
    warningCount: number;
  } | null>(null);
  const [savingKpiCsv, setSavingKpiCsv] = useState(false);
  const [kpiSaveError, setKpiSaveError] = useState<string | null>(null);

  // Config & links saving
  const [savingConfig, setSavingConfig] = useState(false);

  // Publish confirmations
  const [confirmPublishTarget, setConfirmPublishTarget] = useState<ComputedRaport | null>(null);
  const [confirmPublishAll, setConfirmPublishAll] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [sendEmailAfterPublish, setSendEmailAfterPublish] = useState(false);

  // Unpublish all published raports (layered confirmation + progress + retry)
  const [unpublishAllOpen, setUnpublishAllOpen] = useState(false);
  const [unpublishAllStep, setUnpublishAllStep] = useState<1 | 2 | 3>(1);
  const [unpublishAllPhrase, setUnpublishAllPhrase] = useState('');
  const [unpublishAllRunning, setUnpublishAllRunning] = useState(false);
  const [unpublishAllProgress, setUnpublishAllProgress] = useState<{
    done: number;
    total: number;
    currentName: string;
  } | null>(null);
  const [unpublishAllFailures, setUnpublishAllFailures] = useState<UnpublishFailure[]>([]);
  const [unpublishAllSucceededCount, setUnpublishAllSucceededCount] = useState(0);
  const [unpublishAllRankingWithdrawn, setUnpublishAllRankingWithdrawn] = useState(false);
  const [unpublishAllRankingError, setUnpublishAllRankingError] = useState<string | null>(null);
  const [rankingsRefreshKey, setRankingsRefreshKey] = useState(0);

  // Raport published email notifications
  const [raportEmailLogs, setRaportEmailLogs] = useState<Record<string, EmailLog>>({});
  const [emailSettings, setEmailSettings] = useState<EmailSettingsDoc>(() =>
    cloneDefaultEmailSettings()
  );
  const [portalUrl, setPortalUrl] = useState(DEFAULT_PORTAL_URL);
  const [gmailConnected, setGmailConnected] = useState(() => Boolean(getCachedGmailToken()));
  const [connectingGmail, setConnectingGmail] = useState(false);
  const [emailTemplateOpen, setEmailTemplateOpen] = useState(false);
  const [previewEmailTarget, setPreviewEmailTarget] = useState<ComputedRaport | null>(null);
  const [singleEmailTarget, setSingleEmailTarget] = useState<ComputedRaport | null>(null);
  const [confirmBulkEmail, setConfirmBulkEmail] = useState(false);
  const [sendingEmailId, setSendingEmailId] = useState<string | null>(null);
  const [bulkEmailSending, setBulkEmailSending] = useState(false);
  const [bulkEmailProgress, setBulkEmailProgress] = useState<string | null>(null);

  // PDF preview & ZIP export
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState<string | null>(null);
  const [pdfPreviewTitle, setPdfPreviewTitle] = useState('');
  const [busyPdfMemberId, setBusyPdfMemberId] = useState<string | null>(null);
  const [zipProgress, setZipProgress] = useState<string | null>(null);

  const reloadAll = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const [cfg, inp, pub, evs, mtgs, rLogs, eSettings] = await Promise.all([
          getRaportConfig(period.id),
          loadAllRaportInputs(period.id),
          loadAllPublishedRaports(period.id),
          loadAttendanceEvents(period.id),
          loadAttendanceMeetings(period.id),
          loadRaportEmailLogs(period.id).catch(() => ({} as Record<string, EmailLog>)),
          fetchEmailSettings().catch(() => cloneDefaultEmailSettings()),
        ]);
        setConfig(cfg);
        setInputs(inp);
        setPublishedMap(pub);
        setEvents(evs);
        setMeetings(mtgs);
        setRaportEmailLogs(rLogs);
        setEmailSettings(eSettings);
      } catch (err) {
        onNotify('error', formatReadableError(err));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [period.id, onNotify]
  );

  useEffect(() => {
    reloadAll(false);
  }, [reloadAll]);

  useEffect(() => {
    return () => {
      if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
    };
  }, [pdfPreviewUrl]);

  const sortedEvents = useMemo(() => sortEvents(events), [events]);
  const sortedMeetings = useMemo(() => sortMeetings(meetings), [meetings]);
  const usingMeetingMode = useMemo(() => hasCompletedMeetings(sortedMeetings), [sortedMeetings]);
  const eventById = useMemo(
    () => new Map(sortedEvents.map((e) => [e.id, e])),
    [sortedEvents]
  );
  const eventRecaps = useMemo(
    () => computeEventRecaps({ members, events: sortedEvents, meetings: sortedMeetings }),
    [members, sortedEvents, sortedMeetings]
  );
  const dirmanRecap = useMemo(
    () => computeDirmanRecap({ members, events: sortedEvents, meetings: sortedMeetings }),
    [members, sortedEvents, sortedMeetings]
  );

  const computedList = useMemo(() => {
    return members.map((member) =>
      computeRaportForMember({
        member,
        period,
        input: inputs[member.id],
        assignments,
        responses,
        config,
        events: sortedEvents,
        meetings: sortedMeetings,
      })
    );
  }, [members, period, inputs, assignments, responses, config, sortedEvents, sortedMeetings]);

  const stats = useMemo(() => {
    let published = 0;
    let draft = 0;
    let incomplete = 0;
    for (const c of computedList) {
      if (publishedMap[c.member.id]) published++;
      else draft++;
      if (c.incompleteData) incomplete++;
    }
    return { total: computedList.length, published, draft, incomplete };
  }, [computedList, publishedMap]);

  const raportEmailSummary = useMemo(() => {
    let sent = 0;
    let pending = 0;
    let missing = 0;
    let failed = 0;
    for (const c of computedList) {
      if (!publishedMap[c.member.id]) continue;
      const log = raportEmailLogs[c.member.id];
      if (!log) pending++;
      else if (log.status === 'sent') sent++;
      else if (log.status === 'tidak terkirim') missing++;
      else if (log.status === 'failed') failed++;
    }
    return { sent, pending, missing, failed };
  }, [computedList, publishedMap, raportEmailLogs]);

  const unsentPublishedTargets = useMemo(
    () =>
      computedList.filter((c) => {
        if (!publishedMap[c.member.id]) return false;
        return raportEmailLogs[c.member.id]?.status !== 'sent';
      }),
    [computedList, publishedMap, raportEmailLogs]
  );

  const unfilledMandatory = useMemo(
    () => getUnfilledMandatoryMeetings({ members, meetings: sortedMeetings }),
    [members, sortedMeetings]
  );

  const unfilledByMemberId = useMemo(() => {
    const map = new Map<string, typeof unfilledMandatory>();
    for (const item of unfilledMandatory) {
      const list = map.get(item.memberId) ?? [];
      list.push(item);
      map.set(item.memberId, list);
    }
    return map;
  }, [unfilledMandatory]);

  const incompleteMembers = useMemo(
    () => computedList.filter((c) => c.incompleteData),
    [computedList]
  );

  const currentMissingMode = config.missingComponentMode === 'divide_3' ? 'divide_3' : 'divide_filled';

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return computedList.filter((c) => {
      const isPub = Boolean(publishedMap[c.member.id]);
      if (statusFilter === 'published' && !isPub) return false;
      if (statusFilter === 'draft' && isPub) return false;
      if (statusFilter === 'incomplete' && !c.incompleteData) return false;

      const cat = getMemberCategory(c.member);
      const mEventIds = getMemberEventIds(c.member);
      if (kategoriFilter !== 'all' && cat !== kategoriFilter) return false;
      if (eventTypeFilter !== 'all') {
        const hasType = mEventIds.some((eid) => eventById.get(eid)?.type === eventTypeFilter);
        if (!hasType) return false;
      }
      if (eventFilter === '__none__') {
        if (mEventIds.length > 0) return false;
      } else if (eventFilter !== 'all') {
        if (!mEventIds.includes(eventFilter)) return false;
      }

      if (q) {
        return (
          c.member.name.toLowerCase().includes(q) ||
          c.member.department.toLowerCase().includes(q) ||
          c.member.division.toLowerCase().includes(q) ||
          c.member.code.includes(q) ||
          c.memberEventNames.join(' ').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [computedList, publishedMap, search, statusFilter, kategoriFilter, eventTypeFilter, eventFilter, eventById]);

  const departments = useMemo(() => {
    const set = new Set<string>();
    for (const m of members) {
      if (m.department?.trim()) set.add(m.department.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [members]);

  // --- Weight validation (allow 33.33 x 3 = 99.99 with automatic normalization) ---
  const weightSum = config.useEqualWeights
    ? 100
    : truncate2(config.weights.kpi + config.weights.attendance + config.weights.peer);
  const weightSumValid = config.useEqualWeights || Math.abs(weightSum - 100) <= 0.02;

  // --- Single member edit modal ---
  const openEditModal = (c: ComputedRaport) => {
    const inp = inputs[c.member.id];
    const kpi =
      inp?.kpiScore !== null && inp?.kpiScore !== undefined
        ? formatRaportScore(inp.kpiScore)
        : '';
    const monthlyMap: Record<string, string> = {};
    for (const m of periodMonths) {
      const mv = readKpiMonthValue(inp?.kpiMonthly, m);
      monthlyMap[m.key] = mv !== null ? formatRaportScore(mv) : '';
    }
    // Preserve any extra saved month keys outside the current period's default slots
    for (const extra of getSortedKpiMonthlyEntries(inp?.kpiMonthly)) {
      if (!(extra.key in monthlyMap) && !periodMonths.some((pm) => pm.legacyKey === extra.key)) {
        monthlyMap[extra.key] = formatRaportScore(extra.value);
      }
    }
    const note = inp?.kpiNote ?? '';
    const att =
      inp?.attendanceScore !== null && inp?.attendanceScore !== undefined
        ? formatRaportScore(inp.attendanceScore)
        : '';
    const act =
      inp?.activenessScore !== null && inp?.activenessScore !== undefined
        ? formatRaportScore(inp.activenessScore)
        : '';
    const peer =
      inp?.peerOverrideScore !== null && inp?.peerOverrideScore !== undefined
        ? formatRaportScore(inp.peerOverrideScore)
        : '';
    const atts = Array.isArray(inp?.individualAttachments)
      ? inp.individualAttachments.map((a) => ({ ...a }))
      : [];
    setEditError(null);
    setEditMemberId(c.member.id);
    setEditKpi(kpi);
    setEditKpiMonthly(monthlyMap);
    setEditKpiNote(note);
    setEditAttendance(att);
    setEditActiveness(act);
    setEditPeerOverride(peer);
    setEditIndividualAttachments(atts);
    setEditInitialSnapshot(
      JSON.stringify({ kpi, kpiMonthly: monthlyMap, note, att, act, peer, atts })
    );
  };

  const parseOptional0100 = (raw: string, label: string): { val: number | null; err?: string } => {
    const clean = raw.trim().replace(',', '.');
    if (!clean) return { val: null };
    const n = Number(clean);
    if (Number.isNaN(n) || n < 0 || n > 100) {
      return { val: null, err: `${label} harus berupa angka 0–100.` };
    }
    return { val: truncate2(n) };
  };

  const liveEditPreview = useMemo(() => {
    if (!editMemberId) return null;
    const member = members.find((m) => m.id === editMemberId);
    if (!member) return null;
    const tryParse = (raw: string) => {
      const clean = raw.trim().replace(',', '.');
      if (!clean) return null;
      const n = Number(clean);
      if (Number.isNaN(n) || n < 0 || n > 100) return null;
      return truncate2(n);
    };
    const parsedMonthly: Record<string, number | null> = {};
    for (const [key, rawVal] of Object.entries(editKpiMonthly)) {
      parsedMonthly[key] = tryParse(rawVal ?? '');
    }
    const monthlyAvg = computeKpiMonthlyAverage(parsedMonthly);
    const prev = inputs[editMemberId];
    return computeRaportForMember({
      member,
      period,
      input: {
        memberId: editMemberId,
        kpiScore: monthlyAvg.average !== null ? monthlyAvg.average : tryParse(editKpi),
        kpiMonthly: parsedMonthly,
        kpiNote: editKpiNote,
        attendanceScore: tryParse(editAttendance),
        activenessScore: tryParse(editActiveness),
        peerOverrideScore: tryParse(editPeerOverride),
        individualAttachments: editIndividualAttachments,
      },
      assignments,
      responses,
      config,
      events: sortedEvents,
      meetings: sortedMeetings,
    });
  }, [
    editMemberId,
    editKpi,
    editKpiMonthly,
    editKpiNote,
    editAttendance,
    editActiveness,
    editPeerOverride,
    editIndividualAttachments,
    members,
    period,
    assignments,
    responses,
    config,
    sortedEvents,
    sortedMeetings,
  ]);

  const handleSaveSingleEdit = async (e: FormEvent | null, republishAfterSave = false) => {
    e?.preventDefault();
    if (!editMemberId || savingEdit) return;
    const member = members.find((m) => m.id === editMemberId);
    if (!member) {
      setEditError('Data anggota tidak ditemukan. Coba muat ulang halaman.');
      return;
    }
    setEditError(null);

    const monthlyClean: Record<string, number | null> = {};
    for (const [key, rawVal] of Object.entries(editKpiMonthly)) {
      const mRes = parseOptional0100(rawVal ?? '', `KPI ${formatKpiMonthKey(key).short}`);
      if (mRes.err) {
        setEditError(mRes.err);
        return;
      }
      if (mRes.val !== null) {
        monthlyClean[key] = mRes.val;
      }
    }
    const monthlyAvg = computeKpiMonthlyAverage(monthlyClean);

    const kpiRes = parseOptional0100(editKpi, 'Nilai KPI');
    if (kpiRes.err) {
      setEditError(kpiRes.err);
      return;
    }
    const resolvedKpiScore = monthlyAvg.average !== null ? monthlyAvg.average : kpiRes.val;
    const attRes = parseOptional0100(editAttendance, 'Nilai Kehadiran');
    if (attRes.err) {
      setEditError(attRes.err);
      return;
    }
    const actRes = parseOptional0100(editActiveness, 'Nilai Keaktifan');
    if (actRes.err) {
      setEditError(actRes.err);
      return;
    }
    const peerRes = parseOptional0100(editPeerOverride, 'Nilai Peer (override)');
    if (peerRes.err) {
      setEditError(peerRes.err);
      return;
    }

    const cleanedAttachments: RaportAttachment[] = [];
    for (const att of editIndividualAttachments) {
      const t = att.title.trim();
      const u = att.url.trim();
      if (!t && !u) continue;
      if (!t || !u) {
        const msg = 'Setiap lampiran individu harus memiliki judul dan tautan URL.';
        setEditError(msg);
        return;
      }
      if (!isValidHttpUrl(u)) {
        const msg = `Tautan lampiran "${t}" harus diawali https:// atau http://`;
        setEditError(msg);
        return;
      }
      cleanedAttachments.push({
        id: att.id || `ind-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title: t,
        url: u,
        description: att.description?.trim() ?? '',
        scope: 'individual',
      });
    }

    setSavingEdit(true);
    try {
      const prev = inputs[editMemberId];
      const nextInput: Omit<RaportInput, 'updatedAt'> = {
        memberId: editMemberId,
        kpiScore: resolvedKpiScore,
        kpiMonthly: monthlyClean,
        kpiNote: editKpiNote,
        attendanceScore: attRes.val,
        activenessScore: actRes.val,
        peerOverrideScore: peerRes.val,
        individualAttachments: cleanedAttachments,
      };
      const savedInput = await saveSingleRaportInput(period.id, nextInput);

      // Update local state immediately so the table reflects the saved scores right away
      setInputs((prevMap) => ({
        ...prevMap,
        [editMemberId]: savedInput,
      }));

      if (republishAfterSave) {
        const computedNext = computeRaportForMember({
          member,
          period,
          input: savedInput,
          assignments,
          responses,
          config,
          events: sortedEvents,
          meetings: sortedMeetings,
        });
        const snap = buildPublishedSnapshot({
          computed: computedNext,
          period,
          config,
          branding,
          existing: publishedMap[editMemberId],
          publishedBy: currentAdminEmail,
        });
        await publishRaportSnapshots(period.id, [snap]);
        setPublishedMap((prevMap) => ({
          ...prevMap,
          [editMemberId]: { ...snap, publishedAt: prevMap[editMemberId]?.publishedAt },
        }));
      }

      setEditMemberId(null);
      setEditError(null);
      onNotify(
        'success',
        republishAfterSave
          ? `Nilai & lampiran "${member.name}" disimpan dan raport terbit diperbarui.`
          : `Nilai & lampiran "${member.name}" berhasil disimpan.`
      );
      void reloadAll(true);
    } catch (err) {
      const msg = formatReadableError(err);
      setEditError(`Gagal menyimpan ke database: ${msg}`);
      onNotify('error', msg);
    } finally {
      setSavingEdit(false);
    }
  };

  // --- Gmail notification helpers ---
  const ensureGmailToken = async (): Promise<string | null> => {
    const existing = getCachedGmailToken();
    if (existing) {
      setGmailConnected(true);
      return existing;
    }
    setConnectingGmail(true);
    try {
      const freshToken = await connectGmailWithPopup();
      setGmailConnected(true);
      return freshToken;
    } catch (err) {
      onNotify('error', formatReadableError(err));
      return null;
    } finally {
      setConnectingGmail(false);
    }
  };

  const handleConnectGmail = async () => {
    const token = await ensureGmailToken();
    if (token) {
      onNotify('success', 'Gmail berhasil dihubungkan dan siap mengirim pemberitahuan raport.');
    }
  };

  const sendBulkRaportEmailsForSnapshots = async (
    items: Array<{ computed: ComputedRaport; snapshot: PublishedRaport }>
  ) => {
    const batch = items.slice(0, MAX_EMAILS_PER_RUN);
    if (batch.length === 0) {
      onNotify('success', 'Seluruh raport terbit sudah dikirimi email pemberitahuan.');
      return;
    }

    const token = await ensureGmailToken();
    if (!token) return;

    const cleanUrl = portalUrl.trim() || DEFAULT_PORTAL_URL;
    setBulkEmailSending(true);
    let terkirim = 0;
    let tidakTerkirim = 0;
    let gagal = 0;
    let authExpired = false;
    const patched: Record<string, EmailLog> = {};

    for (let i = 0; i < batch.length; i++) {
      const { computed, snapshot } = batch[i];
      const m = computed.member;
      setBulkEmailProgress(`Mengirim email raport ${i + 1} / ${batch.length} (${m.name})...`);

      if (!isValidRecipientEmail(m.email)) {
        const errorMsg = 'Email belum diisi atau tidak valid';
        await saveRaportEmailLog({
          periodId: period.id,
          memberId: m.id,
          status: 'tidak terkirim',
          sentTo: m.email,
          error: errorMsg,
        });
        patched[m.id] = {
          memberId: m.id,
          status: 'tidak terkirim',
          sentTo: m.email,
          error: errorMsg,
        };
        tidakTerkirim++;
        continue;
      }

      try {
        await sendRaportEmailViaGmail({
          accessToken: token,
          member: m,
          snapshot,
          portalUrl: cleanUrl,
          periodName: period.name,
          emailSettings,
        });
        await saveRaportEmailLog({
          periodId: period.id,
          memberId: m.id,
          status: 'sent',
          sentTo: m.email,
          error: '',
        });
        patched[m.id] = {
          memberId: m.id,
          status: 'sent',
          sentTo: m.email,
          error: '',
        };
        terkirim++;
      } catch (err) {
        if (err instanceof GmailAuthExpiredError) {
          clearCachedGmailToken();
          setGmailConnected(false);
          authExpired = true;
          break;
        }
        const msg = formatReadableError(err);
        await saveRaportEmailLog({
          periodId: period.id,
          memberId: m.id,
          status: 'failed',
          sentTo: m.email,
          error: msg,
        });
        patched[m.id] = {
          memberId: m.id,
          status: 'failed',
          sentTo: m.email,
          error: msg,
        };
        gagal++;
      }
    }

    setBulkEmailSending(false);
    setBulkEmailProgress(null);
    setConfirmBulkEmail(false);
    if (Object.keys(patched).length > 0) {
      setRaportEmailLogs((prev) => ({ ...prev, ...patched }));
    }

    if (authExpired) {
      onNotify(
        'error',
        `Sesi Gmail berakhir setelah mengirim ${terkirim} email. Hubungkan ulang Gmail untuk melanjutkan.`
      );
      return;
    }

    const parts = [`${terkirim} terkirim`];
    if (tidakTerkirim > 0) parts.push(`${tidakTerkirim} tidak terkirim`);
    if (gagal > 0) parts.push(`${gagal} gagal`);
    const more =
      items.length > MAX_EMAILS_PER_RUN
        ? ` (sisa ${items.length - MAX_EMAILS_PER_RUN} lagi — klik lagi)`
        : '';
    onNotify(
      gagal > 0 ? 'error' : 'success',
      `Email raport selesai: ${parts.join(', ')}${more}.`
    );
  };

  const handleConfirmSingleRaportEmail = async () => {
    const target = singleEmailTarget;
    if (!target) return;
    const pub = publishedMap[target.member.id];
    if (!pub) {
      setSingleEmailTarget(null);
      onNotify('error', 'Terbitkan raport terlebih dahulu sebelum mengirim email.');
      return;
    }
    const cleanUrl = portalUrl.trim() || DEFAULT_PORTAL_URL;

    if (!isValidRecipientEmail(target.member.email)) {
      const errorMsg = 'Email belum diisi atau tidak valid';
      await saveRaportEmailLog({
        periodId: period.id,
        memberId: target.member.id,
        status: 'tidak terkirim',
        sentTo: target.member.email,
        error: errorMsg,
      });
      setRaportEmailLogs((prev) => ({
        ...prev,
        [target.member.id]: {
          memberId: target.member.id,
          status: 'tidak terkirim',
          sentTo: target.member.email,
          error: errorMsg,
        },
      }));
      setSingleEmailTarget(null);
      onNotify(
        'error',
        `Email ${target.member.name} belum valid — ditandai "tidak terkirim".`
      );
      return;
    }

    const token = await ensureGmailToken();
    if (!token) {
      setSingleEmailTarget(null);
      return;
    }

    setSendingEmailId(target.member.id);
    try {
      await sendRaportEmailViaGmail({
        accessToken: token,
        member: target.member,
        snapshot: pub,
        portalUrl: cleanUrl,
        periodName: period.name,
        emailSettings,
      });
      await saveRaportEmailLog({
        periodId: period.id,
        memberId: target.member.id,
        status: 'sent',
        sentTo: target.member.email,
        error: '',
      });
      setRaportEmailLogs((prev) => ({
        ...prev,
        [target.member.id]: {
          memberId: target.member.id,
          status: 'sent',
          sentTo: target.member.email,
          error: '',
        },
      }));
      setSingleEmailTarget(null);
      onNotify('success', `Email pemberitahuan raport terkirim ke ${target.member.email}.`);
    } catch (err) {
      if (err instanceof GmailAuthExpiredError) {
        clearCachedGmailToken();
        setGmailConnected(false);
      }
      const msg = formatReadableError(err);
      await saveRaportEmailLog({
        periodId: period.id,
        memberId: target.member.id,
        status: 'failed',
        sentTo: target.member.email,
        error: msg,
      });
      setRaportEmailLogs((prev) => ({
        ...prev,
        [target.member.id]: {
          memberId: target.member.id,
          status: 'failed',
          sentTo: target.member.email,
          error: msg,
        },
      }));
      setSingleEmailTarget(null);
      onNotify('error', `Gagal mengirim ke ${target.member.email}: ${msg}`);
    } finally {
      setSendingEmailId(null);
    }
  };

  const handleConfirmBulkRaportEmail = async () => {
    const items = unsentPublishedTargets
      .map((computed) => {
        const snapshot = publishedMap[computed.member.id];
        return snapshot ? { computed, snapshot } : null;
      })
      .filter((x): x is { computed: ComputedRaport; snapshot: PublishedRaport } => Boolean(x));
    await sendBulkRaportEmailsForSnapshots(items);
  };

  // --- Publish / Unpublish ---
  const executePublishList = async (targets: ComputedRaport[], shouldSendEmail = false) => {
    setPublishing(true);
    try {
      const snapshots = targets.map((computed) =>
        buildPublishedSnapshot({
          computed,
          period,
          config,
          branding,
          existing: publishedMap[computed.member.id],
          publishedBy: currentAdminEmail,
        })
      );
      await publishRaportSnapshots(period.id, snapshots);
      setConfirmPublishTarget(null);
      setConfirmPublishAll(false);
      setSendEmailAfterPublish(false);
      await reloadAll(true);
      onNotify(
        'success',
        targets.length === 1
          ? `Raport "${targets[0].member.name}" berhasil diterbitkan.`
          : `${targets.length} raport berhasil diterbitkan.`
      );
      if (shouldSendEmail) {
        await sendBulkRaportEmailsForSnapshots(
          targets.map((computed, idx) => ({ computed, snapshot: snapshots[idx] }))
        );
      }
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setPublishing(false);
    }
  };

  const handleUnpublish = async (c: ComputedRaport) => {
    try {
      await unpublishRaportSnapshot(period.id, c.member.codeHash);
      await reloadAll(true);
      onNotify('success', `Penerbitan raport "${c.member.name}" dibatalkan (kembali ke Draf).`);
    } catch (err) {
      onNotify('error', formatReadableError(err));
    }
  };

  const publishedTargetsForUnpublish = useMemo<UnpublishTarget[]>(() => {
    const out: UnpublishTarget[] = [];
    const seen = new Set<string>();
    for (const c of computedList) {
      const pub = publishedMap[c.member.id];
      if (!pub) continue;
      const hash = pub.codeHash || c.member.codeHash;
      if (!hash || seen.has(hash)) continue;
      seen.add(hash);
      out.push({
        memberId: c.member.id,
        memberName: c.member.name,
        codeHash: hash,
      });
    }
    return out;
  }, [computedList, publishedMap]);

  const isGoogleAdminSignedIn = Boolean(
    auth.currentUser &&
      !auth.currentUser.isAnonymous &&
      auth.currentUser.providerData.some((p) => p.providerId === 'google.com')
  );

  const openUnpublishAllModal = () => {
    if (!isGoogleAdminSignedIn) {
      onNotify('error', 'Fitur ini hanya tersedia untuk admin yang login menggunakan akun Google.');
      return;
    }
    setUnpublishAllStep(1);
    setUnpublishAllPhrase('');
    setUnpublishAllFailures([]);
    setUnpublishAllSucceededCount(0);
    setUnpublishAllRankingWithdrawn(false);
    setUnpublishAllRankingError(null);
    setUnpublishAllProgress(null);
    setUnpublishAllOpen(true);
  };

  const executeUnpublishAll = async (targets: UnpublishTarget[], isRetry = false) => {
    if (!isGoogleAdminSignedIn) {
      onNotify('error', 'Fitur ini hanya tersedia untuk admin yang login menggunakan akun Google.');
      return;
    }
    if (targets.length === 0 && !unpublishAllRankingError) {
      setUnpublishAllOpen(false);
      return;
    }
    setUnpublishAllStep(3);
    setUnpublishAllRunning(true);
    setUnpublishAllProgress({ done: 0, total: targets.length, currentName: '' });
    if (!isRetry) {
      setUnpublishAllSucceededCount(0);
      setUnpublishAllRankingWithdrawn(false);
      setUnpublishAllRankingError(null);
    }

    let failed: UnpublishFailure[] = [];
    let succeededCount = 0;

    if (targets.length > 0) {
      const res = await unpublishRaportSnapshotsWithProgress(
        period.id,
        targets,
        (progress) => setUnpublishAllProgress(progress)
      );
      succeededCount = res.succeeded.length;
      failed = res.failed;
      setUnpublishAllSucceededCount((prev) => (isRetry ? prev + succeededCount : succeededCount));
      setUnpublishAllFailures(failed);
    } else {
      setUnpublishAllFailures([]);
    }

    // Ikut tarik peringkat terbit (meskipun sebagian gagal agar tidak tertinggal data peringkat basi)
    let rankingErr: string | null = null;
    if (!isRetry || unpublishAllRankingError) {
      try {
        const rankCfg = await loadRankingConfig(period.id);
        await unpublishRankings(period.id, rankCfg);
        setUnpublishAllRankingWithdrawn(true);
        setUnpublishAllRankingError(null);
        setRankingsRefreshKey((k) => k + 1);
      } catch (err) {
        rankingErr = formatReadableError(err);
        setUnpublishAllRankingError(rankingErr);
      }
    }

    await reloadAll(true);
    setUnpublishAllRunning(false);

    if (failed.length === 0 && !rankingErr) {
      onNotify(
        'success',
        `Berhasil membatalkan terbit ${isRetry ? 'seluruh sisa' : succeededCount} raport dan menarik peringkat terbit. Nilai, KPI, kehadiran, dan jawaban penilaian tetap aman.`
      );
    } else if (failed.length > 0) {
      onNotify(
        'error',
        `${succeededCount} berhasil ditarik, ${failed.length} gagal. Periksa daftar nama dan klik Ulangi.`
      );
    } else if (rankingErr) {
      onNotify('error', `Raport ditarik, namun gagal menarik peringkat: ${rankingErr}`);
    }
  };

  // --- Sync live branding onto all published snapshots ---
  const handleSyncLogosToPublished = async () => {
    setSyncingLogos(true);
    try {
      const count = await syncBrandingToPublishedRaports(period.id, branding, publishedMap);
      await reloadAll(true);
      onNotify('success', `Logo & pengaturan PDF berhasil disinkronkan ke ${count} raport terbit.`);
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setSyncingLogos(false);
    }
  };

  // --- Preview / Download PDF (always blends latest live branding & logo config) ---
  const getSnapshotForPdf = (c: ComputedRaport): PublishedRaport => {
    const existing = publishedMap[c.member.id];
    if (existing) {
      return {
        ...existing,
        logoDataUrl: branding.logoDataUrl || existing.logoDataUrl || '',
        logoConfig: resolveLogoDisplayConfig(branding),
        organizationName: branding.organizationName || existing.organizationName,
      };
    }
    return {
      ...buildPublishedSnapshot({
        computed: c,
        period,
        config,
        branding,
        publishedBy: currentAdminEmail,
      }),
      version: 0,
    };
  };

  const handlePreviewPdf = async (c: ComputedRaport) => {
    setBusyPdfMemberId(c.member.id);
    try {
      const snap = getSnapshotForPdf(c);
      const [appearancePdf, { generateRaportPdfBlob }] = await Promise.all([
        buildAppearancePdfOptions(appearanceConfig, appearancePhotos),
        import('../../lib/raportPdf'),
      ]);
      const blob = await generateRaportPdfBlob(snap, appearancePdf, getPdfCopySubset(copy));
      if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
      setPdfPreviewUrl(URL.createObjectURL(blob));
      setPdfPreviewTitle(`${c.member.name} ${publishedMap[c.member.id] ? '(Terbit)' : '(Pratinjau Draf)'}`);
    } catch (err) {
      onNotify('error', `Gagal membuat pratinjau PDF: ${formatReadableError(err)}`);
    } finally {
      setBusyPdfMemberId(null);
    }
  };

  const handleDownloadPdf = async (c: ComputedRaport) => {
    setBusyPdfMemberId(c.member.id);
    try {
      const [appearancePdf, { downloadSingleRaportPdf }] = await Promise.all([
        buildAppearancePdfOptions(appearanceConfig, appearancePhotos),
        import('../../lib/raportPdf'),
      ]);
      await downloadSingleRaportPdf(getSnapshotForPdf(c), appearancePdf, getPdfCopySubset(copy));
      onNotify('success', `Raport PDF untuk ${c.member.name} berhasil diunduh.`);
    } catch (err) {
      onNotify('error', `Gagal mengunduh PDF: ${formatReadableError(err)}`);
    } finally {
      setBusyPdfMemberId(null);
    }
  };

  const handleDownloadAllZip = async () => {
    if (computedList.length === 0) return;
    const targets = computedList.map((c) => getSnapshotForPdf(c));
    setZipProgress(`Menyiapkan 0 / ${targets.length}...`);
    try {
      const [appearancePdf, { downloadRaportsZip }] = await Promise.all([
        buildAppearancePdfOptions(appearanceConfig, appearancePhotos),
        import('../../lib/raportPdf'),
      ]);
      await downloadRaportsZip({
        periodName: period.name,
        snapshots: targets,
        appearancePdf,
        pdfCopy: getPdfCopySubset(copy),
        onProgress: (done, total, currentName) => {
          setZipProgress(`Membuat PDF ${done} / ${total}: ${currentName}...`);
        },
      });
      onNotify('success', `ZIP berisi ${targets.length} raport PDF berhasil diunduh.`);
    } catch (err) {
      onNotify('error', `Gagal membuat ZIP: ${formatReadableError(err)}`);
    } finally {
      setZipProgress(null);
    }
  };

  // --- Export CSV Rekap (including Kategori, Event & per-meeting breakdown) ---
  const handleExportRekapCsv = () => {
    const completedMeetings = sortedMeetings.filter((m) => m.status === 'selesai');
    const meetingHeaders = completedMeetings.map(
      (mt) => `${mt.name}${mt.date ? ` (${formatMeetingDateShort(mt.date)})` : ''}`
    );
    const headers = [
      'Kode',
      'Nama',
      'Kategori',
      'Event',
      'Jabatan',
      'Departemen',
      'Divisi',
      'Key Performance Indicator (KPI)',
      'Rincian KPI Bulanan',
      'Kehadiran',
      'Keaktifan',
      'Rata-rata Kehadiran & Keaktifan',
      'Peer Skala 1-5',
      'Peer (x20)',
      'Penilai Masuk',
      'Total Penilai',
      'Nilai Akhir',
      'Grade',
      'Data Belum Lengkap',
      'Status Penerbitan',
      'Catatan Atasan',
      ...meetingHeaders,
    ];
    const rows = computedList.map((c) => {
      const monthlyDetail = getSortedKpiMonthlyEntries(c.kpiMonthly)
        .map((e) => `${e.short}: ${formatRaportScore(e.value)}`)
        .join(' | ');
      const itemByMeetingId = new Map<string, ReturnType<typeof getMeetingEffectiveLabel>>();
      for (const grp of c.attendanceDetail?.groups ?? []) {
        for (const item of grp.items) {
          itemByMeetingId.set(item.meetingId, getMeetingEffectiveLabel(item));
        }
      }
      const meetingCells = completedMeetings.map((mt) => {
        const lbl = itemByMeetingId.get(mt.id);
        if (!lbl) return '-';
        return `${lbl.attendanceText} / ${lbl.activenessText}`;
      });
      return [
        c.member.code,
        c.member.name,
        MEMBER_CATEGORY_LABELS[c.memberCategory],
        c.memberEventNames.join('|'),
        c.member.role,
        c.member.department,
        c.member.division,
        c.kpiScore !== null ? c.kpiScore.toFixed(2) : '',
        monthlyDetail,
        c.attendanceRaw !== null ? c.attendanceRaw.toFixed(2) : '',
        c.activenessRaw !== null ? c.activenessRaw.toFixed(2) : '',
        c.attendanceComponent !== null ? c.attendanceComponent.toFixed(2) : '',
        c.peerRawMean !== null ? c.peerRawMean.toFixed(2) : '',
        c.peerScore !== null ? c.peerScore.toFixed(2) : '',
        c.peerRaterCount,
        c.peerExpectedCount,
        c.finalScore !== null ? c.finalScore.toFixed(2) : '',
        c.grade,
        c.incompleteData ? `Ya (${c.missingComponents.join(', ')})` : 'Tidak',
        publishedMap[c.member.id] ? `Terbit (v${publishedMap[c.member.id].version})` : 'Draf',
        c.kpiNote,
        ...meetingCells,
      ];
    });
    downloadCsvFile(`rekap-raport-${period.id}.csv`, headers, rows);
    onNotify('success', 'CSV rekap raport lengkap (termasuk rincian per pertemuan) berhasil diunduh.');
  };

  // --- CSV Templates pre-filled with all members (period year-month KPI columns + rata_rata_kpi) ---
  const handleDownloadKpiTemplate = () => {
    downloadCsvFile(
      `template-kpi-${period.id}.csv`,
      ['kode', 'nama', ...periodMonths.map((m) => m.col), 'rata_rata_kpi', 'catatan_atasan'],
      members.map((m) => {
        const inp = inputs[m.id];
        const monthCells = periodMonths.map((mo) => {
          const mv = readKpiMonthValue(inp?.kpiMonthly, mo);
          return mv !== null ? truncate2(mv).toFixed(2) : '';
        });
        const avgRes = computeKpiMonthlyAverage(inp?.kpiMonthly);
        const avgVal = avgRes.average !== null ? avgRes.average : inp?.kpiScore ?? null;
        const avgCell = avgVal !== null ? truncate2(avgVal).toFixed(2) : '';
        return [m.code, m.name, ...monthCells, avgCell, inp?.kpiNote ?? ''];
      })
    );
    const rangeLabel =
      periodMonths.length > 0
        ? `${periodMonths[0].short} – ${periodMonths[periodMonths.length - 1].short}`
        : 'bulan';
    onNotify(
      'success',
      `Template KPI (${rangeLabel} + kolom rata_rata_kpi, termasuk Executive Director) berhasil diunduh.`
    );
  };

  const handleKpiFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setKpiPreview(parseAndValidateKpiCsv(String(reader.result ?? ''), members, period.name));
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const handleSaveKpiCsv = async () => {
    if (!kpiPreview) return;
    const valid = kpiPreview.rows.filter((r) => r.errors.length === 0 && r.matchedMemberId);
    if (valid.length === 0) {
      setKpiSaveError('Tidak ada baris KPI valid untuk disimpan.');
      return;
    }
    setKpiSaveError(null);
    setSavingKpiCsv(true);
    try {
      await batchUpsertKpiInputs(
        period.id,
        valid.map((r) => ({
          memberId: r.matchedMemberId!,
          kpiScore: r.parsedScore,
          kpiMonthly: r.monthlyValues,
          kpiNote: r.catatan_atasan,
        })),
        inputs
      );
      setKpiPreview(null);
      await reloadAll(true);
      onNotify('success', `${valid.length} data KPI berhasil disimpan.`);
    } catch (err) {
      const msg = formatReadableError(err);
      setKpiSaveError(msg);
      onNotify('error', msg);
    } finally {
      setSavingKpiCsv(false);
    }
  };

  // --- Save Config (weights, grades) ---
  const handleSaveConfig = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!weightSumValid) {
      onNotify('error', `Total bobot harus tepat 100% (saat ini ${weightSum}%).`);
      return;
    }
    setSavingConfig(true);
    try {
      await saveRaportConfig(period.id, {
        useEqualWeights: config.useEqualWeights,
        weights: config.weights,
        missingComponentMode: currentMissingMode,
        gradeThresholds: [...config.gradeThresholds].sort((a, b) => b.min - a.min),
        belowThresholdLabel: config.belowThresholdLabel,
        kpiDriveUrl: config.kpiDriveUrl,
        attendanceDriveUrl: config.attendanceDriveUrl,
        departmentLinks: config.departmentLinks,
        generalAttachments: config.generalAttachments ?? [],
      });
      await reloadAll(true);
      onNotify('success', 'Pengaturan bobot dan grade berhasil disimpan.');
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setSavingConfig(false);
    }
  };

  // --- Save Links & General Attachments (independent from weight validation) ---
  const handleSaveLinks = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!isValidHttpUrl(config.kpiDriveUrl) || !isValidHttpUrl(config.attendanceDriveUrl)) {
      onNotify('error', 'Tautan Google Drive harus diawali https:// atau http://');
      return;
    }
    for (const [dept, links] of Object.entries(config.departmentLinks)) {
      if (!isValidHttpUrl(links.kpiUrl) || !isValidHttpUrl(links.attendanceUrl)) {
        onNotify('error', `Tautan Drive untuk departemen "${dept}" tidak valid.`);
        return;
      }
    }
    const cleanedGeneral: RaportAttachment[] = [];
    for (const att of config.generalAttachments ?? []) {
      const t = att.title.trim();
      const u = att.url.trim();
      if (!t && !u) continue;
      if (!t || !u) {
        onNotify('error', 'Setiap lampiran umum harus memiliki judul dan tautan URL.');
        return;
      }
      if (!isValidHttpUrl(u)) {
        onNotify('error', `Tautan lampiran umum "${t}" harus diawali https:// atau http://`);
        return;
      }
      cleanedGeneral.push({
        id: att.id || `gen-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title: t,
        url: u,
        description: att.description?.trim() ?? '',
        scope: 'general',
      });
    }

    setSavingConfig(true);
    try {
      await saveRaportConfig(period.id, {
        useEqualWeights: config.useEqualWeights,
        weights: config.weights,
        missingComponentMode: currentMissingMode,
        gradeThresholds: [...config.gradeThresholds].sort((a, b) => b.min - a.min),
        belowThresholdLabel: config.belowThresholdLabel,
        kpiDriveUrl: config.kpiDriveUrl,
        attendanceDriveUrl: config.attendanceDriveUrl,
        departmentLinks: config.departmentLinks,
        generalAttachments: cleanedGeneral,
      });
      await reloadAll(true);
      onNotify('success', 'Tautan dan daftar lampiran umum berhasil disimpan.');
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setSavingConfig(false);
    }
  };

  const updateDeptLink = (dept: string, field: keyof DepartmentDriveLinks, val: string) => {
    setConfig((prev) => ({
      ...prev,
      departmentLinks: {
        ...prev.departmentLinks,
        [dept]: {
          kpiUrl: prev.departmentLinks[dept]?.kpiUrl ?? '',
          attendanceUrl: prev.departmentLinks[dept]?.attendanceUrl ?? '',
          [field]: val,
        },
      },
    }));
  };

  if (loading) {
    return <ContentCardSkeleton rows={4} />;
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-[28px] font-bold text-[#0F2544] tracking-tight">
          {sectionMode === 'attendance'
            ? 'Kehadiran & Keaktifan'
            : sectionMode === 'kpi'
              ? 'KPI'
              : 'Raport Anggota'}
        </h2>
        <p className="mt-1 text-[16px] text-[#4A5D75]">
          {sectionMode === 'attendance'
            ? 'Kelola Program/Event, daftar pertemuan, dan impor nilai kehadiran serta keaktifan.'
            : sectionMode === 'kpi'
              ? 'Impor CSV nilai KPI bulanan dan pantau rekapitulasi setiap anggota.'
              : 'Kelola rekap & terbit, bobot & grade, lampiran, serta pengiriman email pemberitahuan raport.'}
        </p>
      </div>

      {/* Sub-navigation capsule pills */}
      {sectionMode !== 'attendance' && sectionMode !== 'kpi' && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {(sectionMode === 'raport'
            ? ([
                { key: 'rekap', label: `Rekap & Terbit (${members.length})` },
                { key: 'peringkat', label: 'Peringkat' },
                { key: 'config', label: 'Bobot & Grade' },
                { key: 'links', label: 'Lampiran' },
                { key: 'email_raport', label: `Kirim Email Raport (${stats.published})` },
              ] as const)
            : ([
                { key: 'rekap', label: `Rekap & Terbit (${members.length})` },
                { key: 'peringkat', label: 'Peringkat' },
                { key: 'pertemuan', label: `Pertemuan (${sortedMeetings.length})` },
                { key: 'import', label: 'Impor CSV KPI' },
                { key: 'config', label: 'Bobot & Grade' },
                { key: 'links', label: 'Lampiran' },
                { key: 'email_raport', label: `Kirim Email Raport (${stats.published})` },
              ] as const)
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setSubTab(t.key)}
              className={`min-h-[44px] px-4 rounded-full text-[14px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer press-scale ${
                subTab === t.key
                  ? 'bg-[#0F2544] text-white shadow-sm'
                  : 'bg-white text-[#334E68] border border-[#0F2544]/10 hover:bg-[#F8FAFC]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {/* Pre-publish reminder note */}
      {sectionMode !== 'attendance' && sectionMode !== 'kpi' && subTab === 'rekap' && (
        <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-[#DCE3EC] text-xs text-[#4A607A] space-y-1">
          <p className="font-bold text-[#0F2544]">Pengingat Sebelum Diterbitkan:</p>
          <ul className="list-disc pl-4 space-y-0.5 leading-relaxed">
            <li>Berkas mentah di Google Drive bisa dibuka semua yang punya tautan — pastikan tidak memuat data peer, kode, atau catatan pribadi orang lain.</li>
            <li>Pesan ditampilkan apa adanya (tanpa disaring/diperbaiki), jadi pastikan anggota menulis dengan sopan.</li>
            <li>Penilai yang sedikit membuat penulis pesan lebih mudah ditebak.</li>
          </ul>
        </div>
      )}

      {/* === SUB TAB 1: REKAP & TERBIT === */}
      {subTab === 'rekap' && (
        <div className="space-y-4">
          {/* Summary KPI */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-[#DCE3EC] rounded-2xl p-4">
              <p className="text-xs text-[#64748B]">Total Anggota</p>
              <p className="mt-1 text-2xl font-mono font-bold text-[#0F2544] tabular-nums">{stats.total}</p>
            </div>
            <div className="bg-white border border-[#DCE3EC] rounded-2xl p-4">
              <p className="text-xs text-[#64748B]">Sudah Terbit</p>
              <p className="mt-1 text-2xl font-mono font-bold text-[#0D9488] tabular-nums">{stats.published}</p>
            </div>
            <div className="bg-white border border-[#DCE3EC] rounded-2xl p-4">
              <p className="text-xs text-[#64748B]">Masih Draf</p>
              <p className="mt-1 text-2xl font-mono font-bold text-[#4A607A] tabular-nums">{stats.draft}</p>
            </div>
            <div className="bg-white border border-[#DCE3EC] rounded-2xl p-4">
              <p className="text-xs text-[#64748B]">Data Belum Lengkap</p>
              <p className="mt-1 text-2xl font-mono font-bold text-[#B45309] tabular-nums">{stats.incomplete}</p>
            </div>
          </div>

          {/* Mode Notice + Event & Dirman Recap Cards */}
          <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#DCE3EC] text-xs text-[#334E68] flex flex-wrap items-center justify-between gap-2">
            <span>
              {usingMeetingMode ? (
                <>
                  Sumber Kehadiran &amp; Keaktifan: <strong>Pertemuan Selesai</strong> ({sortedMeetings.filter((m) => m.status === 'selesai').length} pertemuan dihitung, rata-rata gabungan datar).
                </>
              ) : (
                <>
                  Sumber Kehadiran &amp; Keaktifan: <strong>Nilai Lama (Fallback)</strong> — belum ada pertemuan berstatus <em>Selesai</em> di tab Pertemuan.
                </>
              )}
            </span>
            <button
              type="button"
              onClick={() => setSubTab('pertemuan')}
              className="font-semibold text-[#0D9488] hover:underline cursor-pointer"
            >
              Kelola Pertemuan →
            </button>
          </div>

          {(eventRecaps.length > 0 || dirmanRecap.memberCount > 0) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {eventRecaps.map((er) => (
                <div key={er.eventId} className="bg-white border border-[#DCE3EC] rounded-2xl p-3.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#64748B]">
                      {er.eventType === 'program' ? 'Program' : 'Projek'}
                    </span>
                    <span className="text-xs text-[#64748B] tabular-nums">
                      {er.memberCount} staf · {er.completedMeetingCount} selesai
                    </span>
                  </div>
                  <p className="text-sm font-bold text-[#0F2544] truncate">{er.eventName}</p>
                  <p className="text-xs text-[#4A607A] font-mono tabular-nums">
                    Hadir {formatNumId(er.avgAttendance)} · Aktif {formatNumId(er.avgActiveness)} · Komp {formatNumId(er.avgComponent)}
                  </p>
                </div>
              ))}
              {dirmanRecap.memberCount > 0 && (
                <div className="bg-[#EFF6FF] border border-[#BFDBFE] rounded-2xl p-3.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#1D4ED8]">
                      Khusus Dirman
                    </span>
                    <span className="text-xs text-[#1E40AF] tabular-nums">
                      {dirmanRecap.memberCount} anggota · {dirmanRecap.completedMeetingCount} selesai
                    </span>
                  </div>
                  <p className="text-sm font-bold text-[#0F2544]">Direktur &amp; Manajer</p>
                  <p className="text-xs text-[#1E3A8A] font-mono tabular-nums">
                    Hadir {formatNumId(dirmanRecap.avgAttendance)} · Aktif {formatNumId(dirmanRecap.avgActiveness)} · Komp {formatNumId(dirmanRecap.avgComponent)}
                  </p>
                </div>
              )}
            </div>
          )}

          {zipProgress && (
            <div className="p-3 rounded-xl bg-[#ECFDF9] border border-[#99F6E4] text-xs font-semibold text-[#0B6B63]">
              {zipProgress}
            </div>
          )}

          {bulkEmailProgress && (
            <div className="p-3 rounded-xl bg-[#ECFDF9] border border-[#99F6E4] text-xs font-semibold text-[#0B6B63]">
              {bulkEmailProgress}
            </div>
          )}

          {stats.published > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 rounded-xl bg-[#F8FAFC] border border-[#DCE3EC] text-xs text-[#4A607A]">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                <span className="font-semibold text-[#0F2544]">Email Raport:</span>
                <span>
                  Terkirim: <strong className="text-[#0F766E]">{raportEmailSummary.sent}</strong>
                </span>
                <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                <span>
                  Belum dikirim: <strong className="text-[#0F2544]">{raportEmailSummary.pending}</strong>
                </span>
                <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                <span>
                  Tidak terkirim: <strong className="text-[#B45309]">{raportEmailSummary.missing}</strong>
                </span>
                <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                <span>
                  Gagal: <strong className="text-[#B91C1C]">{raportEmailSummary.failed}</strong>
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {gmailConnected ? (
                  <span className="inline-flex items-center gap-1 font-semibold text-[#0F766E]">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Gmail Siap</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={connectingGmail}
                    onClick={handleConnectGmail}
                    className="min-h-[32px] px-2.5 rounded-lg border border-[#0D9488] bg-[#ECFDF9] hover:bg-[#CCFBF1] text-[#0B6B63] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <Mail className="w-3 h-3" />
                    <span>{connectingGmail ? 'Menghubungkan...' : 'Hubungkan Gmail'}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Toolbar */}
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari nama, kode, event..."
                  className="w-full sm:w-52 min-h-[40px] pl-9 pr-3 rounded-xl border border-[#CBD5E1] bg-white text-sm"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                className="min-h-[40px] px-3 rounded-xl border border-[#CBD5E1] bg-white text-xs font-medium text-[#0F2544]"
              >
                <option value="all">Semua Status ({stats.total})</option>
                <option value="published">Terbit ({stats.published})</option>
                <option value="draft">Draf ({stats.draft})</option>
                <option value="incomplete">Belum Lengkap ({stats.incomplete})</option>
              </select>
              <select
                value={kategoriFilter}
                onChange={(e) => setKategoriFilter(e.target.value as 'all' | MemberCategory)}
                className="min-h-[40px] px-3 rounded-xl border border-[#CBD5E1] bg-white text-xs font-medium text-[#0F2544]"
              >
                <option value="all">Semua Kategori</option>
                <option value="staf">Staf</option>
                <option value="dirman">Dirman</option>
                <option value="tidak_dinilai">Tidak Dinilai</option>
              </select>
              <select
                value={eventTypeFilter}
                onChange={(e) => {
                  setEventTypeFilter(e.target.value as 'all' | 'program' | 'projek');
                  setEventFilter('all');
                }}
                className="min-h-[40px] px-3 rounded-xl border border-[#CBD5E1] bg-white text-xs font-medium text-[#0F2544]"
              >
                <option value="all">Semua Jenis</option>
                <option value="program">Program</option>
                <option value="projek">Projek</option>
              </select>
              <select
                value={eventFilter}
                onChange={(e) => setEventFilter(e.target.value)}
                className="min-h-[40px] px-3 rounded-xl border border-[#CBD5E1] bg-white text-xs font-medium text-[#0F2544]"
              >
                <option value="all">Semua Event</option>
                <option value="__none__">Tanpa Event</option>
                {sortedEvents
                  .filter((ev) => eventTypeFilter === 'all' || ev.type === eventTypeFilter)
                  .map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.name}
                    </option>
                  ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {stats.published > 0 && (
                <button
                  type="button"
                  disabled={syncingLogos}
                  onClick={handleSyncLogosToPublished}
                  className="min-h-[40px] px-3 rounded-xl border border-[#0D9488] bg-[#ECFDF9] hover:bg-[#CCFBF1] text-[#0B6B63] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  title="Sinkronkan logo IFL & pengaturan tampilan PDF terbaru ke seluruh raport terbit"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingLogos ? 'animate-spin' : ''}`} />
                  <span>{syncingLogos ? 'Menyinkronkan...' : 'Sinkron Logo'}</span>
                </button>
              )}
              <button
                type="button"
                disabled={computedList.length === 0}
                onClick={handleExportRekapCsv}
                className="min-h-[40px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#0F2544] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                <span>Ekspor Rekap CSV</span>
              </button>
              <button
                type="button"
                disabled={computedList.length === 0 || Boolean(zipProgress)}
                onClick={handleDownloadAllZip}
                className="min-h-[40px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#0F2544] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <FileArchive className="w-4 h-4" />
                <span>{zipProgress ? 'Membuat ZIP...' : 'Unduh Semua PDF (ZIP)'}</span>
              </button>
              <button
                type="button"
                onClick={() => setEmailTemplateOpen(true)}
                className="min-h-[40px] px-3 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#0F2544] inline-flex items-center gap-1.5 cursor-pointer"
                title="Atur gaya tampilan dan tulisan email pemberitahuan raport"
              >
                <Mail className="w-3.5 h-3.5 text-[#0D9488]" />
                <span>Template Email</span>
              </button>
              {stats.published > 0 && (
                <button
                  type="button"
                  disabled={bulkEmailSending || unsentPublishedTargets.length === 0}
                  onClick={() => setConfirmBulkEmail(true)}
                  className="min-h-[40px] px-3.5 rounded-xl border border-[#0D9488] bg-[#ECFDF9] hover:bg-[#CCFBF1] text-[#0B6B63] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>
                    {bulkEmailSending
                      ? 'Mengirim...'
                      : `Kirim Email (${Math.min(unsentPublishedTargets.length, MAX_EMAILS_PER_RUN)})`}
                  </span>
                </button>
              )}
              {stats.published > 0 && (
                <button
                  type="button"
                  disabled={publishing || unpublishAllRunning}
                  onClick={openUnpublishAllModal}
                  className="min-h-[40px] px-3.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#991B1B] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  <span>Batal Terbitkan Semua</span>
                </button>
              )}
              <button
                type="button"
                disabled={computedList.length === 0 || publishing || unpublishAllRunning}
                onClick={() => {
                  setSendEmailAfterPublish(false);
                  setConfirmPublishAll(true);
                }}
                className="min-h-[40px] px-4 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                <span>Terbitkan Semua</span>
              </button>
            </div>
          </div>

          {/* Table */}
          <div className="bg-white border border-[#DCE3EC] rounded-2xl overflow-hidden">
            {members.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#64748B]">
                Belum ada anggota. Impor <span className="font-mono text-xs">anggota.csv</span> terlebih dahulu.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead className="bg-[#F8FAFC] border-b border-[#DCE3EC] text-xs font-semibold text-[#4A607A]">
                    <tr>
                      <th className="py-3 px-4">Anggota</th>
                      <th className="py-3 px-3 text-right">KPI</th>
                      <th className="py-3 px-3 text-right">Kehadiran</th>
                      <th className="py-3 px-3 text-right">Peer (×20)</th>
                      <th className="py-3 px-3 text-right">Akhir / Grade</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF2F7]">
                    {filteredList.map((c) => {
                      const pub = publishedMap[c.member.id];
                      const hasChanges = hasUnpublishedRaportChanges(c, pub);
                      const isBusyPdf = busyPdfMemberId === c.member.id;

                      return (
                        <tr key={c.member.id} className="hover:bg-[#F8FAFC]">
                          <td className="py-3 px-4 min-w-[200px]">
                            <button
                              type="button"
                              onClick={() => openEditModal(c)}
                              className="text-left group cursor-pointer"
                            >
                              <p className="font-semibold text-[#0F2544] group-hover:text-[#0D9488] transition-colors">
                                {c.member.name}
                              </p>
                              <p className="text-xs text-[#64748B]">
                                <span className="font-mono">{c.member.code}</span>
                                {' · '}
                                <span className={c.memberCategory === 'dirman' ? 'font-semibold text-[#1D4ED8]' : ''}>
                                  {MEMBER_CATEGORY_LABELS[c.memberCategory]}
                                </span>
                                {c.memberEventNames.length > 0 ? ` · ${c.memberEventNames.join(', ')}` : ''}
                              </p>
                              <span className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[#0D9488]">
                                <Edit3 className="w-3 h-3" />
                                <span>
                                  Edit nilai
                                  {c.resolvedAttachments.length > 0
                                    ? ` · ${c.resolvedAttachments.length} lampiran`
                                    : ''}
                                </span>
                              </span>
                            </button>
                          </td>
                          <td
                            onClick={() => openEditModal(c)}
                            className="py-3 px-3 text-right font-mono tabular-nums cursor-pointer hover:text-[#0D9488]"
                            title="Klik untuk mengedit nilai KPI"
                          >
                            {formatRaportScore(c.kpiScore)}
                          </td>
                          <td
                            onClick={() => (usingMeetingMode ? setSubTab('pertemuan') : openEditModal(c))}
                            className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap cursor-pointer hover:text-[#0D9488]"
                            title={
                              usingMeetingMode
                                ? 'Rata-rata dari pertemuan Selesai (klik untuk kelola Pertemuan)'
                                : 'Klik untuk mengedit Kehadiran & Keaktifan'
                            }
                          >
                            <span>{formatRaportScore(c.attendanceComponent)}</span>
                            <span className="block text-xs text-[#64748B]">
                              {formatRaportScore(c.attendanceRaw)} / {formatRaportScore(c.activenessRaw)}
                            </span>
                          </td>
                          <td
                            onClick={() => openEditModal(c)}
                            className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap cursor-pointer hover:text-[#0D9488]"
                            title="Klik untuk menyesuaikan nilai Peer"
                          >
                            <span>{formatRaportScore(c.peerScore)}</span>
                            <span className="block text-xs text-[#64748B]">
                              {c.peerOverridden
                                ? 'Manual'
                                : `${c.peerRaterCount}/${c.peerExpectedCount}`}
                            </span>
                          </td>
                          <td
                            onClick={() => openEditModal(c)}
                            className="py-3 px-3 text-right whitespace-nowrap cursor-pointer"
                            title="Klik untuk mengedit nilai"
                          >
                            <span className="font-mono font-bold text-[#0F2544] tabular-nums">
                              {formatRaportScore(c.finalScore)}
                            </span>
                            <span className="block text-xs font-semibold text-[#0D9488]">
                              {c.grade}
                            </span>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap text-xs">
                            {pub ? (
                              <span className="inline-flex items-center gap-1 font-semibold text-[#0F766E]">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Terbit v{pub.version}</span>
                              </span>
                            ) : (
                              <span className="font-semibold text-[#64748B]">Draf</span>
                            )}
                            {pub && (() => {
                              const eLog = raportEmailLogs[c.member.id];
                              if (eLog?.status === 'sent') {
                                return (
                                  <span className="block text-xs font-semibold text-[#0F766E] mt-0.5">
                                    Email terkirim
                                  </span>
                                );
                              }
                              if (eLog?.status === 'tidak terkirim') {
                                return (
                                  <span
                                    className="block text-xs font-semibold text-[#B45309] mt-0.5"
                                    title={eLog.error || 'Email belum diisi atau tidak valid'}
                                  >
                                    Email tidak terkirim
                                  </span>
                                );
                              }
                              if (eLog?.status === 'failed') {
                                return (
                                  <span
                                    className="block text-xs font-semibold text-[#B91C1C] mt-0.5"
                                    title={eLog.error || 'Gagal mengirim email'}
                                  >
                                    Email gagal
                                  </span>
                                );
                              }
                              return (
                                <span className="block text-xs text-[#64748B] mt-0.5">
                                  Email belum dikirim
                                </span>
                              );
                            })()}
                            {hasChanges && (
                              <span className="block text-xs font-semibold text-[#B45309] mt-0.5">
                                Ada perubahan (terbit ulang)
                              </span>
                            )}
                            {c.incompleteData && (
                              <span
                                className="flex items-center gap-1 text-[#B45309] font-medium mt-0.5"
                                title={`Komponen kosong: ${c.missingComponents.join(', ')}`}
                              >
                                <AlertTriangle className="w-3 h-3" />
                                <span>Data belum lengkap</span>
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditModal(c)}
                                className="min-h-[30px] px-2 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F1F5F9] text-[#0F2544] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                                title="Edit nilai, catatan & lampiran individu"
                              >
                                <Edit3 className="w-3 h-3" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                disabled={isBusyPdf}
                                onClick={() => handlePreviewPdf(c)}
                                className="min-h-[30px] w-[30px] rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F1F5F9] text-[#0F2544] inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
                                title="Pratinjau PDF"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={isBusyPdf}
                                onClick={() => handleDownloadPdf(c)}
                                className="min-h-[30px] w-[30px] rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F1F5F9] text-[#0D9488] inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
                                title="Unduh PDF"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                              {pub ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={sendingEmailId === c.member.id || bulkEmailSending}
                                    onClick={() => setSingleEmailTarget(c)}
                                    className="min-h-[30px] w-[30px] rounded-lg border border-[#99F6E4] bg-[#ECFDF9] hover:bg-[#CCFBF1] text-[#0B6B63] inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
                                    title={
                                      raportEmailLogs[c.member.id]?.status === 'sent'
                                        ? 'Kirim ulang email pemberitahuan raport'
                                        : 'Kirim email pemberitahuan raport'
                                    }
                                  >
                                    <Mail className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleUnpublish(c)}
                                    className="min-h-[30px] px-2 rounded-lg border border-[#FECACA] bg-white hover:bg-[#FEF2F2] text-[#B91C1C] text-xs font-semibold cursor-pointer"
                                  >
                                    Batal
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  disabled={publishing}
                                  onClick={() => {
                                    setSendEmailAfterPublish(false);
                                    if (c.incompleteData || unfilledByMemberId.has(c.member.id)) {
                                      setConfirmPublishTarget(c);
                                    } else {
                                      executePublishList([c]);
                                    }
                                  }}
                                  className="min-h-[30px] px-2.5 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                                >
                                  Terbit
                                </button>
                              )}
                            </div>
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

      {/* === SUB TAB 2: PERTEMUAN & EVENT === */}
      {subTab === 'pertemuan' && (
        <AdminMeetingsSubTab
          periodId={period.id}
          members={members}
          events={sortedEvents}
          meetings={sortedMeetings}
          onDataChanged={({ events: nextEvents, meetings: nextMeetings }) => {
            if (nextEvents) setEvents(nextEvents);
            if (nextMeetings) setMeetings(nextMeetings);
          }}
          onNotify={onNotify}
        />
      )}

      {/* === SUB TAB 3: IMPOR CSV NILAI (KPI) === */}
      {subTab === 'import' && (
        <div className="space-y-6">
          {/* KPI CSV */}
          <section className="bg-white border border-[#DCE3EC] rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[#0F2544]">1. Impor Key Performance Indicator / KPI (CSV)</h3>
                <p className="mt-1 text-xs sm:text-sm text-[#4A607A] leading-relaxed">
                  Kolom:{' '}
                  <span className="font-mono text-xs">
                    kode, nama, {periodMonths.map((m) => m.col).join(', ')}, rata_rata_kpi, catatan_atasan
                  </span>{' '}
                  (juga mendukung format lama <span className="font-mono text-xs">nilai_kpi</span>).
                  Bersifat bebas: isi <strong>per bulan</strong> (rata-rata dihitung otomatis dari bulan yang terisi)
                  atau kosongkan bulan dan isi <strong>rata_rata_kpi</strong> langsung (2 angka di belakang koma).
                  Alur: Executive Director menilai Direktur, Direktur menilai Manajer, Manajer menilai Staf (Executive Director juga memiliki nilai KPI).
                  Catatan boleh berisi koma dan baris baru.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={members.length === 0}
                  onClick={handleDownloadKpiTemplate}
                  className="min-h-[40px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#0F2544] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-4 h-4" />
                  <span>Unduh Template KPI</span>
                </button>
                <label className="min-h-[40px] px-4 rounded-xl bg-[#0F2544] hover:bg-[#17345D] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                  <Upload className="w-4 h-4" />
                  <span>Pilih CSV KPI</span>
                  <input type="file" accept=".csv,text/csv" className="hidden" onChange={handleKpiFile} />
                </label>
              </div>
            </div>

            <Modal
              open={Boolean(kpiPreview)}
              onClose={() => setKpiPreview(null)}
              title="Pratinjau Impor Key Performance Indicator (KPI) (CSV)"
              subtitle={
                kpiPreview && !kpiPreview.headerError
                  ? `${kpiPreview.rows.filter((r) => r.errors.length === 0).length} valid · ${kpiPreview.errorCount} error · ${kpiPreview.warningCount} peringatan`
                  : 'Periksa validasi berkas KPI sebelum menyimpan.'
              }
              size="4xl"
              busy={savingKpiCsv}
              footer={
                kpiPreview && !kpiPreview.headerError ? (
                  <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm font-semibold">
                      <span className="text-[#0F766E]">
                        {kpiPreview.rows.filter((r) => r.errors.length === 0).length} valid
                      </span>
                      {kpiPreview.errorCount > 0 && (
                        <span className="text-[#B91C1C]">{kpiPreview.errorCount} error</span>
                      )}
                      {kpiPreview.warningCount > 0 && (
                        <span className="text-[#B45309]">{kpiPreview.warningCount} peringatan</span>
                      )}
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={savingKpiCsv}
                        onClick={() => setKpiPreview(null)}
                        className="min-h-[40px] px-4 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-sm font-medium text-[#334E68] cursor-pointer disabled:opacity-50"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        disabled={
                          savingKpiCsv ||
                          kpiPreview.rows.filter((r) => r.errors.length === 0).length === 0
                        }
                        onClick={handleSaveKpiCsv}
                        className="min-h-[40px] px-5 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {savingKpiCsv ? 'Menyimpan...' : 'Simpan Baris Valid'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setKpiPreview(null)}
                      className="min-h-[40px] px-4 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-sm font-medium text-[#334E68] cursor-pointer"
                    >
                      Tutup
                    </button>
                  </div>
                )
              }
            >
              <div className="space-y-3">
                {kpiSaveError && (
                  <div className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#991B1B] flex items-start gap-2" role="alert">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>Gagal menyimpan KPI: {kpiSaveError}</span>
                  </div>
                )}
                {kpiPreview?.headerError ? (
                  <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#991B1B] flex items-start gap-2.5">
                    <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                    <span>{kpiPreview.headerError}</span>
                  </div>
                ) : kpiPreview ? (
                  <div className="overflow-x-auto border border-[#DCE3EC] rounded-xl bg-white">
                    <table className="w-full text-left text-xs sm:text-sm border-collapse">
                      <thead className="bg-[#F8FAFC] border-b border-[#DCE3EC] sticky top-0">
                        <tr>
                          <th className="py-2.5 px-3 font-semibold text-[#334E68]">Baris</th>
                          <th className="py-2.5 px-3 font-semibold text-[#334E68]">Kode</th>
                          <th className="py-2.5 px-3 font-semibold text-[#334E68]">Nama</th>
                          <th className="py-2.5 px-3 font-semibold text-[#334E68]">Bulan Terisi</th>
                          <th className="py-2.5 px-3 font-semibold text-[#334E68] text-right">Rata-rata KPI</th>
                          <th className="py-2.5 px-3 font-semibold text-[#334E68]">Validasi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EDF2F7]">
                        {kpiPreview.rows.map((r) => (
                          <tr key={r.rowIndex} className={r.errors.length > 0 ? 'bg-[#FEF2F2]/60' : ''}>
                            <td className="py-2.5 px-3 font-mono">{r.rowIndex}</td>
                            <td className="py-2.5 px-3 font-mono font-semibold">{r.kode}</td>
                            <td className="py-2.5 px-3">{r.nama}</td>
                            <td className="py-2.5 px-3 text-xs text-[#334E68]">
                              {r.filledMonthLabels && r.filledMonthLabels.length > 0
                                ? `${r.filledMonthLabels.join(', ')} (${r.filledMonthLabels.length})`
                                : r.parsedScore !== null
                                  ? 'Nilai langsung'
                                  : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-semibold">
                              {r.parsedScore !== null ? formatRaportScore(r.parsedScore) : '—'}
                            </td>
                            <td className="py-2.5 px-3">
                              {r.errors.length > 0 ? (
                                <span className="text-[#B91C1C] font-medium">{r.errors.join(' ')}</span>
                              ) : r.warnings.length > 0 ? (
                                <span className="text-[#B45309]">{r.warnings.join(' ')}</span>
                              ) : (
                                <span className="text-[#0F766E] font-medium">Siap</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
              </div>
            </Modal>
          </section>

          {/* Note redirecting Attendance CSV to Pertemuan tab */}
          <section className="bg-[#F8FAFC] border border-[#DCE3EC] rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#0F2544]">Impor Kehadiran &amp; Keaktifan kini per Pertemuan</h3>
              <p className="mt-1 text-xs text-[#4A607A]">
                Template dan impor CSV Kehadiran &amp; Keaktifan tersedia langsung pada masing-masing pertemuan di tab <strong>Pertemuan</strong>.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSubTab('pertemuan')}
              className="min-h-[38px] px-4 rounded-xl bg-[#0F2544] hover:bg-[#17345D] text-white text-xs font-semibold cursor-pointer shrink-0"
            >
              Buka Tab Pertemuan
            </button>
          </section>
        </div>
      )}

      {/* === SUB TAB 3: BOBOT & GRADE === */}
      {subTab === 'config' && (
        <form noValidate onSubmit={handleSaveConfig} className="space-y-6">
          {/* Weights */}
          <section className="bg-white border border-[#DCE3EC] rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-[#0F2544]">Bobot Komponen Nilai Akhir</h3>
                <p className="mt-0.5 text-xs text-[#64748B]">
                  {currentMissingMode === 'divide_3'
                    ? 'Komponen kosong dihitung 0 dengan bobot asli (tidak dibagi ulang).'
                    : 'Komponen kosong dilewati dan bobot dibagi sesuai komponen yang terisi.'}
                </p>
              </div>
              <button
                type="submit"
                disabled={savingConfig || !weightSumValid}
                className="min-h-[40px] px-4 rounded-xl bg-[#0F2544] hover:bg-[#17345D] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
              >
                <Save className="w-4 h-4" />
                <span>{savingConfig ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
              </button>
            </div>

            <label className="inline-flex items-center gap-2 text-sm font-medium text-[#0F2544] cursor-pointer">
              <input
                type="checkbox"
                checked={config.useEqualWeights}
                onChange={(e) => setConfig((prev) => ({ ...prev, useEqualWeights: e.target.checked }))}
                className="rounded border-[#CBD5E1] text-[#0D9488]"
              />
              <span>Gunakan bobot sama (masing-masing 1/3 atau 33,33%)</span>
            </label>

            {!config.useEqualWeights && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {(
                    [
                      { key: 'kpi', label: 'Key Performance Indicator / KPI (%)' },
                      { key: 'attendance', label: 'Kehadiran & Keaktifan (%)' },
                      { key: 'peer', label: 'Peer Assessment (%)' },
                    ] as const
                  ).map((f) => (
                    <div key={f.key}>
                      <label className="block text-xs font-semibold text-[#334E68] mb-1">
                        {f.label}
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        max={100}
                        value={config.weights[f.key]}
                        onChange={(e) =>
                          setConfig((prev) => ({
                            ...prev,
                            weights: { ...prev.weights, [f.key]: Number(e.target.value) || 0 },
                          }))
                        }
                        className="w-full min-h-[40px] px-3 rounded-xl border border-[#CBD5E1] font-mono text-sm"
                      />
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className={`text-xs font-semibold ${weightSumValid ? 'text-[#0F766E]' : 'text-[#B91C1C]'}`}>
                    Total bobot: {formatWeightPct(weightSum, false)}{' '}
                    {weightSumValid
                      ? Math.abs(weightSum - 100) > 0
                        ? '(otomatis dinormalisasi ke 100%)'
                        : ''
                      : '(harus tepat 100%, toleransi 99,98%–100,02%)'}
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setConfig((prev) => ({
                        ...prev,
                        weights: { kpi: 33.34, attendance: 33.33, peer: 33.33 },
                      }))
                    }
                    className="text-xs font-semibold text-[#0B6B63] hover:underline cursor-pointer"
                  >
                    Isi bagi rata (33,34 / 33,33 / 33,33)
                  </button>
                </div>
              </div>
            )}

            <div className="pt-4 border-t border-[#E2E8F0] space-y-2.5">
              <p className="text-sm font-semibold text-[#0F2544]">Aturan Komponen yang Kosong (per periode)</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label
                  className={`flex items-start gap-2.5 p-3 rounded-xl border text-xs sm:text-sm cursor-pointer transition-colors ${
                    currentMissingMode === 'divide_filled'
                      ? 'border-[#0D9488] bg-[#ECFDF9] text-[#0F2544]'
                      : 'border-[#CBD5E1] bg-white text-[#4A607A] hover:bg-[#F8FAFC]'
                  }`}
                >
                  <input
                    type="radio"
                    name="missing-component-mode"
                    checked={currentMissingMode === 'divide_filled'}
                    onChange={() =>
                      setConfig((prev) => ({ ...prev, missingComponentMode: 'divide_filled' }))
                    }
                    className="mt-0.5 accent-[#0D9488]"
                  />
                  <span>
                    <strong className="block text-[#0F2544]">Dibagi sesuai yang terisi</strong>
                    <span className="text-xs text-[#4A607A]">
                      Bawaan. Komponen kosong dilewati, bobot dibagi ulang di antara yang ada.
                    </span>
                  </span>
                </label>
                <label
                  className={`flex items-start gap-2.5 p-3 rounded-xl border text-xs sm:text-sm cursor-pointer transition-colors ${
                    currentMissingMode === 'divide_3'
                      ? 'border-[#0D9488] bg-[#ECFDF9] text-[#0F2544]'
                      : 'border-[#CBD5E1] bg-white text-[#4A607A] hover:bg-[#F8FAFC]'
                  }`}
                >
                  <input
                    type="radio"
                    name="missing-component-mode"
                    checked={currentMissingMode === 'divide_3'}
                    onChange={() =>
                      setConfig((prev) => ({ ...prev, missingComponentMode: 'divide_3' }))
                    }
                    className="mt-0.5 accent-[#0D9488]"
                  />
                  <span>
                    <strong className="block text-[#0F2544]">Komponen kosong dihitung 0</strong>
                    <span className="text-xs text-[#4A607A]">
                      Jika bobot sama rata tetap dibagi 3; jika bobot kustom pakai bobot asli tanpa dibagi ulang.
                    </span>
                  </span>
                </label>
              </div>
            </div>
          </section>

          {/* Grade Thresholds */}
          <section className="bg-white border border-[#DCE3EC] rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[#0F2544]">Batas Bawah Grade</h3>
                <p className="mt-0.5 text-xs text-[#64748B]">
                  Penentuan grade tidak membulatkan nilai ke atas (mis. 89,99 tetap di bawah 90).
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setConfig((prev) => ({
                    ...prev,
                    gradeThresholds: [...prev.gradeThresholds, { label: 'Grade Baru', min: 50 }],
                  }))
                }
                className="min-h-[34px] px-3 rounded-lg border border-[#CBD5E1] text-xs font-semibold text-[#0F2544] inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah</span>
              </button>
            </div>

            <div className="space-y-2.5">
              {config.gradeThresholds.map((t: GradeThreshold, idx: number) => (
                <div key={idx} className="flex items-center gap-2.5">
                  <span className="text-xs font-mono text-[#64748B] w-8">&ge;</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.01"
                    value={t.min}
                    onChange={(e) => {
                      const next = [...config.gradeThresholds];
                      next[idx] = { ...t, min: Number(e.target.value) || 0 };
                      setConfig((prev) => ({ ...prev, gradeThresholds: next }));
                    }}
                    className="w-24 min-h-[38px] px-2.5 rounded-lg border border-[#CBD5E1] font-mono text-sm"
                  />
                  <input
                    value={t.label}
                    onChange={(e) => {
                      const next = [...config.gradeThresholds];
                      next[idx] = { ...t, label: e.target.value };
                      setConfig((prev) => ({ ...prev, gradeThresholds: next }));
                    }}
                    className="flex-1 min-h-[38px] px-3 rounded-lg border border-[#CBD5E1] text-sm"
                  />
                  <button
                    type="button"
                    disabled={config.gradeThresholds.length <= 1}
                    onClick={() =>
                      setConfig((prev) => ({
                        ...prev,
                        gradeThresholds: prev.gradeThresholds.filter((_, i) => i !== idx),
                      }))
                    }
                    className="w-9 h-9 rounded-lg border border-[#FECACA] text-[#B91C1C] flex items-center justify-center cursor-pointer disabled:opacity-40"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
              <div className="flex items-center gap-2.5 pt-1">
                <span className="text-xs font-mono text-[#64748B] w-8">&lt;</span>
                <span className="w-24 px-2.5 text-sm font-mono text-[#64748B]">
                  {Math.min(...config.gradeThresholds.map((t) => t.min))}
                </span>
                <input
                  value={config.belowThresholdLabel}
                  onChange={(e) => setConfig((prev) => ({ ...prev, belowThresholdLabel: e.target.value }))}
                  className="flex-1 min-h-[38px] px-3 rounded-lg border border-[#CBD5E1] text-sm"
                  placeholder="Label di bawah batas terendah"
                />
                <div className="w-9" />
              </div>
            </div>
          </section>
        </form>
      )}

      {/* === SUB TAB 5: KIRIM EMAIL PEMBERITAHUAN RAPORT === */}
      {subTab === 'email_raport' && (
        <section className="ios-card p-5 sm:p-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
            <div className="max-w-2xl">
              <h3 className="text-base font-bold text-[#0F2544] flex items-center gap-2">
                <Mail className="w-4 h-4 text-[#0D9488]" />
                <span>Kirim Email Pemberitahuan Raport Terbit</span>
              </h3>
              <p className="mt-1 text-xs sm:text-sm text-[#4A607A] leading-relaxed">
                Kirim pemberitahuan melalui akun Gmail Anda kepada anggota yang raportnya sudah terbit (maks. {MAX_EMAILS_PER_RUN} per klik). Template email dapat diatur di menu <strong>Pengaturan &rarr; Template Email</strong>.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {gmailConnected ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F766E] px-2.5 py-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Gmail Siap</span>
                </span>
              ) : (
                <button
                  type="button"
                  disabled={connectingGmail}
                  onClick={handleConnectGmail}
                  className="min-h-[40px] px-3.5 rounded-xl border border-[#0D9488] bg-[#ECFDF9] hover:bg-[#CCFBF1] text-[#0B6B63] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>{connectingGmail ? 'Menghubungkan...' : 'Hubungkan Gmail'}</span>
                </button>
              )}
              <button
                type="button"
                disabled={bulkEmailSending || unsentPublishedTargets.length === 0}
                onClick={() => setConfirmBulkEmail(true)}
                className="min-h-[40px] px-4 rounded-xl bg-[#0F2544] hover:bg-[#17345D] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Kirim Semua Belum Terkirim ({unsentPublishedTargets.length})</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border border-[#DCE3EC] bg-[#F8FAFC] p-3.5">
              <p className="text-xs text-[#64748B]">Terkirim</p>
              <p className="mt-1 text-xl font-mono font-bold text-[#0F766E] tabular-nums">{raportEmailSummary.sent}</p>
            </div>
            <div className="rounded-xl border border-[#DCE3EC] bg-[#F8FAFC] p-3.5">
              <p className="text-xs text-[#64748B]">Belum Dikirim</p>
              <p className="mt-1 text-xl font-mono font-bold text-[#0F2544] tabular-nums">{raportEmailSummary.pending}</p>
            </div>
            <div className="rounded-xl border border-[#DCE3EC] bg-[#F8FAFC] p-3.5">
              <p className="text-xs text-[#64748B]">Tidak Terkirim (Email Kosong)</p>
              <p className="mt-1 text-xl font-mono font-bold text-[#B45309] tabular-nums">{raportEmailSummary.missing}</p>
            </div>
            <div className="rounded-xl border border-[#DCE3EC] bg-[#F8FAFC] p-3.5">
              <p className="text-xs text-[#64748B]">Gagal</p>
              <p className="mt-1 text-xl font-mono font-bold text-[#B91C1C] tabular-nums">{raportEmailSummary.failed}</p>
            </div>
          </div>

          <div className="max-w-xl">
            <label htmlFor="raport-email-portal-url" className="block text-xs font-semibold text-[#334E68] mb-1">
              Tautan Portal pada Email
            </label>
            <input
              id="raport-email-portal-url"
              type="url"
              value={portalUrl}
              onChange={(e) => setPortalUrl(e.target.value)}
              placeholder="https://..."
              className="w-full min-h-[40px] px-3 rounded-xl border border-[#CBD5E1] bg-white text-xs sm:text-sm font-mono text-[#0F2544]"
            />
          </div>

          {bulkEmailProgress && (
            <div className="p-3 rounded-xl bg-[#ECFDF9] border border-[#99F6E4] text-xs font-semibold text-[#0B6B63]">
              {bulkEmailProgress}
            </div>
          )}

          {stats.published === 0 ? (
            <div className="rounded-xl border border-[#DCE3EC] bg-[#F8FAFC] p-6 text-center text-sm text-[#4A607A]">
              Belum ada raport yang diterbitkan pada periode ini. Terbitkan raport terlebih dahulu di tab <strong>Rekap &amp; Terbit</strong>.
            </div>
          ) : (
            <div className="overflow-x-auto border border-[#DCE3EC] rounded-xl bg-white">
              <table className="w-full text-left text-xs sm:text-sm border-collapse">
                <thead className="bg-[#F8FAFC] border-b border-[#DCE3EC] text-[#334E68]">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold">Anggota</th>
                    <th className="py-2.5 px-3 font-semibold">Email</th>
                    <th className="py-2.5 px-3 font-semibold">Versi</th>
                    <th className="py-2.5 px-3 font-semibold">Status Email</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF2F7]">
                  {computedList
                    .filter((c) => Boolean(publishedMap[c.member.id]))
                    .map((c) => {
                      const pub = publishedMap[c.member.id];
                      const eLog = raportEmailLogs[c.member.id];
                      return (
                        <tr key={c.member.id}>
                          <td className="py-2.5 px-3 font-medium text-[#0F2544]">{c.member.name}</td>
                          <td className="py-2.5 px-3 font-mono text-xs text-[#4A607A]">
                            {c.member.email || <span className="text-[#B45309]">(kosong)</span>}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-xs text-[#0F2544]">v{pub.version}</td>
                          <td className="py-2.5 px-3 text-xs">
                            {eLog?.status === 'sent' ? (
                              <span className="font-semibold text-[#0F766E]">Terkirim</span>
                            ) : eLog?.status === 'tidak terkirim' ? (
                              <span className="font-semibold text-[#B45309]" title={eLog.error}>Tidak terkirim</span>
                            ) : eLog?.status === 'failed' ? (
                              <span className="font-semibold text-[#B91C1C]" title={eLog.error}>Gagal</span>
                            ) : (
                              <span className="text-[#64748B]">Belum dikirim</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <button
                              type="button"
                              disabled={sendingEmailId === c.member.id || bulkEmailSending}
                              onClick={() => setSingleEmailTarget(c)}
                              className="min-h-[32px] px-3 rounded-lg border border-[#99F6E4] bg-[#ECFDF9] hover:bg-[#CCFBF1] text-[#0B6B63] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <Mail className="w-3.5 h-3.5" />
                              <span>{eLog?.status === 'sent' ? 'Kirim Ulang' : 'Kirim'}</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* === SUB TAB: PERINGKAT PERIODE === */}
      {subTab === 'peringkat' && (
        <AdminRankingsTab
          key={rankingsRefreshKey}
          periodId={period.id}
          periodName={period.name}
          members={members}
          publishedMap={publishedMap}
          currentAdminEmail={currentAdminEmail}
          onNotify={onNotify}
        />
      )}

      {/* === SUB TAB 4: LAMPIRAN UMUM & DRIVE === */}
      {subTab === 'links' && (
        <form noValidate onSubmit={handleSaveLinks} className="bg-white border border-[#DCE3EC] rounded-2xl p-5 sm:p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-[#0F2544] flex items-center gap-2">
                <Link2 className="w-4 h-4 text-[#0D9488]" />
                <span>Lampiran Umum Raport (Opsional)</span>
              </h3>
              <p className="mt-0.5 text-xs text-[#64748B] leading-relaxed">
                Seluruh lampiran ditampilkan di bagian paling akhir raport PDF. Anda dapat menambahkan tautan umum di sini,
                atau menambahkan lampiran khusus per anggota lewat tombol <strong>Edit nilai</strong> di tabel Rekap &amp; Terbit.
              </p>
            </div>
            <button
              type="submit"
              disabled={savingConfig}
              className="min-h-[40px] px-4 rounded-xl bg-[#0F2544] hover:bg-[#17345D] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
            >
              <Save className="w-4 h-4" />
              <span>{savingConfig ? 'Menyimpan...' : 'Simpan Lampiran'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#334E68] mb-1.5">
                Tautan Umum Berkas Mentah KPI (opsional)
              </label>
              <input
                type="url"
                placeholder="https://drive.google.com/..."
                value={config.kpiDriveUrl}
                onChange={(e) => setConfig((prev) => ({ ...prev, kpiDriveUrl: e.target.value }))}
                className="w-full min-h-[40px] px-3 rounded-xl border border-[#CBD5E1] text-xs sm:text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334E68] mb-1.5">
                Tautan Umum Kehadiran &amp; Keaktifan (opsional)
              </label>
              <input
                type="url"
                placeholder="https://drive.google.com/..."
                value={config.attendanceDriveUrl}
                onChange={(e) => setConfig((prev) => ({ ...prev, attendanceDriveUrl: e.target.value }))}
                className="w-full min-h-[40px] px-3 rounded-xl border border-[#CBD5E1] text-xs sm:text-sm"
              />
            </div>
          </div>

          {/* General custom optional attachments */}
          <div className="pt-4 border-t border-[#EDF2F7] space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-bold text-[#0F2544]">Lampiran Umum Tambahan (Opsional)</h4>
                <p className="text-xs text-[#64748B]">
                  Contoh: Rekapitulasi Program Kerja, Dokumentasi Periode, atau Panduan Evaluasi.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setConfig((prev) => ({
                    ...prev,
                    generalAttachments: [
                      ...(prev.generalAttachments ?? []),
                      {
                        id: `gen-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                        title: '',
                        url: '',
                        description: '',
                        scope: 'general',
                      },
                    ],
                  }))
                }
                className="min-h-[34px] px-3 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#0F2544] inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah Lampiran</span>
              </button>
            </div>

            {(config.generalAttachments ?? []).length === 0 ? (
              <p className="text-xs text-[#64748B] italic">Belum ada lampiran umum tambahan.</p>
            ) : (
              <div className="space-y-2.5">
                {(config.generalAttachments ?? []).map((att, idx) => (
                  <div
                    key={att.id}
                    className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#DCE3EC] grid grid-cols-1 md:grid-cols-12 gap-2.5 items-start"
                  >
                    <input
                      value={att.title}
                      placeholder="Judul lampiran"
                      onChange={(e) => {
                        const next = [...(config.generalAttachments ?? [])];
                        next[idx] = { ...att, title: e.target.value };
                        setConfig((prev) => ({ ...prev, generalAttachments: next }));
                      }}
                      className="md:col-span-3 min-h-[36px] px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs"
                    />
                    <input
                      type="url"
                      value={att.url}
                      placeholder="https://drive.google.com/..."
                      onChange={(e) => {
                        const next = [...(config.generalAttachments ?? [])];
                        next[idx] = { ...att, url: e.target.value };
                        setConfig((prev) => ({ ...prev, generalAttachments: next }));
                      }}
                      className="md:col-span-4 min-h-[36px] px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs"
                    />
                    <input
                      value={att.description ?? ''}
                      placeholder="Keterangan singkat (opsional)"
                      onChange={(e) => {
                        const next = [...(config.generalAttachments ?? [])];
                        next[idx] = { ...att, description: e.target.value };
                        setConfig((prev) => ({ ...prev, generalAttachments: next }));
                      }}
                      className="md:col-span-4 min-h-[36px] px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          generalAttachments: (prev.generalAttachments ?? []).filter((_, i) => i !== idx),
                        }))
                      }
                      className="md:col-span-1 h-9 rounded-lg border border-[#FECACA] bg-white text-[#B91C1C] flex items-center justify-center cursor-pointer"
                      aria-label="Hapus lampiran umum"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {departments.length > 0 && (
            <div className="pt-4 border-t border-[#EDF2F7] space-y-3">
              <h4 className="text-sm font-bold text-[#0F2544]">Tautan Khusus per Departemen (Opsional)</h4>
              <div className="space-y-3">
                {departments.map((dept) => (
                  <div key={dept} className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#DCE3EC] grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
                    <div className="md:col-span-3 text-xs font-bold text-[#0F2544]">{dept}</div>
                    <input
                      type="url"
                      placeholder="KPI khusus dept (opsional)"
                      value={config.departmentLinks[dept]?.kpiUrl ?? ''}
                      onChange={(e) => updateDeptLink(dept, 'kpiUrl', e.target.value)}
                      className="md:col-span-4 min-h-[36px] px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs"
                    />
                    <input
                      type="url"
                      placeholder="Kehadiran khusus dept (opsional)"
                      value={config.departmentLinks[dept]?.attendanceUrl ?? ''}
                      onChange={(e) => updateDeptLink(dept, 'attendanceUrl', e.target.value)}
                      className="md:col-span-5 min-h-[36px] px-3 rounded-lg border border-[#CBD5E1] bg-white text-xs"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </form>
      )}

      {/* === MODAL: EDIT SINGLE MEMBER VALUES === */}
      <Modal
        open={Boolean(editMemberId)}
        onClose={() => {
          setEditMemberId(null);
          setEditError(null);
        }}
        title="Edit Nilai & Lampiran Raport"
        subtitle={
          editMemberId
            ? `${members.find((m) => m.id === editMemberId)?.name ?? ''}${
                publishedMap[editMemberId]
                  ? ` · Sudah Terbit (v${publishedMap[editMemberId].version})`
                  : ' · Draf'
              }`
            : undefined
        }
        size="2xl"
        busy={savingEdit}
        isDirty={editFormDirty}
        footer={
          editMemberId ? (
            <div className="flex flex-col-reverse sm:flex-row sm:flex-wrap sm:items-center sm:justify-end gap-2">
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => {
                  setEditMemberId(null);
                  setEditError(null);
                }}
                className="ios-btn ios-btn-secondary w-full sm:w-auto min-h-[44px]"
              >
                Batal
              </button>
              {publishedMap[editMemberId] ? (
                <>
                  <button
                    type="button"
                    disabled={savingEdit}
                    onClick={() => handleSaveSingleEdit(null, false)}
                    className="ios-btn ios-btn-secondary w-full sm:w-auto min-h-[44px]"
                  >
                    {savingEdit ? 'Menyimpan...' : 'Simpan Draf Saja'}
                  </button>
                  <button
                    type="submit"
                    form="edit-raport-form"
                    disabled={savingEdit}
                    className="ios-btn ios-btn-primary w-full sm:w-auto min-h-[44px]"
                  >
                    {savingEdit ? 'Memperbarui...' : 'Simpan & Perbarui Terbit'}
                  </button>
                </>
              ) : (
                <button
                  type="submit"
                  form="edit-raport-form"
                  disabled={savingEdit}
                  className="ios-btn ios-btn-navy w-full sm:w-auto min-h-[44px]"
                >
                  {savingEdit ? 'Menyimpan...' : 'Simpan Nilai'}
                </button>
              )}
            </div>
          ) : null
        }
      >
        {editMemberId && (
          <form
            id="edit-raport-form"
            noValidate
            onSubmit={(e) => handleSaveSingleEdit(e, Boolean(publishedMap[editMemberId]))}
            className="space-y-4"
          >
            {/* Live score summary */}
            {liveEditPreview && (
              <div className="p-4 rounded-xl bg-[#0F2544] text-white flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs uppercase tracking-wider text-[#5EEAD4] font-semibold">
                    Pratinjau Nilai Akhir
                  </p>
                  <p className="text-xs text-white/80 mt-0.5 font-mono break-words">
                    {liveEditPreview.formulaText}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-2xl font-mono font-bold tabular-nums leading-none">
                    {formatRaportScore(liveEditPreview.finalScore)}
                  </p>
                  <p className="text-[12px] font-semibold text-[#5EEAD4] mt-1">
                    {liveEditPreview.grade}
                  </p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-[14px] font-semibold text-[#0F2544] mb-1">
                  Rata-rata Key Performance Indicator (KPI) (0–100)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="Isi langsung atau per bulan"
                  disabled={Object.values(editKpiMonthly).some((v) => (v ?? '').trim() !== '')}
                  value={
                    Object.values(editKpiMonthly).some((v) => (v ?? '').trim() !== '')
                      ? formatRaportScore(liveEditPreview?.kpiScore)
                      : editKpi
                  }
                  onChange={(e) => setEditKpi(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-[#CBD5E1] bg-white font-mono text-[16px] text-[#0F2544] disabled:bg-[#F4F7FA] disabled:text-[#334E68]"
                />
                {Object.values(editKpiMonthly).some((v) => (v ?? '').trim() !== '') && (
                  <p className="mt-1 text-xs font-medium text-[#0B6B63]">
                    Otomatis dari rata-rata bulan terisi
                  </p>
                )}
              </div>
              <div>
                <label className="block text-[14px] font-semibold text-[#0F2544] mb-1">
                  Kehadiran (0–100)
                </label>
                {usingMeetingMode ? (
                  <div className="min-h-[44px] px-3 rounded-xl border border-[#CBD5E1] bg-[#F4F7FA] flex items-center justify-between font-mono text-[15px] text-[#334E68]">
                    <span>{formatRaportScore(liveEditPreview?.attendanceRaw)}</span>
                    <span className="text-xs font-sans text-[#64748B]">Otomatis</span>
                  </div>
                ) : (
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="0–100"
                    value={editAttendance}
                    onChange={(e) => setEditAttendance(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-[#CBD5E1] bg-white font-mono text-[16px] text-[#0F2544]"
                  />
                )}
              </div>
              <div>
                <label className="block text-[14px] font-semibold text-[#0F2544] mb-1">
                  Keaktifan (0–100)
                </label>
                {usingMeetingMode ? (
                  <div className="min-h-[44px] px-3 rounded-xl border border-[#CBD5E1] bg-[#F4F7FA] flex items-center justify-between font-mono text-[15px] text-[#334E68]">
                    <span>{formatRaportScore(liveEditPreview?.activenessRaw)}</span>
                    <span className="text-xs font-sans text-[#64748B]">Otomatis</span>
                  </div>
                ) : (
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="0–100"
                    value={editActiveness}
                    onChange={(e) => setEditActiveness(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-[#CBD5E1] bg-white font-mono text-[16px] text-[#0F2544]"
                  />
                )}
              </div>
              <div>
                <label className="block text-[14px] font-semibold text-[#0F2544] mb-1">
                  Peer (opsional)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder={
                    liveEditPreview?.peerAutoScore !== null && liveEditPreview?.peerAutoScore !== undefined
                      ? `Auto: ${formatRaportScore(liveEditPreview.peerAutoScore)}`
                      : 'Otomatis'
                  }
                  value={editPeerOverride}
                  onChange={(e) => setEditPeerOverride(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-[#CBD5E1] bg-white font-mono text-[16px] text-[#0F2544]"
                />
                {editPeerOverride.trim() && (
                  <button
                    type="button"
                    onClick={() => setEditPeerOverride('')}
                    className="mt-1 text-[12px] font-semibold text-[#0B6B63] hover:underline cursor-pointer"
                  >
                    Kembalikan ke otomatis
                  </button>
                )}
              </div>
            </div>

            {/* Rincian Key Performance Indicator (KPI) per Bulan (fleksibel bulan & tahun) */}
            <div className="p-3.5 rounded-2xl bg-[#F4F7FA]/85 border border-[#DCE3EC] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[13px] font-bold text-[#0F2544]">
                    Rincian Key Performance Indicator (KPI) per Bulan (Opsional, 2 desimal)
                  </p>
                  <p className="text-[12px] text-[#334E68]">
                    {periodMonths.length > 0
                      ? `Bawaan: ${periodMonths[0].short} – ${periodMonths[periodMonths.length - 1].short}. Tambahkan bulan & tahun mana pun di bawah jika diperlukan, atau kosongkan semua bulan untuk mengisi rata-rata langsung.`
                      : 'Tambahkan bulan & tahun yang dinilai. Rata-rata dihitung otomatis.'}
                  </p>
                </div>
                {Object.values(editKpiMonthly).some((v) => (v ?? '').trim() !== '') && (
                  <button
                    type="button"
                    onClick={() => {
                      const cleared: Record<string, string> = {};
                      for (const m of periodMonths) cleared[m.key] = '';
                      setEditKpiMonthly(cleared);
                    }}
                    className="text-[12px] font-semibold text-[#991B1B] hover:underline cursor-pointer"
                  >
                    Kosongkan semua bulan
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
                {periodMonths.map((m) => (
                  <div key={m.key}>
                    <label className="block text-xs font-semibold text-[#334E68] mb-0.5">
                      {m.short}
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="—"
                      value={editKpiMonthly[m.key] ?? ''}
                      onChange={(e) =>
                        setEditKpiMonthly((prev) => ({
                          ...prev,
                          [m.key]: e.target.value,
                        }))
                      }
                      className="w-full min-h-[38px] px-2.5 rounded-lg border border-[#CBD5E1] bg-white font-mono text-[13px] text-[#0F2544]"
                    />
                  </div>
                ))}
                {Object.keys(editKpiMonthly)
                  .filter((k) => !periodMonths.some((pm) => pm.key === k || pm.legacyKey === k))
                  .sort()
                  .map((extraKey) => (
                    <div key={extraKey}>
                      <div className="flex items-center justify-between gap-1 mb-0.5">
                        <label className="block text-xs font-semibold text-[#0B6B63] truncate">
                          {formatKpiMonthKey(extraKey).short}
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            setEditKpiMonthly((prev) => {
                              const next = { ...prev };
                              delete next[extraKey];
                              return next;
                            })
                          }
                          aria-label={`Hapus ${formatKpiMonthKey(extraKey).label}`}
                          title="Hapus bulan ini"
                          className="text-[#991B1B] hover:opacity-75 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="—"
                        value={editKpiMonthly[extraKey] ?? ''}
                        onChange={(e) =>
                          setEditKpiMonthly((prev) => ({
                            ...prev,
                            [extraKey]: e.target.value,
                          }))
                        }
                        className="w-full min-h-[38px] px-2.5 rounded-lg border border-[#0B6B63]/40 bg-white font-mono text-[13px] text-[#0F2544]"
                      />
                    </div>
                  ))}
              </div>

              {/* Fleksibel: tambah bulan & tahun mana pun */}
              <div className="pt-2 border-t border-[#DCE3EC] flex flex-wrap items-center gap-2">
                <span className="text-[12px] font-semibold text-[#334E68]">Tambah bulan lain:</span>
                <select
                  aria-label="Pilih bulan KPI"
                  value={newKpiMonth}
                  onChange={(e) => setNewKpiMonth(Number(e.target.value))}
                  className="min-h-[36px] px-2.5 rounded-lg border border-[#CBD5E1] bg-white text-[13px] text-[#0F2544]"
                >
                  {[
                    'Januari',
                    'Februari',
                    'Maret',
                    'April',
                    'Mei',
                    'Juni',
                    'Juli',
                    'Agustus',
                    'September',
                    'Oktober',
                    'November',
                    'Desember',
                  ].map((name, idx) => (
                    <option key={name} value={idx + 1}>
                      {name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1900}
                  max={9999}
                  step={1}
                  aria-label="Tahun KPI"
                  value={newKpiYear}
                  onChange={(e) => setNewKpiYear(e.target.value)}
                  className="w-24 min-h-[36px] px-2.5 rounded-lg border border-[#CBD5E1] bg-white font-mono text-[13px] text-[#0F2544]"
                />
                <button
                  type="button"
                  onClick={() => {
                    const y = Number(newKpiYear);
                    if (!Number.isInteger(y) || y < 1900 || y > 9999) {
                      setEditError('Tahun bulan KPI harus berupa 4 digit angka yang valid (1900–9999).');
                      return;
                    }
                    const mm = String(newKpiMonth).padStart(2, '0');
                    const key = `${y}-${mm}`;
                    if (key in editKpiMonthly || periodMonths.some((pm) => pm.key === key)) {
                      setEditError(`Bulan ${formatKpiMonthKey(key).label} sudah ada di daftar.`);
                      return;
                    }
                    setEditError(null);
                    setEditKpiMonthly((prev) => ({ ...prev, [key]: '' }));
                  }}
                  className="min-h-[36px] px-3 rounded-lg bg-[#0F2544] hover:bg-[#17345D] text-white text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Tambah</span>
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[14px] font-semibold text-[#0F2544] mb-1">
                Catatan Atasan (ditampilkan apa adanya)
              </label>
              <textarea
                rows={3}
                value={editKpiNote}
                onChange={(e) => setEditKpiNote(e.target.value)}
                placeholder="Catatan KPI dari atasan..."
                className="w-full rounded-xl border border-[#CBD5E1] bg-white p-3 text-[16px] text-[#0F2544] leading-relaxed"
              />
            </div>

            {/* Individual Attachments (Optional) */}
            <div className="pt-3 border-t border-[#0F2544]/10 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-[14px] font-bold text-[#0F2544]">
                    Lampiran Khusus Individu (Opsional)
                  </h4>
                  <p className="text-[12px] text-[#334E68]">
                    Tampil di bagian akhir PDF milik anggota ini saja (mis. sertifikat, berkas KPI pribadi).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setEditIndividualAttachments((prev) => [
                      ...prev,
                      {
                        id: `ind-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                        title: '',
                        url: '',
                        description: '',
                        scope: 'individual',
                      },
                    ])
                  }
                  className="min-h-[36px] px-3 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[13px] font-semibold text-[#0F2544] inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>Tambah</span>
                </button>
              </div>
              {editIndividualAttachments.length === 0 ? (
                <p className="text-[13px] text-[#334E68] italic">Tidak ada lampiran khusus individu.</p>
              ) : (
                <div className="space-y-2">
                  {editIndividualAttachments.map((att, idx) => (
                    <div
                      key={att.id}
                      className="p-2.5 rounded-xl bg-white/80 border border-[#DCE3EC] grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
                    >
                      <input
                        value={att.title}
                        placeholder="Judul (mis. Sertifikat)"
                        onChange={(e) => {
                          const next = [...editIndividualAttachments];
                          next[idx] = { ...att, title: e.target.value };
                          setEditIndividualAttachments(next);
                        }}
                        className="sm:col-span-4 min-h-[38px] px-2.5 rounded-lg border border-[#CBD5E1] bg-white text-[14px]"
                      />
                      <input
                        type="url"
                        value={att.url}
                        placeholder="https://drive.google.com/..."
                        onChange={(e) => {
                          const next = [...editIndividualAttachments];
                          next[idx] = { ...att, url: e.target.value };
                          setEditIndividualAttachments(next);
                        }}
                        className="sm:col-span-4 min-h-[38px] px-2.5 rounded-lg border border-[#CBD5E1] bg-white text-[14px]"
                      />
                      <input
                        value={att.description ?? ''}
                        placeholder="Keterangan"
                        onChange={(e) => {
                          const next = [...editIndividualAttachments];
                          next[idx] = { ...att, description: e.target.value };
                          setEditIndividualAttachments(next);
                        }}
                        className="sm:col-span-3 min-h-[38px] px-2.5 rounded-lg border border-[#CBD5E1] bg-white text-[14px]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setEditIndividualAttachments((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="sm:col-span-1 h-9 rounded-lg border border-[#FECACA] bg-white text-[#B91C1C] flex items-center justify-center cursor-pointer"
                        aria-label="Hapus lampiran individu"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {editError && (
              <div
                className="p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[14px] font-medium text-[#991B1B] flex items-start gap-2"
                role="alert"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{editError}</span>
              </div>
            )}
          </form>
        )}
      </Modal>

      {/* === MODAL: PDF PREVIEW === */}
      <Modal
        open={Boolean(pdfPreviewUrl)}
        onClose={() => {
          if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
          setPdfPreviewUrl(null);
        }}
        title={`Pratinjau PDF · ${pdfPreviewTitle}`}
        size="4xl"
        fullHeight
        noBodyPadding
      >
        {pdfPreviewUrl && (
          <iframe
            title="Pratinjau Raport PDF"
            src={pdfPreviewUrl}
            className="w-full h-full min-h-[60dvh] bg-[#E2E8F0] block"
          />
        )}
      </Modal>

      {/* Confirm single publish with C3/C4 warnings */}
      <Modal
        open={Boolean(confirmPublishTarget)}
        onClose={() => setConfirmPublishTarget(null)}
        title="Konfirmasi Terbitkan Raport"
        size="lg"
        zIndex={9995}
        busy={publishing}
        footer={
          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setConfirmPublishTarget(null)}
              disabled={publishing}
              className="ios-btn ios-btn-secondary w-full sm:w-auto"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() =>
                confirmPublishTarget &&
                executePublishList([confirmPublishTarget], sendEmailAfterPublish)
              }
              disabled={publishing}
              className="ios-btn ios-btn-navy w-full sm:w-auto"
            >
              {publishing
                ? 'Memproses...'
                : sendEmailAfterPublish
                  ? 'Terbitkan & Kirim Email'
                  : 'Ya, Tetap Terbitkan'}
            </button>
          </div>
        }
      >
        {confirmPublishTarget && (() => {
          const memberUnfilled = unfilledByMemberId.get(confirmPublishTarget.member.id) ?? [];
          return (
            <div className="space-y-4 text-sm text-[#334E68]">
              <p>
                Raport <strong className="text-[#0F2544]">{confirmPublishTarget.member.name}</strong> memiliki catatan berikut:
              </p>

              {confirmPublishTarget.incompleteData && (
                <div className="p-3.5 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-xs sm:text-sm text-[#92400E] space-y-1">
                  <p className="font-bold">Komponen kosong: {confirmPublishTarget.missingComponents.join(', ')}</p>
                  <p>
                    Mode periode ini:{' '}
                    <strong>
                      {currentMissingMode === 'divide_3' ? 'Komponen kosong dihitung 0' : 'Dibagi sesuai yang terisi'}
                    </strong>
                    .{' '}
                    {currentMissingMode === 'divide_3'
                      ? 'Komponen kosong dihitung 0 dengan bobot asli.'
                      : 'Komponen kosong dilewati dan bobot dibagi ulang.'}
                  </p>
                </div>
              )}

              {memberUnfilled.length > 0 && (
                <div className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs sm:text-sm text-[#991B1B] space-y-2">
                  <p className="font-bold">
                    Pertemuan wajib belum diisi ({memberUnfilled.length}):
                  </p>
                  <ul className="list-disc pl-5 space-y-0.5 max-h-40 overflow-y-auto text-xs">
                    {memberUnfilled.map((item) => {
                      const miss: string[] = [];
                      if (item.missingAttendance) miss.push('Kehadiran');
                      if (item.missingActiveness) miss.push('Keaktifan');
                      return (
                        <li key={`${item.meetingId}-${item.memberId}`}>
                          <strong>{item.meetingName}</strong>
                          {item.date ? ` (${formatMeetingDateShort(item.date)})` : ''} — {miss.join(' & ')}
                        </li>
                      );
                    })}
                  </ul>
                  <p className="text-xs">Jika tetap diterbitkan, nilai kosong tersebut dihitung 0.</p>
                </div>
              )}

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#ECFDF9] border border-[#99F6E4] cursor-pointer text-xs text-[#0B6B63]">
                <input
                  type="checkbox"
                  checked={sendEmailAfterPublish}
                  onChange={(e) => setSendEmailAfterPublish(e.target.checked)}
                  className="mt-0.5 rounded accent-[#0D9488]"
                />
                <span>
                  <strong className="block">Kirim email pemberitahuan setelah terbit</strong>
                  Mengirim lewat akun Gmail Anda ke{' '}
                  <span className="font-mono">{confirmPublishTarget.member.email || '(email kosong)'}</span>.
                </span>
              </label>
            </div>
          );
        })()}
      </Modal>

      {/* Confirm bulk publish all with C3/C4 warnings */}
      <Modal
        open={confirmPublishAll}
        onClose={() => setConfirmPublishAll(false)}
        title="Terbitkan Raport Semua Anggota?"
        size="lg"
        zIndex={9995}
        busy={publishing}
        footer={
          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setConfirmPublishAll(false)}
              disabled={publishing}
              className="ios-btn ios-btn-secondary w-full sm:w-auto"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => executePublishList(computedList, sendEmailAfterPublish)}
              disabled={publishing}
              className="ios-btn ios-btn-navy w-full sm:w-auto"
            >
              {publishing
                ? 'Memproses...'
                : sendEmailAfterPublish
                  ? 'Terbitkan & Kirim Email'
                  : 'Ya, Terbitkan Semua'}
            </button>
          </div>
        }
      >
        <div className="space-y-4 text-sm text-[#334E68]">
          <p>
            Akan menerbitkan <strong className="text-[#0F2544]">{computedList.length} raport</strong>. Pesan rekan diacak tanpa menampilkan nama penilai.
          </p>

          {unfilledMandatory.length > 0 && (
            <div className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs sm:text-sm text-[#991B1B] space-y-2">
              <p className="font-bold">
                Pertemuan wajib belum diisi ({unfilledMandatory.length} sel, selain dikecualikan/sebelum bergabung):
              </p>
              <ul className="list-disc pl-5 space-y-0.5 max-h-40 overflow-y-auto text-xs">
                {unfilledMandatory.slice(0, 50).map((item) => {
                  const miss: string[] = [];
                  if (item.missingAttendance) miss.push('Kehadiran');
                  if (item.missingActiveness) miss.push('Keaktifan');
                  return (
                    <li key={`${item.meetingId}-${item.memberId}`}>
                      <strong>{item.memberName}</strong> · {item.meetingName} — {miss.join(' & ')}
                    </li>
                  );
                })}
                {unfilledMandatory.length > 50 && (
                  <li className="font-semibold">...dan {unfilledMandatory.length - 50} sel lainnya.</li>
                )}
              </ul>
              <p className="text-xs">Jika tetap diterbitkan, nilai kosong tersebut dihitung 0.</p>
            </div>
          )}

          {incompleteMembers.length > 0 && (
            <div className="p-3.5 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-xs sm:text-sm text-[#92400E] space-y-2">
              <p className="font-bold">
                Anggota terdampak komponen kosong ({incompleteMembers.length}) — Mode:{' '}
                {currentMissingMode === 'divide_3' ? 'Komponen kosong dihitung 0' : 'Dibagi sesuai yang terisi'}
              </p>
              <p className="text-xs">
                {currentMissingMode === 'divide_3'
                  ? 'Komponen kosong dihitung 0 memakai bobot asli (tidak dibagi ulang).'
                  : 'Komponen kosong dilewati dan bobot dibagi sesuai komponen yang terisi.'}
              </p>
              <ul className="list-disc pl-5 space-y-0.5 max-h-40 overflow-y-auto text-xs">
                {incompleteMembers.slice(0, 50).map((c) => (
                  <li key={c.member.id}>
                    <strong>{c.member.name}</strong> — kosong: {c.missingComponents.join(', ')} (Skor:{' '}
                    {c.finalScore !== null ? formatRaportScore(c.finalScore) : 'Belum Ada Nilai'})
                  </li>
                ))}
                {incompleteMembers.length > 50 && (
                  <li className="font-semibold">...dan {incompleteMembers.length - 50} anggota lainnya.</li>
                )}
              </ul>
            </div>
          )}

          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#ECFDF9] border border-[#99F6E4] cursor-pointer text-xs text-[#0B6B63]">
            <input
              type="checkbox"
              checked={sendEmailAfterPublish}
              onChange={(e) => setSendEmailAfterPublish(e.target.checked)}
              className="mt-0.5 rounded accent-[#0D9488]"
            />
            <span>
              <strong className="block">Kirim email pemberitahuan setelah terbit</strong>
              Mengirim notifikasi raport ke anggota melalui akun Gmail Anda (maks.{' '}
              {MAX_EMAILS_PER_RUN} anggota per klik; sisanya bisa dilanjutkan lewat tombol Kirim Email).
            </span>
          </label>
        </div>
      </Modal>

      {/* Email Template Customizer Modal */}
      <Modal
        open={emailTemplateOpen}
        onClose={() => setEmailTemplateOpen(false)}
        title="Template & Tulisan Email"
        subtitle="Sesuaikan gaya visual dan teks email pemberitahuan raport terbit maupun kode akses."
        size="4xl"
        zIndex={9994}
      >
        {emailTemplateOpen && (
          <Suspense
            fallback={
              <div className="p-6 text-center text-sm text-[var(--theme-ink-muted)]">
                Memuat editor template email…
              </div>
            }
          >
            <AdminEmailTemplateEditor
              settings={emailSettings}
              sampleMember={
                computedList[0]?.member ?? {
                  id: 'preview',
                  code: '7K3M-9P2X-4W8Q',
                  codeHash: '',
                  name: 'Nadia Pramudita',
                  role: 'Executive Director',
                  department: 'Board of Directors',
                  division: 'Executive',
                  email: 'nadia@ifl.org',
                  active: true,
                }
              }
              periodName={period.name}
              deadline={period.deadline}
              portalUrl={portalUrl}
              initialKind="raport"
              onSaved={setEmailSettings}
              onNotify={onNotify}
            />
          </Suspense>
        )}
      </Modal>

      {/* Single Raport Email Preview Modal */}
      <Modal
        open={Boolean(previewEmailTarget)}
        onClose={() => setPreviewEmailTarget(null)}
        title="Pratinjau Email Raport Terbit"
        subtitle={
          previewEmailTarget
            ? `Subjek: ${
                buildRaportPublishedEmail({
                  member: previewEmailTarget.member,
                  snapshot: publishedMap[previewEmailTarget.member.id] ?? {
                    version: 1,
                    finalScore: previewEmailTarget.finalScore,
                    grade: previewEmailTarget.grade,
                    periodName: period.name,
                  },
                  portalUrl: portalUrl.trim() || DEFAULT_PORTAL_URL,
                  periodName: period.name,
                  emailSettings,
                }).subject
              }`
            : undefined
        }
        size="2xl"
        zIndex={9998}
        noBodyPadding
        bodyClassName="bg-[#EEF2F7] p-3"
      >
        {previewEmailTarget && (
          <iframe
            title="Pratinjau Email Raport"
            sandbox=""
            srcDoc={
              buildRaportPublishedEmail({
                member: previewEmailTarget.member,
                snapshot: publishedMap[previewEmailTarget.member.id] ?? {
                  version: 1,
                  finalScore: previewEmailTarget.finalScore,
                  grade: previewEmailTarget.grade,
                  periodName: period.name,
                },
                portalUrl: portalUrl.trim() || DEFAULT_PORTAL_URL,
                periodName: period.name,
                emailSettings,
              }).htmlBody
            }
            className="w-full h-[560px] rounded-xl bg-white border border-[#DCE3EC] block"
          />
        )}
      </Modal>

      {/* Confirm Single Raport Email */}
      <Modal
        open={Boolean(singleEmailTarget)}
        onClose={() => {
          if (!sendingEmailId) setSingleEmailTarget(null);
        }}
        title="Kirim Email Pemberitahuan Raport?"
        size="md"
        zIndex={9996}
        busy={Boolean(sendingEmailId)}
        footer={
          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <button
              type="button"
              disabled={!singleEmailTarget}
              onClick={() => singleEmailTarget && setPreviewEmailTarget(singleEmailTarget)}
              className="ios-btn ios-btn-secondary w-full sm:w-auto inline-flex items-center justify-center gap-1.5"
            >
              <Eye className="w-4 h-4" />
              <span>Pratinjau</span>
            </button>
            <div className="flex flex-col-reverse sm:flex-row gap-2">
              <button
                type="button"
                disabled={Boolean(sendingEmailId)}
                onClick={() => setSingleEmailTarget(null)}
                className="ios-btn ios-btn-secondary w-full sm:w-auto"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={Boolean(sendingEmailId)}
                onClick={handleConfirmSingleRaportEmail}
                className="ios-btn ios-btn-navy w-full sm:w-auto"
              >
                {sendingEmailId ? 'Mengirim...' : 'Ya, Kirim Email'}
              </button>
            </div>
          </div>
        }
      >
        {singleEmailTarget && (
          <div className="space-y-3 text-sm text-[#334E68]">
            <p>
              Kirim pemberitahuan raport terbit milik{' '}
              <strong className="text-[#0F2544]">{singleEmailTarget.member.name}</strong> ke alamat{' '}
              <strong className="font-mono text-xs text-[#0F2544]">
                {singleEmailTarget.member.email || '(kosong)'}
              </strong>{' '}
              melalui akun Gmail Anda.
            </p>
            <div>
              <label className="block text-xs font-semibold text-[#334E68] mb-1">
                Tautan Portal pada Email
              </label>
              <input
                type="url"
                value={portalUrl}
                onChange={(e) => setPortalUrl(e.target.value)}
                className="w-full min-h-[38px] px-3 rounded-xl border border-[#CBD5E1] bg-white text-xs font-mono text-[#0F2544]"
              />
            </div>
          </div>
        )}
      </Modal>

      {/* Confirm Bulk Raport Email */}
      <ConfirmModal
        open={confirmBulkEmail}
        title="Kirim Email Raport ke Anggota Belum Terkirim?"
        description={`Akan memproses ${Math.min(unsentPublishedTargets.length, MAX_EMAILS_PER_RUN)} anggota yang raportnya sudah terbit dan belum berstatus "Email terkirim" (maks. ${MAX_EMAILS_PER_RUN} per klik) melalui akun Gmail Anda. Anggota dengan email kosong/tidak valid ditandai "tidak terkirim". Tautan: ${portalUrl.trim() || DEFAULT_PORTAL_URL}`}
        confirmLabel="Ya, Kirim Email"
        loading={bulkEmailSending}
        onConfirm={handleConfirmBulkRaportEmail}
        onCancel={() => {
          if (!bulkEmailSending) setConfirmBulkEmail(false);
        }}
      />

      {/* Layered Confirmation: Batal Terbitkan Semua Raport */}
      <Modal
        open={unpublishAllOpen}
        onClose={() => {
          if (!unpublishAllRunning) setUnpublishAllOpen(false);
        }}
        title={
          unpublishAllStep === 1
            ? 'Batal Terbitkan Semua Raport?'
            : unpublishAllStep === 2
              ? 'Konfirmasi Terakhir Pembatalan Terbit'
              : unpublishAllRunning
                ? 'Menarik Raport Terbit...'
                : unpublishAllFailures.length > 0 || unpublishAllRankingError
                  ? 'Sebagian Gagal Ditarik'
                  : 'Selesai Ditarik'
        }
        size="lg"
        zIndex={9996}
        busy={unpublishAllRunning}
        footer={
          unpublishAllStep === 1 ? (
            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setUnpublishAllOpen(false)}
                className="ios-btn ios-btn-secondary w-full sm:w-auto"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  setUnpublishAllPhrase('');
                  setUnpublishAllStep(2);
                }}
                disabled={publishedTargetsForUnpublish.length === 0}
                className="ios-btn bg-[#B91C1C] hover:bg-[#991B1B] text-white w-full sm:w-auto"
              >
                Lanjutkan
              </button>
            </div>
          ) : unpublishAllStep === 2 ? (
            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setUnpublishAllStep(1)}
                className="ios-btn ios-btn-secondary w-full sm:w-auto"
              >
                Kembali
              </button>
              <button
                type="button"
                onClick={() => void executeUnpublishAll(publishedTargetsForUnpublish, false)}
                disabled={
                  unpublishAllPhrase.trim() !== 'BATALKAN SEMUA' || !isGoogleAdminSignedIn
                }
                className="ios-btn bg-[#B91C1C] hover:bg-[#991B1B] text-white w-full sm:w-auto disabled:opacity-45"
              >
                Ya, Batalkan Terbit Semua
              </button>
            </div>
          ) : (
            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
              {(unpublishAllFailures.length > 0 || unpublishAllRankingError) &&
                !unpublishAllRunning && (
                  <button
                    type="button"
                    onClick={() =>
                      void executeUnpublishAll(
                        unpublishAllFailures.map(({ memberId, memberName, codeHash }) => ({
                          memberId,
                          memberName,
                          codeHash,
                        })),
                        true
                      )
                    }
                    className="ios-btn bg-[#B91C1C] hover:bg-[#991B1B] text-white w-full sm:w-auto"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>Ulangi ({unpublishAllFailures.length || 1})</span>
                  </button>
                )}
              <button
                type="button"
                disabled={unpublishAllRunning}
                onClick={() => setUnpublishAllOpen(false)}
                className="ios-btn ios-btn-secondary w-full sm:w-auto"
              >
                Tutup
              </button>
            </div>
          )
        }
      >
        {unpublishAllStep === 1 && (
          <div className="space-y-4 text-sm text-[#334E68]">
            <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] space-y-2">
              <p className="font-bold">
                Sebanyak {publishedTargetsForUnpublish.length} raport terbit pada periode &ldquo;{period.name}&rdquo; akan ditarik kembali ke status Draf.
              </p>
              <p className="text-xs sm:text-sm">
                <strong>Peringkat yang sudah diterbitkan juga akan ikut ditarik</strong> sehingga anggota melihat status &ldquo;Peringkat belum terbit&rdquo; sampai diterbitkan ulang.
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-[#ECFDF9] border border-[#99F6E4] text-xs sm:text-sm text-[#0B6B63]">
              <strong>Hanya menarik terbitan.</strong> Nilai, input KPI, kehadiran pertemuan/event, dan jawaban penilaian rekan <strong>tidak dihapus</strong> sehingga Anda bisa menerbitkannya kembali kapan saja.
            </div>
          </div>
        )}

        {unpublishAllStep === 2 && (
          <div className="space-y-4 text-sm text-[#334E68]">
            <p>
              Ketik ulang kalimat{' '}
              <strong className="font-mono text-[#991B1B] bg-[#FEF2F2] px-1.5 py-0.5 rounded">
                BATALKAN SEMUA
              </strong>{' '}
              untuk membatalkan terbit{' '}
              <strong>{publishedTargetsForUnpublish.length} raport</strong> dan menarik peringkat terbit.
            </p>
            <input
              type="text"
              autoFocus
              value={unpublishAllPhrase}
              onChange={(e) => setUnpublishAllPhrase(e.target.value)}
              placeholder="BATALKAN SEMUA"
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white font-mono text-sm text-[#0F2544] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/30"
            />
          </div>
        )}

        {unpublishAllStep === 3 && (
          <div className="space-y-4 text-sm text-[#334E68]">
            {unpublishAllProgress && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-[#0F2544]">
                  <span>
                    {unpublishAllRunning
                      ? `Menarik: ${unpublishAllProgress.currentName || '...'}`
                      : 'Progres selesai'}
                  </span>
                  <span className="tabular-nums">
                    {unpublishAllProgress.done}/{unpublishAllProgress.total}
                  </span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-[#E2E8F0] overflow-hidden">
                  <div
                    className="h-full bg-[#0B6B63] transition-all duration-200"
                    style={{
                      width: `${
                        unpublishAllProgress.total > 0
                          ? Math.round(
                              (unpublishAllProgress.done / unpublishAllProgress.total) * 100
                            )
                          : 100
                      }%`,
                    }}
                  />
                </div>
              </div>
            )}

            <div className="text-xs sm:text-sm space-y-1">
              <p>
                Raport berhasil ditarik:{' '}
                <strong className="text-[#0B6B63]">{unpublishAllSucceededCount}</strong>
              </p>
              <p>
                Status peringkat terbit:{' '}
                {unpublishAllRankingWithdrawn ? (
                  <strong className="text-[#0B6B63]">Ikut ditarik</strong>
                ) : unpublishAllRankingError ? (
                  <strong className="text-[#991B1B]">Gagal ditarik ({unpublishAllRankingError})</strong>
                ) : (
                  <span className="text-[#52637A]">Sedang diproses...</span>
                )}
              </p>
            </div>

            {unpublishAllFailures.length > 0 && (
              <div className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] space-y-2">
                <p className="text-xs sm:text-sm font-bold text-[#991B1B]">
                  Gagal membatalkan terbit ({unpublishAllFailures.length} anggota):
                </p>
                <ul className="max-h-48 overflow-y-auto divide-y divide-[#FECACA]/70 text-xs text-[#991B1B]">
                  {unpublishAllFailures.map((f) => (
                    <li key={f.codeHash} className="py-1.5 flex items-start justify-between gap-2">
                      <span className="font-semibold">{f.memberName}</span>
                      <span className="text-[#991B1B] text-right">{f.reason}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
