export function normalizeAnswer(value, config = {}) {
  let result = String(value ?? '');
  if (!config.caseSensitive) result = result.toLocaleLowerCase();
  if (config.ignorePunctuation) result = result.replace(/[\p{P}\p{S}]/gu, ' ');
  if (config.trim !== false) result = result.trim().replace(/\s+/g, ' ');
  return result;
}

function isUnorderedArray(question, marking) {
  return question.type === 'multiple-select' || marking.arrayOrder === 'ignore';
}

function answerKey(value, config, unordered) {
  if (!Array.isArray(value)) return normalizeAnswer(value, config);
  const parts = value.map(item => normalizeAnswer(item, config));
  if (unordered) parts.sort();
  return parts.join('\u0000');
}

function answerMatches(expected, actual, config) {
  if (Array.isArray(expected)) return expected.some(item => normalizeAnswer(item, config) === normalizeAnswer(actual, config));
  return normalizeAnswer(expected, config) === normalizeAnswer(actual, config);
}

function partialArrayScore(question, response, accepted, config, maxMarks, unordered) {
  // Multiple-choice selection is a set: order is irrelevant and false positives
  // are penalised. Matching, ordering and multi-blank tasks are positional.
  const variants = accepted.length && accepted.every(Array.isArray) ? accepted : [accepted];
  let best = 0;

  for (const variant of variants) {
    const expected = variant;
    if (!expected.length) continue;

    let correct = 0;
    let wrong = 0;
    if (unordered) {
      // Treat multiple-select as a set without allowing duplicate selections
      // to earn credit more than once for the same expected answer.
      const unmatched = [...expected];
      for (const item of response) {
        if (item === '' || item === null || item === undefined) continue;
        const matchIndex = unmatched.findIndex(answer => answerMatches(answer, item, config));
        if (matchIndex >= 0) {
          correct++;
          unmatched.splice(matchIndex, 1);
        } else {
          wrong++;
        }
      }
      const earned = Math.max(0, Math.min(maxMarks, (correct - wrong) * maxMarks / expected.length));
      best = Math.max(best, earned);
      continue;
    }

    const length = Math.max(expected.length, response.length);
    for (let index = 0; index < length; index++) {
      const actual = response[index] ?? '';
      if (index < expected.length && answerMatches(expected[index], actual, config)) correct++;
      else if (actual !== '') wrong++;
    }
    const earned = Math.max(0, Math.min(maxMarks, (correct - wrong) * maxMarks / expected.length));
    best = Math.max(best, earned);
  }
  return best;
}

export function gradeQuestion(question, response) {
  const marking = question.marking || { method: question.answer !== undefined ? 'exact' : 'unavailable' };
  const method = marking.method;
  const rawMaxMarks = question.marks ?? marking.maxMarks ?? 1;
  const parsedMaxMarks = Number(rawMaxMarks);
  const maxMarks = Number.isFinite(parsedMaxMarks) && parsedMaxMarks >= 0 ? parsedMaxMarks : 1;
  const blank = response === undefined || response === null || response === '' ||
    (Array.isArray(response) && (response.length === 0 || response.every(value => value === '' || value === null || value === undefined)));
  if (method === 'manual') return { status: blank ? 'unanswered' : 'manual', earned: null, max: maxMarks, reason: blank ? 'No response entered; manual marking is required.' : 'Needs self marking.' };
  if (method === 'unavailable' || method === 'none' || question.answerStatus === 'unavailable') return { status: blank ? 'unanswered' : 'unavailable', earned: null, max: maxMarks, reason: blank ? 'No response entered; the official key is unavailable.' : 'No verified answer key is available.' };
  if (blank) return { status: 'unanswered', earned: 0, max: maxMarks, reason: 'No response entered.' };
  const config = marking.normalization || {};
  const accepted = question.acceptedAnswers ?? (question.answer !== undefined ? [question.answer] : []);
  if (!accepted.length) return { status: 'unavailable', earned: null, max: maxMarks, reason: 'No verified answer key is available.' };

  const unordered = isUnorderedArray(question, marking);
  if (accepted.some(answer => answerKey(answer, config, unordered) === answerKey(response, config, unordered))) {
    return { status: 'correct', earned: maxMarks, max: maxMarks };
  }
  if (method === 'partial' && Array.isArray(response)) {
    const earned = partialArrayScore(question, response, accepted, config, maxMarks, unordered);
    return { status: earned ? 'partial' : 'incorrect', earned, max: maxMarks };
  }
  return { status: 'incorrect', earned: 0, max: maxMarks };
}

export function gradeAttempt(questions, answers) {
  const rows = questions.map(question => ({ question, ...gradeQuestion(question, answers?.[question.id]) }));
  const scored = rows.filter(row => row.earned !== null);
  return { rows, earned: scored.reduce((sum, row) => sum + row.earned, 0), max: scored.reduce((sum, row) => sum + row.max, 0), unscored: rows.filter(row => row.earned === null).length };
}
