import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Download,
  Eye,
  Image as ImageIcon,
  KeyRound,
  Mail,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Shield,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  DEFAULT_PORTAL_URL,
  DEFAULT_QUESTION_ITEMS,
  isPrimaryAdminEmail,
  PRIMARY_ADMIN_EMAILS,
} from '../../lib/constants';
import {
  clearCachedGmailToken,
  connectGmailWithPopup,
  getCachedGmailToken,
} from '../../lib/adminAuth';
import { formatReadableError } from '../../lib/firebase';
import {
  clearBulkCheckpoint,
  readBulkCheckpoint,
  saveBulkCheckpoint,
  type BulkJobFailure,
  type BulkJobProgress,
  type RegenAllPlanItem,
} from '../../lib/bulkJobState';
import {
  addAdminUser,
  cleanupLegacyFiveDigitData,
  clearMemberRatersCache,
  createPeriod,
  createRegenAllPlan,
  deleteSingleMember,
  deleteSinglePeriodCompletely,
  getDeleteAllStats,
  getDeletePeriodStats,
  listAdminUsers,
  regenerateAllMemberCodes,
  regenerateSingleMemberCode,
  removeAdminUser,
  resetEverythingToZero,
  saveEmailLog,
  syncRaterStatusesForPeriod,
  updatePeriodSettings,
} from '../../lib/firestoreService';
import {
  downloadAllDataBackupJson,
  downloadPeriodBackupJson,
} from '../../lib/backupExport';
import {
  cloneDefaultEmailSettings,
  fetchEmailSettings,
  type EmailSettingsDoc,
} from '../../lib/emailConfig';
import {
  buildInvitationEmail,
  GmailAuthExpiredError,
  isValidRecipientEmail,
  MAX_EMAILS_PER_RUN,
  sendInvitationViaGmail,
} from '../../lib/gmailService';
const AdminEmailTemplateEditor = lazy(() =>
  import('./AdminEmailTemplateEditor').then((m) => ({
    default: m.AdminEmailTemplateEditor,
  })),
);
import { useBranding } from '../../lib/BrandingContext';
import {
  loadAllPublishedRaports,
  saveAppBranding,
  syncBrandingToPublishedRaports,
} from '../../lib/raportService';
import {
  compressLogoFileToDataUrl,
  DEFAULT_BRANDING,
  DEFAULT_LOGO_CONFIG,
  resolveLogoDisplayConfig,
} from '../../lib/raportUtils';
import type {
  AdminDashboardData,
  AdminMember,
  AdminUser,
  EmailLog,
  LogoBg,
  LogoFit,
  LogoPdfAlign,
  LogoShape,
  QuestionItem,
  QuestionType,
} from '../../lib/types';
import {
  DEFAULT_RATER_WA_TEMPLATE,
  downloadCsvFile,
  getPeriodQuestionItems,
  isPeriodClosedNow,
} from '../../lib/utils';
import { BrandLogo } from '../BrandLogo';
import { ConfirmModal } from '../ConfirmModal';
import { DangerDeleteModal } from '../DangerDeleteModal';
import { Modal } from '../Modal';
import { TermRaportPicker } from './TermRaportPicker';

export type AdminSettingsGroup =
  | 'all'
  | 'email'
  | 'email_template'
  | 'period'
  | 'peer_questions'
  | 'peer_status'
  | 'peer_raters'
  | 'logo'
  | 'admin'
  | 'danger';

