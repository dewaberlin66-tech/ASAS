import type {
  BankQuestion,
  Exam,
  OfflineAdminBackupFile,
  OfflineExamPackage,
  OfflineStudentAnswerFile,
  Question,
  Submission,
} from '../types.ts';
import { idbGet, makeLocalId } from './idbStorage.ts';
import {
  getCachedBankQuestions,
  getCachedExams,
  getCachedQuestionsMap,
  getCachedSubmissions,
  getOfflineSubmissions,
  gradeAndStoreOfflineSubmission,
  saveCachedBankQuestions,
  saveCachedExams,
  saveCachedQuestionsMap,
} from './offlineAdminStore.ts';
import {
  cacheAllStudentExamBundles,
  saveCachedStudentSchoolName,
  saveStudentAccessVerifier,
  type PendingStudentSubmission,
} from './offlineStudentStore.ts';
import { sanitizeQuestionForStudent } from './scoringEngine.ts';

function downloadJsonFile(filename: string, data: unknown): void {
  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

async function imageUrlToDataUrlIfNeeded(imageUrl: string | null | undefined): Promise<string | null> {
  if (!imageUrl) return null;
  if (imageUrl.startsWith('data:')) return imageUrl;
  if (!navigator.onLine) return imageUrl;
  try {
    const res = await fetch(imageUrl);
    if (!res.ok) return imageUrl;
    const blob = await res.blob();
    return await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || imageUrl));
      reader.onerror = () => resolve(imageUrl);
      reader.readAsDataURL(blob);
    });
  } catch {
    return imageUrl;
  }
}

export async function exportOfflineExamPackage(
  schoolName: string,
  exams: Exam[],
  selectedExamId?: string
): Promise<number> {
  const qMap = await getCachedQuestionsMap();
  const targetExams = selectedExamId
    ? exams.filter((e) => e.id === selectedExamId)
    : exams.filter((e) => e.isActive);

  const questionsByExam: Record<string, Question[]> = {};
  let totalQuestions = 0;

  for (const exam of targetExams) {
    const rawQs = qMap[exam.id] || [];
    const sanitized: Question[] = [];
    for (const q of rawQs) {
      const cloned = sanitizeQuestionForStudent(q, false);
      if (cloned.imageUrl) {
        cloned.imageUrl = await imageUrlToDataUrlIfNeeded(cloned.imageUrl);
      }
      sanitized.push(cloned);
      totalQuestions++;
    }
    questionsByExam[exam.id] = sanitized;
  }

  const studentVerifier = await idbGet<{ salt: string; hash: string } | null>(
    'student_access_verifier',
    null
  );

  const pkg: OfflineExamPackage = {
    format: 'asas-offline-exam-package',
    version: 1,
    exportedAt: new Date().toISOString(),
    schoolName,
    accessCodeVerifier: studentVerifier,
    exams: targetExams,
    questionsByExam,
  };

  const dateTag = new Date().toISOString().slice(0, 10);
  downloadJsonFile(`ASAS-Paket-Soal-Offline-${dateTag}.json`, pkg);
  return totalQuestions;
}

export async function importOfflineExamPackageFile(file: File): Promise<{
  examCount: number;
  questionCount: number;
  schoolName: string;
}> {
  const text = await file.text();
  const parsed = JSON.parse(text) as OfflineExamPackage;
  if (
    !parsed ||
    parsed.format !== 'asas-offline-exam-package' ||
    !Array.isArray(parsed.exams) ||
    typeof parsed.questionsByExam !== 'object'
  ) {
    throw new Error('Berkas bukan Paket Soal Offline ASAS yang valid.');
  }

  const sanitizedMap: Record<string, Question[]> = {};
  let questionCount = 0;
  for (const ex of parsed.exams) {
    const list = parsed.questionsByExam[ex.id] || [];
    sanitizedMap[ex.id] = list;
    questionCount += list.length;
  }

  await cacheAllStudentExamBundles(parsed.exams, sanitizedMap);
  if (parsed.schoolName) {
    await saveCachedStudentSchoolName(parsed.schoolName);
  }
  if (parsed.accessCodeVerifier?.salt && parsed.accessCodeVerifier?.hash) {
    await saveStudentAccessVerifier('', parsed.accessCodeVerifier);
  }

  return {
    examCount: parsed.exams.length,
    questionCount,
    schoolName: parsed.schoolName || 'SMP Negeri 10 Paguyaman',
  };
}

export function exportStudentAnswerBackupFile(
  submission: PendingStudentSubmission
): void {
  const fileData: OfflineStudentAnswerFile = {
    format: 'asas-offline-submission',
    version: 1,
    exportedAt: new Date().toISOString(),
    clientSubmissionId: submission.clientSubmissionId,
    examTitle: submission.examTitle,
    payload: submission.payload,
  };
  const safeName = submission.payload.studentName
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 32);
  const safeNis = submission.payload.nis.trim().replace(/[^a-zA-Z0-9_-]+/g, '_');
  downloadJsonFile(`ASAS-Jawaban-${safeName || 'Siswa'}-${safeNis || '0'}.json`, fileData);
}

