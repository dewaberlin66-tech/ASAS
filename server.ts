import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import JSZip from 'jszip';
import { createServer as createViteServer } from 'vite';
import {
  type AuthenticatedRequest,
  canAccessSubject,
  canManageBankRow,
  canManageExamRow,
  hashSecret,
  requireAdminAuth,
  requireAdminOnly,
  safeEqualString,
  signAdminToken,
  signAuthToken,
  verifySecret,
} from './src/server/auth.ts';
import { SUBJECT_NAMES, normalizeSubjectName } from './src/constants/subjects.ts';
import {
  createDailyServerBackup,
  db,
  generateId,
  getSetting,
  seedInitialData,
  setSetting,
} from './src/server/db.ts';
import { gradeSubmission, sanitizeQuestionForStudent } from './src/server/scoring.ts';
import type {
  AuthUser,
  BankQuestion,
  Exam,
  ExamStatus,
  Question,
  QuestionType,
  SchoolProfile,
  ScoringMode,
  StudentAnswerValue,
  SubmissionAnswerDetail,
  TeacherAccount,
} from './src/types.ts';

seedInitialData();
createDailyServerBackup();
setInterval(() => createDailyServerBackup(), 6 * 60 * 60 * 1000).unref();

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

app.use(express.json({ limit: '50mb' }));
app.use('/uploads', express.static(UPLOADS_DIR));

function isAdminConfigured(): boolean {
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (envPass && envPass.length > 0) return true;
  return Boolean(getSetting('admin_passcode_hash'));
}

function verifyAdminPassword(candidate: string): boolean {
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (envPass && envPass.length > 0) {
    return safeEqualString(candidate, envPass);
  }
  const storedHash = getSetting('admin_passcode_hash');
  if (!storedHash) return false;
  return verifySecret(candidate, storedHash);
}

function getSchoolProfile(): SchoolProfile {
  return {
    schoolName: getSetting('school_name') || 'SMP Negeri 10 Paguyaman',
    schoolAddress:
      getSetting('school_address') || 'Kecamatan Paguyaman, Kabupaten Boalemo, Gorontalo',
    schoolPhone: getSetting('school_phone') || '',
    schoolNpsn: getSetting('school_npsn') || '',
    headmasterName: getSetting('headmaster_name') || '',
  };
}

function normalizeExamStatus(statusVal: unknown, isActiveVal: unknown): ExamStatus {
  const s = String(statusVal || '').trim();
  if (s === 'Draft' || s === 'Aktif' || s === 'Selesai') return s;
  return Number(isActiveVal) === 1 ? 'Aktif' : 'Draft';
}

function mapExamRow(row: Record<string, unknown>): Exam {
  const status = normalizeExamStatus(row.status, row.is_active);
  return {
    id: String(row.id),
    title: String(row.title),
    subject: normalizeSubjectName(String(row.subject)),
    gradeLevel: String(row.grade_level),
    semester: row.semester ? String(row.semester) : 'Ganjil',
    academicYear: row.academic_year ? String(row.academic_year) : '2026/2027',
    examType: row.exam_type ? String(row.exam_type) : 'PAS',
    examDate: row.exam_date ? String(row.exam_date) : '',
    startTime: row.start_time ? String(row.start_time) : '',
    endTime: row.end_time ? String(row.end_time) : '',
    durationMinutes: Number(row.duration_minutes) || 60,
    instructions: row.instructions ? String(row.instructions) : '',
    status,
    isActive: status === 'Aktif' || Number(row.is_active) === 1,
    shuffleQuestions: Number(row.shuffle_questions) === 1,
    shuffleOptions: Number(row.shuffle_options) === 1,
    showResultToStudent: Number(row.show_result_to_student) === 1,
    teacherId: row.teacher_id ? String(row.teacher_id) : 'admin',
    teacherName: row.teacher_name ? String(row.teacher_name) : 'Administrator',
    createdAt: String(row.created_at),
    questionCount: typeof row.question_count === 'number' ? row.question_count : undefined,
    clientId: row.client_id ? String(row.client_id) : undefined,
  };
}

function mapTeacherRow(row: Record<string, unknown>): TeacherAccount {
  let subjects: string[] = [];
  try {
    const parsed = JSON.parse(String(row.allowed_subjects_json || '[]'));
    if (Array.isArray(parsed)) {
      subjects = parsed.map((s) => normalizeSubjectName(String(s))).filter(Boolean);
    }
  } catch {
    subjects = [];
  }
  return {
    id: String(row.id),
    name: String(row.name),
    username: String(row.username),
    allowedSubjects: subjects,
    isActive: Number(row.is_active) === 1,
    createdAt: String(row.created_at),
  };
}

function mapQuestionRow(row: Record<string, unknown>): Question {
  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(String(row.payload_json || '{}')) as Record<string, unknown>;
  } catch {
    payload = {};
  }
  return {
    id: String(row.id),
    examId: String(row.exam_id),
    orderIndex: Number(row.order_index) || 0,
    type: String(row.type) as QuestionType,
    prompt: String(row.prompt),
    imageUrl: row.image_url ? String(row.image_url) : null,
    points: Number(row.points) || 10,
    scoringMode: (String(row.scoring_mode) === 'all_or_nothing'
      ? 'all_or_nothing'
      : 'partial') as ScoringMode,
    clientId: row.client_id ? String(row.client_id) : undefined,
    options: Array.isArray(payload.options) ? (payload.options as Question['options']) : undefined,
    correctAnswer:
      typeof payload.correctAnswer === 'string' ? payload.correctAnswer : undefined,
    correctAnswers: Array.isArray(payload.correctAnswers)
      ? (payload.correctAnswers as string[])
      : undefined,
    statements: Array.isArray(payload.statements)
      ? (payload.statements as Question['statements'])
      : undefined,
    pairs: Array.isArray(payload.pairs) ? (payload.pairs as Question['pairs']) : undefined,
    acceptableAnswers: Array.isArray(payload.acceptableAnswers)
      ? (payload.acceptableAnswers as string[])
      : undefined,
    essayGuideline:
      typeof payload.essayGuideline === 'string' ? payload.essayGuideline : undefined,
    manualOnly: typeof payload.manualOnly === 'boolean' ? payload.manualOnly : undefined,
  };
}

function mapBankQuestionRow(row: Record<string, unknown>): BankQuestion {
  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(String(row.payload_json || '{}')) as Record<string, unknown>;
  } catch {
    payload = {};
  }
  return {
    id: String(row.id),
    subject: normalizeSubjectName(String(row.subject)),
    gradeLevel: String(row.grade_level),
    type: String(row.type) as QuestionType,
    prompt: String(row.prompt),
    imageUrl: row.image_url ? String(row.image_url) : null,
    points: Number(row.points) || 10,
    scoringMode: (String(row.scoring_mode) === 'all_or_nothing'
      ? 'all_or_nothing'
      : 'partial') as ScoringMode,
    teacherId: row.teacher_id ? String(row.teacher_id) : 'admin',
    teacherName: row.teacher_name ? String(row.teacher_name) : 'Administrator',
    createdAt: String(row.created_at),
    options: Array.isArray(payload.options) ? (payload.options as Question['options']) : undefined,
    correctAnswer:
      typeof payload.correctAnswer === 'string' ? payload.correctAnswer : undefined,
    correctAnswers: Array.isArray(payload.correctAnswers)
      ? (payload.correctAnswers as string[])
      : undefined,
    statements: Array.isArray(payload.statements)
      ? (payload.statements as Question['statements'])
      : undefined,
    pairs: Array.isArray(payload.pairs) ? (payload.pairs as Question['pairs']) : undefined,
    acceptableAnswers: Array.isArray(payload.acceptableAnswers)
      ? (payload.acceptableAnswers as string[])
      : undefined,
    essayGuideline:
      typeof payload.essayGuideline === 'string' ? payload.essayGuideline : undefined,
    manualOnly: typeof payload.manualOnly === 'boolean' ? payload.manualOnly : undefined,
  };
}

function buildPayloadJson(body: Record<string, unknown>): string {
  return JSON.stringify({
    options: body.options ?? undefined,
    correctAnswer: body.correctAnswer ?? undefined,
    correctAnswers: body.correctAnswers ?? undefined,
    statements: body.statements ?? undefined,
    pairs: body.pairs ?? undefined,
    acceptableAnswers: body.acceptableAnswers ?? undefined,
    essayGuideline: typeof body.essayGuideline === 'string' ? body.essayGuideline : undefined,
    manualOnly: body.manualOnly ?? undefined,
  });
}

