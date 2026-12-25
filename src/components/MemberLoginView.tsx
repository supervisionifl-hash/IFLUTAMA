import { ArrowRight, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { MAX_LOGIN_ATTEMPTS } from '../lib/constants';
import { useCopy } from '../lib/CopyContext';
import { formatReadableError } from '../lib/firebase';
import { loginMemberWithCode, type MemberPortalBundle } from '../lib/firestoreService';
import { formatCountdown, getLoginAttemptState } from '../lib/utils';
import { BrandLogo } from './BrandLogo';

interface MemberLoginViewProps {
  periodName: string;
  onSuccess: (bundle: MemberPortalBundle) => void;
  onOpenAdmin: () => void;
}

export function MemberLoginView({ periodName, onSuccess, onOpenAdmin }: MemberLoginViewProps) {
  const { t } = useCopy();
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lockUntil, setLockUntil] = useState<number>(() => getLoginAttemptState().lockUntil);
  const [attemptsUsed, setAttemptsUsed] = useState<number>(() => getLoginAttemptState().count);
  const [now, setNow] = useState<number>(() => Date.now());

  const remainingLockMs = Math.max(0, lockUntil - now);
  const isLocked = remainingLockMs > 0;

  useEffect(() => {
    if (!isLocked) return;
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= lockUntil) {
        setLockUntil(0);
        setAttemptsUsed(0);
        setError(null);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isLocked, lockUntil]);

  const handleChange = (raw: string) => {
    const digitsOnly = raw.replace(/\D/g, '').slice(0, 5);
    setCode(digitsOnly);
    if (error) setError(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isLocked || loading) return;

    if (code.length !== 5) {
      setError('Kode harus 5 digit angka. Cek lagi angka yang kamu masukkan ya.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const bundle = await loginMemberWithCode(code);
      onSuccess(bundle);
    } catch (err) {
      const nextState = getLoginAttemptState();
      setLockUntil(nextState.lockUntil);
      setAttemptsUsed(nextState.count);
      setError(formatReadableError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col">
      <header className="sticky top-0 z-30 glass-header safe-top-pad">
        <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogo size="sm" />
            <span className="text-[16px] font-bold text-[#0F2544] tracking-tight whitespace-nowrap truncate">
              {t('app_title')}
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenAdmin}
            className="min-h-[44px] px-4 rounded-full text-[15px] font-semibold text-[#0F2544] hover:bg-[#0F2544]/[0.08] whitespace-nowrap shrink-0 cursor-pointer press-scale"
          >
            {t('login_admin_btn')}
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 py-8 sm:py-12 animate-page-enter">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-7 items-stretch">
          {/* Intro Panel (Navy Glass) */}
          <section
            className="lg:col-span-6 flex flex-col justify-between ios-card-navy text-white p-7 sm:p-9 animate-card-enter"
            style={{ ['--stagger' as string]: 0 }}
          >
            <div>
              <div className="flex items-center gap-3.5 mb-6">
                <BrandLogo size="lg" inverted />
                <p className="text-[14px] font-semibold text-[#5EEAD4]">
                  {periodName}
                </p>
              </div>
              <h1 className="text-[28px] sm:text-[32px] font-bold leading-[1.18] tracking-tight">
                {t('login_hero_title')}
              </h1>
              <p className="mt-4 text-[16px] text-white/90 leading-relaxed">
                {t('login_hero_desc')}
              </p>
            </div>

            <div className="mt-8 pt-5 border-t border-white/20 flex items-center gap-2.5 text-[14px] text-white/90">
              <ShieldCheck className="w-5 h-5 text-[#5EEAD4] shrink-0" />
              <span>{t('login_hero_badge')}</span>
            </div>
          </section>

          {/* Login Form Panel (Glass Card) */}
          <section
            className="lg:col-span-6 ios-card-form p-7 sm:p-9 flex flex-col justify-center animate-card-enter"
            style={{ ['--stagger' as string]: 1 }}
          >
            <div className="flex items-center gap-2 text-[#0B6B63]">
              <KeyRound className="w-5 h-5" />
              <span className="text-[14px] font-semibold">{t('login_form_kicker')}</span>
            </div>

            <h2 className="mt-2.5 text-[24px] font-bold text-[#0F2544] tracking-tight leading-snug">
              {t('login_form_title')}
            </h2>
            <p className="mt-2 text-[16px] text-[#334E68] leading-relaxed">
              {t('login_form_desc')}
            </p>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
              <div>
                <label
                  htmlFor="member-code-input"
                  className="block text-[14px] font-semibold text-[#0F2544] mb-2"
                >
                  {t('login_code_label')}
                </label>
                <input
                  id="member-code-input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={5}
                  disabled={isLocked || loading}
                  value={code}
                  onChange={(e) => handleChange(e.target.value)}
                  placeholder="Contoh: 00101"
                  aria-invalid={Boolean(error)}
                  className="ios-input min-h-[60px] text-center font-mono text-[26px] font-semibold tracking-[0.42em] placeholder:text-[#5C6E86] placeholder:tracking-normal placeholder:text-[16px] placeholder:font-sans tabular-nums disabled:opacity-60"
                />
              </div>

              {isLocked && (
                <div
                  className="flex items-start gap-3 p-4 rounded-[18px] bg-[#FEF2F2]/85 border border-[#FECACA] text-[#991B1B]"
                  role="alert"
                >
                  <Lock className="w-5 h-5 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-[15px] font-bold">Akses dijeda sementara</p>
                    <p className="mt-1 text-[14px] leading-relaxed">
                      Kamu sudah terlalu sering mencoba kode yang salah. Tunggu{' '}
                      <span className="font-mono font-bold tabular-nums">
                        {formatCountdown(remainingLockMs)}
                      </span>{' '}
                      lalu coba lagi.
                    </p>
                  </div>
                </div>
              )}

              {!isLocked && error && (
                <div
                  className="p-4 rounded-[18px] bg-[#FEF2F2]/85 border border-[#FECACA] text-[#991B1B]"
                  role="alert"
                >
                  <p className="text-[15px] font-medium leading-snug">{error}</p>
                  {attemptsUsed > 0 && (
                    <p className="mt-1.5 text-[13px] text-[#991B1B]">
                      Sisa percobaan: {MAX_LOGIN_ATTEMPTS - attemptsUsed} kali sebelum jeda 10 menit.
                    </p>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={isLocked || loading || code.length !== 5}
                className="ios-btn ios-btn-primary w-full min-h-[54px]"
              >
                {loading ? (
                  <span>Memeriksa kodemu...</span>
                ) : (
                  <>
                    <span>{t('login_submit_btn')}</span>
                    <ArrowRight className="w-5 h-5" />
                  </>
                )}
              </button>
            </form>

            <p className="mt-6 text-[14px] text-[#334E68] leading-relaxed">
              {t('login_forgot_help')}
            </p>
          </section>
        </div>
      </main>

      <footer className="w-full max-w-5xl mx-auto px-4 sm:px-6 pb-8 pt-2 flex flex-col sm:flex-row items-center justify-between gap-2 text-[14px] text-[#1E3454]">
        <span>{t('member_closing_text')}</span>
        <button
          type="button"
          onClick={onOpenAdmin}
          className="min-h-[44px] px-2 hover:text-[#0F2544] underline underline-offset-4 cursor-pointer"
        >
          Panel Supervision &amp; Recruitment (HRD)
        </button>
      </footer>
    </div>
  );
}
