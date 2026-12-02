import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpen,
  Calculator,
  Compass,
  CopyPlus,
  Cpu,
  Download,
  Edit3,
  Eye,
  FileDown,
  FileSpreadsheet,
  FlaskConical,
  Globe2,
  HeartHandshake,
  Landmark,
  Languages,
  LayoutGrid,
  List,
  MoonStar,
  Palette,
  Plus,
  Search,
  Sun,
  Trash2,
} from 'lucide-react';
import { SUBJECT_PACKAGES, normalizeSubjectName } from '../constants/subjects.ts';
import type {
  AuthUser,
  BankQuestion,
  Exam,
  Question,
  SchoolProfile,
  Submission,
} from '../types.ts';
import { computeSubmissionCounts } from '../utils/submissionStats.ts';

interface SubjectPackagesWorkspaceProps {
  authUser: AuthUser | null;
  schoolProfile: SchoolProfile;
  exams: Exam[];
  selectedExamId: string;
  onSelectExamId: (examId: string) => void;
  questions: Question[];
  questionsMap: Record<string, Question[]>;
  bankQuestions: BankQuestion[];
  submissions: Submission[];
  backupBusy: boolean;
  onOpenCreateExam: (subjectName: string) => void;
  onOpenEditExam: (exam: Exam) => void;
  onDeleteExam: (examId: string) => Promise<void>;
  onOpenCreateQuestion: (exam: Exam) => void;
  onOpenEditQuestion: (question: Question) => void;
  onDeleteQuestion: (questionId: string) => Promise<void>;
  onReorderQuestions: (examId: string, orderedQuestionIds: string[]) => Promise<void>;
  onOpenImportFromBank: (exam: Exam) => void;
  onExportOfflineExam: () => void;
  onOpenSubmissionDetail: (submission: Submission) => void;
  onOpenPdfExport: (opts: {
    subject: string;
    examId?: string;
    submissionId?: string;
    mode: 'single' | 'all';
  }) => void;
}

const ICON_MAP = {
  sun: Sun,
  heart: HeartHandshake,
  moon: MoonStar,
  'book-open': BookOpen,
  languages: Languages,
  flask: FlaskConical,
  globe: Globe2,
  calculator: Calculator,
  landmark: Landmark,
  activity: Activity,
  palette: Palette,
  cpu: Cpu,
  compass: Compass,
} as const;

type PackageSubTab = 'manage' | 'results';