function saveBase64DataUrlToUploads(dataUrl: string): string | null {
  const match = /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/i.exec(
    dataUrl.trim()
  );
  if (!match) return null;
  const extRaw = match[1].toLowerCase();
  const ext = extRaw === 'jpeg' ? 'jpg' : extRaw;
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length > 5 * 1024 * 1024) return null;

  const filename = `soal-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  const target = path.resolve(UPLOADS_DIR, filename);
  if (!target.startsWith(UPLOADS_DIR + path.sep)) return null;
  fs.writeFileSync(target, buffer);
  return `/uploads/${filename}`;
}

function resolveImageInput(imageUrl: unknown): string | null {
  if (typeof imageUrl !== 'string' || !imageUrl.trim()) return null;
  const trimmed = imageUrl.trim();
  if (trimmed.startsWith('data:image/')) {
    return saveBase64DataUrlToUploads(trimmed) ?? null;
  }
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('/assets/')) {
    return trimmed;
  }
  return null;
}

function resolveUploadImageToDataUrl(imageUrl: string | null | undefined): string | null {
  if (!imageUrl) return null;
  if (!imageUrl.startsWith('/uploads/')) return imageUrl;
  const filename = path.basename(imageUrl);
  const fullPath = path.resolve(UPLOADS_DIR, filename);
  if (!fullPath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(fullPath)) {
    return imageUrl;
  }
  try {
    const buf = fs.readFileSync(fullPath);
    const ext = path.extname(filename).toLowerCase().replace('.', '');
    const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'image/png';
    return `data:${mime};base64,${buf.toString('base64')}`;
  } catch {
    return imageUrl;
  }
}

function findExamByIdOrClientId(idOrClientId: string): Record<string, unknown> | undefined {
  return (
    (db.prepare('SELECT * FROM exams WHERE id = ?').get(idOrClientId) as
      | Record<string, unknown>
      | undefined) ||
    (db.prepare('SELECT * FROM exams WHERE client_id = ?').get(idOrClientId) as
      | Record<string, unknown>
      | undefined)
  );
}

function remapAnswersByQuestionClientIds(
  questions: Question[],
  rawAnswers: Record<string, StudentAnswerValue>
): Record<string, StudentAnswerValue> {
  const clientToReal = new Map<string, string>();
  for (const q of questions) {
    if (q.clientId) clientToReal.set(q.clientId, q.id);
  }
  const normalized: Record<string, StudentAnswerValue> = {};
  for (const [k, v] of Object.entries(rawAnswers)) {
    const mappedKey = clientToReal.get(k) || k;
    normalized[mappedKey] = v;
  }
  return normalized;
}

// ==========================================
// STUDENT ROUTES
// ==========================================

app.get('/api/student/config', (_req, res) => {
  const profile = getSchoolProfile();
  res.json({
    schoolName: profile.schoolName,
    schoolAddress: profile.schoolAddress,
    schoolPhone: profile.schoolPhone,
    schoolNpsn: profile.schoolNpsn,
    headmasterName: profile.headmasterName,
  });
});

app.post('/api/student/verify-code', (req, res) => {
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  const storedHash = getSetting('student_access_code_hash');
  if (!code || !storedHash || !verifySecret(code, storedHash)) {
    res.status(401).json({
      valid: false,
      error: 'Kode akses tidak valid. Silakan masukkan kembali.',
    });
    return;
  }

  const exams = db
    .prepare(
      `SELECT e.*, COUNT(q.id) as question_count
       FROM exams e
       LEFT JOIN questions q ON q.exam_id = e.id
       WHERE e.is_active = 1
       GROUP BY e.id
       ORDER BY e.created_at DESC`
    )
    .all() as Record<string, unknown>[];

  res.json({
    valid: true,
    schoolName: getSetting('school_name') || 'SMP Negeri 10 Paguyaman',
    exams: exams.map(mapExamRow),
  });
});

app.post('/api/student/offline-bundle', (req, res) => {
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  const storedHash = getSetting('student_access_code_hash');
  if (!code || !storedHash || !verifySecret(code, storedHash)) {
    res.status(401).json({
      valid: false,
      error: 'Kode akses tidak valid.',
    });
    return;
  }

  const examRows = db
    .prepare(
      `SELECT e.*, COUNT(q.id) as question_count
       FROM exams e
       LEFT JOIN questions q ON q.exam_id = e.id
       WHERE e.is_active = 1
       GROUP BY e.id
       ORDER BY e.created_at DESC`
    )
    .all() as Record<string, unknown>[];

  const exams = examRows.map(mapExamRow);
  const questionsByExam: Record<string, Question[]> = {};

  for (const exam of exams) {
    const rawQuestions = db
      .prepare('SELECT * FROM questions WHERE exam_id = ? ORDER BY order_index ASC')
      .all(exam.id) as Record<string, unknown>[];
    questionsByExam[exam.id] = rawQuestions
      .map(mapQuestionRow)
      .map((q) => {
        const sanitized = sanitizeQuestionForStudent(q, exam.shuffleOptions);
        if (sanitized.imageUrl) {
          sanitized.imageUrl = resolveUploadImageToDataUrl(sanitized.imageUrl);
        }
        return sanitized;
      });
  }

  res.json({
    valid: true,
    schoolName: getSetting('school_name') || 'SMP Negeri 10 Paguyaman',
    exams,
    questionsByExam,
  });
});

app.get('/api/student/exams/:examId', (req, res) => {
  const examRow = db
    .prepare('SELECT * FROM exams WHERE (id = ? OR client_id = ?) AND is_active = 1')
    .get(req.params.examId, req.params.examId) as Record<string, unknown> | undefined;

  if (!examRow) {
    res.status(404).json({ error: 'Ujian tidak ditemukan atau sedang tidak aktif.' });
    return;
  }

  const exam = mapExamRow(examRow);
  const rawQuestions = db
    .prepare('SELECT * FROM questions WHERE exam_id = ? ORDER BY order_index ASC')
    .all(exam.id) as Record<string, unknown>[];

  let questions = rawQuestions.map(mapQuestionRow).map((q) =>
    sanitizeQuestionForStudent(q, exam.shuffleOptions)
  );

  if (exam.shuffleQuestions && questions.length > 1) {
    for (let i = questions.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [questions[i], questions[j]] = [questions[j], questions[i]];
    }
  }

  res.json({ exam, questions });
});

app.post('/api/student/submissions', (req, res) => {
  const body = req.body as {
    clientSubmissionId?: string;
    examId?: string;
    studentName?: string;
    nis?: string;
    className?: string;
    schoolName?: string;
    subject?: string;
    startedAt?: string;
    submittedAt?: string;
    elapsedSeconds?: number;
    answers?: Record<string, StudentAnswerValue>;
    violationCount?: number;
  };

  if (!body?.examId || !body?.studentName || !body?.nis || !body?.className) {
    res.status(400).json({ error: 'Data identitas peserta belum lengkap.' });
    return;
  }

  const clientSubId =
    typeof body.clientSubmissionId === 'string' && body.clientSubmissionId.trim()
      ? body.clientSubmissionId.trim()
      : null;

  const examRow = findExamByIdOrClientId(body.examId);
  if (!examRow) {
    res.status(404).json({ error: 'Paket ujian tidak ditemukan.' });
    return;
  }
  const exam = mapExamRow(examRow);

  if (clientSubId) {
    const existingSub = db
      .prepare('SELECT * FROM submissions WHERE client_submission_id = ?')
      .get(clientSubId) as Record<string, unknown> | undefined;
    if (existingSub) {
      res.json({
        submissionId: String(existingSub.id),
        clientSubmissionId: clientSubId,
        submittedAt: String(existingSub.submitted_at),
        showResultToStudent: exam.showResultToStudent,
        autoScore: exam.showResultToStudent ? Number(existingSub.auto_score) : null,
        maxScore: exam.showResultToStudent ? Number(existingSub.max_score) : null,
        percentage: exam.showResultToStudent ? Number(existingSub.percentage) : null,
        needsReview: String(existingSub.status) === 'needs_review',
        deduplicated: true,
      });
      return;
    }
  }

  const rawQuestions = db
    .prepare('SELECT * FROM questions WHERE exam_id = ? ORDER BY order_index ASC')
    .all(exam.id) as Record<string, unknown>[];
  const questions = rawQuestions.map(mapQuestionRow);
  const rawAnswers = body.answers && typeof body.answers === 'object' ? body.answers : {};
  const answers = remapAnswersByQuestionClientIds(questions, rawAnswers);

  const { breakdown, autoScore, maxScore, needsReview } = gradeSubmission(questions, answers);
  const percentage = maxScore > 0 ? Number(((autoScore / maxScore) * 100).toFixed(2)) : 0;
  const submittedAt =
    typeof body.submittedAt === 'string' && body.submittedAt.trim()
      ? body.submittedAt.trim()
      : new Date().toISOString();
  const submissionId = generateId('sub');

  db.prepare(
    `INSERT INTO submissions (
      id, client_submission_id, exam_id, student_name, nis, class_name, school_name, subject,
      started_at, submitted_at, elapsed_seconds, answers_json, breakdown_json,
      auto_score, manual_score, total_score, max_score, percentage, violation_count, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    submissionId,
    clientSubId,
    exam.id,
    String(body.studentName).trim(),
    String(body.nis).trim(),
    String(body.className).trim(),
    String(body.schoolName || getSetting('school_name') || 'SMP Negeri 10 Paguyaman').trim(),
    String(body.subject || exam.subject).trim(),
    String(body.startedAt || submittedAt),
    submittedAt,
    Math.max(0, Math.round(Number(body.elapsedSeconds) || 0)),
    JSON.stringify(answers),
    JSON.stringify(breakdown),
    autoScore,
    0,
    autoScore,
    maxScore,
    percentage,
    Math.max(0, Math.round(Number(body.violationCount) || 0)),
    needsReview ? 'needs_review' : 'graded'
  );

  res.json({
    submissionId,
    clientSubmissionId: clientSubId ?? undefined,
    submittedAt,
    showResultToStudent: exam.showResultToStudent,
    autoScore: exam.showResultToStudent ? autoScore : null,
    maxScore: exam.showResultToStudent ? maxScore : null,
    percentage: exam.showResultToStudent ? percentage : null,
    needsReview,
  });
});

