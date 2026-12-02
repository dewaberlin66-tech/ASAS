import React, { useEffect, useState } from 'react';
import { Image as ImageIcon, Plus, Trash2, Upload, X } from 'lucide-react';
import { SUBJECT_NAMES, normalizeSubjectName } from '../constants/subjects.ts';
import type {
  MatchingPair,
  Question,
  QuestionOption,
  QuestionType,
  ScoringMode,
  TrueFalseStatement,
} from '../types.ts';
import {
  fileToCompressedDataUrl,
  isLikelyNetworkFailure,
} from '../utils/offlineAdminStore.ts';

interface QuestionEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (payload: Record<string, unknown>, editingId?: string) => Promise<void>;
  initialQuestion?: Question | null;
  token: string | null;
  isBankMode?: boolean;
  defaultSubject?: string;
  defaultGradeLevel?: string;
  allowedSubjects?: string[];
  lockSubject?: boolean;
}

const QUESTION_TYPE_LABELS: { value: QuestionType; label: string }[] = [
  { value: 'pg', label: 'A. Pilihan Ganda Biasa (A–E)' },
  { value: 'pg_kompleks', label: 'B. Pilihan Ganda Kompleks' },
  { value: 'benar_salah', label: 'C1. Benar - Salah' },
  { value: 'menjodohkan', label: 'C2. Menjodohkan' },
  { value: 'isian', label: 'D. Isian Singkat' },
  { value: 'essay', label: 'E. Essay / Uraian' },
];

const DEFAULT_FIVE_OPTIONS: QuestionOption[] = [
  { id: 'A', label: 'A', text: '' },
  { id: 'B', label: 'B', text: '' },
  { id: 'C', label: 'C', text: '' },
  { id: 'D', label: 'D', text: '' },
  { id: 'E', label: 'E', text: '' },
];

