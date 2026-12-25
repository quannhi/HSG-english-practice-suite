import { localDateKey } from './progress.js';

export function comboMultiplier(combo) {
  if (combo >= 8) return 2;
  if (combo >= 5) return 1.5;
  if (combo >= 3) return 1.25;
  return 1;
}

export function comboSummary(rows = [], { protection = false, priorBest = 0 } = {}) {
  let current = 0;
  let best = Math.max(0, Number(priorBest) || 0);
  let sessionBest = 0;
  let protectedErrors = 0;
  let protectionAvailable = Boolean(protection);
  for (const row of rows) {
    if (row.status === 'correct' && row.earned >= row.max) {
      current++;
      sessionBest = Math.max(sessionBest, current);
      best = Math.max(best, current);
    } else if (row.status === 'incorrect' || row.status === 'partial') {
      if (protectionAvailable) {
        protectionAvailable = false;
        protectedErrors++;
      } else current = 0;
    } else if (row.status === 'unanswered') current = 0;
  }
  const multiplier = comboMultiplier(sessionBest);
  return { current, best, sessionBest, multiplier, protectedErrors, protectionUsed:protectedErrors > 0 };
}

export function comboXpBonus(baseXp, combo) {
  return Math.max(0, Math.round((Number(baseXp) || 0) * ((combo?.multiplier || 1) - 1)));
}

function dateFromKey(key) {
  if (!key) return null;
  const [year, month, day] = key.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return Number.isFinite(date.getTime()) ? date : null;
}

function shiftDay(date, amount) {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return next;
}

export function revisionStreakSummary(attempts = [], { now = new Date(), restDays = [], shieldDays = [] } = {}) {
  const activeDays = new Set(attempts
    .filter(attempt => attempt.kind === 'revision' && attempt.status === 'completed')
    .map(attempt => localDateKey(attempt.finishedAt || attempt.startedAt)).filter(Boolean));
  for (const day of shieldDays || []) if (day) activeDays.add(day);
  const rest = new Set(restDays.map(Number).filter(day => day >= 0 && day <= 6));
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  let cursor = new Date(today);
  let current = 0;
  let skippedRestDays = 0;
  while (current < 3650) {
    const key = localDateKey(cursor);
    if (rest.has(cursor.getDay())) skippedRestDays++;
    else if (activeDays.has(key)) current++;
    else if (key !== localDateKey(today) || activeDays.has(key)) break;
    cursor = shiftDay(cursor, -1);
    if (key === localDateKey(today) && !rest.has(new Date(today).getDay()) && !activeDays.has(key)) {
      // Today is still open; yesterday may continue the streak.
    }
  }
  const ordered = [...activeDays].map(dateFromKey).filter(Boolean).sort((a, b) => a - b);
  let longest = 0;
  let run = 0;
  let previous = null;
  for (const date of ordered) {
    if (!previous) run = 1;
    else {
      let gap = 0;
      for (let day = shiftDay(previous, 1); day < date; day = shiftDay(day, 1)) if (!rest.has(day.getDay())) gap++;
      run = gap === 0 ? run + 1 : 1;
    }
    longest = Math.max(longest, run);
    previous = date;
  }
  return { current, longest, activeDays:[...activeDays].sort(), skippedRestDays };
}

export function streakShieldGapDays(attempts = [], finishedAt = Date.now(), restDays = [], available = 0, existingShieldDays = []) {
  const limit = Math.max(0, Math.floor(Number(available) || 0));
  if (!limit) return [];
  const currentDate = dateFromKey(localDateKey(finishedAt));
  if (!currentDate) return [];
  const currentKey = localDateKey(currentDate);
  const priorDays = [...new Set(attempts
    .filter(attempt => attempt.kind === 'revision' && attempt.status === 'completed')
    .map(attempt => localDateKey(attempt.finishedAt || attempt.startedAt)).filter(key => key && key < currentKey))].sort();
  if (!priorDays.length) return [];
  const active = new Set([...priorDays,...existingShieldDays]);
  const rest = new Set(restDays.map(Number));
  let cursor = shiftDay(dateFromKey(priorDays.at(-1)), 1);
  const missing = [];
  while (localDateKey(cursor) < currentKey) {
    const key = localDateKey(cursor);
    if (!active.has(key) && !rest.has(cursor.getDay())) missing.push(key);
    cursor = shiftDay(cursor, 1);
  }
  return missing.length > 0 && missing.length <= limit ? missing : [];
}