app.post('/api/student/security-log', (req, res) => {
  const { id, examId, studentName, nis, className, eventType, details, createdAt } = req.body || {};
  const logId = typeof id === 'string' && id.trim() ? id.trim() : generateId('sec');
  db.prepare(
    `INSERT OR IGNORE INTO security_logs (id, exam_id, student_name, nis, class_name, event_type, details, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    logId,
    String(examId || 'unknown'),
    String(studentName || 'Peserta'),
    String(nis || '-'),
    String(className || '-'),
    String(eventType || 'NAVIGATION_VIOLATION'),
    String(details || 'Peserta berpindah jendela atau keluar dari mode layar penuh.'),
    typeof createdAt === 'string' && createdAt.trim() ? createdAt.trim() : new Date().toISOString()
  );
  res.json({ logged: true });
});

// ==========================================
// ADMIN AUTH & SETUP
// ==========================================

app.get('/api/admin/status', (_req, res) => {
  const profile = getSchoolProfile();
  const teacherCount = (
    db.prepare('SELECT COUNT(*) as total FROM teachers WHERE is_active = 1').get() as {
      total: number;
    }
  ).total;
  res.json({
    configured: isAdminConfigured(),
    schoolName: profile.schoolName,
    schoolProfile: profile,
    hasTeachers: teacherCount > 0,
  });
});

app.post('/api/admin/setup', (req, res) => {
  if (isAdminConfigured()) {
    res.status(409).json({
      error: 'Sandi administrator sudah diatur sebelumnya. Silakan login menggunakan sandi tersebut.',
    });
    return;
  }
  const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
  if (passcode.length < 6) {
    res.status(400).json({ error: 'Sandi administrator minimal terdiri dari 6 karakter.' });
    return;
  }
  setSetting('admin_passcode_hash', hashSecret(passcode));
  const user: AuthUser = {
    role: 'admin',
    userId: 'admin',
    displayName: 'Administrator',
    allowedSubjects: [...SUBJECT_NAMES],
  };
  const token = signAdminToken();
  res.json({ token, configured: true, user });
});

app.post('/api/admin/login', (req, res) => {
  const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
  const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';

  if (username) {
    const teacherRow = db
      .prepare('SELECT * FROM teachers WHERE LOWER(username) = ?')
      .get(username) as Record<string, unknown> | undefined;
    if (!teacherRow || Number(teacherRow.is_active) !== 1) {
      res.status(401).json({ error: 'Akun guru tidak ditemukan atau sedang nonaktif.' });
      return;
    }
    if (!passcode || !verifySecret(passcode, String(teacherRow.passcode_hash))) {
      res.status(401).json({ error: 'Username atau sandi guru salah.' });
      return;
    }
    const teacher = mapTeacherRow(teacherRow);
    const user: AuthUser = {
      role: 'teacher',
      userId: teacher.id,
      displayName: teacher.name,
      username: teacher.username,
      allowedSubjects: teacher.allowedSubjects,
    };
    const token = signAuthToken(user);
    res.json({ token, user });
    return;
  }

  if (!isAdminConfigured()) {
    res.status(400).json({ error: 'Sandi administrator belum dikonfigurasi.' });
    return;
  }
  if (!passcode || !verifyAdminPassword(passcode)) {
    res.status(401).json({ error: 'Sandi guru/administrator salah.' });
    return;
  }
  const user: AuthUser = {
    role: 'admin',
    userId: 'admin',
    displayName: 'Administrator',
    allowedSubjects: [...SUBJECT_NAMES],
  };
  const token = signAdminToken();
  res.json({ token, user });
});

app.get('/api/admin/me', requireAdminAuth, (req, res) => {
  const user = (req as AuthenticatedRequest).authUser;
  res.json({ user });
});

// ==========================================
// TEACHER ACCOUNT MANAGEMENT (ADMIN ONLY)
// ==========================================

app.get('/api/admin/teachers', requireAdminAuth, requireAdminOnly, (_req, res) => {
  const rows = db
    .prepare('SELECT * FROM teachers ORDER BY name ASC')
    .all() as Record<string, unknown>[];
  res.json({ teachers: rows.map(mapTeacherRow) });
});

app.post('/api/admin/teachers', requireAdminAuth, requireAdminOnly, (req, res) => {
  const body = req.body || {};
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  const passcode = typeof body.passcode === 'string' ? body.passcode.trim() : '';
  const rawSubjects = Array.isArray(body.allowedSubjects) ? body.allowedSubjects : [];
  const allowedSubjects = Array.from(
    new Set(rawSubjects.map((s: unknown) => normalizeSubjectName(String(s))).filter(Boolean))
  );

  if (!name || !username) {
    res.status(400).json({ error: 'Nama guru dan username wajib diisi.' });
    return;
  }
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
    res.status(400).json({
      error: 'Username hanya boleh berisi huruf kecil, angka, titik, garis bawah, atau strip (3-32 karakter).',
    });
    return;
  }
  if (passcode.length < 6) {
    res.status(400).json({ error: 'Sandi guru minimal 6 karakter.' });
    return;
  }
  if (allowedSubjects.length === 0) {
    res.status(400).json({ error: 'Pilih minimal 1 mata pelajaran yang diampu guru.' });
    return;
  }

  const existing = db
    .prepare('SELECT id FROM teachers WHERE LOWER(username) = ?')
    .get(username);
  if (existing) {
    res.status(409).json({ error: 'Username guru sudah digunakan.' });
    return;
  }

  const id = generateId('guru');
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO teachers (id, name, username, passcode_hash, allowed_subjects_json, is_active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    name,
    username,
    hashSecret(passcode),
    JSON.stringify(allowedSubjects),
    body.isActive === false ? 0 : 1,
    now
  );

  const created = db
    .prepare('SELECT * FROM teachers WHERE id = ?')
    .get(id) as Record<string, unknown>;
  res.status(201).json({ teacher: mapTeacherRow(created) });
});

app.put('/api/admin/teachers/:id', requireAdminAuth, requireAdminOnly, (req, res) => {
  const existing = db
    .prepare('SELECT * FROM teachers WHERE id = ?')
    .get(req.params.id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Akun guru tidak ditemukan.' });
    return;
  }

  const body = req.body || {};
  const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : String(existing.name);
  const username =
    typeof body.username === 'string' && body.username.trim()
      ? body.username.trim().toLowerCase()
      : String(existing.username);

  if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
    res.status(400).json({ error: 'Format username tidak valid.' });
    return;
  }

  const duplicate = db
    .prepare('SELECT id FROM teachers WHERE LOWER(username) = ? AND id != ?')
    .get(username, req.params.id);
  if (duplicate) {
    res.status(409).json({ error: 'Username sudah digunakan guru lain.' });
    return;
  }

  const rawSubjects = Array.isArray(body.allowedSubjects)
    ? body.allowedSubjects
    : JSON.parse(String(existing.allowed_subjects_json || '[]'));
  const allowedSubjects = Array.from(
    new Set(rawSubjects.map((s: unknown) => normalizeSubjectName(String(s))).filter(Boolean))
  );

  if (allowedSubjects.length === 0) {
    res.status(400).json({ error: 'Pilih minimal 1 mata pelajaran untuk guru.' });
    return;
  }

  let passcodeHash = String(existing.passcode_hash);
  if (typeof body.passcode === 'string' && body.passcode.trim()) {
    if (body.passcode.trim().length < 6) {
      res.status(400).json({ error: 'Sandi baru minimal 6 karakter.' });
      return;
    }
    passcodeHash = hashSecret(body.passcode.trim());
  }

  const isActive =
    typeof body.isActive === 'boolean' ? (body.isActive ? 1 : 0) : Number(existing.is_active);

  db.prepare(
    `UPDATE teachers SET name = ?, username = ?, passcode_hash = ?, allowed_subjects_json = ?, is_active = ?
     WHERE id = ?`
  ).run(name, username, passcodeHash, JSON.stringify(allowedSubjects), isActive, req.params.id);

  const updated = db
    .prepare('SELECT * FROM teachers WHERE id = ?')
    .get(req.params.id) as Record<string, unknown>;
  res.json({ teacher: mapTeacherRow(updated) });
});

app.delete('/api/admin/teachers/:id', requireAdminAuth, requireAdminOnly, (req, res) => {
  db.prepare('DELETE FROM teachers WHERE id = ?').run(req.params.id);
  res.json({ deleted: true });
});

// ==========================================
// PROTECTED ADMIN ROUTES
// ==========================================

app.post('/api/admin/upload-image', requireAdminAuth, (req, res) => {
  const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
  const saved = saveBase64DataUrlToUploads(dataUrl);
  if (!saved) {
    res.status(400).json({
      error: 'Format gambar harus PNG/JPG/WEBP/GIF dengan ukuran maksimal 5 MB.',
    });
    return;
  }
  res.json({ imageUrl: saved });
});

app.get('/api/admin/settings', requireAdminAuth, (_req, res) => {
  const profile = getSchoolProfile();
  res.json({
    ...profile,
    hasCustomAdminPasscode: Boolean(process.env.ADMIN_PASSCODE?.trim()),
  });
});

app.put('/api/admin/settings', requireAdminAuth, requireAdminOnly, (req, res) => {
  const {
    schoolName,
    schoolAddress,
    schoolPhone,
    schoolNpsn,
    headmasterName,
    newStudentAccessCode,
    newAdminPasscode,
  } = req.body || {};

  if (typeof schoolName === 'string' && schoolName.trim()) {
    setSetting('school_name', schoolName.trim());
  }
  if (typeof schoolAddress === 'string') {
    setSetting('school_address', schoolAddress.trim());
  }
  if (typeof schoolPhone === 'string') {
    setSetting('school_phone', schoolPhone.trim());
  }
  if (typeof schoolNpsn === 'string') {
    setSetting('school_npsn', schoolNpsn.trim());
  }
  if (typeof headmasterName === 'string') {
    setSetting('headmaster_name', headmasterName.trim());
  }
  if (typeof newStudentAccessCode === 'string' && newStudentAccessCode.trim()) {
    if (newStudentAccessCode.trim().length < 4) {
      res.status(400).json({ error: 'Kode akses siswa minimal 4 karakter.' });
      return;
    }
    setSetting('student_access_code_hash', hashSecret(newStudentAccessCode.trim()));
  }
  if (typeof newAdminPasscode === 'string' && newAdminPasscode.trim()) {
    if (process.env.ADMIN_PASSCODE?.trim()) {
      res.status(400).json({
        error: 'Sandi admin dikelola melalui variabel lingkungan ADMIN_PASSCODE.',
      });
      return;
    }
    if (newAdminPasscode.trim().length < 6) {
      res.status(400).json({ error: 'Sandi admin baru minimal 6 karakter.' });
      return;
    }
    setSetting('admin_passcode_hash', hashSecret(newAdminPasscode.trim()));
  }
  res.json({
    saved: true,
    ...getSchoolProfile(),
  });
});

app.get('/api/admin/exams', requireAdminAuth, (req, res) => {
  const user = (req as AuthenticatedRequest).authUser;
  const rows = db
    .prepare(
      `SELECT e.*, COUNT(q.id) as question_count
       FROM exams e
       LEFT JOIN questions q ON q.exam_id = e.id
       GROUP BY e.id
       ORDER BY e.created_at DESC`
    )
    .all() as Record<string, unknown>[];
  const filtered = rows.filter((r) => canManageExamRow(user, r));
  res.json({ exams: filtered.map(mapExamRow) });
});

app.post('/api/admin/exams', requireAdminAuth, (req, res) => {
  const user = (req as AuthenticatedRequest).authUser;
  const body = req.body || {};
  if (!body.title || !body.subject) {
    res.status(400).json({ error: 'Judul ujian dan mata pelajaran wajib diisi.' });
    return;
  }

  const normalizedSubject = normalizeSubjectName(String(body.subject));
  if (!canAccessSubject(user, normalizedSubject)) {
    res.status(403).json({
      error: `Anda tidak memiliki hak akses untuk membuat ujian pada mata pelajaran ${normalizedSubject}.`,
    });
    return;
  }

  const clientId =
    typeof body.clientId === 'string' && body.clientId.trim() ? body.clientId.trim() : null;
  if (clientId) {
    const existingByClient = db
      .prepare(
        `SELECT e.*, COUNT(q.id) as question_count
         FROM exams e LEFT JOIN questions q ON q.exam_id = e.id
         WHERE e.client_id = ? GROUP BY e.id`
      )
      .get(clientId) as Record<string, unknown> | undefined;
    if (existingByClient) {
      if (!canManageExamRow(user, existingByClient)) {
        res.status(403).json({ error: 'Tidak memiliki hak akses ke paket ujian ini.' });
        return;
      }
      res.status(200).json({ exam: mapExamRow(existingByClient) });
      return;
    }
  }

  const status: ExamStatus =
    body.status === 'Draft' || body.status === 'Aktif' || body.status === 'Selesai'
      ? body.status
      : body.isActive === false
        ? 'Draft'
        : 'Aktif';
  const isActiveInt = status === 'Aktif' ? 1 : 0;

  const id = generateId('exam');
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO exams (
      id, client_id, title, subject, grade_level, semester, academic_year, exam_type,
      exam_date, start_time, end_time, instructions, status,
      duration_minutes, is_active, shuffle_questions, shuffle_options, show_result_to_student,
      teacher_id, teacher_name, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    clientId,
    String(body.title).trim(),
    normalizedSubject,
    String(body.gradeLevel || 'SMP Kelas 8').trim(),
    String(body.semester || 'Ganjil').trim(),
    String(body.academicYear || '2026/2027').trim(),
    String(body.examType || 'PAS').trim(),
    String(body.examDate || '').trim(),
    String(body.startTime || '').trim(),
    String(body.endTime || '').trim(),
    String(body.instructions || '').trim(),
    status,
    Math.max(5, Math.min(300, Number(body.durationMinutes) || 60)),
    isActiveInt,
    body.shuffleQuestions ? 1 : 0,
    body.shuffleOptions ? 1 : 0,
    body.showResultToStudent === false ? 0 : 1,
    user?.userId || 'admin',
    user?.displayName || 'Administrator',
    now
  );
  const created = db
    .prepare('SELECT *, 0 as question_count FROM exams WHERE id = ?')
    .get(id) as Record<string, unknown>;
  res.status(201).json({ exam: mapExamRow(created) });
});

app.put('/api/admin/exams/:id', requireAdminAuth, (req, res) => {
  const user = (req as AuthenticatedRequest).authUser;
  const existing = findExamByIdOrClientId(req.params.id);
  if (!existing) {
    res.status(404).json({ error: 'Paket ujian tidak ditemukan.' });
    return;
  }
  if (!canManageExamRow(user, existing)) {
    res.status(403).json({ error: 'Anda tidak memiliki hak akses untuk mengubah ujian ini.' });
    return;
  }

  const realId = String(existing.id);
  const body = req.body || {};
  const nextSubject = normalizeSubjectName(String(body.subject ?? existing.subject));
  if (!canAccessSubject(user, nextSubject)) {
    res.status(403).json({ error: `Anda tidak memiliki hak akses ke mata pelajaran ${nextSubject}.` });
    return;
  }

  let nextStatus: ExamStatus = normalizeExamStatus(existing.status, existing.is_active);
  if (body.status === 'Draft' || body.status === 'Aktif' || body.status === 'Selesai') {
    nextStatus = body.status;
  } else if (typeof body.isActive === 'boolean') {
    nextStatus = body.isActive ? 'Aktif' : 'Draft';
  }
  const nextIsActive = nextStatus === 'Aktif' ? 1 : 0;

  db.prepare(
    `UPDATE exams SET
      title = ?, subject = ?, grade_level = ?, semester = ?, academic_year = ?, exam_type = ?,
      exam_date = ?, start_time = ?, end_time = ?, instructions = ?, status = ?,
      duration_minutes = ?, is_active = ?, shuffle_questions = ?, shuffle_options = ?, show_result_to_student = ?
     WHERE id = ?`
  ).run(
    String(body.title ?? existing.title).trim(),
    nextSubject,
    String(body.gradeLevel ?? existing.grade_level).trim(),
    String(body.semester ?? existing.semester ?? 'Ganjil').trim(),
    String(body.academicYear ?? existing.academic_year ?? '2026/2027').trim(),
    String(body.examType ?? existing.exam_type ?? 'PAS').trim(),
    String(body.examDate ?? existing.exam_date ?? '').trim(),
    String(body.startTime ?? existing.start_time ?? '').trim(),
    String(body.endTime ?? existing.end_time ?? '').trim(),
    String(body.instructions ?? existing.instructions ?? '').trim(),
    nextStatus,
    Math.max(5, Math.min(300, Number(body.durationMinutes ?? existing.duration_minutes) || 60)),
    nextIsActive,
    typeof body.shuffleQuestions === 'boolean'
      ? body.shuffleQuestions
        ? 1
        : 0
      : Number(existing.shuffle_questions),
    typeof body.shuffleOptions === 'boolean'
      ? body.shuffleOptions
        ? 1
        : 0
      : Number(existing.shuffle_options),
    typeof body.showResultToStudent === 'boolean'
      ? body.showResultToStudent
        ? 1
        : 0
      : Number(existing.show_result_to_student),
    realId
  );
  const updated = db
    .prepare(
      `SELECT e.*, COUNT(q.id) as question_count
       FROM exams e LEFT JOIN questions q ON q.exam_id = e.id
       WHERE e.id = ? GROUP BY e.id`
    )
    .get(realId) as Record<string, unknown>;
  res.json({ exam: mapExamRow(updated) });
});

app.delete('/api/admin/exams/:id', requireAdminAuth, (req, res) => {
  const user = (req as AuthenticatedRequest).authUser;
  const existing = findExamByIdOrClientId(req.params.id);
  if (existing && !canManageExamRow(user, existing)) {
    res.status(403).json({ error: 'Anda tidak memiliki hak akses untuk menghapus ujian ini.' });
    return;
  }
  db.prepare('DELETE FROM exams WHERE id = ? OR client_id = ?').run(req.params.id, req.params.id);
  res.json({ deleted: true });
});

app.get('/api/admin/exams/:id/questions', requireAdminAuth, (req, res) => {
  const user = (req as AuthenticatedRequest).authUser;
  const existingExam = findExamByIdOrClientId(req.params.id);
  if (existingExam && !canManageExamRow(user, existingExam)) {
    res.status(403).json({ error: 'Anda tidak memiliki hak akses untuk melihat soal ujian ini.' });
    return;
  }
  const targetExamId = existingExam ? String(existingExam.id) : req.params.id;
  const rows = db
    .prepare('SELECT * FROM questions WHERE exam_id = ? ORDER BY order_index ASC')
    .all(targetExamId) as Record<string, unknown>[];
  res.json({ questions: rows.map(mapQuestionRow) });
});

app.put('/api/admin/exams/:id/questions/reorder', requireAdminAuth, (req, res) => {
  const user = (req as AuthenticatedRequest).authUser;
  const existingExam = findExamByIdOrClientId(req.params.id);
  if (!existingExam) {
    res.status(404).json({ error: 'Paket ujian tidak ditemukan.' });
    return;
  }
  if (!canManageExamRow(user, existingExam)) {
    res.status(403).json({ error: 'Anda tidak memiliki hak akses untuk mengatur urutan soal ini.' });
    return;
  }
  const realExamId = String(existingExam.id);
  const questionIds = Array.isArray(req.body?.questionIds)
    ? (req.body.questionIds as unknown[]).map((id) => String(id))
    : [];

  const updateStmt = db.prepare(
    'UPDATE questions SET order_index = ? WHERE id = ? AND exam_id = ?'
  );
  questionIds.forEach((qid, idx) => {
    updateStmt.run(idx, qid, realExamId);
  });

  const rows = db
    .prepare('SELECT * FROM questions WHERE exam_id = ? ORDER BY order_index ASC')
    .all(realExamId) as Record<string, unknown>[];
  res.json({ questions: rows.map(mapQuestionRow) });
});

app.post('/api/admin/exams/:id/questions', requireAdminAuth, (req, res) => {
  const user = (req as AuthenticatedRequest).authUser;
  const examExists = findExamByIdOrClientId(req.params.id);
  if (!examExists) {
    res.status(404).json({ error: 'Paket ujian tidak ditemukan.' });
    return;
  }
  if (!canManageExamRow(user, examExists)) {
    res.status(403).json({ error: 'Anda tidak memiliki hak akses untuk menambah soal pada ujian ini.' });
    return;
  }
  const realExamId = String(examExists.id);
  const body = (req.body || {}) as Record<string, unknown>;
  if (!body.prompt || !body.type) {
    res.status(400).json({ error: 'Teks soal dan tipe soal wajib diisi.' });
    return;
  }

  const clientId =
    typeof body.clientId === 'string' && body.clientId.trim() ? body.clientId.trim() : null;
  if (clientId) {
    const existingQ = db
      .prepare('SELECT * FROM questions WHERE exam_id = ? AND client_id = ?')
      .get(realExamId, clientId) as Record<string, unknown> | undefined;
    if (existingQ) {
      res.status(200).json({ question: mapQuestionRow(existingQ) });
      return;
    }
  }

  const maxOrder = db
    .prepare('SELECT COALESCE(MAX(order_index), -1) as max_idx FROM questions WHERE exam_id = ?')
    .get(realExamId) as { max_idx: number };

  const id = generateId('q');
  const orderIndex =
    typeof body.orderIndex === 'number' ? body.orderIndex : Number(maxOrder.max_idx) + 1;
  const resolvedImage = resolveImageInput(body.imageUrl);
  const payloadJson = buildPayloadJson(body);
  const scoringMode = body.scoringMode === 'all_or_nothing' ? 'all_or_nothing' : 'partial';

  db.prepare(
    `INSERT INTO questions (id, client_id, exam_id, order_index, type, prompt, image_url, points, scoring_mode, payload_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    clientId,
    realExamId,
    orderIndex,
    String(body.type),
    String(body.prompt).trim(),
    resolvedImage,
    Math.max(1, Number(body.points) || 10),
    scoringMode,
    payloadJson
  );

  // Opsional: otomatis simpan ke Bank Soal jika diminta (mengikuti mata pelajaran ujian agar tetap terpisah)
  if (body.alsoSaveToBank) {
    db.prepare(
      `INSERT INTO bank_questions (id, subject, grade_level, type, prompt, image_url, points, scoring_mode, payload_json, teacher_id, teacher_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      generateId('bank'),
      normalizeSubjectName(String(examExists.subject || body.subjectTag || 'Umum')),
      String(body.gradeLevel || examExists.grade_level || 'SMP').trim(),
      String(body.type),
      String(body.prompt).trim(),
      resolvedImage,
      Math.max(1, Number(body.points) || 10),
      scoringMode,
      payloadJson,
      user?.userId || 'admin',
      user?.displayName || 'Administrator',
      new Date().toISOString()
    );
  }

  const row = db
    .prepare('SELECT * FROM questions WHERE id = ?')
    .get(id) as Record<string, unknown>;
  res.status(201).json({ question: mapQuestionRow(row) });
});

app.put('/api/admin/questions/:id', requireAdminAuth, (req, res) => {
  const user = (req as AuthenticatedRequest).authUser;
  const existing = db
    .prepare('SELECT * FROM questions WHERE id = ?')
    .get(req.params.id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Soal tidak ditemukan.' });
    return;
  }
  const parentExam = findExamByIdOrClientId(String(existing.exam_id));
  if (parentExam && !canManageExamRow(user, parentExam)) {
    res.status(403).json({ error: 'Anda tidak memiliki hak akses untuk mengubah soal ini.' });
    return;
  }

  const body = (req.body || {}) as Record<string, unknown>;
  const existingImage = existing.image_url ? String(existing.image_url) : null;
  const resolvedImage =
    body.imageUrl === null || body.imageUrl === ''
      ? null
      : typeof body.imageUrl === 'string'
        ? resolveImageInput(body.imageUrl) ?? existingImage
        : existingImage;

  const scoringMode =
    body.scoringMode === 'all_or_nothing' || body.scoringMode === 'partial'
      ? body.scoringMode
      : String(existing.scoring_mode);

  db.prepare(
    `UPDATE questions SET
      type = ?, prompt = ?, image_url = ?, points = ?, scoring_mode = ?, payload_json = ?
     WHERE id = ?`
  ).run(
    String(body.type ?? existing.type),
    String(body.prompt ?? existing.prompt).trim(),
    resolvedImage,
    Math.max(1, Number(body.points ?? existing.points) || 10),
    scoringMode,
    buildPayloadJson(body),
    req.params.id
  );

  const row = db
    .prepare('SELECT * FROM questions WHERE id = ?')
    .get(req.params.id) as Record<string, unknown>;
  res.json({ question: mapQuestionRow(row) });
});

app.delete('/api/admin/questions/:id', requireAdminAuth, (req, res) => {
  const user = (req as AuthenticatedRequest).authUser;
  const existing = db
    .prepare('SELECT * FROM questions WHERE id = ?')
    .get(req.params.id) as Record<string, unknown> | undefined;
  if (existing) {
    const parentExam = findExamByIdOrClientId(String(existing.exam_id));
    if (parentExam && !canManageExamRow(user, parentExam)) {
      res.status(403).json({ error: 'Anda tidak memiliki hak akses untuk menghapus soal ini.' });
      return;
    }
  }
  db.prepare('DELETE FROM questions WHERE id = ?').run(req.params.id);
  res.json({ deleted: true });
});

// BANK SOAL ROUTES
app.get('/api/admin/bank-questions', requireAdminAuth, (req, res) => {
  const user = (req as AuthenticatedRequest).authUser;
  const rows = db
    .prepare('SELECT * FROM bank_questions ORDER BY created_at DESC')
    .all() as Record<string, unknown>[];
  const filtered = rows.filter((r) => canManageBankRow(user, r));
  res.json({ bankQuestions: filtered.map(mapBankQuestionRow) });
});

app.post('/api/admin/bank-questions', requireAdminAuth, (req, res) => {
  const user = (req as AuthenticatedRequest).authUser;
  const body = (req.body || {}) as Record<string, unknown>;
  if (!body.prompt || !body.type) {
    res.status(400).json({ error: 'Teks soal dan tipe soal wajib diisi.' });
    return;
  }
  const normalizedSubject = normalizeSubjectName(String(body.subject || 'Umum'));
  if (!canAccessSubject(user, normalizedSubject)) {
    res.status(403).json({
      error: `Anda tidak memiliki hak akses untuk menambah bank soal pada mata pelajaran ${normalizedSubject}.`,
    });
    return;
  }

  const id = generateId('bank');
  const resolvedImage = resolveImageInput(body.imageUrl);
  const scoringMode = body.scoringMode === 'all_or_nothing' ? 'all_or_nothing' : 'partial';
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO bank_questions (id, subject, grade_level, type, prompt, image_url, points, scoring_mode, payload_json, teacher_id, teacher_name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    normalizedSubject,
    String(body.gradeLevel || 'SMP Kelas 8').trim(),
    String(body.type),
    String(body.prompt).trim(),
    resolvedImage,
    Math.max(1, Number(body.points) || 10),
    scoringMode,
    buildPayloadJson(body),
    user?.userId || 'admin',
    user?.displayName || 'Administrator',
    now
  );

  const row = db
    .prepare('SELECT * FROM bank_questions WHERE id = ?')
    .get(id) as Record<string, unknown>;
  res.status(201).json({ bankQuestion: mapBankQuestionRow(row) });
});

app.put('/api/admin/bank-questions/:id', requireAdminAuth, (req, res) => {
  const user = (req as AuthenticatedRequest).authUser;
  const existing = db
    .prepare('SELECT * FROM bank_questions WHERE id = ?')
    .get(req.params.id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Soal di bank soal tidak ditemukan.' });
    return;
  }
  if (!canManageBankRow(user, existing)) {
    res.status(403).json({ error: 'Anda tidak memiliki hak akses untuk mengubah soal bank ini.' });
    return;
  }

  const body = (req.body || {}) as Record<string, unknown>;
  const nextSubject = normalizeSubjectName(String(body.subject ?? existing.subject));
  if (!canAccessSubject(user, nextSubject)) {
    res.status(403).json({ error: `Tidak memiliki hak akses ke mata pelajaran ${nextSubject}.` });
    return;
  }

  const existingImage = existing.image_url ? String(existing.image_url) : null;
  const resolvedImage =
    body.imageUrl === null || body.imageUrl === ''
      ? null
      : typeof body.imageUrl === 'string'
        ? resolveImageInput(body.imageUrl) ?? existingImage
        : existingImage;

  const scoringMode =
    body.scoringMode === 'all_or_nothing' || body.scoringMode === 'partial'
      ? body.scoringMode
      : String(existing.scoring_mode);

  db.prepare(
    `UPDATE bank_questions SET
      subject = ?, grade_level = ?, type = ?, prompt = ?, image_url = ?,
      points = ?, scoring_mode = ?, payload_json = ?
     WHERE id = ?`
  ).run(
    nextSubject,
    String(body.gradeLevel ?? existing.grade_level).trim(),
    String(body.type ?? existing.type),
    String(body.prompt ?? existing.prompt).trim(),
    resolvedImage,
    Math.max(1, Number(body.points ?? existing.points) || 10),
    scoringMode,
    buildPayloadJson(body),
    req.params.id
  );

  const row = db
    .prepare('SELECT * FROM bank_questions WHERE id = ?')
    .get(req.params.id) as Record<string, unknown>;
  res.json({ bankQuestion: mapBankQuestionRow(row) });
});

app.delete('/api/admin/bank-questions/:id', requireAdminAuth, (req, res) => {
  const user = (req as AuthenticatedRequest).authUser;
  const existing = db
    .prepare('SELECT * FROM bank_questions WHERE id = ?')
    .get(req.params.id) as Record<string, unknown> | undefined;
  if (existing && !canManageBankRow(user, existing)) {
    res.status(403).json({ error: 'Anda tidak memiliki hak akses untuk menghapus soal bank ini.' });
    return;
  }
  db.prepare('DELETE FROM bank_questions WHERE id = ?').run(req.params.id);
  res.json({ deleted: true });
});

app.post('/api/admin/exams/:examId/import-bank', requireAdminAuth, (req, res) => {
  const user = (req as AuthenticatedRequest).authUser;
  const { bankQuestionIds } = req.body as { bankQuestionIds?: string[] };
  if (!Array.isArray(bankQuestionIds) || bankQuestionIds.length === 0) {
    res.status(400).json({ error: 'Pilih minimal satu soal dari bank soal.' });
    return;
  }
  const examExists = findExamByIdOrClientId(req.params.examId);
  if (!examExists) {
    res.status(404).json({ error: 'Paket ujian tidak ditemukan.' });
    return;
  }
  if (!canManageExamRow(user, examExists)) {
    res.status(403).json({ error: 'Anda tidak memiliki hak akses untuk mengimpor soal ke ujian ini.' });
    return;
  }

  const realExamId = String(examExists.id);
  const examSubjectNorm = normalizeSubjectName(String(examExists.subject));
  const maxOrderRow = db
    .prepare('SELECT COALESCE(MAX(order_index), -1) as max_idx FROM questions WHERE exam_id = ?')
    .get(realExamId) as { max_idx: number };
  let nextIdx = Number(maxOrderRow.max_idx) + 1;

  const imported: Question[] = [];
  for (const bankId of bankQuestionIds) {
    const bankRow = db
      .prepare('SELECT * FROM bank_questions WHERE id = ?')
      .get(String(bankId)) as Record<string, unknown> | undefined;
    if (!bankRow) continue;
    if (!canManageBankRow(user, bankRow)) continue;
    // Pastikan pemisahan mata pelajaran: bank soal mata pelajaran lain tidak tercampur
    if (normalizeSubjectName(String(bankRow.subject)) !== examSubjectNorm) continue;

    const newQId = generateId('q');
    const imgUrl = bankRow.image_url ? String(bankRow.image_url) : null;
    db.prepare(
      `INSERT INTO questions (id, exam_id, order_index, type, prompt, image_url, points, scoring_mode, payload_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      newQId,
      realExamId,
      nextIdx++,
      String(bankRow.type),
      String(bankRow.prompt),
      imgUrl,
      Number(bankRow.points) || 10,
      String(bankRow.scoring_mode),
      String(bankRow.payload_json)
    );
    const createdRow = db
      .prepare('SELECT * FROM questions WHERE id = ?')
      .get(newQId) as Record<string, unknown>;
    imported.push(mapQuestionRow(createdRow));
  }

  res.status(201).json({ imported });
});

// SUBMISSIONS & GRADING
app.get('/api/admin/submissions', requireAdminAuth, (req, res) => {
  const user = (req as AuthenticatedRequest).authUser;
  const rows = db
    .prepare(
      `SELECT s.*, e.title as exam_title, e.subject as exam_subject, e.teacher_id as exam_teacher_id
       FROM submissions s
       LEFT JOIN exams e ON e.id = s.exam_id
       ORDER BY s.submitted_at DESC`
    )
    .all() as Record<string, unknown>[];

  const accessibleRows = rows.filter((row) => {
    if (!user || user.role === 'admin') return true;
    const subj = row.exam_subject ? String(row.exam_subject) : String(row.subject);
    if (!canAccessSubject(user, subj)) return false;
    const ownerId = row.exam_teacher_id ? String(row.exam_teacher_id) : '';
    if (ownerId && ownerId !== 'admin' && ownerId !== user.userId) return false;
    return true;
  });

  const submissions = accessibleRows.map((row) => ({
    id: String(row.id),
    clientSubmissionId: row.client_submission_id ? String(row.client_submission_id) : undefined,
    examId: String(row.exam_id),
    examTitle: row.exam_title ? String(row.exam_title) : 'Ujian Terhapus',
    examSubject: normalizeSubjectName(
      row.exam_subject ? String(row.exam_subject) : String(row.subject)
    ),
    studentName: String(row.student_name),
    nis: String(row.nis),
    className: String(row.class_name),
    schoolName: String(row.school_name),
    subject: normalizeSubjectName(String(row.subject)),
    startedAt: String(row.started_at),
    submittedAt: String(row.submitted_at),
    elapsedSeconds: Number(row.elapsed_seconds) || 0,
    answers: JSON.parse(String(row.answers_json || '{}')),
    questionBreakdown: JSON.parse(String(row.breakdown_json || '[]')),
    autoScore: Number(row.auto_score) || 0,
    manualScore: Number(row.manual_score) || 0,
    totalScore: Number(row.total_score) || 0,
    maxScore: Number(row.max_score) || 0,
    percentage: Number(row.percentage) || 0,
    violationCount: Number(row.violation_count) || 0,
    status: String(row.status) === 'needs_review' ? 'needs_review' : 'graded',
  }));

  res.json({ submissions });
});

app.get('/api/admin/exams/:examId/pdf-report', requireAdminAuth, (req, res) => {
  const user = (req as AuthenticatedRequest).authUser;
  const examRow = findExamByIdOrClientId(req.params.examId);
  if (!examRow) {
    res.status(404).json({ error: 'Paket ujian tidak ditemukan.' });
    return;
  }
  if (!canManageExamRow(user, examRow)) {
    res.status(403).json({ error: 'Anda tidak memiliki hak akses untuk mengekspor hasil ujian ini.' });
    return;
  }
  const exam = mapExamRow(examRow);
  const questionRows = db
    .prepare('SELECT * FROM questions WHERE exam_id = ? ORDER BY order_index ASC')
    .all(exam.id) as Record<string, unknown>[];
  const questions = questionRows.map(mapQuestionRow);

  const classFilter = typeof req.query.className === 'string' ? req.query.className.trim() : '';
  const studentIdFilter =
    typeof req.query.submissionId === 'string' ? req.query.submissionId.trim() : '';

  const subRows = db
    .prepare('SELECT * FROM submissions WHERE exam_id = ?')
    .all(exam.id) as Record<string, unknown>[];

  let submissions = subRows.map((row) => ({
    id: String(row.id),
    clientSubmissionId: row.client_submission_id ? String(row.client_submission_id) : undefined,
    examId: String(row.exam_id),
    examTitle: exam.title,
    examSubject: exam.subject,
    studentName: String(row.student_name),
    nis: String(row.nis),
    className: String(row.class_name),
    schoolName: String(row.school_name),
    subject: normalizeSubjectName(String(row.subject)),
    startedAt: String(row.started_at),
    submittedAt: String(row.submitted_at),
    elapsedSeconds: Number(row.elapsed_seconds) || 0,
    answers: JSON.parse(String(row.answers_json || '{}')),
    questionBreakdown: JSON.parse(String(row.breakdown_json || '[]')),
    autoScore: Number(row.auto_score) || 0,
    manualScore: Number(row.manual_score) || 0,
    totalScore: Number(row.total_score) || 0,
    maxScore: Number(row.max_score) || 0,
    percentage: Number(row.percentage) || 0,
    violationCount: Number(row.violation_count) || 0,
    status: (String(row.status) === 'needs_review' ? 'needs_review' : 'graded') as
      | 'needs_review'
      | 'graded',
  }));

  if (classFilter && classFilter !== 'ALL') {
    submissions = submissions.filter(
      (s) => s.className.trim().toLowerCase() === classFilter.toLowerCase()
    );
  }
  if (studentIdFilter) {
    submissions = submissions.filter(
      (s) => s.id === studentIdFilter || s.clientSubmissionId === studentIdFilter
    );
  }

  // Urutkan siswa secara alfabetis A-Z berdasarkan nama siswa
  submissions.sort((a, b) =>
    a.studentName.trim().localeCompare(b.studentName.trim(), 'id', { sensitivity: 'base' })
  );

  res.json({
    schoolProfile: getSchoolProfile(),
    exam,
    questions,
    submissions,
  });
});

app.post('/api/admin/sync-offline-submissions', requireAdminAuth, (req, res) => {
  const user = (req as AuthenticatedRequest).authUser;
  const items = Array.isArray(req.body?.submissions)
    ? (req.body.submissions as Array<{
        clientSubmissionId?: string;
        examId: string;
        studentName: string;
        nis: string;
        className: string;
        schoolName?: string;
        subject?: string;
        startedAt?: string;
        submittedAt?: string;
        elapsedSeconds?: number;
        answers?: Record<string, StudentAnswerValue>;
        violationCount?: number;
        questionBreakdown?: SubmissionAnswerDetail[];
        manualOverrides?: Record<string, { points: number; note?: string }>;
      }>)
    : [];

  let syncedCount = 0;
  let skippedCount = 0;
  const resolvedClientIds: string[] = [];

  for (const item of items) {
    if (!item?.examId || !item?.studentName || !item?.nis) {
      skippedCount++;
      continue;
    }

    const clientSubId =
      typeof item.clientSubmissionId === 'string' && item.clientSubmissionId.trim()
        ? item.clientSubmissionId.trim()
        : null;

    if (clientSubId) {
      const exists = db
        .prepare('SELECT id FROM submissions WHERE client_submission_id = ?')
        .get(clientSubId);
      if (exists) {
        skippedCount++;
        resolvedClientIds.push(clientSubId);
        continue;
      }
    }

    const examRow = findExamByIdOrClientId(item.examId);
    if (examRow && !canManageExamRow(user, examRow)) {
      skippedCount++;
      continue;
    }
    let targetExamId = item.examId;
    let examSubject = normalizeSubjectName(item.subject || 'Umum');
    let breakdown: SubmissionAnswerDetail[] = [];
    let autoScore = 0;
    let maxScore = 0;
    let needsReview = false;
    let answers = item.answers && typeof item.answers === 'object' ? item.answers : {};

    if (examRow) {
      const exam = mapExamRow(examRow);
      targetExamId = exam.id;
      examSubject = normalizeSubjectName(item.subject || exam.subject);
      const rawQuestions = db
        .prepare('SELECT * FROM questions WHERE exam_id = ? ORDER BY order_index ASC')
        .all(exam.id) as Record<string, unknown>[];
      const questions = rawQuestions.map(mapQuestionRow);
      answers = remapAnswersByQuestionClientIds(questions, answers);
      const graded = gradeSubmission(questions, answers);
      breakdown = graded.breakdown;
      autoScore = graded.autoScore;
      maxScore = graded.maxScore;
      needsReview = graded.needsReview;
    } else if (Array.isArray(item.questionBreakdown) && item.questionBreakdown.length > 0) {
      if (!canAccessSubject(user, examSubject)) {
        skippedCount++;
        continue;
      }
      breakdown = item.questionBreakdown;
      for (const b of breakdown) {
        maxScore += Number(b.maxPoints) || 0;
        autoScore += Number(b.autoPoints) || 0;
        if (b.needsManualReview) needsReview = true;
      }
    } else {
      skippedCount++;
      continue;
    }

    let manualTotal = 0;
    if (item.manualOverrides && typeof item.manualOverrides === 'object') {
      autoScore = 0;
      breakdown = breakdown.map((b) => {
        const override = item.manualOverrides?.[b.questionId];
        if (override && typeof override.points === 'number' && !Number.isNaN(override.points)) {
          const clamped = Math.max(0, Math.min(b.maxPoints, Number(override.points)));
          manualTotal += clamped;
          return {
            ...b,
            manualPoints: clamped,
            finalPoints: clamped,
            needsManualReview: false,
            teacherNote: typeof override.note === 'string' ? override.note : b.teacherNote,
          };
        }
        if (b.manualPoints !== null && b.manualPoints !== undefined) {
          manualTotal += Number(b.manualPoints);
          return { ...b, finalPoints: Number(b.manualPoints), needsManualReview: false };
        }
        autoScore += Number(b.autoPoints) || 0;
        return b;
      });
      needsReview = breakdown.some((b) => b.needsManualReview);
    }

    const totalScore = Number((autoScore + manualTotal).toFixed(2));
    const percentage = maxScore > 0 ? Number(((totalScore / maxScore) * 100).toFixed(2)) : 0;
    const submittedAt = item.submittedAt || new Date().toISOString();

    db.prepare(
      `INSERT INTO submissions (
        id, client_submission_id, exam_id, student_name, nis, class_name, school_name, subject,
        started_at, submitted_at, elapsed_seconds, answers_json, breakdown_json,
        auto_score, manual_score, total_score, max_score, percentage, violation_count, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      generateId('sub'),
      clientSubId,
      targetExamId,
      String(item.studentName).trim(),
      String(item.nis).trim(),
      String(item.className || '-').trim(),
      String(item.schoolName || getSetting('school_name') || 'SMP Negeri 10 Paguyaman').trim(),
      String(examSubject).trim(),
      String(item.startedAt || submittedAt),
      submittedAt,
      Math.max(0, Math.round(Number(item.elapsedSeconds) || 0)),
      JSON.stringify(answers),
      JSON.stringify(breakdown),
      Number(autoScore.toFixed(2)),
      Number(manualTotal.toFixed(2)),
      totalScore,
      Number(maxScore.toFixed(2)),
      percentage,
      Math.max(0, Math.round(Number(item.violationCount) || 0)),
      needsReview ? 'needs_review' : 'graded'
    );
    syncedCount++;
    if (clientSubId) {
      resolvedClientIds.push(clientSubId);
    }
  }

  res.json({ syncedCount, skippedCount, resolvedClientIds });
});

app.post('/api/admin/sync-security-logs', requireAdminAuth, (req, res) => {
  const logs = Array.isArray(req.body?.logs) ? (req.body.logs as Record<string, unknown>[]) : [];
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO security_logs (id, exam_id, student_name, nis, class_name, event_type, details, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  let syncedCount = 0;
  for (const log of logs) {
    stmt.run(
      log.id ? String(log.id) : generateId('sec'),
      String(log.examId || 'unknown'),
      String(log.studentName || 'Peserta'),
      String(log.nis || '-'),
      String(log.className || '-'),
      String(log.eventType || 'NAVIGATION_VIOLATION'),
      String(log.details || ''),
      log.createdAt ? String(log.createdAt) : new Date().toISOString()
    );
    syncedCount++;
  }
  res.json({ syncedCount });
});

app.put('/api/admin/submissions/:id/grade', requireAdminAuth, (req, res) => {
  const user = (req as AuthenticatedRequest).authUser;
  const existing = db
    .prepare('SELECT * FROM submissions WHERE id = ? OR client_submission_id = ?')
    .get(req.params.id, req.params.id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Hasil ujian tidak ditemukan.' });
    return;
  }
  const examRow = findExamByIdOrClientId(String(existing.exam_id));
  if (examRow && !canManageExamRow(user, examRow)) {
    res.status(403).json({ error: 'Anda tidak memiliki hak akses untuk mengoreksi hasil ujian ini.' });
    return;
  } else if (!examRow && !canAccessSubject(user, String(existing.subject))) {
    res.status(403).json({ error: 'Anda tidak memiliki hak akses ke mata pelajaran ini.' });
    return;
  }

  const realId = String(existing.id);
  const manualOverrides = (req.body?.manualScores || {}) as Record<
    string,
    { points: number; note?: string }
  >;

  const breakdown = JSON.parse(String(existing.breakdown_json || '[]')) as SubmissionAnswerDetail[];
  let autoTotal = 0;
  let manualTotal = 0;
  let maxScore = 0;

  const updatedBreakdown = breakdown.map((item) => {
    maxScore += Number(item.maxPoints) || 0;
    const override = manualOverrides[item.questionId];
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

  db.prepare(
    `UPDATE submissions SET
      breakdown_json = ?, manual_score = ?, total_score = ?, percentage = ?, status = ?
     WHERE id = ?`
  ).run(
    JSON.stringify(updatedBreakdown),
    Number(manualTotal.toFixed(2)),
    totalScore,
    percentage,
    stillNeedsReview ? 'needs_review' : 'graded',
    realId
  );

  res.json({
    saved: true,
    totalScore,
    percentage,
    status: stillNeedsReview ? 'needs_review' : 'graded',
  });
});

app.delete('/api/admin/submissions/:id', requireAdminAuth, (req, res) => {
  const user = (req as AuthenticatedRequest).authUser;
  const existing = db
    .prepare('SELECT * FROM submissions WHERE id = ? OR client_submission_id = ?')
    .get(req.params.id, req.params.id) as Record<string, unknown> | undefined;
  if (existing) {
    const examRow = findExamByIdOrClientId(String(existing.exam_id));
    if (examRow && !canManageExamRow(user, examRow)) {
      res.status(403).json({ error: 'Anda tidak memiliki hak akses untuk menghapus hasil ujian ini.' });
      return;
    }
  }
  db.prepare('DELETE FROM submissions WHERE id = ? OR client_submission_id = ?').run(
    req.params.id,
    req.params.id
  );
  res.json({ deleted: true });
});

app.get('/api/admin/security-logs', requireAdminAuth, (req, res) => {
  const user = (req as AuthenticatedRequest).authUser;
  const rows = db
    .prepare('SELECT * FROM security_logs ORDER BY created_at DESC LIMIT 200')
    .all() as Record<string, unknown>[];

  const filtered =
    !user || user.role === 'admin'
      ? rows
      : rows.filter((r) => {
          const ex = findExamByIdOrClientId(String(r.exam_id));
          return ex ? canManageExamRow(user, ex) : false;
        });

  res.json({
    logs: filtered.map((r) => ({
      id: String(r.id),
      examId: String(r.exam_id),
      studentName: String(r.student_name),
      nis: String(r.nis),
      className: String(r.class_name),
      eventType: String(r.event_type),
      details: String(r.details),
      createdAt: String(r.created_at),
    })),
  });
});

// FULL BACKUP & RESTORE (ADMIN ONLY)
app.get('/api/admin/backup', requireAdminAuth, requireAdminOnly, (_req, res) => {
  const examRows = db
    .prepare(
      `SELECT e.*, COUNT(q.id) as question_count
       FROM exams e LEFT JOIN questions q ON q.exam_id = e.id
       GROUP BY e.id ORDER BY e.created_at DESC`
    )
    .all() as Record<string, unknown>[];
  const exams = examRows.map(mapExamRow);
  const questionsByExam: Record<string, Question[]> = {};

  for (const ex of exams) {
    const qRows = db
      .prepare('SELECT * FROM questions WHERE exam_id = ? ORDER BY order_index ASC')
      .all(ex.id) as Record<string, unknown>[];
    questionsByExam[ex.id] = qRows.map(mapQuestionRow).map((q) => ({
      ...q,
      imageUrl: resolveUploadImageToDataUrl(q.imageUrl),
    }));
  }

  const bankRows = db
    .prepare('SELECT * FROM bank_questions ORDER BY created_at DESC')
    .all() as Record<string, unknown>[];
  const bankQuestions = bankRows.map(mapBankQuestionRow).map((b) => ({
    ...b,
    imageUrl: resolveUploadImageToDataUrl(b.imageUrl),
  }));

  const subRows = db
    .prepare('SELECT * FROM submissions ORDER BY submitted_at DESC')
    .all() as Record<string, unknown>[];
  const submissions = subRows.map((row) => ({
    id: String(row.id),
    clientSubmissionId: row.client_submission_id ? String(row.client_submission_id) : undefined,
    examId: String(row.exam_id),
    studentName: String(row.student_name),
    nis: String(row.nis),
    className: String(row.class_name),
    schoolName: String(row.school_name),
    subject: String(row.subject),
    startedAt: String(row.started_at),
    submittedAt: String(row.submitted_at),
    elapsedSeconds: Number(row.elapsed_seconds) || 0,
    answers: JSON.parse(String(row.answers_json || '{}')),
    questionBreakdown: JSON.parse(String(row.breakdown_json || '[]')),
    autoScore: Number(row.auto_score) || 0,
    manualScore: Number(row.manual_score) || 0,
    totalScore: Number(row.total_score) || 0,
    maxScore: Number(row.max_score) || 0,
    percentage: Number(row.percentage) || 0,
    violationCount: Number(row.violation_count) || 0,
    status: String(row.status) === 'needs_review' ? 'needs_review' : 'graded',
  }));

  res.json({
    format: 'asas-admin-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    schoolName: getSetting('school_name') || 'SMP Negeri 10 Paguyaman',
    exams,
    questionsByExam,
    bankQuestions,
    submissions,
  });
});

app.post('/api/admin/restore', requireAdminAuth, requireAdminOnly, (req, res) => {
  const backup = req.body as {
    format?: string;
    schoolName?: string;
    exams?: Exam[];
    questionsByExam?: Record<string, Question[]>;
    bankQuestions?: BankQuestion[];
    submissions?: Array<Record<string, unknown>>;
  };

  if (!backup || (!Array.isArray(backup.exams) && !Array.isArray(backup.bankQuestions))) {
    res.status(400).json({ error: 'Format berkas cadangan ASAS tidak valid.' });
    return;
  }

  createDailyServerBackup();

  let restoredExams = 0;
  let restoredQuestions = 0;
  let restoredBank = 0;
  let restoredSubmissions = 0;

  if (typeof backup.schoolName === 'string' && backup.schoolName.trim()) {
    setSetting('school_name', backup.schoolName.trim());
  }

  const examIdRemap = new Map<string, string>();

  for (const ex of backup.exams || []) {
    if (!ex?.id || !ex?.title || !ex?.subject) continue;
    const existing = findExamByIdOrClientId(ex.id);
    if (existing) {
      examIdRemap.set(ex.id, String(existing.id));
      continue;
    }
    const newExamId = ex.id.startsWith('local-exam-') ? generateId('exam') : ex.id;
    const clientId = ex.id.startsWith('local-exam-') ? ex.id : ex.clientId || null;
    examIdRemap.set(ex.id, newExamId);
    const status = normalizeExamStatus(ex.status, ex.isActive ? 1 : 0);

    db.prepare(
      `INSERT INTO exams (
        id, client_id, title, subject, grade_level, semester, academic_year, exam_type,
        exam_date, start_time, end_time, instructions, status,
        duration_minutes, is_active, shuffle_questions, shuffle_options, show_result_to_student,
        teacher_id, teacher_name, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      newExamId,
      clientId,
      String(ex.title).trim(),
      normalizeSubjectName(String(ex.subject)),
      String(ex.gradeLevel || 'SMP Kelas 8').trim(),
      String(ex.semester || 'Ganjil').trim(),
      String(ex.academicYear || '2026/2027').trim(),
      String(ex.examType || 'PAS').trim(),
      String(ex.examDate || '').trim(),
      String(ex.startTime || '').trim(),
      String(ex.endTime || '').trim(),
      String(ex.instructions || '').trim(),
      status,
      Math.max(5, Math.min(300, Number(ex.durationMinutes) || 60)),
      status === 'Aktif' ? 1 : 0,
      ex.shuffleQuestions ? 1 : 0,
      ex.shuffleOptions ? 1 : 0,
      ex.showResultToStudent === false ? 0 : 1,
      String(ex.teacherId || 'admin'),
      String(ex.teacherName || 'Administrator'),
      ex.createdAt || new Date().toISOString()
    );
    restoredExams++;
  }

  const qByExam = backup.questionsByExam || {};
  for (const [origExamId, qList] of Object.entries(qByExam)) {
    const realExamId = examIdRemap.get(origExamId) || origExamId;
    const examExists = findExamByIdOrClientId(realExamId);
    if (!examExists) continue;
    const resolvedExamId = String(examExists.id);

    for (let idx = 0; idx < (qList || []).length; idx++) {
      const q = qList[idx];
      if (!q?.prompt || !q?.type) continue;
      const existingQ = db
        .prepare('SELECT id FROM questions WHERE exam_id = ? AND (id = ? OR client_id = ?)')
        .get(resolvedExamId, q.id, q.id);
      if (existingQ) continue;

      const newQId = q.id?.startsWith('local-q-') ? generateId('q') : q.id || generateId('q');
      const clientQId = q.id?.startsWith('local-q-') ? q.id : q.clientId || null;
      const resolvedImage = resolveImageInput(q.imageUrl);
      const payloadJson = buildPayloadJson(q as unknown as Record<string, unknown>);

      db.prepare(
        `INSERT INTO questions (id, client_id, exam_id, order_index, type, prompt, image_url, points, scoring_mode, payload_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        newQId,
        clientQId,
        resolvedExamId,
        typeof q.orderIndex === 'number' ? q.orderIndex : idx,
        String(q.type),
        String(q.prompt).trim(),
        resolvedImage,
        Math.max(1, Number(q.points) || 10),
        q.scoringMode === 'all_or_nothing' ? 'all_or_nothing' : 'partial',
        payloadJson
      );
      restoredQuestions++;
    }
  }

  for (const bq of backup.bankQuestions || []) {
    if (!bq?.prompt || !bq?.type) continue;
    const exists = db.prepare('SELECT id FROM bank_questions WHERE id = ?').get(bq.id);
    if (exists) continue;
    const newBId = bq.id?.startsWith('local-bank-') ? generateId('bank') : bq.id || generateId('bank');
    const resolvedImage = resolveImageInput(bq.imageUrl);
    const payloadJson = buildPayloadJson(bq as unknown as Record<string, unknown>);

    db.prepare(
      `INSERT INTO bank_questions (id, subject, grade_level, type, prompt, image_url, points, scoring_mode, payload_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      newBId,
      String(bq.subject || 'Umum').trim(),
      String(bq.gradeLevel || 'SMP Kelas 8').trim(),
      String(bq.type),
      String(bq.prompt).trim(),
      resolvedImage,
      Math.max(1, Number(bq.points) || 10),
      bq.scoringMode === 'all_or_nothing' ? 'all_or_nothing' : 'partial',
      payloadJson,
      bq.createdAt || new Date().toISOString()
    );
    restoredBank++;
  }

  for (const sub of backup.submissions || []) {
    const clientSubId =
      typeof sub.clientSubmissionId === 'string' && sub.clientSubmissionId
        ? sub.clientSubmissionId
        : typeof sub.id === 'string'
          ? sub.id
          : null;
    if (clientSubId) {
      const exists = db
        .prepare('SELECT id FROM submissions WHERE id = ? OR client_submission_id = ?')
        .get(clientSubId, clientSubId);
      if (exists) continue;
    }
    const origExamId = String(sub.examId || '');
    const realExamId = examIdRemap.get(origExamId) || origExamId;
    db.prepare(
      `INSERT INTO submissions (
        id, client_submission_id, exam_id, student_name, nis, class_name, school_name, subject,
        started_at, submitted_at, elapsed_seconds, answers_json, breakdown_json,
        auto_score, manual_score, total_score, max_score, percentage, violation_count, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      generateId('sub'),
      clientSubId,
      realExamId,
      String(sub.studentName || 'Peserta'),
      String(sub.nis || '-'),
      String(sub.className || '-'),
      String(sub.schoolName || getSetting('school_name') || 'SMP Negeri 10 Paguyaman'),
      String(sub.subject || 'Umum'),
      String(sub.startedAt || new Date().toISOString()),
      String(sub.submittedAt || new Date().toISOString()),
      Number(sub.elapsedSeconds) || 0,
      JSON.stringify(sub.answers || {}),
      JSON.stringify(sub.questionBreakdown || []),
      Number(sub.autoScore) || 0,
      Number(sub.manualScore) || 0,
      Number(sub.totalScore) || 0,
      Number(sub.maxScore) || 0,
      Number(sub.percentage) || 0,
      Number(sub.violationCount) || 0,
      String(sub.status) === 'needs_review' ? 'needs_review' : 'graded'
    );
    restoredSubmissions++;
  }

  res.json({
    restored: true,
    restoredExams,
    restoredQuestions,
    restoredBank,
    restoredSubmissions,
  });
});

// DOCS & ANDROID SOURCE ZIP
app.get('/api/docs', (_req, res) => {
  const docsDir = path.resolve(process.cwd(), 'docs');
  if (!fs.existsSync(docsDir)) {
    res.json({ docs: [] });
    return;
  }
  const files = fs.readdirSync(docsDir).filter((f) => f.endsWith('.md')).sort();
  const docs = files.map((file) => {
    const fullPath = path.resolve(docsDir, file);
    if (!fullPath.startsWith(docsDir + path.sep)) return null;
    return {
      slug: file.replace(/\.md$/, ''),
      filename: file,
      content: fs.readFileSync(fullPath, 'utf8'),
    };
  }).filter(Boolean);
  res.json({ docs });
});

function addDirectoryToZip(zip: JSZip, dirPath: string, zipFolder: string): void {
  if (!fs.existsSync(dirPath)) return;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    const rel = path.join(zipFolder, entry.name);
    if (entry.isDirectory()) {
      addDirectoryToZip(zip, full, rel);
    } else {
      zip.file(rel, fs.readFileSync(full));
    }
  }
}

app.get('/api/android-project.zip', async (_req, res) => {
  try {
    const zip = new JSZip();
    const androidDir = path.resolve(process.cwd(), 'android-app');
    const docsDir = path.resolve(process.cwd(), 'docs');
    addDirectoryToZip(zip, androidDir, 'android-app');
    addDirectoryToZip(zip, docsDir, 'docs');

    const emblemPath = path.resolve(
      process.cwd(),
      'public/assets/aistudio/IMG-20261201-WA0020_7e2f9517.jpg'
    );
    if (fs.existsSync(emblemPath)) {
      zip.file('android-app/app/src/main/res/drawable/asas_emblem.jpg', fs.readFileSync(emblemPath));
    }

    const buffer = await zip.generateAsync({ type: 'nodebuffer' });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="ASAS-Android-Kiosk-Project.zip"');
    res.send(buffer);
  } catch {
    res.status(500).json({ error: 'Gagal menyiapkan arsip proyek Android.' });
  }
});

// ==========================================
// VITE / STATIC SERVING
// ==========================================

async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server ASAS berjalan di http://0.0.0.0:${PORT}`);
  });
}

startServer();
