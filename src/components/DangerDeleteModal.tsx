import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, Download, Loader2, ShieldAlert, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { DeleteImpactStats } from '../lib/firestoreService';
import { Modal } from './Modal';

export interface DangerDeleteModalProps {
  open: boolean;
  mode: 'period' | 'all';
  /** Nama periode (dipakai saat mode === 'period' untuk kalimat ketik ulang) */
  periodName?: string;
  /** Memuat ringkasan jumlah periode, anggota, jawaban, dan raport terbit */
  loadStats: () => Promise<DeleteImpactStats>;
  /** Mengunduh cadangan JSON wajib sebelum lanjut ke langkah 3 */
  onDownloadBackup: () => Promise<void>;
  /** Eksekusi penghapusan sesungguhnya setelah langkah 4 selesai */
  onConfirmDelete: () => Promise<void>;
  onClose: () => void;
}

const STEP_LABELS = ['Peringatan', 'Cadangan', 'Ketik Ulang', 'Konfirmasi'] as const;

export function DangerDeleteModal({
  open,
  mode,
  periodName = '',
  loadStats,
  onDownloadBackup,
  onConfirmDelete,
  onClose,
}: DangerDeleteModalProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [stats, setStats] = useState<DeleteImpactStats | null>(null);
  const [loadingStats, setLoadingStats] = useState(false);
  const [backupDownloading, setBackupDownloading] = useState(false);
  const [backupDownloaded, setBackupDownloaded] = useState(false);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [typedText, setTypedText] = useState('');
  const [countdown, setCountdown] = useState(5);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const requiredPhrase = mode === 'all' ? 'HAPUS SEMUA DATA' : periodName.trim();
  const phraseMatches = requiredPhrase.length > 0 && typedText.trim() === requiredPhrase;

  // Reset seluruh state setiap kali modal dibuka atau ditutup
  useEffect(() => {
    if (!open) {
      setStep(1);
      setStats(null);
      setLoadingStats(false);
      setBackupDownloading(false);
      setBackupDownloaded(false);
      setBackupError(null);
      setTypedText('');
      setCountdown(5);
      setDeleting(false);
      setDeleteError(null);
      return;
    }

    let cancelled = false;
    setLoadingStats(true);
    loadStats()
      .then((res) => {
        if (!cancelled) setStats(res);
      })
      .catch(() => {
        if (!cancelled) {
          setStats({ periodCount: mode === 'period' ? 1 : 0, memberCount: 0, responseCount: 0, publishedRaportCount: 0 });
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingStats(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, loadStats, mode]);

  // Hitung mundur 5 detik saat masuk ke Langkah 4
  useEffect(() => {
    if (!open || step !== 4) return;
    setCountdown(5);
    const timer = window.setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open, step]);

  const handleDownloadBackup = async () => {
    setBackupDownloading(true);
    setBackupError(null);
    try {
      await onDownloadBackup();
      setBackupDownloaded(true);
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Gagal membuat cadangan JSON. Coba ulangi.');
    } finally {
      setBackupDownloading(false);
    }
  };

  const handleFinalDelete = async () => {
    if (countdown > 0 || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await onConfirmDelete();
      onClose();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Gagal menghapus data.');
      setDeleting(false);
    }
  };

  const title = mode === 'all' ? 'Hapus Semua Data' : `Hapus Periode "${periodName}"`;

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={deleting || backupDownloading}
      size="lg"
      title={
        <span className="inline-flex items-center gap-2 text-[#991B1B]">
          <ShieldAlert className="w-5 h-5 shrink-0" />
          <span>{title}</span>
        </span>
      }
      subtitle={`Langkah ${step} dari 4 — ${STEP_LABELS[step - 1]}`}
      footer={
        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="flex items-center gap-2">
            {step > 1 && (
              <button
                type="button"
                disabled={deleting || backupDownloading}
                onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4) : s))}
                className="ios-btn ios-btn-secondary w-full sm:w-auto"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Kembali</span>
              </button>
            )}
            <button
              type="button"
              disabled={deleting || backupDownloading}
              onClick={onClose}
              className="ios-btn ios-btn-secondary w-full sm:w-auto"
            >
              Batal
            </button>
          </div>

          {step === 1 && (
            <button
              type="button"
              disabled={loadingStats}
              onClick={() => setStep(2)}
              className="ios-btn ios-btn-danger w-full sm:w-auto"
            >
              <span>Lanjut ke Cadangan</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
          {step === 2 && (
            <button
              type="button"
              disabled={!backupDownloaded || backupDownloading}
              onClick={() => setStep(3)}
              className="ios-btn ios-btn-danger w-full sm:w-auto disabled:opacity-50"
            >
              <span>Lanjut Verifikasi</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
          {step === 3 && (
            <button
              type="button"
              disabled={!phraseMatches}
              onClick={() => setStep(4)}
              className="ios-btn ios-btn-danger w-full sm:w-auto disabled:opacity-50"
            >
              <span>Lanjut Konfirmasi Akhir</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
          {step === 4 && (
            <button
              type="button"
              disabled={countdown > 0 || deleting}
              onClick={handleFinalDelete}
              className="ios-btn ios-btn-danger w-full sm:w-auto disabled:opacity-50"
            >
              {deleting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Menghapus...</span>
                </>
              ) : countdown > 0 ? (
                <span>Tunggu {countdown} detik...</span>
              ) : (
                <>
                  <Trash2 className="w-4 h-4" />
                  <span>Ya, Hapus Permanen</span>
                </>
              )}
            </button>
          )}
        </div>
      }
    >
      {/* Indikator 4 langkah */}
      <div className="grid grid-cols-4 gap-1.5 mb-5" aria-hidden="true">
        {STEP_LABELS.map((label, idx) => {
          const num = idx + 1;
          const active = num === step;
          const done = num < step;
          return (
            <div key={label} className="space-y-1">
              <div
                className={`h-1.5 rounded-full transition-colors ${
                  done ? 'bg-[#0B6B63]' : active ? 'bg-[#DC2626]' : 'bg-[#CBD5E1]'
                }`}
              />
              <p
                className={`text-[12px] font-semibold truncate ${
                  done ? 'text-[#0B6B63]' : active ? 'text-[#991B1B]' : 'text-[#64748B]'
                }`}
              >
                {num}. {label}
              </p>
            </div>
          );
        })}
      </div>

      {step === 1 && (
        <div className="space-y-4">
          <div className="rounded-[18px] bg-[#FEF2F2] border border-[#FECACA] p-4 flex items-start gap-3 text-[#991B1B]">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
            <p className="text-[14px] leading-relaxed">
              Tindakan ini <strong>permanen dan tidak dapat dibatalkan</strong>. Seluruh data di bawah ini akan hilang dari server setelah Anda menyelesaikan seluruh 4 langkah konfirmasi.
            </p>
          </div>

          {loadingStats ? (
            <div className="py-8 flex items-center justify-center gap-2 text-[14px] text-[#334E68]">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Menghitung jumlah data yang terdampak...</span>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-[16px] bg-white/80 border border-[#0F2544]/10 p-3.5 text-center">
                <p className="text-[12px] font-semibold text-[#52637A]">Periode</p>
                <p className="mt-1 text-[24px] font-bold text-[#991B1B] tabular-nums">
                  {stats?.periodCount ?? 0}
                </p>
              </div>
              <div className="rounded-[16px] bg-white/80 border border-[#0F2544]/10 p-3.5 text-center">
                <p className="text-[12px] font-semibold text-[#52637A]">Anggota</p>
                <p className="mt-1 text-[24px] font-bold text-[#991B1B] tabular-nums">
                  {stats?.memberCount ?? 0}
                </p>
              </div>
              <div className="rounded-[16px] bg-white/80 border border-[#0F2544]/10 p-3.5 text-center">
                <p className="text-[12px] font-semibold text-[#52637A]">Jawaban</p>
                <p className="mt-1 text-[24px] font-bold text-[#991B1B] tabular-nums">
                  {stats?.responseCount ?? 0}
                </p>
              </div>
              <div className="rounded-[16px] bg-white/80 border border-[#0F2544]/10 p-3.5 text-center">
                <p className="text-[12px] font-semibold text-[#52637A]">Raport Terbit</p>
                <p className="mt-1 text-[24px] font-bold text-[#991B1B] tabular-nums">
                  {stats?.publishedRaportCount ?? 0}
                </p>
              </div>
            </div>
          )}
          <p className="text-[13px] text-[#52637A]">
            Membatalkan di langkah mana pun tidak akan menghapus satu data pun.
          </p>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          <p className="text-[15px] text-[#0F2544] leading-relaxed">
            Sebelum menghapus, Anda <strong>wajib mengunduh cadangan JSON</strong> sebagai arsip darurat. Tombol lanjut baru aktif setelah berkas berhasil diunduh.
          </p>

          <button
            type="button"
            disabled={backupDownloading}
            onClick={handleDownloadBackup}
            className="ios-btn ios-btn-secondary w-full min-h-[52px]"
          >
            {backupDownloading ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>Menyiapkan berkas cadangan JSON...</span>
              </>
            ) : backupDownloaded ? (
              <>
                <CheckCircle2 className="w-5 h-5 text-[#0B6B63]" />
                <span className="text-[#0B6B63]">Cadangan JSON sudah diunduh (klik untuk unduh ulang)</span>
              </>
            ) : (
              <>
                <Download className="w-5 h-5" />
                <span>Unduh Cadangan JSON Wajib</span>
              </>
            )}
          </button>

          {backupError && (
            <p className="text-[13px] font-semibold text-[#991B1B]" role="alert">
              {backupError}
            </p>
          )}

          {backupDownloaded && (
            <div className="rounded-[14px] bg-[#ECFDF9] border border-[#99F6E4] p-3.5 text-[13px] text-[#0B6B63] font-medium">
              Simpan berkas JSON tersebut di tempat aman (mis. Google Drive HRD) sebelum melanjutkan.
            </div>
          )}
        </div>
      )}

      {step === 3 && (
        <div className="space-y-4">
          <p className="text-[15px] text-[#0F2544] leading-relaxed">
            Untuk memastikan tidak ada salah klik, ketik ulang kalimat persis berikut ini:
          </p>
          <div className="rounded-[14px] bg-[#F1F5F9] border border-[#CBD5E1] px-4 py-3 text-center font-mono text-[16px] font-bold text-[#0F2544] select-all">
            {requiredPhrase}
          </div>
          <div>
            <label htmlFor="danger-delete-phrase" className="block text-[13px] font-semibold text-[#334E68] mb-1.5">
              Ketik ulang di sini
            </label>
            <input
              id="danger-delete-phrase"
              type="text"
              autoFocus
              value={typedText}
              onChange={(e) => setTypedText(e.target.value)}
              placeholder={requiredPhrase}
              className="ios-input font-mono"
            />
          </div>
          {typedText.length > 0 && !phraseMatches && (
            <p className="text-[13px] text-[#991B1B]">
              Teks belum cocok persis (perhatikan huruf besar/kecil dan spasi).
            </p>
          )}
        </div>
      )}

      {step === 4 && (
        <div className="space-y-4">
          <div className="rounded-[18px] bg-[#FEF2F2] border border-[#FECACA] p-4 space-y-2 text-[#991B1B]">
            <p className="text-[15px] font-bold">Konfirmasi Terakhir</p>
            <p className="text-[14px] leading-relaxed">
              Anda akan menghapus permanen{' '}
              <strong>
                {stats?.periodCount ?? 0} periode, {stats?.memberCount ?? 0} anggota,{' '}
                {stats?.responseCount ?? 0} jawaban, dan {stats?.publishedRaportCount ?? 0} raport terbit
              </strong>
              . Setelah tombol di bawah ditekan, data tidak dapat dipulihkan dari aplikasi.
            </p>
          </div>
          <p className="text-[14px] text-[#334E68] text-center font-medium">
            {countdown > 0
              ? `Tombol hapus akan aktif dalam ${countdown} detik...`
              : 'Tombol hapus sudah aktif. Tekan "Ya, Hapus Permanen" hanya jika Anda benar-benar yakin.'}
          </p>
          {deleteError && (
            <p className="text-[13px] font-semibold text-[#991B1B] text-center" role="alert">
              {deleteError}
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}