export function skillStatistics(attempts = [], mistakes = [], minimumSample = 5) {
  const skills = ['reading', 'listening', 'lexico-grammar', 'writing', 'speaking'];
  return skills.map(skill => {
    const rows = [];
    const sessions = new Set();
    for (const attempt of attempts) {
      if (attempt.status !== 'completed') continue;
      for (const row of attempt.results?.rows || []) {
        if (row.skill !== skill) continue;
        rows.push({ ...row, at:attempt.finishedAt || attempt.startedAt || 0, kind:attempt.kind });
        sessions.add(attempt.id);
      }
    }
    const correct = rows.filter(row => row.status === 'correct' && row.earned >= row.max).length;
    const partial = rows.filter(row => row.status === 'partial').length;
    const incorrect = rows.filter(row => row.status === 'incorrect').length;
    const unanswered = rows.filter(row => row.status === 'unanswered').length;
    const scored = correct + partial + incorrect;
    const earned = rows.filter(row=>['correct','partial','incorrect'].includes(row.status)).reduce((sum, row) => sum + (Number(row.earned) > 0 ? Number(row.earned) : 0), 0);
    const max = rows.reduce((sum, row) => sum + (['correct', 'partial', 'incorrect'].includes(row.status) && Number(row.max) > 0 ? Number(row.max) : 0), 0);
    const ordered = [...rows].filter(row => ['correct','partial','incorrect'].includes(row.status) && Number.isFinite(Number(row.earned)))
      .sort((a, b) => a.at - b.at);
    const midpoint = Math.floor(ordered.length / 2);
    const average = list => list.length ? list.reduce((sum, row) => sum + Number(row.earned || 0) / Math.max(1, Number(row.max) || 1), 0) / list.length : null;
    const firstAverage = average(ordered.slice(0, midpoint));
    const recentAverage = average(ordered.slice(midpoint));
    const relevantMistakes = mistakes.filter(item => item.skill === skill && item.status !== 'mastered');
    const accuracy = scored ? correct / scored : null;
    const unansweredRate = scored + unanswered ? unanswered / (scored + unanswered) : null;
    const enoughData = scored >= minimumSample;
    const status = !enoughData ? 'not-enough-data'
      : unansweredRate >= 0.2 ? 'frequent-unanswered'
        : accuracy < 0.6 ? 'low-accuracy'
          : recentAverage !== null && firstAverage !== null && recentAverage - firstAverage >= 0.1 ? 'improving' : 'steady';
    return {
      skill, attempts:sessions.size, questions:rows.length, answered:scored, correct, partial, incorrect, unanswered,
      accuracy, averageMarks:max ? earned / max : null, unansweredRate, enoughData, status,
      trend:firstAverage === null || recentAverage === null ? null : recentAverage - firstAverage,
      recurringMistakes:relevantMistakes.filter(item => (item.errorCount || 0) > 1).sort((a, b) => (b.errorCount || 0) - (a.errorCount || 0))
    };
  });
}

