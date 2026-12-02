import { normalizeSubjectName } from '../constants/subjects.ts';
import type {
  AuthUser,
  BankQuestion,
  Exam,
  Question,
  SchoolProfile,
  SecurityLog,
  StudentAnswerValue,
  Submission,
  SubmissionAnswerDetail,
} from '../types.ts';
import {
  createSaltedVerifier,
  idbGet,
  idbSet,
  makeLocalId,
  verifySaltedSecret,
} from './idbStorage.ts';
import { gradeSubmission } from './scoringEngine.ts';

export { makeLocalId };

const KEYS = {
  EXAMS: 'admin_exams_cache',
  QUESTIONS_BY_EXAM: 'admin_questions_by_exam',
  BANK_QUESTIONS: 'admin_bank_questions',
  PENDING_MUTATIONS: 'admin_pending_mutations',
  OFFLINE_VERIFIER: 'admin_offline_verifier',
  TEACHER_VERIFIERS: 'admin_teacher_verifiers',
  SCHOOL_PROFILE_CACHE: 'admin_school_profile_cache',
  SUBMISSIONS_CACHE: 'admin_submissions_cache',
  OFFLINE_SUBMISSIONS: 'admin_offline_submissions',
  PENDING_MANUAL_GRADES: 'admin_pending_manual_grades',
  SECURITY_LOGS_CACHE: 'admin_security_logs_cache',
  EXAM_ID_MAP: 'synced_exam_id_map',
  QUESTION_ID_MAP: 'synced_question_id_map',
} as const;

export type AdminMutation =
  | {
      id: string;
      createdAt: string;
      type: 'create_exam';
      tempExamId: string;
      payload: Omit<Exam, 'id' | 'createdAt' | 'questionCount' | 'syncPending'>;
    }
  | {
      id: string;
      createdAt: string;
      type: 'update_exam';
      examId: string;
      payload: Partial<Exam>;
    }
  | {
      id: string;
      createdAt: string;
      type: 'delete_exam';
      examId: string;
    }
  | {
      id: string;
      createdAt: string;
      type: 'create_question';
      examId: string;
      tempQuestionId: string;
      payload: Record<string, unknown>;
    }
  | {
      id: string;
      createdAt: string;
      type: 'update_question';
      examId: string;
      questionId: string;
      payload: Record<string, unknown>;
    }
  | {
      id: string;
      createdAt: string;
      type: 'delete_question';
      examId: string;
      questionId: string;
    }
  | {
      id: string;
      createdAt: string;
      type: 'create_bank_question';
      tempBankId: string;
      payload: Record<string, unknown>;
    }
  | {
      id: string;
      createdAt: string;
      type: 'update_bank_question';
      bankId: string;
      payload: Record<string, unknown>;
    }
  | {
      id: string;
      createdAt: string;
      type: 'delete_bank_question';
      bankId: string;
    }
  | {
      id: string;
      createdAt: string;
      type: 'import_bank_to_exam';
      examId: string;
      bankQuestionIds: string[];
      tempQuestionIds: string[];
    }
  | {
      id: string;
      createdAt: string;
      type: 'reorder_questions';
      examId: string;
      questionIds: string[];
    };

export interface PendingManualGradeMutation {
  submissionId: string;
  manualScores: Record<string, { points: number; note?: string }>;
  updatedAt: string;
}

export function isLikelyNetworkFailure(err: unknown, res?: Response): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (res && res.status >= 502 && res.status <= 504) return true;
  if (err instanceof TypeError) return true;
  if (err instanceof Error && /network|fetch|offline|timeout|aborted/i.test(err.message)) {
    return true;
  }
  return false;
}

// ==========================================
// OFFLINE ADMIN PASSCODE VERIFIER (SALTED SHA-256)
// ==========================================

export async function saveOfflineAdminVerifier(passcode: string): Promise<void> {
  const verifier = await createSaltedVerifier(passcode);
  await idbSet(KEYS.OFFLINE_VERIFIER, verifier);
}

export async function verifyOfflineAdminPasscode(passcode: string): Promise<boolean> {
  const stored = await idbGet<{ salt?: string; hash?: string } | null>(
    KEYS.OFFLINE_VERIFIER,
    null
  );
  return verifySaltedSecret(passcode, stored);
}

export async function hasOfflineAdminVerifier(): Promise<boolean> {
  const stored = await idbGet<{ salt?: string; hash?: string } | null>(
    KEYS.OFFLINE_VERIFIER,
    null
  );
  return Boolean(stored?.salt && stored?.hash);
}

interface StoredTeacherVerifier {
  verifier: { salt: string; hash: string };
  user: AuthUser;
  updatedAt: string;
}

export async function saveOfflineTeacherVerifier(
  username: string,
  passcode: string,
  user: AuthUser
): Promise<void> {
  const key = username.trim().toLowerCase();
  if (!key || !passcode) return;
  const map = await idbGet<Record<string, StoredTeacherVerifier>>(KEYS.TEACHER_VERIFIERS, {});
  const verifier = await createSaltedVerifier(passcode);
  map[key] = {
    verifier,
    user: { ...user, username: key },
    updatedAt: new Date().toISOString(),
  };
  await idbSet(KEYS.TEACHER_VERIFIERS, map);
}

