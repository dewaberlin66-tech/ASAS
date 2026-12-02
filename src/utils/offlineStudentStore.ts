import type {
  Exam,
  Question,
  SecurityLog,
  StudentAnswerValue,
  StudentIdentity,
} from '../types.ts';
import {
  createSaltedVerifier,
  idbDelete,
  idbGet,
  idbSet,
  makeLocalId,
  verifySaltedSecret,
} from './idbStorage.ts';
import {
  getCachedExams,
  getCachedQuestionsForExam,
  getSyncedIdMaps,
} from './offlineAdminStore.ts';
import { sanitizeQuestionForStudent } from './scoringEngine.ts';

const KEYS = {
  LAST_EXAMS: 'student_exams_cache',
  EXAM_BUNDLES: 'student_exam_bundles',
  PROGRESS_MAP: 'student_progress_map',
  PENDING_SUBMISSIONS: 'student_pending_submissions',
  PENDING_SECURITY_LOGS: 'student_pending_security_logs',
  STUDENT_VERIFIER: 'student_access_verifier',
  SCHOOL_NAME: 'student_school_name',
};

const LEGACY_KEYS = {
  LAST_EXAMS: 'asas_student_exams_cache',
  EXAM_BUNDLE_PREFIX: 'asas_student_bundle_',
  PROGRESS_PREFIX: 'asas_student_progress_',
  PENDING_SUBMISSIONS: 'asas_student_pending_submissions',
};

export interface StudentProgressDraft {
  examId: string;
  identity: StudentIdentity;
  answers: Record<string, StudentAnswerValue>;
  doubtfulIds: string[];
  currentIndex: number;
  startedAt: string;
  remainingSeconds: number;
  violationCount: number;
}

export interface PendingStudentSubmission {
  id: string;
  clientSubmissionId: string;
  examTitle?: string;
  payload: {
    clientSubmissionId: string;
    examId: string;
    studentName: string;
    nis: string;
    className: string;
    schoolName: string;
    subject: string;
    startedAt: string;
    submittedAt: string;
    elapsedSeconds: number;
    answers: Record<string, StudentAnswerValue>;
    violationCount: number;
  };
  createdAt: string;
}

export async function saveStudentAccessVerifier(
  code: string,
  prebuiltVerifier?: { salt: string; hash: string } | null
): Promise<void> {
  if (prebuiltVerifier?.salt && prebuiltVerifier?.hash) {
    await idbSet(KEYS.STUDENT_VERIFIER, prebuiltVerifier);
    return;
  }
  const verifier = await createSaltedVerifier(code);
  await idbSet(KEYS.STUDENT_VERIFIER, verifier);
}

export async function verifyOfflineStudentCode(code: string): Promise<boolean> {
  const stored = await idbGet<{ salt?: string; hash?: string } | null>(
    KEYS.STUDENT_VERIFIER,
    null
  );
  if (!stored?.salt || !stored?.hash) return false;
  return verifySaltedSecret(code, stored);
}

export async function hasOfflineStudentVerifier(): Promise<boolean> {
  const stored = await idbGet<{ salt?: string; hash?: string } | null>(
    KEYS.STUDENT_VERIFIER,
    null
  );
  return Boolean(stored?.salt && stored?.hash);
}

export async function saveCachedStudentSchoolName(name: string): Promise<void> {
  await idbSet(KEYS.SCHOOL_NAME, name);
}

export async function getCachedStudentSchoolName(): Promise<string> {
  return idbGet<string>(KEYS.SCHOOL_NAME, 'SMP Negeri 10 Paguyaman');
}

export async function cacheStudentExams(exams: Exam[]): Promise<void> {
  await idbSet(KEYS.LAST_EXAMS, exams);
}

export async function getCachedStudentExams(): Promise<Exam[]> {
  const fromIdb = await idbGet<Exam[]>(KEYS.LAST_EXAMS, []);
  const adminCachedExams = await getCachedExams();

  // Gabungkan ujian aktif yang tersimpan di cache siswa maupun paket ujian lokal yang baru dibuat guru offline di perangkat ini
  const mergedMap = new Map<string, Exam>();
  for (const ex of fromIdb) {
    if (ex.isActive) mergedMap.set(ex.id, ex);
  }
  for (const ex of adminCachedExams) {
    if (ex.isActive && !mergedMap.has(ex.id)) {
      mergedMap.set(ex.id, ex);
    }
  }

  if (mergedMap.size > 0) {
    return Array.from(mergedMap.values());
  }

  try {
    const raw = localStorage.getItem(LEGACY_KEYS.LAST_EXAMS);
    return raw ? (JSON.parse(raw) as Exam[]) : [];
  } catch {
    return [];
  }
}

export async function cacheStudentExamBundle(
  examId: string,
  exam: Exam,
  questions: Question[]
): Promise<void> {
  const bundles = await idbGet<Record<string, { exam: Exam; questions: Question[] }>>(
    KEYS.EXAM_BUNDLES,
    {}
  );
  bundles[examId] = { exam, questions };
  await idbSet(KEYS.EXAM_BUNDLES, bundles);
}

