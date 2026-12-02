import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CloudOff,
  CopyPlus,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  FolderUp,
  HardDrive,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Settings,
  ShieldAlert,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus.ts';
import { SUBJECT_NAMES, normalizeSubjectName } from '../constants/subjects.ts';
import type {
  AuthUser,
  BankQuestion,
  Exam,
  Question,
  SchoolProfile,
  SecurityLog,
  Submission,
} from '../types.ts';
import { exportSubmissionsToExcel, exportSubmissionsToPdf } from '../utils/exportResults.ts';
import { getStorageStatus, requestPersistentStorage } from '../utils/idbStorage.ts';
import {
  canAuthUserAccessBank,
  canAuthUserAccessExam,
  canAuthUserAccessSubmission,
  deleteBankQuestionOffline,
  deleteExamOffline,
  deleteQuestionOffline,
  getCachedBankQuestions,
  getCachedExams,
  getCachedQuestionsForExam,
  getCachedQuestionsMap,
  getCachedSchoolProfile,
  getCachedSecurityLogs,
  getCachedSubmissions,
  getOfflineSubmissions,
  getPendingMutationCount,
  getPendingMutations,
  hasOfflineAdminVerifier,
  hasOfflineTeacherVerifier,
  importBankToExamOffline,
  isLikelyNetworkFailure,
  reorderQuestionsOffline,
  saveBankQuestionOffline,
  saveCachedBankQuestions,
  saveCachedExams,
  saveCachedQuestionsForExam,
  saveCachedSchoolProfile,
  saveCachedSecurityLogs,
  saveCachedSubmissions,
  saveExamOffline,
  saveManualGradeOffline,
  saveOfflineAdminVerifier,
  saveOfflineTeacherVerifier,
  saveQuestionOffline,
  syncPendingAdminMutations,
  verifyOfflineAdminPasscode,
  verifyOfflineTeacherPasscode,
} from '../utils/offlineAdminStore.ts';
import {
  exportFullAdminBackup,
  exportOfflineExamPackage,
  importFullAdminBackupFile,
  importStudentAnswerFiles,
} from '../utils/offlinePackages.ts';
import {
  flushPendingSecurityLogs,
  flushPendingStudentSubmissions,
  getPendingStudentSubmissions,
  saveStudentAccessVerifier,
} from '../utils/offlineStudentStore.ts';
import { gradeSubmission } from '../utils/scoringEngine.ts';
import { AndroidGuidesView } from './AndroidGuidesView.tsx';
import { AsasLogo } from './AsasLogo.tsx';
import { ExamFormModal } from './ExamFormModal.tsx';
import { PdfExportModal } from './PdfExportModal.tsx';
import { QuestionEditorModal } from './QuestionEditorModal.tsx';
import { StudentSubmissionDetailModal } from './StudentSubmissionDetailModal.tsx';
import { SubjectPackagesWorkspace } from './SubjectPackagesWorkspace.tsx';
import { TeacherManagementPanel } from './TeacherManagementPanel.tsx';

type AdminTab = 'exams' | 'bank' | 'results' | 'security' | 'settings' | 'android';
type ExamsSubView = 'packages' | 'classic';