export async function removeOfflineTeacherVerifier(username: string): Promise<void> {
  const key = username.trim().toLowerCase();
  if (!key) return;
  const map = await idbGet<Record<string, StoredTeacherVerifier>>(KEYS.TEACHER_VERIFIERS, {});
  if (map[key]) {
    delete map[key];
    await idbSet(KEYS.TEACHER_VERIFIERS, map);
  }
}

export async function verifyOfflineTeacherPasscode(
  username: string,
  passcode: string
): Promise<AuthUser | null> {
  const key = username.trim().toLowerCase();
  if (!key) return null;
  const map = await idbGet<Record<string, StoredTeacherVerifier>>(KEYS.TEACHER_VERIFIERS, {});
  const entry = map[key];
  if (!entry) return null;
  const ok = await verifySaltedSecret(passcode, entry.verifier);
  return ok ? entry.user : null;
}

export async function hasOfflineTeacherVerifier(username?: string): Promise<boolean> {
  const map = await idbGet<Record<string, StoredTeacherVerifier>>(KEYS.TEACHER_VERIFIERS, {});
  if (username) {
    return Boolean(map[username.trim().toLowerCase()]);
  }
  return Object.keys(map).length > 0;
}

export async function saveCachedSchoolProfile(profile: SchoolProfile): Promise<void> {
  await idbSet(KEYS.SCHOOL_PROFILE_CACHE, profile);
}

export async function getCachedSchoolProfile(): Promise<SchoolProfile | null> {
  return idbGet<SchoolProfile | null>(KEYS.SCHOOL_PROFILE_CACHE, null);
}

export function canAuthUserAccessExam(user: AuthUser | null, exam: Exam): boolean {
  if (!user || user.role === 'admin') return true;
  const subj = normalizeSubjectName(exam.subject);
  const allowed = new Set(user.allowedSubjects.map((s) => normalizeSubjectName(s)));
  if (!allowed.has(subj)) return false;
  if (exam.teacherId && exam.teacherId !== user.userId) return false;
  return true;
}

export function canAuthUserAccessBank(user: AuthUser | null, item: BankQuestion): boolean {
  if (!user || user.role === 'admin') return true;
  const subj = normalizeSubjectName(item.subject);
  const allowed = new Set(user.allowedSubjects.map((s) => normalizeSubjectName(s)));
  if (!allowed.has(subj)) return false;
  if (item.teacherId && item.teacherId !== user.userId) return false;
  return true;
}

export function canAuthUserAccessSubmission(
  user: AuthUser | null,
  sub: Submission,
  accessibleExamIds: Set<string>
): boolean {
  if (!user || user.role === 'admin') return true;
  if (accessibleExamIds.has(sub.examId)) return true;
  const subj = normalizeSubjectName(sub.examSubject || sub.subject);
  const allowed = new Set(user.allowedSubjects.map((s) => normalizeSubjectName(s)));
  return allowed.has(subj);
}

// ==========================================
// CACHED EXAMS, QUESTIONS & BANK SOAL
// ==========================================

export async function getCachedExams(): Promise<Exam[]> {
  return idbGet<Exam[]>(KEYS.EXAMS, []);
}

export async function saveCachedExams(exams: Exam[]): Promise<void> {
  await idbSet(KEYS.EXAMS, exams);
}

export async function getCachedQuestionsMap(): Promise<Record<string, Question[]>> {
  return idbGet<Record<string, Question[]>>(KEYS.QUESTIONS_BY_EXAM, {});
}

export async function saveCachedQuestionsMap(map: Record<string, Question[]>): Promise<void> {
  await idbSet(KEYS.QUESTIONS_BY_EXAM, map);
}

export async function getCachedQuestionsForExam(examId: string): Promise<Question[]> {
  const map = await getCachedQuestionsMap();
  return map[examId] || [];
}

export async function saveCachedQuestionsForExam(
  examId: string,
  questions: Question[]
): Promise<void> {
  const map = await getCachedQuestionsMap();
  map[examId] = questions;
  await idbSet(KEYS.QUESTIONS_BY_EXAM, map);

  const exams = await getCachedExams();
  const updatedExams = exams.map((e) =>
    e.id === examId ? { ...e, questionCount: questions.length } : e
  );
  await saveCachedExams(updatedExams);
}

export async function getCachedBankQuestions(): Promise<BankQuestion[]> {
  return idbGet<BankQuestion[]>(KEYS.BANK_QUESTIONS, []);
}

export async function saveCachedBankQuestions(items: BankQuestion[]): Promise<void> {
  await idbSet(KEYS.BANK_QUESTIONS, items);
}

export async function getPendingMutations(): Promise<AdminMutation[]> {
  return idbGet<AdminMutation[]>(KEYS.PENDING_MUTATIONS, []);
}

export async function setPendingMutations(list: AdminMutation[]): Promise<void> {
  await idbSet(KEYS.PENDING_MUTATIONS, list);
}

export async function enqueueAdminMutation(mutation: AdminMutation): Promise<AdminMutation[]> {
  const list = await getPendingMutations();
  const next = [...list, mutation];
  await setPendingMutations(next);
  return next;
}

// ==========================================
// CACHED & OFFLINE SUBMISSIONS + MANUAL GRADING
// ==========================================

export async function getCachedSubmissions(): Promise<Submission[]> {
  return idbGet<Submission[]>(KEYS.SUBMISSIONS_CACHE, []);
}

export async function saveCachedSubmissions(submissions: Submission[]): Promise<void> {
  await idbSet(KEYS.SUBMISSIONS_CACHE, submissions);
}

