import { X } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';

// Reference-counted scroll lock & Escape stack across nested modals.
// IMPORTANT: Never set position: fixed / top: -scrollY on document.body —
// that offsets fixed portal overlays & breaks scroll restoration on desktop/zoomed viewports.
let openLockCount = 0;
let savedScrollY = 0;
let savedOverflow: {
  htmlOverflow: string;
  bodyOverflow: string;
  bodyPaddingRight: string;
  htmlScrollBehavior: string;
} | null = null;
const modalStack: string[] = [];

function getScrollTop(): number {
  return window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0;
}

function lockBodyScroll() {
  if (openLockCount === 0) {
    savedScrollY = getScrollTop();
    const htmlStyle = document.documentElement.style;
    const bodyStyle = document.body.style;
    savedOverflow = {
      htmlOverflow: htmlStyle.overflow,
      bodyOverflow: bodyStyle.overflow,
      bodyPaddingRight: bodyStyle.paddingRight,
      htmlScrollBehavior: htmlStyle.scrollBehavior,
    };
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    htmlStyle.overflow = 'hidden';
    bodyStyle.overflow = 'hidden';
    if (scrollbarWidth > 0) {
      const currentPad = parseFloat(window.getComputedStyle(document.body).paddingRight) || 0;
      bodyStyle.paddingRight = `${currentPad + scrollbarWidth}px`;
    }
  }
  openLockCount += 1;
}

function unlockBodyScroll() {
  openLockCount = Math.max(0, openLockCount - 1);
  if (openLockCount === 0 && savedOverflow) {
    const htmlStyle = document.documentElement.style;
    const bodyStyle = document.body.style;
    const restoreY = savedScrollY;
    htmlStyle.scrollBehavior = 'auto';
    htmlStyle.overflow = savedOverflow.htmlOverflow;
    bodyStyle.overflow = savedOverflow.bodyOverflow;
    bodyStyle.paddingRight = savedOverflow.bodyPaddingRight;
    const prevBehavior = savedOverflow.htmlScrollBehavior;
    savedOverflow = null;
    if (Math.abs(getScrollTop() - restoreY) > 1) {
      window.scrollTo(0, restoreY);
    }
    htmlStyle.scrollBehavior = prevBehavior;
  }
}

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '4xl';

