export function practiceUtilitiesAllowed(attempt) {
  return ['revision','quick-practice'].includes(attempt?.kind) && attempt?.mode !== 'exam' && attempt?.status === 'in-progress';
}

export function hintDistractor(question, answer, eliminated = []) {
  if (!['single-choice','true-false-not-given','multiple-select'].includes(question?.type)) return null;
  const raw = question.answer ?? question.acceptedAnswers?.[0];
  const correct = new Set((Array.isArray(raw) ? raw : [raw]).filter(value => value !== undefined && value !== null).map(String));
  const selected = new Set((Array.isArray(answer) ? answer : [answer]).filter(value => value !== undefined && value !== null && value !== '').map(String));
  const removed = new Set((eliminated || []).map(String));
  const options = question.options || [];
  for (const option of options) {
    const value = typeof option === 'object' ? option.value : option;
    if (!correct.has(String(value)) && !selected.has(String(value)) && !removed.has(String(value))) return value;
  }
  return null;
}