interface AdminDashboardProps {
  onBackToStudent: () => void;
  onSchoolNameUpdated: (name: string) => void;
  onPendingCountChanged: (count: number) => void;
  onSyncingChanged: (syncing: boolean) => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  onBackToStudent,
  onSchoolNameUpdated,
  onPendingCountChanged,
  onSyncingChanged,
}) => {
  const isOnline = useOnlineStatus();

  // Auth & first-run state
  const [token, setToken] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [offlineSession, setOfflineSession] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [hasLocalVerifier, setHasLocalVerifier] = useState(false);
  const [loginRole, setLoginRole] = useState<'admin' | 'teacher'>('admin');
  const [usernameInput, setUsernameInput] = useState('');
  const [passcodeInput, setPasscodeInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  // Dashboard State
  const [tab, setTab] = useState<AdminTab>('exams');
  const [examsSubView, setExamsSubView] = useState<ExamsSubView>('packages');
  const [exams, setExams] = useState<Exam[]>([]);
  const [selectedExamId, setSelectedExamId] = useState<string>('');
  const [questions, setQuestions] = useState<Question[]>([]);
  const [questionsMap, setQuestionsMap] = useState<Record<string, Question[]>>({});
  const [bankQuestions, setBankQuestions] = useState<BankQuestion[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [securityLogs, setSecurityLogs] = useState<SecurityLog[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  // Exam form modal
  const [examModalOpen, setExamModalOpen] = useState(false);
  const [editingExam, setEditingExam] = useState<Exam | null>(null);
  const [examDefaultSubject, setExamDefaultSubject] = useState<string>('IPA');
  const [examLockSubject, setExamLockSubject] = useState<boolean>(false);

  // Question modal
  const [qModalOpen, setQModalOpen] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState<Question | null>(null);
  const [qModalBankMode, setQModalBankMode] = useState(false);

  // Bank import modal
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [selectedBankIds, setSelectedBankIds] = useState<string[]>([]);

  // Detail & Manual grading modal
  const [gradingSubmission, setGradingSubmission] = useState<Submission | null>(null);

  // PDF export modal
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [pdfModalOptions, setPdfModalOptions] = useState<{
    subject?: string;
    examId?: string;
    submissionId?: string;
    mode: 'single' | 'all';
  }>({ mode: 'all' });

  // Settings & Offline Backup
  const [schoolNameSetting, setSchoolNameSetting] = useState('SMP Negeri 10 Paguyaman');
  const [schoolAddressSetting, setSchoolAddressSetting] = useState(
    'Kecamatan Paguyaman, Kabupaten Boalemo, Gorontalo'
  );
  const [schoolPhoneSetting, setSchoolPhoneSetting] = useState('');
  const [schoolNpsnSetting, setSchoolNpsnSetting] = useState('');
  const [headmasterNameSetting, setHeadmasterNameSetting] = useState('');
  const [newStudentCode, setNewStudentCode] = useState('');
  const [newAdminPasscode, setNewAdminPasscode] = useState('');
  const [settingsMsg, setSettingsMsg] = useState<string | null>(null);
  const [storageInfo, setStorageInfo] = useState<{
    persisted: boolean;
    usageMB: number;
    quotaMB: number;
  }>({ persisted: false, usageMB: 0, quotaMB: 0 });
  const [backupBusy, setBackupBusy] = useState(false);

  const refreshPendingCounter = useCallback(async () => {
    const count = await getPendingMutationCount();
    setPendingCount(count);
    onPendingCountChanged(count);
    window.dispatchEvent(new Event('asas-pending-changed'));
  }, [onPendingCountChanged]);

  useEffect(() => {
    void refreshPendingCounter();
    hasOfflineAdminVerifier().then(setHasLocalVerifier);
    getStorageStatus().then(setStorageInfo).catch(() => undefined);
    getCachedSchoolProfile()
      .then((cachedProfile) => {
        if (cachedProfile) {
          setSchoolNameSetting(cachedProfile.schoolName);
          setSchoolAddressSetting(cachedProfile.schoolAddress || '');
          setSchoolPhoneSetting(cachedProfile.schoolPhone || '');
          setSchoolNpsnSetting(cachedProfile.schoolNpsn || '');
          setHeadmasterNameSetting(cachedProfile.headmasterName || '');
        }
      })
      .catch(() => undefined);

    fetch('/api/admin/status')
      .then((res) => res.json())
      .then((data: { configured?: boolean; schoolName?: string; schoolProfile?: SchoolProfile }) => {
        setConfigured(Boolean(data.configured));
        if (data.schoolProfile) {
          setSchoolNameSetting(data.schoolProfile.schoolName);
          setSchoolAddressSetting(data.schoolProfile.schoolAddress || '');
          setSchoolPhoneSetting(data.schoolProfile.schoolPhone || '');
          setSchoolNpsnSetting(data.schoolProfile.schoolNpsn || '');
          setHeadmasterNameSetting(data.schoolProfile.headmasterName || '');
          void saveCachedSchoolProfile(data.schoolProfile);
        } else if (data.schoolName) {
          setSchoolNameSetting(data.schoolName);
        }
      })
      .catch(() => {
        // Offline saat memeriksa status server -> izinkan login offline jika pernah aktivasi
        setConfigured(true);
      });
  }, [refreshPendingCounter]);

  const loadQuestionsForExam = useCallback(
    async (examId: string, activeToken: string | null) => {
      if (!examId) {
        setQuestions([]);
        return;
      }
      const pendingMut = await getPendingMutations().catch(() => []);
      const hasPendingForExam = pendingMut.some(
        (m) => 'examId' in m && m.examId === examId
      );

      if (activeToken && navigator.onLine && !examId.startsWith('local-exam-') && !hasPendingForExam) {
        try {
          const res = await fetch(
            `/api/admin/exams/${encodeURIComponent(examId)}/questions`,
            { headers: { Authorization: `Bearer ${activeToken}` } }
          );
          if (res.ok) {
            const data = (await res.json()) as { questions: Question[] };
            const pendingLocal = (await getCachedQuestionsForExam(examId)).filter(
              (q) => q.syncPending && q.id.startsWith('local-q-')
            );
            const merged = [...data.questions, ...pendingLocal];
            setQuestions(merged);
            setQuestionsMap((prev) => ({ ...prev, [examId]: merged }));
            await saveCachedQuestionsForExam(examId, merged);
            return;
          }
        } catch {
          // Fallback ke cache lokal
        }
      }
      const cached = await getCachedQuestionsForExam(examId);
      setQuestions(cached);
      setQuestionsMap((prev) => ({ ...prev, [examId]: cached }));
    },
    []
  );

  const buildMergedSubmissions = useCallback(
    async (
      serverSubmissions?: Submission[],
      userOverride?: AuthUser | null,
      visibleExamIds?: Set<string>
    ): Promise<Submission[]> => {
      const [cachedSubs, offlineSubs, studentPending, examsList, qMap] = await Promise.all([
        getCachedSubmissions(),
        getOfflineSubmissions(),
        getPendingStudentSubmissions(),
        getCachedExams(),
        getCachedQuestionsMap(),
      ]);

      const activeUser = userOverride !== undefined ? userOverride : authUser;
      const accessibleExams = examsList.filter((e) => canAuthUserAccessExam(activeUser, e));
      const examIdSet = visibleExamIds ?? new Set(accessibleExams.map((e) => e.id));

      const baseSubs = serverSubmissions ?? cachedSubs;
      const seenClientIds = new Set<string>();
      const merged: Submission[] = [];

      for (const s of offlineSubs) {
        const cid = s.clientSubmissionId || s.id;
        if (!seenClientIds.has(cid)) {
          seenClientIds.add(cid);
          if (canAuthUserAccessSubmission(activeUser, s, examIdSet)) {
            merged.push({ ...s, syncPending: true });
          }
        }
      }

      for (const ps of studentPending) {
        if (seenClientIds.has(ps.clientSubmissionId)) continue;
        seenClientIds.add(ps.clientSubmissionId);
        const exam = examsList.find(
          (e) => e.id === ps.payload.examId || e.clientId === ps.payload.examId
        );
        const qs = qMap[ps.payload.examId] || (exam ? qMap[exam.id] : []) || [];
        const graded = gradeSubmission(qs, ps.payload.answers || {});
        const pct =
          graded.maxScore > 0
            ? Number(((graded.autoScore / graded.maxScore) * 100).toFixed(2))
            : 0;
        const built: Submission = {
          id: ps.clientSubmissionId,
          clientSubmissionId: ps.clientSubmissionId,
          examId: ps.payload.examId,
          examTitle: ps.examTitle || exam?.title || 'Ujian Perangkat Lokal',
          examSubject: ps.payload.subject || exam?.subject || 'Umum',
          studentName: ps.payload.studentName,
          nis: ps.payload.nis,
          className: ps.payload.className,
          schoolName: ps.payload.schoolName,
          subject: ps.payload.subject,
          startedAt: ps.payload.startedAt,
          submittedAt: ps.payload.submittedAt,
          elapsedSeconds: ps.payload.elapsedSeconds,
          answers: ps.payload.answers,
          questionBreakdown: graded.breakdown,
          autoScore: graded.autoScore,
          manualScore: 0,
          totalScore: graded.autoScore,
          maxScore: graded.maxScore,
          percentage: pct,
          violationCount: ps.payload.violationCount,
          status: graded.needsReview ? 'needs_review' : 'graded',
          syncPending: true,
        };
        if (canAuthUserAccessSubmission(activeUser, built, examIdSet)) {
          merged.push(built);
        }
      }

      for (const s of baseSubs) {
        const cid = s.clientSubmissionId || s.id;
        if (!seenClientIds.has(cid)) {
          seenClientIds.add(cid);
          if (canAuthUserAccessSubmission(activeUser, s, examIdSet)) {
            merged.push(s);
          }
        }
      }

      return merged;
    },
    [authUser]
  );

  const loadAllAdminData = useCallback(
    async (activeToken: string | null, userOverride?: AuthUser | null) => {
      const activeUser = userOverride !== undefined ? userOverride : authUser;

      // 1. Jika online dan punya token, sinkronkan dulu seluruh antrean perubahan offline sebelum mengambil data terbaru
      if (activeToken && navigator.onLine) {
        const pendingBefore = await getPendingMutationCount();
        if (pendingBefore > 0) {
          onSyncingChanged(true);
          const syncRes = await syncPendingAdminMutations(activeToken);
          await flushPendingStudentSubmissions().catch(() => 0);
          await flushPendingSecurityLogs().catch(() => 0);
          onSyncingChanged(false);
          if (syncRes.syncedCount > 0 || syncRes.syncedSubmissionsCount > 0) {
            setSyncNotice(
              `Sinkronisasi berhasil: ${syncRes.syncedCount} data soal/ujian dan ${syncRes.syncedSubmissionsCount} jawaban siswa tersimpan ke server.`
            );
          }
        } else {
          await flushPendingStudentSubmissions().catch(() => 0);
          await flushPendingSecurityLogs().catch(() => 0);
        }
      }

      await refreshPendingCounter();
      const pendingMutations = await getPendingMutations().catch(() => []);
      const examsWithPendingMutations = new Set<string>(
        pendingMutations.flatMap((m) => ('examId' in m ? [m.examId] : []))
      );

      // 2. Muat Paket Ujian (online -> cache, offline/gateway error -> baca cache sesuai hak akses)
      let loadedExams: Exam[] = [];
      const cachedAllExams = await getCachedExams();
      if (activeToken && navigator.onLine) {
        try {
          const res = await fetch('/api/admin/exams', {
            headers: { Authorization: `Bearer ${activeToken}` },
          });
          if (res.ok) {
            const data = (await res.json()) as { exams: Exam[] };
            const unSyncedLocalExams = cachedAllExams.filter(
              (e) => e.syncPending && e.id.startsWith('local-exam-') && canAuthUserAccessExam(activeUser, e)
            );
            loadedExams = [...unSyncedLocalExams, ...data.exams];
            if (activeUser?.role === 'teacher') {
              const otherCached = cachedAllExams.filter((e) => !canAuthUserAccessExam(activeUser, e));
              await saveCachedExams([...loadedExams, ...otherCached]);
            } else {
              await saveCachedExams(loadedExams);
            }
          } else {
            loadedExams = cachedAllExams.filter((e) => canAuthUserAccessExam(activeUser, e));
          }
        } catch {
          loadedExams = cachedAllExams.filter((e) => canAuthUserAccessExam(activeUser, e));
        }
      } else {
        loadedExams = cachedAllExams.filter((e) => canAuthUserAccessExam(activeUser, e));
      }
      setExams(loadedExams);

      const visibleExamIdSet = new Set(loadedExams.map((e) => e.id));
      const targetExamId =
        selectedExamId && loadedExams.some((e) => e.id === selectedExamId)
          ? selectedExamId
          : loadedExams[0]?.id || '';
      if (targetExamId !== selectedExamId) {
        setSelectedExamId(targetExamId);
      }

      // Prefetch & cache soal untuk semua ujian saat online supaya siap jika mendadak offline!
      const initialMap = await getCachedQuestionsMap();
      setQuestionsMap(initialMap);

      if (activeToken && navigator.onLine && loadedExams.length > 0) {
        await Promise.all(
          loadedExams.map(async (ex) => {
            if (ex.id.startsWith('local-exam-') || examsWithPendingMutations.has(ex.id)) {
              return;
            }
            try {
              const r = await fetch(`/api/admin/exams/${encodeURIComponent(ex.id)}/questions`, {
                headers: { Authorization: `Bearer ${activeToken}` },
              });
              if (!r.ok) return;
              const d = (await r.json()) as { questions?: Question[] };
              if (d?.questions) {
                const localPending = (await getCachedQuestionsForExam(ex.id)).filter(
                  (q) => q.syncPending && q.id.startsWith('local-q-')
                );
                const merged = [...d.questions, ...localPending];
                await saveCachedQuestionsForExam(ex.id, merged);
                setQuestionsMap((prev) => ({ ...prev, [ex.id]: merged }));
                if (ex.id === targetExamId) {
                  setQuestions(merged);
                }
              }
            } catch {
              // Abaikan jika gagal per ujian; cache lokal tetap aman
            }
          })
        );
      }

      if (targetExamId) {
        await loadQuestionsForExam(targetExamId, activeToken);
      } else {
        setQuestions([]);
      }

      // 3. Muat Bank Soal
      const cachedAllBank = await getCachedBankQuestions();
      if (activeToken && navigator.onLine) {
        try {
          const res = await fetch('/api/admin/bank-questions', {
            headers: { Authorization: `Bearer ${activeToken}` },
          });
          if (res.ok) {
            const data = (await res.json()) as { bankQuestions: BankQuestion[] };
            const localPendingBank = cachedAllBank.filter(
              (b) => b.syncPending && b.id.startsWith('local-bank-') && canAuthUserAccessBank(activeUser, b)
            );
            const mergedBank = [...localPendingBank, ...data.bankQuestions];
            setBankQuestions(mergedBank);
            if (activeUser?.role === 'teacher') {
              const otherBank = cachedAllBank.filter((b) => !canAuthUserAccessBank(activeUser, b));
              await saveCachedBankQuestions([...mergedBank, ...otherBank]);
            } else {
              await saveCachedBankQuestions(mergedBank);
            }
          } else {
            setBankQuestions(cachedAllBank.filter((b) => canAuthUserAccessBank(activeUser, b)));
          }
        } catch {
          setBankQuestions(cachedAllBank.filter((b) => canAuthUserAccessBank(activeUser, b)));
        }
      } else {
        setBankQuestions(cachedAllBank.filter((b) => canAuthUserAccessBank(activeUser, b)));
      }

      // 4. Muat Hasil Ujian, Log Keamanan & Pengaturan (cache ke IndexedDB agar tetap tersedia saat mati internet)
      if (activeToken && navigator.onLine) {
        try {
          const subRes = await fetch('/api/admin/submissions', {
            headers: { Authorization: `Bearer ${activeToken}` },
          });
          if (subRes.ok) {
            const d = (await subRes.json()) as { submissions?: Submission[] };
            const serverSubs = d?.submissions || [];
            if (activeUser?.role === 'teacher') {
              const prevCached = await getCachedSubmissions();
              const otherSubs = prevCached.filter(
                (s) => !canAuthUserAccessSubmission(activeUser, s, visibleExamIdSet)
              );
              await saveCachedSubmissions([...serverSubs, ...otherSubs]);
            } else {
              await saveCachedSubmissions(serverSubs);
            }
            setSubmissions(await buildMergedSubmissions(serverSubs, activeUser, visibleExamIdSet));
          } else {
            setSubmissions(await buildMergedSubmissions(undefined, activeUser, visibleExamIdSet));
          }
        } catch {
          setSubmissions(await buildMergedSubmissions(undefined, activeUser, visibleExamIdSet));
        }

        fetch('/api/admin/security-logs', {
          headers: { Authorization: `Bearer ${activeToken}` },
        })
          .then((r) => (r.ok ? r.json() : null))
          .then(async (d: { logs?: SecurityLog[] } | null) => {
            if (d?.logs) {
              setSecurityLogs(d.logs);
              if (activeUser?.role !== 'teacher') {
                await saveCachedSecurityLogs(d.logs);
              }
            }
          })
          .catch(async () => {
            setSecurityLogs(await getCachedSecurityLogs());
          });

        fetch('/api/admin/settings', {
          headers: { Authorization: `Bearer ${activeToken}` },
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((d: (SchoolProfile & { schoolName?: string }) | null) => {
            if (d?.schoolName) {
              setSchoolNameSetting(d.schoolName);
              const prof: SchoolProfile = {
                schoolName: d.schoolName,
                schoolAddress: typeof d.schoolAddress === 'string' ? d.schoolAddress : schoolAddressSetting,
                schoolPhone: typeof d.schoolPhone === 'string' ? d.schoolPhone : schoolPhoneSetting,
                schoolNpsn: typeof d.schoolNpsn === 'string' ? d.schoolNpsn : schoolNpsnSetting,
                headmasterName: typeof d.headmasterName === 'string' ? d.headmasterName : headmasterNameSetting,
              };
              void saveCachedSchoolProfile(prof);
            }
            if (typeof d?.schoolAddress === 'string') setSchoolAddressSetting(d.schoolAddress);
            if (typeof d?.schoolPhone === 'string') setSchoolPhoneSetting(d.schoolPhone);
            if (typeof d?.schoolNpsn === 'string') setSchoolNpsnSetting(d.schoolNpsn);
            if (typeof d?.headmasterName === 'string') setHeadmasterNameSetting(d.headmasterName);
          })
          .catch(() => undefined);
      } else {
        setSubmissions(await buildMergedSubmissions(undefined, activeUser, visibleExamIdSet));
        const cachedLogs = await getCachedSecurityLogs();
        setSecurityLogs(
          activeUser?.role === 'teacher'
            ? cachedLogs.filter((l) => visibleExamIdSet.has(l.examId))
            : cachedLogs
        );
      }
    },
    [
      authUser,
      selectedExamId,
      loadQuestionsForExam,
      onSyncingChanged,
      refreshPendingCounter,
      buildMergedSubmissions,
      schoolAddressSetting,
      schoolPhoneSetting,
      schoolNpsnSetting,
      headmasterNameSetting,
    ]
  );

  // Sinkronisasi otomatis begitu koneksi kembali pulih saat sesi admin masih aktif
  useEffect(() => {
    if (isOnline && token && pendingCount > 0) {
      void loadAllAdminData(token);
    }
  }, [isOnline, token, pendingCount, loadAllAdminData]);

  // Muat soal ketika pilihan paket ujian berubah
  useEffect(() => {
    if ((token || offlineSession) && selectedExamId) {
      void loadQuestionsForExam(selectedExamId, token);
    }
  }, [selectedExamId, token, offlineSession, loadQuestionsForExam]);

  const handleAdminAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const trimmed = passcodeInput.trim();
    const trimmedUser = usernameInput.trim().toLowerCase();

    if (loginRole === 'teacher' && !trimmedUser) {
      setAuthError('Masukkan username akun guru.');
      return;
    }
    if (!trimmed) {
      setAuthError('Masukkan sandi guru / administrator.');
      return;
    }

    setAuthLoading(true);
    try {
      if (!navigator.onLine) {
        throw new TypeError('Offline');
      }
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 5000);
      const endpoint =
        configured === false && loginRole === 'admin' ? '/api/admin/setup' : '/api/admin/login';
      let res: Response;
      try {
        res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: loginRole === 'teacher' ? trimmedUser : undefined,
            passcode: trimmed,
          }),
          signal: controller.signal,
        });
      } finally {
        window.clearTimeout(timeoutId);
      }

      if (isLikelyNetworkFailure(null, res)) {
        throw new TypeError('Gateway offline');
      }

      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        user?: AuthUser;
        error?: string;
      };

      if (!res.ok || !data.token) {
        setAuthError(data.error || 'Username atau sandi salah.');
        return;
      }

      const resolvedUser: AuthUser = data.user ?? {
        role: 'admin',
        userId: 'admin',
        displayName: 'Administrator',
        allowedSubjects: [...SUBJECT_NAMES],
      };

      void requestPersistentStorage();
      if (loginRole === 'admin') {
        await saveOfflineAdminVerifier(trimmed);
        setHasLocalVerifier(true);
      } else if (resolvedUser.role === 'teacher') {
        await saveOfflineTeacherVerifier(trimmedUser, trimmed, resolvedUser);
      }

      setConfigured(true);
      setOfflineSession(false);
      setToken(data.token);
      setAuthUser(resolvedUser);
      setPasscodeInput('');
      await loadAllAdminData(data.token, resolvedUser);
    } catch (err) {
      if (isLikelyNetworkFailure(err)) {
        if (loginRole === 'admin') {
          const validOffline = await verifyOfflineAdminPasscode(trimmed);
          if (validOffline) {
            const offlineUser: AuthUser = {
              role: 'admin',
              userId: 'admin',
              displayName: 'Administrator (Offline)',
              allowedSubjects: [...SUBJECT_NAMES],
            };
            setOfflineSession(true);
            setToken(null);
            setAuthUser(offlineUser);
            setPasscodeInput('');
            setSyncNotice(
              'Masuk dalam Mode Offline. Semua soal yang sudah dibuat dan jawaban siswa tetap tersimpan & dapat dikelola.'
            );
            await loadAllAdminData(null, offlineUser);
            return;
          }
          setAuthError(
            hasLocalVerifier
              ? 'Sandi administrator tidak cocok dengan catatan login offline perangkat ini.'
              : 'Sedang offline dan perangkat ini belum pernah login Administrator secara online.'
          );
          return;
        }

        const teacherUser = await verifyOfflineTeacherPasscode(trimmedUser, trimmed);
        if (teacherUser) {
          setOfflineSession(true);
          setToken(null);
          setAuthUser(teacherUser);
          setPasscodeInput('');
          setSyncNotice(
            `Masuk sebagai ${teacherUser.displayName} (Mode Offline). Soal dan jawaban siswa mapel Anda tetap tersimpan di perangkat.`
          );
          await loadAllAdminData(null, teacherUser);
          return;
        }
        const hasTeacherLocal = await hasOfflineTeacherVerifier(trimmedUser);
        setAuthError(
          hasTeacherLocal
            ? 'Sandi guru tidak cocok dengan catatan login offline perangkat ini.'
            : 'Sedang offline dan akun guru ini belum pernah login online (atau belum didaftarkan) di perangkat ini.'
        );
      } else {
        setAuthError('Gagal memverifikasi sandi guru/administrator.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSaveExam = async (
    payload: Omit<Exam, 'id' | 'createdAt' | 'questionCount' | 'syncPending'>,
    editingId?: string
  ) => {
    const tryOffline = async () => {
      const offlinePayload =
        !editingId && authUser?.role === 'teacher'
          ? { ...payload, teacherId: authUser.userId, teacherName: authUser.displayName }
          : payload;
      const saved = await saveExamOffline(offlinePayload, editingId);
      const updatedList = (await getCachedExams()).filter((ex) =>
        canAuthUserAccessExam(authUser, ex)
      );
      setExams(updatedList);
      setSelectedExamId(saved.id);
      await refreshPendingCounter();
      setSyncNotice(
        'Paket ujian tersimpan di perangkat (offline) dan akan otomatis dikirim saat internet aktif.'
      );
    };

    if (token && navigator.onLine && !editingId?.startsWith('local-exam-')) {
      try {
        const url = editingId
          ? `/api/admin/exams/${encodeURIComponent(editingId)}`
          : '/api/admin/exams';
        const res = await fetch(url, {
          method: editingId ? 'PUT' : 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          if (isLikelyNetworkFailure(null, res)) {
            await tryOffline();
          } else {
            const errData = (await res.json().catch(() => ({}))) as { error?: string };
            throw new Error(errData.error || 'Gagal menyimpan paket ujian');
          }
        } else {
          const data = (await res.json()) as { exam?: Exam };
          if (data.exam?.id && !editingId) {
            setSelectedExamId(data.exam.id);
          }
          await loadAllAdminData(token);
        }
      } catch (err) {
        if (isLikelyNetworkFailure(err)) {
          await tryOffline();
        } else {
          throw err;
        }
      }
    } else {
      await tryOffline();
    }

    setExamModalOpen(false);
    setEditingExam(null);
  };

  const handleDeleteExam = async (examId: string) => {
    if (token && navigator.onLine && !examId.startsWith('local-exam-')) {
      try {
        const res = await fetch(`/api/admin/exams/${encodeURIComponent(examId)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          if (selectedExamId === examId) setSelectedExamId('');
          await loadAllAdminData(token);
          return;
        }
      } catch {
        // fallback ke offline delete
      }
    }
    await deleteExamOffline(examId);
    const updated = (await getCachedExams()).filter((ex) =>
      canAuthUserAccessExam(authUser, ex)
    );
    setExams(updated);
    if (selectedExamId === examId) setSelectedExamId(updated[0]?.id || '');
    await refreshPendingCounter();
  };

  const handleSaveQuestion = async (
    payload: Record<string, unknown>,
    editingId?: string
  ) => {
    if (qModalBankMode) {
      const saveBankLocal = async () => {
        const bankPayload =
          !editingId && authUser?.role === 'teacher'
            ? { ...payload, teacherId: authUser.userId, teacherName: authUser.displayName }
            : payload;
        await saveBankQuestionOffline(bankPayload, editingId);
        setBankQuestions(
          (await getCachedBankQuestions()).filter((b) => canAuthUserAccessBank(authUser, b))
        );
        await refreshPendingCounter();
        setSyncNotice(
          'Soal di Bank Soal tersimpan lokal (offline) dan tetap ada saat login ulang.'
        );
      };

      if (token && navigator.onLine && !editingId?.startsWith('local-bank-')) {
        try {
          const url = editingId
            ? `/api/admin/bank-questions/${encodeURIComponent(editingId)}`
            : '/api/admin/bank-questions';
          const res = await fetch(url, {
            method: editingId ? 'PUT' : 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify(payload),
          });
          if (!res.ok) {
            if (isLikelyNetworkFailure(null, res)) await saveBankLocal();
            else throw new Error('Gagal menyimpan bank soal.');
          } else {
            await loadAllAdminData(token);
          }
        } catch (err) {
          if (isLikelyNetworkFailure(err)) await saveBankLocal();
          else throw err;
        }
      } else {
        await saveBankLocal();
      }
      return;
    }

    if (!selectedExamId) return;

    const saveExamQLocal = async () => {
      await saveQuestionOffline(selectedExamId, payload, editingId);
      const updatedQs = await getCachedQuestionsForExam(selectedExamId);
      setQuestions(updatedQs);
      setQuestionsMap((prev) => ({ ...prev, [selectedExamId]: updatedQs }));
      setExams((await getCachedExams()).filter((ex) => canAuthUserAccessExam(authUser, ex)));
      setBankQuestions(
        (await getCachedBankQuestions()).filter((b) => canAuthUserAccessBank(authUser, b))
      );
      await refreshPendingCounter();
      setSyncNotice(
        'Soal tersimpan aman di perangkat meskipun offline dan tetap tersimpan saat login ulang.'
      );
    };

    if (
      token &&
      navigator.onLine &&
      !selectedExamId.startsWith('local-exam-') &&
      !editingId?.startsWith('local-q-')
    ) {
      try {
        const url = editingId
          ? `/api/admin/questions/${encodeURIComponent(editingId)}`
          : `/api/admin/exams/${encodeURIComponent(selectedExamId)}/questions`;
        const res = await fetch(url, {
          method: editingId ? 'PUT' : 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          if (isLikelyNetworkFailure(null, res)) await saveExamQLocal();
          else {
            const errData = (await res.json().catch(() => ({}))) as { error?: string };
            throw new Error(errData.error || 'Gagal menyimpan soal.');
          }
        } else {
          await loadAllAdminData(token);
        }
      } catch (err) {
        if (isLikelyNetworkFailure(err)) await saveExamQLocal();
        else throw err;
      }
    } else {
      await saveExamQLocal();
    }
  };

  const handleDeleteQuestion = async (questionId: string) => {
    if (!selectedExamId) return;
    if (
      token &&
      navigator.onLine &&
      !selectedExamId.startsWith('local-exam-') &&
      !questionId.startsWith('local-q-')
    ) {
      try {
        const res = await fetch(`/api/admin/questions/${encodeURIComponent(questionId)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          await loadAllAdminData(token);
          return;
        }
      } catch {
        // Fallback offline
      }
    }
    await deleteQuestionOffline(selectedExamId, questionId);
    const updatedQs = await getCachedQuestionsForExam(selectedExamId);
    setQuestions(updatedQs);
    setQuestionsMap((prev) => ({ ...prev, [selectedExamId]: updatedQs }));
    setExams((await getCachedExams()).filter((ex) => canAuthUserAccessExam(authUser, ex)));
    await refreshPendingCounter();
  };

  const handleReorderQuestions = async (examId: string, orderedQuestionIds: string[]) => {
    // Optimistically update UI order immediately
    const current = examId === selectedExamId ? questions : questionsMap[examId] || [];
    const byId = new Map(current.map((q) => [q.id, q]));
    const nextList: Question[] = [];
    orderedQuestionIds.forEach((qid, idx) => {
      const found = byId.get(qid);
      if (found) nextList.push({ ...found, orderIndex: idx });
    });
    if (examId === selectedExamId) setQuestions(nextList);
    setQuestionsMap((prev) => ({ ...prev, [examId]: nextList }));

    if (token && navigator.onLine && !examId.startsWith('local-exam-')) {
      try {
        const res = await fetch(
          `/api/admin/exams/${encodeURIComponent(examId)}/questions/reorder`,
          {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ questionIds: orderedQuestionIds }),
          }
        );
        if (res.ok) {
          const data = (await res.json()) as { questions: Question[] };
          if (examId === selectedExamId) setQuestions(data.questions);
          setQuestionsMap((prev) => ({ ...prev, [examId]: data.questions }));
          await saveCachedQuestionsForExam(examId, data.questions);
          return;
        }
      } catch {
        // Fallback offline reorder
      }
    }

    const savedOffline = await reorderQuestionsOffline(examId, orderedQuestionIds);
    if (examId === selectedExamId) setQuestions(savedOffline);
    setQuestionsMap((prev) => ({ ...prev, [examId]: savedOffline }));
    await refreshPendingCounter();
  };

  const handleImportBankSubmit = async () => {
    if (!selectedExamId || selectedBankIds.length === 0) return;

    const doOfflineImport = async () => {
      await importBankToExamOffline(selectedExamId, selectedBankIds);
      const updatedQs = await getCachedQuestionsForExam(selectedExamId);
      setQuestions(updatedQs);
      setQuestionsMap((prev) => ({ ...prev, [selectedExamId]: updatedQs }));
      setExams((await getCachedExams()).filter((ex) => canAuthUserAccessExam(authUser, ex)));
      await refreshPendingCounter();
      setSyncNotice('Soal dari Bank Soal disalin secara offline ke paket ujian.');
    };

    if (
      token &&
      navigator.onLine &&
      !selectedExamId.startsWith('local-exam-') &&
      selectedBankIds.every((id) => !id.startsWith('local-bank-'))
    ) {
      try {
        const res = await fetch(
          `/api/admin/exams/${encodeURIComponent(selectedExamId)}/import-bank`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ bankQuestionIds: selectedBankIds }),
          }
        );
        if (res.ok) {
          await loadAllAdminData(token);
        } else {
          await doOfflineImport();
        }
      } catch {
        await doOfflineImport();
      }
    } else {
      await doOfflineImport();
    }

    setImportModalOpen(false);
    setSelectedBankIds([]);
  };

  const handleSaveManualGrades = async (
    targetSubmission: Submission,
    gradesMap: Record<string, { points: number; note: string }>
  ) => {
    if (token && navigator.onLine && !targetSubmission.syncPending) {
      try {
        const res = await fetch(
          `/api/admin/submissions/${encodeURIComponent(targetSubmission.id)}/grade`,
          {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ manualScores: gradesMap }),
          }
        );
        if (res.ok) {
          setGradingSubmission(null);
          await loadAllAdminData(token);
          return;
        }
      } catch {
        // Fallback simpan nilai koreksi offline
      }
    }

    await saveManualGradeOffline(targetSubmission, gradesMap);
    setSubmissions(await buildMergedSubmissions());
    await refreshPendingCounter();
    setGradingSubmission(null);
    setSyncNotice('Nilai koreksi manual disimpan di perangkat dan akan tersinkron ke server saat online.');
  };

  const handleImportStudentAnswerFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const res = await importStudentAnswerFiles(files);
    e.target.value = '';

    await refreshPendingCounter();
    setSubmissions(await buildMergedSubmissions());

    if (token && navigator.onLine) {
      await loadAllAdminData(token);
    }

    setSyncNotice(
      `Impor jawaban siswa selesai: ${res.importedCount} baru ditambahkan` +
        (res.duplicateCount > 0 ? `, ${res.duplicateCount} sudah ada` : '') +
        (res.invalidCount > 0 ? `, ${res.invalidCount} file tidak valid` : '') +
        '.'
    );
  };

  const handleExportExamPackage = async () => {
    setBackupBusy(true);
    try {
      const count = await exportOfflineExamPackage(schoolNameSetting, exams);
      setSyncNotice(
        `Paket Soal Offline berhasil diunduh (${count} soal). Bagikan berkas ini ke siswa jika server/internet mati.`
      );
    } finally {
      setBackupBusy(false);
    }
  };

  const handleExportFullBackup = async () => {
    setBackupBusy(true);
    try {
      await exportFullAdminBackup(token, schoolNameSetting);
      setSettingsMsg('Cadangan lengkap soal, bank soal, dan hasil ujian berhasil diunduh.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleImportFullBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBackupBusy(true);
    setSettingsMsg(null);
    try {
      const result = await importFullAdminBackupFile(file, token);
      await refreshPendingCounter();
      await loadAllAdminData(token);
      setSettingsMsg(
        `Pemulihan berhasil (${result.examCount} paket ujian, ${result.questionCount} soal, ${result.bankCount} bank soal` +
          (result.restoredOnServer ? ' langsung ke server).' : ' ke penyimpanan lokal perangkat).')
      );
    } catch (err) {
      setSettingsMsg(err instanceof Error ? err.message : 'Gagal memulihkan cadangan.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) {
      setSettingsMsg('Pengaturan server hanya dapat diubah saat terhubung internet.');
      return;
    }
    setSettingsMsg(null);
    const res = await fetch('/api/admin/settings', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        schoolName: schoolNameSetting,
        schoolAddress: schoolAddressSetting,
        schoolPhone: schoolPhoneSetting,
        schoolNpsn: schoolNpsnSetting,
        headmasterName: headmasterNameSetting,
        newStudentAccessCode: newStudentCode.trim() || undefined,
        newAdminPasscode: newAdminPasscode.trim() || undefined,
      }),
    });
    const data = (await res.json()) as { error?: string; schoolName?: string };
    if (!res.ok) {
      setSettingsMsg(data.error || 'Gagal memperbarui pengaturan.');
      return;
    }
    if (newAdminPasscode.trim()) {
      await saveOfflineAdminVerifier(newAdminPasscode.trim());
    }
    if (newStudentCode.trim()) {
      await saveStudentAccessVerifier(newStudentCode.trim());
    }
    await saveCachedSchoolProfile({
      schoolName: data.schoolName || schoolNameSetting,
      schoolAddress: schoolAddressSetting,
      schoolPhone: schoolPhoneSetting,
      schoolNpsn: schoolNpsnSetting,
      headmasterName: headmasterNameSetting,
    });
    if (data.schoolName) onSchoolNameUpdated(data.schoolName);
    setNewStudentCode('');
    setNewAdminPasscode('');
    setSettingsMsg('Pengaturan sekolah & kode akses berhasil disimpan.');
  };

  const avgPercentage = useMemo(() => {
    if (submissions.length === 0) return 0;
    const sum = submissions.reduce((acc, s) => acc + s.percentage, 0);
    return Number((sum / submissions.length).toFixed(1));
  }, [submissions]);

  const activeExam = exams.find((e) => e.id === selectedExamId);

  const schoolProfile: SchoolProfile = {
    schoolName: schoolNameSetting,
    schoolAddress: schoolAddressSetting,
    schoolPhone: schoolPhoneSetting,
    schoolNpsn: schoolNpsnSetting,
    headmasterName: headmasterNameSetting,
  };

  // ==========================================
  // RENDER LOGIN / SETUP GURU
  // ==========================================
  if (!token && !offlineSession) {
    return (
      <div className="mx-auto flex min-h-[calc(100vh-80px)] max-w-md flex-col justify-center px-4 py-10">
        <div className="rounded-3xl border border-slate-200 bg-white p-7 shadow-sm">
          <div className="flex flex-col items-center text-center">
            <AsasLogo size="md" subtitle="Portal Guru & Administrator" />
            <h1 className="mt-4 text-xl font-bold text-slate-900">
              {configured === false && loginRole === 'admin'
                ? 'Aktivasi Sandi Guru Pertama'
                : 'Masuk Portal Guru / Admin'}
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              {configured === false && loginRole === 'admin'
                ? 'Atur sandi administrator (minimal 6 karakter) untuk mengamankan bank soal, pengaturan kode akses, dan rekap nilai.'
                : loginRole === 'teacher'
                  ? 'Masuk sebagai Guru Mata Pelajaran untuk mengelola paket ujian & soal sesuai mata pelajaran Anda.'
                  : 'Masukkan sandi administrator untuk mengelola seluruh paket ujian & pengaturan sekolah.'}
            </p>
          </div>

          {configured !== false && (
            <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1">
              <button
                type="button"
                onClick={() => {
                  setLoginRole('admin');
                  setAuthError(null);
                }}
                className={`min-h-[36px] rounded-lg text-xs font-bold cursor-pointer ${
                  loginRole === 'admin'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Administrator
              </button>
              <button
                type="button"
                onClick={() => {
                  setLoginRole('teacher');
                  setAuthError(null);
                }}
                className={`min-h-[36px] rounded-lg text-xs font-bold cursor-pointer ${
                  loginRole === 'teacher'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Guru Mapel
              </button>
            </div>
          )}

          {!isOnline && (
            <div className="mt-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900">
              <CloudOff className="h-4 w-4 shrink-0" />
              <span>
                Anda sedang offline. Login Administrator &amp; Guru Mapel mendukung verifikasi offline perangkat (jika pernah masuk di perangkat ini).
              </span>
            </div>
          )}

          <form onSubmit={handleAdminAuthSubmit} className="mt-5 space-y-4">
            {loginRole === 'teacher' && (
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Username Guru Mata Pelajaran
                </label>
                <input
                  type="text"
                  value={usernameInput}
                  onChange={(e) => setUsernameInput(e.target.value)}
                  placeholder="Contoh: guru.hindu"
                  className="w-full min-h-[48px] rounded-xl border border-slate-300 px-3.5 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                {configured === false && loginRole === 'admin'
                  ? 'Buat Sandi Administrator'
                  : loginRole === 'teacher'
                    ? 'Sandi Guru'
                    : 'Sandi Administrator'}
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="password"
                  value={passcodeInput}
                  onChange={(e) => setPasscodeInput(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  className="w-full min-h-[48px] rounded-xl border border-slate-300 pl-10 pr-4 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            {authError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                {authError}
              </div>
            )}

            <button
              type="submit"
              disabled={authLoading}
              className="w-full min-h-[48px] rounded-xl bg-blue-700 text-sm font-bold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
            >
              {authLoading
                ? 'MEMPROSES...'
                : configured === false && loginRole === 'admin'
                  ? 'AKTIFKAN & MASUK'
                  : 'MASUK DASHBOARD'}
            </button>
          </form>

          <div className="mt-5 border-t border-slate-100 pt-4 text-center">
            <button
              type="button"
              onClick={onBackToStudent}
              className="text-xs font-semibold text-slate-600 hover:text-blue-700 cursor-pointer"
            >
              Kembali ke Halaman Login Siswa
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ==========================================
  // RENDER DASHBOARD UTAMA GURU / ADMIN
  // ==========================================
  return (
    <div className="mx-auto max-w-6xl px-4 py-6 space-y-6">
      {/* Header Panel Admin */}
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            Dashboard Guru &amp; Administrator ASAS
          </h1>
          <p className="text-xs text-slate-600">
            {schoolNameSetting} ·{' '}
            {authUser?.role === 'teacher'
              ? `Guru: ${authUser.displayName} (${authUser.allowedSubjects.join(', ')})`
              : 'Administrator (Semua Mata Pelajaran)'}{' '}
            ·{' '}
            {offlineSession || !isOnline
              ? 'Mode Offline (soal tersimpan di perangkat)'
              : 'Terhubung ke server sekolah'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {pendingCount > 0 && isOnline && (
            <button
              type="button"
              onClick={() => {
                if (token) {
                  void loadAllAdminData(token);
                } else {
                  setOfflineSession(false);
                  setAuthError(
                    'Internet kembali aktif. Masukkan sandi sekali lagi untuk menyinkronkan soal ke server.'
                  );
                }
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 text-xs font-bold text-white hover:bg-amber-600 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Sinkronkan ({pendingCount})
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setToken(null);
              setAuthUser(null);
              setOfflineSession(false);
              onBackToStudent();
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            Keluar
          </button>
        </div>
      </div>

      {syncNotice && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs font-medium text-blue-900">
          <span>{syncNotice}</span>
          <button
            type="button"
            onClick={() => setSyncNotice(null)}
            className="font-bold text-blue-700 hover:underline cursor-pointer"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Tab Navigation */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {(
          [
            { id: 'exams', label: 'Kelola Ujian & Soal', icon: FolderKanban },
            { id: 'bank', label: 'Bank Soal', icon: BookOpen },
            { id: 'results', label: 'Hasil & Koreksi', icon: FileSpreadsheet },
            { id: 'security', label: 'Log Keamanan', icon: ShieldAlert },
            { id: 'settings', label: 'Pengaturan', icon: Settings },
            { id: 'android', label: 'Panduan & APK Android', icon: Smartphone },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-blue-700 text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* ========================================== */}
      {/* TAB 1: KELOLA UJIAN & SOAL */}
      {/* ========================================== */}
      {tab === 'exams' && (
        <div className="space-y-4">
          {/* Submenu Paket Ujian vs Tampilan Klasik */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setExamsSubView('packages')}
                className={`min-h-[38px] rounded-xl px-4 text-xs font-bold transition whitespace-nowrap shrink-0 cursor-pointer ${
                  examsSubView === 'packages'
                    ? 'bg-slate-900 text-white'
                    : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                Paket Ujian (13 Mata Pelajaran)
              </button>
              <button
                type="button"
                onClick={() => setExamsSubView('classic')}
                className={`min-h-[38px] rounded-xl px-4 text-xs font-bold transition whitespace-nowrap shrink-0 cursor-pointer ${
                  examsSubView === 'classic'
                    ? 'bg-slate-900 text-white'
                    : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                Daftar Semua Ujian
              </button>
            </div>
          </div>

          {examsSubView === 'packages' ? (
            <SubjectPackagesWorkspace
              authUser={authUser}
              schoolProfile={schoolProfile}
              exams={exams}
              selectedExamId={selectedExamId}
              onSelectExamId={setSelectedExamId}
              questions={questions}
              questionsMap={questionsMap}
              bankQuestions={bankQuestions}
              submissions={submissions}
              backupBusy={backupBusy}
              onOpenCreateExam={(subjectName) => {
                setEditingExam(null);
                setExamDefaultSubject(subjectName);
                setExamLockSubject(true);
                setExamModalOpen(true);
              }}
              onOpenEditExam={(ex) => {
                setEditingExam(ex);
                setExamDefaultSubject(ex.subject);
                setExamLockSubject(true);
                setExamModalOpen(true);
              }}
              onDeleteExam={handleDeleteExam}
              onOpenCreateQuestion={(ex) => {
                setSelectedExamId(ex.id);
                setEditingQuestion(null);
                setQModalBankMode(false);
                setQModalOpen(true);
              }}
              onOpenEditQuestion={(q) => {
                setEditingQuestion(q);
                setQModalBankMode(false);
                setQModalOpen(true);
              }}
              onDeleteQuestion={handleDeleteQuestion}
              onReorderQuestions={handleReorderQuestions}
              onOpenImportFromBank={(ex) => {
                setSelectedExamId(ex.id);
                setSelectedBankIds([]);
                setImportModalOpen(true);
              }}
              onExportOfflineExam={() => void handleExportExamPackage()}
              onOpenSubmissionDetail={(sub) => {
                setGradingSubmission(sub);
              }}
              onOpenPdfExport={(opts) => {
                setPdfModalOptions(opts);
                setPdfModalOpen(true);
              }}
            />
          ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Daftar Paket Ujian */}
          <div className="lg:col-span-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">Daftar Paket Ujian</h2>
              <button
                type="button"
                onClick={() => {
                  setEditingExam(null);
                  setExamDefaultSubject(
                    authUser?.allowedSubjects[0] || SUBJECT_NAMES[0]
                  );
                  setExamLockSubject(false);
                  setExamModalOpen(true);
                }}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Buat Ujian
              </button>
            </div>

            <div className="space-y-2.5">
              {exams.map((ex) => {
                const selected = ex.id === selectedExamId;
                return (
                  <div
                    key={ex.id}
                    onClick={() => setSelectedExamId(ex.id)}
                    className={`cursor-pointer rounded-2xl border p-4 transition ${
                      selected
                        ? 'border-blue-600 bg-blue-50/70'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-slate-900 leading-snug">
                          {ex.title}
                        </h3>
                        <p className="mt-1 text-xs text-slate-600">
                          {ex.subject} · {ex.gradeLevel} · {ex.durationMinutes} menit
                        </p>
                        <p className="mt-1 text-xs text-slate-500 tabular-nums">
                          {ex.questionCount ?? (selected ? questions.length : 0)} soal ·{' '}
                          {ex.status || (ex.isActive ? 'Aktif' : 'Draft')}
                          {ex.syncPending && ' · Tersimpan lokal (belum sinkron)'}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingExam(ex);
                            setExamDefaultSubject(ex.subject);
                            setExamLockSubject(false);
                            setExamModalOpen(true);
                          }}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-white hover:text-blue-700 cursor-pointer"
                          title="Edit Ujian"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDeleteExam(ex.id);
                          }}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-white hover:text-red-600 cursor-pointer"
                          title="Hapus Ujian"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}

              {exams.length === 0 && (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
                  Belum ada paket ujian. Klik &ldquo;Buat Ujian&rdquo; untuk memulai.
                </div>
              )}
            </div>
          </div>

          {/* Daftar Soal dalam Ujian Terpilih */}
          <div className="lg:col-span-8 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  {activeExam ? `Daftar Soal: ${activeExam.title}` : 'Pilih Paket Ujian'}
                </h2>
                <p className="text-xs text-slate-500 tabular-nums">
                  Total {questions.length} soal tersimpan (tersedia online &amp; offline)
                </p>
              </div>
              {activeExam && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={backupBusy}
                    onClick={() => void handleExportExamPackage()}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Download className="h-4 w-4 text-blue-700" />
                    Ekspor Paket Offline
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedBankIds([]);
                      setImportModalOpen(true);
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <CopyPlus className="h-4 w-4 text-blue-700" />
                    Ambil dari Bank Soal
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingQuestion(null);
                      setQModalBankMode(false);
                      setQModalOpen(true);
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    Tambah Soal Baru
                  </button>
                </div>
              )}
            </div>

            <div className="space-y-3">
              {questions.map((q, idx) => (
                <div
                  key={q.id}
                  className="rounded-2xl border border-slate-200 bg-white p-5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1.5">
                      <div className="text-xs font-semibold text-slate-500 tabular-nums">
                        Soal {idx + 1} · {q.type.toUpperCase()} · {q.points} poin
                        {q.syncPending && (
                          <span className="ml-2 text-amber-700">
                            · Tersimpan di perangkat (menunggu sinkron)
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-medium text-slate-900 whitespace-pre-line">
                        {q.prompt}
                      </p>
                      {q.imageUrl && (
                        <img
                          src={q.imageUrl}
                          alt="Gambar soal"
                          referrerPolicy="no-referrer"
                          className="mt-2 max-h-28 rounded-lg border border-slate-200 object-contain"
                        />
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingQuestion(q);
                          setQModalBankMode(false);
                          setQModalOpen(true);
                        }}
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-blue-700 cursor-pointer"
                        title="Edit Soal"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteQuestion(q.id)}
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                        title="Hapus Soal"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}

              {activeExam && questions.length === 0 && (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
                  Belum ada soal pada paket ujian ini. Klik &ldquo;Tambah Soal Baru&rdquo; untuk
                  membuat soal.
                </div>
              )}
            </div>
          </div>
        </div>
          )}
        </div>
      )}

      {/* ========================================== */}
      {/* TAB 2: BANK SOAL */}
      {/* ========================================== */}
      {tab === 'bank' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5">
            <div>
              <h2 className="text-base font-bold text-slate-900">Bank Soal Sekolah</h2>
              <p className="text-xs text-slate-600">
                Koleksi soal yang tersimpan permanen (online maupun offline) dan dapat disalin ke
                ujian mana saja.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingQuestion(null);
                setQModalBankMode(true);
                setQModalOpen(true);
              }}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-700 px-4 text-xs font-bold text-white hover:bg-blue-800 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Tambah ke Bank Soal
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {bankQuestions.map((bq) => (
              <div
                key={bq.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5"
              >
                <div>
                  <div className="text-xs font-semibold text-slate-500">
                    {bq.subject} · {bq.gradeLevel} · {bq.type.toUpperCase()} · {bq.points} poin
                    {bq.syncPending && (
                      <span className="ml-2 text-amber-700">· Belum sinkron</span>
                    )}
                  </div>
                  <p className="mt-2 text-sm text-slate-900 line-clamp-3">{bq.prompt}</p>
                </div>
                <div className="mt-4 flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingQuestion({
                        ...bq,
                        examId: '',
                        orderIndex: 0,
                        subjectTag: bq.subject,
                        gradeLevel: bq.gradeLevel,
                      });
                      setQModalBankMode(true);
                      setQModalOpen(true);
                    }}
                    className="min-h-[36px] rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (token && navigator.onLine && !bq.id.startsWith('local-bank-')) {
                        await fetch(
                          `/api/admin/bank-questions/${encodeURIComponent(bq.id)}`,
                          {
                            method: 'DELETE',
                            headers: { Authorization: `Bearer ${token}` },
                          }
                        ).catch(() => undefined);
                        await loadAllAdminData(token);
                      } else {
                        await deleteBankQuestionOffline(bq.id);
                        setBankQuestions(await getCachedBankQuestions());
                        await refreshPendingCounter();
                      }
                    }}
                    className="min-h-[36px] rounded-lg border border-red-200 px-3 text-xs font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
                  >
                    Hapus
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ========================================== */}
      {/* TAB 3: HASIL & KOREKSI */}
      {/* ========================================== */}
      {tab === 'results' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Total Peserta Selesai</div>
              <div className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums">
                {submissions.length}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Rata-rata Nilai</div>
              <div className="mt-1 text-2xl font-extrabold text-blue-700 tabular-nums">
                {avgPercentage}%
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Perlu Koreksi Essay</div>
              <div className="mt-1 text-2xl font-extrabold text-amber-700 tabular-nums">
                {submissions.filter((s) => s.status === 'needs_review').length}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Pelanggaran Tercatat</div>
              <div className="mt-1 text-2xl font-extrabold text-rose-700 tabular-nums">
                {submissions.reduce((acc, s) => acc + s.violationCount, 0)}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
            <div>
              <span className="text-sm font-bold text-slate-900">Rekapitulasi Nilai Peserta</span>
              <p className="text-xs text-slate-500">
                Mendukung impor berkas jawaban siswa offline (.json) untuk langsung dinilai &amp; diekspor tanpa internet.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 text-xs font-bold text-blue-800 hover:bg-blue-100">
                <FolderUp className="h-4 w-4" />
                Impor Jawaban Offline (.json)
                <input
                  type="file"
                  multiple
                  accept=".json,application/json"
                  onChange={(e) => void handleImportStudentAnswerFiles(e)}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onClick={() => void exportSubmissionsToExcel(submissions, schoolNameSetting)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
              >
                <FileSpreadsheet className="h-4 w-4" />
                Unduh Excel (.xlsx)
              </button>
              <button
                type="button"
                onClick={() => exportSubmissionsToPdf(submissions, schoolNameSetting)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-800 px-4 text-xs font-bold text-white hover:bg-slate-900 cursor-pointer"
              >
                <FileText className="h-4 w-4" />
                Unduh PDF
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">Nama Peserta</th>
                  <th className="px-4 py-3">NIS / Kelas</th>
                  <th className="px-4 py-3">Mata Pelajaran</th>
                  <th className="px-4 py-3">Nilai</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {submissions.map((sub) => (
                  <tr key={sub.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      <div>{sub.studentName}</div>
                      {sub.syncPending && (
                        <div className="text-xs font-normal text-amber-700">
                          Tersimpan lokal (belum sinkron ke server)
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 tabular-nums">
                      {sub.nis} · {sub.className}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">{sub.subject}</td>
                    <td className="px-4 py-3 font-bold text-blue-800 tabular-nums">
                      {sub.percentage}% ({sub.totalScore}/{sub.maxScore})
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {sub.status === 'needs_review' ? (
                        <span className="font-semibold text-amber-700">Perlu Koreksi Essay</span>
                      ) : (
                        <span className="font-semibold text-emerald-700">Selesai Dinilai</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setGradingSubmission(sub)}
                        className="rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
                      >
                        Detail / Koreksi
                      </button>
                    </td>
                  </tr>
                ))}
                {submissions.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-500">
                      Belum ada peserta yang mengumpulkan ujian.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================== */}
      {/* TAB 4: LOG KEAMANAN */}
      {/* ========================================== */}
      {tab === 'security' && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-4 py-3">Waktu</th>
                <th className="px-4 py-3">Peserta</th>
                <th className="px-4 py-3">Jenis Kejadian</th>
                <th className="px-4 py-3">Keterangan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {securityLogs.map((log) => (
                <tr key={log.id}>
                  <td className="px-4 py-3 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                    {new Date(log.createdAt).toLocaleString('id-ID')}
                  </td>
                  <td className="px-4 py-3 text-xs font-semibold text-slate-900">
                    {log.studentName} ({log.className})
                  </td>
                  <td className="px-4 py-3 text-xs font-semibold text-rose-700">
                    {log.eventType}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">{log.details}</td>
                </tr>
              ))}
              {securityLogs.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-xs text-slate-500">
                    Belum ada catatan pelanggaran keamanan ujian.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* ========================================== */}
      {/* TAB 5: PENGATURAN & CADANGAN OFFLINE */}
      {/* ========================================== */}
      {tab === 'settings' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {authUser?.role === 'teacher' ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-3">
              <div className="flex items-center gap-2 text-base font-bold text-slate-900">
                <Lock className="h-5 w-5 text-blue-700" />
                Informasi Sekolah &amp; Hak Akses
              </div>
              <p className="text-xs leading-relaxed text-slate-600">
                Anda masuk sebagai Guru Mata Pelajaran (<strong>{authUser.displayName}</strong>).
                Pengaturan kode akses dan akun guru dikelola oleh Administrator sekolah.
              </p>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs space-y-1.5">
                <div>
                  <span className="text-slate-500">Sekolah:</span>{' '}
                  <span className="font-semibold text-slate-900">{schoolNameSetting}</span>
                </div>
                <div>
                  <span className="text-slate-500">Mata Pelajaran Diampu:</span>{' '}
                  <span className="font-semibold text-blue-800">
                    {authUser.allowedSubjects.join(', ')}
                  </span>
                </div>
              </div>
            </div>
          ) : (
          <form
            onSubmit={handleSaveSettings}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6"
          >
            <div className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Lock className="h-5 w-5 text-blue-700" />
              Pengaturan Sekolah &amp; Keamanan Akses
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Nama Sekolah (Kop Laporan PDF)
              </label>
              <input
                type="text"
                value={schoolNameSetting}
                onChange={(e) => setSchoolNameSetting(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3.5 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Alamat Sekolah (Kop Laporan PDF)
              </label>
              <input
                type="text"
                value={schoolAddressSetting}
                onChange={(e) => setSchoolAddressSetting(e.target.value)}
                placeholder="Kecamatan Paguyaman, Kabupaten Boalemo, Gorontalo"
                className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3.5 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">NPSN</label>
                <input
                  type="text"
                  value={schoolNpsnSetting}
                  onChange={(e) => setSchoolNpsnSetting(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 text-sm tabular-nums focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Telepon</label>
                <input
                  type="text"
                  value={schoolPhoneSetting}
                  onChange={(e) => setSchoolPhoneSetting(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Kepala Sekolah
                </label>
                <input
                  type="text"
                  value={headmasterNameSetting}
                  onChange={(e) => setHeadmasterNameSetting(e.target.value)}
                  placeholder="Nama Kepala Sekolah"
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Ganti Kode Akses Siswa (Kosongkan jika tidak diubah)
              </label>
              <input
                type="text"
                value={newStudentCode}
                onChange={(e) => setNewStudentCode(e.target.value)}
                placeholder="Contoh: @Ujian2026"
                className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3.5 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Ganti Sandi Administrator (Kosongkan jika tidak diubah)
              </label>
              <input
                type="password"
                value={newAdminPasscode}
                onChange={(e) => setNewAdminPasscode(e.target.value)}
                placeholder="Minimal 6 karakter"
                className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3.5 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>

            {settingsMsg && (
              <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-medium text-blue-900">
                {settingsMsg}
              </div>
            )}

            <button
              type="submit"
              className="min-h-[44px] rounded-xl bg-blue-700 px-6 text-sm font-bold text-white hover:bg-blue-800 cursor-pointer"
            >
              Simpan Pengaturan
            </button>
          </form>
          )}

          <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex items-center gap-2 text-base font-bold text-slate-900">
              <HardDrive className="h-5 w-5 text-blue-700" />
              Cadangan Data &amp; Ketahanan Offline (Multi-Hari)
            </div>
            <p className="text-xs leading-relaxed text-slate-600">
              Seluruh soal, bank soal, dan jawaban siswa disimpan otomatis di penyimpanan permanen
              perangkat (IndexedDB) serta dicadangkan harian di server. Gunakan fitur ekspor/impor
              di bawah jika server atau internet mati selama berhari-hari.
            </p>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">Status Penyimpanan Perangkat</span>
                <span className="tabular-nums font-medium">
                  {storageInfo.persisted ? 'Permanen (Anti-Hapus Otomatis)' : 'Standar Browser'} ·{' '}
                  {storageInfo.usageMB} MB terpakai
                </span>
              </div>
              {!storageInfo.persisted && (
                <button
                  type="button"
                  onClick={async () => {
                    await requestPersistentStorage();
                    setStorageInfo(await getStorageStatus());
                  }}
                  className="text-xs font-bold text-blue-700 hover:underline cursor-pointer"
                >
                  Aktifkan Kunci Penyimpanan Permanen Browser
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                disabled={backupBusy}
                onClick={() => void handleExportExamPackage()}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                <Download className="h-4 w-4 text-blue-700" />
                Ekspor Paket Soal Siswa (.json)
              </button>

              <button
                type="button"
                disabled={backupBusy}
                onClick={() => void handleExportFullBackup()}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                <Download className="h-4 w-4" />
                Unduh Cadangan Lengkap (.json)
              </button>
            </div>

            <label className="flex w-full min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-blue-300 bg-blue-50/60 px-4 text-xs font-bold text-blue-800 hover:bg-blue-50">
              <FolderUp className="h-4 w-4" />
              Pulihkan / Impor Berkas Cadangan Lengkap (.json)
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleImportFullBackup(e)}
                className="hidden"
              />
            </label>
          </div>

          {authUser?.role === 'admin' && <TeacherManagementPanel token={token} />}
        </div>
      )}

      {/* ========================================== */}
      {/* TAB 6: PANDUAN & APK ANDROID */}
      {/* ========================================== */}
      {tab === 'android' && <AndroidGuidesView />}

      {/* MODAL BUAT / EDIT PAKET UJIAN */}
      {examModalOpen && (
        <ExamFormModal
          key={editingExam?.id || `new-${examDefaultSubject}`}
          isOpen={examModalOpen}
          onClose={() => {
            setExamModalOpen(false);
            setEditingExam(null);
          }}
          onSave={handleSaveExam}
          editingExam={editingExam}
          defaultSubject={examDefaultSubject}
          lockSubject={examLockSubject}
          allowedSubjects={authUser?.allowedSubjects}
        />
      )}

      {/* MODAL TAMBAH / EDIT SOAL */}
      {qModalOpen && (
        <QuestionEditorModal
          key={editingQuestion?.id || (qModalBankMode ? 'new-bank' : 'new-exam')}
          isOpen={qModalOpen}
          onClose={() => {
            setQModalOpen(false);
            setEditingQuestion(null);
          }}
          onSave={handleSaveQuestion}
          initialQuestion={editingQuestion}
          token={token}
          isBankMode={qModalBankMode}
          defaultSubject={activeExam?.subject || examDefaultSubject || 'IPA'}
          defaultGradeLevel={activeExam?.gradeLevel || 'SMP Kelas 8'}
          allowedSubjects={authUser?.allowedSubjects}
          lockSubject={false}
        />
      )}

      {/* MODAL IMPOR DARI BANK SOAL (TERFILTER PER MATA PELAJARAN) */}
      {importModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <h3 className="text-lg font-bold text-slate-900">
              Pilih Soal dari Bank Soal ({activeExam?.subject || 'Semua'})
            </h3>
            <p className="text-xs text-slate-500">
              Menampilkan soal Bank Soal khusus mata pelajaran{' '}
              <strong>{activeExam?.subject || '-'}</strong> agar tidak tercampur dengan mapel lain.
            </p>
            <div className="mt-4 space-y-2">
              {bankQuestions
                .filter(
                  (bq) =>
                    !activeExam ||
                    normalizeSubjectName(bq.subject) === normalizeSubjectName(activeExam.subject)
                )
                .map((bq) => {
                  const checked = selectedBankIds.includes(bq.id);
                  return (
                    <label
                      key={bq.id}
                      className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 ${
                        checked ? 'border-blue-600 bg-blue-50' : 'border-slate-200'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedBankIds((prev) =>
                            checked ? prev.filter((x) => x !== bq.id) : [...prev, bq.id]
                          )
                        }
                        className="mt-1 h-4 w-4"
                      />
                      <div className="text-xs">
                        <div className="font-semibold text-slate-600">
                          {bq.subject} · {bq.type.toUpperCase()} · {bq.points} poin
                        </div>
                        <p className="mt-1 text-sm text-slate-900">{bq.prompt}</p>
                      </div>
                    </label>
                  );
                })}
              {bankQuestions.filter(
                (bq) =>
                  !activeExam ||
                  normalizeSubjectName(bq.subject) === normalizeSubjectName(activeExam.subject)
              ).length === 0 && (
                <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
                  Belum ada soal pada Bank Soal untuk mata pelajaran {activeExam?.subject}.
                </div>
              )}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="min-h-[42px] rounded-xl border border-slate-300 px-4 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={selectedBankIds.length === 0}
                onClick={() => void handleImportBankSubmit()}
                className="min-h-[42px] rounded-xl bg-blue-700 px-5 text-xs font-bold text-white disabled:opacity-50 cursor-pointer"
              >
                Salin ({selectedBankIds.length}) Soal
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DETAIL JAWABAN & KOREKSI MANUAL */}
      {gradingSubmission && (
        <StudentSubmissionDetailModal
          key={gradingSubmission.id}
          submission={gradingSubmission}
          exam={exams.find((e) => e.id === gradingSubmission.examId)}
          questions={questionsMap[gradingSubmission.examId] || questions}
          onClose={() => setGradingSubmission(null)}
          onSaveManualGrades={handleSaveManualGrades}
          onExportSinglePdf={(sub) => {
            setPdfModalOptions({
              subject: normalizeSubjectName(sub.examSubject || sub.subject),
              examId: sub.examId,
              submissionId: sub.id,
              mode: 'single',
            });
            setPdfModalOpen(true);
          }}
        />
      )}

      {/* MODAL EKSPOR PDF (PER SISWA / SELURUH SISWA A-Z) */}
      <PdfExportModal
        isOpen={pdfModalOpen}
        onClose={() => setPdfModalOpen(false)}
        schoolProfile={schoolProfile}
        exams={exams}
        questionsMap={questionsMap}
        submissions={submissions}
        initialSubject={pdfModalOptions.subject}
        initialExamId={pdfModalOptions.examId}
        initialSubmissionId={pdfModalOptions.submissionId}
        initialMode={pdfModalOptions.mode}
        allowedSubjects={authUser?.allowedSubjects}
        token={token}
        teacherSignerName={authUser?.displayName}
      />
    </div>
  );
};