const SIZE_CLASSES: Record<ModalSize, string> = {
  sm: 'sm:max-w-sm',
  md: 'sm:max-w-md',
  lg: 'sm:max-w-lg',
  xl: 'sm:max-w-xl',
  '2xl': 'sm:max-w-2xl',
  '4xl': 'sm:max-w-4xl',
};

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  subtitle?: ReactNode;
  headerActions?: ReactNode;
  footer?: ReactNode;
  size?: ModalSize;
  /** Render a full-height body (useful for PDF/iframe previews) */
  fullHeight?: boolean;
  /** Remove default body padding (useful for iframes or edge-to-edge lists) */
  noBodyPadding?: boolean;
  /** Prevent closing while an async action is running */
  busy?: boolean;
  /** Ask for confirmation before closing if user has unsaved edits */
  isDirty?: boolean;
  dirtyTitle?: string;
  dirtyMessage?: string;
  /** Custom z-index class value (default 100, above header & floating tab bar) */
  zIndex?: number;
  /** Restrict overlay to mobile viewports only (e.g. mobile "Lainnya" sheet) */
  mobileOnly?: boolean;
  /** Accessible label fallback when title is omitted or non-text */
  ariaLabel?: string;
  /** Optional class override on scrollable body */
  bodyClassName?: string;
  /** Hide default close button if custom header replaces it */
  hideCloseButton?: boolean;
  children: ReactNode;
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  headerActions,
  footer,
  size = 'lg',
  fullHeight = false,
  noBodyPadding = false,
  busy = false,
  isDirty = false,
  dirtyTitle = 'Buang perubahan yang belum disimpan?',
  dirtyMessage = 'Ada perubahan yang belum kamu simpan. Jika ditutup sekarang, perubahan tersebut akan hilang.',
  zIndex = 9990,
  mobileOnly = false,
  ariaLabel,
  bodyClassName = '',
  hideCloseButton = false,
  children,
}: ModalProps) {
  const modalId = useId();
  const titleId = `${modalId}-title`;
  const panelRef = useRef<HTMLDivElement>(null);
  const prevActiveRef = useRef<HTMLElement | null>(null);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  const attemptClose = useCallback(() => {
    if (busy) return;
    if (isDirty) {
      setConfirmDiscardOpen(true);
      return;
    }
    onClose();
  }, [busy, isDirty, onClose]);

  const confirmDiscard = useCallback(() => {
    setConfirmDiscardOpen(false);
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!open) {
      setConfirmDiscardOpen(false);
      return;
    }

    prevActiveRef.current = document.activeElement as HTMLElement | null;
    modalStack.push(modalId);
    lockBodyScroll();

    // Move focus inside dialog panel safely without scrolling viewport
    const rafId = window.requestAnimationFrame(() => {
      try {
        const panel = panelRef.current;
        if (panel && !panel.contains(document.activeElement)) {
          panel.focus({ preventScroll: true });
        }
      } catch {
        // Ignore focus errors in constrained environments
      }
    });

    return () => {
      window.cancelAnimationFrame(rafId);
      const idx = modalStack.lastIndexOf(modalId);
      if (idx !== -1) modalStack.splice(idx, 1);
      unlockBodyScroll();
      try {
        prevActiveRef.current?.focus?.({ preventScroll: true });
      } catch {
        // Ignore restore errors
      }
    };
  }, [open, modalId]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (modalStack[modalStack.length - 1] !== modalId) return;
      e.preventDefault();
      e.stopPropagation();
      if (confirmDiscardOpen) {
        setConfirmDiscardOpen(false);
      } else {
        attemptClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [open, modalId, confirmDiscardOpen, attemptClose]);

  if (!open || typeof document === 'undefined') return null;

  const hasHeader = Boolean(title || subtitle || headerActions || !hideCloseButton);

  return createPortal(
    <>
      <div
        className={`${
          mobileOnly ? 'md:hidden ' : ''
        }modal-overlay flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#09182E]/50 animate-backdrop-fade`}
        style={{ zIndex }}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-label={!title ? ariaLabel || 'Dialog' : undefined}
        onClick={(e) => {
          if (e.target === e.currentTarget) attemptClose();
        }}
      >
        <div
          ref={panelRef}
          tabIndex={-1}
          className={`w-full ${SIZE_CLASSES[size]} ${
            fullHeight ? 'h-[90dvh]' : 'max-h-[90dvh]'
          } glass-modal animate-sheet-up rounded-t-[28px] sm:rounded-[28px] flex flex-col overflow-hidden focus:outline-none`}
        >
          {/* Mobile grab handle */}
          <div className="sm:hidden shrink-0 pt-2.5 pb-1 flex justify-center" aria-hidden="true">
            <div className="w-10 h-1.5 rounded-full bg-[#0F2544]/20" />
          </div>

          {/* Sticky / Fixed Header */}
          {hasHeader && (
            <div className="shrink-0 px-5 sm:px-6 pt-2.5 sm:pt-5 pb-3.5 border-b border-[#0F2544]/10 flex items-start justify-between gap-3 bg-white/55">
              <div className="min-w-0 flex-1">
                {title ? (
                  <h2
                    id={titleId}
                    className="text-[18px] sm:text-[20px] font-bold text-[#0F2544] tracking-tight leading-snug break-words"
                  >
                    {title}
                  </h2>
                ) : null}
                {subtitle ? (
                  <p className="mt-0.5 text-[14px] text-[#334E68] leading-snug break-words">
                    {subtitle}
                  </p>
                ) : null}
              </div>
              <div className="flex items-center gap-2 shrink-0 -mr-1">
                {headerActions}
                {!hideCloseButton && (
                  <button
                    type="button"
                    onClick={attemptClose}
                    disabled={busy}
                    className="w-10 h-10 rounded-full flex items-center justify-center text-[#0F2544] hover:bg-[#0F2544]/10 disabled:opacity-50 cursor-pointer press-scale shrink-0"
                    aria-label="Tutup dialog"
                  >
                    <X className="w-5 h-5" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Scrollable Body ONLY */}
          <div
            className={`flex-1 min-h-0 overflow-y-auto overscroll-contain ${
              noBodyPadding ? '' : 'px-5 sm:px-6 py-4 sm:py-5'
            } ${bodyClassName}`}
            style={
              footer
                ? undefined
                : { paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom, 0px))' }
            }
          >
            {children}
          </div>

          {/* Sticky / Fixed Footer */}
          {footer ? (
            <div
              className="shrink-0 px-5 sm:px-6 pt-3.5 border-t border-[#0F2544]/10 bg-white/65"
              style={{ paddingBottom: 'max(0.95rem, env(safe-area-inset-bottom, 0px))' }}
            >
              {footer}
            </div>
          ) : null}
        </div>
      </div>

      {/* Built-in unsaved changes confirmation overlay */}
      {confirmDiscardOpen && (
        <div
          className="modal-overlay flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#09182E]/55 animate-backdrop-fade"
          style={{ zIndex: zIndex + 20 }}
          role="alertdialog"
          aria-modal="true"
          aria-labelledby={`${modalId}-discard-title`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmDiscardOpen(false);
          }}
        >
          <div
            className="w-full sm:max-w-md glass-modal animate-sheet-up rounded-t-[28px] sm:rounded-[28px] p-5 sm:p-6"
            style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom, 0px))' }}
          >
            <div className="sm:hidden w-10 h-1.5 rounded-full bg-[#0F2544]/20 mx-auto mb-3.5" aria-hidden="true" />
            <h3
              id={`${modalId}-discard-title`}
              className="text-[19px] font-bold text-[#0F2544] tracking-tight"
            >
              {dirtyTitle}
            </h3>
            <p className="mt-2 text-[16px] text-[#334E68] leading-relaxed">{dirtyMessage}</p>
            <div className="mt-6 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmDiscardOpen(false)}
                className="ios-btn ios-btn-secondary w-full sm:w-auto"
              >
                Lanjut Edit
              </button>
              <button
                type="button"
                onClick={confirmDiscard}
                className="ios-btn ios-btn-danger w-full sm:w-auto"
              >
                Buang Perubahan
              </button>
            </div>
          </div>
        </div>
      )}
    </>,
    document.body
  );
}
