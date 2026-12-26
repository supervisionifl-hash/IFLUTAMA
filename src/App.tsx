import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { AppBackground } from './components/AppBackground';

const AdminPortal = lazy(() =>
  import('./components/admin/AdminPortal').then((m) => ({ default: m.AdminPortal }))
);
const MemberAssessmentView = lazy(() =>
  import('./components/MemberAssessmentView').then((m) => ({ default: m.MemberAssessmentView }))
);
const MemberCompleteView = lazy(() =>
  import('./components/MemberCompleteView').then((m) => ({ default: m.MemberCompleteView }))
);
const MemberDashboardView = lazy(() =>
  import('./components/MemberDashboardView').then((m) => ({ default: m.MemberDashboardView }))
);
const MemberProfileView = lazy(() =>
  import('./components/MemberProfileView').then((m) => ({ default: m.MemberProfileView }))
);
const MemberRaportView = lazy(() =>
  import('./components/MemberRaportView').then((m) => ({ default: m.MemberRaportView }))
);
const MemberRankingsView = lazy(() =>
  import('./components/MemberRankingsView').then((m) => ({ default: m.MemberRankingsView }))
);
const MemberRatersView = lazy(() =>
  import('./components/MemberRatersView').then((m) => ({ default: m.MemberRatersView }))
);
import { CopyCodeDialog } from './components/CopyCodeDialog';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MemberLoginView } from './components/MemberLoginView';
import type { MemberNavKey } from './components/MemberPortalHeader';
import { AppBootSkeleton } from './components/Skeleton';
import { Toast, type ToastMessage } from './components/Toast';
import { useAppearance } from './lib/AppearanceContext';
import { DEFAULT_SUBTITLE } from './lib/constants';
import { testConnection } from './lib/firebase';
import {
  clearMemberRatersCache,
  clearMemberSession,
  fetchMemberBundle,
  getActivePeriodInfo,
  readMemberSession,
  type MemberPortalBundle,
} from './lib/firestoreService';
import type { PortalAssignmentItem } from './lib/types';

type RoutePath = '/' | '/admin';
type MemberScreen = 'profile' | 'dashboard' | 'assess' | 'complete' | 'raters' | 'raport' | 'rankings';

function readRoute(): RoutePath {
  return window.location.pathname.startsWith('/admin') ? '/admin' : '/';
}