export const QuestionEditorModal: React.FC<QuestionEditorModalProps> = ({
  isOpen,
  onClose,
  onSave,
  initialQuestion,
  token,
  isBankMode = false,
  defaultSubject = 'IPA',
  defaultGradeLevel = 'SMP Kelas 8',
  allowedSubjects,
  lockSubject = false,
}) => {
  const draftKey = `asas_q_draft_${isBankMode ? 'bank' : 'exam'}_${normalizeSubjectName(defaultSubject)}`;
  const isNew = !initialQuestion;

  const [type, setType] = useState<QuestionType>(initialQuestion?.type ?? 'pg');
  const [prompt, setPrompt] = useState(initialQuestion?.prompt ?? '');
  const [imageUrl, setImageUrl] = useState<string>(initialQuestion?.imageUrl ?? '');
  const [points, setPoints] = useState<number>(initialQuestion?.points ?? 10);
  const [scoringMode, setScoringMode] = useState<ScoringMode>(
    initialQuestion?.scoringMode ?? 'partial'
  );
  const [subject, setSubject] = useState(
    normalizeSubjectName(initialQuestion?.subjectTag ?? defaultSubject) || 'IPA'
  );
  const [gradeLevel, setGradeLevel] = useState(
    initialQuestion?.gradeLevel ?? defaultGradeLevel
  );
  const [alsoSaveToBank, setAlsoSaveToBank] = useState(false);

  const [options, setOptions] = useState<QuestionOption[]>(
    initialQuestion?.options?.length
      ? initialQuestion.options
      : DEFAULT_FIVE_OPTIONS.map((o) => ({ ...o }))
  );
  const [correctAnswer, setCorrectAnswer] = useState<string>(
    initialQuestion?.correctAnswer ?? 'A'
  );
  const [correctAnswers, setCorrectAnswers] = useState<string[]>(
    initialQuestion?.correctAnswers ?? ['A']
  );

  const [statements, setStatements] = useState<TrueFalseStatement[]>(
    initialQuestion?.statements?.length
      ? initialQuestion.statements
      : [
          { id: 'st-1', text: '', correct: true },
          { id: 'st-2', text: '', correct: false },
        ]
  );

  const [pairs, setPairs] = useState<MatchingPair[]>(
    initialQuestion?.pairs?.length
      ? initialQuestion.pairs
      : [
          { id: 'p-1', left: '', right: '' },
          { id: 'p-2', left: '', right: '' },
        ]
  );

  const [acceptableAnswersRaw, setAcceptableAnswersRaw] = useState<string>(
    (initialQuestion?.acceptableAnswers ?? []).join(', ')
  );
  const [essayGuideline, setEssayGuideline] = useState<string>(
    initialQuestion?.essayGuideline ?? ''
  );
  const [manualOnly, setManualOnly] = useState<boolean>(
    initialQuestion?.manualOnly ?? false
  );

  const [uploadingImage, setUploadingImage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);
  const [lastAutoSavedAt, setLastAutoSavedAt] = useState<string | null>(null);

  // Pulihkan draf otomatis jika membuat soal baru dan sebelumnya belum sempat klik simpan
  useEffect(() => {
    if (!isOpen || !isNew) return;
    try {
      const raw = localStorage.getItem(draftKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as {
        type?: QuestionType;
        prompt?: string;
        points?: number;
        options?: QuestionOption[];
        correctAnswer?: string;
        essayGuideline?: string;
        acceptableAnswersRaw?: string;
      };
      if (parsed.prompt && parsed.prompt.trim()) {
        if (parsed.type) setType(parsed.type);
        setPrompt(parsed.prompt);
        if (typeof parsed.points === 'number') setPoints(parsed.points);
        if (Array.isArray(parsed.options) && parsed.options.length > 0) setOptions(parsed.options);
        if (parsed.correctAnswer) setCorrectAnswer(parsed.correctAnswer);
        if (typeof parsed.essayGuideline === 'string') setEssayGuideline(parsed.essayGuideline);
        if (typeof parsed.acceptableAnswersRaw === 'string') {
          setAcceptableAnswersRaw(parsed.acceptableAnswersRaw);
        }
        setDraftRestored(true);
      }
    } catch {
      // Abaikan jika localStorage gagal dibaca
    }
  }, [isOpen, isNew, draftKey]);

  // Simpan draf otomatis setiap kali guru mengetik soal baru
  useEffect(() => {
    if (!isOpen || !isNew || !prompt.trim()) return;
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(
          draftKey,
          JSON.stringify({
            type,
            prompt,
            points,
            options,
            correctAnswer,
            essayGuideline,
            acceptableAnswersRaw,
          })
        );
        setLastAutoSavedAt(new Date().toLocaleTimeString('id-ID'));
      } catch {
        // Abaikan kuota penuh
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [isOpen, isNew, draftKey, type, prompt, points, options, correctAnswer, essayGuideline, acceptableAnswersRaw]);

  if (!isOpen) return null;

  const subjectChoices =
    allowedSubjects && allowedSubjects.length > 0 ? allowedSubjects : SUBJECT_NAMES;

  const handleImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setUploadingImage(true);
    try {
      const dataUrl = await fileToCompressedDataUrl(file);
      if (token && navigator.onLine) {
        try {
          const res = await fetch('/api/admin/upload-image', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ dataUrl }),
          });
          if (res.ok) {
            const data = (await res.json()) as { imageUrl: string };
            setImageUrl(data.imageUrl);
            return;
          }
        } catch (err) {
          if (!isLikelyNetworkFailure(err)) throw err;
        }
      }
      // Mode offline: simpan langsung gambar terkompresi agar tetap tampil & ikut tersinkron nanti
      setImageUrl(dataUrl);
    } catch {
      setErrorMsg('Gagal memproses gambar. Pastikan file berupa PNG/JPG/WEBP.');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleAddOption = () => {
    const nextLetter = String.fromCharCode(65 + options.length);
    setOptions([...options, { id: nextLetter, label: nextLetter, text: '' }]);
  };

  const clearDraft = () => {
    try {
      localStorage.removeItem(draftKey);
    } catch {
      // Abaikan
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!prompt.trim()) {
      setErrorMsg('Teks pertanyaan wajib diisi.');
      return;
    }

    const payload: Record<string, unknown> = {
      type,
      prompt: prompt.trim(),
      imageUrl: imageUrl.trim() || null,
      points: Math.max(1, Number(points) || 10),
      scoringMode,
    };

    if (isBankMode) {
      payload.subject = normalizeSubjectName(subject.trim() || defaultSubject);
      payload.gradeLevel = gradeLevel.trim() || 'SMP';
    } else if (alsoSaveToBank && !initialQuestion) {
      payload.alsoSaveToBank = true;
      payload.subjectTag = normalizeSubjectName(subject.trim() || defaultSubject);
      payload.gradeLevel = gradeLevel.trim();
    }

    if (type === 'pg') {
      const cleanOpts = options.filter((o) => o.text.trim());
      if (cleanOpts.length < 2) {
        setErrorMsg('Isi minimal 2 pilihan jawaban.');
        return;
      }
      if (!cleanOpts.some((o) => o.id === correctAnswer)) {
        setErrorMsg('Pilih salah satu opsi yang terisi sebagai kunci jawaban.');
        return;
      }
      payload.options = cleanOpts;
      payload.correctAnswer = correctAnswer;
    } else if (type === 'pg_kompleks') {
      const cleanOpts = options.filter((o) => o.text.trim());
      if (cleanOpts.length < 2) {
        setErrorMsg('Isi minimal 2 pilihan jawaban.');
        return;
      }
      const validChecked = correctAnswers.filter((ans) => cleanOpts.some((o) => o.id === ans));
      if (validChecked.length === 0) {
        setErrorMsg('Pilih minimal 1 kunci jawaban benar untuk PG Kompleks.');
        return;
      }
      payload.options = cleanOpts;
      payload.correctAnswers = validChecked;
    } else if (type === 'benar_salah') {
      const cleanStmts = statements.filter((s) => s.text.trim());
      if (cleanStmts.length === 0) {
        setErrorMsg('Isi minimal 1 pernyataan Benar-Salah.');
        return;
      }
      payload.statements = cleanStmts;
    } else if (type === 'menjodohkan') {
      const cleanPairs = pairs.filter((p) => p.left.trim() && (p.right || '').trim());
      if (cleanPairs.length < 2) {
        setErrorMsg('Isi minimal 2 pasangan pernyataan dan jawaban.');
        return;
      }
      payload.pairs = cleanPairs;
    } else if (type === 'isian') {
      const variations = acceptableAnswersRaw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (!manualOnly && variations.length === 0) {
        setErrorMsg(
          'Masukkan minimal 1 kunci jawaban variasi (pisahkan dengan koma) atau aktifkan koreksi manual.'
        );
        return;
      }
      payload.acceptableAnswers = variations;
      payload.manualOnly = manualOnly;
    } else if (type === 'essay') {
      payload.manualOnly = true;
      payload.essayGuideline = essayGuideline.trim();
    }

    setSaving(true);
    try {
      await onSave(payload, initialQuestion?.id);
      clearDraft();
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan soal.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4">
          <div>
            <h3 className="text-lg font-bold text-slate-900">
              {initialQuestion ? 'Edit Soal' : isBankMode ? 'Tambah ke Bank Soal' : 'Tambah Soal Baru'}
            </h3>
            <p className="text-xs text-slate-500">
              Mendukung penyimpanan langsung meski jaringan internet offline
              {lastAutoSavedAt ? ` · Draf tersimpan otomatis (${lastAutoSavedAt})` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 p-6">
          {draftRestored && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs text-blue-900">
              <span>Draf soal yang belum disimpan sebelumnya telah dipulihkan otomatis.</span>
              <button
                type="button"
                onClick={() => {
                  clearDraft();
                  setPrompt('');
                  setEssayGuideline('');
                  setDraftRestored(false);
                }}
                className="font-bold text-blue-700 hover:underline cursor-pointer shrink-0"
              >
                Kosongkan Draf
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Jenis Soal
              </label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as QuestionType)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                {QUESTION_TYPE_LABELS.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Bobot Nilai / Poin
              </label>
              <input
                type="number"
                min={1}
                max={100}
                value={points}
                onChange={(e) => setPoints(Number(e.target.value))}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          {isBankMode && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Mata Pelajaran (Paket)
                </label>
                <select
                  value={subject}
                  disabled={lockSubject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                >
                  {subjectChoices.map((subj) => (
                    <option key={subj} value={subj}>
                      {subj}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Jenjang / Kelas
                </label>
                <input
                  type="text"
                  value={gradeLevel}
                  onChange={(e) => setGradeLevel(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Pertanyaan / Teks Soal
            </label>
            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Tuliskan isi pertanyaan dengan jelas..."
              className="w-full rounded-xl border border-slate-300 p-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          {/* Gambar Pendukung */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <ImageIcon className="h-4 w-4 text-blue-700" />
                Gambar Pendukung Soal (Opsional)
              </div>
              <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                <Upload className="h-3.5 w-3.5" />
                {uploadingImage ? 'Memproses...' : 'Unggah Gambar'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={handleImageFileChange}
                  className="hidden"
                />
              </label>
            </div>
            {imageUrl && (
              <div className="mt-3 flex items-start gap-3">
                <img
                  src={imageUrl}
                  alt="Pratinjau gambar soal"
                  referrerPolicy="no-referrer"
                  className="max-h-36 rounded-lg border border-slate-200 bg-white object-contain"
                />
                <button
                  type="button"
                  onClick={() => setImageUrl('')}
                  className="rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
                >
                  Hapus Gambar
                </button>
              </div>
            )}
          </div>

          {/* Mode Penilaian untuk PG Kompleks / BS / Menjodohkan */}
          {(type === 'pg_kompleks' || type === 'benar_salah' || type === 'menjodohkan') && (
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Sistem Penilaian
              </label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setScoringMode('partial')}
                  className={`min-h-[44px] rounded-xl border px-4 py-2 text-left text-xs font-semibold cursor-pointer ${
                    scoringMode === 'partial'
                      ? 'border-blue-600 bg-blue-50 text-blue-800'
                      : 'border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  Penilaian Parsial (Poin dihitung per bagian yang benar)
                </button>
                <button
                  type="button"
                  onClick={() => setScoringMode('all_or_nothing')}
                  className={`min-h-[44px] rounded-xl border px-4 py-2 text-left text-xs font-semibold cursor-pointer ${
                    scoringMode === 'all_or_nothing'
                      ? 'border-blue-600 bg-blue-50 text-blue-800'
                      : 'border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  Benar Seluruhnya (Poin penuh hanya jika semua tepat)
                </button>
              </div>
            </div>
          )}

          {/* Konfigurasi Pilihan Ganda & PG Kompleks */}
          {(type === 'pg' || type === 'pg_kompleks') && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">
                  Daftar Pilihan &amp; Kunci Jawaban (
                  {type === 'pg' ? 'Pilih 1 benar — opsional kosongkan E jika hanya A–D' : 'Centang 1 atau lebih benar'})
                </span>
                <button
                  type="button"
                  onClick={handleAddOption}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah Opsi
                </button>
              </div>

              <div className="space-y-2">
                {options.map((opt, idx) => {
                  const isCorrect =
                    type === 'pg'
                      ? correctAnswer === opt.id
                      : correctAnswers.includes(opt.id);
                  return (
                    <div key={opt.id} className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (type === 'pg') {
                            setCorrectAnswer(opt.id);
                          } else {
                            setCorrectAnswers((prev) =>
                              prev.includes(opt.id)
                                ? prev.filter((x) => x !== opt.id)
                                : [...prev, opt.id]
                            );
                          }
                        }}
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border text-sm font-bold transition cursor-pointer ${
                          isCorrect
                            ? 'border-emerald-600 bg-emerald-600 text-white'
                            : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                        title="Tandai sebagai kunci jawaban"
                      >
                        {opt.label}
                      </button>
                      <input
                        type="text"
                        value={opt.text}
                        onChange={(e) => {
                          const next = [...options];
                          next[idx] = { ...opt, text: e.target.value };
                          setOptions(next);
                        }}
                        placeholder={`Isi jawaban opsi ${opt.label}${opt.id === 'E' ? ' (opsional)' : ''}...`}
                        className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm focus:border-blue-600 focus:outline-none"
                      />
                      {options.length > 2 && (
                        <button
                          type="button"
                          onClick={() => setOptions(options.filter((_, i) => i !== idx))}
                          className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Konfigurasi Benar-Salah */}
          {type === 'benar_salah' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">
                  Daftar Pernyataan &amp; Kunci (BENAR / SALAH)
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setStatements([
                      ...statements,
                      { id: `st-${Date.now()}`, text: '', correct: true },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah Pernyataan
                </button>
              </div>
              {statements.map((st, idx) => (
                <div key={st.id} className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3 sm:flex-row sm:items-center">
                  <input
                    type="text"
                    value={st.text}
                    onChange={(e) => {
                      const next = [...statements];
                      next[idx] = { ...st, text: e.target.value };
                      setStatements(next);
                    }}
                    placeholder={`Pernyataan ${idx + 1}...`}
                    className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm focus:border-blue-600 focus:outline-none"
                  />
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        const next = [...statements];
                        next[idx] = { ...st, correct: true };
                        setStatements(next);
                      }}
                      className={`min-h-[40px] rounded-lg px-3 text-xs font-bold cursor-pointer ${
                        st.correct
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      BENAR
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next = [...statements];
                        next[idx] = { ...st, correct: false };
                        setStatements(next);
                      }}
                      className={`min-h-[40px] rounded-lg px-3 text-xs font-bold cursor-pointer ${
                        !st.correct
                          ? 'bg-rose-600 text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      SALAH
                    </button>
                    {statements.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setStatements(statements.filter((_, i) => i !== idx))}
                        className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Konfigurasi Menjodohkan */}
          {type === 'menjodohkan' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">
                  Pasangan Pernyataan (Kiri) dan Jawaban Cocok (Kanan)
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setPairs([...pairs, { id: `p-${Date.now()}`, left: '', right: '' }])
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah Pasangan
                </button>
              </div>
              {pairs.map((p, idx) => (
                <div key={p.id} className="grid grid-cols-1 gap-2 sm:grid-cols-11 sm:items-center">
                  <input
                    type="text"
                    value={p.left}
                    onChange={(e) => {
                      const next = [...pairs];
                      next[idx] = { ...p, left: e.target.value };
                      setPairs(next);
                    }}
                    placeholder={`Pernyataan ${idx + 1}`}
                    className="sm:col-span-5 min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm focus:border-blue-600 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={p.right || ''}
                    onChange={(e) => {
                      const next = [...pairs];
                      next[idx] = { ...p, right: e.target.value };
                      setPairs(next);
                    }}
                    placeholder={`Pasangan jawaban ${idx + 1}`}
                    className="sm:col-span-5 min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm focus:border-blue-600 focus:outline-none"
                  />
                  {pairs.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setPairs(pairs.filter((_, i) => i !== idx))}
                      className="sm:col-span-1 flex h-11 items-center justify-center rounded-xl text-slate-400 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Konfigurasi Isian Singkat */}
          {type === 'isian' && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <label className="flex items-center gap-2.5 text-sm font-medium text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={manualOnly}
                  onChange={(e) => setManualOnly(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-700"
                />
                Periksa manual oleh guru (tanpa penilaian otomatis)
              </label>
              {!manualOnly && (
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Variasi Kunci Jawaban yang Diperbolehkan (pisahkan dengan koma)
                  </label>
                  <input
                    type="text"
                    value={acceptableAnswersRaw}
                    onChange={(e) => setAcceptableAnswersRaw(e.target.value)}
                    placeholder="Contoh: 12, 12 N, 12 Newton"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm focus:border-blue-600 focus:outline-none"
                  />
                </div>
              )}
            </div>
          )}

          {/* Konfigurasi Essay / Uraian */}
          {type === 'essay' && (
            <div className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/70 p-4">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-blue-950">
                  Kunci Jawaban / Pedoman Penilaian Guru (Essay)
                </label>
                <textarea
                  rows={3}
                  value={essayGuideline}
                  onChange={(e) => setEssayGuideline(e.target.value)}
                  placeholder="Tuliskan poin-poin jawaban yang diharapkan atau rubrik penskoran guru..."
                  className="w-full rounded-xl border border-blue-200 bg-white p-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <p className="text-xs text-blue-900">
                Jawaban siswa untuk soal Essay akan ditampilkan utuh tanpa dipotong dan siap dinilai manual oleh guru.
              </p>
            </div>
          )}

          {!isBankMode && !initialQuestion && (
            <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={alsoSaveToBank}
                onChange={(e) => setAlsoSaveToBank(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-700"
              />
              Simpan salinan soal ini ke Bank Soal mata pelajaran {normalizeSubjectName(subject)}
            </label>
          )}

          <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] rounded-xl bg-blue-700 px-6 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Menyimpan...' : 'Simpan Soal'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
