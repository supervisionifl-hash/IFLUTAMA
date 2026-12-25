import { useState } from 'react';

function readCodeFromHash(): string {
  const m = /^#salin=(\d{4,8})$/.exec(window.location.hash);
  if (!m) return '';
  // Hapus kode dari address bar agar tidak tertinggal saat tautan dibagikan.
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  return m[1];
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
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-5 bg-[#09182E]/55" role="dialog" aria-modal="true" aria-label="Salin kode">
      <div className="ios-card-form w-full max-w-sm p-7 text-center">
        <h2 className="text-[20px] font-bold text-[#0F2544]">Kode kamu</h2>
        <p className="my-4 py-4 rounded-[14px] bg-[#F4F7FA] border border-[#CBD5E1] font-mono text-[30px] font-bold tracking-[0.3em] text-[#0F2544] select-all">
          {code}
        </p>
        <button type="button" onClick={copy} className="ios-btn ios-btn-primary w-full">
          {status === 'copied' ? 'Kode tersalin' : 'Salin kode'}
        </button>
        {status === 'failed' && (
          <p className="mt-2 text-[13px] text-[#991B1B]" role="alert">
            Browser menolak menyalin. Tekan lama angkanya, lalu pilih Salin.
          </p>
        )}
        <button type="button" onClick={() => setCode('')} className="ios-btn ios-btn-secondary w-full mt-3">
          Lanjut ke portal
        </button>
      </div>
    </div>
  );
}