export async function getOfflineSubmissions(): Promise<Submission[]> {
  return idbGet<Submission[]>(KEYS.OFFLINE_SUBMISSIONS, []);
}

export async function saveOfflineSubmissions(submissions: Submission[]): Promise<void> {
  await idbSet(KEYS.OFFLINE_SUBMISSIONS, submissions);
}

export async function getPendingManualGrades(): Promise<PendingManualGradeMutation[]> {
  return idbGet<PendingManualGradeMutation[]>(KEYS.PENDING_MANUAL_GRADES, []);
}

export async function savePendingManualGrades(
  list: PendingManualGradeMutation[]
): Promise<void> {
  await idbSet(KEYS.PENDING_MANUAL_GRADES, list);
}

export async function getCachedSecurityLogs(): Promise<SecurityLog[]> {
  return idbGet<SecurityLog[]>(KEYS.SECURITY_LOGS_CACHE, []);
}

export async function saveCachedSecurityLogs(logs: SecurityLog[]): Promise<void> {
  await idbSet(KEYS.SECURITY_LOGS_CACHE, logs);
}

export async function getSyncedIdMaps(): Promise<{
  examMap: Record<string, string>;
  questionMap: Record<string, string>;
}> {
  const [examMap, questionMap] = await Promise.all([
    idbGet<Record<string, string>>(KEYS.EXAM_ID_MAP, {}),
    idbGet<Record<string, string>>(KEYS.QUESTION_ID_MAP, {}),
  ]);
  return { examMap, questionMap };
}

export async function recordSyncedIdMapping(
  kind: 'exam' | 'question',
  oldId: string,
  newId: string
): Promise<void> {
  const key = kind === 'exam' ? KEYS.EXAM_ID_MAP : KEYS.QUESTION_ID_MAP;
  const map = await idbGet<Record<string, string>>(key, {});
  map[oldId] = newId;
  await idbSet(key, map);
}

export async function getPendingMutationCount(): Promise<number> {
  const [mutations, offlineSubs, manualGrades] = await Promise.all([
    getPendingMutations(),
    getOfflineSubmissions(),
    getPendingManualGrades(),
  ]);
  return mutations.length + offlineSubs.length + manualGrades.length;
}

export function applyManualGradesToSubmission(
  submission: Submission,
  manualScores: Record<string, { points: number; note?: string }>
): Submission {
  let autoTotal = 0;
  let manualTotal = 0;
  let maxScore = 0;

  const updatedBreakdown: SubmissionAnswerDetail[] = submission.questionBreakdown.map((item) => {
    maxScore += Number(item.maxPoints) || 0;
    const override = manualScores[item.questionId];
    if (override && typeof override.points === 'number' && !Number.isNaN(override.points)) {
      const clamped = Math.max(0, Math.min(item.maxPoints, Number(override.points)));
      manualTotal += clamped;
      return {
        ...item,
        manualPoints: clamped,
        finalPoints: clamped,
        needsManualReview: false,
        teacherNote: typeof override.note === 'string' ? override.note : item.teacherNote,
      };
    }
    if (item.manualPoints !== null && item.manualPoints !== undefined) {
      manualTotal += Number(item.manualPoints);
      return {
        ...item,
        finalPoints: Number(item.manualPoints),
        needsManualReview: false,
      };
    }
    autoTotal += Number(item.autoPoints) || 0;
    return item;
  });

  const stillNeedsReview = updatedBreakdown.some((i) => i.needsManualReview);
  const totalScore = Number((autoTotal + manualTotal).toFixed(2));
  const percentage = maxScore > 0 ? Number(((totalScore / maxScore) * 100).toFixed(2)) : 0;

  return {
    ...submission,
    questionBreakdown: updatedBreakdown,
    manualScore: Number(manualTotal.toFixed(2)),
    totalScore,
    maxScore: Number(maxScore.toFixed(2)),
    percentage,
    status: stillNeedsReview ? 'needs_review' : 'graded',
  };
}

export async function saveManualGradeOffline(
  submission: Submission,
  manualScores: Record<string, { points: number; note?: string }>
): Promise<void> {
  const updated = applyManualGradesToSubmission(submission, manualScores);

  const offlineSubs = await getOfflineSubmissions();
  const isOfflineSub = offlineSubs.some(
    (s) => s.id === submission.id || (submission.clientSubmissionId && s.clientSubmissionId === submission.clientSubmissionId)
  );

  if (isOfflineSub) {
    await saveOfflineSubmissions(
      offlineSubs.map((s) => (s.id === submission.id ? updated : s))
    );
    return;
  }

  const cachedSubs = await getCachedSubmissions();
  await saveCachedSubmissions(
    cachedSubs.map((s) => (s.id === submission.id ? { ...updated, syncPending: true } : s))
  );

  const queue = await getPendingManualGrades();
  const filtered = queue.filter((q) => q.submissionId !== submission.id);
  filtered.push({
    submissionId: submission.clientSubmissionId || submission.id,
    manualScores,
    updatedAt: new Date().toISOString(),
  });
  await savePendingManualGrades(filtered);
}

