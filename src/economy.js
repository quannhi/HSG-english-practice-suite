export const DAILY_COIN_CAP = 35;

const palette = (brand, brandDark, brandPale, canvas, gold) => ({ brand, brandDark, brandPale, canvas, gold });

export const SHOP_CATALOGUE = [
  { id:'theme-classic', name:'Classic Field Notes', category:'theme', slot:'theme', price:0, description:'The original Arena look, included for everyone.', palette:palette('#246b58','#155342','#e8f4ef','#f3f5f3','#ad8341') },
  { id:'theme-midnight', name:'Midnight Ink', category:'theme', slot:'theme', price:180, description:'Deep navy surfaces with clear aqua accents.', palette:palette('#397f9c','#24596e','#e2f3f8','#edf4f7','#c4a96b') },
  { id:'theme-arctic', name:'Arctic Frost', category:'theme', slot:'theme', price:180, description:'Cool blue details and a crisp winter canvas.', palette:palette('#3177bd','#22568a','#e5f1ff','#f1f7fd','#bd9a55') },
  { id:'theme-emerald', name:'Emerald Observatory', category:'theme', slot:'theme', price:220, description:'Rich green accents inspired by a quiet study room.', palette:palette('#18745f','#105444','#e1f3ed','#eff6f2','#bc9850') },
  { id:'theme-solar', name:'Solar Ember', category:'theme', slot:'theme', price:220, description:'Warm amber and coral accents with readable contrast.', palette:palette('#a65332','#7e3a28','#f9ece4','#faf3ee','#bd833c') },
  { id:'theme-violet', name:'Violet Nebula', category:'theme', slot:'theme', price:260, description:'Soft violet highlights and a calm paper-like background.', palette:palette('#7254a6','#533c7f','#f0eafa','#f6f3fa','#bd9d53') },
  { id:'theme-sakura', name:'Sakura Dawn', category:'theme', slot:'theme', price:260, description:'Rose and plum details for a gentle morning palette.', palette:palette('#ae526e','#803b52','#faeaf0','#fbf3f5','#bf9254') },
  { id:'theme-ocean', name:'Deep Ocean', category:'theme', slot:'theme', price:300, description:'Cool teal details and a clear ocean-blue canvas.', palette:palette('#087f83','#075d63','#ddf4f2','#edf7f7','#c4a552') },
  { id:'theme-amber', name:'Amber Library', category:'theme', slot:'theme', price:300, description:'Bookish gold accents balanced with dark evergreen.', palette:palette('#8e6729','#684a1e','#f5eedf','#f7f4ec','#ad7c31') },
  { id:'theme-mono', name:'Monochrome Studio', category:'theme', slot:'theme', price:320, description:'Quiet graphite controls and precise grayscale highlights.', palette:palette('#4d5d62','#334147','#e8edef','#f2f5f6','#9b845c') },
  { id:'theme-aurora', name:'Aurora Glass', category:'theme', slot:'theme', price:380, description:'Jade and blue gradients with subtle glass-like accents.', palette:palette('#187b81','#145a68','#e1f4f2','#edf6f6','#c2a259'), effect:'aurora' },
  { id:'theme-celestial', name:'Celestial Night', category:'theme', slot:'theme', price:420, description:'Indigo highlights and a restrained starfield effect.', palette:palette('#526bb2','#394d87','#e8ecfb','#f1f3fa','#c2a05a'), effect:'stars' },
  { id:'theme-forest', name:'Forest Archive', category:'theme', slot:'theme', price:350, description:'Moss and fern accents for long reading sessions.', palette:palette('#55753c','#3e582d','#edf3e7','#f3f6ee','#ad8645') },
  { id:'frame-copper', name:'Copper Laurel Frame', category:'profile', slot:'frame', price:120, description:'A small copper border around your profile avatar.', accent:'#bd774c' },
  { id:'frame-violet', name:'Violet Orbit Frame', category:'profile', slot:'frame', price:180, description:'A violet ring with a quiet orbital highlight.', accent:'#8566c2' },
  { id:'profile-spark', name:'Study Spark', category:'profile', slot:'profileEffect', price:240, description:'A subtle accent glow around your profile badge.', accent:'#d1a654' },
  { id:'utility-streak-shield', name:'Streak Shield', category:'utility', price:60, maxQuantity:2, description:'Automatically protects the next one or two missed non-rest days when you complete revision again. Rest days remain free to configure.' },
  { id:'utility-time-extension', name:'Time Extension', category:'utility', price:20, maxQuantity:10, description:'Adds 30 seconds to a timed revision session. Never applies to exam simulation.' },
  { id:'utility-focus-freeze', name:'Focus Freeze', category:'utility', price:25, maxQuantity:10, description:'Pauses a timed revision session for up to 30 seconds.' },
  { id:'utility-hint-token', name:'Hint Token', category:'utility', price:20, maxQuantity:10, description:'Shows a short contextual clue in supported revision questions.' },
  { id:'utility-combo-protection', name:'Combo Protection', category:'utility', price:35, maxQuantity:10, description:'Keeps a practice combo through one incorrect answer without changing its score.' }
];

export function defaultWallet() {
  return { id:'primary', balance:0, totalEarned:0, totalSpent:0, updatedAt:Date.now() };
}

export function applyDailyCoinCap(requestedAmount, earnedToday, cap = DAILY_COIN_CAP) {
  const requested = Math.max(0, Math.floor(Number(requestedAmount) || 0));
  const remaining = Math.max(0, Math.floor(cap) - Math.max(0, Math.floor(earnedToday)));
  return Math.min(requested, remaining);
}

export function rewardForAttempt(attempt, mistakeEvents = []) {
  const rewards = [];
  if (attempt.weeklyGoalReward?.id) rewards.push(attempt.weeklyGoalReward);
  const quickCorrect=attempt.results?.rows?.filter(row=>row.status==='correct').length||0;
  if (attempt.kind === 'quick-practice' && attempt.status === 'completed' && !attempt.rewardSuppressed && (attempt.results?.rows?.length || 0) >= 2 && quickCorrect >= 2) {
    rewards.push({ id:`quick:${attempt.id}`, amount:12, reason:'Completed a Quick Practice session', sourceType:'quick-practice', sourceId:attempt.id });
  }
  if (attempt.kind === 'revision') {
    const successful = mistakeEvents.filter(event => event.eventType === 'revision-correct');
    const firstCorrections = successful.filter(event => event.stateBefore === 'urgent');
    const dueReinforcement = successful.filter(event => event.stateBefore === 'reinforcement' && event.wasDue);
    for (const event of firstCorrections) rewards.push({ id:`correction:${event.id}`, amount:2, reason:'Corrected an urgent mistake', sourceType:'revision', sourceId:attempt.id });
    for (const event of dueReinforcement) rewards.push({ id:`reinforcement:${event.id}`, amount:1, reason:'Reviewed a due reinforcement question', sourceType:'revision', sourceId:attempt.id });
    if (successful.length >= 4) rewards.push({ id:`revision:${attempt.id}`, amount:8, reason:'Completed a substantial revision session', sourceType:'revision', sourceId:attempt.id });
  }
  return rewards;
}

export function themeById(id) {
  return SHOP_CATALOGUE.find(item => item.id === id && item.category === 'theme') || SHOP_CATALOGUE[0];
}
