import { useState } from 'react';
import { formatCodeDisplay, isValidMemberCode, normalizeCodeString } from '../lib/utils';

/** Mengekstrak kode akses XXXX-XXXX-XXXX dari hash tautan #salin=... */
export function parseCopyCodeHash(hash: string): string {
  const m = /^#salin=([^&#]+)$/.exec(hash.trim());
  if (!m) return '';
  let decoded = m[1];
  try {
    decoded = decodeURIComponent(m[1]);
  } catch {
    return '';
  }
  const normalized = normalizeCodeString(decoded);
  if (!isValidMemberCode(normalized)) return '';
  return formatCodeDisplay(normalized);
}

function readCodeFromHash(): string {
  if (typeof window === 'undefined') return '';
  const code = parseCopyCodeHash(window.location.hash);
  if (!code) return '';
  // Hapus kode dari address bar agar tidak tertinggal saat tautan dibagikan.
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  return code;
}

// Dibaca sekali saat modul dimuat (aman terhadap render ganda React StrictMode).
const initialCode = readCodeFromHash();

/** Muncul saat anggota menekan "Salin kode" di email. */
export function CopyCodeDialog() {
  const [code, setCode] = useState(initialCode);
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  if (!code) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setStatus('copied');
    } catch {
      setStatus('failed');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-5 bg-[#09182E]/55"
      role="dialog"
      aria-modal="true"
      aria-label="Salin kode"
    >
      <div className="ios-card-form w-full max-w-sm p-6 sm:p-7 text-center">
        <h2 className="text-[20px] font-bold text-[#0F2544]">Kode kamu</h2>
        <p className="my-4 px-3 py-4 rounded-[14px] bg-[#F4F7FA] border border-[#CBD5E1] font-mono text-[19px] sm:text-[23px] font-bold tracking-[0.08em] sm:tracking-[0.1em] text-[#0F2544] whitespace-nowrap select-all overflow-x-auto">
          {code}
        </p>
        <button type="button" onClick={copy} className="ios-btn ios-btn-primary w-full">
          {status === 'copied' ? 'Kode tersalin' : 'Salin kode'}
        </button>
        {status === 'failed' && (
          <p className="mt-2 text-[13px] text-[#991B1B]" role="alert">
            Browser menolak menyalin. Tekan lama kodenya, lalu pilih Salin.
          </p>
        )}
        <button type="button" onClick={() => setCode('')} className="ios-btn ios-btn-secondary w-full mt-3">
          Lanjut ke portal
        </button>
      </div>
    </div>
  );
}