export async function gradeAndStoreOfflineSubmission(input: {
  clientSubmissionId: string;
  examId: string;
  examTitle?: string;
  studentName: string;
  nis: string;
  className: string;
  schoolName: string;
  subject: string;
  startedAt: string;
  submittedAt: string;
  elapsedSeconds: number;
  answers: Record<string, Submission['answers'][string]>;
  violationCount: number;
}): Promise<{ submission: Submission; duplicate: boolean }> {
  const [offlineSubs, cachedSubs, exams, qMap, idMaps] = await Promise.all([
    getOfflineSubmissions(),
    getCachedSubmissions(),
    getCachedExams(),
    getCachedQuestionsMap(),
    getSyncedIdMaps(),
  ]);

  const exists = [...offlineSubs, ...cachedSubs].some(
    (s) => s.clientSubmissionId === input.clientSubmissionId || s.id === input.clientSubmissionId
  );
  if (exists) {
    const found = [...offlineSubs, ...cachedSubs].find(
      (s) => s.clientSubmissionId === input.clientSubmissionId || s.id === input.clientSubmissionId
    )!;
    return { submission: found, duplicate: true };
  }

  const resolvedExamId = idMaps.examMap[input.examId] || input.examId;
  const exam =
    exams.find((e) => e.id === resolvedExamId || e.clientId === input.examId) ||
    exams.find((e) => e.id === input.examId);
  const questions =
    qMap[resolvedExamId] ||
    (exam ? qMap[exam.id] : undefined) ||
    qMap[input.examId] ||
    [];

  const graded = gradeSubmission(questions, input.answers || {});
  const percentage =
    graded.maxScore > 0 ? Number(((graded.autoScore / graded.maxScore) * 100).toFixed(2)) : 0;

  const submission: Submission = {
    id: input.clientSubmissionId,
    clientSubmissionId: input.clientSubmissionId,
    examId: exam?.id || resolvedExamId,
    examTitle: input.examTitle || exam?.title || 'Paket Ujian Offline',
    examSubject: input.subject || exam?.subject || 'Umum',
    studentName: input.studentName,
    nis: input.nis,
    className: input.className,
    schoolName: input.schoolName,
    subject: input.subject || exam?.subject || 'Umum',
    startedAt: input.startedAt,
    submittedAt: input.submittedAt,
    elapsedSeconds: input.elapsedSeconds,
    answers: input.answers || {},
    questionBreakdown: graded.breakdown,
    autoScore: graded.autoScore,
    manualScore: 0,
    totalScore: graded.autoScore,
    maxScore: graded.maxScore,
    percentage,
    violationCount: input.violationCount || 0,
    status: graded.needsReview ? 'needs_review' : 'graded',
    syncPending: true,
  };

  await saveOfflineSubmissions([submission, ...offlineSubs]);
  return { submission, duplicate: false };
}

// ==========================================
// OFFLINE LOCAL CRUD HELPERS
// ==========================================

export async function saveExamOffline(
  payload: Omit<Exam, 'id' | 'createdAt' | 'questionCount' | 'syncPending'>,
  editingExamId?: string
): Promise<Exam> {
  const exams = await getCachedExams();
  if (editingExamId) {
    let updatedExam: Exam | null = null;
    const nextExams = exams.map((ex) => {
      if (ex.id === editingExamId) {
        updatedExam = { ...ex, ...payload, syncPending: true };
        return updatedExam;
      }
      return ex;
    });
    await saveCachedExams(nextExams);
    await enqueueAdminMutation({
      id: makeLocalId('mut'),
      createdAt: new Date().toISOString(),
      type: 'update_exam',
      examId: editingExamId,
      payload,
    });
    return (
      updatedExam ?? {
        id: editingExamId,
        ...payload,
        createdAt: new Date().toISOString(),
        questionCount: 0,
        syncPending: true,
      }
    );
  }

  const tempExamId = makeLocalId('exam');
  const created: Exam = {
    id: tempExamId,
    clientId: tempExamId,
    ...payload,
    createdAt: new Date().toISOString(),
    questionCount: 0,
    syncPending: true,
  };
  await saveCachedExams([created, ...exams]);
  await enqueueAdminMutation({
    id: makeLocalId('mut'),
    createdAt: new Date().toISOString(),
    type: 'create_exam',
    tempExamId,
    payload,
  });
  return created;
}

export async function deleteExamOffline(examId: string): Promise<void> {
  const exams = await getCachedExams();
  await saveCachedExams(exams.filter((e) => e.id !== examId));

  const qMap = await getCachedQuestionsMap();
  delete qMap[examId];
  await idbSet(KEYS.QUESTIONS_BY_EXAM, qMap);

  const pending = await getPendingMutations();
  if (examId.startsWith('local-exam-')) {
    await setPendingMutations(
      pending.filter(
        (m) =>
          !(
            (m.type === 'create_exam' && m.tempExamId === examId) ||
            ('examId' in m && m.examId === examId)
          )
      )
    );
  } else {
    await enqueueAdminMutation({
      id: makeLocalId('mut'),
      createdAt: new Date().toISOString(),
      type: 'delete_exam',
      examId,
    });
  }
}