export async function cacheAllStudentExamBundles(
  exams: Exam[],
  questionsByExam: Record<string, Question[]>
): Promise<void> {
  const bundles = await idbGet<Record<string, { exam: Exam; questions: Question[] }>>(
    KEYS.EXAM_BUNDLES,
    {}
  );
  for (const exam of exams) {
    const qs = questionsByExam[exam.id];
    if (Array.isArray(qs)) {
      bundles[exam.id] = { exam, questions: qs };
    }
  }
  await idbSet(KEYS.EXAM_BUNDLES, bundles);
  await cacheStudentExams(exams);
}

export async function getCachedStudentExamBundle(
  examId: string
): Promise<{ exam: Exam; questions: Question[] } | null> {
  const bundles = await idbGet<Record<string, { exam: Exam; questions: Question[] }>>(
    KEYS.EXAM_BUNDLES,
    {}
  );

  // Cek apakah guru baru membuat/mengubah soal saat offline di perangkat yang sama
  const adminExams = await getCachedExams();
  const foundExam = adminExams.find((e) => e.id === examId && e.isActive);
  if (foundExam) {
    const adminQuestions = await getCachedQuestionsForExam(examId);
    const hasLocalEdits =
      foundExam.syncPending || adminQuestions.some((q) => q.syncPending);
    if (adminQuestions.length > 0 && (hasLocalEdits || !bundles[examId])) {
      const sanitized = adminQuestions.map((q) =>
        sanitizeQuestionForStudent(q, foundExam.shuffleOptions)
      );
      return { exam: foundExam, questions: sanitized };
    }
  }

  if (bundles[examId]) {
    return bundles[examId];
  }

  try {
    const raw = localStorage.getItem(`${LEGACY_KEYS.EXAM_BUNDLE_PREFIX}${examId}`);
    return raw ? (JSON.parse(raw) as { exam: Exam; questions: Question[] }) : null;
  } catch {
    return null;
  }
}

function makeProgressKey(examId: string, nis?: string): string {
  const cleanNis = nis?.trim().toLowerCase();
  return cleanNis ? `${examId}::${cleanNis}` : examId;
}

export async function saveStudentProgress(draft: StudentProgressDraft): Promise<void> {
  const specificKey = makeProgressKey(draft.examId, draft.identity?.nis);
  const map = await idbGet<Record<string, StudentProgressDraft>>(KEYS.PROGRESS_MAP, {});
  map[specificKey] = draft;
  map[draft.examId] = draft;
  await idbSet(KEYS.PROGRESS_MAP, map);
  try {
    localStorage.setItem(
      `${LEGACY_KEYS.PROGRESS_PREFIX}${specificKey}`,
      JSON.stringify(draft)
    );
    localStorage.setItem(`${LEGACY_KEYS.PROGRESS_PREFIX}${draft.examId}`, JSON.stringify(draft));
  } catch {
    // Abaikan jika localStorage penuh
  }
}

