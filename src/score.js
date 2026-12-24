export function normalizeAnswer(value, config = {}) {
  let result = String(value ?? '');
  if (!config.caseSensitive) result = result.toLocaleLowerCase();
  if (config.ignorePunctuation) result = result.replace(/[\p{P}\p{S}]/gu, ' ');
  if (config.trim !== false) result = result.trim().replace(/\s+/g, ' ');
  return result;
}

export function gradeQuestion(question, response) {
  const marking = question.marking || { method: question.answer !== undefined ? 'exact' : 'unavailable' };
  const method = marking.method;
  const maxMarks = Number(question.marks ?? marking.maxMarks ?? 1);
  const blank = response === undefined || response === null || response === '' || (Array.isArray(response) && (response.length === 0 || response.every(value => value === '' || value === null || value === undefined)));
  if (method === 'manual') return { status: blank ? 'unanswered' : 'manual', earned: null, max: maxMarks, reason: blank ? 'No response entered; manual marking is required.' : 'Needs self marking.' };
  if (method === 'unavailable' || method === 'none' || question.answerStatus === 'unavailable') return { status: blank ? 'unanswered' : 'unavailable', earned: null, max: maxMarks, reason: blank ? 'No response entered; the official key is unavailable.' : 'No verified answer key is available.' };
  if (blank) return { status: 'unanswered', earned: 0, max: maxMarks, reason: 'No response entered.' };
  const config = marking.normalization || {};
  const accepted = question.acceptedAnswers ?? (question.answer !== undefined ? [question.answer] : []);
  if (!accepted.length) return { status: 'unavailable', earned: null, max: maxMarks, reason: 'No verified answer key is available.' };
  const norm = value => Array.isArray(value) ? value.map(v => normalizeAnswer(v, config)).sort().join('\u0000') : normalizeAnswer(value, config);
  if (accepted.some(answer => norm(answer) === norm(response))) return { status: 'correct', earned: maxMarks, max: maxMarks };
  if (method === 'partial' && Array.isArray(response)) {
    const target = accepted.find(Array.isArray) || accepted;
    if (Array.isArray(target)) {
      const correct = response.filter(item => target.some(answer => norm(answer) === norm(item))).length;
      const wrong = response.filter(item => !target.some(answer => norm(answer) === norm(item))).length;
      const earned = Math.max(0, Math.min(maxMarks, (correct - wrong) * maxMarks / target.length));
      return { status: earned ? 'partial' : 'incorrect', earned, max: maxMarks };
    }
  }
  return { status: 'incorrect', earned: 0, max: maxMarks };
}

export function gradeAttempt(questions, answers) {
  const rows = questions.map(question => ({ question, ...gradeQuestion(question, answers?.[question.id]) }));
  const scored = rows.filter(row => row.earned !== null);
  return { rows, earned: scored.reduce((sum, row) => sum + row.earned, 0), max: scored.reduce((sum, row) => sum + row.max, 0), unscored: rows.filter(row => row.earned === null).length };
}
