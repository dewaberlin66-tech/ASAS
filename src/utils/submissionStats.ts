import type { Question, StudentAnswerValue, Submission, SubmissionAnswerDetail } from '../types.ts';

export type QuestionOutcome = 'correct' | 'wrong' | 'unanswered' | 'pending';

export function isStudentAnswerEmpty(answer: StudentAnswerValue | null | undefined): boolean {
  if (answer === null || answer === undefined) return true;
  if (typeof answer === 'string') return answer.trim() === '';
  if (Array.isArray(answer)) return answer.length === 0;
  if (typeof answer === 'object') {
    const entries = Object.values(answer);
    return entries.length === 0 || entries.every((v) => v === '' || v === null || v === undefined);
  }
  return false;
}

export function classifySubmissionItem(
  item: SubmissionAnswerDetail
): { outcome: QuestionOutcome; label: string } {
  if (isStudentAnswerEmpty(item.answer)) {
    if (item.manualPoints !== null && item.manualPoints !== undefined) {
      return item.finalPoints > 0
        ? { outcome: 'correct', label: 'Benar' }
        : { outcome: 'wrong', label: 'Tidak Dijawab' };
    }
    return { outcome: 'unanswered', label: 'Tidak Dijawab' };
  }

  if (item.needsManualReview && item.manualPoints === null) {
    return { outcome: 'pending', label: 'Perlu Koreksi' };
  }

  if (item.type === 'pg' || item.type === 'isian') {
    return item.finalPoints >= item.maxPoints
      ? { outcome: 'correct', label: 'Benar' }
      : { outcome: 'wrong', label: 'Salah' };
  }

  if (item.type === 'essay') {
    if (item.finalPoints >= item.maxPoints * 0.6) {
      return { outcome: 'correct', label: 'Benar / Baik' };
    }
    if (item.finalPoints > 0) {
      return { outcome: 'correct', label: 'Sebagian Benar' };
    }
    return { outcome: 'wrong', label: 'Salah' };
  }

  // pg_kompleks, benar_salah, menjodohkan
  if (item.finalPoints >= item.maxPoints) {
    return { outcome: 'correct', label: 'Benar' };
  }
  if (item.finalPoints > 0) {
    return { outcome: 'correct', label: 'Sebagian Benar' };
  }
  return { outcome: 'wrong', label: 'Salah' };
}

export function computeSubmissionCounts(submission: Submission): {
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  pendingCount: number;
} {
  let correctCount = 0;
  let wrongCount = 0;
  let unansweredCount = 0;
  let pendingCount = 0;

  for (const item of submission.questionBreakdown || []) {
    const { outcome } = classifySubmissionItem(item);
    if (outcome === 'correct') correctCount++;
    else if (outcome === 'wrong') wrongCount++;
    else if (outcome === 'unanswered') unansweredCount++;
    else pendingCount++;
  }

  return { correctCount, wrongCount, unansweredCount, pendingCount };
}

export function formatStudentAnswerText(
  item: SubmissionAnswerDetail,
  question?: Question
): string {
  const ans = item.answer;
  if (isStudentAnswerEmpty(ans)) return '(Tidak dijawab)';

  if (item.type === 'pg' && typeof ans === 'string') {
    const opt = question?.options?.find((o) => o.id === ans || o.label === ans);
    return opt ? `${opt.label}. ${opt.text}` : ans;
  }

  if (item.type === 'pg_kompleks' && Array.isArray(ans)) {
    return ans
      .map((id) => {
        const opt = question?.options?.find((o) => o.id === id || o.label === id);
        return opt ? `${opt.label}. ${opt.text}` : id;
      })
      .join('\n');
  }

  if (item.type === 'benar_salah' && ans && typeof ans === 'object' && !Array.isArray(ans)) {
    const map = ans as Record<string, boolean>;
    const stmts = question?.statements || [];
    if (stmts.length > 0) {
      return stmts
        .map((st, idx) => {
          const val = map[st.id];
          const label = typeof val === 'boolean' ? (val ? 'Benar' : 'Salah') : 'Kosong';
          return `${idx + 1}. ${label}`;
        })
        .join('\n');
    }
    return Object.entries(map)
      .map(([k, v]) => `${k}: ${v ? 'Benar' : 'Salah'}`)
      .join(', ');
  }

  if (item.type === 'menjodohkan' && ans && typeof ans === 'object' && !Array.isArray(ans)) {
    const map = ans as Record<string, string>;
    const pairs = question?.pairs || [];
    if (pairs.length > 0) {
      return pairs
        .map((p) => `${p.left} -> ${map[p.id] || '(Kosong)'}`)
        .join('\n');
    }
    return Object.entries(map)
      .map(([k, v]) => `${k} -> ${v}`)
      .join('\n');
  }

  if (typeof ans === 'string') return ans;
  return JSON.stringify(ans);
}

export function formatCorrectKeyText(
  item: SubmissionAnswerDetail,
  question?: Question
): string {
  if (!question) return '-';

  if (item.type === 'pg') {
    if (!question.correctAnswer) return '-';
    const opt = question.options?.find(
      (o) => o.id === question.correctAnswer || o.label === question.correctAnswer
    );
    return opt ? `${opt.label}. ${opt.text}` : question.correctAnswer;
  }

  if (item.type === 'pg_kompleks') {
    const keys = question.correctAnswers || [];
    if (keys.length === 0) return '-';
    return keys
      .map((id) => {
        const opt = question.options?.find((o) => o.id === id || o.label === id);
        return opt ? `${opt.label}. ${opt.text}` : id;
      })
      .join('\n');
  }

  if (item.type === 'benar_salah') {
    return (question.statements || [])
      .map((st, idx) => `${idx + 1}. ${st.correct ? 'Benar' : 'Salah'}`)
      .join('\n') || '-';
  }

  if (item.type === 'menjodohkan') {
    return (question.pairs || [])
      .map((p) => `${p.left} -> ${p.right || '-'}`)
      .join('\n') || '-';
  }

  if (item.type === 'isian') {
    if (question.manualOnly) return '(Koreksi manual guru)';
    return (question.acceptableAnswers || []).join(' / ') || '-';
  }

  if (item.type === 'essay') {
    return question.essayGuideline?.trim() || '(Dinilai manual sesuai rubrik guru)';
  }

  return '-';
}

export function sortSubmissionsAlphabetically(submissions: Submission[]): Submission[] {
  return [...submissions].sort((a, b) =>
    a.studentName.trim().localeCompare(b.studentName.trim(), 'id', { sensitivity: 'base' })
  );
}

export function formatElapsedSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) return `${secs} detik`;
  return `${mins} menit ${secs} detik`;
}