export function questionTypeStatistics(attempts = [], mistakes = [], minimumSample = 5) {
  const groups = new Map();
  for (const attempt of attempts) {
    if (attempt.status !== 'completed') continue;
    for (const row of attempt.results?.rows || []) {
      if (!row.skill || !row.question?.type) continue;
      const key = `${row.skill}::${row.question.type}`;
      if (!groups.has(key)) groups.set(key, { skill:row.skill, questionType:row.question.type, rows:[], attempts:new Set() });
      const group = groups.get(key);
      group.rows.push({ ...row, at:attempt.finishedAt || attempt.startedAt || 0 });
      group.attempts.add(attempt.id);
    }
  }
  return [...groups.values()].map(group => {
    const scored = group.rows.filter(row => ['correct','partial','incorrect'].includes(row.status));
    const correct = scored.filter(row => row.status === 'correct' && row.earned >= row.max).length;
    const unanswered = group.rows.filter(row => row.status === 'unanswered').length;
    const relevantMistakes = mistakes.filter(item => item.skill === group.skill && item.questionType === group.questionType && item.status !== 'mastered');
    const accuracy = scored.length ? correct / scored.length : null;
    const unansweredRate = scored.length + unanswered ? unanswered / (scored.length + unanswered) : null;
    const totalMax = scored.reduce((sum,row)=>sum+(Number(row.max)||0),0);
    const averageMarks = totalMax ? scored.reduce((sum,row)=>sum+(Number(row.earned)||0),0)/totalMax : null;
    const ordered=[...scored].sort((a,b)=>a.at-b.at);
    const midpoint=Math.floor(ordered.length/2);
    const markAverage=list=>list.length?list.reduce((sum,row)=>sum+(Number(row.earned)||0)/Math.max(1,Number(row.max)||1),0)/list.length:null;
    const trendStart=markAverage(ordered.slice(0,midpoint));
    const trendRecent=markAverage(ordered.slice(midpoint));
    const enoughData = scored.length >= minimumSample;
    return {
      skill:group.skill, questionType:group.questionType, attempts:group.attempts.size,
      questions:group.rows.length, answered:scored.length, correct,
      partial:scored.filter(row=>row.status==='partial').length,
      incorrect:scored.filter(row=>row.status==='incorrect').length, unanswered,
      accuracy, averageMarks, unansweredRate, enoughData,
      trend:trendStart===null||trendRecent===null?null:trendRecent-trendStart,
      status:!enoughData?'not-enough-data':unansweredRate>=0.2?'frequent-unanswered':accuracy<0.6?'low-accuracy':trendStart!==null&&trendRecent-trendStart>=0.1?'improving':'steady',
      recurringMistakes:relevantMistakes.filter(item=>(item.errorCount||0)>1).sort((a,b)=>(b.errorCount||0)-(a.errorCount||0))
    };
  }).sort((a,b)=>a.skill.localeCompare(b.skill)||a.questionType.localeCompare(b.questionType));
}

export function weeklyGoalReward(attempts = [], attempt, goalMinutes = 90) {
  const finishedAt = Number(attempt?.finishedAt || Date.now());
  const date = new Date(finishedAt);
  const day = (date.getDay() + 6) % 7;
  const monday = new Date(date);
  monday.setDate(date.getDate() - day);
  monday.setHours(0, 0, 0, 0);
  const weekKey = localDateKey(monday);
  const weekStart = monday.getTime();
  const nextMonday=new Date(monday);
  nextMonday.setDate(nextMonday.getDate()+7);
  const weekEnd = nextMonday.getTime();
  const minutes = attempts.filter(item => item.status === 'completed' && item.finishedAt >= weekStart && item.finishedAt < weekEnd)
    .reduce((sum, item) => sum + Math.max(0, Number(item.durationSeconds) || 0) / 60, 0);
  const withCurrent = minutes + Math.max(0, Number(attempt?.durationSeconds) || 0) / 60;
  return withCurrent >= Math.max(1, Number(goalMinutes) || 90)
    ? { id:`weekly-goal:${weekKey}`, amount:15, reason:'Reached your weekly practice goal', sourceType:'weekly-goal', sourceId:weekKey }
    : null;
}