export async function saveQuestionOffline(
  examId: string,
  payload: Record<string, unknown>,
  editingQuestionId?: string
): Promise<Question> {
  const current = await getCachedQuestionsForExam(examId);

  if (editingQuestionId) {
    let updated: Question | null = null;
    const next = current.map((q) => {
      if (q.id === editingQuestionId) {
        updated = {
          ...q,
          ...(payload as Partial<Question>),
          id: editingQuestionId,
          examId,
          syncPending: true,
        };
        return updated;
      }
      return q;
    });
    await saveCachedQuestionsForExam(examId, next);
    await enqueueAdminMutation({
      id: makeLocalId('mut'),
      createdAt: new Date().toISOString(),
      type: 'update_question',
      examId,
      questionId: editingQuestionId,
      payload,
    });
    return (
      updated ?? {
        ...(payload as unknown as Question),
        id: editingQuestionId,
        examId,
        orderIndex: current.length,
        syncPending: true,
      }
    );
  }

  const tempQuestionId = makeLocalId('q');
  const created: Question = {
    id: tempQuestionId,
    clientId: tempQuestionId,
    examId,
    orderIndex: current.length,
    type: String(payload.type || 'pg') as Question['type'],
    prompt: String(payload.prompt || ''),
    imageUrl: typeof payload.imageUrl === 'string' ? payload.imageUrl : null,
    points: Number(payload.points) || 10,
    scoringMode: (payload.scoringMode === 'all_or_nothing'
      ? 'all_or_nothing'
      : 'partial') as Question['scoringMode'],
    options: payload.options as Question['options'],
    correctAnswer: payload.correctAnswer as string | undefined,
    correctAnswers: payload.correctAnswers as string[] | undefined,
    statements: payload.statements as Question['statements'],
    pairs: payload.pairs as Question['pairs'],
    acceptableAnswers: payload.acceptableAnswers as string[] | undefined,
    essayGuideline:
      typeof payload.essayGuideline === 'string' ? payload.essayGuideline : undefined,
    manualOnly: payload.manualOnly as boolean | undefined,
    syncPending: true,
  };

  await saveCachedQuestionsForExam(examId, [...current, created]);
  await enqueueAdminMutation({
    id: makeLocalId('mut'),
    createdAt: new Date().toISOString(),
    type: 'create_question',
    examId,
    tempQuestionId,
    payload,
  });

  if (payload.alsoSaveToBank) {
    const exams = await getCachedExams();
    const exam = exams.find((e) => e.id === examId);
    const bankItems = await getCachedBankQuestions();
    const bankItem: BankQuestion = {
      ...created,
      id: makeLocalId('bank'),
      subject: String(payload.subjectTag || exam?.subject || 'Umum'),
      gradeLevel: String(payload.gradeLevel || exam?.gradeLevel || 'SMP'),
      createdAt: new Date().toISOString(),
      syncPending: true,
    };
    await saveCachedBankQuestions([bankItem, ...bankItems]);
  }

  return created;
}

export async function deleteQuestionOffline(examId: string, questionId: string): Promise<void> {
  const current = await getCachedQuestionsForExam(examId);
  await saveCachedQuestionsForExam(
    examId,
    current.filter((q) => q.id !== questionId)
  );

  if (questionId.startsWith('local-q-')) {
    const pending = await getPendingMutations();
    await setPendingMutations(
      pending.filter(
        (m) =>
          !(
            (m.type === 'create_question' && m.tempQuestionId === questionId) ||
            (m.type === 'update_question' && m.questionId === questionId)
          )
      )
    );
  } else {
    await enqueueAdminMutation({
      id: makeLocalId('mut'),
      createdAt: new Date().toISOString(),
      type: 'delete_question',
      examId,
      questionId,
    });
  }
}

export async function saveBankQuestionOffline(
  payload: Record<string, unknown>,
  editingBankId?: string
): Promise<BankQuestion> {
  const bank = await getCachedBankQuestions();

  if (editingBankId) {
    let updated: BankQuestion | null = null;
    const next = bank.map((b) => {
      if (b.id === editingBankId) {
        updated = {
          ...b,
          ...(payload as Partial<BankQuestion>),
          id: editingBankId,
          syncPending: true,
        };
        return updated;
      }
      return b;
    });
    await saveCachedBankQuestions(next);
    await enqueueAdminMutation({
      id: makeLocalId('mut'),
      createdAt: new Date().toISOString(),
      type: 'update_bank_question',
      bankId: editingBankId,
      payload,
    });
    return (
      updated ?? {
        ...(payload as unknown as BankQuestion),
        id: editingBankId,
        createdAt: new Date().toISOString(),
        syncPending: true,
      }
    );
  }

  const tempBankId = makeLocalId('bank');
  const created: BankQuestion = {
    id: tempBankId,
    subject: String(payload.subject || 'Umum'),
    gradeLevel: String(payload.gradeLevel || 'SMP Kelas 8'),
    type: String(payload.type || 'pg') as BankQuestion['type'],
    prompt: String(payload.prompt || ''),
    imageUrl: typeof payload.imageUrl === 'string' ? payload.imageUrl : null,
    points: Number(payload.points) || 10,
    scoringMode: (payload.scoringMode === 'all_or_nothing'
      ? 'all_or_nothing'
      : 'partial') as BankQuestion['scoringMode'],
    options: payload.options as BankQuestion['options'],
    correctAnswer: payload.correctAnswer as string | undefined,
    correctAnswers: payload.correctAnswers as string[] | undefined,
    statements: payload.statements as BankQuestion['statements'],
    pairs: payload.pairs as BankQuestion['pairs'],
    acceptableAnswers: payload.acceptableAnswers as string[] | undefined,
    essayGuideline:
      typeof payload.essayGuideline === 'string' ? payload.essayGuideline : undefined,
    manualOnly: payload.manualOnly as boolean | undefined,
    createdAt: new Date().toISOString(),
    syncPending: true,
  };
  await saveCachedBankQuestions([created, ...bank]);
  await enqueueAdminMutation({
    id: makeLocalId('mut'),
    createdAt: new Date().toISOString(),
    type: 'create_bank_question',
    tempBankId,
    payload,
  });
  return created;
}

