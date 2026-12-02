import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Download,
  Flag,
  FolderUp,
  Grid3X3,
  Lock,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import type {
  Exam,
  Question,
  StudentAnswerValue,
  StudentIdentity,
} from '../types.ts';
import { makeLocalId } from '../utils/idbStorage.ts';
import {
  exportStudentAnswerBackupFile,
  importOfflineExamPackageFile,
} from '../utils/offlinePackages.ts';
import {
  cacheAllStudentExamBundles,
  cacheStudentExamBundle,
  cacheStudentExams,
  clearStudentProgress,
  flushPendingSecurityLogs,
  flushPendingStudentSubmissions,
  getCachedStudentExamBundle,
  getCachedStudentExams,
  getPendingStudentSubmissions,
  hasOfflineStudentVerifier,
  loadStudentProgress,
  queuePendingSecurityLog,
  queuePendingStudentSubmission,
  saveCachedStudentSchoolName,
  saveStudentAccessVerifier,
  saveStudentProgress,
  verifyOfflineStudentCode,
  type PendingStudentSubmission,
} from '../utils/offlineStudentStore.ts';
import { AsasLogo } from './AsasLogo.tsx';

type Step = 'login' | 'identity' | 'instructions' | 'exam' | 'result';

interface StudentFlowProps {
  schoolName: string;
  onEnterAdmin: () => void;
}

const RULES = [
  'Bacalah setiap soal dengan teliti.',
  'Kerjakan soal secara mandiri.',
  'Pilih jawaban yang dianggap paling benar.',
  'Untuk pilihan ganda kompleks, jawaban dapat lebih dari satu.',
  'Pastikan semua soal sudah dikerjakan sebelum mengakhiri ujian.',
  'Waktu ujian berjalan otomatis setelah ujian dimulai.',
  'Jawaban disimpan secara otomatis.',
  'Peserta tidak diperbolehkan keluar dari aplikasi selama ujian berlangsung.',
];

function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
}