export default function App() {
  const { setActiveSlot } = useAppearance();
  const [route, setRoute] = useState<RoutePath>(() => readRoute());
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Public period label shown on member login
  const [loginPeriodName, setLoginPeriodName] = useState<string>(DEFAULT_SUBTITLE);

  // Member authenticated session state (no plaintext code stored)
  const [restoringSession, setRestoringSession] = useState(true);
  const [bundle, setBundle] = useState<MemberPortalBundle | null>(null);
  const [memberScreen, setMemberScreen] = useState<MemberScreen>('profile');
  const [activeAssignment, setActiveAssignment] = useState<PortalAssignmentItem | null>(null);

  // Sync active background slot (login / member / admin)
  useEffect(() => {
    if (route === '/admin') {
      setActiveSlot('admin');
    } else if (!bundle) {
      setActiveSlot('login');
    } else {
      setActiveSlot('member');
    }
  }, [route, bundle, setActiveSlot]);

  const notify = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ id: Date.now() + Math.random(), type, text });
  }, []);

  const navigate = useCallback((nextRoute: RoutePath) => {
    if (window.location.pathname !== nextRoute) {
      window.history.pushState({}, '', nextRoute);
    }
    setRoute(nextRoute);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  // Listen to browser back/forward
  useEffect(() => {
    const onPopState = () => setRoute(readRoute());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Boot check + restore member session if valid & unexpired
  useEffect(() => {
    let active = true;
    async function boot() {
      testConnection();
      try {
        const periodInfo = await getActivePeriodInfo();
        if (active && periodInfo?.name) {
          setLoginPeriodName(periodInfo.name);
        }
      } catch {
        // Keep default subtitle if period not created yet
      }

      const saved = readMemberSession();
      if (saved) {
        try {
          const fresh = await fetchMemberBundle(saved.periodId, saved.codeHash);
          if (active && fresh && fresh.portal.active) {
            setBundle({ ...fresh, session: saved });
            setMemberScreen('profile');
          } else {
            clearMemberSession();
          }
        } catch {
          clearMemberSession();
        }
      }
      if (active) setRestoringSession(false);
    }
    boot();
    return () => {
      active = false;
    };
  }, []);

  // Auto-expire active member session when timer elapses
  useEffect(() => {
    if (!bundle) return;
    const msLeft = bundle.session.expiresAt - Date.now();
    if (msLeft <= 0) {
      clearMemberRatersCache(bundle.session.periodId, bundle.session.codeHash);
      clearMemberSession();
      setBundle(null);
      setActiveAssignment(null);
      setMemberScreen('profile');
      notify('error', 'Sesi kamu sudah berakhir. Masukkan kode akses lagi untuk lanjut.');
      return;
    }
    const timer = window.setTimeout(() => {
      clearMemberRatersCache(bundle.session.periodId, bundle.session.codeHash);
      clearMemberSession();
      setBundle(null);
      setActiveAssignment(null);
      setMemberScreen('profile');
      notify('error', 'Sesi kamu berakhir otomatis. Masuk kembali dengan kode akses ya.');
    }, msLeft);
    return () => window.clearTimeout(timer);
  }, [bundle, notify]);

  const handleMemberLoginSuccess = (nextBundle: MemberPortalBundle) => {
    setBundle(nextBundle);
    setMemberScreen('profile');
    setActiveAssignment(null);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleMemberLogout = () => {
    if (bundle) {
      clearMemberRatersCache(bundle.session.periodId, bundle.session.codeHash);
    }
    clearMemberSession();
    setBundle(null);
    setActiveAssignment(null);
    setMemberScreen('profile');
  };

  const handleSelectAssignment = (assignment: PortalAssignmentItem) => {
    setActiveAssignment(assignment);
    setMemberScreen('assess');
  };

  const submittedSet = useMemo(
    () => new Set(bundle?.submittedIds ?? []),
    [bundle?.submittedIds]
  );

  const handleSubmitted = (assignmentId: string) => {
    if (!bundle) return;
    const nextSubmittedIds = Array.from(new Set([...bundle.submittedIds, assignmentId]));
    const nextSubmittedSet = new Set(nextSubmittedIds);
    const nextBundle: MemberPortalBundle = { ...bundle, submittedIds: nextSubmittedIds };
    setBundle(nextBundle);

    const nextPending = bundle.portal.assignments.find(
      (a) => !nextSubmittedSet.has(a.assignmentId)
    );

    if (nextPending) {
      notify('success', 'Penilaian terkirim! Melanjutkan ke rekan berikutnya.');
      setActiveAssignment(nextPending);
      setMemberScreen('assess');
    } else {
      notify('success', 'Seluruh penilaian telah selesai dikirim!');
      setActiveAssignment(null);
      setMemberScreen('complete');
    }
  };

  const remainingAfterCurrent = useMemo(() => {
    if (!bundle || !activeAssignment) return false;
    return bundle.portal.assignments.some(
      (a) => a.assignmentId !== activeAssignment.assignmentId && !submittedSet.has(a.assignmentId)
    );
  }, [bundle, activeAssignment, submittedSet]);

  const handleMemberNav = useCallback(
    (target: MemberNavKey) => {
      if (!bundle) return;
      setActiveAssignment(null);
      if (target === 'home') {
        setMemberScreen('profile');
      } else if (target === 'raters') {
        setMemberScreen('raters');
      } else if (target === 'rankings') {
        setMemberScreen(bundle.rankingSnapshot ? 'rankings' : 'profile');
      } else if (target === 'profile') {
        setMemberScreen('raport');
      } else {
        const allDone =
          bundle.portal.assignments.length > 0 &&
          bundle.portal.assignments.every((a) => submittedSet.has(a.assignmentId));
        setMemberScreen(allDone ? 'complete' : 'dashboard');
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [bundle, submittedSet]
  );

  return (
    <ErrorBoundary>
      <AppBackground />
      <div className="app-foreground min-h-dvh">
        {route === '/admin' ? (
          <Suspense fallback={<AppBootSkeleton />}>
            <AdminPortal onBackHome={() => navigate('/')} onNotify={notify} />
          </Suspense>
        ) : restoringSession ? (
          <AppBootSkeleton />
        ) : !bundle ? (
          <MemberLoginView
            periodName={loginPeriodName}
            onSuccess={handleMemberLoginSuccess}
            onOpenAdmin={() => navigate('/admin')}
          />
        ) : memberScreen === 'rankings' && bundle.rankingSnapshot ? (
          <Suspense fallback={<AppBootSkeleton />}>
            <MemberRankingsView
              period={bundle.period}
              memberName={bundle.portal.evaluatorName}
              peerBadge={
                bundle.portal.assignments.length > 0
                  ? `${bundle.submittedIds.length}/${bundle.portal.assignments.length}`
                  : undefined
              }
              snapshot={bundle.rankingSnapshot}
              onNavigate={handleMemberNav}
              onLogout={handleMemberLogout}
            />
          </Suspense>
        ) : memberScreen === 'raters' ? (
          <Suspense fallback={<AppBootSkeleton />}>
            <MemberRatersView
              period={bundle.period}
              codeHash={bundle.session.codeHash}
              memberName={bundle.portal.evaluatorName}
              peerBadge={
                bundle.portal.assignments.length > 0
                  ? `${bundle.submittedIds.length}/${bundle.portal.assignments.length}`
                  : undefined
              }
              showRankings={Boolean(bundle.rankingSnapshot)}
              onNavigate={handleMemberNav}
              onLogout={handleMemberLogout}
              onNotify={notify}
            />
          </Suspense>
        ) : memberScreen === 'raport' ? (
          <Suspense fallback={<AppBootSkeleton />}>
            <MemberRaportView
              period={bundle.period}
              codeHash={bundle.session.codeHash}
              portal={bundle.portal}
              submittedCount={bundle.submittedIds.length}
              peerBadge={
                bundle.portal.assignments.length > 0
                  ? `${bundle.submittedIds.length}/${bundle.portal.assignments.length}`
                  : undefined
              }
              showRankings={Boolean(bundle.rankingSnapshot)}
              onNavigate={handleMemberNav}
              onBack={() => setMemberScreen('profile')}
              onLogout={handleMemberLogout}
              onNotify={notify}
            />
          </Suspense>
        ) : memberScreen === 'assess' && activeAssignment ? (
          <Suspense fallback={<AppBootSkeleton />}>
            <MemberAssessmentView
              period={bundle.period}
              codeHash={bundle.session.codeHash}
              portal={bundle.portal}
              assignment={activeAssignment}
              alreadySubmitted={submittedSet.has(activeAssignment.assignmentId)}
              submittedCount={bundle.submittedIds.length}
              currentSubmittedIds={bundle.submittedIds}
              totalCount={bundle.portal.assignments.length}
              hasNextPending={remainingAfterCurrent}
              onBack={() => {
                setActiveAssignment(null);
                setMemberScreen('dashboard');
              }}
              onSubmitted={handleSubmitted}
            />
          </Suspense>
        ) : memberScreen === 'complete' ? (
          <Suspense fallback={<AppBootSkeleton />}>
            <MemberCompleteView
              periodName={bundle.period.name}
              evaluatorName={bundle.portal.evaluatorName}
              totalCount={bundle.portal.assignments.length}
              showRatersMenu={Boolean(bundle.period.allowMemberSeeRaters)}
              showRankings={Boolean(bundle.rankingSnapshot)}
              onViewList={() => setMemberScreen('dashboard')}
              onNavigate={handleMemberNav}
              onLogout={handleMemberLogout}
            />
          </Suspense>
        ) : memberScreen === 'dashboard' ? (
          <Suspense fallback={<AppBootSkeleton />}>
            <MemberDashboardView
              period={bundle.period}
              portal={bundle.portal}
              submittedIds={bundle.submittedIds}
              showRankings={Boolean(bundle.rankingSnapshot)}
              onSelectAssignment={handleSelectAssignment}
              onNavigate={handleMemberNav}
              onBackProfile={() => setMemberScreen('profile')}
              onLogout={handleMemberLogout}
            />
          </Suspense>
        ) : (
          <Suspense fallback={<AppBootSkeleton />}>
            <MemberProfileView
              period={bundle.period}
              codeHash={bundle.session.codeHash}
              portal={bundle.portal}
              submittedCount={bundle.submittedIds.length}
              showRankings={Boolean(bundle.rankingSnapshot)}
              onNavigate={handleMemberNav}
              onLogout={handleMemberLogout}
            />
          </Suspense>
        )}
      </div>

      <CopyCodeDialog />
      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </ErrorBoundary>
  );
}
