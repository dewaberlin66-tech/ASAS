import { useCallback, useEffect, useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { AsasLogo } from './components/AsasLogo.tsx';
import { OfflineBanner } from './components/OfflineBanner.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { StudentFlow } from './components/StudentFlow.tsx';
import { requestPersistentStorage } from './utils/idbStorage.ts';
import { getPendingMutationCount } from './utils/offlineAdminStore.ts';
import {
  flushPendingSecurityLogs,
  flushPendingStudentSubmissions,
  getCachedStudentSchoolName,
  getPendingStudentSubmissionCount,
  saveCachedStudentSchoolName,
} from './utils/offlineStudentStore.ts';

type AppMode = 'student' | 'admin';

export default function App() {
  const [mode, setMode] = useState<AppMode>('student');
  const [schoolName, setSchoolName] = useState('SMP Negeri 10 Paguyaman');
  const [pendingCount, setPendingCount] = useState(0);
  const [studentPendingCount, setStudentPendingCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);

  const refreshAllPendingCounts = useCallback(async () => {
    const [adminPending, studentPending] = await Promise.all([
      getPendingMutationCount().catch(() => 0),
      getPendingStudentSubmissionCount().catch(() => 0),
    ]);
    setPendingCount(adminPending);
    setStudentPendingCount(studentPending);
  }, []);

  useEffect(() => {
    void requestPersistentStorage();

    fetch('/api/student/config')
      .then((res) => res.json())
      .then((data: { schoolName?: string }) => {
        if (data.schoolName) {
          setSchoolName(data.schoolName);
          void saveCachedStudentSchoolName(data.schoolName);
        }
      })
      .catch(() => {
        getCachedStudentSchoolName()
          .then((cached) => {
            if (cached) setSchoolName(cached);
          })
          .catch(() => undefined);
      });

    void refreshAllPendingCounts();

    const syncStudentQueues = async () => {
      if (!navigator.onLine) return;
      const count = await getPendingStudentSubmissionCount().catch(() => 0);
      if (count > 0) {
        setIsSyncing(true);
        await flushPendingStudentSubmissions().catch(() => 0);
        await flushPendingSecurityLogs().catch(() => 0);
        setIsSyncing(false);
      } else {
        await flushPendingSecurityLogs().catch(() => 0);
      }
      await refreshAllPendingCounts();
    };

    const onOnline = () => {
      void syncStudentQueues();
    };
    const onPendingChanged = () => {
      void refreshAllPendingCounts();
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('asas-pending-changed', onPendingChanged);
    void syncStudentQueues();

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('asas-pending-changed', onPendingChanged);
    };
  }, [refreshAllPendingCounts]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <div className="shrink-0">
            <AsasLogo size="sm" subtitle={schoolName} />
          </div>

          <nav className="hidden sm:flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => setMode('student')}
              className={`whitespace-nowrap shrink-0 transition cursor-pointer ${
                mode === 'student'
                  ? 'font-bold text-blue-700'
                  : 'hover:text-slate-900'
              }`}
            >
              Portal Siswa
            </button>
            <button
              type="button"
              onClick={() => setMode('admin')}
              className={`whitespace-nowrap shrink-0 transition cursor-pointer ${
                mode === 'admin'
                  ? 'font-bold text-blue-700'
                  : 'hover:text-slate-900'
              }`}
            >
              Guru &amp; Administrator
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => setMode(mode === 'student' ? 'admin' : 'student')}
              className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {mode === 'student' ? 'Mode Guru' : 'Mode Siswa'}
            </button>
          </div>
        </div>
      </header>

      <OfflineBanner
        pendingCount={pendingCount}
        studentPendingCount={studentPendingCount}
        isSyncing={isSyncing}
      />

      {mode === 'student' ? (
        <StudentFlow
          schoolName={schoolName}
          onEnterAdmin={() => setMode('admin')}
        />
      ) : (
        <AdminDashboard
          onBackToStudent={() => setMode('student')}
          onSchoolNameUpdated={(name) => setSchoolName(name)}
          onPendingCountChanged={(c) => {
            setPendingCount(c);
            void refreshAllPendingCounts();
          }}
          onSyncingChanged={setIsSyncing}
        />
      )}
    </div>
  );
}