export const StudentFlow: React.FC<StudentFlowProps> = ({
  schoolName: initialSchoolName,
  onEnterAdmin,
}) => {
  const [step, setStep] = useState<Step>('login');
  const [accessCode, setAccessCode] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  const [schoolName, setSchoolName] = useState(initialSchoolName);
  const [availableExams, setAvailableExams] = useState<Exam[]>([]);
  const [selectedExamId, setSelectedExamId] = useState<string>('');

  const [identity, setIdentity] = useState<StudentIdentity>({
    fullName: '',
    nis: '',
    className: '',
    subject: '',
    schoolName: initialSchoolName,
  });
  const [identityError, setIdentityError] = useState<string | null>(null);

  const [examData, setExamData] = useState<Exam | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loadingExam, setLoadingExam] = useState(false);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, StudentAnswerValue>>({});
  const [doubtfulIds, setDoubtfulIds] = useState<string[]>([]);
  const [remainingSeconds, setRemainingSeconds] = useState(3600);
  const [startedAt, setStartedAt] = useState<string>('');
  const [violationCount, setViolationCount] = useState(0);
  const [securityWarning, setSecurityWarning] = useState<string | null>(null);
  const [showNavDrawer, setShowNavDrawer] = useState(false);
  const [confirmFinishModal, setConfirmFinishModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [resultInfo, setResultInfo] = useState<{
    savedOffline: boolean;
    offlineSubmission?: PendingStudentSubmission;
    showResultToStudent: boolean;
    autoScore: number | null;
    maxScore: number | null;
    percentage: number | null;
    needsReview: boolean;
  } | null>(null);

  const [offlinePackageNotice, setOfflinePackageNotice] = useState<string | null>(null);
  const [queuedSubmissions, setQueuedSubmissions] = useState<PendingStudentSubmission[]>([]);
  const [resumeAnsweredCount, setResumeAnsweredCount] = useState<number>(0);

  const finishTriggeredRef = useRef(false);

  const refreshQueuedSubmissions = useCallback(async () => {
    const list = await getPendingStudentSubmissions().catch(() => []);
    setQueuedSubmissions(list);
  }, []);

  useEffect(() => {
    setSchoolName(initialSchoolName);
    setIdentity((prev) => ({
      ...prev,
      schoolName: prev.schoolName || initialSchoolName,
    }));
  }, [initialSchoolName]);

  useEffect(() => {
    void refreshQueuedSubmissions();
    const onOnline = () => {
      void flushPendingStudentSubmissions().then(() => {
        void refreshQueuedSubmissions();
        window.dispatchEvent(new Event('asas-pending-changed'));
      });
      void flushPendingSecurityLogs();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [refreshQueuedSubmissions]);

  const handleImportOfflinePackage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLoginError(null);
    setOfflinePackageNotice(null);
    try {
      const info = await importOfflineExamPackageFile(file);
      setSchoolName(info.schoolName);
      setIdentity((prev) => ({ ...prev, schoolName: info.schoolName }));
      setOfflinePackageNotice(
        `Paket soal offline berhasil dimuat (${info.examCount} ujian · ${info.questionCount} soal). Silakan masukkan kode akses untuk memulai.`
      );
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Gagal memuat paket soal offline.');
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    const trimmed = accessCode.trim();
    if (!trimmed) {
      setLoginError('Silakan masukkan kode akses ujian.');
      return;
    }

    setVerifying(true);
    try {
      if (!navigator.onLine) {
        throw new TypeError('Offline');
      }
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 5000);
      let res: Response;
      try {
        res = await fetch('/api/student/verify-code', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: trimmed }),
          signal: controller.signal,
        });
      } finally {
        window.clearTimeout(timeoutId);
      }
      if (res.status >= 502 && res.status <= 504) {
        throw new TypeError('Gateway offline');
      }
      const data = (await res.json().catch(() => ({}))) as {
        valid?: boolean;
        error?: string;
        schoolName?: string;
        exams?: Exam[];
      };
      if (!res.ok || !data.valid) {
        setLoginError(data.error || 'Kode akses tidak valid. Silakan masukkan kembali.');
        return;
      }
      const exams = data.exams || [];
      await cacheStudentExams(exams);
      await saveStudentAccessVerifier(trimmed);
      if (data.schoolName) {
        setSchoolName(data.schoolName);
        setIdentity((prev) => ({ ...prev, schoolName: data.schoolName! }));
        await saveCachedStudentSchoolName(data.schoolName);
      }

      // Prefetch seluruh soal ujian aktif ke IndexedDB agar siap jika internet mati mendadak
      try {
        const bundleCtrl = new AbortController();
        const bundleTimer = window.setTimeout(() => bundleCtrl.abort(), 3500);
        try {
          const bundleRes = await fetch('/api/student/offline-bundle', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code: trimmed }),
            signal: bundleCtrl.signal,
          });
          if (bundleRes.ok) {
            const bundle = (await bundleRes.json()) as {
              exams?: Exam[];
              questionsByExam?: Record<string, Question[]>;
            } | null;
            if (bundle?.exams && bundle?.questionsByExam) {
              await cacheAllStudentExamBundles(bundle.exams, bundle.questionsByExam);
            }
          }
        } finally {
          window.clearTimeout(bundleTimer);
        }
      } catch {
        // Lanjutkan jika prefetch timeout; soal tetap dicache saat memilih ujian
      }

      setAvailableExams(exams);
      if (exams.length > 0) {
        setSelectedExamId(exams[0].id);
        setIdentity((prev) => ({ ...prev, subject: exams[0].subject }));
      }
      setStep('identity');
    } catch {
      const hasVerifier = await hasOfflineStudentVerifier();
      if (hasVerifier) {
        const valid = await verifyOfflineStudentCode(trimmed);
        if (!valid) {
          setLoginError('Kode akses offline tidak cocok. Pastikan kode dari pengawas benar.');
          return;
        }
      }
      const cached = await getCachedStudentExams();
      if (cached.length > 0) {
        setAvailableExams(cached);
        setSelectedExamId(cached[0].id);
        setIdentity((prev) => ({ ...prev, subject: cached[0].subject }));
        setStep('identity');
      } else {
        setLoginError(
          'Tidak dapat terhubung ke server dan belum ada paket soal tersimpan di perangkat. Gunakan tombol Muat Paket Soal Offline (.json) dari guru.'
        );
      }
    } finally {
      setVerifying(false);
    }
  };

  const handleIdentitySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIdentityError(null);
    if (
      !identity.fullName.trim() ||
      !identity.nis.trim() ||
      !identity.className.trim() ||
      !identity.subject.trim() ||
      !identity.schoolName.trim()
    ) {
      setIdentityError('Semua kolom identitas peserta wajib diisi.');
      return;
    }
    if (!selectedExamId) {
      setIdentityError('Silakan pilih paket ujian terlebih dahulu.');
      return;
    }

    setLoadingExam(true);
    try {
      if (selectedExamId.startsWith('local-exam-') || !navigator.onLine) {
        throw new Error('Local offline exam');
      }
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 5000);
      let res: Response;
      try {
        res = await fetch(`/api/student/exams/${encodeURIComponent(selectedExamId)}`, {
          signal: controller.signal,
        });
      } finally {
        window.clearTimeout(timeoutId);
      }
      if (!res.ok) throw new Error('Gagal memuat soal ujian');
      const data = (await res.json()) as { exam: Exam; questions: Question[] };
      await cacheStudentExamBundle(selectedExamId, data.exam, data.questions);
      const savedDraft = await loadStudentProgress(selectedExamId, identity.nis);
      const savedCount = savedDraft
        ? Object.values(savedDraft.answers || {}).filter((v) => {
            if (v === undefined || v === null) return false;
            if (typeof v === 'string') return v.trim().length > 0;
            if (Array.isArray(v)) return v.length > 0;
            if (typeof v === 'object') return Object.keys(v).length > 0;
            return false;
          }).length
        : 0;
      setResumeAnsweredCount(savedCount);
      setExamData(data.exam);
      setQuestions(data.questions);
      setStep('instructions');
    } catch {
      const cached = await getCachedStudentExamBundle(selectedExamId);
      if (cached && cached.questions.length > 0) {
        const qs = [...cached.questions];
        if (cached.exam.shuffleQuestions && qs.length > 1) {
          for (let i = qs.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [qs[i], qs[j]] = [qs[j], qs[i]];
          }
        }
        const savedDraft = await loadStudentProgress(selectedExamId, identity.nis);
        const savedCount = savedDraft
          ? Object.values(savedDraft.answers || {}).filter((v) => {
              if (v === undefined || v === null) return false;
              if (typeof v === 'string') return v.trim().length > 0;
              if (Array.isArray(v)) return v.length > 0;
              if (typeof v === 'object') return Object.keys(v).length > 0;
              return false;
            }).length
          : 0;
        setResumeAnsweredCount(savedCount);
        setExamData(cached.exam);
        setQuestions(qs);
        setStep('instructions');
      } else {
        setIdentityError(
          'Gagal mengambil paket soal dari server dan soal ujian ini belum tersedia di cache offline perangkat.'
        );
      }
    } finally {
      setLoadingExam(false);
    }
  };

  const handleStartExam = async () => {
    if (!examData) return;
    finishTriggeredRef.current = false;

    const saved = await loadStudentProgress(examData.id, identity.nis);
    if (
      saved &&
      saved.identity?.nis?.trim().toLowerCase() === identity.nis.trim().toLowerCase()
    ) {
      setAnswers(saved.answers || {});
      setDoubtfulIds(saved.doubtfulIds || []);
      setCurrentIndex(Math.min(saved.currentIndex || 0, Math.max(0, questions.length - 1)));
      setRemainingSeconds(
        saved.remainingSeconds > 0 ? saved.remainingSeconds : examData.durationMinutes * 60
      );
      setStartedAt(saved.startedAt || new Date().toISOString());
      setViolationCount(saved.violationCount || 0);
    } else {
      setAnswers({});
      setDoubtfulIds([]);
      setCurrentIndex(0);
      setRemainingSeconds(examData.durationMinutes * 60);
      setStartedAt(new Date().toISOString());
      setViolationCount(0);
    }

    try {
      if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Abaikan jika browser/iframe membatasi fullscreen otomatis
    }

    const androidBridge = (
      window as unknown as { AsasAndroid?: { enterExamLock?: () => void } }
    ).AsasAndroid;
    androidBridge?.enterExamLock?.();

    setStep('exam');
  };

  const submitExamNow = useCallback(async () => {
    if (!examData || finishTriggeredRef.current) return;
    finishTriggeredRef.current = true;
    setSubmitting(true);
    setConfirmFinishModal(false);

    const totalDuration = examData.durationMinutes * 60;
    const elapsedSeconds = Math.max(0, totalDuration - remainingSeconds);
    const clientSubmissionId = makeLocalId('sub');
    const submittedAt = new Date().toISOString();

    const payload = {
      clientSubmissionId,
      examId: examData.id,
      studentName: identity.fullName.trim(),
      nis: identity.nis.trim(),
      className: identity.className.trim(),
      schoolName: identity.schoolName.trim(),
      subject: identity.subject.trim(),
      startedAt: startedAt || submittedAt,
      submittedAt,
      elapsedSeconds,
      answers,
      violationCount,
    };

    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen().catch(() => undefined);
      }
    } catch {
      // Abaikan
    }

    const androidBridge = (
      window as unknown as { AsasAndroid?: { exitExamLock?: () => void } }
    ).AsasAndroid;
    androidBridge?.exitExamLock?.();

    const saveOfflineFallback = async () => {
      const queuedItem = await queuePendingStudentSubmission(payload, examData.title);
      await clearStudentProgress(examData.id, identity.nis);
      await refreshQueuedSubmissions();
      window.dispatchEvent(new Event('asas-pending-changed'));
      setResultInfo({
        savedOffline: true,
        offlineSubmission: queuedItem,
        showResultToStudent: false,
        autoScore: null,
        maxScore: null,
        percentage: null,
        needsReview: false,
      });
      setStep('result');
    };

    if (examData.id.startsWith('local-exam-') || !navigator.onLine) {
      await saveOfflineFallback();
      setSubmitting(false);
      return;
    }

    try {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 6000);
      let res: Response;
      try {
        res = await fetch('/api/student/submissions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
      } finally {
        window.clearTimeout(timeoutId);
      }
      if (!res.ok) throw new Error('Server gagal memproses');
      const data = (await res.json()) as {
        showResultToStudent: boolean;
        autoScore: number | null;
        maxScore: number | null;
        percentage: number | null;
        needsReview: boolean;
      };
      await clearStudentProgress(examData.id, identity.nis);
      setResultInfo({
        savedOffline: false,
        ...data,
      });
      setStep('result');
    } catch {
      await saveOfflineFallback();
    } finally {
      setSubmitting(false);
    }
  }, [examData, remainingSeconds, identity, startedAt, answers, violationCount, refreshQueuedSubmissions]);

  // Timer ujian otomatis
  useEffect(() => {
    if (step !== 'exam') return;
    const timer = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          void submitExamNow();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [step, submitExamNow]);

  // Simpan otomatis jawaban ke IndexedDB & localStorage perangkat (termasuk saat tab ditutup mendadak)
  useEffect(() => {
    if (step !== 'exam' || !examData) return;
    const draftPayload = {
      examId: examData.id,
      identity,
      answers,
      doubtfulIds,
      currentIndex,
      startedAt,
      remainingSeconds,
      violationCount,
    };
    void saveStudentProgress(draftPayload);

    const flushSyncToLocal = () => {
      try {
        const cleanNis = identity.nis?.trim().toLowerCase();
        const specificKey = cleanNis ? `${examData.id}::${cleanNis}` : examData.id;
        localStorage.setItem(
          `asas_student_progress_${specificKey}`,
          JSON.stringify(draftPayload)
        );
        localStorage.setItem(
          `asas_student_progress_${examData.id}`,
          JSON.stringify(draftPayload)
        );
      } catch {
        // Abaikan jika localStorage penuh
      }
    };
    window.addEventListener('pagehide', flushSyncToLocal);
    window.addEventListener('beforeunload', flushSyncToLocal);
    return () => {
      window.removeEventListener('pagehide', flushSyncToLocal);
      window.removeEventListener('beforeunload', flushSyncToLocal);
    };
  }, [
    step,
    examData,
    identity,
    answers,
    doubtfulIds,
    currentIndex,
    startedAt,
    remainingSeconds,
    violationCount,
  ]);

  // Pemantau keamanan selama ujian berlangsung
  useEffect(() => {
    if (step !== 'exam' || !examData) return;

    const recordViolation = (eventType: string, details: string) => {
      setViolationCount((v) => v + 1);
      setSecurityWarning(details);
      fetch('/api/student/security-log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          examId: examData.id,
          studentName: identity.fullName,
          nis: identity.nis,
          className: identity.className,
          eventType,
          details,
        }),
      })
        .then((res) => {
          if (!res.ok) throw new Error('offline');
        })
        .catch(() => {
          void queuePendingSecurityLog({
            examId: examData.id,
            studentName: identity.fullName,
            nis: identity.nis,
            className: identity.className,
            eventType,
            details,
          });
        });
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        recordViolation(
          'TAB_SWITCH',
          'Peringatan: Peserta berpindah tab atau meninggalkan layar ujian.'
        );
      }
    };
    const onBlur = () => {
      recordViolation(
        'WINDOW_BLUR',
        'Peringatan: Fokus layar berpindah ke aplikasi atau jendela lain.'
      );
    };
    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onBlur);
    document.addEventListener('contextmenu', onContextMenu);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('contextmenu', onContextMenu);
    };
  }, [step, examData, identity]);

  const currentQuestion = questions[currentIndex];

  const isQuestionAnswered = (qId: string): boolean => {
    const val = answers[qId];
    if (val === undefined || val === null) return false;
    if (typeof val === 'string') return val.trim().length > 0;
    if (Array.isArray(val)) return val.length > 0;
    if (typeof val === 'object') return Object.keys(val).length > 0;
    return false;
  };

  const answeredCount = useMemo(
    () => questions.filter((q) => isQuestionAnswered(q.id)).length,
    [questions, answers]
  );

  // ==========================================
  // RENDER LOGIN SISWA
  // ==========================================
  if (step === 'login') {
    return (
      <div className="mx-auto flex min-h-[calc(100vh-80px)] max-w-md flex-col justify-center px-4 py-10">
        <div className="rounded-3xl border border-slate-200 bg-white p-7 shadow-sm">
          <div className="flex flex-col items-center text-center">
            <AsasLogo size="lg" showSubtitle={false} />
            <h1 className="mt-4 text-xl font-extrabold tracking-tight text-slate-900">
              ASAS — Aplikasi Simpel Asesmen Sekolah
            </h1>
            <p className="mt-1 text-sm text-slate-600">{schoolName}</p>
          </div>

          <form onSubmit={handleLogin} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="student-access-code"
                className="mb-1.5 block text-xs font-semibold text-slate-700"
              >
                Kode Akses Ujian
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="student-access-code"
                  type="text"
                  value={accessCode}
                  onChange={(e) => setAccessCode(e.target.value)}
                  placeholder="Masukkan kode akses dari pengawas"
                  autoComplete="off"
                  className="w-full min-h-[48px] rounded-xl border border-slate-300 bg-white pl-10 pr-4 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            {loginError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{loginError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={verifying}
              className="w-full min-h-[48px] rounded-xl bg-blue-700 text-sm font-bold text-white transition hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
            >
              {verifying ? 'MEMERIKSA...' : 'MASUK'}
            </button>
          </form>

          <div className="mt-5 border-t border-slate-100 pt-4 space-y-3">
            {offlinePackageNotice && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900">
                {offlinePackageNotice}
              </div>
            )}

            <label className="flex w-full min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-100">
              <FolderUp className="h-4 w-4 text-blue-700" />
              Muat Paket Soal Offline (.json) dari Guru
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleImportOfflinePackage(e)}
                className="hidden"
              />
            </label>

            {queuedSubmissions.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-2">
                <p className="font-semibold tabular-nums">
                  Ada {queuedSubmissions.length} jawaban ujian tersimpan di perangkat ini yang belum terkirim ke server.
                </p>
                <div className="flex flex-wrap gap-2">
                  {queuedSubmissions.map((sub) => (
                    <button
                      key={sub.clientSubmissionId}
                      type="button"
                      onClick={() => exportStudentAnswerBackupFile(sub)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Unduh Jawaban {sub.payload.studentName}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="pt-1 text-center">
              <button
                type="button"
                onClick={onEnterAdmin}
                className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
              >
                Masuk sebagai Guru / Administrator
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ==========================================
  // RENDER IDENTITAS PESERTA
  // ==========================================
  if (step === 'identity') {
    return (
      <div className="mx-auto max-w-xl px-4 py-8">
        <div className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm">
          <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
              <UserCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">Identitas Peserta Ujian</h2>
              <p className="text-xs text-slate-600">
                Lengkapi data diri Anda sebelum memulai pengerjaan soal.
              </p>
            </div>
          </div>

          <form onSubmit={handleIdentitySubmit} className="mt-5 space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Pilih Paket Ujian Aktif
              </label>
              <select
                value={selectedExamId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedExamId(id);
                  const found = availableExams.find((ex) => ex.id === id);
                  if (found) {
                    setIdentity((prev) => ({ ...prev, subject: found.subject }));
                  }
                }}
                className="w-full min-h-[46px] rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                {availableExams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.title} ({ex.gradeLevel} · {ex.durationMinutes} menit)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Nama Lengkap
              </label>
              <input
                type="text"
                value={identity.fullName}
                onChange={(e) => setIdentity({ ...identity, fullName: e.target.value })}
                placeholder="Contoh: Ahmad Pratama"
                className="w-full min-h-[46px] rounded-xl border border-slate-300 px-3.5 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  NIS / NISN
                </label>
                <input
                  type="text"
                  value={identity.nis}
                  onChange={(e) => setIdentity({ ...identity, nis: e.target.value })}
                  placeholder="Contoh: 0091234567"
                  className="w-full min-h-[46px] rounded-xl border border-slate-300 px-3.5 text-sm tabular-nums focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Kelas
                </label>
                <input
                  type="text"
                  value={identity.className}
                  onChange={(e) => setIdentity({ ...identity, className: e.target.value })}
                  placeholder="Contoh: VIII-A atau VI-B"
                  className="w-full min-h-[46px] rounded-xl border border-slate-300 px-3.5 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Mata Pelajaran
                </label>
                <input
                  type="text"
                  value={identity.subject}
                  onChange={(e) => setIdentity({ ...identity, subject: e.target.value })}
                  className="w-full min-h-[46px] rounded-xl border border-slate-300 px-3.5 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Nama Sekolah
                </label>
                <input
                  type="text"
                  value={identity.schoolName}
                  onChange={(e) => setIdentity({ ...identity, schoolName: e.target.value })}
                  className="w-full min-h-[46px] rounded-xl border border-slate-300 px-3.5 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            {identityError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700">
                {identityError}
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => setStep('login')}
                className="min-h-[46px] rounded-xl border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Kembali
              </button>
              <button
                type="submit"
                disabled={loadingExam}
                className="flex-1 min-h-[46px] rounded-xl bg-blue-700 text-sm font-bold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
              >
                {loadingExam ? 'MEMUAT SOAL...' : 'LANJUTKAN'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // ==========================================
  // RENDER PETUNJUK UJIAN
  // ==========================================
  if (step === 'instructions' && examData) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-8">
        <div className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm">
          <div className="border-b border-slate-100 pb-4">
            <h2 className="text-xl font-bold text-slate-900">Petunjuk Pengerjaan Ujian</h2>
            <p className="mt-1 text-sm text-slate-600">
              {examData.title} · {questions.length} Soal · Durasi {examData.durationMinutes} Menit
            </p>
          </div>

          {resumeAnsweredCount > 0 && (
            <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-950">
              Ditemukan progres ujian tersimpan ({resumeAnsweredCount} soal sudah dijawab). Jawaban Anda sebelumnya tetap tersimpan dan akan otomatis dilanjutkan saat Anda menekan Mulai Ujian.
            </div>
          )}

          {examData.instructions && examData.instructions.trim() && (
            <div className="mt-5 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-950 whitespace-pre-wrap">
              <p className="text-xs font-bold uppercase tracking-wider text-blue-800 mb-1">
                Petunjuk Khusus dari Guru
              </p>
              {examData.instructions}
            </div>
          )}

          <ol className="mt-5 space-y-3 text-sm text-slate-700">
            {RULES.map((rule, idx) => (
              <li
                key={idx}
                className="flex items-start gap-3 rounded-xl border border-slate-100 bg-slate-50 px-4 py-3"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-blue-700 text-xs font-bold text-white tabular-nums">
                  {idx + 1}
                </span>
                <span className="leading-relaxed">{rule}</span>
              </li>
            ))}
          </ol>

          <div className="mt-6 flex items-center justify-between gap-3 border-t border-slate-100 pt-5">
            <button
              type="button"
              onClick={() => setStep('identity')}
              className="min-h-[46px] rounded-xl border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Ubah Identitas
            </button>
            <button
              type="button"
              onClick={() => void handleStartExam()}
              className="flex-1 min-h-[48px] rounded-xl bg-blue-700 text-sm font-bold text-white hover:bg-blue-800 cursor-pointer"
            >
              MULAI UJIAN
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ==========================================
  // RENDER PENGERJAAN SOAL
  // ==========================================
  if (step === 'exam' && examData && currentQuestion) {
    const isDoubtful = doubtfulIds.includes(currentQuestion.id);

    return (
      <div className="min-h-screen bg-slate-50 pb-28">
        {/* Top Bar Ujian */}
        <div className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur-md">
          <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900 truncate">
                {identity.subject}
              </div>
              <div className="text-xs text-slate-600 truncate">
                {identity.fullName} · {identity.className}
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-900 tabular-nums flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-blue-700" />
                {formatDuration(remainingSeconds)}
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-800 tabular-nums">
                Soal {currentIndex + 1} / {questions.length}
              </div>
              <button
                type="button"
                onClick={() => setShowNavDrawer((v) => !v)}
                aria-label="Navigasi nomor soal"
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Grid3X3 className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Peringatan Keamanan */}
        {securityWarning && (
          <div className="mx-auto mt-3 max-w-4xl px-4">
            <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 shrink-0 text-rose-700" />
                <span>
                  {securityWarning} (Tercatat: {violationCount}x)
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSecurityWarning(null)}
                className="font-bold text-rose-700 hover:underline cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        )}

        {/* Drawer Navigasi Nomor Soal */}
        {showNavDrawer && (
          <div className="mx-auto mt-4 max-w-4xl px-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span className="font-bold text-slate-900">
                  Navigasi Nomor Soal ({answeredCount} / {questions.length} terjawab)
                </span>
                <div className="flex items-center gap-3">
                  <span>Biru: Dijawab</span>
                  <span>Kuning: Ragu-ragu</span>
                  <span>Abu: Kosong</span>
                </div>
              </div>
              <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
                {questions.map((q, idx) => {
                  const answered = isQuestionAnswered(q.id);
                  const doubtful = doubtfulIds.includes(q.id);
                  const isCurrent = idx === currentIndex;
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => {
                        setCurrentIndex(idx);
                        setShowNavDrawer(false);
                      }}
                      className={`min-h-[44px] rounded-xl border text-sm font-bold tabular-nums transition cursor-pointer ${
                        isCurrent
                          ? 'ring-2 ring-blue-700 ring-offset-1 border-blue-700'
                          : 'border-slate-200'
                      } ${
                        doubtful
                          ? 'bg-amber-400 text-slate-900 border-amber-500'
                          : answered
                            ? 'bg-blue-700 text-white border-blue-700'
                            : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Konten Soal */}
        <main className="mx-auto mt-5 max-w-4xl px-4">
          <div className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-8 shadow-xs">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 text-xs text-slate-500">
              <span>
                Nomor {currentIndex + 1} · Bobot {currentQuestion.points} poin
              </span>
              {isDoubtful && (
                <span className="font-bold text-amber-700">Ditandai Ragu-Ragu</span>
              )}
            </div>

            <p className="text-base sm:text-lg font-medium leading-relaxed text-slate-900 whitespace-pre-line">
              {currentQuestion.prompt}
            </p>

            {currentQuestion.imageUrl && (
              <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 p-2">
                <img
                  src={currentQuestion.imageUrl}
                  alt={`Gambar soal nomor ${currentIndex + 1}`}
                  referrerPolicy="no-referrer"
                  className="mx-auto max-h-72 rounded-xl object-contain"
                />
              </div>
            )}

            {/* A. Pilihan Ganda Biasa */}
            {currentQuestion.type === 'pg' && (
              <div className="mt-6 space-y-3">
                {(currentQuestion.options || []).map((opt) => {
                  const selected = answers[currentQuestion.id] === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setAnswers((prev) => ({ ...prev, [currentQuestion.id]: opt.id }))
                      }
                      className={`flex w-full min-h-[52px] items-center gap-3.5 rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                        selected
                          ? 'border-blue-700 bg-blue-50 text-blue-950'
                          : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-bold ${
                          selected
                            ? 'bg-blue-700 text-white'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {opt.label}
                      </span>
                      <span className="text-sm sm:text-base">{opt.text}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* B. Pilihan Ganda Kompleks */}
            {currentQuestion.type === 'pg_kompleks' && (
              <div className="mt-6 space-y-3">
                <p className="text-xs font-semibold text-blue-700">
                  Pilih lebih dari satu jawaban yang benar:
                </p>
                {(currentQuestion.options || []).map((opt) => {
                  const currentList = Array.isArray(answers[currentQuestion.id])
                    ? (answers[currentQuestion.id] as string[])
                    : [];
                  const checked = currentList.includes(opt.id);
                  return (
                    <label
                      key={opt.id}
                      className={`flex w-full min-h-[52px] cursor-pointer items-center gap-3.5 rounded-2xl border p-3.5 transition ${
                        checked
                          ? 'border-blue-700 bg-blue-50 text-blue-950'
                          : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          const next = checked
                            ? currentList.filter((x) => x !== opt.id)
                            : [...currentList, opt.id];
                          setAnswers((prev) => ({ ...prev, [currentQuestion.id]: next }));
                        }}
                        className="h-5 w-5 rounded border-slate-300 text-blue-700"
                      />
                      <span className="font-bold text-sm">{opt.label}.</span>
                      <span className="text-sm sm:text-base">{opt.text}</span>
                    </label>
                  );
                })}
              </div>
            )}

            {/* C1. Benar - Salah */}
            {currentQuestion.type === 'benar_salah' && (
              <div className="mt-6 space-y-3">
                {(currentQuestion.statements || []).map((st) => {
                  const map =
                    (answers[currentQuestion.id] as Record<string, boolean> | undefined) || {};
                  const val = map[st.id];
                  return (
                    <div
                      key={st.id}
                      className="flex flex-col gap-3 rounded-2xl border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <span className="text-sm sm:text-base text-slate-800">{st.text}</span>
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setAnswers((prev) => ({
                              ...prev,
                              [currentQuestion.id]: { ...map, [st.id]: true },
                            }))
                          }
                          className={`min-h-[44px] rounded-xl px-4 text-xs font-bold transition cursor-pointer ${
                            val === true
                              ? 'bg-emerald-600 text-white'
                              : 'border border-slate-300 bg-white text-slate-700'
                          }`}
                        >
                          BENAR
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setAnswers((prev) => ({
                              ...prev,
                              [currentQuestion.id]: { ...map, [st.id]: false },
                            }))
                          }
                          className={`min-h-[44px] rounded-xl px-4 text-xs font-bold transition cursor-pointer ${
                            val === false
                              ? 'bg-rose-600 text-white'
                              : 'border border-slate-300 bg-white text-slate-700'
                          }`}
                        >
                          SALAH
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* C2. Menjodohkan */}
            {currentQuestion.type === 'menjodohkan' && (
              <div className="mt-6 space-y-3">
                {(currentQuestion.pairs || []).map((p) => {
                  const map =
                    (answers[currentQuestion.id] as Record<string, string> | undefined) || {};
                  return (
                    <div
                      key={p.id}
                      className="grid grid-cols-1 gap-2 rounded-2xl border border-slate-200 p-4 sm:grid-cols-2 sm:items-center"
                    >
                      <span className="text-sm font-semibold text-slate-800">{p.left}</span>
                      <select
                        value={map[p.id] || ''}
                        onChange={(e) =>
                          setAnswers((prev) => ({
                            ...prev,
                            [currentQuestion.id]: { ...map, [p.id]: e.target.value },
                          }))
                        }
                        className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                      >
                        <option value="">-- Pilih pasangan jawaban --</option>
                        {(currentQuestion.matchingRightChoices || []).map((choice) => (
                          <option key={choice} value={choice}>
                            {choice}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>
            )}

            {/* D. Isian Singkat */}
            {currentQuestion.type === 'isian' && (
              <div className="mt-6">
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Ketikkan Jawaban Singkat Anda
                </label>
                <input
                  type="text"
                  value={
                    typeof answers[currentQuestion.id] === 'string'
                      ? (answers[currentQuestion.id] as string)
                      : ''
                  }
                  onChange={(e) =>
                    setAnswers((prev) => ({ ...prev, [currentQuestion.id]: e.target.value }))
                  }
                  placeholder="Tulis jawaban di sini..."
                  className="w-full min-h-[50px] rounded-2xl border border-slate-300 px-4 text-base focus:border-blue-600 focus:outline-none"
                />
              </div>
            )}

            {/* E. Essay / Uraian */}
            {currentQuestion.type === 'essay' && (
              <div className="mt-6">
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Tuliskan Jawaban Uraian Anda
                </label>
                <textarea
                  rows={6}
                  value={
                    typeof answers[currentQuestion.id] === 'string'
                      ? (answers[currentQuestion.id] as string)
                      : ''
                  }
                  onChange={(e) =>
                    setAnswers((prev) => ({ ...prev, [currentQuestion.id]: e.target.value }))
                  }
                  placeholder="Tuliskan penjelasan atau uraian jawaban Anda di sini..."
                  className="w-full rounded-2xl border border-slate-300 p-4 text-sm sm:text-base leading-relaxed focus:border-blue-600 focus:outline-none"
                />
              </div>
            )}
          </div>
        </main>

        {/* Bottom Navigation Bar */}
        <footer className="fixed bottom-0 left-0 right-0 z-30 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur-md">
          <div className="mx-auto flex max-w-4xl items-center justify-between gap-2">
            <button
              type="button"
              disabled={currentIndex === 0}
              onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 sm:px-4 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
              <span className="hidden sm:inline">SEBELUMNYA</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setDoubtfulIds((prev) =>
                  prev.includes(currentQuestion.id)
                    ? prev.filter((id) => id !== currentQuestion.id)
                    : [...prev, currentQuestion.id]
                )
              }
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 sm:px-4 text-xs sm:text-sm font-bold transition cursor-pointer ${
                isDoubtful
                  ? 'bg-amber-400 text-slate-900'
                  : 'border border-amber-300 bg-amber-50 text-amber-900'
              }`}
            >
              <Flag className="h-4 w-4" />
              RAGU-RAGU
            </button>

            {currentIndex < questions.length - 1 ? (
              <button
                type="button"
                onClick={() => setCurrentIndex((i) => Math.min(questions.length - 1, i + 1))}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-blue-700 px-4 text-xs sm:text-sm font-bold text-white hover:bg-blue-800 cursor-pointer"
              >
                SELANJUTNYA
                <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmFinishModal(true)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs sm:text-sm font-bold text-white hover:bg-emerald-700 cursor-pointer"
              >
                SELESAI UJIAN
              </button>
            )}
          </div>
        </footer>

        {/* Modal Konfirmasi Selesai */}
        {confirmFinishModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
            <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
              <h3 className="text-lg font-bold text-slate-900">Akhiri Ujian Sekarang?</h3>
              <p className="mt-2 text-sm text-slate-600">
                Anda telah menjawab <strong className="tabular-nums">{answeredCount}</strong> dari{' '}
                <strong className="tabular-nums">{questions.length}</strong> soal.
                {doubtfulIds.length > 0 && (
                  <span className="block mt-1 text-amber-700 font-medium">
                    Masih ada {doubtfulIds.length} soal bertanda ragu-ragu.
                  </span>
                )}
              </p>
              <div className="mt-5 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setConfirmFinishModal(false)}
                  className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 cursor-pointer"
                >
                  Periksa Lagi
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void submitExamNow()}
                  className="min-h-[44px] rounded-xl bg-emerald-600 px-5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? 'Mengirim...' : 'Ya, Kumpulkan'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ==========================================
  // RENDER HASIL SELESAI UJIAN
  // ==========================================
  return (
    <div className="mx-auto flex min-h-[calc(100vh-80px)] max-w-lg flex-col justify-center px-4 py-10">
      <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
          <CheckCircle2 className="h-9 w-9" />
        </div>
        <h2 className="mt-4 text-2xl font-extrabold text-slate-900">Ujian Telah Selesai</h2>
        <p className="mt-1 text-sm text-slate-600">
          Terima kasih, <strong>{identity.fullName}</strong> ({identity.className})
        </p>

        {resultInfo?.savedOffline ? (
          <div className="mt-5 space-y-3">
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900">
              Jawaban Anda tersimpan aman di memori perangkat (IndexedDB) dan akan otomatis terkirim
              ke server sekolah begitu koneksi internet kembali aktif.
            </div>
            {resultInfo.offlineSubmission && (
              <button
                type="button"
                onClick={() => exportStudentAnswerBackupFile(resultInfo.offlineSubmission!)}
                className="inline-flex w-full min-h-[46px] items-center justify-center gap-2 rounded-xl border border-amber-300 bg-white px-4 text-xs font-bold text-amber-900 hover:bg-amber-50 cursor-pointer"
              >
                <Download className="h-4 w-4" />
                Unduh Berkas Jawaban Offline (.json) untuk Guru
              </button>
            )}
          </div>
        ) : resultInfo?.showResultToStudent && resultInfo.autoScore !== null ? (
          <div className="mt-6 rounded-2xl border border-blue-200 bg-blue-50 p-5">
            <div className="text-xs font-semibold text-blue-800">
              {resultInfo.needsReview ? 'Nilai Sementara (Soal Objektif)' : 'Nilai Akhir Anda'}
            </div>
            <div className="mt-1 text-4xl font-extrabold text-blue-900 tabular-nums">
              {resultInfo.percentage}%
            </div>
            <div className="mt-1 text-xs text-blue-700 tabular-nums">
              Skor {resultInfo.autoScore} dari {resultInfo.maxScore} poin
            </div>
            {resultInfo.needsReview && (
              <p className="mt-2 text-xs text-blue-800">
                Soal uraian/essay sedang menunggu penilaian guru.
              </p>
            )}
          </div>
        ) : (
          <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
            Jawaban Anda telah tersimpan aman di server sekolah.
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            setAccessCode('');
            setStep('login');
          }}
          className="mt-6 w-full min-h-[46px] rounded-xl bg-blue-700 text-sm font-bold text-white hover:bg-blue-800 cursor-pointer"
        >
          Kembali ke Halaman Login
        </button>
      </div>
    </div>
  );
};
