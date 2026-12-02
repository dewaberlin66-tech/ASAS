import React, { useState } from 'react';
import { X } from 'lucide-react';
import {
  EXAM_STATUS_OPTIONS,
  EXAM_TYPE_OPTIONS,
  SEMESTER_OPTIONS,
  SUBJECT_NAMES,
  normalizeSubjectName,
} from '../constants/subjects.ts';
import type { Exam, ExamStatus } from '../types.ts';

interface ExamFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (payload: Omit<Exam, 'id' | 'createdAt' | 'questionCount' | 'syncPending'>, editingId?: string) => Promise<void>;
  editingExam: Exam | null;
  defaultSubject?: string;
  lockSubject?: boolean;
  allowedSubjects?: string[];
}

export const ExamFormModal: React.FC<ExamFormModalProps> = ({
  isOpen,
  onClose,
  onSave,
  editingExam,
  defaultSubject = 'IPA',
  lockSubject = false,
  allowedSubjects,
}) => {
  const initialSubject = normalizeSubjectName(
    editingExam?.subject || defaultSubject || SUBJECT_NAMES[0]
  );

  const [title, setTitle] = useState(editingExam?.title ?? '');
  const [subject, setSubject] = useState(initialSubject);
  const [gradeLevel, setGradeLevel] = useState(editingExam?.gradeLevel ?? 'SMP Kelas 8');
  const [semester, setSemester] = useState(editingExam?.semester ?? 'Ganjil');
  const [academicYear, setAcademicYear] = useState(editingExam?.academicYear ?? '2026/2027');
  const [examType, setExamType] = useState(editingExam?.examType ?? 'PAS');
  const [examDate, setExamDate] = useState(
    editingExam?.examDate ?? new Date().toISOString().slice(0, 10)
  );
  const [startTime, setStartTime] = useState(editingExam?.startTime ?? '08:00');
  const [endTime, setEndTime] = useState(editingExam?.endTime ?? '09:00');
  const [durationMinutes, setDurationMinutes] = useState(editingExam?.durationMinutes ?? 60);
  const [instructions, setInstructions] = useState(
    editingExam?.instructions ??
      'Bacalah setiap soal dengan teliti dan kerjakan secara mandiri sebelum batas waktu berakhir.'
  );
  const [status, setStatus] = useState<ExamStatus>(
    editingExam?.status ?? (editingExam?.isActive === false ? 'Draft' : 'Aktif')
  );
  const [shuffleQuestions, setShuffleQuestions] = useState(editingExam?.shuffleQuestions ?? false);
  const [shuffleOptions, setShuffleOptions] = useState(editingExam?.shuffleOptions ?? false);
  const [showResultToStudent, setShowResultToStudent] = useState(
    editingExam?.showResultToStudent ?? true
  );
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const subjectChoices =
    allowedSubjects && allowedSubjects.length > 0 ? allowedSubjects : SUBJECT_NAMES;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!title.trim()) {
      setErrorMsg('Nama atau judul ujian wajib diisi.');
      return;
    }
    if (!subject.trim()) {
      setErrorMsg('Mata pelajaran wajib dipilih.');
      return;
    }

    setSaving(true);
    try {
      await onSave(
        {
          title: title.trim(),
          subject: normalizeSubjectName(subject),
          gradeLevel: gradeLevel.trim() || 'SMP Kelas 8',
          semester: semester.trim() || 'Ganjil',
          academicYear: academicYear.trim() || '2026/2027',
          examType: examType.trim() || 'PAS',
          examDate: examDate.trim(),
          startTime: startTime.trim(),
          endTime: endTime.trim(),
          durationMinutes: Math.max(5, Math.min(300, Number(durationMinutes) || 60)),
          instructions: instructions.trim(),
          status,
          isActive: status === 'Aktif',
          shuffleQuestions,
          shuffleOptions,
          showResultToStudent,
        },
        editingExam?.id
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan data ujian.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4">
          <div>
            <h3 className="text-lg font-bold text-slate-900">
              {editingExam ? 'Edit Ujian' : 'Buat Ujian Baru'}
            </h3>
            <p className="text-xs text-slate-500">
              Paket Mata Pelajaran: <span className="font-semibold text-slate-800">{subject}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup form ujian"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
              {errorMsg}
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Nama / Judul Ujian
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={`Contoh: Penilaian Akhir Semester ${subject}`}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Mata Pelajaran
              </label>
              <select
                value={subject}
                disabled={lockSubject}
                onChange={(e) => setSubject(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm focus:border-blue-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-700"
              >
                {subjectChoices.map((subj) => (
                  <option key={subj} value={subj}>
                    {subj}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Kelas / Jenjang
              </label>
              <input
                type="text"
                value={gradeLevel}
                onChange={(e) => setGradeLevel(e.target.value)}
                placeholder="Contoh: SMP Kelas 8 / VII A"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Semester</label>
              <select
                value={semester}
                onChange={(e) => setSemester(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm focus:border-blue-600 focus:outline-none"
              >
                {SEMESTER_OPTIONS.map((sem) => (
                  <option key={sem} value={sem}>
                    {sem}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Tahun Ajaran</label>
              <input
                type="text"
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value)}
                placeholder="2026/2027"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 text-sm tabular-nums focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Jenis Ujian</label>
              <select
                value={examType}
                onChange={(e) => setExamType(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm focus:border-blue-600 focus:outline-none"
              >
                {EXAM_TYPE_OPTIONS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Tanggal Pelaksanaan
              </label>
              <input
                type="date"
                value={examDate}
                onChange={(e) => setExamDate(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm tabular-nums focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Waktu Mulai</label>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm tabular-nums focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Waktu Selesai</label>
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm tabular-nums focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Durasi Pengerjaan (Menit)
              </label>
              <input
                type="number"
                min={5}
                max={300}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 text-sm tabular-nums focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Status Ujian</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ExamStatus)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold focus:border-blue-600 focus:outline-none"
              >
                {EXAM_STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    {st === 'Aktif' ? 'Aktif (Siswa Dapat Mengerjakan)' : st}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Petunjuk Pengerjaan
            </label>
            <textarea
              rows={2}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Tuliskan petunjuk pengerjaan untuk siswa..."
              className="w-full rounded-xl border border-slate-300 p-3 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={shuffleQuestions}
                onChange={(e) => setShuffleQuestions(e.target.checked)}
              />
              Acak urutan soal setiap peserta
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={shuffleOptions}
                onChange={(e) => setShuffleOptions(e.target.checked)}
              />
              Acak urutan pilihan jawaban
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={showResultToStudent}
                onChange={(e) => setShowResultToStudent(e.target.checked)}
              />
              Tampilkan nilai langsung setelah ujian selesai
            </label>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] rounded-xl border border-slate-300 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] rounded-xl bg-blue-700 px-5 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Menyimpan...' : 'Simpan Ujian'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
