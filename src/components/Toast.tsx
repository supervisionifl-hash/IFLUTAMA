import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import { useEffect } from 'react';

export interface ToastMessage {
  id: number;
  type: 'success' | 'error';
  text: string;
}

interface ToastProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export function Toast({ toast, onDismiss }: ToastProps) {
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(onDismiss, 3800);
    return () => window.clearTimeout(timer);
  }, [toast, onDismiss]);

  if (!toast) return null;

  const isSuccess = toast.type === 'success';
  return (
    <div
      className="fixed left-1/2 -translate-x-1/2 z-[60] w-[calc(100%-1.5rem)] max-w-md pointer-events-none"
      style={{ top: 'calc(0.75rem + env(safe-area-inset-top, 0px))' }}
    >
      <div
        key={toast.id}
        className={`pointer-events-auto animate-toast-drop glass-toast flex items-center gap-3 pl-4 pr-2 py-2.5 rounded-full text-[14px] font-semibold ${
          isSuccess ? 'text-[#0F2544]' : 'text-[#991B1B]'
        }`}
        role="status"
        aria-live="polite"
      >
        {isSuccess ? (
          <CheckCircle2 className="w-5 h-5 text-[#0D9488] shrink-0" />
        ) : (
          <AlertCircle className="w-5 h-5 text-[#B91C1C] shrink-0" />
        )}
        <span className="flex-1 leading-snug">{toast.text}</span>
        <button
          type="button"
          onClick={onDismiss}
          className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 cursor-pointer text-[#52637A] hover:bg-[#0F2544]/8 press-scale"
          aria-label="Tutup pesan"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
