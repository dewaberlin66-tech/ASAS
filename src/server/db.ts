import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashSecret } from './auth.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'asas.sqlite');
export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS teachers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    username TEXT NOT NULL UNIQUE,
    passcode_hash TEXT NOT NULL,
    allowed_subjects_json TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS exams (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    subject TEXT NOT NULL,
    grade_level TEXT NOT NULL,
    duration_minutes INTEGER NOT NULL DEFAULT 60,
    is_active INTEGER NOT NULL DEFAULT 1,
    shuffle_questions INTEGER NOT NULL DEFAULT 0,
    shuffle_options INTEGER NOT NULL DEFAULT 0,
    show_result_to_student INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS questions (
    id TEXT PRIMARY KEY,
    exam_id TEXT NOT NULL,
    order_index INTEGER NOT NULL DEFAULT 0,
    type TEXT NOT NULL,
    prompt TEXT NOT NULL,
    image_url TEXT,
    points REAL NOT NULL DEFAULT 10,
    scoring_mode TEXT NOT NULL DEFAULT 'partial',
    payload_json TEXT NOT NULL,
    FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS bank_questions (
    id TEXT PRIMARY KEY,
    subject TEXT NOT NULL,
    grade_level TEXT NOT NULL,
    type TEXT NOT NULL,
    prompt TEXT NOT NULL,
    image_url TEXT,
    points REAL NOT NULL DEFAULT 10,
    scoring_mode TEXT NOT NULL DEFAULT 'partial',
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS submissions (
    id TEXT PRIMARY KEY,
    exam_id TEXT NOT NULL,
    student_name TEXT NOT NULL,
    nis TEXT NOT NULL,
    class_name TEXT NOT NULL,
    school_name TEXT NOT NULL,
    subject TEXT NOT NULL,
    started_at TEXT NOT NULL,
    submitted_at TEXT NOT NULL,
    elapsed_seconds INTEGER NOT NULL DEFAULT 0,
    answers_json TEXT NOT NULL,
    breakdown_json TEXT NOT NULL,
    auto_score REAL NOT NULL DEFAULT 0,
    manual_score REAL NOT NULL DEFAULT 0,
    total_score REAL NOT NULL DEFAULT 0,
    max_score REAL NOT NULL DEFAULT 0,
    percentage REAL NOT NULL DEFAULT 0,
    violation_count INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'graded'
  );

  CREATE TABLE IF NOT EXISTS security_logs (
    id TEXT PRIMARY KEY,
    exam_id TEXT NOT NULL,
    student_name TEXT NOT NULL,
    nis TEXT NOT NULL,
    class_name TEXT NOT NULL,
    event_type TEXT NOT NULL,
    details TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
`);

function ensureColumn(table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

ensureColumn('exams', 'client_id', 'TEXT');
ensureColumn('exams', 'semester', "TEXT DEFAULT 'Ganjil'");
ensureColumn('exams', 'academic_year', "TEXT DEFAULT '2026/2027'");
ensureColumn('exams', 'exam_type', "TEXT DEFAULT 'PAS'");
ensureColumn('exams', 'exam_date', "TEXT DEFAULT ''");
ensureColumn('exams', 'start_time', "TEXT DEFAULT ''");
ensureColumn('exams', 'end_time', "TEXT DEFAULT ''");
ensureColumn('exams', 'instructions', "TEXT DEFAULT ''");
ensureColumn('exams', 'status', "TEXT DEFAULT 'Aktif'");
ensureColumn('exams', 'teacher_id', "TEXT DEFAULT 'admin'");
ensureColumn('exams', 'teacher_name', "TEXT DEFAULT 'Administrator'");

ensureColumn('questions', 'client_id', 'TEXT');
ensureColumn('bank_questions', 'teacher_id', "TEXT DEFAULT 'admin'");
ensureColumn('bank_questions', 'teacher_name', "TEXT DEFAULT 'Administrator'");
ensureColumn('submissions', 'client_submission_id', 'TEXT');

db.exec(
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_submissions_client_id ON submissions(client_submission_id) WHERE client_submission_id IS NOT NULL;'
);
db.exec('CREATE INDEX IF NOT EXISTS idx_exams_client_id ON exams(client_id);');
db.exec('CREATE INDEX IF NOT EXISTS idx_exams_subject ON exams(subject);');
db.exec('CREATE INDEX IF NOT EXISTS idx_exams_teacher_id ON exams(teacher_id);');
db.exec('CREATE INDEX IF NOT EXISTS idx_questions_client_id ON questions(client_id);');
db.exec('CREATE INDEX IF NOT EXISTS idx_bank_subject ON bank_questions(subject);');

export function getSetting(key: string): string | null {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    | { value?: string }
    | undefined;
  return row?.value ?? null;
}

export function setSetting(key: string, value: string): void {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, value);
}

export function seedInitialData(): void {
  if (!getSetting('student_access_code_hash')) {
    // Kode akses awal siswa sesuai spesifikasi sekolah: @Smp10pag
    setSetting('student_access_code_hash', hashSecret('@Smp10pag'));
  }
  if (!getSetting('school_name')) {
    setSetting('school_name', 'SMP Negeri 10 Paguyaman');
  }
  if (!getSetting('school_address')) {
    setSetting('school_address', 'Kecamatan Paguyaman, Kabupaten Boalemo, Gorontalo');
  }

  // Normalisasi nama mata pelajaran IPA lama agar masuk tepat ke paket "IPA"
  db.prepare("UPDATE exams SET subject = 'IPA' WHERE LOWER(subject) = 'ilmu pengetahuan alam (ipa)'").run();
  db.prepare("UPDATE bank_questions SET subject = 'IPA' WHERE LOWER(subject) = 'ilmu pengetahuan alam (ipa)'").run();
  db.prepare("UPDATE submissions SET subject = 'IPA' WHERE LOWER(subject) = 'ilmu pengetahuan alam (ipa)'").run();

  // Sinkronkan status exam lama yang belum punya status eksplisit
  db.prepare(
    "UPDATE exams SET status = CASE WHEN is_active = 1 THEN 'Aktif' ELSE 'Draft' END WHERE status IS NULL OR status = ''"
  ).run();

  const examCountRow = db.prepare('SELECT COUNT(*) as total FROM exams').get() as { total: number };
  if (examCountRow.total > 0) return;

  const now = new Date().toISOString();
  const examIpaId = 'exam-smp-ipa-8';
  const examMtkId = 'exam-sd-mtk-6';

  db.prepare(
    `INSERT INTO exams (
      id, title, subject, grade_level, semester, academic_year, exam_type,
      exam_date, start_time, end_time, instructions, status,
      duration_minutes, is_active, shuffle_questions, shuffle_options, show_result_to_student,
      teacher_id, teacher_name, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    examIpaId,
    'Asesmen Sumatif Akhir Semester — IPA Terpadu',
    'IPA',
    'SMP Kelas 8',
    'Ganjil',
    '2026/2027',
    'PAS',
    now.slice(0, 10),
    '08:00',
    '09:00',
    'Bacalah setiap soal dengan cermat dan pilih jawaban yang paling tepat.',
    'Aktif',
    60,
    1,
    0,
    0,
    1,
    'admin',
    'Administrator',
    now
  );

  db.prepare(
    `INSERT INTO exams (
      id, title, subject, grade_level, semester, academic_year, exam_type,
      exam_date, start_time, end_time, instructions, status,
      duration_minutes, is_active, shuffle_questions, shuffle_options, show_result_to_student,
      teacher_id, teacher_name, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    examMtkId,
    'Latihan Ujian Sekolah — Matematika Dasar',
    'Matematika',
    'SD Kelas 6',
    'Ganjil',
    '2026/2027',
    'Latihan',
    now.slice(0, 10),
    '09:30',
    '10:15',
    'Kerjakan soal hitungan dengan teliti sebelum mengirim jawaban.',
    'Aktif',
    45,
    1,
    0,
    0,
    1,
    'admin',
    'Administrator',
    now
  );

  const insertQ = db.prepare(
    `INSERT INTO questions (id, exam_id, order_index, type, prompt, image_url, points, scoring_mode, payload_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const insertBank = db.prepare(
    `INSERT INTO bank_questions (id, subject, grade_level, type, prompt, image_url, points, scoring_mode, payload_json, teacher_id, teacher_name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const ipaQuestions = [
    {
      id: 'q-ipa-1',
      type: 'pg',
      prompt:
        'Organel sel tumbuhan yang berfungsi sebagai tempat berlangsungnya proses fotosintesis karena mengandung pigmen klorofil adalah ...',
      points: 10,
      scoringMode: 'all_or_nothing',
      payload: {
        options: [
          { id: 'A', label: 'A', text: 'Mitokondria' },
          { id: 'B', label: 'B', text: 'Kloroplas' },
          { id: 'C', label: 'C', text: 'Ribosom' },
          { id: 'D', label: 'D', text: 'Lisosom' },
        ],
        correctAnswer: 'B',
      },
    },
    {
      id: 'q-ipa-2',
      type: 'pg_kompleks',
      prompt:
        'Pilihlah semua pernyataan yang BENAR mengenai pembuluh darah arteri (pembuluh nadi) pada sistem peredaran darah manusia! (Jawaban dapat lebih dari satu)',
      points: 15,
      scoringMode: 'partial',
      payload: {
        options: [
          { id: 'A', label: 'A', text: 'Mengalirkan darah keluar dari jantung' },
          { id: 'B', label: 'B', text: 'Dinding pembuluh tebal, kuat, dan elastis' },
          { id: 'C', label: 'C', text: 'Memiliki banyak katup di sepanjang pembuluh' },
          { id: 'D', label: 'D', text: 'Denyut pembuluh terasa kuat saat diraba' },
        ],
        correctAnswers: ['A', 'B', 'D'],
      },
    },
    {
      id: 'q-ipa-3',
      type: 'benar_salah',
      prompt: 'Tentukan apakah setiap pernyataan tentang sistem pernapasan dan gaya berikut ini BENAR atau SALAH.',
      points: 15,
      scoringMode: 'partial',
      payload: {
        statements: [
          {
            id: 'st-1',
            text: 'Pertukaran gas oksigen dan karbon dioksida terjadi di dalam alveolus paru-paru.',
            correct: true,
          },
          {
            id: 'st-2',
            text: 'Satuan Internasional (SI) untuk besaran gaya adalah Joule.',
            correct: false,
          },
          {
            id: 'st-3',
            text: 'Gaya gesek memiliki arah yang selalu berlawanan dengan arah gerak benda.',
            correct: true,
          },
        ],
      },
    },
    {
      id: 'q-ipa-4',
      type: 'menjodohkan',
      prompt: 'Pasangkan besaran fisika di sebelah kiri dengan satuan Internasional (SI) yang tepat di sebelah kanan.',
      points: 15,
      scoringMode: 'partial',
      payload: {
        pairs: [
          { id: 'p-1', left: 'Gaya', right: 'Newton (N)' },
          { id: 'p-2', left: 'Energi / Usaha', right: 'Joule (J)' },
          { id: 'p-3', left: 'Daya Listrik', right: 'Watt (W)' },
          { id: 'p-4', left: 'Tekanan', right: 'Pascal (Pa)' },
        ],
      },
    },
    {
      id: 'q-ipa-5',
      type: 'isian',
      prompt:
        'Sebuah benda bermassa 4 kg didorong dengan percepatan 3 m/s². Besar gaya yang bekerja pada benda tersebut adalah ... Newton. (Tuliskan angkanya saja)',
      points: 15,
      scoringMode: 'all_or_nothing',
      payload: {
        acceptableAnswers: ['12', '12 n', '12 newton'],
        manualOnly: false,
      },
    },
    {
      id: 'q-ipa-6',
      type: 'essay',
      prompt:
        'Jelaskan secara singkat bagaimana proses fotosintesis pada tumbuhan hijau terjadi beserta bahan yang dibutuhkan dan hasil yang diproduksi!',
      points: 30,
      scoringMode: 'partial',
      payload: {
        manualOnly: true,
        essayGuideline:
          'Menyebutkan bahan (CO2 dan air/H2O), energi cahaya matahari + klorofil di kloroplas, serta hasil berupa glukosa/karbohidrat dan oksigen (O2).',
      },
    },
  ];

  ipaQuestions.forEach((q, idx) => {
    insertQ.run(
      q.id,
      examIpaId,
      idx,
      q.type,
      q.prompt,
      null,
      q.points,
      q.scoringMode,
      JSON.stringify(q.payload)
    );
    insertBank.run(
      `bank-${q.id}`,
      'IPA',
      'SMP Kelas 8',
      q.type,
      q.prompt,
      null,
      q.points,
      q.scoringMode,
      JSON.stringify(q.payload),
      'admin',
      'Administrator',
      now
    );
  });

  const mtkQuestions = [
    {
      id: 'q-mtk-1',
      type: 'pg',
      prompt: 'Hasil dari 245 + 15 × 12 adalah ...',
      points: 20,
      scoringMode: 'all_or_nothing',
      payload: {
        options: [
          { id: 'A', label: 'A', text: '425' },
          { id: 'B', label: 'B', text: '3.120' },
          { id: 'C', label: 'C', text: '415' },
          { id: 'D', label: 'D', text: '525' },
        ],
        correctAnswer: 'A',
      },
    },
    {
      id: 'q-mtk-2',
      type: 'pg_kompleks',
      prompt: 'Manakah di antara bilangan berikut yang merupakan bilangan prima?',
      points: 20,
      scoringMode: 'partial',
      payload: {
        options: [
          { id: 'A', label: 'A', text: '2' },
          { id: 'B', label: 'B', text: '9' },
          { id: 'C', label: 'C', text: '13' },
          { id: 'D', label: 'D', text: '17' },
        ],
        correctAnswers: ['A', 'C', 'D'],
      },
    },
    {
      id: 'q-mtk-3',
      type: 'benar_salah',
      prompt: 'Tentukan apakah pernyataan bangun datar berikut BENAR atau SALAH.',
      points: 20,
      scoringMode: 'partial',
      payload: {
        statements: [
          { id: 'st-m1', text: 'Persegi memiliki 4 sisi yang sama panjang.', correct: true },
          { id: 'st-m2', text: 'Jumlah sudut dalam segitiga adalah 360 derajat.', correct: false },
        ],
      },
    },
    {
      id: 'q-mtk-4',
      type: 'isian',
      prompt: 'Keliling sebuah persegi yang memiliki panjang sisi 15 cm adalah ... cm.',
      points: 20,
      scoringMode: 'all_or_nothing',
      payload: {
        acceptableAnswers: ['60', '60 cm'],
        manualOnly: false,
      },
    },
    {
      id: 'q-mtk-5',
      type: 'essay',
      prompt:
        'Ibu membeli 3 kg jeruk seharga Rp18.000 per kg dan 2 kg apel seharga Rp25.000 per kg. Jika Ibu membayar dengan uang Rp150.000, berapakah uang kembalian Ibu? Tuliskan langkah penyelesaiannya!',
      points: 20,
      scoringMode: 'partial',
      payload: {
        manualOnly: true,
        essayGuideline:
          '3 × 18.000 = 54.000; 2 × 25.000 = 50.000; Total = 104.000; Kembalian = 150.000 - 104.000 = Rp46.000.',
      },
    },
  ];

  mtkQuestions.forEach((q, idx) => {
    insertQ.run(
      q.id,
      examMtkId,
      idx,
      q.type,
      q.prompt,
      null,
      q.points,
      q.scoringMode,
      JSON.stringify(q.payload)
    );
    insertBank.run(
      `bank-${q.id}`,
      'Matematika',
      'SD Kelas 6',
      q.type,
      q.prompt,
      null,
      q.points,
      q.scoringMode,
      JSON.stringify(q.payload),
      'admin',
      'Administrator',
      now
    );
  });
}

export function generateId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

export function createDailyServerBackup(): void {
  try {
    const backupsDir = path.join(DATA_DIR, 'backups');
    if (!fs.existsSync(backupsDir)) {
      fs.mkdirSync(backupsDir, { recursive: true });
    }
    const today = new Date().toISOString().slice(0, 10);
    const targetFile = path.join(backupsDir, `asas-snapshot-${today}.json`);
    if (fs.existsSync(targetFile)) return;

    const snapshot = {
      createdAt: new Date().toISOString(),
      schoolName: getSetting('school_name') || 'SMP Negeri 10 Paguyaman',
      exams: db.prepare('SELECT * FROM exams').all(),
      questions: db.prepare('SELECT * FROM questions').all(),
      bankQuestions: db.prepare('SELECT * FROM bank_questions').all(),
      submissions: db.prepare('SELECT * FROM submissions').all(),
      securityLogs: db.prepare('SELECT * FROM security_logs').all(),
    };
    fs.writeFileSync(targetFile, JSON.stringify(snapshot), 'utf8');

    const files = fs
      .readdirSync(backupsDir)
      .filter((f) => f.startsWith('asas-snapshot-') && f.endsWith('.json'))
      .sort();
    while (files.length > 14) {
      const oldest = files.shift();
      if (oldest) {
        fs.unlinkSync(path.join(backupsDir, oldest));
      }
    }
  } catch {
    // Abaikan kegagalan snapshot latar belakang
  }
}
