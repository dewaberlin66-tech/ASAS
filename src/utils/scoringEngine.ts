import type {
  Question,
  StudentAnswerValue,
  SubmissionAnswerDetail,
} from '../types.ts';

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function gradeSubmission(
  questions: Question[],
  answers: Record<string, StudentAnswerValue>
): {
  breakdown: SubmissionAnswerDetail[];
  autoScore: number;
  maxScore: number;
  needsReview: boolean;
} {
  let autoScore = 0;
  let maxScore = 0;
  let needsReview = false;

  const breakdown: SubmissionAnswerDetail[] = questions.map((q) => {
    const rawAns =
      answers[q.id] ?? (q.clientId ? answers[q.clientId] : undefined) ?? null;
    const pts = Number(q.points) > 0 ? Number(q.points) : 10;
    maxScore += pts;

    let earned = 0;
    let qNeedsManual = false;

    if (q.type === 'pg') {
      if (typeof rawAns === 'string' && q.correctAnswer && rawAns === q.correctAnswer) {
        earned = pts;
      }
    } else if (q.type === 'pg_kompleks') {
      const selected = Array.isArray(rawAns)
        ? Array.from(new Set(rawAns.map(String)))
        : [];
      const correctSet = new Set((q.correctAnswers || []).map(String));
      if (correctSet.size > 0) {
        if (q.scoringMode === 'partial') {
          let rightPicked = 0;
          let wrongPicked = 0;
          for (const opt of selected) {
            if (correctSet.has(opt)) rightPicked++;
            else wrongPicked++;
          }
          const net = Math.max(0, rightPicked - wrongPicked * 0.5);
          earned = Number(((net / correctSet.size) * pts).toFixed(2));
        } else {
          const allMatch =
            selected.length === correctSet.size &&
            selected.every((item) => correctSet.has(item));
          earned = allMatch ? pts : 0;
        }
      }
    } else if (q.type === 'benar_salah') {
      const stmts = q.statements || [];
      const studentMap =
        rawAns && typeof rawAns === 'object' && !Array.isArray(rawAns)
          ? (rawAns as Record<string, boolean>)
          : {};
      if (stmts.length > 0) {
        let correctCount = 0;
        for (const st of stmts) {
          if (typeof studentMap[st.id] === 'boolean' && studentMap[st.id] === Boolean(st.correct)) {
            correctCount++;
          }
        }
        if (q.scoringMode === 'partial') {
          earned = Number(((correctCount / stmts.length) * pts).toFixed(2));
        } else {
          earned = correctCount === stmts.length ? pts : 0;
        }
      }
    } else if (q.type === 'menjodohkan') {
      const pairs = q.pairs || [];
      const studentMap =
        rawAns && typeof rawAns === 'object' && !Array.isArray(rawAns)
          ? (rawAns as Record<string, string>)
          : {};
      if (pairs.length > 0) {
        let correctCount = 0;
        for (const p of pairs) {
          if (
            typeof studentMap[p.id] === 'string' &&
            p.right &&
            normalizeText(studentMap[p.id]) === normalizeText(p.right)
          ) {
            correctCount++;
          }
        }
        if (q.scoringMode === 'partial') {
          earned = Number(((correctCount / pairs.length) * pts).toFixed(2));
        } else {
          earned = correctCount === pairs.length ? pts : 0;
        }
      }
    } else if (q.type === 'isian') {
      if (q.manualOnly) {
        qNeedsManual = true;
      } else {
        const studentText = typeof rawAns === 'string' ? normalizeText(rawAns) : '';
        const acceptable = (q.acceptableAnswers || []).map(normalizeText).filter(Boolean);
        if (acceptable.length === 0) {
          qNeedsManual = true;
        } else if (studentText && acceptable.includes(studentText)) {
          earned = pts;
        }
      }
    } else if (q.type === 'essay') {
      qNeedsManual = true;
    }

    if (qNeedsManual) needsReview = true;
    autoScore += earned;

    return {
      questionId: q.id,
      type: q.type,
      prompt: q.prompt,
      maxPoints: pts,
      autoPoints: earned,
      manualPoints: null,
      finalPoints: earned,
      needsManualReview: qNeedsManual,
      answer: rawAns,
    };
  });

  return {
    breakdown,
    autoScore: Number(autoScore.toFixed(2)),
    maxScore: Number(maxScore.toFixed(2)),
    needsReview,
  };
}

export function sanitizeQuestionForStudent(q: Question, shuffleOptions: boolean): Question {
  const clone: Question = {
    id: q.id,
    examId: q.examId,
    orderIndex: q.orderIndex,
    type: q.type,
    prompt: q.prompt,
    imageUrl: q.imageUrl ?? null,
    points: q.points,
    scoringMode: q.scoringMode,
    clientId: q.clientId,
  };

  if (q.type === 'pg' || q.type === 'pg_kompleks') {
    const opts = (q.options || []).map((o) => ({ ...o }));
    if (shuffleOptions && opts.length > 1) {
      for (let i = opts.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [opts[i], opts[j]] = [opts[j], opts[i]];
      }
    }
    clone.options = opts;
  }

  if (q.type === 'benar_salah') {
    clone.statements = (q.statements || []).map((st) => ({
      id: st.id,
      text: st.text,
    }));
  }

  if (q.type === 'menjodohkan') {
    const pairs = q.pairs || [];
    clone.pairs = pairs.map((p) => ({
      id: p.id,
      left: p.left,
    }));
    const rights = pairs.map((p) => p.right || '').filter(Boolean);
    for (let i = rights.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rights[i], rights[j]] = [rights[j], rights[i]];
    }
    clone.matchingRightChoices = Array.from(new Set(rights));
  }

  return clone;
}