export async function loadStudentProgress(
  examId: string,
  nis?: string
): Promise<StudentProgressDraft | null> {
  const specificKey = makeProgressKey(examId, nis);
  const map = await idbGet<Record<string, StudentProgressDraft>>(KEYS.PROGRESS_MAP, {});
  if (map[specificKey]) return map[specificKey];
  if (map[examId]) {
    const cleanNis = nis?.trim().toLowerCase();
    if (!cleanNis || map[examId].identity?.nis?.trim().toLowerCase() === cleanNis) {
      return map[examId];
    }
  }
  try {
    const rawSpecific = localStorage.getItem(`${LEGACY_KEYS.PROGRESS_PREFIX}${specificKey}`);
    if (rawSpecific) return JSON.parse(rawSpecific) as StudentProgressDraft;
    const raw = localStorage.getItem(`${LEGACY_KEYS.PROGRESS_PREFIX}${examId}`);
    if (raw) {
      const parsed = JSON.parse(raw) as StudentProgressDraft;
      const cleanNis = nis?.trim().toLowerCase();
      if (!cleanNis || parsed.identity?.nis?.trim().toLowerCase() === cleanNis) {
        return parsed;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export async function clearStudentProgress(examId: string, nis?: string): Promise<void> {
  const specificKey = makeProgressKey(examId, nis);
  const cleanNis = nis?.trim().toLowerCase();
  const map = await idbGet<Record<string, StudentProgressDraft>>(KEYS.PROGRESS_MAP, {});
  let changed = false;
  if (map[specificKey]) {
    delete map[specificKey];
    changed = true;
  }
  if (
    map[examId] &&
    (!cleanNis || map[examId].identity?.nis?.trim().toLowerCase() === cleanNis)
  ) {
    delete map[examId];
    changed = true;
  }
  if (changed) {
    await idbSet(KEYS.PROGRESS_MAP, map);
  }
  try {
    localStorage.removeItem(`${LEGACY_KEYS.PROGRESS_PREFIX}${specificKey}`);
    localStorage.removeItem(`${LEGACY_KEYS.PROGRESS_PREFIX}${examId}`);
  } catch {
    // Abaikan
  }
}

export async function getPendingStudentSubmissions(): Promise<PendingStudentSubmission[]> {
  const list = await idbGet<PendingStudentSubmission[]>(KEYS.PENDING_SUBMISSIONS, []);
  try {
    const rawLegacy = localStorage.getItem(LEGACY_KEYS.PENDING_SUBMISSIONS);
    if (rawLegacy) {
      const legacyItems = JSON.parse(rawLegacy) as Array<{
        id: string;
        payload: PendingStudentSubmission['payload'];
        createdAt: string;
      }>;
      if (Array.isArray(legacyItems) && legacyItems.length > 0) {
        const merged = [...list];
        for (const item of legacyItems) {
          const cid = item.payload?.clientSubmissionId || item.id;
          if (!merged.some((m) => m.clientSubmissionId === cid || m.id === item.id)) {
            merged.push({
              id: item.id,
              clientSubmissionId: cid,
              payload: {
                ...item.payload,
                clientSubmissionId: cid,
                submittedAt: item.payload.submittedAt || item.createdAt,
              },
              createdAt: item.createdAt,
            });
          }
        }
        await idbSet(KEYS.PENDING_SUBMISSIONS, merged);
        localStorage.removeItem(LEGACY_KEYS.PENDING_SUBMISSIONS);
        return merged;
      }
    }
  } catch {
    // Abaikan migrasi jika rusak
  }
  return list;
}

export async function getPendingStudentSubmissionCount(): Promise<number> {
  const list = await getPendingStudentSubmissions();
  return list.length;
}

export async function queuePendingStudentSubmission(
  payload: Omit<PendingStudentSubmission['payload'], 'clientSubmissionId' | 'submittedAt'> & {
    clientSubmissionId?: string;
    submittedAt?: string;
  },
  examTitle?: string
): Promise<PendingStudentSubmission> {
  const existing = await getPendingStudentSubmissions();
  const clientSubmissionId = payload.clientSubmissionId || makeLocalId('sub');
  const submittedAt = payload.submittedAt || new Date().toISOString();

  const item: PendingStudentSubmission = {
    id: clientSubmissionId,
    clientSubmissionId,
    examTitle,
    payload: {
      ...payload,
      clientSubmissionId,
      submittedAt,
    },
    createdAt: submittedAt,
  };
  existing.push(item);
  await idbSet(KEYS.PENDING_SUBMISSIONS, existing);
  return item;
}

export async function flushPendingStudentSubmissions(): Promise<number> {
  const pending = await getPendingStudentSubmissions();
  if (pending.length === 0) return 0;

  const { examMap, questionMap } = await getSyncedIdMaps();
  const remaining: PendingStudentSubmission[] = [];
  let sent = 0;

  for (const item of pending) {
    const remappedAnswers: Record<string, StudentAnswerValue> = {};
    for (const [qId, ans] of Object.entries(item.payload.answers || {})) {
      remappedAnswers[questionMap[qId] || qId] = ans;
    }
    const payloadToSend = {
      ...item.payload,
      examId: examMap[item.payload.examId] || item.payload.examId,
      answers: remappedAnswers,
    };

    try {
      const res = await fetch('/api/student/submissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloadToSend),
      });
      if (res.ok) {
        sent++;
      } else if (res.status === 404 || res.status >= 500) {
        // 404 bisa berarti paket ujian lokal guru belum disinkronkan ke server -> pertahankan dalam antrean!
        remaining.push(item);
      } else {
        remaining.push(item);
      }
    } catch {
      remaining.push(item);
    }
  }

  await idbSet(KEYS.PENDING_SUBMISSIONS, remaining);
  return sent;
}

export async function queuePendingSecurityLog(log: Omit<SecurityLog, 'id' | 'createdAt'>): Promise<void> {
  const list = await idbGet<SecurityLog[]>(KEYS.PENDING_SECURITY_LOGS, []);
  list.push({
    ...log,
    id: makeLocalId('sec'),
    createdAt: new Date().toISOString(),
    syncPending: true,
  });
  await idbSet(KEYS.PENDING_SECURITY_LOGS, list);
}

export async function flushPendingSecurityLogs(): Promise<number> {
  const list = await idbGet<SecurityLog[]>(KEYS.PENDING_SECURITY_LOGS, []);
  if (list.length === 0) return 0;

  const remaining: SecurityLog[] = [];
  let sent = 0;
  for (const log of list) {
    try {
      const res = await fetch('/api/student/security-log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(log),
      });
      if (res.ok) sent++;
      else remaining.push(log);
    } catch {
      remaining.push(log);
    }
  }
  await idbSet(KEYS.PENDING_SECURITY_LOGS, remaining);
  return sent;
}

export async function clearStudentOfflineCaches(): Promise<void> {
  await Promise.all([
    idbDelete(KEYS.LAST_EXAMS),
    idbDelete(KEYS.EXAM_BUNDLES),
  ]);
}
