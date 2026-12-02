import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Eye, Printer, X } from 'lucide-react';
import { SEMESTER_OPTIONS, SUBJECT_NAMES, normalizeSubjectName } from '../constants/subjects.ts';
import type { Exam, Question, SchoolProfile, Submission } from '../types.ts';
import {
  generateStudentAnswersPdfReport,
  type GeneratedPdfResult,
} from '../utils/pdfReportExporter.ts';
import { sortSubmissionsAlphabetically } from '../utils/submissionStats.ts';

interface PdfExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  schoolProfile: SchoolProfile;
  exams: Exam[];
  questionsMap: Record<string, Question[]>;
  submissions: Submission[];
  initialSubject?: string;
  initialExamId?: string;
  initialSubmissionId?: string;
  initialMode?: 'single' | 'all';
  allowedSubjects?: string[];
  token: string | null;
  teacherSignerName?: string;
}

export const PdfExportModal: React.FC<PdfExportModalProps> = ({
  isOpen,
  onClose,
  schoolProfile,
  exams,
  questionsMap,
  submissions,
  initialSubject,
  initialExamId,
  initialSubmissionId,
  initialMode = 'all',
  allowedSubjects,
  token,
  teacherSignerName,
}) => {
  const subjectChoices =
    allowedSubjects && allowedSubjects.length > 0 ? allowedSubjects : SUBJECT_NAMES;

  const [subject, setSubject] = useState<string>(
    normalizeSubjectName(initialSubject || exams[0]?.subject || subjectChoices[0])
  );
  const [examId, setExamId] = useState<string>(initialExamId || '');
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [semester, setSemester] = useState<string>('Ganjil');
  const [academicYear, setAcademicYear] = useState<string>('2026/2027');
  const [mode, setMode] = useState<'single' | 'all'>(initialMode);
  const [selectedSubmissionId, setSelectedSubmissionId] = useState<string>(
    initialSubmissionId || ''
  );

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [previewPdf, setPreviewPdf] = useState<GeneratedPdfResult | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const subjectExams = useMemo(
    () => exams.filter((e) => normalizeSubjectName(e.subject) === normalizeSubjectName(subject)),
    [exams, subject]
  );

  const activeExam = useMemo(
    () => subjectExams.find((e) => e.id === examId) || subjectExams[0],
    [subjectExams, examId]
  );

  useEffect(() => {
    if (!isOpen) return;
    if (initialSubject) {
      setSubject(normalizeSubjectName(initialSubject));
    }
    if (initialExamId) {
      setExamId(initialExamId);
    }
    if (initialSubmissionId) {
      setSelectedSubmissionId(initialSubmissionId);
      setMode('single');
    } else {
      setMode(initialMode);
    }
  }, [isOpen, initialSubject, initialExamId, initialSubmissionId, initialMode]);

  useEffect(() => {
    if (activeExam) {
      if (activeExam.id !== examId) setExamId(activeExam.id);
      if (activeExam.semester) setSemester(activeExam.semester);
      if (activeExam.academicYear) setAcademicYear(activeExam.academicYear);
    }
  }, [activeExam, examId]);

  useEffect(() => {
    return () => {
      if (previewPdf?.blobUrl) {
        URL.revokeObjectURL(previewPdf.blobUrl);
      }
    };
  }, [previewPdf]);

  const examSubmissions = useMemo(() => {
    if (!activeExam) return [];
    return sortSubmissionsAlphabetically(
      submissions.filter((s) => s.examId === activeExam.id)
    );
  }, [submissions, activeExam]);

  const classOptions = useMemo(() => {
    const set = new Set<string>();
    examSubmissions.forEach((s) => {
      if (s.className?.trim()) set.add(s.className.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [examSubmissions]);

  const filteredSubmissions = useMemo(() => {
    let list = examSubmissions;
    if (classFilter !== 'ALL') {
      list = list.filter((s) => s.className.trim() === classFilter);
    }
    return sortSubmissionsAlphabetically(list);
  }, [examSubmissions, classFilter]);

  useEffect(() => {
    if (mode === 'single' && filteredSubmissions.length > 0) {
      if (!filteredSubmissions.some((s) => s.id === selectedSubmissionId)) {
        setSelectedSubmissionId(filteredSubmissions[0].id);
      }
    }
  }, [mode, filteredSubmissions, selectedSubmissionId]);

  if (!isOpen) return null;

  const buildPdf = async (): Promise<GeneratedPdfResult | null> => {
    setErrorMsg(null);
    if (!activeExam) {
      setErrorMsg('Pilih ujian terlebih dahulu.');
      return null;
    }

    setBusy(true);
    try {
      let reportProfile = schoolProfile;
      let reportExam = activeExam;
      let reportQuestions = questionsMap[activeExam.id] || [];
      let reportSubmissions = filteredSubmissions;

      if (mode === 'single') {
        const picked = filteredSubmissions.find((s) => s.id === selectedSubmissionId);
        if (!picked) {
          setErrorMsg('Pilih siswa yang ingin diekspor ke PDF.');
          return null;
        }
        reportSubmissions = [picked];
      }

      // Ambil data terstruktur & kunci lengkap terbaru dari server jika online
      if (token && navigator.onLine && !activeExam.id.startsWith('local-exam-')) {
        try {
          const qs = new URLSearchParams();
          if (classFilter !== 'ALL') qs.set('className', classFilter);
          if (mode === 'single' && selectedSubmissionId) {
            qs.set('submissionId', selectedSubmissionId);
          }
          const res = await fetch(
            `/api/admin/exams/${encodeURIComponent(activeExam.id)}/pdf-report?${qs.toString()}`,
            { headers: { Authorization: `Bearer ${token}` } }
          );
          if (res.ok) {
            const serverData = (await res.json()) as {
              schoolProfile?: SchoolProfile;
              exam?: Exam;
              questions?: Question[];
              submissions?: Submission[];
            };
            if (serverData.schoolProfile) reportProfile = serverData.schoolProfile;
            if (serverData.exam) reportExam = serverData.exam;
            if (Array.isArray(serverData.questions)) reportQuestions = serverData.questions;
            if (Array.isArray(serverData.submissions) && serverData.submissions.length > 0) {
              reportSubmissions = serverData.submissions;
            }
          }
        } catch {
          // Fallback menggunakan cache lokal yang sudah termuat
        }
      }

      if (reportSubmissions.length === 0) {
        setErrorMsg('Belum ada jawaban siswa yang sesuai dengan filter pilihan.');
        return null;
      }

      const result = await generateStudentAnswersPdfReport({
        schoolProfile: reportProfile,
        exam: reportExam,
        questions: reportQuestions,
        submissions: reportSubmissions,
        semesterOverride: semester,
        academicYearOverride: academicYear,
        classFilterLabel: classFilter,
        teacherSignerName,
      });

      if (previewPdf?.blobUrl) {
        URL.revokeObjectURL(previewPdf.blobUrl);
      }
      setPreviewPdf(result);
      return result;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat laporan PDF.');
      return null;
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async () => {
    await buildPdf();
  };

  const handleDownload = async () => {
    const res = previewPdf || (await buildPdf());
    if (!res) return;
    const a = document.createElement('a');
    a.href = res.blobUrl;
    a.download = res.filename;
    a.click();
  };

  const handlePrint = async () => {
    const res = previewPdf || (await buildPdf());
    if (!res) return;
    setTimeout(() => {
      if (iframeRef.current?.contentWindow) {
        iframeRef.current.contentWindow.focus();
        iframeRef.current.contentWindow.print();
      }
    }, 350);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h3 className="text-lg font-bold text-slate-900">
              Ekspor PDF Jawaban Siswa (A4 Portrait)
            </h3>
            <p className="text-xs text-slate-500">
              Laporan seluruh siswa otomatis diurutkan alfabetis A–Z berdasarkan nama siswa.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal ekspor PDF"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Filter Ekspor */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Mata Pelajaran
              </label>
              <select
                value={subject}
                onChange={(e) => {
                  setSubject(e.target.value);
                  setExamId('');
                  setClassFilter('ALL');
                  setPreviewPdf(null);
                }}
                className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium"
              >
                {subjectChoices.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Nama Ujian</label>
              <select
                value={activeExam?.id || ''}
                onChange={(e) => {
                  setExamId(e.target.value);
                  setClassFilter('ALL');
                  setPreviewPdf(null);
                }}
                className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium"
              >
                {subjectExams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.title} ({ex.gradeLevel})
                  </option>
                ))}
                {subjectExams.length === 0 && <option value="">Belum ada ujian pada mapel ini</option>}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Kelas</label>
              <select
                value={classFilter}
                onChange={(e) => {
                  setClassFilter(e.target.value);
                  setPreviewPdf(null);
                }}
                className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium"
              >
                <option value="ALL">Semua Kelas ({examSubmissions.length} siswa)</option>
                {classOptions.map((cls) => (
                  <option key={cls} value={cls}>
                    {cls}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Semester</label>
              <select
                value={semester}
                onChange={(e) => {
                  setSemester(e.target.value);
                  setPreviewPdf(null);
                }}
                className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium"
              >
                {SEMESTER_OPTIONS.map((sem) => (
                  <option key={sem} value={sem}>
                    {sem}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Tahun Ajaran
              </label>
              <input
                type="text"
                value={academicYear}
                onChange={(e) => {
                  setAcademicYear(e.target.value);
                  setPreviewPdf(null);
                }}
                className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium tabular-nums"
              />
            </div>

            <div className="sm:col-span-3 grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Mode Ekspor
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('single');
                      setPreviewPdf(null);
                    }}
                    className={`min-h-[40px] rounded-xl border px-3 text-xs font-semibold cursor-pointer ${
                      mode === 'single'
                        ? 'border-blue-600 bg-blue-50 text-blue-800'
                        : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    Per Siswa (1 Siswa)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('all');
                      setPreviewPdf(null);
                    }}
                    className={`min-h-[40px] rounded-xl border px-3 text-xs font-semibold cursor-pointer ${
                      mode === 'all'
                        ? 'border-blue-600 bg-blue-50 text-blue-800'
                        : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    Seluruh Siswa ({filteredSubmissions.length})
                  </button>
                </div>
              </div>

              {mode === 'single' && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Pilih Siswa (Urut A–Z)
                  </label>
                  <select
                    value={selectedSubmissionId}
                    onChange={(e) => {
                      setSelectedSubmissionId(e.target.value);
                      setPreviewPdf(null);
                    }}
                    className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium"
                  >
                    {filteredSubmissions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.studentName} ({s.className} · NIS {s.nis})
                      </option>
                    ))}
                    {filteredSubmissions.length === 0 && (
                      <option value="">Tidak ada siswa pada filter ini</option>
                    )}
                  </select>
                </div>
              )}
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
              {errorMsg}
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-600 tabular-nums">
              {previewPdf
                ? `Siap dicetak: ${previewPdf.studentCount} siswa · ${previewPdf.pageCount} halaman A4`
                : `Siap mengekspor ${mode === 'single' ? (filteredSubmissions.length > 0 ? 1 : 0) : filteredSubmissions.length} siswa (A–Z)`}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handlePreview()}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Eye className="h-4 w-4 text-blue-700" />
                {busy ? 'Menyiapkan...' : 'Pratinjau PDF'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDownload()}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-blue-700 px-4 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="h-4 w-4" />
                Unduh PDF
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handlePrint()}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Printer className="h-4 w-4" />
                Cetak
              </button>
            </div>
          </div>

          {/* Embedded PDF Preview Iframe */}
          {previewPdf && (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
              <iframe
                ref={iframeRef}
                title="Pratinjau Laporan PDF Jawaban Siswa"
                src={previewPdf.blobUrl}
                className="h-[440px] w-full"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
