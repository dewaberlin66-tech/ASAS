export type QuestionType =
  | 'pg'
  | 'pg_kompleks'
  | 'benar_salah'
  | 'menjodohkan'
  | 'isian'
  | 'essay';

export type ScoringMode = 'all_or_nothing' | 'partial';

export type UserRole = 'admin' | 'teacher';

export type ExamStatus = 'Draft' | 'Aktif' | 'Selesai';

export type ExamType = 'Latihan' | 'Ulangan Harian' | 'PTS' | 'PAS' | 'Lainnya';

export type ExamSemester = 'Ganjil' | 'Genap';

export interface AuthUser {
  role: UserRole;
  userId: string;
  displayName: string;
  username?: string;
  allowedSubjects: string[];
}

export interface TeacherAccount {
  id: string;
  name: string;
  username: string;
  allowedSubjects: string[];
  isActive: boolean;
  createdAt: string;
}

export interface SchoolProfile {
  schoolName: string;
  schoolAddress: string;
  schoolPhone?: string;
  schoolNpsn?: string;
  headmasterName?: string;
}

export interface QuestionOption {
  id: string;
  label: string;
  text: string;
}

export interface TrueFalseStatement {
  id: string;
  text: string;
  correct?: boolean;
}

export interface MatchingPair {
  id: string;
  left: string;
  right?: string;
}

export interface Question {
  id: string;
  examId: string;
  orderIndex: number;
  type: QuestionType;
  prompt: string;
  imageUrl?: string | null;
  points: number;
  scoringMode: ScoringMode;
  options?: QuestionOption[];
  correctAnswer?: string;
  correctAnswers?: string[];
  statements?: TrueFalseStatement[];
  pairs?: MatchingPair[];
  matchingRightChoices?: string[];
  acceptableAnswers?: string[];
  essayGuideline?: string;
  manualOnly?: boolean;
  subjectTag?: string;
  gradeLevel?: string;
  syncPending?: boolean;
  clientId?: string;
}

export interface BankQuestion extends Omit<Question, 'examId' | 'orderIndex'> {
  subject: string;
  gradeLevel: string;
  teacherId?: string | null;
  teacherName?: string | null;
  createdAt: string;
  updatedAt?: string;
  syncPending?: boolean;
}

export interface Exam {
  id: string;
  title: string;
  subject: string;
  gradeLevel: string;
  semester?: ExamSemester | string;
  academicYear?: string;
  examType?: ExamType | string;
  examDate?: string;
  startTime?: string;
  endTime?: string;
  durationMinutes: number;
  instructions?: string;
  status?: ExamStatus;
  isActive: boolean;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  showResultToStudent: boolean;
  teacherId?: string | null;
  teacherName?: string | null;
  createdAt: string;
  questionCount?: number;
  syncPending?: boolean;
  clientId?: string;
}

export interface StudentIdentity {
  fullName: string;
  nis: string;
  className: string;
  subject: string;
  schoolName: string;
}

export type StudentAnswerValue =
  | string
  | string[]
  | Record<string, boolean>
  | Record<string, string>;

export interface SubmissionAnswerDetail {
  questionId: string;
  type: QuestionType;
  prompt: string;
  maxPoints: number;
  autoPoints: number;
  manualPoints: number | null;
  finalPoints: number;
  needsManualReview: boolean;
  answer: StudentAnswerValue | null;
  teacherNote?: string;
}

export interface Submission {
  id: string;
  clientSubmissionId?: string;
  examId: string;
  examTitle?: string;
  examSubject?: string;
  studentName: string;
  nis: string;
  className: string;
  schoolName: string;
  subject: string;
  startedAt: string;
  submittedAt: string;
  elapsedSeconds: number;
  answers: Record<string, StudentAnswerValue>;
  questionBreakdown: SubmissionAnswerDetail[];
  autoScore: number;
  manualScore: number;
  totalScore: number;
  maxScore: number;
  percentage: number;
  violationCount: number;
  status: 'needs_review' | 'graded';
  syncPending?: boolean;
}

export interface SecurityLog {
  id: string;
  examId: string;
  studentName: string;
  nis: string;
  className: string;
  eventType: string;
  details: string;
  createdAt: string;
  syncPending?: boolean;
}

export interface PublicAppSettings {
  schoolName: string;
  activeExamDefaultDuration: number;
}

export interface OfflineExamPackage {
  format: 'asas-offline-exam-package';
  version: 1;
  exportedAt: string;
  schoolName: string;
  accessCodeVerifier?: { salt: string; hash: string } | null;
  exams: Exam[];
  questionsByExam: Record<string, Question[]>;
}

export interface OfflineStudentAnswerFile {
  format: 'asas-offline-submission';
  version: 1;
  exportedAt: string;
  clientSubmissionId: string;
  examTitle?: string;
  payload: {
    clientSubmissionId?: string;
    examId: string;
    studentName: string;
    nis: string;
    className: string;
    schoolName: string;
    subject: string;
    startedAt: string;
    elapsedSeconds: number;
    answers: Record<string, StudentAnswerValue>;
    violationCount: number;
    submittedAt?: string;
  };
}

export interface OfflineAdminBackupFile {
  format: 'asas-admin-backup';
  version: 1;
  exportedAt: string;
  schoolName: string;
  exams: Exam[];
  questionsByExam: Record<string, Question[]>;
  bankQuestions: BankQuestion[];
  submissions?: Submission[];
  securityLogs?: SecurityLog[];
}