export const SubjectPackagesWorkspace: React.FC<SubjectPackagesWorkspaceProps> = ({
  authUser,
  exams,
  selectedExamId,
  onSelectExamId,
  questions,
  questionsMap,
  bankQuestions,
  submissions,
  backupBusy,
  onOpenCreateExam,
  onOpenEditExam,
  onDeleteExam,
  onOpenCreateQuestion,
  onOpenEditQuestion,
  onDeleteQuestion,
  onReorderQuestions,
  onOpenImportFromBank,
  onExportOfflineExam,
  onOpenSubmissionDetail,
  onOpenPdfExport,
}) => {
  const [activeSubject, setActiveSubject] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<PackageSubTab>('manage');
  const [packageSearch, setPackageSearch] = useState('');
  const [layoutMode, setLayoutMode] = useState<'cards' | 'table'>('cards');

  // Filter hasil ujian dalam paket mata pelajaran
  const [resultExamFilter, setResultExamFilter] = useState<string>('ALL');
  const [resultClassFilter, setResultClassFilter] = useState<string>('ALL');
  const [resultSearch, setResultSearch] = useState('');

  const visibleSubjectPackages = useMemo(() => {
    const allowedSet =
      authUser && authUser.role === 'teacher'
        ? new Set(authUser.allowedSubjects.map((s) => normalizeSubjectName(s)))
        : null;

    return SUBJECT_PACKAGES.filter((pkg) => {
      if (allowedSet && !allowedSet.has(pkg.name)) return false;
      if (packageSearch.trim()) {
        const q = packageSearch.trim().toLowerCase();
        return pkg.name.toLowerCase().includes(q) || pkg.category.toLowerCase().includes(q);
      }
      return true;
    });
  }, [authUser, packageSearch]);

  const packageStats = useMemo(() => {
    const map = new Map<
      string,
      { examCount: number; questionCount: number; bankCount: number; submissionCount: number }
    >();
    for (const pkg of SUBJECT_PACKAGES) {
      map.set(pkg.name, { examCount: 0, questionCount: 0, bankCount: 0, submissionCount: 0 });
    }
    for (const ex of exams) {
      const subj = normalizeSubjectName(ex.subject);
      const stat = map.get(subj);
      if (stat) {
        stat.examCount += 1;
        const cachedQCount = questionsMap[ex.id]?.length;
        stat.questionCount +=
          typeof cachedQCount === 'number' ? cachedQCount : ex.questionCount ?? 0;
      }
    }
    for (const bq of bankQuestions) {
      const subj = normalizeSubjectName(bq.subject);
      const stat = map.get(subj);
      if (stat) stat.bankCount += 1;
    }
    for (const sub of submissions) {
      const subj = normalizeSubjectName(sub.examSubject || sub.subject);
      const stat = map.get(subj);
      if (stat) stat.submissionCount += 1;
    }
    return map;
  }, [exams, questionsMap, bankQuestions, submissions]);

  const subjectExams = useMemo(() => {
    if (!activeSubject) return [];
    const norm = normalizeSubjectName(activeSubject);
    return exams.filter((e) => normalizeSubjectName(e.subject) === norm);
  }, [activeSubject, exams]);

  const activeExamInSubject = useMemo(() => {
    if (subjectExams.length === 0) return undefined;
    return subjectExams.find((e) => e.id === selectedExamId) || subjectExams[0];
  }, [subjectExams, selectedExamId]);

  const subjectSubmissions = useMemo(() => {
    if (!activeSubject) return [];
    const norm = normalizeSubjectName(activeSubject);
    const subjectExamIds = new Set(subjectExams.map((e) => e.id));
    return submissions.filter(
      (s) =>
        subjectExamIds.has(s.examId) ||
        normalizeSubjectName(s.examSubject || s.subject) === norm
    );
  }, [activeSubject, subjectExams, submissions]);

  const resultClassOptions = useMemo(() => {
    const set = new Set<string>();
    subjectSubmissions.forEach((s) => {
      if (s.className?.trim()) set.add(s.className.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [subjectSubmissions]);

  const filteredSubjectSubmissions = useMemo(() => {
    return subjectSubmissions.filter((s) => {
      if (resultExamFilter !== 'ALL' && s.examId !== resultExamFilter) return false;
      if (resultClassFilter !== 'ALL' && s.className.trim() !== resultClassFilter) return false;
      if (resultSearch.trim()) {
        const q = resultSearch.trim().toLowerCase();
        const matchName = s.studentName.toLowerCase().includes(q);
        const matchNis = s.nis.toLowerCase().includes(q);
        const matchExam = (s.examTitle || '').toLowerCase().includes(q);
        if (!matchName && !matchNis && !matchExam) return false;
      }
      return true;
    });
  }, [subjectSubmissions, resultExamFilter, resultClassFilter, resultSearch]);

  const handleOpenPackage = (subjectName: string, targetTab: PackageSubTab) => {
    setActiveSubject(subjectName);
    setSubTab(targetTab);
    setResultExamFilter('ALL');
    setResultClassFilter('ALL');
    setResultSearch('');
    const firstExam = exams.find(
      (e) => normalizeSubjectName(e.subject) === normalizeSubjectName(subjectName)
    );
    if (firstExam) {
      onSelectExamId(firstExam.id);
    }
  };

  // ==========================================================
  // TAMPILAN 1: DAFTAR 13 PAKET MATA PELAJARAN
  // ==========================================================
  if (!activeSubject) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Paket Ujian Berdasarkan Mata Pelajaran
            </h2>
            <p className="text-xs text-slate-600">
              {authUser?.role === 'teacher'
                ? `Menampilkan paket mata pelajaran sesuai hak akses Anda (${visibleSubjectPackages.length} mapel).`
                : 'Pilih mata pelajaran untuk membuat ujian, mengelola soal, melihat hasil siswa, atau mengekspor PDF.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={packageSearch}
                onChange={(e) => setPackageSearch(e.target.value)}
                placeholder="Cari mata pelajaran..."
                className="min-h-[40px] w-48 rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-xs focus:border-blue-600 focus:outline-none sm:w-56"
              />
            </div>

            <div className="flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => setLayoutMode('cards')}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold cursor-pointer ${
                  layoutMode === 'cards'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                Kartu
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode('table')}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold cursor-pointer ${
                  layoutMode === 'table'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <List className="h-3.5 w-3.5" />
                Tabel
              </button>
            </div>
          </div>
        </div>

        {layoutMode === 'cards' ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {visibleSubjectPackages.map((pkg) => {
              const IconComp = ICON_MAP[pkg.iconKey] || BookOpen;
              const stats = packageStats.get(pkg.name) || {
                examCount: 0,
                questionCount: 0,
                bankCount: 0,
                submissionCount: 0,
              };
              return (
                <div
                  key={pkg.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-blue-300"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-blue-100 bg-blue-50 text-blue-700">
                          <IconComp className="h-5 w-5" />
                        </div>
                        <div>
                          <h3 className="text-sm font-bold text-slate-900">{pkg.name}</h3>
                          <p className="text-xs text-slate-500">{pkg.category}</p>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-3 text-xs">
                      <div>
                        <div className="text-slate-500">Jumlah Ujian</div>
                        <div className="mt-0.5 text-base font-extrabold text-slate-900 tabular-nums">
                          {stats.examCount}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">Soal Tersedia</div>
                        <div className="mt-0.5 text-base font-extrabold text-blue-700 tabular-nums">
                          {stats.questionCount}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSubject(pkg.name);
                        setSubTab('manage');
                        onOpenCreateExam(pkg.name);
                      }}
                      className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-1 rounded-xl bg-blue-700 px-3 text-xs font-bold text-white hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Buat Ujian
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenPackage(pkg.name, 'manage')}
                      className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Kelola Ujian
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenPackage(pkg.name, 'results')}
                      className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Lihat Hasil
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">No</th>
                  <th className="px-4 py-3">Mata Pelajaran</th>
                  <th className="px-4 py-3">Kategori</th>
                  <th className="px-4 py-3 text-right">Jumlah Ujian</th>
                  <th className="px-4 py-3 text-right">Soal Tersedia</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleSubjectPackages.map((pkg, idx) => {
                  const IconComp = ICON_MAP[pkg.iconKey] || BookOpen;
                  const stats = packageStats.get(pkg.name) || {
                    examCount: 0,
                    questionCount: 0,
                    bankCount: 0,
                    submissionCount: 0,
                  };
                  return (
                    <tr key={pkg.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 text-xs text-slate-500 tabular-nums">{idx + 1}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <IconComp className="h-4 w-4 text-blue-700 shrink-0" />
                          <span className="font-semibold text-slate-900">{pkg.name}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">{pkg.category}</td>
                      <td className="px-4 py-3 text-right font-bold text-slate-900 tabular-nums">
                        {stats.examCount}
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-blue-700 tabular-nums">
                        {stats.questionCount}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveSubject(pkg.name);
                              setSubTab('manage');
                              onOpenCreateExam(pkg.name);
                            }}
                            className="min-h-[34px] rounded-lg bg-blue-700 px-3 text-xs font-bold text-white hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            + Buat Ujian
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenPackage(pkg.name, 'manage')}
                            className="min-h-[34px] rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Kelola Ujian
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenPackage(pkg.name, 'results')}
                            className="min-h-[34px] rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Lihat Hasil
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {visibleSubjectPackages.length === 0 && (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500">
            Tidak ada paket mata pelajaran yang cocok dengan pencarian atau hak akses akun Anda.
          </div>
        )}
      </div>
    );
  }

  // ==========================================================
  // TAMPILAN 2: RUANG KERJA PAKET MATA PELAJARAN TERPILIH
  // ==========================================================
  const currentPkg = SUBJECT_PACKAGES.find((p) => p.name === activeSubject);
  const ActiveIcon = currentPkg ? ICON_MAP[currentPkg.iconKey] : BookOpen;
  const activeQuestions = activeExamInSubject
    ? activeExamInSubject.id === selectedExamId
      ? questions
      : questionsMap[activeExamInSubject.id] || []
    : [];

  return (
    <div className="space-y-5">
      {/* Header Paket Mata Pelajaran */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setActiveSubject(null)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
            Semua Paket
          </button>
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-blue-100 bg-blue-50 text-blue-700">
            <ActiveIcon className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Paket Ujian: {activeSubject}
            </h2>
            <p className="text-xs text-slate-500 tabular-nums">
              {subjectExams.length} ujian · {subjectSubmissions.length} hasil pengerjaan siswa
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('manage')}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'manage'
                ? 'bg-blue-700 text-white'
                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            Kelola Ujian &amp; Soal
          </button>
          <button
            type="button"
            onClick={() => setSubTab('results')}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'results'
                ? 'bg-blue-700 text-white'
                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <FileSpreadsheet className="h-4 w-4" />
            Hasil Ujian
          </button>
          <button
            type="button"
            onClick={() =>
              onOpenPdfExport({
                subject: activeSubject,
                examId: activeExamInSubject?.id,
                mode: 'all',
              })
            }
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 text-xs font-bold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileDown className="h-4 w-4 text-blue-700" />
            Ekspor PDF
          </button>
          <button
            type="button"
            onClick={() => onOpenCreateExam(activeSubject)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white hover:bg-emerald-700 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Buat Ujian
          </button>
        </div>
      </div>

      {/* SUB-TAB 1: KELOLA UJIAN & SOAL DALAM MATA PELAJARAN */}
      {subTab === 'manage' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Daftar Ujian di Mata Pelajaran Ini */}
          <div className="lg:col-span-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Ujian {activeSubject} ({subjectExams.length})
              </h3>
              <button
                type="button"
                onClick={() => onOpenCreateExam(activeSubject)}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-xl bg-blue-700 px-3 text-xs font-bold text-white hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Buat Ujian
              </button>
            </div>

            <div className="space-y-2.5">
              {subjectExams.map((ex) => {
                const isSelected = activeExamInSubject?.id === ex.id;
                const qCount =
                  ex.id === selectedExamId
                    ? questions.length
                    : questionsMap[ex.id]?.length ?? ex.questionCount ?? 0;
                const statusText = ex.status || (ex.isActive ? 'Aktif' : 'Draft');
                const statusColor =
                  statusText === 'Aktif'
                    ? 'text-emerald-700'
                    : statusText === 'Selesai'
                      ? 'text-slate-600'
                      : 'text-amber-700';

                return (
                  <div
                    key={ex.id}
                    onClick={() => onSelectExamId(ex.id)}
                    className={`cursor-pointer rounded-2xl border p-4 transition ${
                      isSelected
                        ? 'border-blue-600 bg-blue-50/70'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h4 className="text-sm font-bold text-slate-900 leading-snug">
                          {ex.title}
                        </h4>
                        <p className="mt-1 text-xs text-slate-600">
                          {ex.examType || 'PAS'} · {ex.gradeLevel} · Sem. {ex.semester || 'Ganjil'}{' '}
                          {ex.academicYear || '2026/2027'}
                        </p>
                        <p className="mt-1 text-xs text-slate-500 tabular-nums">
                          {qCount} soal · {ex.durationMinutes} menit ·{' '}
                          <span className={`font-semibold ${statusColor}`}>{statusText}</span>
                        </p>
                        {(ex.examDate || ex.teacherName) && (
                          <p className="mt-1 text-[11px] text-slate-500">
                            {ex.examDate ? `Tgl ${ex.examDate}` : ''}
                            {ex.startTime ? ` (${ex.startTime}–${ex.endTime || ''})` : ''}
                            {ex.teacherName ? ` · Pembuat: ${ex.teacherName}` : ''}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenEditExam(ex);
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
                            void onDeleteExam(ex.id);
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

              {subjectExams.length === 0 && (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
                  Belum ada ujian untuk mata pelajaran {activeSubject}. Klik &ldquo;Buat Ujian&rdquo;
                  di atas untuk membuat ujian baru.
                </div>
              )}
            </div>
          </div>

          {/* Daftar Soal pada Ujian Terpilih */}
          <div className="lg:col-span-8 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {activeExamInSubject
                    ? `Daftar Soal: ${activeExamInSubject.title}`
                    : `Pilih atau Buat Ujian ${activeSubject}`}
                </h3>
                <p className="text-xs text-slate-500 tabular-nums">
                  {activeExamInSubject
                    ? `Total ${activeQuestions.length} soal · Total bobot ${activeQuestions.reduce(
                        (sum, q) => sum + (Number(q.points) || 0),
                        0
                      )} poin`
                    : 'Soal akan tersimpan terpisah khusus pada paket mata pelajaran ini.'}
                </p>
              </div>

              {activeExamInSubject && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={backupBusy}
                    onClick={onExportOfflineExam}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Download className="h-4 w-4 text-blue-700" />
                    Paket Offline
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenImportFromBank(activeExamInSubject)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <CopyPlus className="h-4 w-4 text-blue-700" />
                    Ambil Bank Soal ({activeSubject})
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenCreateQuestion(activeExamInSubject)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-700 px-4 text-xs font-bold text-white hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    Tambah Soal
                  </button>
                </div>
              )}
            </div>

            {activeExamInSubject && (
              <div className="space-y-3">
                {activeQuestions.map((q, idx) => (
                  <div
                    key={q.id}
                    className="rounded-2xl border border-slate-200 bg-white p-5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-2">
                        <div className="text-xs font-semibold text-slate-500 tabular-nums">
                          Soal {idx + 1} · {q.type.toUpperCase()} · Bobot {q.points} poin
                          {q.type === 'pg' && q.correctAnswer
                            ? ` · Kunci: ${q.correctAnswer}`
                            : ''}
                          {q.syncPending && (
                            <span className="ml-2 text-amber-700">
                              · Tersimpan lokal (belum sinkron)
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-medium text-slate-900 whitespace-pre-line">
                          {q.prompt}
                        </p>
                        {q.type === 'pg' && q.options && q.options.length > 0 && (
                          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 text-xs text-slate-600 pt-1">
                            {q.options.map((opt) => (
                              <div
                                key={opt.id}
                                className={
                                  q.correctAnswer === opt.id
                                    ? 'font-semibold text-emerald-700'
                                    : ''
                                }
                              >
                                {opt.label}. {opt.text}
                                {q.correctAnswer === opt.id ? ' (Kunci)' : ''}
                              </div>
                            ))}
                          </div>
                        )}
                        {q.type === 'essay' && q.essayGuideline && (
                          <div className="rounded-lg border border-blue-100 bg-blue-50/70 px-3 py-2 text-xs text-blue-900">
                            <span className="font-semibold">Pedoman Penilaian:</span>{' '}
                            {q.essayGuideline}
                          </div>
                        )}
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
                          disabled={idx === 0}
                          onClick={() => {
                            if (idx === 0) return;
                            const ids = activeQuestions.map((item) => item.id);
                            [ids[idx - 1], ids[idx]] = [ids[idx], ids[idx - 1]];
                            void onReorderQuestions(activeExamInSubject.id, ids);
                          }}
                          className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30 cursor-pointer"
                          title="Geser Soal ke Atas"
                        >
                          <ArrowUp className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === activeQuestions.length - 1}
                          onClick={() => {
                            if (idx === activeQuestions.length - 1) return;
                            const ids = activeQuestions.map((item) => item.id);
                            [ids[idx], ids[idx + 1]] = [ids[idx + 1], ids[idx]];
                            void onReorderQuestions(activeExamInSubject.id, ids);
                          }}
                          className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30 cursor-pointer"
                          title="Geser Soal ke Bawah"
                        >
                          <ArrowDown className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenEditQuestion(q)}
                          className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-blue-700 cursor-pointer"
                          title="Edit Soal"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteQuestion(q.id)}
                          className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                          title="Hapus Soal"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}

                {activeQuestions.length === 0 && (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500">
                    Belum ada soal pada ujian ini. Klik &ldquo;Tambah Soal&rdquo; untuk membuat soal
                    Pilihan Ganda (A–E), Benar/Salah, Isian Singkat, atau Essay.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 2: HASIL UJIAN SISWA PER MATA PELAJARAN */}
      {subTab === 'results' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
            <div className="grid flex-1 grid-cols-1 gap-2.5 sm:grid-cols-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={resultSearch}
                  onChange={(e) => setResultSearch(e.target.value)}
                  placeholder="Cari nama siswa atau NIS..."
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 pl-9 pr-3 text-xs focus:border-blue-600 focus:outline-none"
                />
              </div>

              <select
                value={resultExamFilter}
                onChange={(e) => setResultExamFilter(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium focus:border-blue-600 focus:outline-none"
              >
                <option value="ALL">Semua Ujian {activeSubject} ({subjectSubmissions.length})</option>
                {subjectExams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.title}
                  </option>
                ))}
              </select>

              <select
                value={resultClassFilter}
                onChange={(e) => setResultClassFilter(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium focus:border-blue-600 focus:outline-none"
              >
                <option value="ALL">Semua Kelas</option>
                {resultClassOptions.map((cls) => (
                  <option key={cls} value={cls}>
                    {cls}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  onOpenPdfExport({
                    subject: activeSubject,
                    examId:
                      resultExamFilter !== 'ALL'
                        ? resultExamFilter
                        : activeExamInSubject?.id,
                    mode: 'single',
                  })
                }
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-bold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileDown className="h-4 w-4 text-blue-700" />
                Ekspor PDF
              </button>
              <button
                type="button"
                onClick={() =>
                  onOpenPdfExport({
                    subject: activeSubject,
                    examId:
                      resultExamFilter !== 'ALL'
                        ? resultExamFilter
                        : activeExamInSubject?.id,
                    mode: 'all',
                  })
                }
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 text-xs font-bold text-white hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileDown className="h-4 w-4" />
                Ekspor Semua Jawaban Siswa (PDF)
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-3.5 py-3">No</th>
                  <th className="px-3.5 py-3">Nama Siswa</th>
                  <th className="px-3.5 py-3">NIS/NISN</th>
                  <th className="px-3.5 py-3">Kelas</th>
                  <th className="px-3.5 py-3">Nama Ujian</th>
                  <th className="px-3.5 py-3 text-right">Benar</th>
                  <th className="px-3.5 py-3 text-right">Salah</th>
                  <th className="px-3.5 py-3 text-right">Kosong</th>
                  <th className="px-3.5 py-3 text-right">Nilai Akhir</th>
                  <th className="px-3.5 py-3">Status</th>
                  <th className="px-3.5 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSubjectSubmissions.map((sub, idx) => {
                  const counts = computeSubmissionCounts(sub);
                  return (
                    <tr key={sub.id} className="hover:bg-slate-50">
                      <td className="px-3.5 py-3 text-xs text-slate-500 tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="px-3.5 py-3 font-semibold text-slate-900">
                        {sub.studentName}
                      </td>
                      <td className="px-3.5 py-3 text-xs text-slate-600 tabular-nums">
                        {sub.nis}
                      </td>
                      <td className="px-3.5 py-3 text-xs text-slate-700">{sub.className}</td>
                      <td className="px-3.5 py-3 text-xs text-slate-700">
                        {sub.examTitle || '-'}
                      </td>
                      <td className="px-3.5 py-3 text-right text-xs font-bold text-emerald-700 tabular-nums">
                        {counts.correctCount}
                      </td>
                      <td className="px-3.5 py-3 text-right text-xs font-bold text-rose-700 tabular-nums">
                        {counts.wrongCount}
                      </td>
                      <td className="px-3.5 py-3 text-right text-xs font-semibold text-slate-500 tabular-nums">
                        {counts.unansweredCount}
                      </td>
                      <td className="px-3.5 py-3 text-right text-xs font-extrabold text-blue-800 tabular-nums whitespace-nowrap">
                        {sub.percentage}% ({sub.totalScore}/{sub.maxScore})
                      </td>
                      <td className="px-3.5 py-3 text-xs whitespace-nowrap">
                        {sub.status === 'needs_review' ? (
                          <span className="font-semibold text-amber-700">
                            Perlu Koreksi Essay
                          </span>
                        ) : (
                          <span className="font-semibold text-emerald-700">Selesai Dinilai</span>
                        )}
                      </td>
                      <td className="px-3.5 py-3 text-right">
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenSubmissionDetail(sub)}
                            className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-blue-50 px-3 text-xs font-bold text-blue-700 hover:bg-blue-100 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Lihat Detail
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onOpenPdfExport({
                                subject: activeSubject,
                                examId: sub.examId,
                                submissionId: sub.id,
                                mode: 'single',
                              })
                            }
                            className="inline-flex min-h-[32px] items-center justify-center rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                            title="Ekspor PDF Siswa Ini"
                          >
                            <FileDown className="h-3.5 w-3.5 text-blue-700" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredSubjectSubmissions.length === 0 && (
                  <tr>
                    <td colSpan={11} className="px-4 py-8 text-center text-xs text-slate-500">
                      Belum ada hasil ujian siswa untuk mata pelajaran {activeSubject} sesuai
                      filter yang dipilih.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
