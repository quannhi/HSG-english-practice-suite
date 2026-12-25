function questionKey(row) {
  return row?.key || (row?.examId && row?.question?.id ? `${row.examId}::${row.question.id}` : row?.question?.id);
}

function groupKey(examId, sectionId, taskId) {
  return `${examId || ''}::${sectionId || 'unknown'}::${taskId || 'unknown'}`;
}

function scoreRow(target, result) {
  if (result.earned === null || result.earned === undefined || !Number.isFinite(Number(result.max))) {
    target.unscored++;
    return;
  }
  target.earned += Number(result.earned) || 0;
  target.max += Number(result.max) || 0;
  target.scored++;
}

function finishGroup(group) {
  return { ...group, percent:group.max ? 100 * group.earned / group.max : null };
}

export function attemptBreakdown(attempt) {
  const sourceRows = new Map((attempt?.questionRows || []).map(row => [questionKey(row), row]));
  const sections = new Map();
  for (const result of attempt?.results?.rows || []) {
    const source = sourceRows.get(result.key || questionKey({ examId:result.examId, question:{ id:result.sourceQuestionId || result.question?.id } })) || {};
    const examId = result.examId || source.examId || attempt.examId || '';
    const sectionId = result.sectionId || source.section?.id || 'unknown';
    const sectionTitle = result.sectionTitle || source.section?.title || 'Uncategorised';
    const taskId = result.taskId || source.task?.id || 'unknown';
    const taskTitle = result.taskTitle || source.task?.title || 'Other questions';
    const key = `${examId}::${sectionId}`;
    if (!sections.has(key)) sections.set(key, { key, examId, sectionId, title:sectionTitle, earned:0, max:0, scored:0, unscored:0, tasks:new Map() });
    const section = sections.get(key);
    const taskKey = groupKey(examId, sectionId, taskId);
    if (!section.tasks.has(taskKey)) section.tasks.set(taskKey, { key:taskKey, examId, sectionId, taskId, title:taskTitle, earned:0, max:0, scored:0, unscored:0 });
    scoreRow(section, result);
    scoreRow(section.tasks.get(taskKey), result);
  }
  return [...sections.values()].map(section => ({
    ...finishGroup(section),
    tasks:[...section.tasks.values()].map(finishGroup)
  }));
}

export function attemptSectionScore(attempt, sectionKey) {
  return attemptBreakdown(attempt).find(section => section.key === sectionKey) || null;
}

export function bestAttemptScore(attempts, examId, sectionKey = 'overall') {
  const candidates = (attempts || []).filter(attempt => attempt.status === 'completed' && attempt.examId === examId);
  const values = candidates.map(attempt => sectionKey === 'overall'
    ? Number.isFinite(attempt.percent) ? attempt.percent : null
    : attemptSectionScore(attempt, sectionKey)?.percent ?? null
  ).filter(Number.isFinite);
  return values.length ? Math.max(...values) : null;
}

export function sortByPerformance(exams, attempts, sectionKey = 'overall', direction = 'desc') {
  const sign = direction === 'asc' ? 1 : -1;
  return [...exams].sort((a, b) => {
    const left = bestAttemptScore(attempts, a.id, sectionKey);
    const right = bestAttemptScore(attempts, b.id, sectionKey);
    if (left === null && right !== null) return 1;
    if (right === null && left !== null) return -1;
    return left === null ? a.title.localeCompare(b.title) : sign * (left - right) || a.title.localeCompare(b.title);
  });
}

export function comparisonRows(attempts, examId, limit = 5) {
  return (attempts || [])
    .filter(attempt => attempt.status === 'completed' && attempt.examId === examId)
    .sort((a, b) => (b.finishedAt || b.startedAt || 0) - (a.finishedAt || a.startedAt || 0))
    .slice(0, limit)
    .map(attempt => ({ attempt, sections:attemptBreakdown(attempt) }));
}
