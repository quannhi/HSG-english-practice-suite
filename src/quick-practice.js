const AUTOMATIC_METHODS = new Set(['exact', 'normalized', 'partial']);

function hasAnswers(question) {
  return Array.isArray(question.acceptedAnswers) && question.acceptedAnswers.length > 0 || question.answer !== undefined;
}

function assetExists(exam, path) {
  return (exam.packageAssets || []).some(asset => asset.path === path && asset.blob);
}

function hasRequiredContext(row, exam) {
  const { question, task, section } = row;
  if (section.skill === 'reading' && !task.content && !question.context) return false;
  if (section.skill === 'listening') {
    const refs = Array.isArray(task.audio) ? task.audio : task.audio ? [task.audio] : [];
    if (!refs.length || !refs.every(ref => assetExists(exam, typeof ref === 'string' ? ref : ref.path))) return false;
  }
  if (['matching', 'paragraph-matching', 'matching-headings', 'ordering'].includes(question.type) && (!question.items?.length || !question.options?.length)) return false;
  const blocks = Array.isArray(task.content) ? task.content : [];
  if (blocks.some(block => block?.type === 'image' && !assetExists(exam, block.asset?.path || block.path))) return false;
  const imagePath = question.imageAsset?.path || question.imageAsset || question.diagram?.path;
  if (imagePath && !assetExists(exam, imagePath)) return false;
  return true;
}

export function groupQuickPracticeTasks(exams, { includeManual = false } = {}) {
  const groups = [];
  for (const exam of exams || []) {
    for (const section of exam.sections || []) for (const task of section.tasks || []) {
      const questions=task.questions||[];
      if(!questions.length||!includeManual&&questions.some(question=>!AUTOMATIC_METHODS.has(question.marking?.method)||!hasAnswers(question)))continue;
      const rows=questions.map(question=>({examId:exam.id,examTitle:exam.title,section,task,question,key:`${exam.id}::${question.id}`}));
      if(!rows.every(row=>hasRequiredContext(row,exam)))continue;
      groups.push({key:`${exam.id}::${section.id}::${task.id}`,examId:exam.id,skill:section.skill||'other',rows});
    }
  }
  return groups;
}

export function selectQuickPracticeTasks(groups, options = {}) {
  const { skills = [], questionLimit = 6, previousKeys = [], attemptedKeys = [], mistakePriority = new Map(), adaptive = true, random = Math.random } = options;
  const enabled = new Set(skills);
  const previous = new Set(previousKeys);
  const attempted = new Set(attemptedKeys);
  const candidates = (groups || []).filter(group => !enabled.size || enabled.has(group.skill)).map(group => {
    const keys = group.rows.map(row => row.key);
    const due = keys.reduce((sum, key) => sum + (mistakePriority.get(key) || 0), 0);
    const newCount = keys.filter(key => !attempted.has(key)).length;
    const repeatPenalty = keys.some(key => previous.has(key)) ? 1000 : 0;
    const score = repeatPenalty + (adaptive ? due * 4 + newCount * 2 : 0) + random();
    return { ...group, score };
  });
  const bySkill = new Map();
  for (const group of candidates) {
    if (!bySkill.has(group.skill)) bySkill.set(group.skill, []);
    bySkill.get(group.skill).push(group);
  }
  for (const skillGroups of bySkill.values()) skillGroups.sort((a, b) => a.score - b.score);
  const skillNames = [...bySkill.keys()];
  for(let index=skillNames.length-1;index>0;index--){const swap=Math.floor(random()*(index+1));[skillNames[index],skillNames[swap]]=[skillNames[swap],skillNames[index]];}
  const selected = [];
  const selectedKeys = new Set();
  let count = 0;
  let allowRecent = false;
  while (count < Math.max(1, Number(questionLimit) || 1)) {
    let progressed = false;
    for (const skill of skillNames) {
      const pool = bySkill.get(skill);
      const index = pool.findIndex(group => allowRecent || !group.rows.some(row => previous.has(row.key)));
      if (index < 0) continue;
      const group = pool.splice(index, 1)[0];
      if (group.rows.some(row => selectedKeys.has(row.key))) continue;
      selected.push(group);
      group.rows.forEach(row => selectedKeys.add(row.key));
      count += group.rows.length;
      progressed = true;
    }
    if (count >= questionLimit) break;
    if (!progressed && !allowRecent) { allowRecent = true; continue; }
    if (!progressed) break;
  }
  const selectedRows = selected.flatMap(group => group.rows);
  return { groups: selected, rows: selectedRows, questionCount: selectedRows.length };
}