export async function deleteBankQuestionOffline(bankId: string): Promise<void> {
  const bank = await getCachedBankQuestions();
  await saveCachedBankQuestions(bank.filter((b) => b.id !== bankId));

  if (bankId.startsWith('local-bank-')) {
    const pending = await getPendingMutations();
    await setPendingMutations(
      pending.filter(
        (m) =>
          !(
            (m.type === 'create_bank_question' && m.tempBankId === bankId) ||
            (m.type === 'update_bank_question' && m.bankId === bankId)
          )
      )
    );
  } else {
    await enqueueAdminMutation({
      id: makeLocalId('mut'),
      createdAt: new Date().toISOString(),
      type: 'delete_bank_question',
      bankId,
    });
  }
}

export async function importBankToExamOffline(
  examId: string,
  bankQuestionIds: string[]
): Promise<Question[]> {
  const bank = await getCachedBankQuestions();
  const current = await getCachedQuestionsForExam(examId);
  const selected = bank.filter((b) => bankQuestionIds.includes(b.id));
  const tempQuestionIds: string[] = [];

  const appended: Question[] = selected.map((b, idx) => {
    const tempId = makeLocalId('q');
    tempQuestionIds.push(tempId);
    return {
      id: tempId,
      clientId: tempId,
      examId,
      orderIndex: current.length + idx,
      type: b.type,
      prompt: b.prompt,
      imageUrl: b.imageUrl ?? null,
      points: b.points,
      scoringMode: b.scoringMode,
      options: b.options,
      correctAnswer: b.correctAnswer,
      correctAnswers: b.correctAnswers,
      statements: b.statements,
      pairs: b.pairs,
      acceptableAnswers: b.acceptableAnswers,
      essayGuideline: b.essayGuideline,
      manualOnly: b.manualOnly,
      syncPending: true,
    };
  });

  await saveCachedQuestionsForExam(examId, [...current, ...appended]);
  await enqueueAdminMutation({
    id: makeLocalId('mut'),
    createdAt: new Date().toISOString(),
    type: 'import_bank_to_exam',
    examId,
    bankQuestionIds,
    tempQuestionIds,
  });
  return appended;
}

export async function reorderQuestionsOffline(
  examId: string,
  orderedQuestionIds: string[]
): Promise<Question[]> {
  const current = await getCachedQuestionsForExam(examId);
  const byId = new Map(current.map((q) => [q.id, q]));
  const reordered: Question[] = [];

  orderedQuestionIds.forEach((qid, idx) => {
    const found = byId.get(qid);
    if (found) {
      reordered.push({ ...found, orderIndex: idx, syncPending: true });
      byId.delete(qid);
    }
  });
  for (const leftover of byId.values()) {
    reordered.push({ ...leftover, orderIndex: reordered.length, syncPending: true });
  }

  await saveCachedQuestionsForExam(examId, reordered);
  await enqueueAdminMutation({
    id: makeLocalId('mut'),
    createdAt: new Date().toISOString(),
    type: 'reorder_questions',
    examId,
    questionIds: reordered.map((q) => q.id),
  });
  return reordered;
}

// ==========================================
// DETERMINISTIC SYNC REPLAY UPON RECONNECT / RE-LOGIN
// ==========================================

function remapIdInCachedStructures(
  exams: Exam[],
  qMap: Record<string, Question[]>,
  bank: BankQuestion[],
  mutations: AdminMutation[],
  oldId: string,
  newId: string,
  kind: 'exam' | 'question' | 'bank'
): void {
  if (kind === 'exam') {
    for (let i = 0; i < exams.length; i++) {
      if (exams[i].id === oldId) {
        exams[i] = { ...exams[i], id: newId, clientId: oldId, syncPending: false };
      }
    }
    if (qMap[oldId]) {
      qMap[newId] = qMap[oldId].map((q) => ({ ...q, examId: newId }));
      delete qMap[oldId];
    }
    for (const m of mutations) {
      if ('examId' in m && m.examId === oldId) {
        m.examId = newId;
      }
    }
  } else if (kind === 'question') {
    for (const exId of Object.keys(qMap)) {
      qMap[exId] = qMap[exId].map((q) =>
        q.id === oldId ? { ...q, id: newId, clientId: oldId, syncPending: false } : q
      );
    }
    for (const m of mutations) {
      if ('questionId' in m && m.questionId === oldId) {
        m.questionId = newId;
      }
      if (m.type === 'reorder_questions') {
        m.questionIds = m.questionIds.map((id) => (id === oldId ? newId : id));
      }
    }
  } else if (kind === 'bank') {
    for (let i = 0; i < bank.length; i++) {
      if (bank[i].id === oldId) {
        bank[i] = { ...bank[i], id: newId, syncPending: false };
      }
    }
    for (const m of mutations) {
      if ('bankId' in m && m.bankId === oldId) {
        m.bankId = newId;
      }
      if (m.type === 'import_bank_to_exam') {
        m.bankQuestionIds = m.bankQuestionIds.map((id) => (id === oldId ? newId : id));
      }
    }
  }
}

