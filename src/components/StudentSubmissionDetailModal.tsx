import React, { useState } from 'react';
import { FileDown, Save, X } from 'lucide-react';
import type { Exam, Question, Submission } from '../types.ts';
import {
  classifySubmissionItem,
  computeSubmissionCounts,
  formatCorrectKeyText,
  formatElapsedSeconds,
  formatStudentAnswerText,
} from '../utils/submissionStats.ts';

interface StudentSubmissionDetailModalProps {
  submission: Submission | null;
  exam?: Exam;
  questions: Question[];
  onClose: () => void;
  onSaveManualGrades: (
    submission: Submission,
    manualGrades: Record<string, { points: number; note: string }>
  ) => Promise<void>;
  onExportSinglePdf: (submission: Submission) => void;
}

export const StudentSubmissionDetailModal: React.FC<StudentSubmissionDetailModalProps> = ({
  submission,
  exam,
  questions,
  onClose,
  onSaveManualGrades,
  onExportSinglePdf,
}) => {
  const [manualGrades, setManualGrades] = useState<
    Record<string, { points: number; note: string }>
  >(() => {
    const init: Record<string, { points: number; note: string }> = {};
    if (submission) {
      submission.questionBreakdown.forEach((b) => {
        if (b.type === 'essay' || b.needsManualReview || b.manualPoints !== null) {
          init[b.questionId] = {
            points: b.manualPoints ?? b.autoPoints ?? 0,
            note: b.teacherNote || '',
          };
        }
      });
    }
    return init;
  });
  const [saving, setSaving] = useState(false);

  if (!submission) return null;

  const questionMap = new Map<string, Question>();
  for (const q of questions) {
    questionMap.set(q.id, q);
    if (q.clientId) questionMap.set(q.clientId, q);
  }

  const orderedBreakdown = [...submission.questionBreakdown].sort((a, b) => {
    const qa = questionMap.get(a.questionId);
    const qb = questionMap.get(b.questionId);
    return (qa?.orderIndex ?? 0) - (qb?.orderIndex ?? 0);
  });

  const counts = computeSubmissionCounts(submission);
  const submittedDate = new Date(submission.submittedAt).toLocaleString('id-ID', {
    dateStyle: 'long',
    timeStyle: 'short',
  });

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveManualGrades(submission, manualGrades);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Sticky Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-6 py-4">
          <div>
            <h3 className="text-lg font-bold text-slate-900">
              Detail Jawaban Siswa: {submission.studentName}
            </h3>
            <p className="text-xs text-slate-600">
              NIS/NISN: {submission.nis} · Kelas: {submission.className} ·{' '}
              {exam?.subject || submission.examSubject || submission.subject}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onExportSinglePdf(submission)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileDown className="h-4 w-4 text-blue-700" />
              Ekspor PDF Siswa
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup detail jawaban"
              className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Ringkasan Identitas & Skor */}
          <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-4">
            <div>
              <div className="text-slate-500">Nama Ujian</div>
              <div className="mt-0.5 font-semibold text-slate-900">
                {exam?.title || submission.examTitle || '-'}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Tanggal &amp; Waktu Selesai</div>
              <div className="mt-0.5 font-semibold text-slate-900">{submittedDate}</div>
            </div>
            <div>
              <div className="text-slate-500">Waktu Pengerjaan</div>
              <div className="mt-0.5 font-semibold text-slate-900 tabular-nums">
                {formatElapsedSeconds(submission.elapsedSeconds)}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Nilai Akhir</div>
              <div className="mt-0.5 text-sm font-extrabold text-blue-700 tabular-nums">
                {submission.percentage}% ({submission.totalScore}/{submission.maxScore})
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs font-semibold">
            <span className="text-emerald-700 tabular-nums">
              Benar: {counts.correctCount} soal
            </span>
            <span className="text-slate-300">·</span>
            <span className="text-rose-700 tabular-nums">
              Salah: {counts.wrongCount} soal
            </span>
            <span className="text-slate-300">·</span>
            <span className="text-slate-600 tabular-nums">
              Tidak Dijawab: {counts.unansweredCount} soal
            </span>
            {counts.pendingCount > 0 && (
              <>
                <span className="text-slate-300">·</span>
                <span className="text-amber-700 tabular-nums">
                  Perlu Koreksi Essay: {counts.pendingCount} soal
                </span>
              </>
            )}
          </div>

          {/* Daftar Soal & Jawaban */}
          <div className="space-y-4">
            {orderedBreakdown.map((item, idx) => {
              const q = questionMap.get(item.questionId);
              const { outcome, label } = classifySubmissionItem(item);

              const containerTone =
                outcome === 'correct'
                  ? 'border-emerald-200 bg-emerald-50/40'
                  : outcome === 'wrong'
                    ? 'border-rose-200 bg-rose-50/40'
                    : outcome === 'pending'
                      ? 'border-amber-200 bg-amber-50/40'
                      : 'border-slate-200 bg-slate-50/60';

              const statusColor =
                outcome === 'correct'
                  ? 'text-emerald-700'
                  : outcome === 'wrong'
                    ? 'text-rose-700'
                    : outcome === 'pending'
                      ? 'text-amber-700'
                      : 'text-slate-600';

              const isEditableManual =
                item.type === 'essay' || item.needsManualReview || item.manualPoints !== null;

              return (
                <div
                  key={item.questionId}
                  className={`rounded-xl border p-4 space-y-3 ${containerTone}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="font-semibold text-slate-700">
                      Soal {idx + 1} · {item.type.toUpperCase()} ·{' '}
                      <span className={statusColor}>{label}</span>
                    </div>
                    <div className="font-bold text-slate-900 tabular-nums">
                      Skor: {item.finalPoints} / {item.maxPoints}
                    </div>
                  </div>

                  <p className="text-sm font-medium text-slate-900 whitespace-pre-wrap">
                    {item.prompt}
                  </p>

                  {/* Opsi Pilihan Ganda A-E */}
                  {(item.type === 'pg' || item.type === 'pg_kompleks') && q?.options && (
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {q.options.map((opt) => {
                        const studentPicked =
                          item.type === 'pg'
                            ? item.answer === opt.id
                            : Array.isArray(item.answer) && item.answer.includes(opt.id);
                        const isKey =
                          item.type === 'pg'
                            ? q.correctAnswer === opt.id
                            : Array.isArray(q.correctAnswers) && q.correctAnswers.includes(opt.id);

                        let optClass = 'border-slate-200 bg-white text-slate-700';
                        if (isKey && studentPicked) {
                          optClass = 'border-emerald-500 bg-emerald-50 text-emerald-900 font-semibold';
                        } else if (isKey) {
                          optClass = 'border-emerald-400 bg-white text-emerald-800 font-semibold';
                        } else if (studentPicked) {
                          optClass = 'border-rose-400 bg-rose-50 text-rose-900 font-semibold';
                        }

                        return (
                          <div
                            key={opt.id}
                            className={`rounded-lg border px-3 py-2 text-xs ${optClass}`}
                          >
                            <span className="font-bold">{opt.label}.</span> {opt.text}
                            {studentPicked && (
                              <span className="ml-2 text-[11px] underline">
                                (Pilihan Siswa)
                              </span>
                            )}
                            {isKey && (
                              <span className="ml-2 text-[11px] text-emerald-700">
                                [Kunci]
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Jawaban Siswa & Kunci untuk non-Essay / Essay */}
                  {item.type === 'essay' ? (
                    <div className="space-y-3">
                      <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                        <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                          Jawaban Asli Siswa (Lengkap)
                        </div>
                        <div className="mt-1.5 text-sm leading-relaxed text-slate-900 whitespace-pre-wrap break-words">
                          {typeof item.answer === 'string' && item.answer.trim().length > 0
                            ? item.answer
                            : '(Siswa tidak menuliskan jawaban)'}
                        </div>
                      </div>

                      <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-3.5">
                        <div className="text-[11px] font-bold uppercase tracking-wide text-blue-900">
                          Kunci Jawaban / Pedoman Penilaian Guru
                        </div>
                        <div className="mt-1 text-xs leading-relaxed text-blue-950 whitespace-pre-wrap">
                          {q?.essayGuideline?.trim() || 'Belum ada pedoman tertulis untuk soal essay ini.'}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
                      <div className="rounded-lg border border-slate-200 bg-white p-3">
                        <div className="font-semibold text-slate-500">Jawaban Siswa</div>
                        <div className="mt-1 font-medium text-slate-900 whitespace-pre-line">
                          {formatStudentAnswerText(item, q)}
                        </div>
                      </div>
                      <div className="rounded-lg border border-slate-200 bg-white p-3">
                        <div className="font-semibold text-slate-500">Kunci Jawaban Benar</div>
                        <div className="mt-1 font-medium text-emerald-800 whitespace-pre-line">
                          {formatCorrectKeyText(item, q)}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Form Koreksi Nilai Manual (Essay / Isian Manual) */}
                  {isEditableManual && (
                    <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-4">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-700">
                          Nilai Guru (0–{item.maxPoints})
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={item.maxPoints}
                          step="0.5"
                          value={manualGrades[item.questionId]?.points ?? 0}
                          onChange={(e) =>
                            setManualGrades((prev) => ({
                              ...prev,
                              [item.questionId]: {
                                points: Number(e.target.value),
                                note: prev[item.questionId]?.note || '',
                              },
                            }))
                          }
                          className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm tabular-nums focus:border-blue-600 focus:outline-none"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="mb-1 block text-xs font-semibold text-slate-700">
                          Catatan / Komentar Guru
                        </label>
                        <input
                          type="text"
                          value={manualGrades[item.questionId]?.note || ''}
                          onChange={(e) =>
                            setManualGrades((prev) => ({
                              ...prev,
                              [item.questionId]: {
                                points: prev[item.questionId]?.points ?? 0,
                                note: e.target.value,
                              },
                            }))
                          }
                          placeholder="Tuliskan masukan atau catatan koreksi untuk siswa..."
                          className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm focus:border-blue-600 focus:outline-none"
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-white px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] rounded-xl border border-slate-300 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Tutup
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-blue-700 px-5 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Menyimpan...' : 'Simpan Nilai Koreksi'}
          </button>
        </div>
      </div>
    </div>
  );
};
