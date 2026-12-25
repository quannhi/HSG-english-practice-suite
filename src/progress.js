export const RANKS = [
  { name: 'Novice', xp: 0 }, { name: 'Apprentice', xp: 150 }, { name: 'Scholar', xp: 400 },
  { name: 'Specialist', xp: 800 }, { name: 'Advanced Candidate', xp: 1400 },
  { name: 'Elite Candidate', xp: 2200 }, { name: 'National Contender', xp: 3200 }, { name: 'Grandmaster', xp: 4500 }
];
export function rankFor(xp = 0) {
  let index = 0; for (let i = 0; i < RANKS.length; i++) if (xp >= RANKS[i].xp) index = i;
  return { ...RANKS[index], index, next: RANKS[index + 1] || null };
}
export function localDateKey(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function activitySummary(attempts, settings = {}) {
  const days = new Set(attempts.map(a => localDateKey(a.finishedAt || a.startedAt)).filter(Boolean));
  const today = new Date(); const toKey = date => localDateKey(date);
  let streak = 0; const cursor = new Date(today); cursor.setHours(0, 0, 0, 0);
  if (!days.has(toKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  while (days.has(toKey(cursor)) && streak < 3650) { streak++; cursor.setDate(cursor.getDate() - 1); }
  const recent = Array.from({ length: 7 }, (_, i) => { const d = new Date(today); d.setDate(d.getDate() - 6 + i); return { date: toKey(d), active: days.has(toKey(d)) }; });
  return { streak, recent, goal: settings.dailyGoalMinutes || 15 };
}
export function xpForAttempt(attempt) {
  const duration = Math.max(0, Number(attempt.durationSeconds || 0));
  const meaningful = duration >= 90 || attempt.kind === 'writing' || attempt.kind === 'speaking';
  if (!meaningful) return 0;
  return Math.min(80, 20 + (attempt.kind === 'exam' ? 25 : 0) + (attempt.review ? 10 : 0) + (attempt.personalBest ? 15 : 0));
}