export async function syncPendingAdminMutations(token: string): Promise<{
  syncedCount: number;
  remainingCount: number;
  syncedSubmissionsCount: number;
  error?: string;
}> {
  const queue = await getPendingMutations();
  const exams = await getCachedExams();
  const qMap = await getCachedQuestionsMap();
  const bank = await getCachedBankQuestions();
  const remaining = [...queue];
  let syncedCount = 0;

  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };

  while (remaining.length > 0) {
    const mut = remaining[0];
    try {
      if (mut.type === 'create_exam') {
        const res = await fetch('/api/admin/exams', {
          method: 'POST',
          headers,
          body: JSON.stringify({ ...mut.payload, clientId: mut.tempExamId }),
        });
        if (!res.ok) {
          if (res.status === 401) throw new Error('UNAUTHORIZED');
          if (res.status >= 500) throw new Error(`SERVER_${res.status}`);
        } else {
          const data = (await res.json()) as { exam?: Exam };
          if (data.exam) {
            await recordSyncedIdMapping('exam', mut.tempExamId, data.exam.id);
            remapIdInCachedStructures(
              exams,
              qMap,
              bank,
              remaining,
              mut.tempExamId,
              data.exam.id,
              'exam'
            );
          }
        }
      } else if (mut.type === 'update_exam') {
        const res = await fetch(`/api/admin/exams/${encodeURIComponent(mut.examId)}`, {
          method: 'PUT',
          headers,
          body: JSON.stringify(mut.payload),
        });
        if (!res.ok && res.status === 401) throw new Error('UNAUTHORIZED');
        if (!res.ok && res.status >= 500) throw new Error(`SERVER_${res.status}`);
      } else if (mut.type === 'delete_exam') {
        const res = await fetch(`/api/admin/exams/${encodeURIComponent(mut.examId)}`, {
          method: 'DELETE',
          headers,
        });
        if (!res.ok && res.status === 401) throw new Error('UNAUTHORIZED');
        if (!res.ok && res.status >= 500) throw new Error(`SERVER_${res.status}`);
      } else if (mut.type === 'create_question') {
        const res = await fetch(
          `/api/admin/exams/${encodeURIComponent(mut.examId)}/questions`,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({ ...mut.payload, clientId: mut.tempQuestionId }),
          }
        );
        if (!res.ok) {
          if (res.status === 401) throw new Error('UNAUTHORIZED');
          if (res.status >= 500) throw new Error(`SERVER_${res.status}`);
        } else {
          const data = (await res.json()) as { question?: Question };
          if (data.question) {
            await recordSyncedIdMapping('question', mut.tempQuestionId, data.question.id);
            remapIdInCachedStructures(
              exams,
              qMap,
              bank,
              remaining,
              mut.tempQuestionId,
              data.question.id,
              'question'
            );
          }
        }
      } else if (mut.type === 'update_question') {
        const res = await fetch(`/api/admin/questions/${encodeURIComponent(mut.questionId)}`, {
          method: 'PUT',
          headers,
          body: JSON.stringify(mut.payload),
        });
        if (!res.ok && res.status === 401) throw new Error('UNAUTHORIZED');
        if (!res.ok && res.status >= 500) throw new Error(`SERVER_${res.status}`);
      } else if (mut.type === 'delete_question') {
        const res = await fetch(`/api/admin/questions/${encodeURIComponent(mut.questionId)}`, {
          method: 'DELETE',
          headers,
        });
        if (!res.ok && res.status === 401) throw new Error('UNAUTHORIZED');
        if (!res.ok && res.status >= 500) throw new Error(`SERVER_${res.status}`);
      } else if (mut.type === 'create_bank_question') {
        const res = await fetch('/api/admin/bank-questions', {
          method: 'POST',
          headers,
          body: JSON.stringify(mut.payload),
        });
        if (!res.ok) {
          if (res.status === 401) throw new Error('UNAUTHORIZED');
          if (res.status >= 500) throw new Error(`SERVER_${res.status}`);
        } else {
          const data = (await res.json()) as { bankQuestion?: BankQuestion };
          if (data.bankQuestion) {
            remapIdInCachedStructures(
              exams,
              qMap,
              bank,
              remaining,
              mut.tempBankId,
              data.bankQuestion.id,
              'bank'
            );
          }
        }
      } else if (mut.type === 'update_bank_question') {
        const res = await fetch(
          `/api/admin/bank-questions/${encodeURIComponent(mut.bankId)}`,
          {
            method: 'PUT',
            headers,
            body: JSON.stringify(mut.payload),
          }
        );
        if (!res.ok && res.status === 401) throw new Error('UNAUTHORIZED');
        if (!res.ok && res.status >= 500) throw new Error(`SERVER_${res.status}`);
      } else if (mut.type === 'delete_bank_question') {
        const res = await fetch(
          `/api/admin/bank-questions/${encodeURIComponent(mut.bankId)}`,
          {
            method: 'DELETE',
            headers,
          }
        );
        if (!res.ok && res.status === 401) throw new Error('UNAUTHORIZED');
        if (!res.ok && res.status >= 500) throw new Error(`SERVER_${res.status}`);
      } else if (mut.type === 'import_bank_to_exam') {
        const res = await fetch(
          `/api/admin/exams/${encodeURIComponent(mut.examId)}/import-bank`,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({ bankQuestionIds: mut.bankQuestionIds }),
          }
        );
        if (!res.ok && res.status === 401) throw new Error('UNAUTHORIZED');
        if (!res.ok && res.status >= 500) throw new Error(`SERVER_${res.status}`);
      } else if (mut.type === 'reorder_questions') {
        const mappedIds = mut.questionIds.map((qid) => qid);
        const res = await fetch(
          `/api/admin/exams/${encodeURIComponent(mut.examId)}/questions/reorder`,
          {
            method: 'PUT',
            headers,
            body: JSON.stringify({ questionIds: mappedIds }),
          }
        );
        if (!res.ok && res.status === 401) throw new Error('UNAUTHORIZED');
        if (!res.ok && res.status >= 500) throw new Error(`SERVER_${res.status}`);
      }

      remaining.shift();
      syncedCount++;
    } catch (err) {
      await saveCachedExams(exams);
      await idbSet(KEYS.QUESTIONS_BY_EXAM, qMap);
      await saveCachedBankQuestions(bank);
      await setPendingMutations(remaining);
      return {
        syncedCount,
        remainingCount: remaining.length,
        syncedSubmissionsCount: 0,
        error: err instanceof Error ? err.message : 'Gagal sinkronisasi sebagian data.',
      };
    }
  }

  await saveCachedExams(exams.map((e) => ({ ...e, syncPending: false })));
  const cleanedQMap: Record<string, Question[]> = {};
  for (const k of Object.keys(qMap)) {
    cleanedQMap[k] = qMap[k].map((q) => ({ ...q, syncPending: false }));
  }
  await idbSet(KEYS.QUESTIONS_BY_EXAM, cleanedQMap);
  await saveCachedBankQuestions(bank.map((b) => ({ ...b, syncPending: false })));
  await setPendingMutations([]);

  // Sinkronkan jawaban offline / impor guru ke server (termasuk remap ID ujian/soal lokal)
  let syncedSubmissionsCount = 0;
  const offlineSubs = await getOfflineSubmissions();
  if (offlineSubs.length > 0) {
    try {
      const { examMap, questionMap } = await getSyncedIdMaps();
      const payloadSubs = offlineSubs.map((s) => {
        const mappedExamId = examMap[s.examId] || s.examId;
        const mappedAnswers: Record<string, StudentAnswerValue> = {};
        for (const [qId, ans] of Object.entries(s.answers || {})) {
          mappedAnswers[questionMap[qId] || qId] = ans;
        }
        const mappedBreakdown = (s.questionBreakdown || []).map((b) => ({
          ...b,
          questionId: questionMap[b.questionId] || b.questionId,
        }));
        const manualOverrides: Record<string, { points: number; note?: string }> = {};
        for (const b of mappedBreakdown) {
          if (b.manualPoints !== null && b.manualPoints !== undefined) {
            manualOverrides[b.questionId] = {
              points: b.manualPoints,
              note: b.teacherNote,
            };
          }
        }
        return {
          clientSubmissionId: s.clientSubmissionId || s.id,
          examId: mappedExamId,
          studentName: s.studentName,
          nis: s.nis,
          className: s.className,
          schoolName: s.schoolName,
          subject: s.subject,
          startedAt: s.startedAt,
          submittedAt: s.submittedAt,
          elapsedSeconds: s.elapsedSeconds,
          answers: mappedAnswers,
          violationCount: s.violationCount,
          questionBreakdown: mappedBreakdown,
          manualOverrides,
        };
      });

      const res = await fetch('/api/admin/sync-offline-submissions', {
        method: 'POST',
        headers,
        body: JSON.stringify({ submissions: payloadSubs }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          syncedCount?: number;
          resolvedClientIds?: string[];
        };
        syncedSubmissionsCount = data.syncedCount || 0;
        if (Array.isArray(data.resolvedClientIds)) {
          const resolvedSet = new Set(data.resolvedClientIds);
          const remainingOffline = offlineSubs.filter(
            (s) => !resolvedSet.has(s.clientSubmissionId || s.id)
          );
          await saveOfflineSubmissions(remainingOffline);
        } else {
          syncedSubmissionsCount = data.syncedCount || offlineSubs.length;
          await saveOfflineSubmissions([]);
        }
      }
    } catch {
      // Tetap simpan di IndexedDB jika gagal sinkron
    }
  }

  // Sinkronkan koreksi manual essay yang dilakukan saat offline
  const manualQueue = await getPendingManualGrades();
  if (manualQueue.length > 0) {
    const remainingManual: PendingManualGradeMutation[] = [];
    for (const item of manualQueue) {
      try {
        const res = await fetch(
          `/api/admin/submissions/${encodeURIComponent(item.submissionId)}/grade`,
          {
            method: 'PUT',
            headers,
            body: JSON.stringify({ manualScores: item.manualScores }),
          }
        );
        if (res.ok) {
          syncedCount++;
        } else {
          remainingManual.push(item);
        }
      } catch {
        remainingManual.push(item);
      }
    }
    await savePendingManualGrades(remainingManual);
  }

  return {
    syncedCount,
    remainingCount: await getPendingMutationCount(),
    syncedSubmissionsCount,
  };
}

export function fileToCompressedDataUrl(file: File, maxDim = 1200): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.onload = () => {
      const result = String(reader.result || '');
      const img = new Image();
      img.onerror = () => resolve(result);
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(result);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = result;
    };
    reader.readAsDataURL(file);
  });
}