interface AdminSettingsTabProps {
  data: AdminDashboardData;
  currentAdminEmail: string;
  totalPeriodsCount: number;
  initialGroup?: AdminSettingsGroup;
  hideGroupBar?: boolean;
  onRefresh: () => Promise<void>;
  onPatchData?: (updater: (prev: AdminDashboardData) => AdminDashboardData) => void;
  onSwitchPeriod: (periodId: string) => Promise<void>;
  onResetAllDone: () => Promise<void>;
  onPeriodDeleted: (deletedPeriodId: string) => Promise<void>;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const MAX_QUESTIONS = 40;

export function AdminSettingsTab({
  data,
  currentAdminEmail,
  totalPeriodsCount,
  initialGroup = 'all',
  hideGroupBar = false,
  onRefresh,
  onPatchData,
  onSwitchPeriod,
  onResetAllDone,
  onPeriodDeleted,
  onNotify,
}: AdminSettingsTabProps) {
  const { period, members, assignments, responses, emailLogs } = data;
  const isPrimary = isPrimaryAdminEmail(currentAdminEmail);

  // Legacy 5-digit leftover cleanup state
  const [cleanupBusy, setCleanupBusy] = useState(false);
  const [cleanupSummary, setCleanupSummary] = useState<string | null>(null);

  // Sample @ifl.local members cleanup state
  const [confirmDeleteSamples, setConfirmDeleteSamples] = useState(false);
  const [deletingSamples, setDeletingSamples] = useState(false);
  const [sampleCleanupSummary, setSampleCleanupSummary] = useState<string | null>(null);

  const sampleMembersInPeriod = useMemo(
    () =>
      members.filter((m) => (m.email || '').trim().toLowerCase().endsWith('@ifl.local')),
    [members]
  );

  const handleConfirmDeleteSampleMembers = async () => {
    const targets = [...sampleMembersInPeriod];
    if (targets.length === 0) {
      setConfirmDeleteSamples(false);
      return;
    }
    setDeletingSamples(true);
    let remainingMembers = [...members];
    let remainingAssignments = [...assignments];
    let remainingResponses = [...responses];
    const deletedNames: string[] = [];
    const failedNames: string[] = [];

    for (const target of targets) {
      try {
        await deleteSingleMember({
          periodId: period.id,
          targetMember: target,
          allMembers: remainingMembers,
          allAssignments: remainingAssignments,
          allResponses: remainingResponses,
        });
        deletedNames.push(target.name);
        const affectedIds = new Set(
          remainingAssignments
            .filter((a) => a.evaluatorId === target.id || a.evaluateeId === target.id)
            .map((a) => a.id)
        );
        remainingMembers = remainingMembers.filter((m) => m.id !== target.id);
        remainingAssignments = remainingAssignments.filter((a) => !affectedIds.has(a.id));
        remainingResponses = remainingResponses.filter((r) => !affectedIds.has(r.assignmentId));
      } catch {
        failedNames.push(target.name);
      }
    }

    setDeletingSamples(false);
    setConfirmDeleteSamples(false);
    await onRefresh();

    if (failedNames.length === 0) {
      const msg = `${deletedNames.length} anggota data contoh (@ifl.local) berhasil dihapus: ${deletedNames.join(', ')}. Data lain tidak tersentuh.`;
      setSampleCleanupSummary(msg);
      onNotify('success', msg);
    } else {
      const msg = `${deletedNames.length} berhasil dihapus, ${failedNames.length} gagal: ${failedNames.join(', ')}.`;
      setSampleCleanupSummary(msg);
      onNotify('error', msg);
    }
  };

  // Period settings & custom questions form
  const [periodName, setPeriodName] = useState(period.name);
  const [isOpen, setIsOpen] = useState(period.isOpen);
  const [deadline, setDeadline] = useState(period.deadline);
  const [questionItems, setQuestionItems] = useState<QuestionItem[]>(() => getPeriodQuestionItems(period));
  const [allowMemberSeeRaters, setAllowMemberSeeRaters] = useState<boolean>(
    period.allowMemberSeeRaters !== false
  );
  const [raterReminderTemplate, setRaterReminderTemplate] = useState<string>(
    period.raterReminderTemplate?.trim() || DEFAULT_RATER_WA_TEMPLATE
  );
  const [savingRaterSettings, setSavingRaterSettings] = useState(false);
  const [syncingRaterStatus, setSyncingRaterStatus] = useState(false);
  const [savingPeriod, setSavingPeriod] = useState(false);

  // Code management
  const [confirmRegenAll, setConfirmRegenAll] = useState(false);
  const [regenLoading, setRegenLoading] = useState(false);
  const [regenTarget, setRegenTarget] = useState<AdminMember | null>(null);
  const [regenProgress, setRegenProgress] = useState<BulkJobProgress | null>(null);
  const [regenCheckpoint, setRegenCheckpoint] = useState<{
    plan: RegenAllPlanItem[];
    completedKeys: string[];
    failed: BulkJobFailure[];
  } | null>(() => {
    const saved = readBulkCheckpoint<RegenAllPlanItem[]>(period.id, 'regen_codes');
    if (saved && Array.isArray(saved.plan) && saved.plan.length > 0 && saved.completedKeys.length < saved.plan.length) {
      return { plan: saved.plan, completedKeys: saved.completedKeys, failed: saved.failed };
    }
    return null;
  });

  useEffect(() => {
    const saved = readBulkCheckpoint<RegenAllPlanItem[]>(period.id, 'regen_codes');
    if (saved && Array.isArray(saved.plan) && saved.plan.length > 0 && saved.completedKeys.length < saved.plan.length) {
      setRegenCheckpoint({ plan: saved.plan, completedKeys: saved.completedKeys, failed: saved.failed });
    } else {
      setRegenCheckpoint(null);
    }
  }, [period.id]);

  // Delete single period / Reset everything to 0
  const [confirmDeletePeriod, setConfirmDeletePeriod] = useState(false);
  const [deletingPeriod, setDeletingPeriod] = useState(false);
  const [confirmResetAll, setConfirmResetAll] = useState(false);
  const [resettingAll, setResettingAll] = useState(false);

  // Gmail sending state
  const [formUrl, setFormUrl] = useState(DEFAULT_PORTAL_URL);
  const [gmailConnected, setGmailConnected] = useState(() => Boolean(getCachedGmailToken()));
  const [connectingGmail, setConnectingGmail] = useState(false);
  const [previewMember, setPreviewMember] = useState<AdminMember | null>(null);
  const [singleSendTarget, setSingleSendTarget] = useState<AdminMember | null>(null);
  const [confirmBulkSend, setConfirmBulkSend] = useState(false);
  const [sendingEmailId, setSendingEmailId] = useState<string | null>(null);
  const [bulkSending, setBulkSending] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<string | null>(null);

  // New period creation
  const [newPeriodName, setNewPeriodName] = useState('');
  const [newPeriodDeadline, setNewPeriodDeadline] = useState('');
  const [cloneMembers, setCloneMembers] = useState(true);
  const [creatingPeriod, setCreatingPeriod] = useState(false);

  // Admin registry
  const [admins, setAdmins] = useState<AdminUser[]>([]);
  const [newAdminEmail, setNewAdminEmail] = useState('');

  // Branding (Logo IFL for entire app & PDF Cover/Header)
  const { branding: liveBranding, setBrandingLocal } = useBranding();
  const [logoDataUrl, setLogoDataUrl] = useState(DEFAULT_BRANDING.logoDataUrl);
  const [orgName, setOrgName] = useState(DEFAULT_BRANDING.organizationName);
  const [logoShape, setLogoShape] = useState<LogoShape>(DEFAULT_LOGO_CONFIG.shape);
  const [logoFit, setLogoFit] = useState<LogoFit>(DEFAULT_LOGO_CONFIG.fit);
  const [logoPadding, setLogoPadding] = useState<number>(DEFAULT_LOGO_CONFIG.padding);
  const [logoBg, setLogoBg] = useState<LogoBg>(DEFAULT_LOGO_CONFIG.bg);
  const [logoPdfSize, setLogoPdfSize] = useState<number>(DEFAULT_LOGO_CONFIG.pdfSize);
  const [logoPdfAlign, setLogoPdfAlign] = useState<LogoPdfAlign>(DEFAULT_LOGO_CONFIG.pdfAlign);
  const [logoShowInPdfHeader, setLogoShowInPdfHeader] = useState<boolean>(
    DEFAULT_LOGO_CONFIG.showInPdfHeader
  );
  const [savingBranding, setSavingBranding] = useState(false);
  const [syncingLogoToRaports, setSyncingLogoToRaports] = useState(false);
  const [emailSettings, setEmailSettings] = useState<EmailSettingsDoc>(() =>
    cloneDefaultEmailSettings()
  );
  const [settingsGroup, setSettingsGroup] = useState<AdminSettingsGroup>(initialGroup);

  useEffect(() => {
    setSettingsGroup(initialGroup);
  }, [initialGroup]);

  useEffect(() => {
    fetchEmailSettings()
      .then(setEmailSettings)
      .catch(() => {
        // Fallback cleanly to defaults
      });
  }, []);

  useEffect(() => {
    setPeriodName(period.name);
    setIsOpen(period.isOpen);
    setDeadline(period.deadline);
    setQuestionItems(getPeriodQuestionItems(period));
    setAllowMemberSeeRaters(period.allowMemberSeeRaters !== false);
    setRaterReminderTemplate(period.raterReminderTemplate?.trim() || DEFAULT_RATER_WA_TEMPLATE);
  }, [period]);

  useEffect(() => {
    const cfg = resolveLogoDisplayConfig(liveBranding);
    setLogoDataUrl(liveBranding.logoDataUrl || '');
    setOrgName(liveBranding.organizationName || DEFAULT_BRANDING.organizationName);
    setLogoShape(cfg.shape);
    setLogoFit(cfg.fit);
    setLogoPadding(cfg.padding);
    setLogoBg(cfg.bg);
    setLogoPdfSize(cfg.pdfSize);
    setLogoPdfAlign(cfg.pdfAlign);
    setLogoShowInPdfHeader(cfg.showInPdfHeader);
  }, [liveBranding]);

  useEffect(() => {
    if (!isPrimary) return;
    listAdminUsers()
      .then(setAdmins)
      .catch(() => {
        // Silent fallback
      });
  }, [isPrimary]);

  const draftBranding = useMemo(
    () => ({
      logoDataUrl,
      organizationName: orgName,
      logoShape,
      logoFit,
      logoPadding,
      logoBg,
      logoPdfSize,
      logoPdfAlign,
      logoShowInPdfHeader,
    }),
    [logoDataUrl, orgName, logoShape, logoFit, logoPadding, logoBg, logoPdfSize, logoPdfAlign, logoShowInPdfHeader]
  );

  const handleLogoFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressLogoFileToDataUrl(file);
      setLogoDataUrl(compressed);
      onNotify('success', 'Logo berhasil dimuat. Klik "Simpan & Sinkronkan Logo" untuk menerapkan ke seluruh web & PDF.');
    } catch (err) {
      onNotify('error', formatReadableError(err));
    }
  };

  const handleResetLogoStyle = () => {
    setLogoShape(DEFAULT_LOGO_CONFIG.shape);
    setLogoFit(DEFAULT_LOGO_CONFIG.fit);
    setLogoPadding(DEFAULT_LOGO_CONFIG.padding);
    setLogoBg(DEFAULT_LOGO_CONFIG.bg);
    setLogoPdfSize(DEFAULT_LOGO_CONFIG.pdfSize);
    setLogoPdfAlign(DEFAULT_LOGO_CONFIG.pdfAlign);
    setLogoShowInPdfHeader(DEFAULT_LOGO_CONFIG.showInPdfHeader);
  };

  const handleSaveBranding = async () => {
    setSavingBranding(true);
    try {
      const saved = await saveAppBranding(draftBranding);
      setBrandingLocal(saved);
      onNotify('success', 'Logo IFL dan pengaturannya tersimpan & langsung tersinkron ke seluruh aplikasi.');
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setSavingBranding(false);
    }
  };

  const handleSyncLogoToPublished = async () => {
    setSyncingLogoToRaports(true);
    try {
      const saved = await saveAppBranding(draftBranding);
      setBrandingLocal(saved);
      const published = await loadAllPublishedRaports(period.id);
      const count = await syncBrandingToPublishedRaports(period.id, saved, published);
      if (count === 0) {
        onNotify('success', 'Logo tersimpan. Belum ada raport terbit pada periode ini untuk disinkronkan.');
      } else {
        onNotify('success', `Logo & pengaturan PDF berhasil disinkronkan ke ${count} raport terbit di ${period.name}.`);
      }
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setSyncingLogoToRaports(false);
    }
  };

  const emailSummary = useMemo(() => {
    let sent = 0;
    let missing = 0;
    let failed = 0;
    let pending = 0;
    for (const m of members) {
      const status = emailLogs[m.id]?.status;
      if (status === 'sent') sent++;
      else if (status === 'tidak terkirim') missing++;
      else if (status === 'failed') failed++;
      else pending++;
    }
    return { sent, missing, failed, pending };
  }, [members, emailLogs]);

  const unsentCandidates = useMemo(
    () => members.filter((m) => emailLogs[m.id]?.status !== 'sent'),
    [members, emailLogs]
  );

  // Custom question editor handlers
  const handleAddQuestion = (type: QuestionType) => {
    if (questionItems.length >= MAX_QUESTIONS) {
      onNotify('error', `Maksimal ${MAX_QUESTIONS} butir pertanyaan per periode.`);
      return;
    }
    const id = `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    setQuestionItems((prev) => [
      ...prev,
      {
        id,
        text: '',
        type,
        required: true,
      },
    ]);
  };

  const handleUpdateQuestion = (index: number, patch: Partial<QuestionItem>) => {
    setQuestionItems((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  const handleMoveQuestion = (index: number, direction: -1 | 1) => {
    const nextIdx = index + direction;
    if (nextIdx < 0 || nextIdx >= questionItems.length) return;
    setQuestionItems((prev) => {
      const next = [...prev];
      const temp = next[index];
      next[index] = next[nextIdx];
      next[nextIdx] = temp;
      return next;
    });
  };

  const handleRemoveQuestion = (index: number) => {
    if (questionItems.length <= 1) {
      onNotify('error', 'Minimal harus ada 1 butir pertanyaan.');
      return;
    }
    setQuestionItems((prev) => prev.filter((_, i) => i !== index));
  };

  const handleResetDefaultQuestions = () => {
    setQuestionItems(DEFAULT_QUESTION_ITEMS.map((item) => ({ ...item })));
    onNotify('success', 'Daftar pertanyaan dikembalikan ke 12 butir skala CATME-B + 1 komentar terbuka. Klik Simpan Pengaturan untuk menerapkan.');
  };

  const ensureToken = async (): Promise<string | null> => {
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
    const token = await ensureToken();
    if (token) {
      onNotify('success', 'Gmail berhasil dihubungkan dan siap mengirim email kode unik.');
    }
  };

  const patchEmailLogLocal = (entry: EmailLog) => {
    if (!onPatchData) return;
    onPatchData((prev) => ({
      ...prev,
      emailLogs: { ...prev.emailLogs, [entry.memberId]: entry },
    }));
  };

  const handleConfirmSingleSend = async () => {
    const target = singleSendTarget;
    if (!target) return;
    const cleanUrl = formUrl.trim() || DEFAULT_PORTAL_URL;

    if (!isValidRecipientEmail(target.email)) {
      const errorMsg = 'Email belum diisi atau tidak valid';
      await saveEmailLog({
        periodId: period.id,
        memberId: target.id,
        status: 'tidak terkirim',
        sentTo: target.email,
        error: errorMsg,
      });
      setSingleSendTarget(null);
      if (onPatchData) {
        patchEmailLogLocal({
          memberId: target.id,
          status: 'tidak terkirim',
          sentTo: target.email,
          error: errorMsg,
        });
      } else {
        await onRefresh();
      }
      onNotify('error', `Email ${target.name} belum valid — ditandai "tidak terkirim" (kirim via WhatsApp).`);
      return;
    }

    const token = await ensureToken();
    if (!token) {
      setSingleSendTarget(null);
      return;
    }

    setSendingEmailId(target.id);
    try {
      await sendInvitationViaGmail({
        accessToken: token,
        member: target,
        formUrl: cleanUrl,
        periodName: period.name,
        emailSettings,
        deadline: period.deadline,
      });
      await saveEmailLog({
        periodId: period.id,
        memberId: target.id,
        status: 'sent',
        sentTo: target.email,
        error: '',
      });
      setSingleSendTarget(null);
      if (onPatchData) {
        patchEmailLogLocal({
          memberId: target.id,
          status: 'sent',
          sentTo: target.email,
          error: '',
        });
      } else {
        await onRefresh();
      }
      onNotify('success', `Email kode unik berhasil dikirim ke ${target.email}.`);
    } catch (err) {
      if (err instanceof GmailAuthExpiredError) {
        clearCachedGmailToken();
        setGmailConnected(false);
      }
      const msg = formatReadableError(err);
      await saveEmailLog({
        periodId: period.id,
        memberId: target.id,
        status: 'failed',
        sentTo: target.email,
        error: msg,
      });
      setSingleSendTarget(null);
      if (onPatchData) {
        patchEmailLogLocal({
          memberId: target.id,
          status: 'failed',
          sentTo: target.email,
          error: msg,
        });
      } else {
        await onRefresh();
      }
      onNotify('error', `Gagal mengirim ke ${target.email}: ${msg}`);
    } finally {
      setSendingEmailId(null);
    }
  };

  const handleConfirmBulkSend = async () => {
    const cleanUrl = formUrl.trim() || DEFAULT_PORTAL_URL;
    const targets = unsentCandidates.slice(0, MAX_EMAILS_PER_RUN);
    if (targets.length === 0) {
      setConfirmBulkSend(false);
      onNotify('success', 'Seluruh anggota sudah menerima email kode unik.');
      return;
    }

    const token = await ensureToken();
    if (!token) {
      setConfirmBulkSend(false);
      return;
    }

    setBulkSending(true);
    let terkirim = 0;
    let tidakTerkirim = 0;
    let gagal = 0;
    let authExpired = false;
    const patchedLogs: Record<string, EmailLog> = {};

    for (let i = 0; i < targets.length; i++) {
      const m = targets[i];
      setBulkProgress(`Mengirim ${i + 1} / ${targets.length} (${m.name})...`);

      if (!isValidRecipientEmail(m.email)) {
        const errorMsg = 'Email belum diisi atau tidak valid';
        await saveEmailLog({
          periodId: period.id,
          memberId: m.id,
          status: 'tidak terkirim',
          sentTo: m.email,
          error: errorMsg,
        });
        patchedLogs[m.id] = {
          memberId: m.id,
          status: 'tidak terkirim',
          sentTo: m.email,
          error: errorMsg,
        };
        tidakTerkirim++;
        continue;
      }

      try {
        await sendInvitationViaGmail({
          accessToken: token,
          member: m,
          formUrl: cleanUrl,
          periodName: period.name,
          emailSettings,
          deadline: period.deadline,
        });
        await saveEmailLog({
          periodId: period.id,
          memberId: m.id,
          status: 'sent',
          sentTo: m.email,
          error: '',
        });
        patchedLogs[m.id] = {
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
        await saveEmailLog({
          periodId: period.id,
          memberId: m.id,
          status: 'failed',
          sentTo: m.email,
          error: msg,
        });
        patchedLogs[m.id] = {
          memberId: m.id,
          status: 'failed',
          sentTo: m.email,
          error: msg,
        };
        gagal++;
      }
    }

    setBulkSending(false);
    setBulkProgress(null);
    setConfirmBulkSend(false);
    if (onPatchData) {
      if (Object.keys(patchedLogs).length > 0) {
        onPatchData((prev) => ({
          ...prev,
          emailLogs: { ...prev.emailLogs, ...patchedLogs },
        }));
      }
    } else {
      await onRefresh();
    }

    if (authExpired) {
      onNotify('error', `Sesi izin Gmail berakhir di tengah proses. Terkirim sementara: ${terkirim}. Silakan hubungkan Gmail lagi.`);
    } else {
      onNotify(
        gagal > 0 ? 'error' : 'success',
        `Proses selesai. Terkirim: ${terkirim} · Tidak terkirim (belum ada email): ${tidakTerkirim} · Gagal: ${gagal}`
      );
    }
  };

  const questionsLocked = responses.length > 0;

  const handleSavePeriod = async (e: FormEvent) => {
    e.preventDefault();
    if (!periodName.trim()) {
      onNotify('error', 'Nama periode wajib diisi.');
      return;
    }
    if (!questionsLocked) {
      if (questionItems.length === 0) {
        onNotify('error', 'Minimal harus ada 1 butir pertanyaan.');
        return;
      }
      if (questionItems.some((q) => q.text.trim().length < 3)) {
        onNotify('error', 'Setiap butir pertanyaan wajib diisi minimal 3 karakter.');
        return;
      }
    }
    setSavingPeriod(true);
    try {
      const cleanedItems = questionItems.map((q) => ({
        id: q.id,
        text: q.text.trim(),
        type: q.type,
        required: q.required,
      }));
      const localPatch = await updatePeriodSettings(period.id, {
        name: periodName,
        isOpen,
        deadline,
        ...(questionsLocked ? {} : { questionItems: cleanedItems }),
      });
      if (onPatchData) {
        onPatchData((prev) => ({ ...prev, period: { ...prev.period, ...localPatch } }));
      } else {
        await onRefresh();
      }
      onNotify(
        'success',
        questionsLocked
          ? 'Nama, status, dan tenggat periode disimpan (pertanyaan tetap dikunci karena sudah ada jawaban).'
          : 'Pengaturan periode, tenggat, dan pertanyaan custom berhasil disimpan.'
      );
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setSavingPeriod(false);
    }
  };

  const handleSaveRaterSettings = async () => {
    setSavingRaterSettings(true);
    try {
      const localPatch = await updatePeriodSettings(period.id, {
        allowMemberSeeRaters,
        raterReminderTemplate: raterReminderTemplate.trim() || DEFAULT_RATER_WA_TEMPLATE,
      });
      if (onPatchData) {
        onPatchData((prev) => ({ ...prev, period: { ...prev.period, ...localPatch } }));
      } else {
        await onRefresh();
      }
      onNotify(
        'success',
        allowMemberSeeRaters
          ? 'Fitur "Penilaiku" diaktifkan untuk anggota.'
          : 'Fitur "Penilaiku" dinonaktifkan dan disembunyikan dari anggota.'
      );
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setSavingRaterSettings(false);
    }
  };

  const handleSyncRaterStatuses = async () => {
    setSyncingRaterStatus(true);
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
        `Sinkronisasi selesai: ${result.raterLists} daftar penilai & ${result.completedStatuses} status selesai diperbarui.`
      );
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setSyncingRaterStatus(false);
    }
  };

  const handleExportCodesCsv = () => {
    const headers = ['nama', 'email', 'kode', 'status_email'];
    const rows = members.map((m) => [m.name, m.email, m.code, emailLogs[m.id]?.status ?? 'belum']);
    downloadCsvFile(`RAHASIA-kode-${period.id}.csv`, headers, rows);
    onNotify('success', 'CSV mail merge (nama, email, kode, status_email) berhasil diunduh.');
  };

  const handleRegenAll = async (resume = false) => {
    setRegenLoading(true);
    try {
      const saved = resume ? regenCheckpoint : null;
      const plan =
        saved && saved.plan.length > 0
          ? saved.plan
          : await createRegenAllPlan(period.id, members);
      const skipKeys = saved ? new Set(saved.completedKeys) : new Set<string>();

      setRegenProgress({
        done: skipKeys.size,
        total: plan.length,
        succeeded: 0,
        skipped: skipKeys.size,
        failed: 0,
        phase: 'Mengganti kode akses',
      });

      const result = await regenerateAllMemberCodes({
        periodId: period.id,
        allMembers: members,
        allAssignments: assignments,
        allResponses: responses,
        plan,
        skipKeys,
        onProgress: (p) => setRegenProgress(p),
        onChunkDone: (completedKeys, failed) => {
          saveBulkCheckpoint<RegenAllPlanItem[]>({
            periodId: period.id,
            jobType: 'regen_codes',
            fingerprint: `${period.id}_${plan.length}`,
            total: plan.length,
            completedKeys,
            failed,
            plan,
          });
          setRegenCheckpoint({ plan, completedKeys, failed });
        },
      });
      clearMemberRatersCache();
      setConfirmRegenAll(false);
      if (onPatchData) {
        onPatchData((prev) => {
          const nextLogs = { ...prev.emailLogs };
          for (const key of result.completedKeys) {
            delete nextLogs[key];
          }
          return {
            ...prev,
            members: result.nextMembers,
            emailLogs: nextLogs,
          };
        });
      } else {
        await onRefresh();
      }
      if (result.failed.length > 0) {
        onNotify(
          'error',
          `${result.failed.length} anggota gagal diganti kodenya. Klik "Lanjutkan" untuk menyelesaikan sisa tanpa mengganti ulang yang sudah berhasil.`
        );
      } else {
        clearBulkCheckpoint(period.id, 'regen_codes');
        setRegenCheckpoint(null);
        const extraMoved =
          result.movedRaports > 0 ? ` (${result.movedRaports} raport terbit ikut dipindahkan)` : '';
        onNotify(
          'success',
          `Seluruh kode akses 12 karakter berhasil dibuat ulang${extraMoved} & status email direset.`
        );
      }
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setRegenLoading(false);
      setRegenProgress(null);
    }
  };

  const handleClearRegenCheckpoint = () => {
    clearBulkCheckpoint(period.id, 'regen_codes');
    setRegenCheckpoint(null);
    onNotify('success', 'Rencana lanjutan ganti kode dibersihkan.');
  };

  const handleCleanupLegacyCodes = async () => {
    setCleanupSummary(null);
    setCleanupBusy(true);
    try {
      const result = await cleanupLegacyFiveDigitData({
        periodId: period.id,
        allMembers: members,
        allAssignments: assignments,
        allResponses: responses,
      });
      clearMemberRatersCache();
      const upgradedCount = result.upgradedMembers.length;
      const msg =
        upgradedCount === 0 && result.deletedStaleDocs === 0
          ? 'Bersih: tidak ditemukan sisa kode 5 digit atau dokumen hash lama pada periode ini.'
          : [
              upgradedCount > 0
                ? `${upgradedCount} anggota berkode lama dipindahkan ke format XXXX-XXXX-XXXX (${result.upgradedMembers
                    .map((u) => u.name)
                    .join(', ')})${
                    result.movedRaports > 0 ? ` — ${result.movedRaports} raport terbit ikut dipindahkan` : ''
                  }.`
                : '',
              result.deletedStaleDocs > 0
                ? `${result.deletedStaleDocs} dokumen hash kode lama dihapus.`
                : '',
            ]
              .filter(Boolean)
              .join(' ');
      setCleanupSummary(msg);
      if (upgradedCount > 0) {
        if (onPatchData) {
          onPatchData((prev) => ({ ...prev, members: result.nextMembers }));
        } else {
          await onRefresh();
        }
      }
      onNotify('success', msg);
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setCleanupBusy(false);
    }
  };

  const handleRegenSingle = async (m: AdminMember) => {
    setRegenTarget(m);
    try {
      const updated = await regenerateSingleMemberCode({
        periodId: period.id,
        targetMember: m,
        allMembers: members,
        allAssignments: assignments,
        allResponses: responses,
      });
      clearMemberRatersCache();
      if (onPatchData) {
        onPatchData((prev) => {
          const nextEmailLogs = { ...prev.emailLogs };
          delete nextEmailLogs[m.id];
          return {
            ...prev,
            members: prev.members.map((item) => (item.id === updated.id ? updated : item)),
            emailLogs: nextEmailLogs,
          };
        });
      } else {
        await onRefresh();
      }
      onNotify('success', `Kode baru untuk ${m.name}: ${updated.code} (siap dikirim ulang).`);
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setRegenTarget(null);
    }
  };

  const handleConfirmDeletePeriod = async () => {
    setDeletingPeriod(true);
    try {
      await deleteSinglePeriodCompletely(period.id);
      setConfirmDeletePeriod(false);
      await onPeriodDeleted(period.id);
      onNotify('success', `Periode "${period.name}" beserta seluruh datanya berhasil dihapus.`);
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setDeletingPeriod(false);
    }
  };

  const handleConfirmResetAll = async () => {
    setResettingAll(true);
    try {
      await resetEverythingToZero();
      setConfirmResetAll(false);
      await onResetAllDone();
      onNotify('success', 'Seluruh data dan semua periode berhasil dihapus. Aplikasi kembali ke kondisi 0 data.');
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setResettingAll(false);
    }
  };

  const handleCreateNewPeriod = async (e: FormEvent) => {
    e.preventDefault();
    if (!newPeriodName.trim()) {
      onNotify('error', 'Masukkan nama periode baru.');
      return;
    }
    setCreatingPeriod(true);
    try {
      const created = await createPeriod({
        name: newPeriodName.trim(),
        deadline: newPeriodDeadline,
        isOpen: true,
        questionItems: questionItems.map((q) => ({
          id: q.id,
          text: q.text.trim() || 'Pertanyaan',
          type: q.type,
          required: q.required,
        })),
        setAsActive: true,
        cloneMembersFromPeriodId: cloneMembers && members.length > 0 ? period.id : undefined,
      });
      setNewPeriodName('');
      setNewPeriodDeadline('');
      await onSwitchPeriod(created.id);
      onNotify('success', `Periode baru "${created.name}" berhasil dibuat dan diaktifkan.`);
    } catch (err) {
      onNotify('error', formatReadableError(err));
    } finally {
      setCreatingPeriod(false);
    }
  };

  const handleAddAdmin = async (e: FormEvent) => {
    e.preventDefault();
    const clean = newAdminEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      onNotify('error', 'Format email Supervision & Recruitment (HRD) tidak valid.');
      return;
    }
    try {
      await addAdminUser(clean, currentAdminEmail);
      setNewAdminEmail('');
      setAdmins(await listAdminUsers());
      onNotify('success', `${clean} ditambahkan sebagai admin Supervision & Recruitment (HRD).`);
    } catch (err) {
      onNotify('error', formatReadableError(err));
    }
  };

  const handleRemoveAdmin = async (email: string) => {
    try {
      await removeAdminUser(email);
      setAdmins(await listAdminUsers());
      onNotify('success', `${email} dihapus dari daftar admin.`);
    } catch (err) {
      onNotify('error', formatReadableError(err));
    }
  };

  const previewEmail = useMemo(() => {
    if (!previewMember) return null;
    return buildInvitationEmail(
      previewMember,
      formUrl.trim() || DEFAULT_PORTAL_URL,
      period.name,
      emailSettings,
      period.deadline
    );
  }, [previewMember, formUrl, period.name, period.deadline, emailSettings]);

  const sampleForPreview: AdminMember = members[0] ?? {
    id: 'preview',
    code: '7K3M-9P2X-4W8Q',
    codeHash: '',
    name: 'Nadia Pramudita',
    role: 'Executive Director',
    department: 'Board of Directors',
    division: 'Executive',
    email: 'nadia@ifl.org',
    active: true,
  };

  const scaleCount = questionItems.filter((q) => q.type === 'scale').length;
  const textCount = questionItems.filter((q) => q.type === 'text').length;

  const closedNow = isPeriodClosedNow(period);

  return (
    <div className="space-y-5">
      {!hideGroupBar && (
        <>
          <div>
            <h2 className="text-[28px] font-bold text-[#0F2544] tracking-tight">Pengaturan</h2>
            <p className="mt-1 text-[16px] text-[#4A5D75]">
              Pilih kelompok di bawah agar lebih rapi dan cepat ditemukan.
            </p>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Kelompok pengaturan">
            {(
              [
                { key: 'all', label: 'Semua' },
                { key: 'period', label: 'Periode' },
                { key: 'peer_status', label: 'Status & Tenggat' },
                { key: 'peer_questions', label: 'Pertanyaan' },
                { key: 'peer_raters', label: 'Penilaiku' },
                { key: 'logo', label: 'Logo IFL' },
                { key: 'email', label: 'Kode & Email' },
                { key: 'email_template', label: 'Template Email' },
                { key: 'admin', label: 'Admin HRD' },
                { key: 'danger', label: 'Zona Berbahaya' },
              ] as const
            ).map((g) => (
              <button
                key={g.key}
                type="button"
                role="tab"
                aria-selected={settingsGroup === g.key}
                onClick={() => setSettingsGroup(g.key)}
                className={`min-h-[44px] px-4 rounded-full text-[14px] font-semibold whitespace-nowrap shrink-0 cursor-pointer press-scale transition-colors ${
                  settingsGroup === g.key
                    ? 'bg-[#0F2544] text-white shadow-sm'
                    : 'bg-white text-[#334E68] border border-[#0F2544]/10 hover:bg-[#F8FAFC]'
                }`}
              >
                {g.label}
              </button>
            ))}
          </div>
        </>
      )}

      {/* 1. Kode Akses & Kirim Email via Gmail */}
      <section className={`${settingsGroup === 'all' || settingsGroup === 'email' ? '' : 'hidden'} ios-card p-5 sm:p-6 space-y-5`}>
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="max-w-2xl">
            <h3 className="text-base font-bold text-[#0F2544] flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#0D9488]" />
              <span>Kode Akses (XXXX-XXXX-XXXX) &amp; Kirim Email (Gmail)</span>
            </h3>
            <p className="mt-1 text-xs sm:text-sm text-[#4A607A] leading-relaxed">
              Kirim undangan berisi kode akses acak 12 karakter langsung lewat akun Gmail Anda (satuan maupun
              kirim semua sekaligus, maks. {MAX_EMAILS_PER_RUN} per klik). Anggota tanpa email valid
              akan otomatis ditandai <em>tidak terkirim</em> agar bisa dikirim manual lewat WhatsApp.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {gmailConnected ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F766E] px-2.5 py-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Gmail Siap Mengirim</span>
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
          </div>
        </div>

        <div className="rounded-xl border border-[#DCE3EC] bg-[#F8FAFC] p-4 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-bold text-[#0F2544]">
                Pembersihan Sisa Kode 5 Digit Lama
              </h4>
              <p className="mt-0.5 text-xs text-[#4A607A] leading-relaxed">
                Satu-satunya format kode aktif adalah <span className="font-mono font-semibold">XXXX-XXXX-XXXX</span>.
                Tombol ini memeriksa dan menghapus sisa dokumen hash kode 5 digit tanpa menghapus anggota, jawaban, atau raport.
              </p>
            </div>
            <button
              type="button"
              disabled={cleanupBusy}
              onClick={handleCleanupLegacyCodes}
              className="min-h-[38px] px-3.5 rounded-xl border border-[#0F2544] bg-white hover:bg-[#F1F5F9] text-[#0F2544] text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-50"
            >
              {cleanupBusy ? 'Memeriksa...' : 'Periksa & Bersihkan Sisa Kode Lama'}
            </button>
          </div>
          {cleanupSummary && (
            <p className="text-xs font-medium text-[#0B6B63] pt-1 border-t border-[#DCE3EC]">
              {cleanupSummary}
            </p>
          )}
        </div>

        {/* Form URL & Template Preview Row */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4">
          <div className="lg:col-span-6">
            <label htmlFor="email-form-url" className="block text-xs font-semibold text-[#334E68] mb-1">
              Tautan Formulir pada Email (CTA)
            </label>
            <input
              id="email-form-url"
              type="url"
              value={formUrl}
              onChange={(e) => setFormUrl(e.target.value)}
              placeholder="https://..."
              className="w-full min-h-[40px] px-3 rounded-xl border border-[#CBD5E1] bg-white text-xs sm:text-sm font-mono text-[#0F2544]"
            />
          </div>
          <div className="lg:col-span-6 flex flex-wrap items-center gap-2 lg:justify-end">
            <button
              type="button"
              onClick={() => setSettingsGroup('email_template')}
              className="min-h-[40px] px-3.5 rounded-xl border border-[#0D9488] bg-[#ECFDF9] hover:bg-[#CCFBF1] text-xs font-semibold text-[#0B6B63] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>Atur Template &amp; Teks</span>
            </button>
            <button
              type="button"
              onClick={() => setPreviewMember(sampleForPreview)}
              className="min-h-[40px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F4F7FA] text-xs font-semibold text-[#0F2544] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Pratinjau Email</span>
            </button>
            <button
              type="button"
              disabled={bulkSending || unsentCandidates.length === 0 || members.length === 0}
              onClick={() => setConfirmBulkSend(true)}
              className="min-h-[40px] px-4 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {bulkSending
                  ? 'Mengirim...'
                  : `Kirim Semua (${Math.min(unsentCandidates.length, MAX_EMAILS_PER_RUN)})`}
              </span>
            </button>
          </div>
        </div>

        {/* Progress & Summary Row */}
        {bulkProgress && (
          <div className="p-3 rounded-xl bg-[#ECFDF9] border border-[#99F6E4] text-xs font-semibold text-[#0B6B63]">
            {bulkProgress}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#4A607A] tabular-nums">
            <span>
              Terkirim: <strong className="text-[#0F766E]">{emailSummary.sent}</strong>
            </span>
            <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
            <span>
              Belum dikirim: <strong className="text-[#0F2544]">{emailSummary.pending}</strong>
            </span>
            <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
            <span>
              Tidak terkirim: <strong className="text-[#B45309]">{emailSummary.missing}</strong>
            </span>
            <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
            <span>
              Gagal: <strong className="text-[#B91C1C]">{emailSummary.failed}</strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={members.length === 0}
              onClick={() => setConfirmRegenAll(true)}
              className="min-h-[38px] px-3 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#0F2544] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Buat Ulang Semua Kode</span>
            </button>
            <button
              type="button"
              disabled={members.length === 0}
              onClick={handleExportCodesCsv}
              className="min-h-[38px] px-3 rounded-xl bg-[#0F2544] hover:bg-[#17345D] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Ekspor CSV Mail Merge</span>
            </button>
          </div>
        </div>

        {(regenProgress || regenCheckpoint) && (
          <div className={`p-3.5 rounded-xl border text-xs space-y-2 ${regenCheckpoint?.failed.length ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]' : 'bg-[#F0FDFA] border-[#99F6E4] text-[#0F766E]'}`}>
            {regenProgress ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between font-semibold tabular-nums">
                  <span>{regenProgress.phase}...</span>
                  <span>{regenProgress.done}/{regenProgress.total}</span>
                </div>
                <div className="h-2 rounded-full bg-[#CCFBF1] overflow-hidden">
                  <div
                    className="h-full bg-[#0D9488] transition-all"
                    style={{ width: `${regenProgress.total > 0 ? Math.min(100, Math.round((regenProgress.done / regenProgress.total) * 100)) : 0}%` }}
                  />
                </div>
              </div>
            ) : regenCheckpoint ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">
                    Ganti kode massal belum selesai ({regenCheckpoint.completedKeys.length}/{regenCheckpoint.plan.length} selesai
                    {regenCheckpoint.failed.length > 0 ? `, ${regenCheckpoint.failed.length} gagal` : ''}).
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={regenLoading}
                      onClick={() => handleRegenAll(true)}
                      className="min-h-[32px] px-3 rounded-lg bg-[#0F2544] hover:bg-[#17345D] text-white font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Lanjutkan
                    </button>
                    <button
                      type="button"
                      disabled={regenLoading}
                      onClick={handleClearRegenCheckpoint}
                      className="min-h-[32px] px-3 rounded-lg border border-current/30 bg-white/80 font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Batalkan Sisa
                    </button>
                  </div>
                </div>
                {regenCheckpoint.failed.length > 0 && (
                  <ul className="max-h-28 overflow-y-auto list-disc pl-4 space-y-0.5">
                    {regenCheckpoint.failed.map((f) => (
                      <li key={f.id}>
                        <strong>{f.label}:</strong> {f.error}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : null}
          </div>
        )}

        {/* Members Table with 1-by-1 Send */}
        {members.length === 0 ? (
          <div className="p-6 text-center text-sm text-[#64748B] border border-dashed border-[#CBD5E1] rounded-xl">
            Belum ada anggota. Impor <span className="font-mono text-[13px]">anggota.csv</span> di menu <strong>Anggota</strong>.
          </div>
        ) : (
          <div className="max-h-96 overflow-auto border border-[#DCE3EC] rounded-xl">
            <table className="w-full text-left border-collapse text-sm">
              <thead className="bg-[#F8FAFC] border-b border-[#DCE3EC] text-xs font-semibold text-[#4A607A] sticky top-0 z-10">
                <tr>
                  <th className="py-2.5 px-4">Nama &amp; Email</th>
                  <th className="py-2.5 px-4">Kode</th>
                  <th className="py-2.5 px-4">Status Email</th>
                  <th className="py-2.5 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF2F7]">
                {members.map((m) => {
                  const log = emailLogs[m.id];
                  const status = log?.status;
                  return (
                    <tr key={m.id} className="hover:bg-[#F8FAFC]">
                      <td className="py-2.5 px-4">
                        <p className="font-medium text-[#0F2544]">{m.name}</p>
                        <p className="text-xs text-[#64748B]">{m.email || 'Belum ada email'}</p>
                      </td>
                      <td className="py-2.5 px-4 font-mono font-bold text-[#0F2544] tracking-widest tabular-nums whitespace-nowrap">
                        {m.code}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap text-xs">
                        {status === 'sent' ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-[#0F766E]">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Terkirim</span>
                          </span>
                        ) : status === 'tidak terkirim' ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-[#B45309]">
                            <AlertCircle className="w-3.5 h-3.5" />
                            <span>Tidak terkirim</span>
                          </span>
                        ) : status === 'failed' ? (
                          <span
                            className="inline-flex items-center gap-1 font-semibold text-[#B91C1C]"
                            title={log?.error}
                          >
                            <AlertCircle className="w-3.5 h-3.5" />
                            <span>Gagal</span>
                          </span>
                        ) : (
                          <span className="text-[#64748B]">Belum dikirim</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          disabled={bulkSending || sendingEmailId === m.id}
                          onClick={() => setSingleSendTarget(m)}
                          className="min-h-[30px] px-2.5 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <Send className="w-3 h-3" />
                          <span>{status === 'sent' ? 'Kirim Ulang' : 'Kirim'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={regenTarget?.id === m.id}
                          onClick={() => handleRegenSingle(m)}
                          className="min-h-[30px] px-2.5 rounded-lg border border-[#CBD5E1] text-xs font-medium text-[#334E68] hover:bg-[#F4F7FA] cursor-pointer disabled:opacity-50"
                        >
                          {regenTarget?.id === m.id ? 'Proses...' : 'Acak'}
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

      {/* 2. Pengaturan Periode, Tenggat & Editor Pertanyaan Custom */}
      <form
        onSubmit={handleSavePeriod}
        className={`${
          settingsGroup === 'all' ||
          settingsGroup === 'period' ||
          settingsGroup === 'peer_status' ||
          settingsGroup === 'peer_questions'
            ? ''
            : 'hidden'
        } ios-card p-5 sm:p-6 space-y-5`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[#0F2544]">
              {settingsGroup === 'peer_questions'
                ? 'Pertanyaan Peer Assessment'
                : settingsGroup === 'peer_status'
                  ? 'Status Pengisian & Tenggat Waktu (WIB)'
                  : 'Pengaturan Periode Aktif'}
            </h3>
            <p className="mt-0.5 text-xs text-[#64748B]">
              {settingsGroup === 'peer_questions'
                ? `${scaleCount} skala 1–5 · ${textCount} teks bebas (maks. ${MAX_QUESTIONS} butir).`
                : settingsGroup === 'peer_status'
                  ? closedNow
                    ? 'Status efektif saat ini: Sudah ditutup. Perpanjang tenggat atau buka kembali untuk menerima jawaban.'
                    : 'Status efektif saat ini: Dibuka. Pengisian terkunci otomatis pukul 23.59 WIB pada tanggal tenggat.'
                  : `${scaleCount} skala 1–5 · ${textCount} teks bebas (maks. ${MAX_QUESTIONS} butir).`}
            </p>
          </div>
          <button
            type="submit"
            disabled={savingPeriod}
            className="min-h-[40px] px-4 rounded-xl bg-[#0F2544] hover:bg-[#17345D] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
          >
            <Save className="w-4 h-4" />
            <span>{savingPeriod ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
          </button>
        </div>

        {(settingsGroup === 'all' || settingsGroup === 'period' || settingsGroup === 'peer_status') && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {(settingsGroup === 'all' || settingsGroup === 'period') && (
              <div>
                <label className="block text-xs font-semibold text-[#334E68] mb-1.5">Nama Periode</label>
                <TermRaportPicker value={periodName} onChange={setPeriodName} />
                <input
                  value={periodName}
                  onChange={(e) => setPeriodName(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-[#CBD5E1] text-sm"
                />
              </div>
            )}
            {(settingsGroup === 'all' || settingsGroup === 'peer_status' || settingsGroup === 'period') && (
              <div>
                <label className="block text-xs font-semibold text-[#334E68] mb-1.5">
                  Tenggat Waktu (opsional, 23.59 WIB)
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="date"
                    value={deadline}
                    onChange={(e) => setDeadline(e.target.value)}
                    className="flex-1 min-w-0 min-h-[42px] px-3 rounded-xl border border-[#CBD5E1] text-sm"
                  />
                  {deadline && (
                    <button
                      type="button"
                      onClick={() => setDeadline('')}
                      title="Hapus tenggat"
                      className="min-h-[42px] px-2.5 rounded-xl border border-[#CBD5E1] text-[#64748B] hover:text-[#B91C1C] hover:border-[#FECACA] cursor-pointer"
                      aria-label="Hapus tenggat"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
                <p className="mt-1 text-xs text-[#64748B]">
                  Kosong = tidak dikunci otomatis. Lewat 23.59 WIB otomatis menjadi &ldquo;Sudah ditutup&rdquo;.
                </p>
              </div>
            )}
            {(settingsGroup === 'all' || settingsGroup === 'peer_status' || settingsGroup === 'period') && (
              <div>
                <label className="block text-xs font-semibold text-[#334E68] mb-1.5">Status Pengisian</label>
                <select
                  value={isOpen ? 'open' : 'closed'}
                  onChange={(e) => setIsOpen(e.target.value === 'open')}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-[#CBD5E1] text-sm bg-white"
                >
                  <option value="open">Dibuka (anggota dapat mengirim)</option>
                  <option value="closed">Ditutup (hanya baca)</option>
                </select>
                {closedNow && (
                  <p className="mt-1 text-xs font-semibold text-[#92400E]">
                    Saat ini berstatus Sudah ditutup.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {/* Custom Questions Editor */}
        <div
          className={`${
            settingsGroup === 'all' || settingsGroup === 'peer_questions' ? '' : 'hidden'
          } pt-4 border-t border-[#EDF2F7] space-y-4`}
        >
          {questionsLocked && (
            <div className="rounded-[16px] bg-[#FFFBEB] border border-[#FDE68A] p-4 flex items-start gap-3 text-[15px] text-[#78350F]">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              <p>
                <strong>Pertanyaan dikunci.</strong> Periode ini sudah memiliki{' '}
                <strong className="tabular-nums">{responses.length}</strong> jawaban masuk, sehingga
                redaksi, urutan, penambahan, atau penghapusan pertanyaan tidak dapat diubah lagi.
                Buat periode baru bila ingin mengganti daftar pertanyaan.
              </p>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <h4 className="text-[16px] font-bold text-[#0F2544]">
              Daftar Pertanyaan ({questionItems.length})
            </h4>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={questionsLocked}
                onClick={() => handleAddQuestion('scale')}
                className="min-h-[38px] px-3 rounded-lg bg-[#ECFDF9] border border-[#99F6E4] hover:bg-[#CCFBF1] text-[#0B6B63] text-[13px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah Skala 1–5</span>
              </button>
              <button
                type="button"
                disabled={questionsLocked}
                onClick={() => handleAddQuestion('text')}
                className="min-h-[38px] px-3 rounded-lg bg-[#E8EEF6] border border-[#CBD5E1] hover:bg-[#DCE3EC] text-[#0F2544] text-[13px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah Teks Bebas</span>
              </button>
              <button
                type="button"
                disabled={questionsLocked}
                onClick={handleResetDefaultQuestions}
                className="min-h-[38px] px-3 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#334E68] text-[13px] font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Default CATME-B</span>
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            {questionItems.map((item, idx) => (
              <div
                key={item.id}
                className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#DCE3EC] space-y-2.5"
              >
                <div className="flex flex-col sm:flex-row sm:items-start gap-2.5">
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="w-7 h-7 rounded-lg bg-[#0F2544] text-white font-mono text-xs font-bold flex items-center justify-center tabular-nums">
                      {idx + 1}
                    </span>
                    <button
                      type="button"
                      disabled={questionsLocked || idx === 0}
                      onClick={() => handleMoveQuestion(idx, -1)}
                      className="w-7 h-7 rounded-lg border border-[#CBD5E1] bg-white text-[#334E68] hover:bg-[#F1F5F9] flex items-center justify-center cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                      aria-label={`Naikkan pertanyaan ${idx + 1}`}
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={questionsLocked || idx === questionItems.length - 1}
                      onClick={() => handleMoveQuestion(idx, 1)}
                      className="w-7 h-7 rounded-lg border border-[#CBD5E1] bg-white text-[#334E68] hover:bg-[#F1F5F9] flex items-center justify-center cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                      aria-label={`Turunkan pertanyaan ${idx + 1}`}
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <textarea
                    rows={item.type === 'text' ? 2 : 1}
                    disabled={questionsLocked}
                    value={item.text}
                    onChange={(e) => handleUpdateQuestion(idx, { text: e.target.value })}
                    placeholder="Tulis redaksi pertanyaan..."
                    className="flex-1 min-w-0 min-h-[38px] px-3 py-2 rounded-lg border border-[#CBD5E1] bg-white text-[15px] text-[#0F2544] focus:outline-none focus:border-[#0B6B63] disabled:bg-[#F1F5F9] disabled:text-[#334E68]"
                  />

                  <button
                    type="button"
                    disabled={questionsLocked || questionItems.length <= 1}
                    onClick={() => handleRemoveQuestion(idx)}
                    className="self-end sm:self-start w-8 h-8 rounded-lg border border-[#FECACA] bg-white hover:bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-35 disabled:cursor-not-allowed"
                    aria-label={`Hapus pertanyaan ${idx + 1}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-4 pl-0 sm:pl-[98px] text-[13px]">
                  <div className="flex items-center gap-2">
                    <span className="text-[#334E68] font-medium">Jenis:</span>
                    <select
                      disabled={questionsLocked}
                      value={item.type}
                      onChange={(e) =>
                        handleUpdateQuestion(idx, { type: e.target.value as QuestionType })
                      }
                      className="min-h-[32px] px-2 rounded-lg border border-[#CBD5E1] bg-white text-[13px] font-semibold text-[#0F2544] disabled:opacity-60"
                    >
                      <option value="scale">Skala 1–5</option>
                      <option value="text">Teks Bebas</option>
                    </select>
                  </div>

                  <label className="inline-flex items-center gap-1.5 text-[#0F2544] font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={questionsLocked}
                      checked={item.required}
                      onChange={(e) => handleUpdateQuestion(idx, { required: e.target.checked })}
                      className="rounded border-[#CBD5E1] text-[#0B6B63]"
                    />
                    <span>Wajib diisi</span>
                  </label>
                </div>
              </div>
            ))}
          </div>

          <p className="text-[13px] text-[#334E68] leading-relaxed">
            Pertanyaan hanya bisa diubah selama periode belum memiliki jawaban masuk agar perhitungan nilai tetap adil dan konsisten.
          </p>
        </div>
      </form>

      {/* 3. Buat Periode Baru tanpa menghapus data lama */}
      <form
        onSubmit={handleCreateNewPeriod}
        className={`${settingsGroup === 'all' || settingsGroup === 'period' ? '' : 'hidden'} ios-card p-5 sm:p-6 space-y-4`}
      >
        <div>
          <h3 className="text-base font-bold text-[#0F2544]">Buat Periode Baru</h3>
          <p className="mt-1 text-xs sm:text-sm text-[#4A607A]">
            Data periode sebelumnya tetap tersimpan utuh dan dapat dibuka kembali lewat pemilih periode di atas.
            Daftar pertanyaan saat ini akan otomatis disalin ke periode baru.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div>
            <label className="block text-xs font-semibold text-[#334E68] mb-1">Nama Periode Baru</label>
            <TermRaportPicker value={newPeriodName} onChange={setNewPeriodName} />
            <input
              required
              placeholder="Atau ketik nama sendiri"
              value={newPeriodName}
              onChange={(e) => setNewPeriodName(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl border border-[#CBD5E1] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#334E68] mb-1">Tenggat (opsional)</label>
            <input
              type="date"
              value={newPeriodDeadline}
              onChange={(e) => setNewPeriodDeadline(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl border border-[#CBD5E1] text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={creatingPeriod}
            className="min-h-[42px] px-4 rounded-xl bg-[#0F2544] hover:bg-[#17345D] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            <span>{creatingPeriod ? 'Membuat...' : 'Buat & Aktifkan'}</span>
          </button>
        </div>
        {members.length > 0 && (
          <label className="inline-flex items-center gap-2 text-xs text-[#4A607A] cursor-pointer">
            <input
              type="checkbox"
              checked={cloneMembers}
              onChange={(e) => setCloneMembers(e.target.checked)}
            />
            <span>Salin daftar anggota dan event Program/Projek dari {period.name} (kode akses baru dibuat acak)</span>
          </label>
        )}
      </form>

      {/* 3b. Fitur Penilaiku & Pengingat WhatsApp */}
      <section className={`${settingsGroup === 'all' || settingsGroup === 'peer_raters' ? '' : 'hidden'} ios-card p-5 sm:p-6 space-y-5`}>
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <h3 className="text-[17px] font-bold text-[#0F2544]">
              Fitur &ldquo;Penilaiku&rdquo; &amp; Pengingat WhatsApp
            </h3>
            <p className="mt-1 text-[14px] text-[#52637A] leading-relaxed">
              Anggota hanya melihat nama rekan penilai dan status sudah/belum menilai — tanpa nilai, komentar, peran, atau waktu pengisian.
            </p>
          </div>
          <button
            type="button"
            disabled={savingRaterSettings}
            onClick={handleSaveRaterSettings}
            className="ios-btn ios-btn-navy text-[14px] px-4 shrink-0"
          >
            <Save className="w-4 h-4" />
            <span>{savingRaterSettings ? 'Menyimpan...' : 'Simpan'}</span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-4 p-4 rounded-[18px] bg-white/75 border border-[#0F2544]/10">
          <div>
            <p className="text-[16px] font-semibold text-[#0F2544]">
              Tampilkan Penilaiku
            </p>
            <p className="text-[14px] text-[#334E68]">
              Bawaan menyala. Bila dimatikan, anggota melihat pemberitahuan bahwa fitur sedang dinonaktifkan Supervision &amp; Recruitment (HRD) dan data tidak dapat dibaca.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={allowMemberSeeRaters}
            aria-label="Tampilkan Penilaiku"
            data-checked={allowMemberSeeRaters ? 'true' : 'false'}
            onClick={() => setAllowMemberSeeRaters((v) => !v)}
            className="ios-switch"
          >
            <span className="ios-switch-thumb" />
          </button>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="rater-wa-template"
              className="text-[14px] font-semibold text-[#334E68]"
            >
              Templat Pesan Pengingat WhatsApp
            </label>
            <button
              type="button"
              onClick={() => setRaterReminderTemplate(DEFAULT_RATER_WA_TEMPLATE)}
              className="text-[13px] font-semibold text-[#0B6B63] hover:text-[#0F2544] cursor-pointer"
            >
              Reset templat bawaan
            </button>
          </div>
          <textarea
            id="rater-wa-template"
            rows={3}
            maxLength={600}
            value={raterReminderTemplate}
            onChange={(e) => setRaterReminderTemplate(e.target.value)}
            className="ios-input py-3 text-[15px]"
          />
          <p className="text-[13px] text-[#52637A]">
            Variabel tersedia: <code>{'{nama}'}</code>, <code>{'{namaku}'}</code>,{' '}
            <code>{'{periode}'}</code>, <code>{'{tenggat}'}</code>.
          </p>
        </div>

        <div className="pt-3 border-t border-[#0F2544]/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-[13px] text-[#52637A] leading-relaxed max-w-xl">
            Gunakan tombol di samping untuk mengisi ulang status selesai dari penilaian yang sudah masuk sebelumnya (termasuk bila baru menambahkan nomor WhatsApp).
          </p>
          <button
            type="button"
            disabled={syncingRaterStatus || members.length === 0}
            onClick={handleSyncRaterStatuses}
            className="ios-btn ios-btn-secondary text-[14px] px-4 shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${syncingRaterStatus ? 'animate-spin' : ''}`} />
            <span>{syncingRaterStatus ? 'Menyinkronkan...' : 'Sinkronkan status'}</span>
          </button>
        </div>
      </section>

      {/* 4. Pembersihan Data Contoh (@ifl.local), Hapus Periode Ini / Reset Semua Data ke 0 */}
      <section className={`${settingsGroup === 'all' || settingsGroup === 'danger' ? '' : 'hidden'} bg-[#FEF2F2] border border-[#FECACA] rounded-[24px] p-5 sm:p-6 space-y-4`}>
        <div className="space-y-3 pb-4 border-b border-[#FECACA]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-[#991B1B]">
                Pembersihan Data Contoh (<span className="font-mono">@ifl.local</span>)
              </h3>
              <p className="mt-1 text-xs text-[#991B1B] leading-relaxed">
                {sampleMembersInPeriod.length > 0
                  ? `Ditemukan ${sampleMembersInPeriod.length} anggota dengan email berakhiran @ifl.local pada periode ini. Data lain tidak akan disentuh.`
                  : 'Tidak ditemukan anggota data contoh (@ifl.local) pada periode ini.'}
              </p>
            </div>
            {sampleMembersInPeriod.length > 0 && (
              <button
                type="button"
                disabled={deletingSamples}
                onClick={() => setConfirmDeleteSamples(true)}
                className="min-h-[40px] px-4 rounded-xl border border-[#DC2626] bg-white hover:bg-[#FEE2E2] text-[#B91C1C] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-4 h-4" />
                <span>Hapus Data Contoh ({sampleMembersInPeriod.length})</span>
              </button>
            )}
          </div>

          {sampleMembersInPeriod.length > 0 && (
            <ul className="max-h-48 overflow-y-auto rounded-xl border border-[#FECACA] bg-white/85 divide-y divide-[#FEE2E2] text-xs">
              {sampleMembersInPeriod.map((m) => (
                <li
                  key={m.id}
                  className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <span className="font-semibold text-[#0F2544]">{m.name}</span>
                    <span className="text-[#52637A]"> · {m.role || '—'} · {m.department || '—'}</span>
                  </div>
                  <span className="font-mono text-[#991B1B]">{m.email}</span>
                </li>
              ))}
            </ul>
          )}

          {sampleCleanupSummary && (
            <p className="text-xs font-medium text-[#0B6B63]">
              {sampleCleanupSummary}
            </p>
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#FECACA]">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-[#991B1B]">Hapus Periode &ldquo;{period.name}&rdquo;</h3>
            <p className="mt-1 text-xs text-[#991B1B] leading-relaxed">
              Menghapus permanen periode ini beserta seluruh {members.length} anggota, {assignments.length} pembagian,
              kode akses, log email, dan {responses.length} jawabannya. Periode lain (jika ada) tetap aman.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setConfirmDeletePeriod(true)}
            className="min-h-[40px] px-4 rounded-xl border border-[#DC2626] bg-white hover:bg-[#FEE2E2] text-[#B91C1C] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            <span>Hapus Periode Ini</span>
          </button>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-[#991B1B]">Hapus Semua Data &amp; Semua Periode (0 Data)</h3>
            <p className="mt-1 text-xs text-[#991B1B] leading-relaxed">
              Menghapus permanen seluruh <strong>{totalPeriodsCount} periode</strong> termasuk nama periode,
              anggota, pembagian, kode akses, log email, jawaban, dan pengaturan aktif. Aplikasi benar-benar kembali ke 0 data.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setConfirmResetAll(true)}
            className="min-h-[42px] px-4 rounded-xl bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            <span>Hapus Semua (Mulai dari 0)</span>
          </button>
        </div>
      </section>

      {/* 4b. Logo IFL & Identitas (Tersinkron ke Seluruh Web, Favicon & PDF) */}
      <section className={`${settingsGroup === 'all' || settingsGroup === 'logo' ? '' : 'hidden'} ios-card p-5 sm:p-6 space-y-5`}>
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[#0F2544] flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-[#0D9488]" />
              <span>Logo IFL &amp; Identitas Organisasi</span>
            </h3>
            <p className="mt-0.5 text-xs text-[#64748B] leading-relaxed">
              Otomatis tersinkron ke halaman login, sidebar admin, header &amp; profil anggota,
              favicon browser, serta sampul dan header PDF Raport A4.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={syncingLogoToRaports || savingBranding}
              onClick={handleSyncLogoToPublished}
              className="min-h-[38px] px-3.5 rounded-xl border border-[#0D9488] bg-[#ECFDF9] hover:bg-[#CCFBF1] text-[#0B6B63] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingLogoToRaports ? 'animate-spin' : ''}`} />
              <span>{syncingLogoToRaports ? 'Menyinkronkan...' : 'Terapkan ke Raport Terbit'}</span>
            </button>
            <button
              type="button"
              disabled={savingBranding || syncingLogoToRaports}
              onClick={handleSaveBranding}
              className="min-h-[38px] px-4 rounded-xl bg-[#0F2544] hover:bg-[#17345D] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingBranding ? 'Menyimpan...' : 'Simpan & Sinkronkan Logo'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Controls */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 rounded-xl bg-[#F8FAFC] border border-[#DCE3EC]">
              <BrandLogo size="xl" brandingOverride={draftBranding} />
              <div className="flex-1 space-y-2.5">
                <div>
                  <label className="block text-xs font-semibold text-[#334E68] mb-1">
                    Nama Organisasi (Sampul PDF &amp; Profil)
                  </label>
                  <input
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    className="w-full min-h-[38px] px-3 rounded-lg border border-[#CBD5E1] bg-white text-sm"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="min-h-[34px] px-3 rounded-lg border border-[#0D9488] bg-[#ECFDF9] hover:bg-[#CCFBF1] text-[#0B6B63] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{logoDataUrl ? 'Ganti Logo' : 'Unggah Logo (PNG/JPG)'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={handleLogoFileChange}
                    />
                  </label>
                  {logoDataUrl && (
                    <button
                      type="button"
                      onClick={() => setLogoDataUrl('')}
                      className="min-h-[34px] px-3 rounded-lg border border-[#FECACA] bg-white text-[#B91C1C] hover:bg-[#FEF2F2] text-xs font-semibold cursor-pointer"
                    >
                      Hapus Logo
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleResetLogoStyle}
                    className="min-h-[34px] px-3 rounded-lg border border-[#CBD5E1] bg-white text-[#4A607A] hover:bg-[#F1F5F9] text-xs font-medium cursor-pointer"
                  >
                    Reset Gaya
                  </button>
                </div>
              </div>
            </div>

            {/* Adjustment sliders & segmented options */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between text-xs font-semibold text-[#334E68] mb-1.5">
                  <span>Ukuran di Sampul PDF</span>
                  <span className="font-mono text-[#0D9488]">{logoPdfSize} pt</span>
                </div>
                <input
                  type="range"
                  min={40}
                  max={120}
                  step={2}
                  value={logoPdfSize}
                  onChange={(e) => setLogoPdfSize(Number(e.target.value))}
                  className="w-full accent-[#0D9488]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs font-semibold text-[#334E68] mb-1.5">
                  <span>Padding Dalam Bingkai</span>
                  <span className="font-mono text-[#0D9488]">{logoPadding} px</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={16}
                  step={1}
                  value={logoPadding}
                  onChange={(e) => setLogoPadding(Number(e.target.value))}
                  className="w-full accent-[#0D9488]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334E68] mb-1.5">
                  Bentuk Bingkai Logo
                </label>
                <div className="flex gap-1 p-1 bg-[#E8EEF6] rounded-lg">
                  {(
                    [
                      { key: 'rounded', label: 'Membulat' },
                      { key: 'circle', label: 'Bulat' },
                      { key: 'square', label: 'Kotak' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setLogoShape(opt.key)}
                      className={`flex-1 min-h-[30px] rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                        logoShape === opt.key ? 'bg-white text-[#0F2544] shadow-sm' : 'text-[#4A607A]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334E68] mb-1.5">
                  Latar Bingkai Logo
                </label>
                <div className="flex gap-1 p-1 bg-[#E8EEF6] rounded-lg">
                  {(
                    [
                      { key: 'white', label: 'Putih' },
                      { key: 'transparent', label: 'Transparan' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setLogoBg(opt.key)}
                      className={`flex-1 min-h-[30px] rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                        logoBg === opt.key ? 'bg-white text-[#0F2544] shadow-sm' : 'text-[#4A607A]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334E68] mb-1.5">
                  Mode Fit Gambar
                </label>
                <div className="flex gap-1 p-1 bg-[#E8EEF6] rounded-lg">
                  {(
                    [
                      { key: 'contain', label: 'Utuh (Contain)' },
                      { key: 'cover', label: 'Penuh (Cover)' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setLogoFit(opt.key)}
                      className={`flex-1 min-h-[30px] rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                        logoFit === opt.key ? 'bg-white text-[#0F2544] shadow-sm' : 'text-[#4A607A]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334E68] mb-1.5">
                  Posisi di Sampul PDF
                </label>
                <div className="flex gap-1 p-1 bg-[#E8EEF6] rounded-lg">
                  {(
                    [
                      { key: 'left', label: 'Rata Kiri' },
                      { key: 'center', label: 'Tengah' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setLogoPdfAlign(opt.key)}
                      className={`flex-1 min-h-[30px] rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                        logoPdfAlign === opt.key ? 'bg-white text-[#0F2544] shadow-sm' : 'text-[#4A607A]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#0F2544] cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={logoShowInPdfHeader}
                onChange={(e) => setLogoShowInPdfHeader(e.target.checked)}
                className="rounded border-[#CBD5E1] text-[#0D9488]"
              />
              <span>Tampilkan logo mini di header setiap halaman isi PDF raport</span>
            </label>
          </div>

          {/* Live Preview */}
          <div className="lg:col-span-5 space-y-3">
            <p className="text-xs font-bold uppercase tracking-wider text-[#64748B]">
              Pratinjau Langsung
            </p>

            {/* Web Header Mini Previews */}
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-[#0F2544] px-3 py-2.5 flex items-center gap-2 text-white">
                <BrandLogo size="sm" inverted brandingOverride={draftBranding} />
                <span className="text-xs font-bold truncate">Sidebar</span>
              </div>
              <div className="rounded-xl bg-white border border-[#DCE3EC] px-3 py-2.5 flex items-center gap-2 text-[#0F2544]">
                <BrandLogo size="sm" brandingOverride={draftBranding} />
                <span className="text-xs font-bold truncate">Header Web</span>
              </div>
            </div>

            {/* PDF Cover Mini Preview */}
            <div className="rounded-xl border border-[#DCE3EC] overflow-hidden bg-white shadow-sm">
              <div
                className={`bg-[#0F2544] px-5 py-5 flex flex-col ${
                  logoPdfAlign === 'center' ? 'items-center text-center' : 'items-start text-left'
                }`}
              >
                <div className="mb-3">
                  <BrandLogo
                    inverted
                    brandingOverride={draftBranding}
                    pixelSize={Math.round(logoPdfSize * 0.65)}
                  />
                </div>
                <p className="text-xs font-bold uppercase tracking-widest text-[#5EEAD4]">
                  {orgName || 'Indonesian Future Leaders'}
                </p>
                <p className="text-lg font-bold text-white leading-tight mt-0.5">Raport Anggota</p>
                <p className="text-xs text-white/70 mt-0.5">Sampul PDF · {period.name}</p>
              </div>
              <div className="h-1.5 bg-[#0D9488]" />
              {/* Mini Content Page Header Preview */}
              <div className="px-4 py-2.5 bg-[#F8FAFC] flex items-center justify-between gap-2 text-xs text-[#4A607A]">
                <div className="flex items-center gap-1.5 min-w-0">
                  {logoShowInPdfHeader && (
                    <BrandLogo brandingOverride={draftBranding} pixelSize={14} />
                  )}
                  <span className="font-bold text-[#0F2544] truncate">
                    Raport Anggota IFL · {period.name}
                  </span>
                </div>
                <span className="shrink-0 text-[#64748B]">Header PDF</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Admin Emails (Primary admin only) */}
      <section className={`${settingsGroup === 'all' || settingsGroup === 'admin' ? '' : 'hidden'} ios-card p-5 sm:p-6 space-y-4`}>
        <div className="flex items-start gap-2.5">
          <Shield className="w-4 h-4 text-[#0D9488] shrink-0 mt-1" />
          <div>
            <h3 className="text-base font-bold text-[#0F2544]">Daftar Email Supervision &amp; Recruitment (HRD)</h3>
            <p className="mt-1 text-xs text-[#4A607A]">
              Akun utama: <span className="font-mono font-semibold">{PRIMARY_ADMIN_EMAILS.join(', ')}</span>
            </p>
          </div>
        </div>

        {isPrimary && (
          <>
            <form onSubmit={handleAddAdmin} className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="email"
                placeholder="email.hrd@gmail.com"
                value={newAdminEmail}
                onChange={(e) => setNewAdminEmail(e.target.value)}
                className="flex-1 min-h-[40px] px-3 rounded-xl border border-[#CBD5E1] text-sm"
              />
              <button
                type="submit"
                className="min-h-[40px] px-4 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs sm:text-sm font-semibold cursor-pointer"
              >
                Tambah Admin
              </button>
            </form>

            {admins.length > 0 && (
              <div className="divide-y divide-[#EDF2F7] border border-[#DCE3EC] rounded-xl">
                {admins.map((a) => (
                  <div key={a.email} className="px-4 py-2.5 flex items-center justify-between text-sm">
                    <span className="font-mono text-xs text-[#0F2544]">{a.email}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveAdmin(a.email)}
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer"
                      aria-label={`Hapus admin ${a.email}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#DCE3EC] text-xs text-[#4A607A] leading-relaxed">
          <strong className="text-[#0F2544]">Catatan Keamanan Sebelum Disebarkan:</strong>{' '}
          Cek file <span className="font-mono">firestore.rules</span> sebelum publikasi, batasi akses pemilik proyek Firebase hanya ke tim Supervision &amp; Recruitment (HRD),
          dan gunakan tombol <em>Buat Ulang Semua Kode</em> bila kode awal dibuat dari rumus spreadsheet.
          Pengiriman email dilakukan langsung dari akun Gmail Anda (izin hanya disimpan di memori sementara selama sesi terbuka).
        </div>
      </section>

      {/* Email Template Customizer Section */}
      <section className={`${settingsGroup === 'all' || settingsGroup === 'email_template' ? '' : 'hidden'} ios-card p-5 sm:p-6 space-y-4`}>
        <div>
          <h3 className="text-base font-bold text-[#0F2544] flex items-center gap-2">
            <Mail className="w-4 h-4 text-[#0D9488]" />
            <span>Kustomisasi Template &amp; Tulisan Email</span>
          </h3>
          <p className="mt-1 text-xs sm:text-sm text-[#4A607A] leading-relaxed">
            Sesuaikan gaya tampilan, warna tema, aksen tombol, dan seluruh tulisan untuk email kode akses, pemberitahuan raport terbit, serta pengingat penilaian.
          </p>
        </div>
        {(settingsGroup === 'all' || settingsGroup === 'email_template') && (
          <Suspense
            fallback={
              <div className="p-6 text-center text-sm text-[var(--theme-ink-muted)]">
                Memuat editor template email…
              </div>
            }
          >
            <AdminEmailTemplateEditor
              settings={emailSettings}
              sampleMember={sampleForPreview}
              periodName={period.name}
              deadline={period.deadline}
              portalUrl={formUrl}
              onSaved={setEmailSettings}
              onNotify={onNotify}
            />
          </Suspense>
        )}
      </section>

      {/* Email Template Preview Modal (sandboxed iframe) */}
      <Modal
        open={Boolean(previewMember)}
        onClose={() => setPreviewMember(null)}
        title="Pratinjau Email Undangan"
        subtitle={previewEmail ? `Subjek: ${previewEmail.subject}` : undefined}
        size="2xl"
        noBodyPadding
        bodyClassName="bg-[#EEF2F7] p-3"
      >
        <iframe
          title="Pratinjau Template Email"
          sandbox=""
          srcDoc={previewEmail?.htmlBody ?? ''}
          className="w-full h-[560px] rounded-xl bg-white border border-[#DCE3EC] block"
        />
      </Modal>

      {/* Confirmation: Send 1 Email */}
      <ConfirmModal
        open={Boolean(singleSendTarget)}
        title="Kirim Email Kode Unik?"
        description={
          singleSendTarget
            ? `Kirim kode unik "${singleSendTarget.code}" milik ${singleSendTarget.name} ke alamat "${singleSendTarget.email || '(kosong)'}" melalui akun Gmail Anda? Tautan formulir: ${formUrl.trim() || DEFAULT_PORTAL_URL}`
            : ''
        }
        confirmLabel="Ya, Kirim Email"
        loading={Boolean(sendingEmailId)}
        onConfirm={handleConfirmSingleSend}
        onCancel={() => setSingleSendTarget(null)}
      />

      {/* Confirmation: Bulk Send All */}
      <ConfirmModal
        open={confirmBulkSend}
        title="Kirim Email ke Semua Anggota Belum Terkirim?"
        description={`Akan memproses ${Math.min(unsentCandidates.length, MAX_EMAILS_PER_RUN)} anggota yang belum berstatus "Terkirim" (maks. ${MAX_EMAILS_PER_RUN} per klik) melalui akun Gmail Anda. Anggota yang emailnya kosong/tidak valid akan otomatis ditandai "tidak terkirim". Tautan formulir: ${formUrl.trim() || DEFAULT_PORTAL_URL}`}
        confirmLabel="Ya, Kirim Semua"
        loading={bulkSending}
        onConfirm={handleConfirmBulkSend}
        onCancel={() => {
          if (!bulkSending) setConfirmBulkSend(false);
        }}
      />

      {/* Confirmation: Regenerate All Codes */}
      <ConfirmModal
        open={confirmRegenAll}
        title="Buat Ulang Semua Kode Akses?"
        description="Seluruh anggota akan mendapatkan kode akses acak 12 karakter (XXXX-XXXX-XXXX) baru dan status email akan direset agar Anda dapat mengirim kode baru. Penilaian yang sudah terkirim tetap aman tersimpan."
        confirmLabel="Ya, Buat Ulang Semua"
        danger
        loading={regenLoading}
        onConfirm={() => handleRegenAll(false)}
        onCancel={() => setConfirmRegenAll(false)}
      />

      {/* 4-Step Layered Danger Delete: Single Period */}
      <DangerDeleteModal
        open={confirmDeletePeriod}
        mode="period"
        periodName={period.name}
        loadStats={() => getDeletePeriodStats(period.id)}
        onDownloadBackup={async () => {
          await downloadPeriodBackupJson(period.id, period.name);
        }}
        onConfirmDelete={handleConfirmDeletePeriod}
        onClose={() => {
          if (!deletingPeriod) setConfirmDeletePeriod(false);
        }}
      />

      {/* 4-Step Layered Danger Delete: All Data */}
      <DangerDeleteModal
        open={confirmResetAll}
        mode="all"
        loadStats={getDeleteAllStats}
        onDownloadBackup={async () => {
          await downloadAllDataBackupJson();
        }}
        onConfirmDelete={handleConfirmResetAll}
        onClose={() => {
          if (!resettingAll) setConfirmResetAll(false);
        }}
      />

      {/* Confirmation: Delete @ifl.local Sample Members Only */}
      <ConfirmModal
        open={confirmDeleteSamples}
        title={`Hapus ${sampleMembersInPeriod.length} Anggota Data Contoh (@ifl.local)?`}
        description={`Hanya anggota berikut yang akan dihapus beserta pembagian, kode akses, log login, dan raport miliknya: ${sampleMembersInPeriod.map((m) => `${m.name} (${m.email})`).join(', ')}. Anggota dan data lain di periode ini tidak akan tersentuh.`}
        confirmLabel={deletingSamples ? 'Menghapus...' : `Ya, Hapus ${sampleMembersInPeriod.length} Data Contoh`}
        danger
        loading={deletingSamples}
        onConfirm={() => void handleConfirmDeleteSampleMembers()}
        onCancel={() => {
          if (!deletingSamples) setConfirmDeleteSamples(false);
        }}
      />
    </div>
  );
}
