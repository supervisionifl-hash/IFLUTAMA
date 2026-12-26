import { CheckCircle2, Clock, Mail, RefreshCw, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { DEFAULT_PORTAL_URL } from '../../lib/constants';
import {
  clearCachedGmailToken,
  connectGmailWithPopup,
  getCachedGmailToken,
} from '../../lib/adminAuth';
import { formatReadableError } from '../../lib/firebase';
import {
  fetchEmailSettings,
  type EmailSettingsDoc,
} from '../../lib/emailConfig';
import {
  GmailAuthExpiredError,
  isValidRecipientEmail,
  MAX_EMAILS_PER_RUN,
  sendReminderViaGmail,
} from '../../lib/gmailService';
import type { AdminDashboardData, AdminMember } from '../../lib/types';
import { formatPercent } from '../../lib/utils';
import { ConfirmModal } from '../ConfirmModal';

interface AdminMonitoringTabProps {
  data: AdminDashboardData;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

type FilterMode = 'all' | 'pending' | 'done';

const ADMIN_REMIND_KEY_PREFIX = 'ifl_admin_reminded_v1_';
const ADMIN_REMIND_COOLDOWN_MS = 24 * 60 * 60 * 1000;

function readAdminReminderMap(periodId: string): Record<string, number> {
  try {
    const raw = localStorage.getItem(`${ADMIN_REMIND_KEY_PREFIX}${periodId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function saveAdminReminderMap(periodId: string, map: Record<string, number>): void {
  try {
    localStorage.setItem(`${ADMIN_REMIND_KEY_PREFIX}${periodId}`, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function AdminMonitoringTab({ data, onNotify }: AdminMonitoringTabProps) {
  const { period, members, assignments, responses } = data;
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [remindedMap, setRemindedMap] = useState<Record<string, number>>(() =>
    readAdminReminderMap(period.id)
  );
  const [connectingGmail, setConnectingGmail] = useState(false);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [bulkSending, setBulkSending] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<string | null>(null);
  const [confirmBulkOpen, setConfirmBulkOpen] = useState(false);
  const [emailSettings, setEmailSettings] = useState<EmailSettingsDoc | undefined>(undefined);

  useEffect(() => {
    setRemindedMap(readAdminReminderMap(period.id));
  }, [period.id]);

  useEffect(() => {
    fetchEmailSettings()
      .then(setEmailSettings)
      .catch(() => {
        // Fallback to defaults inside gmailService
      });
  }, []);

  const submittedIds = useMemo(() => new Set(responses.map((r) => r.assignmentId)), [responses]);

  const evaluatorRows = useMemo(() => {
    const map = new Map<
      string,
      {
        id: string;
        name: string;
        department: string;
        division: string;
        active: boolean;
        total: number;
        done: number;
        pendingNames: string[];
        member: AdminMember;
      }
    >();

    for (const m of members) {
      map.set(m.id, {
        id: m.id,
        name: m.name,
        department: m.department,
        division: m.division,
        active: m.active,
        total: 0,
        done: 0,
        pendingNames: [],
        member: m,
      });
    }

    for (const asg of assignments) {
      const entry = map.get(asg.evaluatorId);
      if (!entry) continue;
      entry.total += 1;
      if (submittedIds.has(asg.id)) {
        entry.done += 1;
      } else {
        entry.pendingNames.push(asg.evaluateeName);
      }
    }

    return Array.from(map.values())
      .filter((e) => e.total > 0)
      .sort((a, b) => {
        const aRem = a.total - a.done;
        const bRem = b.total - b.done;
        if (bRem !== aRem) return bRem - aRem;
        return a.name.localeCompare(b.name, 'id');
      });
  }, [members, assignments, submittedIds]);

  const unfinishedRows = useMemo(
    () => evaluatorRows.filter((r) => r.done < r.total),
    [evaluatorRows]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return evaluatorRows.filter((row) => {
      const isComplete = row.done >= row.total;
      if (filter === 'pending' && isComplete) return false;
      if (filter === 'done' && !isComplete) return false;
      if (q) {
        return (
          row.name.toLowerCase().includes(q) ||
          row.department.toLowerCase().includes(q) ||
          row.division.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [evaluatorRows, filter, search]);

  const isOnCooldown = (evaluatorId: string): boolean => {
    const last = remindedMap[evaluatorId];
    return typeof last === 'number' && Date.now() - last < ADMIN_REMIND_COOLDOWN_MS;
  };

  const markReminded = (evaluatorId: string) => {
    setRemindedMap((prev) => {
      const next = { ...prev, [evaluatorId]: Date.now() };
      saveAdminReminderMap(period.id, next);
      return next;
    });
  };

  const eligibleUnfinishedRows = useMemo(
    () =>
      unfinishedRows.filter(
        (r) => isValidRecipientEmail(r.member.email) && !isOnCooldown(r.id)
      ),
    [unfinishedRows, remindedMap]
  );

  const missingEmailUnfinishedCount = useMemo(
    () => unfinishedRows.filter((r) => !isValidRecipientEmail(r.member.email)).length,
    [unfinishedRows]
  );

  const cooldownUnfinishedCount = useMemo(
    () =>
      unfinishedRows.filter(
        (r) => isValidRecipientEmail(r.member.email) && isOnCooldown(r.id)
      ).length,
    [unfinishedRows, remindedMap]
  );

  const ensureGmailToken = async (): Promise<string | null> => {
    const cached = getCachedGmailToken();
    if (cached) return cached;
    setConnectingGmail(true);
    try {
      const token = await connectGmailWithPopup();
      return token;
    } catch (err) {
      onNotify('error', formatReadableError(err));
      return null;
    } finally {
      setConnectingGmail(false);
    }
  };

  const handleSendSingleReminder = async (row: (typeof evaluatorRows)[number]) => {
    if (!isValidRecipientEmail(row.member.email)) {
      onNotify('error', `Email untuk ${row.name} belum tersedia atau tidak valid.`);
      return;
    }
    if (isOnCooldown(row.id)) {
      onNotify('error', `${row.name} sudah diingatkan dalam 24 jam terakhir.`);
      return;
    }
    if (sendingId || bulkSending || connectingGmail) return;

    const token = await ensureGmailToken();
    if (!token) return;

    const remaining = row.total - row.done;
    setSendingId(row.id);
    try {
      await sendReminderViaGmail({
        accessToken: token,
        member: row.member,
        periodName: period.name,
        deadline: period.deadline,
        remaining,
        total: row.total,
        appUrl: DEFAULT_PORTAL_URL,
        emailSettings,
      });
      markReminded(row.id);
      onNotify('success', `Pengingat email terkirim ke ${row.name}.`);
    } catch (err) {
      if (err instanceof GmailAuthExpiredError) {
        clearCachedGmailToken();
      }
      onNotify('error', `Gagal mengirim ke ${row.name}: ${formatReadableError(err)}`);
    } finally {
      setSendingId(null);
    }
  };

  const handleOpenBulkConfirm = () => {
    if (unfinishedRows.length === 0) {
      onNotify('success', 'Semua penilai sudah selesai mengisi.');
      return;
    }
    if (eligibleUnfinishedRows.length === 0) {
      onNotify(
        'error',
        missingEmailUnfinishedCount === unfinishedRows.length
          ? 'Tidak ada email valid pada penilai yang belum selesai.'
          : 'Semua penilai yang memiliki email sudah diingatkan dalam 24 jam terakhir.'
      );
      return;
    }
    setConfirmBulkOpen(true);
  };

  const handleConfirmBulkSend = async () => {
    const targets = eligibleUnfinishedRows.slice(0, MAX_EMAILS_PER_RUN);
    if (targets.length === 0) {
      setConfirmBulkOpen(false);
      return;
    }

    const token = await ensureGmailToken();
    if (!token) {
      setConfirmBulkOpen(false);
      return;
    }

    setConfirmBulkOpen(false);
    setBulkSending(true);
    let sent = 0;
    let failed = 0;
    let authExpired = false;

    for (let i = 0; i < targets.length; i++) {
      const row = targets[i];
      setBulkProgress(`Mengirim ${i + 1}/${targets.length}...`);
      try {
        await sendReminderViaGmail({
          accessToken: token,
          member: row.member,
          periodName: period.name,
          deadline: period.deadline,
          remaining: row.total - row.done,
          total: row.total,
          appUrl: DEFAULT_PORTAL_URL,
          emailSettings,
        });
        markReminded(row.id);
        sent += 1;
      } catch (err) {
        if (err instanceof GmailAuthExpiredError) {
          clearCachedGmailToken();
          authExpired = true;
          onNotify('error', err.message);
          break;
        }
        failed += 1;
      }
    }

    setBulkSending(false);
    setBulkProgress(null);

    if (!authExpired) {
      const skipped = eligibleUnfinishedRows.length - targets.length;
      const parts = [`${sent} pengingat terkirim`];
      if (failed > 0) parts.push(`${failed} gagal`);
      if (skipped > 0) parts.push(`${skipped} menunggu batch berikutnya`);
      onNotify(failed > 0 && sent === 0 ? 'error' : 'success', parts.join(', ') + '.');
    }
  };

  const tabs: Array<{ key: FilterMode; label: string }> = [
    { key: 'all', label: `Semua (${evaluatorRows.length})` },
    { key: 'pending', label: `Belum (${unfinishedRows.length})` },
    { key: 'done', label: `Selesai (${evaluatorRows.length - unfinishedRows.length})` },
  ];
  const filterIdx = Math.max(0, tabs.findIndex((t) => t.key === filter));

  return (
    <div className="space-y-5">
      {/* Page Intro */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h2 className="text-[28px] font-bold text-[#0F2544] tracking-tight">Progres Penilaian</h2>
          <p className="mt-1 text-[16px] text-[#4A5D75]">
            Pantau siapa saja yang sudah dan belum menyelesaikan penilaian.
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenBulkConfirm}
          disabled={bulkSending || connectingGmail || unfinishedRows.length === 0}
          className="ios-btn ios-btn-navy w-full lg:w-auto shrink-0 disabled:opacity-55 disabled:cursor-not-allowed"
        >
          {bulkSending || connectingGmail ? (
            <RefreshCw className="w-5 h-5 animate-spin" />
          ) : (
            <Mail className="w-5 h-5" />
          )}
          <span>
            {connectingGmail
              ? 'Menghubungkan Gmail...'
              : bulkProgress
                ? bulkProgress
                : `Ingatkan Semua (${eligibleUnfinishedRows.length})`}
          </span>
        </button>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <div className="relative sm:flex-1 sm:max-w-xs">
          <Search className="w-5 h-5 text-[#52637A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama atau departemen..."
            className="ios-input pl-11"
          />
        </div>

        <div className="relative grid grid-cols-3 p-1 rounded-full bg-white/35 border border-white/50" role="tablist">
          <span
            aria-hidden="true"
            className="glass-capsule absolute top-1 bottom-1 left-1 rounded-full pointer-events-none transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{
              width: 'calc((100% - 8px) / 3)',
              transform: `translate3d(${filterIdx * 100}%, 0, 0)`,
            }}
          />
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={filter === tab.key}
              onClick={() => setFilter(tab.key)}
              className={`relative z-10 min-h-[40px] px-3 rounded-full text-[13px] font-semibold whitespace-nowrap cursor-pointer tabular-nums press-scale ${
                filter === tab.key ? 'text-[#0F2544]' : 'text-[#4A5D75]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {evaluatorRows.length === 0 ? (
        <div className="ios-card p-8 text-center text-[16px] text-[#52637A]">
          Belum ada pembagian penilaian untuk dipantau.
        </div>
      ) : filtered.length === 0 ? (
        <div className="ios-card p-8 text-center text-[16px] text-[#52637A]">
          Tidak ada penilai yang cocok dengan pencarianmu.
        </div>
      ) : (
        <>
          {/* Mobile Card List */}
          <div className="md:hidden space-y-3">
            {filtered.map((row, idx) => {
              const isDone = row.done >= row.total;
              const remaining = row.total - row.done;
              const ratio = row.total > 0 ? row.done / row.total : 0;
              return (
                <div
                  key={row.id}
                  className="ios-card p-4 space-y-3 animate-card-enter"
                  style={{ ['--stagger' as string]: Math.min(idx, 8) }}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[16px] font-bold text-[#0F2544] truncate">{row.name}</p>
                      <p className="text-[13px] text-[#52637A] truncate">
                        {row.department || '—'}
                        {row.division ? ` · ${row.division}` : ''}
                      </p>
                    </div>
                    {isDone ? (
                      <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-[#0B6B63] shrink-0">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Selesai</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-[#9A3412] shrink-0 tabular-nums">
                        <Clock className="w-4 h-4" />
                        <span>Kurang {remaining}</span>
                      </span>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[14px] tabular-nums">
                      <span className="text-[#52637A]">
                        {row.done} dari {row.total} selesai
                      </span>
                      <span className="font-mono font-bold text-[#0F2544]">
                        {formatPercent(row.done, row.total)}
                      </span>
                    </div>
                    <div className="h-2 bg-[#E8EEF6] rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full progress-fill ${isDone ? 'bg-[#0D9488]' : 'bg-[#0F2544]'}`}
                        style={{ transform: `scaleX(${Math.max(0, Math.min(1, ratio))})` }}
                      />
                    </div>
                  </div>

                  {!isDone && (() => {
                    const hasValidEmail = isValidRecipientEmail(row.member.email);
                    const onCooldown = isOnCooldown(row.id);
                    const isSending = sendingId === row.id;
                    if (!hasValidEmail) {
                      return (
                        <button
                          type="button"
                          disabled
                          className="ios-btn ios-btn-secondary w-full text-[15px] opacity-60 cursor-not-allowed"
                        >
                          <Mail className="w-4 h-4" />
                          <span>Email belum ada</span>
                        </button>
                      );
                    }
                    if (onCooldown) {
                      return (
                        <button
                          type="button"
                          disabled
                          className="ios-btn ios-btn-secondary w-full text-[15px] opacity-70 cursor-not-allowed"
                        >
                          <CheckCircle2 className="w-4 h-4 text-[#0B6B63]" />
                          <span>Sudah diingatkan (24 jam)</span>
                        </button>
                      );
                    }
                    return (
                      <button
                        type="button"
                        onClick={() => handleSendSingleReminder(row)}
                        disabled={Boolean(sendingId) || bulkSending || connectingGmail}
                        title={`Kirim email ke ${row.member.email}`}
                        className="ios-btn ios-btn-secondary w-full text-[15px] disabled:opacity-60"
                      >
                        {isSending ? (
                          <RefreshCw className="w-4 h-4 animate-spin" />
                        ) : (
                          <Mail className="w-4 h-4" />
                        )}
                        <span>{isSending ? 'Mengirim...' : 'Ingatkan via Email'}</span>
                      </button>
                    );
                  })()}
                </div>
              );
            })}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block ios-card-form overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#0F2544]/10 bg-white/40 text-[13px] font-semibold text-[#334E68]">
                    <th className="py-3.5 px-5">Penilai</th>
                    <th className="py-3.5 px-4">Departemen</th>
                    <th className="py-3.5 px-4 text-right">Progres</th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-5 text-right">Pengingat</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#0F2544]/10 text-[15px]">
                  {filtered.map((row) => {
                    const isDone = row.done >= row.total;
                    const remaining = row.total - row.done;
                    return (
                      <tr key={row.id} className="hover:bg-white/40">
                        <td className="py-3.5 px-5 font-semibold text-[#0F2544]">{row.name}</td>
                        <td className="py-3.5 px-4 text-[#4A5D75] text-[14px]">
                          {row.department || '—'}
                          {row.division ? ` · ${row.division}` : ''}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-[14px] font-semibold text-[#0F2544] tabular-nums whitespace-nowrap">
                          {row.done} / {row.total} ({formatPercent(row.done, row.total)})
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          {isDone ? (
                            <span className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#0B6B63]">
                              <CheckCircle2 className="w-4 h-4" />
                              <span>Selesai</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#9A3412]">
                              <Clock className="w-4 h-4" />
                              <span className="tabular-nums">Kurang {remaining}</span>
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-5 text-right whitespace-nowrap">
                          {!isDone ? (() => {
                            const hasValidEmail = isValidRecipientEmail(row.member.email);
                            const onCooldown = isOnCooldown(row.id);
                            const isSending = sendingId === row.id;
                            if (!hasValidEmail) {
                              return (
                                <button
                                  type="button"
                                  disabled
                                  className="ios-btn ios-btn-secondary min-h-[40px] px-4 text-[14px] opacity-60 cursor-not-allowed"
                                >
                                  <Mail className="w-4 h-4" />
                                  <span>Email belum ada</span>
                                </button>
                              );
                            }
                            if (onCooldown) {
                              return (
                                <button
                                  type="button"
                                  disabled
                                  className="ios-btn ios-btn-secondary min-h-[40px] px-4 text-[14px] opacity-70 cursor-not-allowed"
                                >
                                  <CheckCircle2 className="w-4 h-4 text-[#0B6B63]" />
                                  <span>Sudah diingatkan (24 jam)</span>
                                </button>
                              );
                            }
                            return (
                              <button
                                type="button"
                                onClick={() => handleSendSingleReminder(row)}
                                disabled={Boolean(sendingId) || bulkSending || connectingGmail}
                                title={`Kirim email ke ${row.member.email}`}
                                className="ios-btn ios-btn-secondary min-h-[40px] px-4 text-[14px] disabled:opacity-60"
                              >
                                {isSending ? (
                                  <RefreshCw className="w-4 h-4 animate-spin" />
                                ) : (
                                  <Mail className="w-4 h-4" />
                                )}
                                <span>{isSending ? 'Mengirim...' : 'Ingatkan via Email'}</span>
                              </button>
                            );
                          })() : (
                            <span className="text-[14px] text-[#6B7C93]">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <ConfirmModal
        open={confirmBulkOpen}
        title="Kirim Pengingat via Email"
        description={(() => {
          const batchCount = Math.min(eligibleUnfinishedRows.length, MAX_EMAILS_PER_RUN);
          const extras: string[] = [];
          if (eligibleUnfinishedRows.length > MAX_EMAILS_PER_RUN) {
            extras.push(`dibatasi maksimal ${MAX_EMAILS_PER_RUN} email per pengiriman`);
          }
          if (missingEmailUnfinishedCount > 0) {
            extras.push(`${missingEmailUnfinishedCount} belum punya email`);
          }
          if (cooldownUnfinishedCount > 0) {
            extras.push(`${cooldownUnfinishedCount} sudah diingatkan 24 jam terakhir`);
          }
          const suffix = extras.length > 0 ? ` (${extras.join(', ')}).` : '.';
          return `Kirim email pengingat ke ${batchCount} penilai yang belum selesai${suffix}`;
        })()}
        confirmLabel={`Kirim ${Math.min(eligibleUnfinishedRows.length, MAX_EMAILS_PER_RUN)} Email`}
        loading={bulkSending || connectingGmail}
        onConfirm={handleConfirmBulkSend}
        onCancel={() => setConfirmBulkOpen(false)}
      />
    </div>
  );
}