export async function importStudentAnswerFiles(files: FileList | File[]): Promise<{
  importedCount: number;
  duplicateCount: number;
  invalidCount: number;
  importedSubmissions: Submission[];
}> {
  const list = Array.from(files);
  let importedCount = 0;
  let duplicateCount = 0;
  let invalidCount = 0;
  const importedSubmissions: Submission[] = [];

  for (const file of list) {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as OfflineStudentAnswerFile;
      if (
        !parsed ||
        parsed.format !== 'asas-offline-submission' ||
        !parsed.payload?.examId ||
        !parsed.payload?.studentName ||
        !parsed.payload?.nis
      ) {
        invalidCount++;
        continue;
      }

      const res = await gradeAndStoreOfflineSubmission({
        clientSubmissionId:
          parsed.clientSubmissionId || parsed.payload.clientSubmissionId || makeLocalId('sub'),
        examId: parsed.payload.examId,
        examTitle: parsed.examTitle,
        studentName: parsed.payload.studentName,
        nis: parsed.payload.nis,
        className: parsed.payload.className,
        schoolName: parsed.payload.schoolName,
        subject: parsed.payload.subject,
        startedAt: parsed.payload.startedAt,
        submittedAt: parsed.payload.submittedAt || parsed.exportedAt,
        elapsedSeconds: parsed.payload.elapsedSeconds,
        answers: parsed.payload.answers,
        violationCount: parsed.payload.violationCount,
      });

      if (res.duplicate) {
        duplicateCount++;
      } else {
        importedCount++;
        importedSubmissions.push(res.submission);
      }
    } catch {
      invalidCount++;
    }
  }

  return { importedCount, duplicateCount, invalidCount, importedSubmissions };
}

export async function exportFullAdminBackup(
  token: string | null,
  schoolName: string
): Promise<void> {
  if (token && navigator.onLine) {
    try {
      const res = await fetch('/api/admin/backup', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const serverBackup = (await res.json()) as OfflineAdminBackupFile;
        downloadJsonFile(
          `ASAS-Cadangan-Lengkap-${new Date().toISOString().slice(0, 10)}.json`,
          serverBackup
        );
        return;
      }
    } catch {
      // Fallback ke cadangan lokal IndexedDB
    }
  }

  const [exams, qMap, bankQuestions, cachedSubs, offlineSubs] = await Promise.all([
    getCachedExams(),
    getCachedQuestionsMap(),
    getCachedBankQuestions(),
    getCachedSubmissions(),
    getOfflineSubmissions(),
  ]);

  const embeddedMap: Record<string, Question[]> = {};
  for (const [examId, qs] of Object.entries(qMap)) {
    embeddedMap[examId] = await Promise.all(
      qs.map(async (q) => ({
        ...q,
        imageUrl: await imageUrlToDataUrlIfNeeded(q.imageUrl),
      }))
    );
  }

  const backup: OfflineAdminBackupFile = {
    format: 'asas-admin-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    schoolName,
    exams,
    questionsByExam: embeddedMap,
    bankQuestions,
    submissions: [...offlineSubs, ...cachedSubs],
  };

  downloadJsonFile(
    `ASAS-Cadangan-Offline-${new Date().toISOString().slice(0, 10)}.json`,
    backup
  );
}

export async function importFullAdminBackupFile(
  file: File,
  token: string | null
): Promise<{
  restoredOnServer: boolean;
  examCount: number;
  questionCount: number;
  bankCount: number;
}> {
  const text = await file.text();
  const parsed = JSON.parse(text) as OfflineAdminBackupFile;

  if (
    !parsed ||
    parsed.format !== 'asas-admin-backup' ||
    (!Array.isArray(parsed.exams) && !Array.isArray(parsed.bankQuestions))
  ) {
    throw new Error('Berkas cadangan ASAS tidak dikenali.');
  }

  let questionCount = 0;
  for (const list of Object.values(parsed.questionsByExam || {})) {
    questionCount += (list || []).length;
  }

  if (token && navigator.onLine) {
    const res = await fetch('/api/admin/restore', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(parsed),
    });
    if (res.ok) {
      return {
        restoredOnServer: true,
        examCount: parsed.exams?.length || 0,
        questionCount,
        bankCount: parsed.bankQuestions?.length || 0,
      };
    }
  }

  // Mode offline: gabungkan ke IndexedDB lokal + tandai agar otomatis tersinkron saat online
  const existingExams = await getCachedExams();
  const existingMap = await getCachedQuestionsMap();
  const existingBank = await getCachedBankQuestions();

  const mergedExams = [...existingExams];
  for (const ex of parsed.exams || []) {
    if (!mergedExams.some((e) => e.id === ex.id)) {
      mergedExams.push({ ...ex, syncPending: true });
    }
  }
  await saveCachedExams(mergedExams);

  const mergedMap = { ...existingMap };
  for (const [exId, qs] of Object.entries(parsed.questionsByExam || {})) {
    const prev = mergedMap[exId] || [];
    const additions = (qs || []).filter((q) => !prev.some((p) => p.id === q.id));
    mergedMap[exId] = [...prev, ...additions.map((q) => ({ ...q, syncPending: true }))];
  }
  await saveCachedQuestionsMap(mergedMap);

  const mergedBank: BankQuestion[] = [...existingBank];
  for (const bq of parsed.bankQuestions || []) {
    if (!mergedBank.some((b) => b.id === bq.id)) {
      mergedBank.push({ ...bq, syncPending: true });
    }
  }
  await saveCachedBankQuestions(mergedBank);

  return {
    restoredOnServer: false,
    examCount: parsed.exams?.length || 0,
    questionCount,
    bankCount: parsed.bankQuestions?.length || 0,
  };
}
