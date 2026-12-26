import { AlertCircle, ArrowLeft, LogOut } from 'lucide-react';
import { APP_TITLE, PRIMARY_ADMIN_EMAILS } from '../../lib/constants';
import { BrandLogo } from '../BrandLogo';

interface AdminLoginViewProps {
  loading: boolean;
  error: string | null;
  unauthorizedEmail: string | null;
  onGoogleSignIn: () => void;
  onSignOut: () => void;
  onBackHome: () => void;
}

export function AdminLoginView({
  loading,
  error,
  unauthorizedEmail,
  onGoogleSignIn,
  onSignOut,
  onBackHome,
}: AdminLoginViewProps) {
  return (
    <div className="min-h-dvh flex flex-col">
      <header className="sticky top-0 z-30 glass-header safe-top-pad">
        <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <BrandLogo size="sm" />
            <span className="text-[16px] font-bold text-[#0F2544]">{APP_TITLE}</span>
          </div>
          <button
            type="button"
            onClick={onBackHome}
            className="min-h-[44px] px-3.5 rounded-full inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#334E68] hover:text-[#0F2544] hover:bg-[#0F2544]/[0.06] cursor-pointer press-scale"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Halaman Anggota</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 py-10 animate-page-enter">
        <div className="w-full max-w-md ios-card p-7 sm:p-9 animate-card-enter">
          <BrandLogo size="lg" />

          {unauthorizedEmail ? (
            <>
              <h1 className="mt-5 text-[28px] font-bold text-[#0F2544] tracking-tight leading-tight">
                Akses belum diizinkan
              </h1>
              <p className="mt-2.5 text-[16px] text-[#4A5D75] leading-relaxed">
                Akun <strong className="text-[#0F2544]">{unauthorizedEmail}</strong> belum terdaftar
                sebagai pengelola Supervision &amp; Recruitment (HRD). Masuk dengan akun utama ({PRIMARY_ADMIN_EMAILS.join(' atau ')}).
              </p>
              <div className="mt-7 space-y-3">
                <button
                  type="button"
                  onClick={onSignOut}
                  className="ios-btn ios-btn-navy w-full"
                >
                  <LogOut className="w-5 h-5" />
                  <span>Ganti Akun Google</span>
                </button>
                <button
                  type="button"
                  onClick={onBackHome}
                  className="ios-btn ios-btn-secondary w-full"
                >
                  Kembali ke Halaman Anggota
                </button>
              </div>
            </>
          ) : (
            <>
              <h1 className="mt-5 text-[28px] font-bold text-[#0F2544] tracking-tight leading-tight">
                Masuk Supervision &amp; Recruitment (HRD)
              </h1>
              <p className="mt-2.5 text-[16px] text-[#4A5D75] leading-relaxed">
                Gunakan akun Google Supervision &amp; Recruitment (HRD) untuk mengelola anggota, memantau progres, dan menerbitkan raport.
              </p>

              {error && (
                <div
                  className="mt-5 flex items-start gap-3 p-4 rounded-[18px] bg-[#FEF2F2] border border-[#FECACA] text-[15px] text-[#991B1B]"
                  role="alert"
                >
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="button"
                disabled={loading}
                onClick={onGoogleSignIn}
                className="mt-7 ios-btn ios-btn-navy w-full min-h-[54px]"
              >
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                <span>{loading ? 'Menghubungkan...' : 'Masuk dengan Google'}</span>
              </button>

              <p className="mt-5 text-[13px] text-[#52637A] leading-relaxed">
                Khusus email Supervision &amp; Recruitment (HRD) yang diizinkan. Admin utama: <span className="font-mono">{PRIMARY_ADMIN_EMAILS.join(', ')}</span>
              </p>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
