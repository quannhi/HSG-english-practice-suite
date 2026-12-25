import * as db from './db.js';
import { validateExam, readPackageFile, asExam, makePackage, makeZip, countQuestions, collectWarnings } from './exam-package.js';
import { gradeAttempt } from './score.js';
import { attemptBreakdown, bestAttemptScore, sortByPerformance, comparisonRows } from './analytics.js';
import { applyMistakeEvent, isReviewDue, makeMistakeEvent, mistakePriority } from './mistake-bank.js';
import { groupQuickPracticeTasks, selectQuickPracticeTasks } from './quick-practice.js';
import { defaultWallet, rewardForAttempt, SHOP_CATALOGUE, themeById } from './economy.js';
import { rankFor, activitySummary, xpForAttempt, localDateKey } from './progress.js';
import { comboSummary, comboXpBonus, questionTypeStatistics, revisionStreakSummary, skillStatistics, streakShieldGapDays, weeklyGoalReward } from './practice-progression.js';
import { hintDistractor, practiceUtilitiesAllowed } from './practice-tools.js';
import { collectIndexedAnswer, isBlankAnswer } from './answer-state.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = prefix => `${prefix}-${crypto.randomUUID()}`;
const dateLabel = value => value ? new Date(value).toLocaleDateString(undefined, { year:'numeric', month:'short', day:'numeric' }) : '—';
const timeLabel = seconds => `${Math.floor(Math.max(0, seconds) / 60).toString().padStart(2,'0')}:${Math.floor(Math.max(0, seconds) % 60).toString().padStart(2,'0')}`;
const download = (blob, name) => { const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); };
const textFile = (text, type = 'application/json') => new Blob([text], { type });
const samplePath = '/samples/demo-exam.json';
let page = 'dashboard'; let exams = []; let attempts = []; let drafts = []; let recordings = []; let reviewItems = []; let documents = []; let annotations = []; let mistakes = []; let mistakeEvents = [];
let wallet = defaultWallet(); let coinTransactions = []; let shopItems = []; let inventory = []; let milestones = []; let shopCategory = 'cosmetics'; let previewShopItemId = null; let purchaseInProgress = false;
let settings = { theme:'light', fontScale:1, dailyGoalMinutes:15, weeklyGoalMinutes:90, dailyCoinCap:35, restDays:[], autoSubmit:false, audioReplayLimit:1 };
let pendingImport = null; let activeAttempt = null; let activeWritingId = null; let activeSpeakingId = null; let activeMistakeId = null; let practiceTimer = null; let writingTick = null; let speakingTick = null; let submitInProgress = false;
let mistakeFilters = { skill:'', questionType:'', examId:'', sectionId:'', dateRange:'', minErrors:'', sort:'priority' };
let saveAnswerTimer = null; let mediaRecorder = null; let mediaStream = null; let mediaChunks = []; let recordingStarted = 0; let speakingInterval = null; let speakingTimerState = null;
let currentSpeakingBlob = null; let audioUrl = null; let pdfViewerSession = null; let pdfMountToken = 0; const recordingUrls = new Map(); const assetUrls = new Map();
let globalBound = false;

const navItems = [
  ['dashboard','Overview','◫'],['library','Exam library','▤'],['builder','Session builder','＋'],
  ['reading','Reading lab','▧'],['listening','Listening lab','◖'],['grammar','Lexico-grammar','Aa'],
  ['writing','Writing studio','✎'],['speaking','Speaking studio','◉'],['analytics','Performance','↗'],
  ['urgent','Urgent Revision','!'],['reinforcement','Reinforcement','↻'],['mastered','Mastered archive','✓'],['quick-practice','Quick Practice','⚡'],['shop','Shop','◇'],
  ['review','Review queue','↺'],['import','Import centre','⇧'],['settings','Settings & backup','⚙']
];

async function init() {
  try {
    await db.openDb();
    const [allExams, allAttempts, allDrafts, allRecordings, review, storedSettings, active, savedDocuments, savedAnnotations, allMistakes, allMistakeEvents, savedWallet, savedTransactions, savedShopItems, savedInventory, savedMilestones] = await Promise.all([
      db.all('exams'), db.all('attempts'), db.all('drafts'), db.all('recordings'), db.all('review'), db.all('settings'), db.get('sessions','active-attempt'), db.all('documents'), db.all('annotations'), db.all('mistakes'), db.all('mistakeEvents'), db.get('wallets','primary'), db.all('coinTransactions'), db.all('shopItems'), db.all('inventory'), db.all('milestones')
    ]);
    exams = allExams; attempts = allAttempts; drafts = allDrafts; recordings = allRecordings; reviewItems = review; documents = savedDocuments; annotations = savedAnnotations; mistakes=allMistakes; mistakeEvents=allMistakeEvents;
    wallet=savedWallet||defaultWallet();coinTransactions=savedTransactions;shopItems=savedShopItems;inventory=savedInventory;milestones=savedMilestones;
    if(!savedWallet)await db.put('wallets',wallet);
    for(const item of SHOP_CATALOGUE){const index=shopItems.findIndex(saved=>saved.id===item.id);if(index<0){await db.put('shopItems',item);shopItems.push(item);}else if(JSON.stringify(shopItems[index])!==JSON.stringify(item)){await db.put('shopItems',item);shopItems[index]=item;}}
    if(!inventory.some(item=>item.id==='theme-classic')){const freeTheme={id:'theme-classic',itemId:'theme-classic',category:'theme',slot:'theme',quantity:1,ownedAt:Date.now(),equipped:true};await db.put('inventory',freeTheme);inventory.push(freeTheme);}
    if(!settings.equippedThemeId)settings.equippedThemeId='theme-classic';
    for (const item of storedSettings) settings[item.key] = item.value;
    activeAttempt = active?.status === 'in-progress' ? active : null;
    applyPreferences();
    render();
    bindGlobal();
    if (activeAttempt?.status === 'in-progress') startPracticeTicker();
  } catch (error) {
    $('#app').innerHTML = `<main class="fatal"><h1>Local storage is unavailable</h1><p>${esc(error.message)}</p><p>Open the app in a current Chrome or Edge browser on localhost.</p></main>`;
  }
}

function applyPreferences() {
  document.documentElement.dataset.theme = settings.theme || 'light';
  const activeSkin=themeById(previewShopItemId||settings.equippedThemeId||'theme-classic');
  document.documentElement.dataset.skin=activeSkin.id;
  document.documentElement.dataset.effect=settings.ambientEffects===false?'none':activeSkin.effect||'none';
  document.documentElement.dataset.motion=settings.reduceMotion?'reduced':'full';
  document.documentElement.style.setProperty('--font-scale', Number(settings.fontScale || 1));
  document.body.classList.toggle('exam-mode',page==='practice'&&activeAttempt?.mode==='exam');
}
function saveSetting(key, value) { settings[key] = value; return db.put('settings',{ key, value }); }
function navLabel() { return navItems.find(item => item[0] === page)?.[1] || 'Arena'; }
function shell(content) {
  return `<div class="layout ${activeAttempt?.status === 'in-progress' && page === 'practice' ? 'in-practice' : ''}">
    <aside class="sidebar"><a class="brand" href="#" data-action="navigate" data-page="dashboard"><span class="brand-mark">H</span><span><b>HSG English</b><small>ARENA · LOCAL STUDY</small></span></a>
      <nav class="primary-nav" aria-label="Main navigation">${navItems.map(([id,label,icon]) => `<button class="nav-link ${page === id || ((page==='practice') && ['reading','listening','grammar'].includes(id)) ? 'active':''}" data-action="navigate" data-page="${id}"><span class="nav-icon">${icon}</span><span>${label}</span>${id==='library' ? `<em>${exams.length}</em>`:id==='urgent'?`<em>${mistakes.filter(item=>item.status==='urgent').length}</em>`:id==='reinforcement'?`<em>${mistakes.filter(item=>item.status==='reinforcement').length}</em>`:''}</button>`).join('')}</nav>
      <div class="sidebar-foot"><span class="local-dot"></span> Stored on this device <button class="theme-mini" data-action="theme" title="Toggle theme" aria-label="Toggle theme">◐</button></div>
    </aside>
    <main class="main"><header class="topbar"><div><p class="eyebrow">PERSONAL EXAM PREPARATION</p><h1>${esc(navLabel())}</h1></div><div class="top-actions"><span class="privacy-chip"><span class="local-dot"></span> ${wallet.balance.toLocaleString()} coins</span><button class="icon-button" data-action="theme" aria-label="Toggle light and dark mode">${settings.theme === 'dark' ? '☼':'◐'}</button><button class="avatar" data-action="navigate" data-page="shop" data-frame="${esc(settings.avatarFrameId||'')}" data-profile-effect="${esc(settings.profileEffectId||'')}">${esc((settings.name || 'C').slice(0,1).toUpperCase())}</button></div></header>
      <section class="page-body">${content}</section><footer class="app-footer"><span>HSG English Arena</span><span>Your papers, drafts and recordings stay in this browser.</span></footer></main>
  </div>`;
}
function card(title, body, cls = '') { return `<section class="card ${cls}"><h2>${title}</h2>${body}</section>`; }
function empty(title, message, action = '') { return `<div class="empty-state"><div class="empty-mark">⌁</div><h3>${title}</h3><p>${message}</p>${action}</div>`; }
function metric(label, value, hint, icon) { return `<article class="metric-card"><div class="metric-top"><span>${label}</span><span class="metric-icon">${icon}</span></div><strong>${value}</strong><small>${hint}</small></article>`; }

async function render() {
  await disposePdfViewer();
  if (page === 'dashboard') $('#app').innerHTML = shell(await dashboardView());
  else if (page === 'library') $('#app').innerHTML = shell(libraryView());
  else if (page === 'import') $('#app').innerHTML = shell(importView());
  else if (page === 'builder') $('#app').innerHTML = shell(builderView());
  else if (page === 'practice' || ['reading','listening','grammar'].includes(page)) $('#app').innerHTML = shell(practiceView());
  else if (['urgent','reinforcement','mastered'].includes(page)) $('#app').innerHTML = shell(mistakeBankView(page));
  else if (page === 'mistake-detail') $('#app').innerHTML = shell(mistakeDetailView());
  else if (page === 'quick-practice') $('#app').innerHTML = shell(quickPracticeView());
  else if (page === 'shop') $('#app').innerHTML = shell(shopView());
  else if (page === 'results') $('#app').innerHTML = shell(resultsView());
  else if (page === 'writing') $('#app').innerHTML = shell(await writingView());
  else if (page === 'speaking') $('#app').innerHTML = shell(await speakingView());
  else if (page === 'analytics') $('#app').innerHTML = shell(analyticsView());
  else if (page === 'review') $('#app').innerHTML = shell(reviewView());
  else if (page === 'settings') $('#app').innerHTML = shell(await settingsView());
  applyPreferences();
  if (page === 'practice' && activeAttempt?.status === 'in-progress') { bindPracticeInputs(); startPracticeTicker(); }
  if (page === 'practice' && activeAttempt?.status === 'in-progress' && ['exam','section','revision','quick-practice'].includes(activeAttempt.kind)) bindPdfWorkspace().catch(error => toast(error.message || 'PDF viewer could not start.','error'));
  if (page === 'writing' && activeWritingId) bindWritingEditor();
  if (page === 'speaking' && activeSpeakingId) bindSpeakingScreen();
}

async function dashboardView() {
  const xp = Number(settings.xp || 0); const rank = rankFor(xp); const activity = activitySummary(attempts, settings);
  const revisionStreak=revisionStreakSummary(attempts,{restDays:settings.restDays||[],shieldDays:settings.streakShieldDays||[]});
  const completedExams = new Set(attempts.filter(a => a.kind === 'exam' && a.status === 'completed').map(a => a.examId)).size;
  const latestScored=[...attempts].filter(a=>Number.isFinite(a.percent)).sort((a,b)=>(b.finishedAt||b.startedAt)-(a.finishedAt||a.startedAt))[0];
  const recent = [...attempts].sort((a,b)=>(b.finishedAt||b.startedAt)-(a.finishedAt||a.startedAt)).slice(0,5);
  const flagged = reviewItems.filter(item => !item.resolved).length;
  const urgentCount=mistakes.filter(item=>item.status==='urgent').length;
  const reinforcementCount=mistakes.filter(item=>item.status==='reinforcement').length;
  const masteredCount=mistakes.filter(item=>item.masteryCount>0).length;
  const achievements=[['First paper',completedExams>0],['Writing portfolio',attempts.some(a=>a.kind==='writing')],['Speaking portfolio',attempts.some(a=>a.kind==='speaking')],['Seven-day streak',activity.streak>=7],['Perfect section',attempts.some(a=>a.percent===100)]];
  const continueCard = activeAttempt?.status === 'in-progress' ? `<div class="resume-banner"><div><span class="eyebrow">SESSION IN PROGRESS</span><h2>${esc(activeAttempt.title || 'Practice session')}</h2><p>${Object.keys(activeAttempt.answers || {}).length} answers saved · timer ${activeAttempt.timer?.running ? 'running':'paused'}</p></div><button class="button primary" data-action="resume-attempt">Resume session</button></div>` : '';
  const week = activity.recent.map(day=>`<div class="week-day"><span>${new Date(day.date).toLocaleDateString(undefined,{weekday:'short'}).slice(0,2)}</span><i class="${day.active?'done':''}"></i></div>`).join('');
  return `${continueCard}<div class="welcome-row"><div><p class="eyebrow">YOUR STUDY SPACE</p><h2 class="welcome-title">Good ${new Date().getHours()<12?'morning':new Date().getHours()<18?'afternoon':'evening'}${settings.name ? `, ${esc(settings.name)}`:''}.</h2><p class="muted">Build steady progress across papers, skills, and your own practice.</p></div><button class="button primary" data-action="navigate" data-page="library">Browse examination library <span>→</span></button></div>
    <div class="metric-grid">${metric('Current rank',esc(rank.name),`${xp.toLocaleString()} XP · ${wallet.balance.toLocaleString()} coins`,'✦')}${metric('Practice streak',`${activity.streak} day${activity.streak===1?'':'s'}`,`Daily goal · ${activity.goal} min`,'◷')}${metric('Completed papers',completedExams,`${attempts.filter(a=>a.status==='completed').length} completed sessions`,'▤')}${metric('Latest scored result',latestScored?`${Math.round(latestScored.percent)}%`:'—',latestScored?esc(latestScored.title):'Submit an automatically marked session','↗')}</div>
    <div class="dashboard-grid"><div class="dashboard-main">${card('Practice by skill',`<div class="skill-grid">${[['reading','Reading lab','Passage analysis','▧'],['listening','Listening lab','Audio practice','◖'],['grammar','Lexico-grammar','Precision and range','Aa'],['writing','Writing studio','Draft and refine','✎'],['speaking','Speaking studio','Prepare and record','◉']].map(([p,t,d,i])=>`<button class="skill-card" data-action="navigate" data-page="${p}"><span class="skill-icon">${i}</span><span><b>${t}</b><small>${d}</small></span><span class="arrow">↗</span></button>`).join('')}</div>`)}
      ${card('Recent sessions',recent.length?`<div class="table-wrap"><table><thead><tr><th>Session</th><th>Completed</th><th>Result</th></tr></thead><tbody>${recent.map(a=>`<tr><td><b>${esc(a.title || 'Practice session')}</b><small>${esc(a.skill || a.kind || 'Study')}</small></td><td>${dateLabel(a.finishedAt||a.startedAt)}</td><td>${a.percent===undefined?'Unscored':`${Math.round(a.percent)}%`}</td></tr>`).join('')}</tbody></table></div>`:empty('No sessions yet','Import a paper or start a custom writing or speaking task.'))}</div>
      <div class="dashboard-side">${card('Your week',`<div class="week-strip">${week}</div><p class="muted small">Practice days are based on completed sessions. Rest days do not remove earned progress.</p><div class="summary-stat"><span>Revision streak</span><b>${revisionStreak.current} day${revisionStreak.current===1?'':'s'}</b></div><div class="summary-stat"><span>Longest revision streak</span><b>${revisionStreak.longest} day${revisionStreak.longest===1?'':'s'}</b></div><div class="goal-line"><span>Next rank · ${rank.next?esc(rank.next.name):'Top rank'}</span><span>${rank.next?`${Math.max(0,rank.next.xp-xp)} XP to go`:'Complete'}</span></div><div class="progress-track"><i style="width:${rank.next?Math.min(100,Math.round((xp-rank.xp)/(rank.next.xp-rank.xp)*100)):100}%"></i></div>`)}
      ${card('Review focus',`<div class="review-count"><strong>${flagged}</strong><span>open review items</span></div><p class="muted small">Flagged questions and automatic mistake history stay available for revision.</p><div class="button-column"><button class="button danger-outline full" data-action="navigate" data-page="urgent">Urgent Revision · ${urgentCount}</button><button class="button soft full" data-action="navigate" data-page="reinforcement">Reinforcement · ${reinforcementCount}</button><button class="button text-button full" data-action="navigate" data-page="mastered">Mastered archive · ${masteredCount}</button><button class="button text-button full" data-action="navigate" data-page="review">Open flag queue →</button></div>`)}
      ${card('Quick Practice',`<p class="muted small">A short, varied set from answerable questions in your imported papers.</p><div class="button-column"><button class="button primary full" data-action="start-quick-default">Start a balanced mix →</button><button class="button text-button full" data-action="navigate" data-page="quick-practice">Customise session</button></div>`)}
      ${card('Personalise Arena',`<p class="muted small">View themes, avatar details, and optional practice utilities.</p><button class="button soft full" data-action="navigate" data-page="shop">Open the Shop →</button>`)}
      ${card('Your library',`<div class="library-teaser"><strong>${exams.length}</strong><span>examinations<br>imported locally</span></div><button class="button soft full" data-action="navigate" data-page="import">Import an examination <span>→</span></button>`)}
      ${card('Skill snapshot',`<div>${['reading','listening','lexico-grammar','writing','speaking'].map(skill=>`<div class="skill-performance"><div><b>${esc(skill)}</b><small>Marked answers</small></div><div class="performance-meter"><i style="width:${skillPercent(skill)??0}%"></i></div><strong>${skillPercent(skill)===null?'—':`${skillPercent(skill)}%`}</strong></div>`).join('')}</div>`)}
      ${card('Achievements',`<div class="achievement-list">${achievements.map(([label,on])=>`<span class="achievement ${on?'unlocked':''}"><i>${on?'✦':'○'}</i>${label}</span>`).join('')}</div>`)}</div></div>`;
}

function allExamQuestions(exam) {
  const rows=[]; for (const section of exam.sections||[]) for (const task of section.tasks||[]) for (const question of task.questions||[]) rows.push({examId:exam.id,examTitle:exam.title,section,task,question}); return rows;
}
function skillPercent(skill) {
  const rows=attempts.flatMap(a=>a.results?.rows||[]).filter(row=>row.skill===skill&&row.earned!==null&&row.max>0);
  if(!rows.length)return null;return Math.round(100*rows.reduce((sum,row)=>sum+row.earned,0)/rows.reduce((sum,row)=>sum+row.max,0));
}
function libraryView() {
  const list = [...exams].sort((a,b)=>Number(b.year||0)-Number(a.year||0));
  return `<div class="page-intro"><div><p class="eyebrow">AUTHENTIC MATERIAL, KEPT IN ORDER</p><h2>Examination library</h2><p class="muted">Search by title, issuing authority, institution, competition, year, round, date, subject, or question text. Each paper keeps its source metadata and original task sequence.</p></div><button class="button primary" data-action="navigate" data-page="import">＋ Import paper</button></div>
  <div class="filter-row"><label class="search-box"><span>⌕</span><input id="library-search" placeholder="Search title, year, source, or tag" autocomplete="off"></label><select id="library-skill"><option value="">All skills</option>${['reading','listening','lexico-grammar','writing','speaking','mixed'].map(s=>`<option>${s}</option>`).join('')}</select><select id="library-status"><option value="">Any completion status</option><option value="completed">Completed</option><option value="new">Not completed</option></select><select id="library-sort"><option value="year">Newest year</option><option value="title">Title</option><option value="imported">Recently imported</option><option value="performance">Highest overall score</option><option value="performance-low">Lowest overall score</option><option value="section-high">Highest selected section</option><option value="section-low">Lowest selected section</option></select><select id="library-score-section" aria-label="Performance score section"><option value="overall">Overall examination score</option>${exams.flatMap(exam=>(exam.sections||[]).map(section=>`<option value="${esc(`${exam.id}::${section.id}`)}">${esc(exam.title)} · ${esc(section.title)}</option>`)).join('')}</select></div>
  <div id="library-results">${list.length?`<div class="exam-grid">${list.map(examCard).join('')}</div>`:empty('Your library is ready','Import authentic examination JSON or HSG Pack files. No exam questions are bundled as official content.','<button class="button primary" data-action="navigate" data-page="import">Open Import Centre</button>')}</div>`;
}
function examCard(exam) {
  const qs=countQuestions(exam); const skills=[...new Set((exam.sections||[]).map(s=>s.skill).filter(Boolean))];
  const done=attempts.some(a=>a.examId===exam.id&&a.kind==='exam'&&a.status==='completed'); const fav=!!exam.favorite;
  const authority=exam.issuingAuthority||exam.institution||exam.province;
  const competition=exam.competitionName||exam.competition;
  return `<article class="exam-card"><div class="exam-card-top"><span class="exam-year">${esc(exam.year ?? 'Year n/a')}</span><button class="icon-button small-icon" data-action="favorite-exam" data-id="${esc(exam.id)}" title="${fav?'Remove favourite':'Add favourite'}">${fav?'★':'☆'}</button></div><h3>${esc(exam.title)}</h3><p class="muted">${esc(exam.examinationType||'Examination')}${authority?` · ${esc(authority)}`:''}${exam.source?` · ${esc(exam.source)}`:''}</p>${competition||exam.round||exam.examDate||exam.subject?`<p class="muted small">${[competition,exam.round,exam.subject,exam.examDate&&dateLabel(exam.examDate)].filter(Boolean).map(esc).join(' · ')}</p>`:''}<div class="tag-row">${skills.map(s=>`<span class="tag">${esc(s)}</span>`).join('')}<span class="tag">${qs} questions</span>${done?'<span class="tag done-tag">Completed</span>':''}</div><div class="exam-meta">${exam.totalDurationMinutes?`<span>◷ ${exam.totalDurationMinutes} min</span>`:''}${exam.totalMarks?`<span>◎ ${exam.totalMarks} marks</span>`:''}<span>Imported ${dateLabel(exam.importedAt)}</span></div><div class="exam-actions"><button class="button primary" data-action="start-exam" data-id="${esc(exam.id)}">Start full paper</button><button class="button soft" data-action="exam-details" data-id="${esc(exam.id)}">Details</button><button class="button text-button" data-action="export-exam" data-id="${esc(exam.id)}">Export</button></div></article>`;
}

function importView() {
  const preview = pendingImport ? importPreview() : '';
  return `<div class="page-intro"><div><p class="eyebrow">VERSIONED CONTENT PACKAGES</p><h2>Import centre</h2><p class="muted">Add a text-only JSON paper or an HSG Pack. Validation runs before anything is written to your library.</p></div></div>
    <div class="import-grid"><section class="card import-drop" id="drop-zone"><div class="upload-mark">⇧</div><h3>Bring in an examination package</h3><p class="muted">Drop a .json or .hsgpack here, or choose a file from your device.</p><div class="button-row"><label class="button primary file-button">Choose package<input id="package-file" type="file" accept=".json,.hsgpack,.zip,application/json,application/zip"></label><button class="button soft" data-action="load-sample">Preview fictional sample</button></div><small>Schema ${'1.0.0'} · Content stays in this browser</small></section>
    <aside class="card format-card"><h3>Package checks</h3><ul class="check-list"><li>Stable IDs and supported schema version</li><li>Section, task, and question structure</li><li>Explicit marking rule on each question</li><li>Media file and answer key warnings</li><li>Duplicate IDs and safe re-import handling</li></ul><button class="text-link" data-action="download-schema">Download schema JSON →</button></aside></div>
    ${importDocumentManagerView()}
    ${preview}<section class="card import-guide"><div><span class="eyebrow">NEED THE FORMAT?</span><h3>One schema for every source</h3><p class="muted">Papers remain data packages. The practice interface does not contain paper-specific question logic.</p></div><div class="guide-links"><button class="button soft" data-action="download-doc" data-file="IMPORT_FORMAT.md">Import format guide</button><button class="button soft" data-action="download-doc" data-file="README.md">Project README</button></div></section>`;
}
function importDocumentManagerView() {
  const examOptions = examId => `<option value="">Keep unattached</option>${exams.map(exam => `<option value="${esc(exam.id)}" ${examId===exam.id?'selected':''}>${esc(exam.title)} · ${esc(exam.year ?? '')}</option>`).join('')}`;
  return `<section class="card pdf-manager" id="pdf-drop-zone"><div class="side-card-heading"><div><span class="eyebrow">ORIGINAL SOURCE DOCUMENTS</span><h3>Local PDF library</h3><p class="muted small">PDFs remain separate from exam manifests and are stored only in this browser. You can also drop a PDF here.</p></div><label class="button primary file-button">Import PDF<input id="pdf-file" type="file" accept=".pdf,application/pdf"></label></div>
    ${documents.length ? `<div class="pdf-document-list">${documents.map(document => `<article class="pdf-document-row"><div><b>${esc(document.fileName)}</b><small>${document.pageCount ? `${document.pageCount} pages · ` : ''}${formatBytes(document.size)} · ${document.examId ? `Attached to ${esc(exams.find(exam => exam.id === document.examId)?.title || 'Unavailable examination')}` : 'Not attached'}</small></div><label>Examination<select id="pdf-association-${esc(document.id)}" data-pdf-association data-pdf-id="${esc(document.id)}">${examOptions(document.examId)}</select></label><button class="button danger-outline" data-action="delete-pdf" data-id="${esc(document.id)}">Delete</button></article>`).join('')}</div>` : empty('No source PDFs yet','Import an original paper PDF here, then attach it to its exam when ready.')}</section>`;
}
function importPreview() {
  const pkg=pendingImport.manifest; const exam=asExam(pkg); const v=pendingImport.validation; const existing=exams.find(e=>e.id===exam?.id);
  const warnings=v.warnings||[]; const errorList=v.errors||[];
  return `<section class="card preview-card"><div class="preview-heading"><div><span class="eyebrow">PACKAGE PREVIEW</span><h3>${esc(exam?.title||'Unknown paper')}</h3><p class="muted">${esc(exam?.examinationType||'')} ${exam?.year?`· ${esc(exam.year)}`:''}${exam?.source?` · ${esc(exam.source)}`:''}</p></div><span class="validation-pill ${v.ok?'valid':'invalid'}">${v.ok?'✓ Validated':'! Needs correction'}</span></div>
    <div class="preview-metrics"><div><b>${v.sectionCount||0}</b><span>sections</span></div><div><b>${v.questionCount||0}</b><span>questions</span></div><div><b>${(pendingImport.assets||new Map()).size}</b><span>embedded assets</span></div><div><b>${warnings.length}</b><span>warnings</span></div></div>
    ${existing?`<div class="notice warn">An examination with this stable ID already exists. Confirming will replace its content while keeping earlier attempt history.</div>`:''}
    ${errorList.length?`<div class="issue-list error-list"><h4>Validation errors</h4>${errorList.map(e=>`<p><b>${esc(e.path)}</b> — ${esc(e.message)}</p>`).join('')}</div>`:''}
    ${warnings.length?`<details class="issue-list warning-list" open><summary>${warnings.length} warnings to review</summary>${warnings.map(w=>`<p><b>${esc(w.path)}</b> — ${esc(w.message)}</p>`).join('')}</details>`:'<p class="success-copy">No answer-key, transcription, or media warnings found.</p>'}
    <div class="button-row end-row"><button class="button soft" data-action="clear-import">Clear preview</button><button class="button primary" data-action="confirm-import" ${v.ok?'':'disabled'}>Save to library</button></div></section>`;
}

function builderView() {
  const rows=exams.flatMap(allExamQuestions);
  return `<div class="page-intro"><div><p class="eyebrow">MIX TASKS ACROSS PAPERS</p><h2>Session builder</h2><p class="muted">Select questions for a focused drill. Saved session presets can be repeated later.</p></div><button class="button soft" data-action="builder-save">Save preset</button></div>
    <div class="builder-controls card"><label>Session name<input id="builder-name" value="Custom practice" maxlength="100"></label><label>Practice skill<select id="builder-skill"><option value="mixed">Mixed</option><option value="reading">Reading</option><option value="listening">Listening</option><option value="lexico-grammar">Lexico-grammar</option></select></label><label>Mode<select id="builder-mode"><option value="learning">Learning mode</option><option value="exam">Exam simulation</option></select></label><label>Timer (minutes)<input id="builder-duration" type="number" min="0" max="600" value="0"></label></div>
    <div class="builder-toolbar"><label class="search-box"><span>⌕</span><input id="builder-search" placeholder="Filter selected papers"></label><button class="button soft" data-action="builder-select-visible">Select visible</button><button class="button soft" data-action="builder-clear">Clear selection</button><span id="builder-selected-count">0 selected</span><button class="button primary" data-action="builder-start" ${rows.length?'':'disabled'}>Start selected tasks →</button></div>
    <div class="builder-question-list" id="builder-questions">${rows.length?rows.map((row,i)=>`<label class="builder-question" data-search="${esc((row.examTitle+' '+row.section.title+' '+row.task.title+' '+row.question.prompt).toLowerCase())}"><input type="checkbox" class="builder-check" value="${esc(row.question.id)}" data-exam="${esc(row.examId)}"><span class="builder-q-index">${String(i+1).padStart(2,'0')}</span><span class="builder-q-body"><b>${esc(row.task.title)} · ${esc(row.question.type)}</b><small>${esc(row.question.prompt)}</small></span><span class="builder-source">${esc(row.examTitle)}</span></label>`).join(''):empty('No questions to select','Import an examination package to start building mixed practice sessions.','<button class="button soft" data-action="navigate" data-page="import">Go to Import Centre</button>')}</div>`;
}

const labSkill = () => page==='reading'?'reading':page==='listening'?'listening':page==='grammar'?'lexico-grammar':'reading';
function practiceView() {
  if (activeAttempt?.status === 'completed') return resultsView();
  if (activeAttempt?.status === 'in-progress') return attemptView();
  const skill=labSkill(); const choices=exams.flatMap(e=>allExamQuestions(e).filter(row=>row.section.skill===skill));
  return `<div class="lab-tabs">${[['reading','Reading'],['listening','Listening'],['grammar','Lexico-grammar']].map(([id,label])=>`<button class="lab-tab ${page===id?'active':''}" data-action="navigate" data-page="${id}">${label}</button>`).join('')}</div><div class="page-intro"><div><p class="eyebrow">${skill==='reading'?'PASSAGES AND ARGUMENTS':skill==='listening'?'AUDIO AND DETAIL':'FORM, MEANING, PRECISION'}</p><h2>${skill==='reading'?'Reading lab':skill==='listening'?'Listening lab':'Lexico-grammar lab'}</h2><p class="muted">Choose a task from your imported library. Use practice mode for review or exam simulation for a timed run.</p></div></div>
  ${choices.length?`<div class="task-choice-list">${exams.flatMap(e=>allExamQuestions(e).filter(r=>r.section.skill===skill).map(r=>`<article class="task-choice card"><div class="task-choice-icon">${skill==='reading'?'▧':skill==='listening'?'◖':'Aa'}</div><div><h3>${esc(r.task.title)}</h3><p class="muted">${esc(e.title)} · ${r.task.questions.length} questions · ${esc(r.section.title)}</p></div><button class="button primary" data-action="start-task" data-exam="${esc(e.id)}" data-task="${esc(r.task.id)}">Start task →</button></article>`)).join('')}</div>`:empty(`No ${skill==='lexico-grammar'?'lexico-grammar':skill} tasks yet`,`Import papers with ${skill} sections to populate this lab.`,'<button class="button soft" data-action="navigate" data-page="import">Import a paper</button>')}`;
}

function flattenAttemptQuestions() {
  if (!activeAttempt) return [];
  if (Array.isArray(activeAttempt.questionRows)) return activeAttempt.questionRows;
  const exam=exams.find(e=>e.id===activeAttempt.examId); if (!exam) return [];
  return allExamQuestions(exam).filter(row=>activeAttempt.questionIds.includes(row.question.id)).map(row=>({...row,key:`${row.examId}::${row.question.id}`}));
}
function contentHtml(content, exam = null) {
  if (typeof content==='string') return `<div class="passage-text">${esc(content).replace(/\n\n/g,'</p><p>').replace(/\n/g,'<br>')}</div>`;
  if (!Array.isArray(content)) return '';
  return content.map(block=>{
    if (typeof block==='string') return `<p>${esc(block)}</p>`;
    if (block.type==='heading') return `<h3>${esc(block.text)}</h3>`;
    if (block.type==='paragraph') return `<p>${block.label?`<b>(${esc(block.label)})</b> `:''}${esc(block.text||'')}</p>`;
    if (block.type==='list') return `<ul>${(block.items||[]).map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`;
    if (block.type==='table') return `<div class="table-wrap"><table>${(block.rows||[]).map((row,i)=>`<tr>${row.map(cell=>i===0?`<th>${esc(cell)}</th>`:`<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</table></div>`;
    if (block.type==='quote') return `<blockquote>${esc(block.text||'')}</blockquote>`;
    if (block.type==='image') { const path=block.asset?.path||block.path;const asset=exam?.packageAssets?.find(item=>item.path===path);if(!asset)return `<div class="notice warn">Image unavailable: ${esc(path||'unreferenced image')}</div>`;let url=assetUrls.get(`${exam.id}:${path}`);if(!url){url=URL.createObjectURL(asset.blob);assetUrls.set(`${exam.id}:${path}`,url);}return `<figure><img src="${esc(url)}" alt="${esc(block.alt||block.text||'Examination image')}"><figcaption>${esc(block.caption||'')}</figcaption></figure>`; }
    return `<p>${esc(block.text||'')}</p>`;
  }).join('');
}
function utilityCount(id) { return Number(inventory.find(item=>item.id===id)?.quantity||0); }
function hintTokenControl(question,key,eliminated=[]) {
  const supported=['single-choice','true-false-not-given','multiple-select'].includes(question.type);
  if(!supported||!practiceUtilitiesAllowed(activeAttempt))return '';
  if(eliminated.length)return `<p class="hint-feedback" role="status">Hint used: one distractor has been eliminated.</p>`;
  const quantity=utilityCount('utility-hint-token');
  return `<button class="button text-button hint-token-button" data-action="use-hint-token" data-id="${esc(key)}" ${quantity?'':'disabled'}>Use Hint Token · ${quantity}</button>`;
}
function practiceUtilityControls() {
  if(!practiceUtilitiesAllowed(activeAttempt))return '';
  const timed=Number(activeAttempt.timer?.durationSec)>0;
  const freezeActive=Number(activeAttempt.timer?.freezeUntil)>Date.now();
  const protectionCount=utilityCount('utility-combo-protection');
  return `<div class="practice-utility-bar"><span>Optional tools</span>${timed?`<button class="button soft" data-action="use-time-extension" ${utilityCount('utility-time-extension')?'':'disabled'}>+30 seconds · ${utilityCount('utility-time-extension')}</button><button class="button soft" data-action="use-focus-freeze" ${utilityCount('utility-focus-freeze')&&activeAttempt.timer.running&&!freezeActive?'':'disabled'}>${freezeActive?'Focus Freeze active':'Focus Freeze · '+utilityCount('utility-focus-freeze')}</button>`:''}${protectionCount?`<button class="button ${activeAttempt.comboProtectionOptIn?'primary':'soft'}" data-action="toggle-combo-protection" aria-pressed="${!!activeAttempt.comboProtectionOptIn}">${activeAttempt.comboProtectionOptIn?'Combo protection on':'Enable combo protection'} · ${protectionCount}</button>`:''}</div>`;
}
function answerControl(question, answer, key = question.id) {
  const type=question.type; const opts=question.options||[];
  const eliminated=(activeAttempt?.eliminatedOptions?.[key]||[]).map(String);
  const hint=hintTokenControl(question,key,eliminated);
  if (['single-choice','true-false-not-given'].includes(type)) return `${hint}<div class="answer-options">${opts.map((option,i)=>{const value=typeof option==='object'?option.value:option;const label=typeof option==='object'?option.label:option;const hidden=eliminated.includes(String(value));return `<label class="answer-option ${String(answer)===String(value)?'selected':''} ${hidden?'hint-eliminated':''}"><input type="radio" data-answer-question="${esc(key)}" name="answer-${esc(key)}" value="${esc(value)}" ${String(answer)===String(value)?'checked':''} ${hidden?'disabled':''}><span class="option-letter">${String.fromCharCode(65+i)}</span><span>${esc(label)}${hidden?' · eliminated':''}</span></label>`}).join('')}</div>`;
  if (type==='multiple-select') return `${hint}<div class="answer-options">${opts.map((option,i)=>{const value=typeof option==='object'?option.value:option;const label=typeof option==='object'?option.label:option;const on=Array.isArray(answer)&&answer.map(String).includes(String(value));const hidden=eliminated.includes(String(value));return `<label class="answer-option ${on?'selected':''} ${hidden?'hint-eliminated':''}"><input type="checkbox" data-answer-question="${esc(key)}" value="${esc(value)}" ${on?'checked':''} ${hidden?'disabled':''}><span class="option-letter">${String.fromCharCode(65+i)}</span><span>${esc(label)}${hidden?' · eliminated':''}</span></label>`}).join('')}</div>`;
  if (['matching','paragraph-matching','matching-headings','ordering'].includes(type) && Array.isArray(question.items)) return `<div class="matching-list">${question.items.map((item,i)=>{const itemLabel=typeof item==='string'?item:item.label||item.text||`Item ${i+1}`;return `<label>${esc(itemLabel)}<select data-answer-question="${esc(key)}" data-match-index="${i}"><option value="">Choose…</option>${(question.options||[]).map(op=>{const optionValue=typeof op==='object'?op.value:op;const optionLabel=typeof op==='object'?op.label:op;return `<option value="${esc(optionValue)}" ${String(answer?.[i]??'')===String(optionValue)?'selected':''}>${esc(optionLabel)}</option>`;}).join('')}</select></label>`;}).join('')}</div>`;
  if (Array.isArray(question.blanks) && question.blanks.length) return `<div class="blanks-list">${question.blanks.map((blank,i)=>`<label><span>${esc(blank.label||blank.prompt||`Blank ${i+1}`)}</span><input data-answer-question="${esc(key)}" data-blank-index="${i}" value="${esc(Array.isArray(answer)?answer[i]||'':'')}" autocomplete="off"></label>`).join('')}</div>`;
  return `<textarea class="answer-text" data-answer-question="${esc(key)}" rows="2" placeholder="Write your answer">${esc(answer)}</textarea>`;
}
function attemptView() {
  const rows=flattenAttemptQuestions(); const exam=exams.find(e=>e.id===activeAttempt.examId);
  if (['exam','section','revision','quick-practice'].includes(activeAttempt.kind)) return examWorkspaceView(rows);
  const isReading=rows.some(row=>row.section.skill==='reading'&&row.task.content);
  const media=renderAttemptMedia(rows);
  const answered=new Set(Object.keys(activeAttempt.answers||{}));
  const timed=(activeAttempt.timer?.durationSec||0)>0;
  return `<div class="attempt-head"><div><span class="eyebrow">${esc(activeAttempt.mode==='exam'?'EXAM SIMULATION':'LEARNING MODE')}</span><h2>${esc(activeAttempt.title)}</h2><p class="muted">${esc(exam?.title||'Custom session')} · ${rows.length} questions</p></div><div class="attempt-head-actions"><div class="timer-chip"><span>${timed?'TIME LEFT':'UNTIMED'}</span><strong id="practice-clock">${timed?timeLabel(activeAttempt.timer?.remainingSec||0):'—'}</strong></div><button class="button soft" data-action="timer-toggle" ${timed?'':'disabled'}>${activeAttempt.timer?.running?'Pause timer':'Start timer'}</button>${timed?`<button class="button soft" data-action="timer-reset">Reset</button>`:''}<button class="button primary" data-action="submit-attempt">Submit session</button></div></div><details class="question-map"><summary>Question map · ${answered.size} of ${rows.length} answered</summary><div>${rows.map((row,index)=>{const key=row.key||`${row.examId}::${row.question.id}`;return `<button class="${answered.has(key)?'answered':''} ${(activeAttempt.flagged||[]).includes(key)?'flagged':''}" data-action="jump-question" data-id="${esc(key)}">${row.question.number??index+1}</button>`}).join('')}<button class="button text-button" data-action="jump-unanswered">Next unanswered</button></div></details>${media}
    ${isReading?`<div class="practice-split"><section class="passage-pane card"><div class="pane-title"><span class="eyebrow">SOURCE PASSAGES</span><button class="button text-button" data-action="font-up">A＋</button><button class="button text-button" data-action="font-down">A−</button></div>${renderReadingPassages(rows,exam)}</section><div class="question-pane">${rows.map((r,i)=>questionCard(r,i)).join('')}</div></div>`:`<div class="question-pane all-questions">${renderQuestionGroups(rows,exam)}</div>`}
    <div class="submit-bar"><span><b id="answered-count">${Object.keys(activeAttempt.answers||{}).length}</b> of ${rows.length} answered</span><button class="button soft" data-action="flag-unanswered">Flag unanswered</button><button class="button primary" data-action="submit-attempt">Submit session →</button></div>`;
}
function taskKey(row) { return `${row.examId}::${row.section.id}::${row.task.id}`; }
function rowPage(row) { return Number(row.task.pageStart || row.section.pageStart || row.question.sourcePage || 1); }
function sourceDocumentFor(row) {
  const exam = exams.find(item => item.id === row.examId);
  const id = row.task.sourceDocumentId || row.section.sourceDocumentId || row.question.sourceDocumentId || exam?.sourceDocumentId || exam?.sourceDocumentIds?.[0];
  return (id && documents.find(item => item.id === id)) || documents.find(item => item.examId === row.examId) || null;
}
function boundedDocumentPage(documentRecord, value) {
  const pageNumber=Math.max(1,Number(value)||1);
  return documentRecord?.pageCount?Math.min(pageNumber,documentRecord.pageCount):pageNumber;
}
function rowDocumentPage(row, value = rowPage(row)) { return boundedDocumentPage(sourceDocumentFor(row),value); }
function sourceDocumentReference(document, path = document.packagePath) {
  return { id:document.id,title:document.title||document.fileName,fileName:document.fileName,mimeType:'application/pdf',pageCount:document.pageCount||undefined,...(path?{path}:{}) };
}
function examWorkspaceView(rows) {
  if (!rows.length) return empty('No questions in this examination','Return to the library and import a paper with questions.');
  activeAttempt.view ||= { selectedTaskKey:taskKey(rows[0]), page:rowDocumentPage(rows[0]), panelWidth:Number(settings.pdfPaneWidth)||48, mobilePanel:'answers' };
  if (!rows.some(row => taskKey(row) === activeAttempt.view.selectedTaskKey)) activeAttempt.view.selectedTaskKey = taskKey(rows[0]);
  const currentRows = rows.filter(row => taskKey(row) === activeAttempt.view.selectedTaskKey);
  const row = currentRows[0] || rows[0];
  const exam = exams.find(item => item.id === row.examId);
  const doc = documents.find(item => item.id === activeAttempt.view.documentId) || sourceDocumentFor(row);
  activeAttempt.view.documentId ||= doc?.id || null;
  if(doc?.pageCount)activeAttempt.view.page=boundedDocumentPage(doc,activeAttempt.view.page||rowPage(row));
  const sections = new Map();
  for (const item of rows) {
    const key = `${item.examId}::${item.section.id}`;
    if (!sections.has(key)) sections.set(key, { examId:item.examId, section:item.section, tasks:new Map() });
    const section = sections.get(key);
    if (!section.tasks.has(taskKey(item))) section.tasks.set(taskKey(item), []);
    section.tasks.get(taskKey(item)).push(item);
  }
  const outline = [...sections.values()].map(group => {
    const sourceExam = exams.find(item => item.id === group.examId);
    const sectionRows = [...group.tasks.values()].flat();
    const answered = sectionRows.filter(item => Object.hasOwn(activeAttempt.answers || {}, item.key || `${item.examId}::${item.question.id}`)).length;
    const flagged = sectionRows.filter(item => (activeAttempt.flagged||[]).includes(item.key||`${item.examId}::${item.question.id}`)).length;
    return `<details class="exam-outline-section" data-section-key="${esc(`${group.examId}::${group.section.id}`)}" open><summary><span>${esc(group.section.title)}</span><small class="exam-section-progress">${answered}/${sectionRows.length} answered · ${sectionRows.length-answered} unanswered · ${flagged} flagged</small></summary>${sourceExam && activeAttempt.examIds?.length > 1 ? `<p class="exam-outline-source">${esc(sourceExam.title)}</p>` : ''}${[...group.tasks.entries()].map(([key, taskRows]) => {
      const task = taskRows[0].task;
      const done = taskRows.filter(item => Object.hasOwn(activeAttempt.answers || {}, item.key || `${item.examId}::${item.question.id}`)).length;
      const taskFlagged = taskRows.filter(item => (activeAttempt.flagged||[]).includes(item.key||`${item.examId}::${item.question.id}`)).length;
      const start = Number(task.pageStart || group.section.pageStart || taskRows[0].question.sourcePage || 0);
      const end = Number(task.pageEnd || start || 0);
      return `<div class="exam-outline-part"><button class="exam-part-button ${key===activeAttempt.view.selectedTaskKey?'active':''}" data-action="select-exam-part" data-task-key="${esc(key)}" data-page="${start||''}"><span><b>${esc(task.title)}</b><small class="exam-part-progress">${start?`PDF ${start}${end&&end!==start?`–${end}`:''} · `:''}${done}/${taskRows.length} answered · ${taskRows.length-done} unanswered · ${taskFlagged} flagged</small></span></button>${taskRows.map((item,index) => { const qkey=item.key||`${item.examId}::${item.question.id}`;const hasAnswer=Object.hasOwn(activeAttempt.answers||{},qkey);const flagged=(activeAttempt.flagged||[]).includes(qkey);return `<button class="exam-outline-question ${hasAnswer?'answered':''} ${flagged?'flagged':''}" data-action="select-exam-question" data-task-key="${esc(key)}" data-id="${esc(qkey)}">${esc(item.question.number ?? index+1)}<i>${flagged?'⚑':hasAnswer?'✓':'·'}</i></button>`;}).join('')}</div>`;
    }).join('')}</details>`;
  }).join('');
  const timed=(activeAttempt.timer?.durationSec||0)>0;
  const heading=activeAttempt.kind==='revision'?'MIXED REVISION':activeAttempt.kind==='quick-practice'?'QUICK PRACTICE':'INTEGRATED EXAMINATION';
  const submitLabel=activeAttempt.kind==='revision'?'Submit revision':activeAttempt.kind==='quick-practice'?'Finish Quick Practice':'Submit examination';
  return `<div class="attempt-head exam-attempt-head"><div><span class="eyebrow">${heading}</span><h2>${esc(activeAttempt.title)}</h2><p class="muted">${esc(exam?.title||'Mixed session')} · ${rows.length} questions</p></div><div class="attempt-head-actions"><div class="timer-chip"><span>${timed?'TIME LEFT':'UNTIMED'}</span><strong id="practice-clock">${timed?timeLabel(activeAttempt.timer?.remainingSec||0):'—'}</strong></div><button class="button soft" data-action="timer-toggle" ${timed?'':'disabled'}>${activeAttempt.timer?.running?'Pause timer':'Start timer'}</button>${timed?`<button class="button soft" data-action="timer-reset">Reset</button>`:''}<button class="button primary" data-action="submit-attempt">${submitLabel}</button></div></div>
    ${practiceUtilityControls()}<div class="exam-mobile-tabs"><button class="${activeAttempt.view.mobilePanel==='pdf'?'active':''}" data-action="workspace-mobile-panel" data-panel="pdf">Source PDF</button><button class="${activeAttempt.view.mobilePanel!=='pdf'?'active':''}" data-action="workspace-mobile-panel" data-panel="answers">Answers</button></div>
    <div class="exam-workspace ${activeAttempt.view.pdfCollapsed?'pdf-collapsed':''}" data-mobile-panel="${esc(activeAttempt.view.mobilePanel||'answers')}" style="--pdf-pane-width:${Math.max(30,Math.min(70,Number(activeAttempt.view.panelWidth)||48))}%">
      <aside class="exam-outline card"><div class="exam-outline-heading"><span class="eyebrow">EXAM MAP</span><b>${esc(exam?.title||'Selected papers')}</b></div>${outline}</aside>
      <section class="pdf-panel card ${doc?'':'pdf-unavailable'}" id="pdf-panel" data-document-id="${esc(doc?.id||'')}" data-page="${Math.max(1,Number(activeAttempt.view.page)||rowPage(row))}">
        <div class="pdf-toolbar"><div class="pdf-toolbar-pages"><button class="icon-button" data-action="pdf-prev" aria-label="Previous page">‹</button><label>Page <input id="pdf-page-number" type="number" min="1" value="${Math.max(1,Number(activeAttempt.view.page)||rowPage(row))}" aria-label="PDF page number"></label><span>/ <b id="pdf-page-count">${doc?.pageCount||'—'}</b></span><button class="icon-button" data-action="pdf-next" aria-label="Next page">›</button></div><div class="pdf-toolbar-actions"><button class="button text-button" data-action="pdf-zoom-out">−</button><button class="button text-button" data-action="pdf-zoom-in">＋</button><button class="button text-button" data-action="pdf-fit-width">Fit width</button><button class="button text-button" data-action="pdf-fit-page">Fit page</button><button class="button text-button" data-action="pdf-fullscreen">Fullscreen</button><button class="button text-button" data-action="pdf-collapse">${activeAttempt.view.pdfCollapsed?'Show PDF':'Collapse PDF'}</button></div></div>
        ${doc?`<div class="pdf-search-row"><input id="pdf-search-input" type="search" placeholder="Search selectable PDF text"><button class="button soft" data-action="pdf-search">Find</button><span id="pdf-search-status" aria-live="polite"></span><small>${esc(doc.fileName)} · ${doc.pageCount||'Page count loading'}</small></div><div class="pdf-reader-layout"><nav class="pdf-thumbnails" id="pdf-thumbnails" aria-label="PDF page thumbnails"></nav><div class="pdf-viewer-container" id="pdf-viewer-container"><div class="pdf-viewer" id="pdf-viewer"></div></div></div><details class="pdf-annotation-panel"><summary>Notes for page ${Math.max(1,Number(activeAttempt.view.page)||rowPage(row))}</summary><textarea id="pdf-page-note" rows="2" placeholder="Private note for this page">${esc(annotationFor(doc.id,Math.max(1,Number(activeAttempt.view.page)||rowPage(row)))?.text||'')}</textarea><button class="button soft" data-action="save-pdf-note" data-document-id="${esc(doc.id)}">Save page note</button><small>Stored separately from the original PDF.</small></details>`:empty('No PDF attached','Import a source PDF in the Import Centre and attach it to this examination.','<button class="button soft" data-action="navigate" data-page="import">Manage source PDFs</button>')}
        <div class="pdf-layout-control"><label for="pdf-pane-width">PDF panel width</label><input id="pdf-pane-width" type="range" min="30" max="70" value="${Math.max(30,Math.min(70,Number(activeAttempt.view.panelWidth)||48))}"></div>
      </section>
      <section class="exam-answer-panel"><div class="exam-answer-heading"><div><span class="eyebrow">${esc(row.section.title)} · PART</span><h3>${esc(row.task.title)}</h3>${row.task.instructions?`<p class="muted small">${esc(row.task.instructions)}</p>`:''}</div><span class="exam-part-count">${currentRows.filter(item=>Object.hasOwn(activeAttempt.answers||{},item.key||`${item.examId}::${item.question.id}`)).length}/${currentRows.length} answered</span></div>${row.task.content?`<section class="card exam-task-context">${contentHtml(row.task.content,exam)}</section>`:''}${renderAttemptMedia(currentRows)}<div class="exam-answer-questions">${currentRows.map((item,index)=>questionCard(item,index)).join('')}</div><div class="submit-bar"><button class="button soft" data-action="previous-part">Previous part</button><span></span><button class="button soft" data-action="next-part">Next part →</button></div></section>
    </div>`;
}
function annotationFor(documentId, pageNumber) {
  return annotations.find(item => item.documentId === documentId && item.page === Number(pageNumber));
}
function focusExamQuestion(questionKey) {
  if (!questionKey) return;
  const card = window.document.getElementById(`q-${questionKey}`);
  card?.scrollIntoView({ behavior:'smooth', block:'center' });
  card?.querySelector('input,textarea,select')?.focus({ preventScroll:true });
}
async function disposePdfViewer() {
  const active = pdfViewerSession;
  pdfViewerSession = null;
  if (active?.thumbnails) active.thumbnails.disconnect();
  if (active?.viewer) {
    if (activeAttempt?.view && activeAttempt.view.documentId === active.documentId) activeAttempt.view.scale = active.viewer.scaleValue;
    await active.viewer.destroy().catch(() => {});
  }
}
async function bindPdfWorkspace() {
  const token = ++pdfMountToken;
  const panel = $('#pdf-panel');
  const pendingQuestion = activeAttempt?.view?.focusQuestionKey;
  if (!panel?.dataset.documentId) { if (pendingQuestion) { activeAttempt.view.focusQuestionKey=null; requestAnimationFrame(()=>focusExamQuestion(pendingQuestion)); } return; }
  const documentRecord = documents.find(item => item.id === panel.dataset.documentId);
  if (!documentRecord?.blob) { if (pendingQuestion) { activeAttempt.view.focusQuestionKey=null; requestAnimationFrame(()=>focusExamQuestion(pendingQuestion)); } return; }
  const container = $('#pdf-viewer-container');
  const viewerElement = $('#pdf-viewer');
  if (!container || !viewerElement) return;
  const { mountPdfViewer } = await import('./pdf-viewer.js');
  const viewer = await mountPdfViewer({
    container,
    viewer:viewerElement,
    blob:documentRecord.blob,
    page:Number(panel.dataset.page)||1,
    scale:activeAttempt.view?.scale||'page-width',
    onPageChange(pageNumber, pageCount) {
      if (token !== pdfMountToken || !activeAttempt?.view) return;
      activeAttempt.view.page = pageNumber;
      const input=$('#pdf-page-number');if(input)input.value=pageNumber;
      const total=$('#pdf-page-count');if(total)total.textContent=pageCount;
      const note=$('#pdf-page-note');if(note)note.value=annotationFor(documentRecord.id,pageNumber)?.text||'';
      const noteDetails=$('.pdf-annotation-panel summary');if(noteDetails)noteDetails.textContent=`Notes for page ${pageNumber}`;
      persistActive().catch(()=>{});
    },
    onScaleChange(scale) { if (token===pdfMountToken&&activeAttempt?.view&&scale) { activeAttempt.view.scale=scale; persistActive().catch(()=>{}); } },
    onFindState(state) {
      if (token !== pdfMountToken) return;
      const status=$('#pdf-search-status');if(!status)return;
      status.textContent=state.cleared?'':state.count?`${state.current||0} of ${state.count} matches`:'No matches found. Scanned pages without a text layer cannot be searched.';
    }
  });
  if (token !== pdfMountToken || !$('#pdf-viewer')) { await viewer.destroy(); return; }
  if(documentRecord.pageCount!==viewer.pageCount){documentRecord.pageCount=viewer.pageCount;await db.put('documents',documentRecord);}
  if(activeAttempt?.view?.documentId===documentRecord.id&&activeAttempt.view.page>viewer.pageCount){activeAttempt.view.page=viewer.pageCount;viewer.setPage(viewer.pageCount);}
  const thumbs=$('#pdf-thumbnails');
  const thumbnails = thumbs && 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) {
      const button=entry.target;thumbnails.unobserve(button);
      viewer.renderThumbnail(Number(button.dataset.page),$('canvas',button)).catch(()=>{});
    }
  }, { root:thumbs, rootMargin:'120px' }) : null;
  if (thumbs) {
    thumbs.replaceChildren();
    for (let pageNumber=1;pageNumber<=viewer.pageCount;pageNumber++) {
      const button=window.document.createElement('button');button.type='button';button.className=`pdf-thumbnail ${pageNumber===viewer.page?'active':''}`;button.dataset.page=pageNumber;button.dataset.action='pdf-select-page';button.setAttribute('aria-label',`Show PDF page ${pageNumber}`);
      button.innerHTML=`<canvas aria-hidden="true"></canvas><span>${pageNumber}</span>`;thumbs.append(button);
      if (thumbnails) thumbnails.observe(button);
      else viewer.renderThumbnail(pageNumber,$('canvas',button)).catch(()=>{});
    }
  }
  pdfViewerSession={documentId:documentRecord.id,viewer,thumbnails};
  if (pendingQuestion) {
    activeAttempt.view.focusQuestionKey=null;
    requestAnimationFrame(()=>focusExamQuestion(pendingQuestion));
  }
}
async function savePdfAnnotation(documentId) {
  const pageNumber=Number(activeAttempt?.view?.page)||1;
  const text=$('#pdf-page-note')?.value.trim()||'';
  const existing=annotationFor(documentId,pageNumber);
  if (!text && existing) {
    await db.remove('annotations',existing.id);
    annotations=annotations.filter(item=>item.id!==existing.id);
  } else if (text) {
    const annotation={id:existing?.id||uid('note'),documentId,page:pageNumber,type:'note',text,updatedAt:Date.now()};
    await db.put('annotations',annotation);
    annotations=[...annotations.filter(item=>item.id!==annotation.id),annotation];
  }
  toast(text?'Page note saved locally.':'Page note cleared.');
}
function renderReadingPassages(rows,exam) {
  const groups=new Map();for(const row of rows)if(row.section.skill==='reading'&&row.task.content)groups.set(`${row.examId}::${row.task.id}`,row);
  return [...groups.values()].map(row=>`<section class="passage-group"><span class="eyebrow">${esc(row.section.title)} · ${esc(row.task.title)}</span>${row.task.instructions?`<p class="muted small">${esc(row.task.instructions)}</p>`:''}${contentHtml(row.task.content,exams.find(item=>item.id===row.examId)||exam)}</section>`).join('');
}
function renderQuestionGroups(rows,exam) {
  const groups=new Map();for(const row of rows){const key=`${row.examId}::${row.section.id}::${row.task.id}`;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row);}
  let index=0;return [...groups.values()].map(group=>{const first=group[0];return `<section class="task-question-group"><div class="task-question-heading"><span class="eyebrow">${esc(first.section.title)} · ${esc(first.section.skill||'Practice')}</span><h3>${esc(first.task.title)}</h3>${first.task.instructions?`<p class="muted small">${esc(first.task.instructions)}</p>`:''}${first.task.content?contentHtml(first.task.content,exams.find(item=>item.id===first.examId)||exam):''}</div>${group.map(row=>questionCard(row,index++)).join('')}</section>`;}).join('');
}
function renderAttemptMedia(rows) {
  const tasks=new Map();for(const row of rows){if(row.section.skill==='listening')tasks.set(`${row.examId}::${row.task.id}`,row);}
  return [...tasks.values()].map(row=>{
    const refs=row.task.audio||[];const exam=exams.find(e=>e.id===row.examId);
    return refs.map((ref,index)=>{const path=typeof ref==='string'?ref:ref.path;const asset=exam?.packageAssets?.find(a=>a.path===path);
      if(!asset?.blob)return `<div class="notice warn">Audio unavailable for ${esc(row.task.title)}: ${esc(path||`segment ${index+1}`)}</div>`;
      let url=assetUrls.get(`${row.examId}:${path}`);if(!url){url=URL.createObjectURL(asset.blob);assetUrls.set(`${row.examId}:${path}`,url);}
      return `<div class="card audio-card"><div><span class="eyebrow">LISTENING AUDIO · ${index+1}</span><b>${esc(typeof ref==='object'?ref.title||row.task.title:row.task.title)}</b></div><audio controls preload="none" src="${esc(url)}" data-audio-path="${esc(path)}" ${activeAttempt.mode==='exam'?'data-restricted="true"':''}></audio>${row.task.transcript&&activeAttempt.mode==='learning'?`<details><summary>Reveal transcript</summary><p>${esc(row.task.transcript)}</p></details>`:''}</div>`;
    }).join('');
  }).join('');
}
function questionCard(row,index) {
  const q=row.question; const key=row.key||`${row.examId}::${q.id}`; const flagged=(activeAttempt.flagged||[]).includes(key); const answer=activeAttempt.answers?.[key];
  const imagePath=q.imageAsset?.path||q.imageAsset||q.diagram?.path||q.image?.path||q.image;
  const exam=exams.find(item=>item.id===row.examId);const asset=imagePath&&exam?.packageAssets?.find(item=>item.path===imagePath);
  let image='';if(asset?.blob){const cacheKey=`${row.examId}:${imagePath}`;let url=assetUrls.get(cacheKey);if(!url){url=URL.createObjectURL(asset.blob);assetUrls.set(cacheKey,url);}image=`<figure class="question-image"><img src="${esc(url)}" alt="${esc(q.imageAlt||q.diagram?.alt||'Question diagram')}"><figcaption>${esc(q.imageCaption||q.diagram?.caption||'')}</figcaption></figure>`;}else if(imagePath)image=`<div class="notice warn">Question image unavailable: ${esc(imagePath)}</div>`;
  return `<article class="question-card ${flagged?'flagged':''}" id="q-${esc(key)}"><div class="question-meta"><span class="question-num">${q.number??index+1}</span><span>${esc(q.type)}</span><span>${q.marks??1} mark${q.marks===1?'':'s'}</span><button class="flag-button" data-action="flag-question" data-id="${esc(key)}">${flagged?'⚑ Flagged':'⚐ Mark for review'}</button></div><h3>${esc(q.prompt)}</h3>${q.context?`<p class="question-context">${esc(q.context)}</p>`:''}${image}${q.sourcePage?`<small class="source-page">Source page ${esc(q.sourcePage)}</small>`:''}${answerControl(q,answer,key)}${q.explanation&&activeAttempt.mode!=='exam'?`<details class="explanation"><summary>Answer explanation</summary><p>${esc(q.explanation)}</p></details>`:''}</article>`;
}
function resultsView() {
  if (!activeAttempt?.results) return `<div class="page-intro"><div><h2>No submitted result</h2></div></div>`;
  const rows=activeAttempt.results.rows||[]; const correct=rows.filter(r=>r.status==='correct').length; const mistakes=rows.filter(r=>r.earned!==null&&r.earned<r.max);
  const breakdown=attemptBreakdown(activeAttempt);
  const retryableMistakes=activeAttempt.kind==='revision'?rows.filter(row=>row.earned!==null&&row.earned<row.max&&activeAttempt.questionRows?.find(source=>(source.key||`${source.examId}::${source.question.id}`)===row.key)?.mistakeId).map(row=>activeAttempt.questionRows.find(source=>(source.key||`${source.examId}::${source.question.id}`)===row.key).mistakeId):[];
  return `<div class="result-hero"><div><span class="eyebrow">SESSION COMPLETE</span><h2>${esc(activeAttempt.title)}</h2><p class="muted">${dateLabel(activeAttempt.finishedAt)} · ${activeAttempt.mode==='exam'?'Exam simulation':'Learning mode'}</p></div><div class="result-score"><strong>${activeAttempt.percent===undefined?'—':`${Math.round(activeAttempt.percent)}%`}</strong><span>${activeAttempt.results.earned} / ${activeAttempt.results.max} scored marks</span></div></div><div class="metric-grid result-metrics">${metric('Correct',correct,`${rows.length} total questions`,'✓')}${metric('Needs review',mistakes.length,'Incorrect, partial or unanswered','↺')}${metric('Unscored',activeAttempt.results.unscored,'Manual or unavailable key','—')}${metric('XP earned',activeAttempt.xpEarned||0,activeAttempt.comboBonusXp?`Includes +${activeAttempt.comboBonusXp} combo bonus`:'Learning progression','✦')}${metric('Coins earned',activeAttempt.coinEarned||0,'Spendable practice rewards','◉')}${activeAttempt.kind==='revision'||activeAttempt.kind==='quick-practice'?metric('Best combo',activeAttempt.comboBest||0,`This session · x${activeAttempt.comboMultiplier||1}`,'✦'):''}</div>
    ${activeAttempt.results.unscored?`<div class="notice warn">${activeAttempt.results.unscored} question${activeAttempt.results.unscored===1?' remains':'s remain'} unscored because an official answer key is unavailable or the question requires manual marking.</div>`:''}
    ${breakdown.length?card('Section and part scores',`<div class="table-wrap"><table><thead><tr><th>Section / part</th><th>Score</th><th>Answered</th><th>Unscored</th></tr></thead><tbody>${breakdown.map(section=>`<tr><td><b>${esc(section.title)}</b></td><td>${section.percent===null?'Unscored':`${section.earned} / ${section.max} · ${Math.round(section.percent)}%`}</td><td>${section.scored}</td><td>${section.unscored}</td></tr>${section.tasks.map(task=>`<tr><td class="score-task-label">↳ ${esc(task.title)}</td><td>${task.percent===null?'Unscored':`${task.earned} / ${task.max} · ${Math.round(task.percent)}%`}</td><td>${task.scored}</td><td>${task.unscored}</td></tr>`).join('')}`).join('')}</tbody></table></div>`):''}
    <div class="result-list">${rows.map((row,i)=>`<article class="question-card result-question"><div class="question-meta"><span class="question-num">${i+1}</span><span class="status-pill ${row.status}">${statusLabel(row.status)}</span><span>${row.earned===null?'Not included in score':`${row.earned} / ${row.max}`}</span></div><h3>${esc(row.question.prompt)}</h3>${row.status==='incorrect'?`<p class="result-answer">Your response: <b>${esc(displayAnswer(activeAttempt.answers?.[row.key||`${row.examId}::${row.question.id}`]))}</b></p><p class="result-answer">Accepted: <b>${esc(displayAnswer(row.question.acceptedAnswers?.[0]??row.question.answer))}</b></p>`:''}${row.earned===null?`<div class="manual-mark-row"><label>Self mark out of ${row.max}<input id="manual-mark-${i}" type="number" min="0" max="${row.max}" step="0.5" value="${row.manuallyScored?row.earned:''}"></label><button class="button soft" data-action="save-manual-mark" data-index="${i}">Save manual mark</button></div>`:''}${row.question.explanation?`<p class="muted">${esc(row.question.explanation)}</p>`:''}${taskTranscript(row.key)?`<details class="explanation"><summary>Reveal listening transcript</summary><p>${esc(taskTranscript(row.key))}</p></details>`:''}<button class="button text-button" data-action="review-question" data-exam="${esc(row.examId)}" data-id="${esc(row.question.id)}">Add to retry practice</button></article>`).join('')}</div><div class="button-row end-row">${activeAttempt.kind==='revision'&&retryableMistakes.length?`<button class="button danger-outline" data-action="retry-incorrect-revision" data-ids="${esc(retryableMistakes.join(','))}">Retry ${retryableMistakes.length} missed question${retryableMistakes.length===1?'':'s'}</button>`:''}<button class="button soft" data-action="navigate" data-page="library">Back to library</button><button class="button primary" data-action="retry-attempt">Retry this session</button></div>`;
}
function taskTranscript(key) { return activeAttempt?.questionRows?.find(row=>(row.key||`${row.examId}::${row.question.id}`)===key)?.task?.transcript; }
function statusLabel(status) { return ({correct:'Correct',partial:'Partial credit',incorrect:'Incorrect',unanswered:'Unanswered',manual:'Manual mark',unavailable:'Key unavailable'})[status]||status; }
function displayAnswer(value) { return value===undefined||value===null||value===''?'No response':Array.isArray(value)?value.join(', '):String(value); }

function scoreLabel(group) { return !group?'—':group.percent===null?'Unscored':`${group.earned}/${group.max} · ${Math.round(group.percent)}%`; }
function attemptComparisonTable(examId) {
  const rows=comparisonRows(attempts,examId,5);
  if(!rows.length)return empty('No attempts to compare','Complete this paper more than once to compare changes by section and part.');
  const groups=new Map();
  for(const row of rows)for(const section of row.sections){groups.set(`section:${section.key}`,{key:`section:${section.key}`,title:section.title,sectionKey:section.key});for(const task of section.tasks)groups.set(`task:${task.key}`,{key:`task:${task.key}`,title:`↳ ${task.title}`,sectionKey:section.key,taskKey:task.key});}
  const value=(comparison,group)=>{const section=comparison.sections.find(item=>item.key===group.sectionKey);if(!section)return null;return group.taskKey?section.tasks.find(task=>task.key===group.taskKey):section;};
  return `<div class="table-wrap"><table class="comparison-table"><thead><tr><th>Section / part</th>${rows.map((row,index)=>`<th>${index===0?'Latest':`Attempt ${rows.length-index}`}<small>${dateLabel(row.attempt.finishedAt||row.attempt.startedAt)}</small></th>`).join('')}</tr></thead><tbody><tr><th>Overall examination</th>${rows.map(row=>`<td>${row.attempt.percent===undefined?'Unscored':`${Math.round(row.attempt.percent)}%`}</td>`).join('')}</tr>${[...groups.values()].map(group=>`<tr><th>${esc(group.title)}</th>${rows.map(row=>`<td>${esc(scoreLabel(value(row,group)))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function analyticsView() {
  const scored=attempts.filter(attempt=>attempt.percent!==undefined).sort((a,b)=>(a.finishedAt||0)-(b.finishedAt||0));
  const paperIds=[...new Set(attempts.filter(attempt=>attempt.status==='completed'&&attempt.examId).map(attempt=>attempt.examId))];
  const latestPaper=[...scored].reverse().find(attempt=>attempt.examId);
  const selectedExam=paperIds.includes(settings.analyticsExamId)?settings.analyticsExamId:latestPaper?.examId||paperIds[0];
  const series=scored.filter(attempt=>attempt.examId===selectedExam).slice(-10);
  const selectedTitle=exams.find(exam=>exam.id===selectedExam)?.title||series[0]?.title||'Selected paper';
  const skillStats=skillStatistics(attempts,mistakes);
  const weaknessLabel={ 'not-enough-data':'Not enough data','frequent-unanswered':'Frequent unanswered','low-accuracy':'Low accuracy',improving:'Improving',steady:'Steady' };
  const skillRowsBase=skillStats.map(stat=>{const value=stat.averageMarks===null?null:Math.round(stat.averageMarks*100);return `<div class="skill-performance"><div><b>${esc(stat.skill)}</b><small>${stat.answered} scored · ${stat.unanswered} unanswered · ${esc(weaknessLabel[stat.status])}</small></div><div class="performance-meter"><i style="width:${value??0}%"></i></div><strong>${value===null?'—':`${value}%`}</strong></div>`}).join('');
  const weaknessRows=skillStats.map(stat=>`<article class="weakness-row"><div><b>${esc(stat.skill)}</b><small>${stat.enoughData?`${stat.correct} correct · ${stat.partial} partial · ${stat.incorrect} incorrect · ${Math.round((stat.unansweredRate||0)*100)}% unanswered`:`${stat.answered} automatically scored; at least 5 are needed for a trend`}</small></div><span class="status-pill ${stat.status==='low-accuracy'||stat.status==='frequent-unanswered'?'urgent':stat.status==='improving'?'reinforcement':'neutral'}">${esc(weaknessLabel[stat.status])}</span>${stat.recurringMistakes.slice(0,2).map(item=>`<button class="button text-button" data-action="open-mistake" data-id="${esc(item.id)}">Review recurring mistake · ${item.errorCount} errors</button>`).join('')}</article>`).join('');
  const typeRows=questionTypeStatistics(attempts,mistakes).slice(0,12).map(stat=>`<article class="weakness-row"><div><b>${esc(stat.skill)} · ${esc(stat.questionType)}</b><small>${stat.enoughData?`${stat.correct} correct · ${stat.partial} partial · ${stat.incorrect} incorrect · ${Math.round((stat.unansweredRate||0)*100)}% unanswered · ${Math.round(stat.averageMarks*100)}% average marks · trend ${stat.trend>=0?'+':''}${Math.round(stat.trend*100)}%`:`${stat.answered} automatically scored; at least 5 are needed for a trend`}</small></div><span class="status-pill ${stat.status==='low-accuracy'||stat.status==='frequent-unanswered'?'urgent':'neutral'}">${esc(weaknessLabel[stat.status])}</span>${stat.recurringMistakes.slice(0,1).map(item=>`<button class="button text-button" data-action="open-mistake" data-id="${esc(item.id)}">Review ${item.errorCount} recorded errors</button>`).join('')}</article>`).join('');
  const skillRows=skillRowsBase+`<section class="weakness-list"><h3>Weakness signals and recurring mistakes</h3>${weaknessRows}</section><details class="type-statistics"><summary>Question-type signals</summary>${typeRows||'<p class="muted small">Submit automatically scored questions to build question-type history.</p>'}</details>`;
  const chart=series.length?`<div class="chart" role="img" aria-label="Repeated attempts for the same paper">${series.map((attempt,index)=>`<div class="chart-col"><span>${Math.round(attempt.percent)}%</span><i style="height:${Math.max(3,attempt.percent/100*100)}%"></i><small>${index+1}</small></div>`).join('')}</div>`:empty('No scored attempts for this paper','Select a paper with a submitted, automatically marked result.');
  const needsManual=attempts.reduce((sum,attempt)=>sum+(attempt.results?.unscored??attempt.unscored??0),0);
  const ranked=exams.map(exam=>({exam,score:bestAttemptScore(attempts,exam.id)})).filter(item=>item.score!==null).sort((a,b)=>b.score-a.score||a.exam.title.localeCompare(b.exam.title));
  const ranking=ranked.length?`<ol class="personal-ranking">${ranked.slice(0,10).map((item,index)=>`<li><span><b>${index+1}. ${esc(item.exam.title)}</b><small>Best completed examination</small></span><strong>${Math.round(item.score)}%</strong></li>`).join('')}</ol>`:empty('No examination rankings yet','Complete a scored examination to start a personal ranking.');
  return `<div class="page-intro"><div><p class="eyebrow">MEASURE WHAT CAN BE MEASURED</p><h2>Performance centre</h2><p class="muted">Compare saved attempts by total score, section, and part. Writing and speaking self-assessments stay separate from exam marks.</p></div><button class="button soft" data-action="export-progress">Export progress data</button></div>
    <div class="analytics-grid"><div>${card(`Repeated attempts · ${esc(selectedTitle)}`,`<label class="analytics-filter">Paper<select id="analytics-paper">${paperIds.map(id=>`<option value="${esc(id)}" ${selectedExam===id?'selected':''}>${esc(exams.find(exam=>exam.id===id)?.title||id)}</option>`).join('')||'<option value="">No completed papers yet</option>'}</select></label>${chart}`)}${card('Attempt comparison · sections and parts',attemptComparisonTable(selectedExam))}${card('Skill overview · scored questions',skillRows)}</div><div>${card('Personal examination rankings',ranking)}${card('Session summary',`<div class="summary-stat"><span>Completed sessions</span><b>${attempts.filter(attempt=>attempt.status==='completed').length}</b></div><div class="summary-stat"><span>Scored sessions</span><b>${scored.length}</b></div><div class="summary-stat"><span>Responses left unscored</span><b>${needsManual}</b></div><div class="summary-stat"><span>Open review items</span><b>${reviewItems.filter(item=>!item.resolved).length}</b></div><p class="muted small">Each comparison uses one paper, so different mark totals are not mixed.</p>`)}${card('Attempt history',attempts.length?`<div class="attempt-list">${[...attempts].sort((a,b)=>(b.finishedAt||b.startedAt)-(a.finishedAt||a.startedAt)).slice(0,12).map(attempt=>`<div><span><b>${esc(attempt.title)}</b><small>${dateLabel(attempt.finishedAt||attempt.startedAt)} · ${esc(attempt.kind||'practice')}</small></span><strong>${attempt.percent===undefined?'Unscored':`${Math.round(attempt.percent)}%`}</strong></div>`).join('')}</div>`:'<p class="muted">Complete an examination, writing task, or speaking practice to see history here.</p>')}</div></div>`;
}

function reviewView() {
  const items=reviewItems.filter(r=>!r.resolved);
  return `<div class="page-intro"><div><p class="eyebrow">RETURN TO THE DIFFICULT QUESTIONS</p><h2>Review queue</h2><p class="muted">Incorrect and flagged questions remain available for repeat practice until you mark them resolved.</p></div><button class="button soft" data-action="review-all">Start review drill</button></div>
  ${items.length?`<div class="review-list">${items.map(item=>{const exam=exams.find(e=>e.id===item.examId); const row=exam?allExamQuestions(exam).find(r=>r.question.id===item.questionId||`${r.examId}::${r.question.id}`===item.questionId):null;return `<article class="review-card card"><div><span class="eyebrow">${esc(item.reason||'FLAGGED')} · ${esc(exam?.title||'Paper unavailable')}</span><h3>${esc(row?.question.prompt||'Question text unavailable')}</h3><p class="muted">${esc(row?.section.skill||item.skill||'Question')} · ${item.misses||1} review ${item.misses===1?'item':'attempts'}</p></div><div class="button-row"><button class="button primary" data-action="review-question" data-exam="${esc(item.examId)}" data-id="${esc(item.questionId)}">Retry</button><button class="button soft" data-action="resolve-review" data-id="${esc(item.id)}">Mark resolved</button></div></article>`}).join('')}</div>`:empty('Nothing waiting for review','Flag an uncertain answer or submit a practice attempt with mistakes to build this queue.')}`;
}

function sinceLabel(value) {
  if(!value)return 'Not reviewed yet';
  const days=Math.max(0,Math.floor((Date.now()-value)/(24*60*60*1000)));
  if(!days)return 'Today';
  if(days===1)return '1 day ago';
  if(days<30)return `${days} days ago`;
  return `${Math.floor(days/30)} month${Math.floor(days/30)===1?'':'s'} ago`;
}
function mistakeBreakdown(items, property, limit=5) {
  const counts=new Map();
  for(const item of items){const value=item[property]||item.source?.[property]||'Other';counts.set(value,(counts.get(value)||0)+1);}
  return [...counts.entries()].sort((a,b)=>b[1]-a[1]||String(a[0]).localeCompare(String(b[0]))).slice(0,limit).map(([label,count])=>`${esc(label)} · ${count}`).join(' · ')||'No records yet';
}
function filteredMistakes(status) {
  let list=mistakes.filter(item=>status==='mastered'?(item.masteryCount||0)>0:item.status===status);
  if(mistakeFilters.skill)list=list.filter(item=>item.skill===mistakeFilters.skill);
  if(mistakeFilters.questionType)list=list.filter(item=>item.questionType===mistakeFilters.questionType);
  if(mistakeFilters.examId)list=list.filter(item=>item.examId===mistakeFilters.examId);
  if(mistakeFilters.sectionId)list=list.filter(item=>item.source?.sectionId===mistakeFilters.sectionId);
  if(mistakeFilters.dateRange){const days=Number(mistakeFilters.dateRange);list=list.filter(item=>(item.lastErrorAt||item.createdAt||0)>=Date.now()-days*24*60*60*1000);}
  if(mistakeFilters.minErrors)list=list.filter(item=>(item.errorCount||0)>=Number(mistakeFilters.minErrors));
  if(mistakeFilters.sort==='frequency')list.sort((a,b)=>(b.errorCount||0)-(a.errorCount||0)||(b.lastErrorAt||0)-(a.lastErrorAt||0));
  else if(mistakeFilters.sort==='date')list.sort((a,b)=>(b.lastErrorAt||b.createdAt||0)-(a.lastErrorAt||a.createdAt||0));
  else if(mistakeFilters.sort==='due')list.sort((a,b)=>(a.nextReviewAt||Infinity)-(b.nextReviewAt||Infinity));
  else list.sort((a,b)=>mistakePriority(b)-mistakePriority(a)||(b.lastErrorAt||0)-(a.lastErrorAt||0));
  return list;
}
function mistakeCard(item,status) {
  const context=item.context||{};const question=context.question||{};const source=item.source||{};
  const stateLabel=item.status==='mastered'?'Mastered':item.status==='reinforcement'?'Reinforcement':'Urgent';
  return `<article class="mistake-card ${item.status==='urgent'?'urgent':item.status==='reinforcement'?'reinforcement':'mastered'}"><label class="mistake-select"><input type="checkbox" data-mistake-select value="${esc(item.id)}"><span>Select for session</span></label><button class="mistake-card-main" data-action="open-mistake" data-id="${esc(item.id)}"><span class="mistake-card-top"><span class="status-pill ${item.status}">${stateLabel}</span><span>Priority ${mistakePriority(item)}</span></span><h3>${esc(source.questionNumber??question.number??'Question')} · ${esc(question.prompt||'Question text unavailable')}</h3><p class="muted">${esc(source.examTitle||'Examination unavailable')}${source.year?` · ${esc(source.year)}`:''}</p><div class="mistake-meta"><span>${esc(item.skill||'other')}</span><span>${esc(item.questionType||'custom')}</span><span>${esc(source.sectionTitle||'Section')} · ${esc(source.taskTitle||'Part')}</span><span>${item.errorCount||0} errors</span><span>Last error ${sinceLabel(item.lastErrorAt)}</span><span>Last review: ${esc(item.lastReviewResult||'None')}</span>${isReviewDue(item)?'<span class="due-pill">Due now</span>':''}</div></button><div class="mistake-card-actions"><button class="button primary" data-action="start-mistake" data-id="${esc(item.id)}">Retry</button><button class="button soft" data-action="open-mistake" data-id="${esc(item.id)}">History</button></div></article>`;
}
function mistakeBankView(status) {
  const allInState=mistakes.filter(item=>status==='mastered'?(item.masteryCount||0)>0:item.status===status);
  const list=filteredMistakes(status);
  const title=status==='urgent'?'Urgent Revision':status==='reinforcement'?'Reinforcement Revision':'Mastered Archive';
  const subtitle=status==='urgent'?'Questions that still need a successful correction.':status==='reinforcement'?'Previously incorrect questions due for another spaced review.':'Questions that met the mastery rule, including items later reopened for review.';
  const skills=[...new Set(mistakes.map(item=>item.skill).filter(Boolean))].sort();
  const types=[...new Set(mistakes.map(item=>item.questionType).filter(Boolean))].sort();
  const sections=[...new Map(mistakes.filter(item=>item.source?.sectionId).map(item=>[item.source.sectionId,{id:item.source.sectionId,title:item.source.sectionTitle||item.source.sectionId}])).values()].sort((a,b)=>a.title.localeCompare(b.title));
  const selected=allInState.filter(item=>item.status==='urgent'||item.status==='reinforcement');
  return `<div class="mistake-page ${status}"><div class="page-intro"><div><p class="eyebrow">PERSISTENT QUESTION HISTORY · ${title.toUpperCase()}</p><h2>${title}</h2><p class="muted">${subtitle}</p></div><div class="mistake-total"><strong>${allInState.length}</strong><span>${status==='mastered'?'archived':'questions'}</span></div></div>
    <div class="mistake-metrics">${metric('In this view',allInState.length,status==='urgent'?'Unresolved corrections':status==='reinforcement'?'Corrected at least once':'Mastery history','↺')}${metric('Due for review',allInState.filter(item=>isReviewDue(item)).length,'Based on spaced review dates','◷')}${metric('Repeated errors',allInState.filter(item=>(item.errorCount||0)>1).length,'More than one missed attempt','!')}${metric('Successful revisions',allInState.reduce((sum,item)=>sum+(item.successfulRevisionCount||0),0),'Across all sessions','✓')}</div>
    <div class="mistake-breakdown card"><b>Most common skills</b><span>${mistakeBreakdown(allInState,'skill')}</span><b>Question types</b><span>${mistakeBreakdown(allInState,'questionType')}</span><b>Source examinations</b><span>${mistakeBreakdown(allInState,'examTitle')}</span></div>
    <section class="card mistake-controls"><div class="filter-row"><select id="mistake-skill"><option value="">All skills</option>${skills.map(skill=>`<option value="${esc(skill)}" ${mistakeFilters.skill===skill?'selected':''}>${esc(skill)}</option>`).join('')}</select><select id="mistake-type"><option value="">All question types</option>${types.map(type=>`<option value="${esc(type)}" ${mistakeFilters.questionType===type?'selected':''}>${esc(type)}</option>`).join('')}</select><select id="mistake-exam"><option value="">All examinations</option>${exams.map(exam=>`<option value="${esc(exam.id)}" ${mistakeFilters.examId===exam.id?'selected':''}>${esc(exam.title)}</option>`).join('')}</select><select id="mistake-section"><option value="">All sections</option>${sections.map(section=>`<option value="${esc(section.id)}" ${mistakeFilters.sectionId===section.id?'selected':''}>${esc(section.title)}</option>`).join('')}</select><select id="mistake-date"><option value="" ${!mistakeFilters.dateRange?'selected':''}>Any date</option><option value="7" ${mistakeFilters.dateRange==='7'?'selected':''}>Last 7 days</option><option value="30" ${mistakeFilters.dateRange==='30'?'selected':''}>Last 30 days</option><option value="90" ${mistakeFilters.dateRange==='90'?'selected':''}>Last 90 days</option></select><select id="mistake-frequency"><option value="" ${!mistakeFilters.minErrors?'selected':''}>Any error count</option><option value="2" ${mistakeFilters.minErrors==='2'?'selected':''}>2+ errors</option><option value="3" ${mistakeFilters.minErrors==='3'?'selected':''}>3+ errors</option></select><select id="mistake-sort"><option value="priority" ${mistakeFilters.sort==='priority'?'selected':''}>Priority</option><option value="frequency" ${mistakeFilters.sort==='frequency'?'selected':''}>Most errors</option><option value="date" ${mistakeFilters.sort==='date'?'selected':''}>Most recent error</option><option value="due" ${mistakeFilters.sort==='due'?'selected':''}>Review due date</option></select></div><div class="mistake-session-actions">${status==='urgent'?`<button class="button danger-outline" data-action="start-urgent-all" ${allInState.length?'':'disabled'}>Retry all urgent</button>`:status==='reinforcement'?`<button class="button soft" data-action="start-due-reinforcement" ${allInState.some(item=>isReviewDue(item))?'':'disabled'}>Review due questions</button>`:''}<button class="button soft" data-action="select-all-mistakes" ${list.length?'':'disabled'}>Select visible</button><span id="mistake-selected-count">0 selected</span><button class="button primary" data-action="start-selected-mistakes" ${list.length?'':'disabled'}>Start mixed revision</button></div></section>
    ${list.length?`<div class="mistake-list">${list.map(item=>mistakeCard(item,status)).join('')}</div>`:empty(status==='urgent'?'No urgent mistakes':'No questions in this view',status==='urgent'?'Incorrect, partial, and unanswered objective results will appear here after submission.':status==='reinforcement'?'Correct an urgent mistake to move it here for spaced review.':'Successfully mastered questions will remain in this archive.')}
  </div>`;
}
function mistakeDetailView() {
  const item=mistakes.find(value=>value.id===activeMistakeId);
  if(!item)return empty('Mistake record not found','Return to the Mistake Bank and choose another question.','<button class="button soft" data-action="navigate" data-page="urgent">Urgent Revision</button>');
  const context=item.context||{};const question=context.question||{};const task=context.task||{};const exam=exams.find(value=>value.id===item.examId)||null;
  const events=mistakeEvents.filter(event=>event.mistakeId===item.id).sort((a,b)=>b.createdAt-a.createdAt);
  const errors=Array.isArray(item.lastFieldErrors)?item.lastFieldErrors:[];
  const history=events.length?`<div class="mistake-history">${events.map(event=>`<article><span class="status-pill ${event.eventType.includes('correct')?'correct':'incorrect'}">${event.eventType==='revision-correct'?'Successful revision':event.eventType==='revision-mastered'?'Mastered':'Incorrect response'}</span><b>${dateLabel(event.createdAt)}</b><p>Submitted: ${esc(displayAnswer(event.submittedAnswer))} · ${event.earned} / ${event.max} · ${esc(event.stateBefore||'New')} → ${esc(event.stateAfter||'Urgent')}</p>${event.fieldErrors?.length?`<small>${esc(event.fieldErrors.map(field=>`Field ${field.index??'selection'}: ${field.reason}`).join(' · '))}</small>`:''}</article>`).join('')}</div>`:empty('No history yet','The original error details are saved in this record.');
  return `<div class="page-intro"><div><button class="text-link" data-action="navigate" data-page="${item.status==='reinforcement'?'reinforcement':item.status==='mastered'?'mastered':'urgent'}">← Back to ${item.status==='reinforcement'?'Reinforcement':item.status==='mastered'?'Mastered Archive':'Urgent Revision'}</button><p class="eyebrow">${esc(item.source?.examTitle||'Source examination')}</p><h2>${esc(question.number??item.source?.questionNumber??'Question')} · ${esc(item.source?.taskTitle||'Part')}</h2></div><button class="button primary" data-action="start-mistake" data-id="${esc(item.id)}">Open source and retry</button></div>
    <section class="card mistake-detail-context"><div class="mistake-meta"><span>${esc(item.source?.year??'Year n/a')}</span><span>${esc(item.skill||'other')}</span><span>${esc(item.questionType||'custom')}</span><span>${esc(item.source?.sectionTitle||'Section')}</span><span class="status-pill ${item.status}">${esc(item.status)}</span></div>${task.instructions?`<p class="muted">${esc(task.instructions)}</p>`:''}${task.content?`<div class="mistake-source-content">${contentHtml(task.content,exam)}</div>`:''}<article class="question-card"><h3>${esc(question.prompt||'Question text unavailable')}</h3>${question.context?`<p>${esc(question.context)}</p>`:''}<p><b>Your original response:</b> ${esc(displayAnswer(item.firstErrorAnswer))}</p><p><b>Accepted answers:</b> ${esc(displayAnswer(item.acceptedAnswers))}</p><p><b>Explanation:</b> ${esc(item.explanation||'No explanation was supplied.')}</p>${errors.length?`<p><b>Incorrect fields:</b> ${esc(errors.map(field=>`Field ${field.index??field.field}: ${displayAnswer(field.submitted)} (expected ${displayAnswer(field.accepted)})`).join(' · '))}</p>`:''}</article><div class="mistake-meta"><span>${item.errorCount||0} recorded errors</span><span>${item.successfulRevisionCount||0} successful revisions</span><span>Last review ${sinceLabel(item.lastReviewedAt)}</span><span>Next review ${item.nextReviewAt?dateLabel(item.nextReviewAt):'not scheduled'}</span>${item.source?.page?`<span>PDF page ${item.source.page}</span>`:''}</div></section>
    <label class="settings-line mistake-notes">Personal notes<textarea id="mistake-notes" rows="4" maxlength="2000">${esc(item.notes||'')}</textarea></label><button class="button soft" data-action="save-mistake-notes" data-id="${esc(item.id)}">Save notes</button>${card('Complete mistake history',history)}<div class="button-row end-row"><button class="button soft" data-action="navigate" data-page="${item.status==='reinforcement'?'reinforcement':item.status==='mastered'?'mastered':'urgent'}">Back to list</button><button class="button soft" data-action="start-mistake-task" data-id="${esc(item.id)}">Retry entire part</button><button class="button primary" data-action="start-mistake" data-id="${esc(item.id)}">Open source page and retry</button></div>`;
}

const skillLabels={reading:'Reading',listening:'Listening','lexico-grammar':'Lexico-grammar',grammar:'Grammar',vocabulary:'Vocabulary',writing:'Writing',speaking:'Speaking'};
function quickPracticeGroups(){return groupQuickPracticeTasks(exams);}
function quickPracticeView() {
  const groups=quickPracticeGroups();
  if(!groups.length)return empty('Quick Practice needs answerable paper questions','Import an examination with verified answer keys and the passage or audio needed for its questions.','<button class="button primary" data-action="navigate" data-page="import">Open Import Centre</button>');
  const skills=[...new Set(groups.map(group=>group.skill))].sort((a,b)=>(skillLabels[a]||a).localeCompare(skillLabels[b]||b));
  const count=groups.reduce((sum,group)=>sum+group.rows.length,0);
  const restOptions=[['Sun',0],['Mon',1],['Tue',2],['Wed',3],['Thu',4],['Fri',5],['Sat',6]];
  const scheduleCard=card('Practice schedule',`<label class="settings-line">Weekly practice goal (minutes)<input id="setting-weekly-goal" type="number" min="30" max="600" step="15" value="${Math.max(30,Number(settings.weeklyGoalMinutes)||90)}"></label><label class="settings-line">Daily coin earning cap<input id="setting-coin-cap" type="number" min="5" max="100" step="5" value="${Math.max(5,Number(settings.dailyCoinCap)||35)}"></label><fieldset class="rest-day-options"><legend>Free rest days</legend>${restOptions.map(([label,day])=>`<label><input type="checkbox" data-rest-day value="${day}" ${(settings.restDays||[]).map(Number).includes(day)?'checked':''}> ${label}</label>`).join('')}</fieldset><p class="muted small">Rest days are skipped when calculating revision streaks. Your weekly coin goal is awarded once when completed.</p>`);
  return `<div class="page-intro"><div><p class="eyebrow">AUTHENTIC QUESTIONS · CONTEXT PRESERVED</p><h2>Quick Practice</h2><p class="muted">Build a short mixed set from your imported papers. Linked questions stay with their passage, audio and task instructions.</p></div><div class="wallet-chip">◉ ${wallet.balance.toLocaleString()} coins</div></div>${scheduleCard}
    <div class="quick-practice-layout"><section class="card quick-config"><span class="eyebrow">SESSION SETTINGS</span><h3>Choose your mix</h3><div class="quick-config-row"><label>Session length<select id="quick-count"><option value="4">Warm-up · about 4 questions</option><option value="6" selected>Short practice · about 6 questions</option><option value="10">Mixed session · about 10 questions</option><option value="15">Challenge · about 15 questions</option></select></label><label>Optional timer<select id="quick-duration"><option value="0">Untimed</option><option value="180">3-minute warm-up</option><option value="300">5-minute practice</option><option value="600">10-minute mixed</option><option value="900">15-minute challenge</option></select></label></div><fieldset class="quick-skills"><legend>Include skills</legend>${skills.map(skill=>`<label><input type="checkbox" data-quick-skill value="${esc(skill)}" checked><span>${esc(skillLabels[skill]||skill)}</span></label>`).join('')}</fieldset><label class="checkline"><input id="quick-adaptive" type="checkbox" checked> Prioritise unattempted, due and under-practised questions</label><p class="muted small">${count} answerable questions in ${groups.length} linked task groups. Question totals may run slightly over the target to keep each task together. Unavailable keys and missing required media are excluded.</p><button class="button primary" data-action="start-quick-configured">Start this mix →</button></section>
      <aside class="card quick-how"><span class="eyebrow">HOW IT WORKS</span><h3>Short, real-paper practice</h3><ul class="check-list"><li>Every question comes from your imported library.</li><li>Passages, matching sets and available audio stay attached.</li><li>The previous Quick Practice set is avoided where alternatives exist.</li><li>Scores and history save as a separate practice attempt.</li><li>XP and Coins are tracked independently.</li></ul><div class="quick-stat-grid"><div><b>${groups.length}</b><span>task groups</span></div><div><b>${count}</b><span>scorable questions</span></div><div><b>${skills.length}</b><span>available skills</span></div></div></aside></div>`;
}

async function startQuickPractice(configured=false) {
  const groups=quickPracticeGroups();
  if(!groups.length){page='quick-practice';await render();return toast('Import answerable paper questions to build a Quick Practice session.');}
  const skills=configured?$$('[data-quick-skill]:checked').map(input=>input.value):[...new Set(groups.map(group=>group.skill))];
  if(!skills.length)return toast('Select at least one skill.','error');
  const limit=configured?Number($('#quick-count')?.value||6):6;
  const duration=configured?Number($('#quick-duration')?.value||0):0;
  const previous=[...attempts].filter(attempt=>attempt.kind==='quick-practice'&&attempt.status==='completed').sort((a,b)=>(b.finishedAt||0)-(a.finishedAt||0))[0];
  const previousKeys=previous?.questionKeys||previous?.results?.rows?.map(row=>row.key)||[];
  const attemptedKeys=new Set(attempts.flatMap(attempt=>(attempt.results?.rows||[]).map(row=>row.key).filter(Boolean)));
  const priorities=new Map(mistakes.map(item=>[`${item.examId}::${item.questionId}`,isReviewDue(item)?20+(item.errorCount||0):Math.max(0,(item.errorCount||0)-1)]));
  const picked=selectQuickPracticeTasks(groups,{skills,questionLimit:limit,previousKeys,attemptedKeys:[...attemptedKeys],mistakePriority:priorities,adaptive:configured?$('#quick-adaptive')?.checked!==false:true});
  if(!picked.rows.length)return toast('No questions matched those skills. Choose more skills or import another paper.','error');
  const skill=skills.length===1?skills[0]:'mixed';
  const started=await startAttemptFromRows('Quick Practice · Daily Mix',picked.rows,skill,'learning',duration, picked.rows[0].examId,'quick-practice');
  if(!started)return;
  const sessionId=uid('quick-session');
  activeAttempt.quickSessionId=sessionId;activeAttempt.questionKeys=picked.rows.map(row=>row.key);activeAttempt.quickQuestionCount=picked.questionCount;
  await db.put('sessions',{id:sessionId,kind:'quick-practice-session',status:'in-progress',attemptId:activeAttempt.id,startedAt:activeAttempt.startedAt,questionKeys:activeAttempt.questionKeys,skills,questionCount:picked.questionCount,durationSec:duration});
  await persistActive();
}

function shopItemCard(item) {
  const owned=inventory.find(record=>record.id===item.id);const quantity=Number(owned?.quantity||0);const max=Number(item.maxQuantity||1);const isEquipped=item.slot==='theme'?settings.equippedThemeId===item.id:item.slot==='frame'?settings.avatarFrameId===item.id:item.slot==='profileEffect'?settings.profileEffectId===item.id:false;
  const canOwn=item.category==='utility'?quantity<max:quantity===0;
  const preview=item.category==='theme'?`<div class="theme-swatch" style="--swatch-brand:${esc(item.palette.brand)};--swatch-pale:${esc(item.palette.brandPale)};--swatch-bg:${esc(item.palette.canvas)}"><i></i><i></i><i></i></div>`:item.category==='profile'?`<div class="cosmetic-preview" style="--cosmetic-accent:${esc(item.accent)}"><span>H</span><i></i></div>`:`<div class="utility-preview">${item.id.includes('hint')?'✧':item.id.includes('time')?'◷':item.id.includes('streak')?'↗':item.id.includes('combo')?'✦':'Ⅱ'}</div>`;
  const purchase=canOwn?`<button class="button primary" data-action="purchase-shop-item" data-id="${esc(item.id)}" ${wallet.balance<item.price?'disabled':''}>${item.price===0?'Get free':`Buy · ${item.price} coins`}</button>`:item.category==='utility'?`<span class="inventory-count">${quantity} / ${max} owned</span>`:`<button class="button soft" data-action="equip-shop-item" data-id="${esc(item.id)}">${isEquipped?'Equipped':'Equip'}</button>`;
  const extra=item.category==='theme'?`<button class="button text-button" data-action="preview-shop-item" data-id="${esc(item.id)}">${previewShopItemId===item.id?'Previewing':'Preview'}</button>`:'';
  return `<article class="shop-item card"><div class="shop-item-preview">${preview}</div><div class="shop-item-info"><div class="shop-item-heading"><div><span class="eyebrow">${item.category==='theme'?'INTERFACE THEME':item.category==='profile'?'PROFILE COSMETIC':'PRACTICE UTILITY'}</span><h3>${esc(item.name)}</h3></div>${quantity?`<span class="owned-pill">${item.category==='utility'?`Owned · ${quantity}`:'Owned'}</span>`:''}</div><p class="muted">${esc(item.description)}</p><div class="shop-item-actions">${purchase}${extra}</div></div></article>`;
}
function shopView() {
  const visible=shopCategory==='utilities'?shopItems.filter(item=>item.category==='utility'):shopItems.filter(item=>item.category!=='utility');
  const ledger=[...coinTransactions].sort((a,b)=>(b.createdAt||0)-(a.createdAt||0)).slice(0,8);
  return `<div class="page-intro"><div><p class="eyebrow">PERSONALISATION · EARNED COINS ONLY</p><h2>Shop & Wallet</h2><p class="muted">Coins come from meaningful practice. Purchases are direct, permanent and have no real-money option.</p></div><div class="wallet-chip">◉ <b>${wallet.balance.toLocaleString()}</b> coins</div></div>
    <div class="wallet-summary card"><div><span class="eyebrow">CURRENT BALANCE</span><strong>${wallet.balance.toLocaleString()}</strong><small>Coins</small></div><div><span class="eyebrow">TOTAL EARNED</span><strong>${wallet.totalEarned.toLocaleString()}</strong><small>Coins earned</small></div><div><span class="eyebrow">TOTAL SPENT</span><strong>${wallet.totalSpent.toLocaleString()}</strong><small>Coins spent</small></div><div><span class="eyebrow">DAILY EARNING LIMIT</span><strong>${Math.max(5,Number(settings.dailyCoinCap)||35)}</strong><small>Coins per local day</small></div></div>
    <div class="shop-tabs"><button class="writing-tab ${shopCategory==='cosmetics'?'active':''}" data-action="shop-category" data-category="cosmetics">Themes & cosmetics</button><button class="writing-tab ${shopCategory==='utilities'?'active':''}" data-action="shop-category" data-category="utilities">Practice utilities</button><button class="writing-tab" data-action="navigate" data-page="settings">Appearance settings</button></div>
    ${previewShopItemId?`<div class="notice">Previewing ${esc(shopItems.find(item=>item.id===previewShopItemId)?.name||'theme')}. <button class="button text-button" data-action="stop-theme-preview">Stop preview</button></div>`:''}
    <div class="shop-layout"><section class="shop-catalogue">${visible.map(shopItemCard).join('')}</section><aside class="shop-side"><section class="card"><h3>Your inventory</h3>${inventory.filter(item=>item.category!=='theme'||item.id!=='theme-classic').length?`<div class="inventory-list">${inventory.filter(item=>item.category!=='theme'||item.id!=='theme-classic').map(record=>{const item=shopItems.find(value=>value.id===record.id);return `<div><span><b>${esc(item?.name||record.id)}</b><small>${esc(record.category)}${record.quantity>1?` · ${record.quantity} owned`:''}</small></span>${record.category!=='utility'?`<button class="button text-button" data-action="equip-shop-item" data-id="${esc(record.id)}">${record.slot==='theme'&&settings.equippedThemeId===record.id?'Equipped':'Equip'}</button>`:''}</div>`;}).join('')}</div>`:'<p class="muted small">Your free Classic Field Notes theme is ready. Purchased items stay here permanently.</p>'}</section><section class="card"><h3>Coin history</h3>${ledger.length?`<div class="coin-history">${ledger.map(item=>`<div><span><b>${esc(item.reason||item.type||'Coin transaction')}</b><small>${dateLabel(item.createdAt)}</small></span><strong class="${item.amount>=0?'coin-positive':'coin-negative'}">${item.amount>0?'+':''}${item.amount}</strong></div>`).join('')}</div>`:'<p class="muted small">Your coin transactions will appear here after a completed activity or purchase.</p>'}</section></aside></div>`;
}

async function buyShopItem(id) {
  if(purchaseInProgress)return;
  const item=shopItems.find(value=>value.id===id);if(!item)return;
  const owned=inventory.find(value=>value.id===id);
  if(item.category!=='utility'&&owned?.quantity)return toast('You already own this item.','error');
  if(wallet.balance<item.price)return toast(`You need ${item.price-wallet.balance} more coins for this item.`,'error');
  if(!confirm(`Buy ${item.name} for ${item.price} coins?`))return;
  purchaseInProgress=true;
  try{
    const result=await db.purchaseShopItem(item,uid('purchase'));
    if(!result.purchased){if(result.insufficient)toast('Your coin balance changed. The purchase was not completed.','error');else toast('This item is already owned or its inventory is full.','error');return;}
    wallet=result.wallet;inventory=await db.all('inventory');coinTransactions=await db.all('coinTransactions');toast(`${item.name} added to your inventory.`);await render();
  }finally{purchaseInProgress=false;}
}
async function equipShopItem(id) {
  const item=shopItems.find(value=>value.id===id);const record=inventory.find(value=>value.id===id);
  if(!item||!record||item.category==='utility')return toast('Purchase this cosmetic before equipping it.','error');
  if(item.slot==='theme')await saveSetting('equippedThemeId',id);
  if(item.slot==='frame')await saveSetting('avatarFrameId',id);
  if(item.slot==='profileEffect')await saveSetting('profileEffectId',id);
  for(const owned of inventory)if(owned.category!=='utility'&&owned.slot===item.slot){owned.equipped=owned.id===id;await db.put('inventory',owned);}
  applyPreferences();await render();toast(`${item.name} equipped.`);
}

async function writingView() {
  const sessionRows=await db.all('sessions'); const tasks=sessionRows.filter(s=>s.kind==='writing-task');
  if (activeWritingId) {
    const draft=await db.get('drafts',activeWritingId); if (draft) return writingEditor(draft);
    activeWritingId=null;
  }
  const imported=exams.flatMap(e=>allExamQuestions(e).filter(r=>r.section.skill==='writing').map(r=>({id:`${e.id}::${r.task.id}`,examId:e.id,task:r.task,exam:e})));
  return `<div class="page-intro"><div><p class="eyebrow">A PRIVATE WRITING PORTFOLIO</p><h2>Writing studio</h2><p class="muted">Create independent tasks or open an imported exam task. Notes, drafts, and feedback save locally.</p></div><button class="button primary" data-action="new-writing-task">＋ Create task</button></div>
    <div class="writing-tabs"><button class="writing-tab active" data-action="writing-list">My tasks</button><button class="writing-tab" data-action="focus-toggle">Focus mode</button><button class="writing-tab" data-action="export-writing-all">Export workspace</button><label class="button soft file-button">Import workspace<input id="writing-import-file" type="file" accept=".json,application/json"></label></div>
    ${tasks.length||imported.length?`<div class="task-choice-list">${tasks.map(task=>`<article class="task-choice card"><div class="task-choice-icon">✎</div><div><h3>${esc(task.title)}</h3><p class="muted">${esc(task.outputType||'Custom response')} · ${task.maxWords?`${task.maxWords} word limit`:'No word limit'} · ${task.status==='complete'?'Completed':'Open task'}</p></div><button class="button primary" data-action="open-writing" data-id="${esc(task.id)}">Open workspace →</button><button class="icon-button" data-action="delete-writing-task" data-id="${esc(task.id)}" title="Delete task">×</button></article>`).join('')}${imported.map(item=>`<article class="task-choice card"><div class="task-choice-icon">▤</div><div><h3>${esc(item.task.title)}</h3><p class="muted">${esc(item.exam.title)} · Imported paper task</p></div><button class="button soft" data-action="open-imported-writing" data-exam="${esc(item.examId)}" data-task="${esc(item.task.id)}">Open task →</button></article>`).join('')}</div>`:empty('Start your writing portfolio','Create your own summary or essay prompt, or import an examination with a writing section.')}
    <div id="writing-task-form"></div>`;
}
function writingEditor(draft) {
  const t=draft.task||{}; const stats=writingStats(draft.answer||''); const min=Number(t.minWords||0); const max=Number(t.maxWords||0);
  const status=max&&stats.words>max?'Above maximum':min&&stats.words<min?'Below minimum':min||max?'Within target':'No target';
  return `<div class="writer-head"><div><button class="text-link" data-action="back-writing">← All writing tasks</button><h2>${esc(t.title||'Writing task')}</h2><p class="muted">${esc(t.outputType||'Written response')}${t.examTitle?` · ${esc(t.examTitle)}`:''}</p></div><div class="writer-actions"><button class="button soft" data-action="toggle-focus">Focus mode</button><button class="button soft" data-action="export-draft">Download TXT</button><button class="button primary" data-action="save-draft">Save version</button></div></div>
    <div class="writer-layout" id="writer-layout"><div class="writer-main"><section class="card task-brief"><div><span class="eyebrow">TASK BRIEF</span><h3>${esc(t.title||'Task instructions')}</h3></div><div class="brief-text">${esc(t.instructions||'No task instructions supplied.')}</div>${t.source?`<details><summary>Source passage</summary><div class="brief-text">${esc(t.source)}</div></details>`:''}${t.requirements?`<div class="notice">${esc(t.requirements)}</div>`:''}</section>
    <section class="card editor-card"><div class="editor-top"><div><span class="eyebrow">YOUR RESPONSE</span><h3>Draft</h3></div><label class="editor-size">Text size <select id="draft-font"><option value="16">Standard</option><option value="18">Large</option><option value="20">Extra large</option></select></label></div><textarea id="draft-answer" class="draft-answer" spellcheck="true" placeholder="Write your response here…">${esc(draft.answer||'')}</textarea><div class="count-row"><strong><span id="draft-word-count">${stats.words}</span> words</strong><span><b id="draft-char-count">${stats.chars}</b> characters</span><span><b id="draft-sentence-count">${stats.sentences}</b> sentences</span><span><b id="draft-paragraph-count">${stats.paragraphs}</b> paragraphs</span><span class="word-state ${status==='Above maximum'?'bad':status==='Below minimum'?'warn':'good'}" id="draft-word-state">${status}</span></div><div class="target-row">Word target <input id="draft-min" type="number" min="0" value="${min}"> to <input id="draft-max" type="number" min="0" value="${max}" placeholder="∞"> words <span id="draft-save-state">Saved on this device</span></div></section></div>
    <aside class="writer-side"><section class="card notes-card"><span class="eyebrow">PLANNING</span><h3>Notes</h3><textarea id="draft-notes" placeholder="Outline, key ideas, evidence, examples…">${esc(draft.notes||'')}</textarea><p class="muted small">Planning notes are separate and never count toward your response.</p></section>
    <section class="card timer-card"><div class="side-card-heading"><div><span class="eyebrow">OPTIONAL TIMER</span><h3>Writing time</h3></div><strong id="writing-clock">${timeLabel(draft.timer?.remainingSec ?? (Number(t.durationMinutes||35)*60))}</strong></div><div class="timer-settings"><label>Minutes<input id="writing-minutes" type="number" min="1" max="600" value="${Math.max(1,Math.round((draft.timer?.durationSec||Number(t.durationMinutes||35)*60)/60))}"></label><div class="button-row"><button class="button primary" data-action="writing-timer-toggle">${draft.timer?.running?'Pause':'Start'}</button><button class="button soft" data-action="writing-timer-reset">Reset</button></div></div></section>
    <section class="card self-assess"><span class="eyebrow">SELF ASSESSMENT</span><h3>Review your draft</h3>${['Task fulfilment','Content development','Organisation','Coherence and cohesion','Vocabulary range','Grammar range and accuracy','Register'].map((label,i)=>`<label class="rubric-line"><span>${label}</span><select data-rubric="${i}"><option value="">—</option>${[1,2,3,4,5].map(v=>`<option value="${v}" ${Number(draft.rubric?.[i])===v?'selected':''}>${v} / 5</option>`).join('')}</select></label>`).join('')}<textarea id="draft-feedback" class="feedback-note" placeholder="Feedback notes">${esc(draft.feedback||'')}</textarea></section>
    <section class="card version-card"><div class="side-card-heading"><h3>Draft versions</h3><span>${draft.versions?.length||0}</span></div>${draft.versions?.length?`<div class="version-list">${draft.versions.map((v,i)=>`<button data-action="restore-version" data-index="${i}"><b>Version ${i+1}</b><small>${dateLabel(v.createdAt)} · ${writingStats(v.answer).words} words</small></button>`).reverse().join('')}</div>`:'<p class="muted small">Save a version when you want to keep a snapshot.</p>'}<label class="checkline"><input id="writing-done" type="checkbox" ${draft.status==='complete'?'checked':''}> Mark task complete</label></section></aside></div>`;
}
function writingStats(text) {
  const trimmed=String(text||'').trim(); return { words:trimmed?trimmed.split(/\s+/u).length:0, chars:String(text||'').length, sentences:trimmed?(trimmed.match(/[.!?]+(?=\s|$)/g)||[]).length:0, paragraphs:trimmed?trimmed.split(/\n\s*\n/u).filter(x=>x.trim()).length:0 };
}

async function speakingView() {
  const sessionRows=await db.all('sessions'); const tasks=sessionRows.filter(s=>s.kind==='speaking-task');
  if (activeSpeakingId) {
    const task=tasks.find(t=>t.id===activeSpeakingId); if (task) return speakingEditor(task);
    activeSpeakingId=null;
  }
  const imported=exams.flatMap(e=>allExamQuestions(e).filter(r=>r.section.skill==='speaking').map(r=>({exam:e,row:r})));
  const totalSaved=recordings.reduce((n,r)=>n+(r.blob?.size||0),0);
  return `<div class="page-intro"><div><p class="eyebrow">PROMPT · PREPARE · RECORD · REFLECT</p><h2>Speaking studio</h2><p class="muted">Practice with your own prompts or open a speaking task from your examination library.</p></div><button class="button primary" data-action="new-speaking-task">＋ Create speaking task</button></div>
    ${tasks.length||imported.length?`<div class="task-choice-list">${tasks.map(t=>`<article class="task-choice card"><div class="task-choice-icon">◉</div><div><h3>${esc(t.title)}</h3><p class="muted">${esc(t.topic||'Custom topic')} · ${t.questions?.length||1} prompt${(t.questions?.length||1)===1?'':'s'} · ${recordings.filter(r=>r.taskId===t.id).length} recordings</p></div><button class="button primary" data-action="open-speaking" data-id="${esc(t.id)}">Practice →</button><button class="icon-button" data-action="delete-speaking-task" data-id="${esc(t.id)}" title="Delete task">×</button></article>`).join('')}${imported.map(({exam,row})=>`<article class="task-choice card"><div class="task-choice-icon">▤</div><div><h3>${esc(row.task.title)}</h3><p class="muted">${esc(exam.title)} · Examination task</p></div><button class="button soft" data-action="import-speaking-task" data-exam="${esc(exam.id)}" data-task="${esc(row.task.id)}">Add to studio →</button></article>`).join('')}</div>`:empty('Build your speaking portfolio','Add a prompt to practise without an imported exam. Your recordings are stored locally in IndexedDB.')}
    <div class="storage-inline"><span>Saved recordings · ${recordings.length}</span><strong>${formatBytes(totalSaved)}</strong><button class="button text-button" data-action="navigate" data-page="settings">Manage storage</button></div><div id="speaking-task-form"></div>`;
}
function speakingEditor(task) {
  const saved=recordings.filter(r=>r.taskId===task.id).sort((a,b)=>b.createdAt-a.createdAt);
  const selected=Number(task.activeQuestion||0); const prompt=(task.questions||[])[selected]||task.questions?.[0]||{};
  return `<div class="writer-head"><div><button class="text-link" data-action="back-speaking">← All speaking tasks</button><h2>${esc(task.title)}</h2><p class="muted">${esc(task.topic||'Independent prompt')}</p></div><button class="button soft" data-action="edit-speaking-task">Edit task</button></div>
  <div class="speaking-workspace"><div class="speaking-main"><section class="card speaking-prompt"><div class="side-card-heading"><span class="eyebrow">SPEAKING PROMPT ${task.questions?.length>1?`${selected+1} / ${task.questions.length}`:''}</span>${task.questions?.length>1?`<select id="speaking-question-select">${task.questions.map((q,i)=>`<option value="${i}" ${i===selected?'selected':''}>Prompt ${i+1}</option>`).join('')}</select>`:''}</div><h3>${esc(prompt.prompt||prompt.text||'Add a speaking prompt.')}</h3>${prompt.followUps?.length?`<details><summary>Follow-up questions</summary><ul>${prompt.followUps.map(q=>`<li>${esc(q)}</li>`).join('')}</ul></details>`:''}<p class="muted">${esc(task.instructions||'Use your preparation time to organise a clear response and specific examples.')}</p></section>
  <section class="card speaking-notes"><span class="eyebrow">PREPARATION NOTES</span><textarea id="speaking-notes" placeholder="Position / main points / examples / conclusion">${esc(task.notes||'')}</textarea></section>
  <section class="card speaking-timer"><div class="timer-set"><label>Preparation minutes<input id="prep-minutes" type="number" min="0" max="60" value="${task.prepMinutes??2}"></label><label>Speaking minutes<input id="talk-minutes" type="number" min="1" max="60" value="${task.talkMinutes??3}"></label><div class="large-clock" id="speaking-clock">${timeLabel(speakingTimerState?.remainingSec??(Number(task.prepMinutes??2)*60))}</div></div><div class="button-row"><button class="button soft" data-action="speak-prep">Start preparation</button><button class="button primary" data-action="speak-record">Start recording</button><button class="button soft" data-action="speak-pause" ${mediaRecorder?.state==='recording'||mediaRecorder?.state==='paused'?'':'disabled'}>${mediaRecorder?.state==='paused'?'Resume':'Pause'}</button><button class="button danger" data-action="speak-stop" ${mediaRecorder?.state==='recording'||mediaRecorder?.state==='paused'?'':'disabled'}>Finish</button><button class="button soft" data-action="speak-reset">Reset timers</button></div><div class="recording-status ${mediaRecorder?.state==='recording'?'recording':''}" id="recording-status">${mediaRecorder?.state==='recording'?`● Recording · ${timeLabel(Math.floor((Date.now()-recordingStarted)/1000))}`:mediaRecorder?.state==='paused'?'Recording paused.':'Microphone permission is requested only when you start a recording.'}</div></section>
  <div id="current-recording"></div><div id="speaking-task-form"></div></div><aside class="speaking-side"><section class="card self-assess"><span class="eyebrow">SELF ASSESSMENT</span><h3>Response review</h3>${['Fluency and coherence','Lexical resource','Grammar range and accuracy','Pronunciation','Task response'].map((label,i)=>`<label class="rubric-line"><span>${label}</span><select data-speaking-rubric="${i}"><option value="">—</option>${[1,2,3,4,5].map(v=>`<option value="${v}" ${Number(task.rubric?.[i])===v?'selected':''}>${v} / 5</option>`).join('')}</select></label>`).join('')}<textarea id="speaking-feedback" class="feedback-note" placeholder="Feedback notes">${esc(task.feedback||'')}</textarea></section>
  <section class="card recordings-card"><div class="side-card-heading"><h3>Attempts</h3><span>${saved.length}</span></div>${saved.length?saved.map((r,i)=>`<div class="recording-item"><div><b>Attempt ${saved.length-i}</b><small>${dateLabel(r.createdAt)} · ${formatBytes(r.blob?.size||0)}</small></div><audio controls preload="none" src="${esc(recordingUrl(r))}"></audio><div class="button-row"><button class="button text-button" data-action="download-recording" data-id="${esc(r.id)}">Download</button><button class="button text-button" data-action="delete-recording" data-id="${esc(r.id)}">Delete</button></div></div>`).join(''):'<p class="muted small">Completed recordings will appear here. You can keep multiple attempts for comparison.</p>'}</section></aside></div>`;
}
function recordingUrl(recording) { if(!recording.blob)return '';if(!recordingUrls.has(recording.id))recordingUrls.set(recording.id,URL.createObjectURL(recording.blob));return recordingUrls.get(recording.id); }
function formatBytes(bytes) { if (!bytes) return '0 B'; const units=['B','KB','MB','GB']; const i=Math.min(units.length-1,Math.floor(Math.log(bytes)/Math.log(1024))); return `${(bytes/1024**i).toFixed(i?1:0)} ${units[i]}`; }

function toast(message, kind='') {
  const host=$('#toast-region'); if (!host) return; host.innerHTML=`<div class="toast ${kind}">${esc(message)}</div>`; clearTimeout(toast.timer); toast.timer=setTimeout(()=>host.replaceChildren(),3400);
}
async function navigate(target) {
  if(target!=='shop'&&previewShopItemId){previewShopItemId=null;applyPreferences();}
  if (page==='writing' && activeWritingId) await flushWriting().catch(()=>{});
  if (page==='speaking' && activeSpeakingId) await saveSpeakingTask().catch(()=>{});
  if (page==='practice' && activeAttempt?.status==='in-progress') await flushPracticeAnswerSave().catch(()=>{});
  if (activeAttempt?.status==='completed' && target!=='results') { activeAttempt=null; db.remove('sessions','active-attempt').catch(()=>{}); }
  page=target; activeWritingId=null; activeSpeakingId=null; document.body.classList.remove('focus-mode'); render(); window.scrollTo(0,0);
}
function bindGlobal() {
  if (globalBound) return; globalBound=true;
  document.addEventListener('click', onClick);
  document.addEventListener('change', onChange);
  document.addEventListener('input', onInput);
  document.addEventListener('submit', onSubmit);
  document.addEventListener('keydown', event=>{if(event.key==='Enter'&&event.target.id==='pdf-search-input'){event.preventDefault();pdfViewerSession?.viewer.search(event.target.value);}});
  document.addEventListener('dragover', event=>{ if (event.target.closest('#drop-zone,#pdf-drop-zone')) event.preventDefault(); });
  document.addEventListener('drop', event=>{ const file=event.dataTransfer.files?.[0];if(!file)return;const pdfZone=event.target.closest('#pdf-drop-zone');if(pdfZone){event.preventDefault();processPdfImport(file);return;}const packageZone=event.target.closest('#drop-zone');if(packageZone){event.preventDefault();processImport(file);} });
  window.addEventListener('beforeunload',()=>{ if (activeAttempt?.status==='in-progress') flushPracticeAnswerSave().catch(()=>{}); if (mediaStream) mediaStream.getTracks().forEach(track=>track.stop()); for (const url of recordingUrls.values()) URL.revokeObjectURL(url); });
  document.addEventListener('visibilitychange',()=>{ if(document.visibilityState==='hidden'){ if(activeAttempt?.status==='in-progress') flushPracticeAnswerSave().catch(()=>{}); if(page==='writing'&&activeWritingId) flushWriting().catch(()=>{}); if(page==='speaking'&&activeSpeakingId) saveSpeakingTask().catch(()=>{}); } });
}

async function onClick(event) {
  const el=event.target.closest('[data-action]'); if (!el) return; event.preventDefault();
  const action=el.dataset.action; const id=el.dataset.id;
  try {
    if (action==='navigate') return navigate(el.dataset.page);
    if (action==='theme') { await saveSetting('theme',settings.theme==='dark'?'light':'dark'); applyPreferences(); render(); return; }
    if (action==='load-sample') return loadSample();
    if (action==='clear-import') { pendingImport=null; return render(); }
    if (action==='delete-pdf') return deletePdf(id);
    if (action==='confirm-import') return confirmImport();
    if (action==='download-schema') return download(textFile(await (await fetch('/schema/exam.schema.json')).text()),'hsg-exam-schema.json');
    if (action==='download-doc') { const file=el.dataset.file; return download(textFile(await (await fetch(`/${file}`)).text(),'text/markdown'),file); }
    if (action==='favorite-exam') { const exam=exams.find(e=>e.id===id); if (exam) { exam.favorite=!exam.favorite; await db.put('exams',exam); render(); } return; }
    if (action==='start-exam') return startExam(id);
    if (action==='start-task') return startTask(el.dataset.exam,el.dataset.task);
    if (action==='resume-attempt') { page='practice'; return render(); }
    if (action==='start-quick-default') return startQuickPractice(false);
    if (action==='start-quick-configured') return startQuickPractice(true);
    if (action==='shop-category') {shopCategory=el.dataset.category||'cosmetics';return render();}
    if (action==='purchase-shop-item') return buyShopItem(id);
    if (action==='equip-shop-item') return equipShopItem(id);
    if (action==='preview-shop-item') {previewShopItemId=previewShopItemId===id?null:id;applyPreferences();return render();}
    if (action==='stop-theme-preview') {previewShopItemId=null;applyPreferences();return render();}
    if (action==='submit-attempt') return submitAttempt();
    if (action==='timer-toggle') return togglePracticeTimer();
    if (action==='timer-reset') return resetPracticeTimer();
    if (action==='use-time-extension') return useTimeExtension();
    if (action==='use-focus-freeze') return useFocusFreeze();
    if (action==='toggle-combo-protection') { if(!practiceUtilitiesAllowed(activeAttempt))return;activeAttempt.comboProtectionOptIn=!activeAttempt.comboProtectionOptIn;await persistActive();return render(); }
    if (action==='use-hint-token') return useHintToken(id);
    if (action==='flag-question') return toggleFlag(id);
    if (action==='flag-unanswered') { const known=new Set(activeAttempt.answers?Object.keys(activeAttempt.answers):[]); for (const row of flattenAttemptQuestions()) { const key=row.key||`${row.examId}::${row.question.id}`; if (!known.has(key) && !(activeAttempt.flagged||[]).includes(key)) activeAttempt.flagged.push(key); } await persistActive(); render(); return; }
    if (action==='jump-question') { const node=document.getElementById(`q-${id}`);node?.scrollIntoView({behavior:'smooth',block:'center'});node?.querySelector('input,textarea,select')?.focus({preventScroll:true});return; }
    if (action==='jump-unanswered') { const row=flattenAttemptQuestions().find(item=>!activeAttempt.answers?.[item.key||`${item.examId}::${item.question.id}`]);if(row){const key=row.key||`${row.examId}::${row.question.id}`;document.getElementById(`q-${key}`)?.scrollIntoView({behavior:'smooth',block:'center'});}else toast('All questions have a response.');return; }
    if (action==='exam-details') return showExamDetails(id);
    if (action==='edit-question') return showQuestionEditor(el.dataset.exam,id);
    if (action==='export-exam') return exportExam(id);
    if (action==='close-dialog') return $('#arena-dialog')?.close();
    if (action==='delete-exam') return deleteExam(id);
    if (action==='start-section') return startSection(el.dataset.exam,el.dataset.section);
    if (action==='select-exam-part') return selectExamPart(el.dataset.taskKey,Number(el.dataset.page)||undefined);
    if (action==='select-exam-question') return selectExamQuestion(el.dataset.taskKey,id);
    if (action==='previous-part') return moveExamPart(-1);
    if (action==='next-part') return moveExamPart(1);
    if (action==='workspace-mobile-panel') { if(activeAttempt?.view){activeAttempt.view.mobilePanel=el.dataset.panel;$('.exam-workspace')?.setAttribute('data-mobile-panel',el.dataset.panel);$$('.exam-mobile-tabs button').forEach(button=>button.classList.toggle('active',button===el));await persistActive();}return; }
    if (action==='pdf-select-page') { pdfViewerSession?.viewer.setPage(Number(el.dataset.page));return; }
    if (action==='pdf-prev') { pdfViewerSession?.viewer.setPage(pdfViewerSession.viewer.page-1);return; }
    if (action==='pdf-next') { pdfViewerSession?.viewer.setPage(pdfViewerSession.viewer.page+1);return; }
    if (action==='pdf-zoom-in') { pdfViewerSession?.viewer.zoomIn();return; }
    if (action==='pdf-zoom-out') { pdfViewerSession?.viewer.zoomOut();return; }
    if (action==='pdf-fit-width') { pdfViewerSession?.viewer.fitWidth();return; }
    if (action==='pdf-fit-page') { pdfViewerSession?.viewer.fitPage();return; }
    if (action==='pdf-search') { pdfViewerSession?.viewer.search($('#pdf-search-input')?.value);return; }
    if (action==='save-pdf-note') return savePdfAnnotation(el.dataset.documentId);
    if (action==='pdf-fullscreen') { const target=$('#pdf-panel');if(document.fullscreenElement)await document.exitFullscreen();else await target?.requestFullscreen?.();return; }
    if (action==='pdf-collapse') { if(activeAttempt?.view){activeAttempt.view.pdfCollapsed=!activeAttempt.view.pdfCollapsed;$('.exam-workspace')?.classList.toggle('pdf-collapsed',activeAttempt.view.pdfCollapsed);el.textContent=activeAttempt.view.pdfCollapsed?'Show PDF':'Collapse PDF';await persistActive();}return; }
    if (action==='download-exam-json') { $('#arena-dialog')?.close(); return downloadExamJson(id); }
    if (action==='download-exam-pack') { $('#arena-dialog')?.close(); return downloadExamPack(id); }
    if (action==='builder-start') return startBuilderSession();
    if (action==='builder-select-visible') { $$('.builder-question:not([hidden]) .builder-check').forEach(input=>input.checked=true); updateBuilderCount(); return; }
    if (action==='builder-clear') { $$('.builder-check').forEach(input=>input.checked=false); updateBuilderCount(); return; }
    if (action==='builder-save') return saveBuilderPreset();
    if (action==='review-all') return startReviewDrill();
    if (action==='resolve-review') { const item=reviewItems.find(r=>r.id===id); if(item){item.resolved=true;await db.put('review',item);render();}return; }
    if (action==='review-question') return startReviewQuestion(el.dataset.exam,id);
    if (action==='open-mistake') { activeMistakeId=id;page='mistake-detail';return render(); }
    if (action==='start-mistake') return startMistakeRevision([id]);
    if (action==='start-selected-mistakes') return startMistakeRevision($$('[data-mistake-select]:checked').map(input=>input.value));
    if (action==='start-urgent-all') return startMistakeRevision(mistakes.filter(item=>item.status==='urgent').map(item=>item.id));
    if (action==='start-due-reinforcement') return startMistakeRevision(mistakes.filter(item=>item.status==='reinforcement'&&isReviewDue(item)).map(item=>item.id));
    if (action==='start-mistake-task') {const item=mistakes.find(value=>value.id===id);return item&&startMistakeRevision(mistakes.filter(value=>value.examId===item.examId&&value.source?.taskId===item.source?.taskId&&value.status!=='mastered').map(value=>value.id));}
    if (action==='save-mistake-notes') {const item=mistakes.find(value=>value.id===id);if(item){item.notes=$('#mistake-notes')?.value.trim()||'';item.updatedAt=Date.now();await db.put('mistakes',item);toast('Personal mistake notes saved.');}return;}
    if (action==='select-all-mistakes') { $$('[data-mistake-select]').forEach(input=>input.checked=true);updateMistakeSelectedCount();return; }
    if (action==='retry-incorrect-revision') return startMistakeRevision(String(el.dataset.ids||'').split(',').filter(Boolean));
    if (action==='save-manual-mark') return saveManualMark(Number(el.dataset.index));
    if (action==='retry-attempt') { if (activeAttempt) return startAttemptFromRows(activeAttempt.title,activeAttempt.questionRows||flattenAttemptQuestions(),activeAttempt.skill,activeAttempt.mode,activeAttempt.timer?.durationSec||0,activeAttempt.examId,activeAttempt.kind||'practice'); }
    if (action==='new-writing-task') return showWritingTaskForm();
    if (action==='writing-list') { await flushWriting(); activeWritingId=null; document.body.classList.remove('focus-mode'); return render(); }
    if (action==='cancel-writing-form') { $('#writing-task-form').replaceChildren(); return; }
    if (action==='open-writing') return openWritingTask(id);
    if (action==='open-imported-writing') return openImportedWriting(el.dataset.exam,el.dataset.task);
    if (action==='back-writing') { await flushWriting(); activeWritingId=null; document.body.classList.remove('focus-mode'); return render(); }
    if (action==='save-draft') return saveDraftVersion();
    if (action==='export-draft') return exportDraft();
    if (action==='export-writing-all') return exportWritingWorkspace();
    if (action==='toggle-focus' || action==='focus-toggle') { document.body.classList.toggle('focus-mode'); $('#writer-layout')?.classList.toggle('focused'); return; }
    if (action==='writing-timer-toggle') return toggleWritingTimer();
    if (action==='writing-timer-reset') return resetWritingTimer();
    if (action==='delete-writing-task') return deleteWritingTask(id);
    if (action==='restore-version') return restoreWritingVersion(Number(el.dataset.index));
    if (action==='new-speaking-task') return showSpeakingTaskForm();
    if (action==='cancel-speaking-form') { $('#speaking-task-form').replaceChildren(); return; }
    if (action==='open-speaking') { activeSpeakingId=id; speakingTimerState=null; return render(); }
    if (action==='back-speaking') { await saveSpeakingTask(); activeSpeakingId=null; if (speakingInterval) clearInterval(speakingInterval); return render(); }
    if (action==='import-speaking-task') return importSpeakingTask(el.dataset.exam,el.dataset.task);
    if (action==='delete-speaking-task') return deleteSpeakingTask(id);
    if (action==='edit-speaking-task') return showSpeakingTaskForm(id);
    if (action==='speak-prep') return startSpeakingPreparation();
    if (action==='speak-record') return startSpeakingRecording();
    if (action==='speak-stop') return stopSpeakingRecording();
    if (action==='speak-reset') return resetSpeakingTimer();
    if (action==='speak-pause') return pauseSpeakingRecording();
    if (action==='download-recording') return downloadRecording(id);
    if (action==='delete-recording') return deleteRecording(id);
    if (action==='backup-all') return exportFullBackup();
    if (action==='export-library') return exportFullLibrary();
    if (action==='export-progress') return exportProgress();
    if (action==='delete-recordings-all') return deleteAllRecordings();
    if (action==='delete-all-data') return deleteAllData();
    if (action==='font-up' || action==='font-down') { const passage=$('.passage-pane'); if(passage) passage.style.fontSize=`${Math.max(13,Math.min(23,(parseInt(getComputedStyle(passage).fontSize)||15)+(action==='font-up'?1:-1)))}px`; return; }
  } catch (error) { console.error(error); toast(error.message||'That action could not be completed.','error'); }
}

async function onChange(event) {
  const target=event.target;
  if(target.matches('[data-mistake-select]')){updateMistakeSelectedCount();return;}
  if(['mistake-skill','mistake-type','mistake-exam','mistake-section','mistake-date','mistake-frequency','mistake-sort'].includes(target.id)){
    if(target.id==='mistake-skill')mistakeFilters.skill=target.value;
    if(target.id==='mistake-type')mistakeFilters.questionType=target.value;
    if(target.id==='mistake-exam')mistakeFilters.examId=target.value;
    if(target.id==='mistake-section')mistakeFilters.sectionId=target.value;
    if(target.id==='mistake-date')mistakeFilters.dateRange=target.value;
    if(target.id==='mistake-frequency')mistakeFilters.minErrors=target.value;
    if(target.id==='mistake-sort')mistakeFilters.sort=target.value;
    return render();
  }
  if (target.id==='package-file' && target.files[0]) return processImport(target.files[0]);
  if (target.id==='pdf-file' && target.files[0]) return processPdfImport(target.files[0]);
  if (target.matches('[data-pdf-association]')) return associatePdf(target.dataset.pdfId,target.value);
  if (target.id==='pdf-page-number' && pdfViewerSession) { pdfViewerSession.viewer.setPage(target.value);return; }
  if (target.id==='pdf-pane-width' && activeAttempt?.view) { activeAttempt.view.panelWidth=Number(target.value);await saveSetting('pdfPaneWidth',Number(target.value));await persistActive();return; }
  if (target.id==='backup-file' && target.files[0]) return restoreFullBackup(target.files[0]);
  if (target.id==='writing-import-file' && target.files[0]) return importWritingWorkspace(target.files[0]);
  if (target.matches('.builder-check')) return updateBuilderCount();
  if (target.id==='library-search'||target.id==='library-skill'||target.id==='library-status'||target.id==='library-sort'||target.id==='library-score-section') return filterLibrary();
  if (target.id==='builder-skill'||target.id==='builder-mode'||target.id==='builder-duration'||target.id==='builder-name') return;
  if (target.id==='speaking-question-select' && activeSpeakingId) { const task=await getSpeakingTask(activeSpeakingId); task.activeQuestion=Number(target.value); await db.put('sessions',task); return render(); }
  if (target.id==='analytics-paper') { await saveSetting('analyticsExamId',target.value);return render(); }
  if (target.matches('[data-answer-question]') && (target.type==='radio' || target.type==='checkbox' || target.tagName==='SELECT')) return updatePracticeAnswer(target);
  if (target.matches('[data-rubric]')) { const draft=await currentDraft(); if(draft){draft.rubric={...(draft.rubric||{}),[target.dataset.rubric]:target.value};await queueDraftSave(draft);}return; }
  if (target.matches('[data-speaking-rubric]')) { const task=await getSpeakingTask(activeSpeakingId); if(task){task.rubric={...(task.rubric||{}),[target.dataset.speakingRubric]:target.value};await db.put('sessions',task);}return; }
  if (target.id==='writing-done') { const draft=await currentDraft(); if(draft){const wasComplete=draft.status==='complete';draft.status=target.checked?'complete':'open';await queueDraftSave(draft);const task=await db.get('sessions',draft.taskId);if(task){task.status=draft.status;await db.put('sessions',task);if(target.checked&&!wasComplete)await recordSkillActivity('writing',task.id,task.title,0,task.examId,'writing');}toast(target.checked?'Task marked complete.':'Task reopened.');}return; }
  if (target.id==='writing-minutes') { const draft=await currentDraft();if(draft){const seconds=Math.max(60,Math.min(36000,Number(target.value||35)*60));draft.timer={durationSec:seconds,remainingSec:seconds,running:false,lastTick:null};await db.put('drafts',draft);const clock=$('#writing-clock');if(clock)clock.textContent=timeLabel(seconds);}return; }
  if (target.id==='draft-font') { $('#draft-answer').style.fontSize=`${target.value}px`;return; }
  if (target.id==='setting-theme') { await saveSetting('theme',target.value);applyPreferences();return; }
  if (target.id==='setting-font') { await saveSetting('fontScale',Number(target.value));applyPreferences();return; }
  if (target.id==='setting-name') { await saveSetting('name',target.value.trim());return; }
  if (target.id==='setting-goal') { await saveSetting('dailyGoalMinutes',Math.max(5,Number(target.value)||15));return; }
  if (target.id==='setting-weekly-goal') { await saveSetting('weeklyGoalMinutes',Math.max(30,Math.min(600,Number(target.value)||90)));return; }
  if (target.id==='setting-coin-cap') { await saveSetting('dailyCoinCap',Math.max(5,Math.min(100,Number(target.value)||35)));return; }
  if (target.matches('[data-rest-day]')) { await saveSetting('restDays',$$('[data-rest-day]:checked').map(input=>Number(input.value)));return; }
  if (target.id==='setting-autosubmit') { await saveSetting('autoSubmit',target.checked);return; }
  if (target.id==='setting-reduced-motion') { await saveSetting('reduceMotion',target.checked);applyPreferences();return; }
  if (target.id==='setting-ambient-effects') { await saveSetting('ambientEffects',target.checked);applyPreferences();return; }
  if (target.id==='setting-audio-replays') { await saveSetting('audioReplayLimit',Math.max(1,Math.min(10,Number(target.value)||1)));return; }
}
function updateMistakeSelectedCount(){const label=$('#mistake-selected-count');if(label)label.textContent=`${$$('[data-mistake-select]:checked').length} selected`;}

function onInput(event) {
  const t=event.target;
  if (t.id==='pdf-pane-width') { const value=Math.max(30,Math.min(70,Number(t.value)||48));$('.exam-workspace')?.style.setProperty('--pdf-pane-width',`${value}%`);if(activeAttempt?.view)activeAttempt.view.panelWidth=value;return; }
  if (t.id==='library-search'||t.id==='library-skill'||t.id==='library-status'||t.id==='library-sort') return filterLibrary();
  if (t.id==='builder-search') { const q=t.value.trim().toLowerCase(); $$('.builder-question').forEach(row=>row.hidden=q&&!row.dataset.search.includes(q));return; }
  if (t.matches('[data-answer-question]') && t.type!=='radio' && t.type!=='checkbox' && t.tagName!=='SELECT') { updatePracticeAnswer(t); return; }
  if (t.id==='draft-answer'||t.id==='draft-notes'||t.id==='draft-min'||t.id==='draft-max'||t.id==='draft-feedback') { updateWritingDraft(); return; }
  if (t.id==='speaking-notes'||t.id==='speaking-feedback'||t.id==='prep-minutes'||t.id==='talk-minutes') { saveSpeakingDraftFields(); return; }
}
async function onSubmit(event) {
  if (event.target.id==='writing-task-form-element') { event.preventDefault(); return createWritingTask(new FormData(event.target)); }
  if (event.target.id==='speaking-task-form-element') { event.preventDefault(); return createSpeakingTask(new FormData(event.target),event.target.dataset.edit); }
  if (event.target.id==='question-editor') { event.preventDefault(); return saveQuestionEdits(new FormData(event.target)); }
}

async function processImport(file) {
  try {
    pendingImport=await readPackageFile(file);
    pendingImport.fileName=file.name;
    pendingImport.validation.warnings.push(...(pendingImport.validation.warnings.length?[]:[]));
    await render();
    if (page!=='import') { page='import'; await render(); }
    toast(pendingImport.validation.ok?'Package validated. Review warnings before saving.':'Package needs corrections before saving.',pendingImport.validation.ok?'':'error');
  } catch (error) { pendingImport=null; page='import'; await render(); toast(error.message,'error'); }
}
async function processPdfImport(file) {
  try {
    if (!file?.name?.toLowerCase().endsWith('.pdf') && file?.type !== 'application/pdf') throw new Error('Choose a PDF file.');
    const header = new TextDecoder('latin1').decode(new Uint8Array(await file.slice(0, 1024).arrayBuffer()));
    if (!header.includes('%PDF-')) throw new Error('This file does not contain a valid PDF header.');
    const { inspectPdf } = await import('./pdf-viewer.js');
    const info = await inspectPdf(file);
    const document = { id: uid('pdf'), examId: null, fileName: file.name, mimeType: 'application/pdf', size: file.size, pageCount: info.pageCount, title: info.title, importedAt: Date.now(), blob: file.slice(0, file.size, 'application/pdf') };
    await db.put('documents', document);
    documents = await db.all('documents');
    await render();
    toast(`Imported ${document.fileName} · ${document.pageCount} pages.`);
  } catch (error) {
    toast(error.message || 'Could not import this PDF.','error');
  } finally {
    const input = $('#pdf-file');
    if (input) input.value = '';
  }
}
async function associatePdf(documentId, examId) {
  const document = documents.find(item => item.id === documentId);
  if (!document) return toast('Source PDF not found.','error');
  const previous = exams.find(exam => exam.id === document.examId);
  const next = exams.find(exam => exam.id === examId);
  if (examId && !next) return toast('Choose an examination in this library.','error');
  const updatedDocument = { ...document, examId: examId || null };
  const operations = [{ store:'documents', type:'put', value:updatedDocument }];
  if (previous) {
    previous.sourceDocumentIds = (previous.sourceDocumentIds || []).filter(id => id !== documentId);
    previous.sourceDocuments = (previous.sourceDocuments || []).filter(item => item.id !== documentId);
    if (previous.sourceDocumentId === documentId) previous.sourceDocumentId = previous.sourceDocumentIds[0] || null;
    if(previous.originalDocumentFilename===document.fileName){const nextSource=previous.sourceDocuments[0];if(nextSource)previous.originalDocumentFilename=nextSource.fileName||nextSource.title;else delete previous.originalDocumentFilename;}
    operations.push({ store:'exams', type:'put', value:previous });
  }
  if (next) {
    next.sourceDocumentIds = [...new Set([...(next.sourceDocumentIds || []), documentId])];
    next.sourceDocuments = [...(next.sourceDocuments || []).filter(item => item.id !== documentId), sourceDocumentReference(updatedDocument)];
    next.sourceDocumentId ||= documentId;
    next.originalDocumentFilename ||= document.fileName;
    operations.push({ store:'exams', type:'put', value:next });
  }
  await db.writeBatch(operations);
  documents = await db.all('documents');
  exams = await db.all('exams');
  await render();
  toast(next ? `Attached PDF to ${next.title}.` : 'PDF left unattached.');
}
async function deletePdf(documentId) {
  const document = documents.find(item => item.id === documentId);
  if (!document) return;
  if (!confirm(`Delete “${document.fileName}” from local storage? This does not change the original file on your device.`)) return;
  const exam = exams.find(item => item.id === document.examId);
  const operations = [{ store:'documents', type:'delete', key:documentId }];
  if (exam) {
    exam.sourceDocumentIds = (exam.sourceDocumentIds || []).filter(id => id !== documentId);
    exam.sourceDocuments = (exam.sourceDocuments || []).filter(item => item.id !== documentId);
    if (exam.sourceDocumentId === documentId) exam.sourceDocumentId = exam.sourceDocumentIds[0] || null;
    if(exam.originalDocumentFilename===document.fileName){const nextSource=exam.sourceDocuments[0];if(nextSource)exam.originalDocumentFilename=nextSource.fileName||nextSource.title;else delete exam.originalDocumentFilename;}
    operations.push({ store:'exams', type:'put', value:exam });
  }
  for (const note of annotations.filter(item => item.documentId === documentId)) operations.push({ store:'annotations', type:'delete', key:note.id });
  await db.writeBatch(operations);
  documents = await db.all('documents'); annotations = await db.all('annotations'); exams = await db.all('exams');
  await render();
  toast('Local PDF and its Arena annotations deleted.');
}
async function loadSample() {
  try { const response=await fetch(samplePath); if(!response.ok) throw new Error('Sample package is missing.'); const manifest=await response.json(); pendingImport={manifest,assets:new Map(),validation:validateExam(manifest),fileName:'demo-exam.json'}; await render(); }
  catch(error){toast(error.message,'error');}
}
async function confirmImport() {
  if (!pendingImport?.validation?.ok) return;
  const exam=asExam(pendingImport.manifest); const existing=exams.find(e=>e.id===exam.id);
  if (existing && !confirm(`Replace “${existing.title}” with the newly validated package? Existing attempt history will remain.`)) return;
  const packageAssets=[...pendingImport.assets].map(([path,bytes])=>({path,blob:bytes instanceof Blob?bytes:new Blob([bytes],{type:path.toLowerCase().endsWith('.pdf')?'application/pdf':''}),size:bytes.size??bytes.byteLength??0}));
  const preservedIds=existing?.sourceDocumentIds||[];
  const preservedDocuments=existing?.sourceDocuments||[];
  const record={...exam,sourceDocumentIds:[...new Set([...(exam.sourceDocumentIds||[]),...preservedIds])],sourceDocuments:[...(exam.sourceDocuments||[]),...preservedDocuments.filter(item=>!(exam.sourceDocuments||[]).some(next=>next.id===item.id))],importedAt:existing?.importedAt||Date.now(),updatedAt:Date.now(),packageType:pendingImport.manifest.packageType,schemaVersion:pendingImport.manifest.schemaVersion,packageAssets,transcriptionNotes:pendingImport.manifest.transcriptionNotes||[]};
  const packageByPath=new Map(packageAssets.map(asset=>[asset.path,asset]));
  const embeddedDocuments=[];
  const declared=Array.isArray(exam.sourceDocuments)?exam.sourceDocuments:[];
  const declaredPaths=new Set();
  for(const source of declared){
    if(!source?.path)continue;
    const asset=packageByPath.get(source.path);if(!asset)continue;
    declaredPaths.add(source.path);
    embeddedDocuments.push({id:source.id,examId:exam.id,fileName:source.fileName||source.title||source.path.split('/').at(-1),title:source.title||'',mimeType:'application/pdf',size:asset.size,pageCount:source.pageCount||null,importedAt:Date.now(),packagePath:source.path,blob:asset.blob});
  }
  for(const asset of packageAssets.filter(item=>item.path.toLowerCase().endsWith('.pdf')&&!declaredPaths.has(item.path))){
    embeddedDocuments.push({id:uid('pdf'),examId:exam.id,fileName:asset.path.split('/').at(-1),title:'',mimeType:'application/pdf',size:asset.size,pageCount:null,importedAt:Date.now(),packagePath:asset.path,blob:asset.blob});
  }
  if(embeddedDocuments.length){record.sourceDocumentIds=[...new Set([...record.sourceDocumentIds,...embeddedDocuments.map(item=>item.id)])];record.sourceDocuments=[...record.sourceDocuments,...embeddedDocuments.filter(item=>!record.sourceDocuments.some(source=>source.id===item.id)).map(item=>sourceDocumentReference(item,item.packagePath))];record.sourceDocumentId ||= embeddedDocuments[0].id;}
  await db.writeBatch([{store:'exams',type:'put',value:record},...embeddedDocuments.map(value=>({store:'documents',type:'put',value}))]);
  exams=await db.all('exams');documents=await db.all('documents');pendingImport=null;page='library';await render();toast(`Imported “${record.title}” with ${countQuestions(record)} questions.`);
}
async function filterLibrary() {
  const q=($('#library-search')?.value||'').toLowerCase().trim(); const skill=$('#library-skill')?.value||''; const status=$('#library-status')?.value||''; const sort=$('#library-sort')?.value||'year';
  let list=exams.filter(e=>{const questionText=allExamQuestions(e).map(r=>`${r.section.title} ${r.task.title} ${r.task.instructions||''} ${r.question.prompt}`).join(' ');const searchable=[e.title,e.year,e.source,e.originalDocumentFilename,e.issuingAuthority,e.province,e.institution,e.competitionName,e.competition,e.examinationType,e.round,e.subject,e.examDate,e.session,e.tags?.join(' '),e.notes,questionText].join(' ').toLowerCase();const hasSkill=!skill||(e.sections||[]).some(s=>s.skill===skill);const done=attempts.some(a=>a.examId===e.id&&a.kind==='exam'&&a.status==='completed');return (!q||searchable.includes(q))&&hasSkill&&(!status||(status==='completed'?done:!done));});
  const sectionKey=$('#library-score-section')?.value||'overall';
  if(sort==='title') list.sort((a,b)=>a.title.localeCompare(b.title)); else if(sort==='imported') list.sort((a,b)=>(b.importedAt||0)-(a.importedAt||0)); else if(['performance','performance-low','section-high','section-low'].includes(sort))list=sortByPerformance(list,attempts,sort.startsWith('section-')?sectionKey:'overall',sort.endsWith('-low')?'asc':'desc');else list.sort((a,b)=>Number(b.year||0)-Number(a.year||0));
  $('#library-results').innerHTML=list.length?`<div class="exam-grid">${list.map(examCard).join('')}</div>`:empty('No matching papers','Try another search term or filter.');
}
function bestResult(examId) { return Math.max(0,...attempts.filter(a=>a.examId===examId&&a.percent!==undefined).map(a=>a.percent)); }
function showExamDetails(id) {
  const exam=exams.find(e=>e.id===id); if(!exam)return;
  const prior=attempts.filter(a=>a.examId===id).sort((a,b)=>(b.finishedAt||b.startedAt)-(a.finishedAt||a.startedAt));
  const questions=allExamQuestions(exam);
  const identity=[exam.issuingAuthority,exam.institution||exam.province,exam.competitionName||exam.competition,exam.round,exam.subject,exam.examDate,exam.session,exam.originalDocumentFilename].filter(Boolean);
  showDialog(`<span class="eyebrow">EXAMINATION DETAILS</span><h2>${esc(exam.title)}</h2><p>${esc(exam.examinationType||'')}${exam.year?` · ${esc(exam.year)}`:''}${exam.source?` · ${esc(exam.source)}`:''}</p>${identity.length?`<div class="exam-identity">${identity.map(value=>`<span>${esc(value)}</span>`).join('')}</div>`:''}<div class="preview-metrics"><div><b>${countQuestions(exam)}</b><span>questions</span></div><div><b>${exam.sections?.length||0}</b><span>sections</span></div><div><b>${exam.totalDurationMinutes??'—'}</b><span>minutes</span></div><div><b>${exam.totalMarks??'—'}</b><span>marks</span></div></div><h3>Sections</h3><div class="dialog-sections">${(exam.sections||[]).map(s=>`<div><b>${esc(s.title)}</b><span>${esc(s.skill||'')} · ${s.tasks?.length||0} tasks · ${(s.tasks||[]).reduce((n,t)=>n+t.questions.length,0)} questions</span><button class="button soft" data-action="start-section" data-exam="${esc(id)}" data-section="${esc(s.id)}">Start section</button></div>`).join('')}</div><details class="dialog-question-edit"><summary>Edit question wording or answer keys</summary>${questions.map(row=>`<div><span><b>${esc(row.task.title)} · ${esc(row.question.number??row.question.id)}</b><small>${esc(row.question.prompt)}</small></span><button class="button text-button" data-action="edit-question" data-exam="${esc(id)}" data-id="${esc(row.question.id)}">Edit</button></div>`).join('')}</details><h3>Previous attempts</h3>${prior.length?prior.map(a=>`<p class="dialog-attempt">${dateLabel(a.finishedAt||a.startedAt)} <b>${a.percent===undefined?'Unscored':`${Math.round(a.percent)}%`}</b></p>`).join(''):'<p class="muted">No attempts recorded.</p>'}<div class="button-row end-row"><button class="button danger-outline" data-action="delete-exam" data-id="${esc(id)}">Delete paper</button><button class="button primary" data-action="start-exam" data-id="${esc(id)}">Start full paper</button></div>`);
}
function showDialog(content) {
  let dialog=$('#arena-dialog'); if (!dialog) { dialog=document.createElement('dialog');dialog.id='arena-dialog';dialog.className='arena-dialog';document.body.append(dialog); }
  dialog.innerHTML=`<button class="dialog-close" data-action="close-dialog" aria-label="Close">×</button><div class="dialog-content">${content}</div>`; if(!dialog.open)dialog.showModal();
}
function showQuestionEditor(examId,questionId) {
  const exam=exams.find(e=>e.id===examId);const row=exam&&allExamQuestions(exam).find(r=>r.question.id===questionId);if(!row)return;
  const q=row.question;const accepted=q.acceptedAnswers??(q.answer!==undefined?[q.answer]:[]);const method=q.marking?.method||'unavailable';
  showDialog(`<span class="eyebrow">SOURCE CONTENT AND MARKING</span><h2>Edit question</h2><p class="muted">The original source metadata remains attached. Your edits are stored in this local copy of the paper.</p><form id="question-editor"><input type="hidden" name="examId" value="${esc(examId)}"><input type="hidden" name="questionId" value="${esc(questionId)}"><label>Question wording<textarea name="prompt" rows="5" required>${esc(q.prompt)}</textarea></label><div class="form-row"><label>Marking method<select name="method">${['exact','normalized','partial','manual','unavailable'].map(m=>`<option value="${m}" ${method===m?'selected':''}>${m}</option>`).join('')}</select></label><label>Verification<select name="verification"><option value="verified" ${q.verification?.status==='verified'?'selected':''}>Verified</option><option value="uncertain" ${q.verification?.status==='uncertain'?'selected':''}>Uncertain</option><option value="unverified" ${!q.verification?.status||q.verification?.status==='unverified'?'selected':''}>Unverified</option></select></label></div><label>Accepted answers as JSON<textarea name="acceptedAnswers" rows="4" spellcheck="false">${esc(JSON.stringify(accepted,null,2))}</textarea></label><small>Use a JSON array. Keep “unavailable” if no verified official key was supplied.</small><label>Transcription / verification note<textarea name="note" rows="3">${esc(q.verification?.note||'')}</textarea></label><div class="button-row end-row"><button type="button" class="button soft" data-action="exam-details" data-id="${esc(examId)}">Cancel</button><button class="button primary">Save question</button></div></form>`);
}
async function saveQuestionEdits(form) {
  const exam=exams.find(e=>e.id===form.get('examId'));const row=exam&&allExamQuestions(exam).find(r=>r.question.id===form.get('questionId'));if(!row)return;
  let accepted;try{accepted=JSON.parse(String(form.get('acceptedAnswers')||'[]'));}catch(error){return toast(`Accepted answers must be valid JSON: ${error.message}`,'error');}
  if(!Array.isArray(accepted))return toast('Accepted answers must be a JSON array.','error');
  const method=String(form.get('method'));if(['exact','normalized','partial'].includes(method)&&accepted.length===0)return toast('Automatic marking requires accepted answers.','error');
  const q=row.question;if(!q.sourceOriginal)q.sourceOriginal={prompt:q.prompt,acceptedAnswers:q.acceptedAnswers,answer:q.answer,marking:q.marking,verification:q.verification};
  q.prompt=String(form.get('prompt')||'');q.marking={...(q.marking||{}),method};q.verification={status:String(form.get('verification')||'unverified'),note:String(form.get('note')||'')};
  if(accepted.length)q.acceptedAnswers=accepted;else delete q.acceptedAnswers;
  if(['exact','normalized','partial'].includes(method))q.answer=accepted[0];else delete q.answer;
  const check=validateExam(makePackage(stripExamStorage(exam)));if(!check.ok)return toast(`Question edit is invalid: ${check.errors[0].path} ${check.errors[0].message}`,'error');
  exam.updatedAt=Date.now();await db.put('exams',exam);exams=await db.all('exams');showExamDetails(exam.id);toast('Question updated with its source history preserved.');
}
async function exportExam(id) {
  const exam=exams.find(e=>e.id===id);if(!exam)return;
  const packageValue=makePackage(stripExamStorage(exam), (exam.packageAssets||[]).map(a=>({path:a.path,mimeType:a.blob?.type||'application/octet-stream'})));
  showDialog(`<span class="eyebrow">EXPORT PAPER</span><h2>${esc(exam.title)}</h2><p>Choose an examination content export. JSON contains text and metadata only; choose HSG Pack to preserve bundled audio and image assets. User progress remains separate.</p><div class="button-column"><button class="button primary" data-action="download-exam-json" data-id="${esc(id)}">Download JSON</button><button class="button soft" data-action="download-exam-pack" data-id="${esc(id)}">Download HSG Pack</button></div>`);
}
function stripExamStorage(exam) { const {packageAssets,importedAt,updatedAt,favorite,...data}=exam; return data; }
async function downloadExamJson(id) { const exam=exams.find(e=>e.id===id);if(!exam)return;download(textFile(JSON.stringify(makePackage(stripExamStorage(exam)),null,2)) ,`${safeName(exam.title)}.json`); }
async function downloadExamPack(id) {
  const exam=exams.find(e=>e.id===id);if(!exam)return;
  download(makeZip(await buildExamPackFiles(exam)),`${safeName(exam.title)}.hsgpack`);
}
async function buildExamPackFiles(exam) {
  const assets=new Map((exam.packageAssets||[]).map(asset=>[asset.path,asset.blob]));
  const referenced=new Set(exam.sourceDocumentIds||[]);
  const localDocuments=documents.filter(item=>(item.examId===exam.id||referenced.has(item.id))&&item.blob);
  const sourceById=new Map((exam.sourceDocuments||[]).map(item=>[item.id,{...item}]));
  for(const document of localDocuments){
    let path=document.packagePath||`source-documents/${safeName(document.fileName)}`;
    if(assets.has(path)&&!document.packagePath){const dot=path.lastIndexOf('.');path=`${dot<0?path:path.slice(0,dot)}-${safeName(document.id)}${dot<0?'':path.slice(dot)}`;}
    assets.set(path,document.packagePath&&assets.has(path)?assets.get(path):document.blob);
    sourceById.set(document.id,sourceDocumentReference(document,path));
  }
  const packageExam={...stripExamStorage(exam),sourceDocuments:[...sourceById.values()]};
  const descriptors=[...assets].map(([path,blob])=>({path,mimeType:blob?.type||'application/octet-stream'}));
  const files=[['manifest.json',JSON.stringify(makePackage(packageExam,descriptors),null,2)]];
  for(const [path,blob] of assets)files.push([path,new Uint8Array(await blob.arrayBuffer())]);
  return files;
}
function safeName(name) { return String(name||'exam').normalize('NFKD').replace(/[^\w.-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,80)||'exam'; }

function startExam(id) {
  const exam=exams.find(e=>e.id===id); if(!exam)return;
  $('#arena-dialog')?.close();
  const rows=allExamQuestions(exam).map(row=>({...row,key:`${row.examId}::${row.question.id}`}));
  if(!rows.length)return toast('This paper has no questions to practise.','error');
  return startAttemptFromRows(exam.title,rows,'mixed','exam',Number(exam.totalDurationMinutes||0)*60,id,'exam');
}
async function selectExamPart(key, pageNumber) {
  const rows=flattenAttemptQuestions().filter(row=>taskKey(row)===key);
  if(!rows.length)return;
  activeAttempt.view ||= {};
  activeAttempt.view.selectedTaskKey=key;
  activeAttempt.view.documentId=sourceDocumentFor(rows[0])?.id||null;
  activeAttempt.view.page=rowDocumentPage(rows[0],Number(pageNumber)||rowPage(rows[0]));
  activeAttempt.view.focusQuestionKey=null;
  await persistActive();
  await render();
}
async function selectExamQuestion(key, questionKey) {
  const row=flattenAttemptQuestions().find(item=>taskKey(item)===key&&(item.key||`${item.examId}::${item.question.id}`)===questionKey);
  if(!row)return;
  activeAttempt.view ||= {};
  activeAttempt.view.selectedTaskKey=key;
  activeAttempt.view.documentId=sourceDocumentFor(row)?.id||null;
  activeAttempt.view.page=rowDocumentPage(row,Number(row.question.sourcePage)||rowPage(row));
  activeAttempt.view.focusQuestionKey=questionKey;
  await persistActive();
  await render();
}
async function moveExamPart(direction) {
  const rows=flattenAttemptQuestions();const keys=[...new Set(rows.map(taskKey))];
  const index=keys.indexOf(activeAttempt?.view?.selectedTaskKey);const next=keys[index+direction];
  if(next)await selectExamPart(next);
}
function startSection(examId,sectionId) {
  $('#arena-dialog')?.close(); const exam=exams.find(e=>e.id===examId);const section=exam?.sections.find(s=>s.id===sectionId);if(!exam||!section)return;
  const rows=allExamQuestions(exam).filter(row=>row.section.id===sectionId).map(row=>({...row,key:`${row.examId}::${row.question.id}`}));
  return startAttemptFromRows(`${exam.title} · ${section.title}`,rows,section.skill||'mixed','exam',Number(section.durationMinutes||0)*60,examId,'section');
}
function startTask(examId,taskId) {
  const exam=exams.find(e=>e.id===examId);const rows=exam?allExamQuestions(exam).filter(row=>row.task.id===taskId).map(row=>({...row,key:`${row.examId}::${row.question.id}`})):[];
  if(!rows.length)return toast('Task not found.','error');
  return startAttemptFromRows(rows[0].task.title,rows,rows[0].section.skill||'mixed','learning',Number(rows[0].task.durationMinutes||rows[0].section.durationMinutes||0)*60,examId,'task');
}
async function startAttemptFromRows(title,rows,skill='mixed',mode='learning',durationSec=0,examId=rows[0]?.examId,recordKind='practice') {
  if(!rows.length)return toast('Select at least one question.','error');
  if(activeAttempt?.status==='in-progress'&&!confirm('Replace the current in-progress session? Its current answers have been saved.'))return;
  await flushPracticeAnswerSave();
  const duration=Math.max(0,Number(durationSec)||0);
  activeAttempt={id:uid('attempt'),key:'active-attempt',kind:recordKind,title,examId,examIds:[...new Set(rows.map(r=>r.examId))],questionRows:rows,questionIds:rows.map(r=>r.question.id),skill,mode,status:'in-progress',startedAt:Date.now(),answers:{},flagged:[],view:{selectedTaskKey:taskKey(rows[0]),page:rowPage(rows[0]),panelWidth:Number(settings.pdfPaneWidth)||48,mobilePanel:'answers'},timer:{durationSec:duration,remainingSec:duration,running:false,lastTick:null}};
  page='practice'; await persistActive(); await render(); return activeAttempt;
}
function startBuilderSession() {
  const selected=$$('.builder-check:checked'); if(!selected.length)return toast('Select one or more questions first.','error');
  const idsByExam=new Map(); for(const input of selected){const list=idsByExam.get(input.dataset.exam)||[];list.push(input.value);idsByExam.set(input.dataset.exam,list);}
  const rows=[]; for(const [examId,ids] of idsByExam){const exam=exams.find(e=>e.id===examId);if(exam)for(const row of allExamQuestions(exam).filter(r=>ids.includes(r.question.id)))rows.push({...row,key:`${row.examId}::${row.question.id}`});}
  const name=$('#builder-name')?.value.trim()||'Custom practice';const skill=$('#builder-skill')?.value||'mixed';const mode=$('#builder-mode')?.value||'learning';const minutes=Math.max(0,Number($('#builder-duration')?.value)||0);
  return startAttemptFromRows(name,rows,skill,mode,minutes*60,rows[0]?.examId,'practice');
}
function updateBuilderCount() { const count=$$('.builder-check:checked').length;const label=$('#builder-selected-count');if(label)label.textContent=`${count} selected`; }
async function saveBuilderPreset() {
  const selected=$$('.builder-check:checked');if(!selected.length)return toast('Select questions before saving a preset.','error');
  const preset={id:uid('preset'),kind:'session-preset',title:$('#builder-name')?.value.trim()||'Custom practice',skill:$('#builder-skill')?.value||'mixed',mode:$('#builder-mode')?.value||'learning',durationMinutes:Number($('#builder-duration')?.value)||0,questions:selected.map(input=>({examId:input.dataset.exam,questionId:input.value})),createdAt:Date.now()};
  await db.put('sessions',preset);toast('Session preset saved.');
}
async function startReviewQuestion(examId,questionId) {
  const exam=exams.find(e=>e.id===examId);const row=exam&&allExamQuestions(exam).find(r=>r.question.id===questionId||`${r.examId}::${r.question.id}`===questionId);
  if(!row)return toast('The source examination is not available.','error');
  return startAttemptFromRows(`Review · ${row.task.title}`,[{...row,key:`${exam.id}::${row.question.id}`}],row.section.skill||'mixed','learning',0,exam.id,'review');
}
async function startMistakeRevision(mistakeIds) {
  const items=[...new Set(mistakeIds)].map(id=>mistakes.find(item=>item.id===id)).filter(Boolean);
  if(!items.length)return toast('Choose at least one saved mistake to revise.','error');
  const rows=[];
  for(const item of items){
    const exam=exams.find(value=>value.id===item.examId);
    const found=exam&&allExamQuestions(exam).find(row=>row.question.id===item.questionId);
    if(found){rows.push({...found,key:`${found.examId}::${found.question.id}`,mistakeId:item.id});continue;}
    const context=item.context||{};
    if(context.question)rows.push({examId:item.examId,examTitle:item.source?.examTitle||'Examination unavailable',section:context.section||{id:'saved-section',title:'Saved section',skill:item.skill||'other'},task:context.task||{id:'saved-part',title:'Saved part',questions:[context.question]},question:context.question,key:`${item.examId}::${item.questionId}`,mistakeId:item.id});
  }
  if(!rows.length)return toast('The saved question context is unavailable.','error');
  const sessionId=uid('revision-session');
  const started=await startAttemptFromRows(`Revision session · ${rows.length} question${rows.length===1?'':'s'}`,rows,'mixed','learning',0,rows[0].examId,'revision');
  if(!started||started.kind!=='revision')return;
  activeAttempt.revisionSessionId=sessionId;
  activeAttempt.mistakeIds=items.map(item=>item.id);
  await db.put('sessions',{id:sessionId,kind:'revision-session',status:'in-progress',attemptId:activeAttempt.id,startedAt:activeAttempt.startedAt,mistakeIds:activeAttempt.mistakeIds,questionIds:rows.map(row=>row.key)});
  await persistActive();
}
async function startReviewDrill() {
  const open=reviewItems.filter(r=>!r.resolved); if(!open.length)return toast('There are no open review items.');
  const byExam=new Map();for(const item of open){const list=byExam.get(item.examId)||[];list.push(item.questionId);byExam.set(item.examId,list);}
  const rows=[];for(const [examId,ids] of byExam){const exam=exams.find(e=>e.id===examId);if(exam)for(const row of allExamQuestions(exam).filter(r=>ids.some(id=>id===r.question.id||id===`${r.examId}::${r.question.id}`)))rows.push({...row,key:`${examId}::${row.question.id}`});}
  return startAttemptFromRows('Review queue drill',rows,'mixed','learning',0,rows[0]?.examId,'review');
}
async function persistActive() {
  if (!activeAttempt) return;
  await db.put('sessions',{...activeAttempt,id:'active-attempt'});
}
function schedulePracticeAnswerSave() {
  clearTimeout(saveAnswerTimer);
  saveAnswerTimer=setTimeout(()=>{
    saveAnswerTimer=null;
    persistActive().catch(error=>toast(error.message,'error'));
  },180);
}
async function flushPracticeAnswerSave() {
  if (saveAnswerTimer!==null) {
    clearTimeout(saveAnswerTimer);
    saveAnswerTimer=null;
  }
  if (activeAttempt?.status==='in-progress') await persistActive();
}
function bindPracticeInputs() {
  if(activeAttempt?.status!=='in-progress')return;
  $$('audio[data-restricted="true"]').forEach(audio=>{
    if(audio.dataset.bound)return;audio.dataset.bound='true';const path=audio.dataset.audioPath;const limit=Math.max(1,Number(settings.audioReplayLimit)||1);
    audio.addEventListener('ended',()=>{audio.dataset.ended='true';});
    let furthest=0;audio.addEventListener('timeupdate',()=>{furthest=Math.max(furthest,audio.currentTime||0);});audio.addEventListener('seeking',()=>{if(audio.currentTime<furthest-1){audio.currentTime=furthest;toast('Mock mode prevents rewinding this audio segment.','error');}});
    audio.addEventListener('play',()=>{if(audio.dataset.ended==='true'||!audio.dataset.counted){const count=Number(activeAttempt.audioPlayCounts?.[path]||0);if(count>=limit){audio.pause();audio.currentTime=Math.max(0,audio.duration||0);audio.dataset.ended='false';toast(`Mock mode allows ${limit} play${limit===1?'':'s'} for this audio segment.`,'error');return;}activeAttempt.audioPlayCounts||={};activeAttempt.audioPlayCounts[path]=count+1;audio.dataset.counted='true';audio.dataset.ended='false';persistActive().catch(()=>{});}});
  });
}
function updatePracticeAnswer(target) {
  if(!activeAttempt||activeAttempt.status!=='in-progress')return;
  activeAttempt.answers ||= {};
  const key=target.dataset.answerQuestion; if(!key)return;
  const scope=target.closest('.question-card')||document;
  let value;
  if(target.type==='radio') value=target.value;
  else if(target.type==='checkbox') value=$$('input[type="checkbox"][data-answer-question]',scope).filter(input=>input.dataset.answerQuestion===key&&input.checked).map(input=>input.value);
  else if(target.dataset.matchIndex!==undefined||target.dataset.blankIndex!==undefined) {
    const dataKey=target.dataset.matchIndex!==undefined?'matchIndex':'blankIndex';
    const nodes=$$('[data-answer-question]',scope).filter(input=>input.dataset.answerQuestion===key&&input.dataset[dataKey]!==undefined);
    if(!nodes.includes(target))nodes.push(target);
    value=collectIndexedAnswer(nodes,dataKey);
  } else value=target.value;
  if (isBlankAnswer(value)) delete activeAttempt.answers[key]; else activeAttempt.answers[key]=value;
  const article=target.closest('.question-card'); article?.querySelectorAll('.answer-option').forEach(label=>label.classList.toggle('selected',!!label.querySelector('input:checked')));
  const counter=$('#answered-count');if(counter)counter.textContent=Object.keys(activeAttempt.answers).length;
  const mapButton=$$('[data-action="jump-question"],[data-action="select-exam-question"]').find(button=>button.dataset.id===key);
  mapButton?.classList.toggle('answered',Object.hasOwn(activeAttempt.answers,key));
  if(mapButton?.matches('[data-action="select-exam-question"]')){
    const row=flattenAttemptQuestions().find(item=>(item.key||`${item.examId}::${item.question.id}`)===key);
    const rows=flattenAttemptQuestions();
    if(row){
      const sameTask=rows.filter(item=>taskKey(item)===taskKey(row));
      const taskDone=sameTask.filter(item=>Object.hasOwn(activeAttempt.answers,item.key||`${item.examId}::${item.question.id}`)).length;
      const taskFlagged=sameTask.filter(item=>(activeAttempt.flagged||[]).includes(item.key||`${item.examId}::${item.question.id}`)).length;
      const start=Number(row.task.pageStart||row.section.pageStart||row.question.sourcePage||0);const end=Number(row.task.pageEnd||start||0);
      const partButton=$$('[data-action="select-exam-part"]').find(button=>button.dataset.taskKey===taskKey(row));
      const partProgress=partButton?$('.exam-part-progress',partButton):null;
      if(partProgress)partProgress.textContent=`${start?`PDF ${start}${end&&end!==start?`–${end}`:''} · `:''}${taskDone}/${sameTask.length} answered · ${sameTask.length-taskDone} unanswered · ${taskFlagged} flagged`;
      const sameSection=rows.filter(item=>item.examId===row.examId&&item.section.id===row.section.id);
      const sectionDone=sameSection.filter(item=>Object.hasOwn(activeAttempt.answers,item.key||`${item.examId}::${item.question.id}`)).length;
      const sectionFlagged=sameSection.filter(item=>(activeAttempt.flagged||[]).includes(item.key||`${item.examId}::${item.question.id}`)).length;
      const sectionNode=$$('.exam-outline-section').find(section=>section.dataset.sectionKey===`${row.examId}::${row.section.id}`);
      const sectionProgress=sectionNode?$('.exam-section-progress',sectionNode):null;
      if(sectionProgress)sectionProgress.textContent=`${sectionDone}/${sameSection.length} answered · ${sameSection.length-sectionDone} unanswered · ${sectionFlagged} flagged`;
      if(taskKey(row)===activeAttempt.view?.selectedTaskKey){const count=$('.exam-part-count');if(count)count.textContent=`${taskDone}/${sameTask.length} answered`;}
    }
  }
  const mapSummary=$('.question-map summary');if(mapSummary)mapSummary.textContent=`Question map · ${Object.keys(activeAttempt.answers).length} of ${flattenAttemptQuestions().length} answered`;
  schedulePracticeAnswerSave();
}
async function toggleFlag(key) {
  if(!activeAttempt)return;
  const flags=new Set(activeAttempt.flagged||[]);
  const removing=flags.has(key);
  if(removing)flags.delete(key);else flags.add(key);
  activeAttempt.flagged=[...flags];
  await persistActive();

  const row=flattenAttemptQuestions().find(r=>(r.key||`${r.examId}::${r.question.id}`)===key);
  if(row){
    const item=reviewItems.find(entry=>entry.examId===row.examId&&entry.questionId===key);
    if(removing){
      if(item&&item.reason==='FLAGGED'){
        if((item.misses||0)>0){item.reason='INCORRECT';item.resolved=false;}
        else item.resolved=true;
        await db.put('review',item);
      }
    }else{
      const flaggedItem=await upsertReview(row,'flagged');
      if(flaggedItem)await db.put('review',flaggedItem);
    }
    reviewItems=await db.all('review');
  }
  render();
}
function startPracticeTicker() {
  clearInterval(practiceTimer);if(!activeAttempt||activeAttempt.status!=='in-progress')return;
  practiceTimer=setInterval(async()=>{
    const timer=activeAttempt?.timer;if(!timer)return;
    if(timer.freezeUntil){
      if(Date.now()<timer.freezeUntil)return;
      activeAttempt.excludedDurationSeconds=(Number(activeAttempt.excludedDurationSeconds)||0)+Math.max(0,(timer.freezeUntil-(timer.freezeStartedAt||timer.freezeUntil))/1000);
      delete timer.freezeUntil;delete timer.freezeStartedAt;timer.running=true;timer.lastTick=Date.now();
      const freezeButton=$('[data-action="use-focus-freeze"]');if(freezeButton){freezeButton.disabled=!utilityCount('utility-focus-freeze');freezeButton.textContent=`Focus Freeze · ${utilityCount('utility-focus-freeze')}`;}
      await persistActive().catch(()=>{});
    }
    if(!timer.running)return;
    const now=Date.now();const elapsed=Math.max(0,Math.floor((now-(timer.lastTick||now))/1000));if(!elapsed)return;
    timer.remainingSec=Math.max(0,timer.remainingSec-elapsed);timer.lastTick=now;
    const clock=$('#practice-clock');if(clock)clock.textContent=timeLabel(timer.remainingSec);
    if([300,60,30].includes(timer.remainingSec))toast(timer.remainingSec>=60?`${Math.ceil(timer.remainingSec/60)} minute${timer.remainingSec===60?'':'s'} remaining.`:`${timer.remainingSec} seconds remaining.`);
    await persistActive().catch(()=>{});
    if(timer.remainingSec===0){timer.running=false;await persistActive();clearInterval(practiceTimer);if(settings.autoSubmit){toast('Time is up. Session submitted.');submitAttempt();}else{toast('Time is up. The timer has paused; submit when ready.');render();}}
  },500);
}
async function togglePracticeTimer() {
  if(!activeAttempt?.timer)return;const timer=activeAttempt.timer;
  if(timer.remainingSec<=0)return toast('There is no time remaining. Reset the session to set another timer.','error');
  timer.running=!timer.running;timer.lastTick=timer.running?Date.now():null;await persistActive();render();
}
async function resetPracticeTimer() {
  const timer=activeAttempt?.timer;if(!timer||!timer.durationSec)return;timer.remainingSec=timer.durationSec;timer.running=false;timer.lastTick=null;await persistActive();render();toast('Session timer reset. Your answers were kept.');
}
async function useTimeExtension() {
  if(!practiceUtilitiesAllowed(activeAttempt)||!activeAttempt.timer?.durationSec)return toast('Time Extensions work only in timed revision or Quick Practice.','error');
  if(!utilityCount('utility-time-extension'))return toast('You do not have a Time Extension in your inventory.','error');
  activeAttempt.timer.durationSec+=30;activeAttempt.timer.remainingSec+=30;
  const result=await db.consumePracticeUtility('utility-time-extension',activeAttempt);
  if(!result.consumed){activeAttempt.timer.durationSec-=30;activeAttempt.timer.remainingSec-=30;return toast('No Time Extension is available.','error');}
  inventory=await db.all('inventory');await render();toast('Added 30 seconds to this practice timer.');
}
async function useFocusFreeze() {
  const timer=activeAttempt?.timer;
  if(!practiceUtilitiesAllowed(activeAttempt)||!timer?.durationSec||!timer.running)return toast('Start a timed revision or Quick Practice timer before using Focus Freeze.','error');
  if(!utilityCount('utility-focus-freeze'))return toast('You do not have a Focus Freeze in your inventory.','error');
  timer.freezeStartedAt=Date.now();timer.freezeUntil=timer.freezeStartedAt+30000;timer.running=false;timer.lastTick=null;
  const result=await db.consumePracticeUtility('utility-focus-freeze',activeAttempt);
  if(!result.consumed){delete timer.freezeStartedAt;delete timer.freezeUntil;timer.running=true;timer.lastTick=Date.now();return toast('No Focus Freeze is available.','error');}
  inventory=await db.all('inventory');startPracticeTicker();await render();toast('Focus Freeze is active for up to 30 seconds.');
}
async function useHintToken(key) {
  if(!practiceUtilitiesAllowed(activeAttempt))return toast('Hints are available in optional practice only.','error');
  if(!utilityCount('utility-hint-token'))return toast('You do not have a Hint Token in your inventory.','error');
  const row=flattenAttemptQuestions().find(item=>(item.key||`${item.examId}::${item.question.id}`)===key);
  if(!row||!['single-choice','true-false-not-given','multiple-select'].includes(row.question.type))return toast('This question does not support a Hint Token.','error');
  const question=row.question;const answer=activeAttempt.answers?.[key];
  const excluded=(activeAttempt.eliminatedOptions?.[key]||[]).map(String);
  const option=hintDistractor(question,answer,excluded);
  if(option===undefined)return toast('No safe distractor can be eliminated for this response.','error');
  activeAttempt.eliminatedOptions={...(activeAttempt.eliminatedOptions||{}),[key]:[...excluded,String(option)]};
  const result=await db.consumePracticeUtility('utility-hint-token',activeAttempt);
  if(!result.consumed){delete activeAttempt.eliminatedOptions[key];return toast('No Hint Token is available.','error');}
  inventory=await db.all('inventory');await render();toast('One distractor has been eliminated.');
}
async function submitAttempt() {
  if(!activeAttempt||activeAttempt.status!=='in-progress'||submitInProgress)return;
  submitInProgress=true;
  try {
  await flushPracticeAnswerSave();
  if(activeAttempt.timer){activeAttempt.timer.running=false;activeAttempt.timer.lastTick=null;}
  const rows=flattenAttemptQuestions();const gradeInput=rows.map(row=>({...row.question,id:row.key||`${row.examId}::${row.question.id}`}));
  const graded=gradeAttempt(gradeInput,activeAttempt.answers||{});const gradeRows=graded.rows.map((result,index)=>({...result,examId:rows[index].examId,skill:rows[index].section.skill,sectionId:rows[index].section.id,sectionTitle:rows[index].section.title,taskId:rows[index].task.id,taskTitle:rows[index].task.title,questionNumber:rows[index].question.number,sourceQuestionId:rows[index].question.id,key:rows[index].key||`${rows[index].examId}::${rows[index].question.id}`}));
  const finishedAt=Date.now();
  if(activeAttempt.timer?.freezeStartedAt){activeAttempt.excludedDurationSeconds=(Number(activeAttempt.excludedDurationSeconds)||0)+Math.max(0,(finishedAt-activeAttempt.timer.freezeStartedAt)/1000);delete activeAttempt.timer.freezeStartedAt;delete activeAttempt.timer.freezeUntil;}
  const durationSeconds=Math.max(0,Math.round((finishedAt-activeAttempt.startedAt-(Number(activeAttempt.excludedDurationSeconds)||0)*1000)/1000));const scorePercent=graded.max?100*graded.earned/graded.max:undefined;
  const day=localDateKey(new Date());const signature=[...new Set(gradeRows.map(r=>r.key))].sort().join('|');
  const repeated=attempts.some(a=>a.signature===signature&&localDateKey(new Date(a.finishedAt||0))===day);
  const attempt={...activeAttempt,id:activeAttempt.id,status:'completed',finishedAt,durationSeconds,results:{rows:gradeRows,earned:graded.earned,max:graded.max,unscored:graded.unscored},percent:scorePercent,signature,rewardSuppressed:repeated};
  const baseXp=repeated?0:xpForAttempt({kind:attempt.kind==='exam'?'exam':'practice',durationSeconds,review:attempt.kind==='review'||attempt.title.toLowerCase().includes('review')});
  const comboKinds=['revision','quick-practice'];
  const priorBest=comboKinds.includes(attempt.kind)?Math.max(0,...attempts.filter(item=>item.kind===attempt.kind).map(item=>Number(item.comboBest)||0)):0;
  const combo=comboKinds.includes(attempt.kind)?comboSummary(gradeRows,{protection:!!attempt.comboProtectionOptIn&&utilityCount('utility-combo-protection')>0,priorBest}):null;
  attempt.comboCurrent=combo?.current||0;attempt.comboBest=combo?.best||0;attempt.comboMultiplier=combo?.multiplier||1;
  attempt.comboBonusXp=combo?comboXpBonus(baseXp,combo):0;attempt.xpEarned=baseXp+attempt.comboBonusXp;
  const shieldedDays=attempt.kind==='revision'?streakShieldGapDays(attempts,attempt.finishedAt,settings.restDays||[],utilityCount('utility-streak-shield'),settings.streakShieldDays||[]):[];
  attempt.streakShieldDays=shieldedDays;
  attempt.utilityUses=[...(combo?.protectionUsed?[{id:'utility-combo-protection',quantity:1}]:[]),...(shieldedDays.length?[{id:'utility-streak-shield',quantity:shieldedDays.length}]:[])];
  attempt.weeklyGoalReward=weeklyGoalReward(attempts,attempt,settings.weeklyGoalMinutes||90);
  const events=gradeRows.map(result=>{const sourceRow=rows.find(row=>(row.key||`${row.examId}::${row.question.id}`)===result.key);return makeMistakeEvent({attempt,result,row:sourceRow,exam:exams.find(item=>item.id===sourceRow?.examId),at:attempt.finishedAt});}).filter(Boolean);
  attempt.questionKeys=attempt.questionKeys||gradeRows.map(row=>row.key);
  await db.commitAttemptWithMistakes(attempt,events,applyMistakeEvent,rewardForAttempt,settings.dailyCoinCap||35);
  if(shieldedDays.length)await saveSetting('streakShieldDays',[...new Set([...(settings.streakShieldDays||[]),...shieldedDays])]);
  activeAttempt=attempt;
  if((attempt.kind==='revision'&&attempt.revisionSessionId)||(attempt.kind==='quick-practice'&&attempt.quickSessionId)){const sessionId=attempt.revisionSessionId||attempt.quickSessionId;const session=await db.get('sessions',sessionId);if(session){session.status='completed';session.finishedAt=attempt.finishedAt;session.revisionAttemptId=attempt.kind==='revision'?attempt.id:undefined;session.quickAttemptId=attempt.kind==='quick-practice'?attempt.id:undefined;await db.put('sessions',session);}}
  for(const result of gradeRows){if(attempt.kind!=='revision'&&result.earned!==null&&result.earned<result.max){const sourceRow=rows.find(row=>(row.key||`${row.examId}::${row.question.id}`)===result.key);const item=await upsertReview(sourceRow,result.status);if(item)await db.put('review',item);}}
  const xp=Number(settings.xp||0)+attempt.xpEarned;await saveSetting('xp',xp);attempts=await db.all('attempts');reviewItems=await db.all('review');mistakes=await db.all('mistakes');mistakeEvents=await db.all('mistakeEvents');wallet=await db.get('wallets','primary')||defaultWallet();coinTransactions=await db.all('coinTransactions');inventory=await db.all('inventory');attempt.coinEarned=coinTransactions.filter(entry=>entry.sourceId===attempt.id&&entry.amount>0).reduce((sum,entry)=>sum+entry.amount,0);await db.put('attempts',attempt);activeAttempt=attempt;await db.put('sessions',{...activeAttempt,id:'active-attempt'});clearInterval(practiceTimer);page='results';await render();toast(`${attempt.xpEarned?`+${attempt.xpEarned} XP`:''}${attempt.coinEarned?` · +${attempt.coinEarned} coins`:''}`||'Session complete.');
  } finally { submitInProgress=false; }
}
async function saveManualMark(index) {
  const row=activeAttempt?.results?.rows?.[index];const input=$(`#manual-mark-${index}`);if(!row||!input)return;
  const score=Number(input.value);if(input.value===''||!Number.isFinite(score)||score<0||score>row.max)return toast(`Enter a mark from 0 to ${row.max}.`,'error');
  if(row.earned===null){activeAttempt.results.unscored=Math.max(0,activeAttempt.results.unscored-1);activeAttempt.results.max+=row.max;activeAttempt.results.earned+=score;}else activeAttempt.results.earned+=score-row.earned;
  row.earned=score;row.status='manual';row.manuallyScored=true;activeAttempt.percent=activeAttempt.results.max?100*activeAttempt.results.earned/activeAttempt.results.max:undefined;
  await db.put('attempts',activeAttempt);await db.put('sessions',{...activeAttempt,id:'active-attempt'});attempts=await db.all('attempts');render();toast('Manual mark saved to this attempt.');
}
async function upsertReview(row,reason) {
  if(!row)return null;const key=`${row.examId}::${row.question.id}`;let item=reviewItems.find(r=>r.examId===row.examId&&r.questionId===key);
  if(!item)item={id:uid('review'),examId:row.examId,questionId:key,skill:row.section.skill,createdAt:Date.now(),misses:0,resolved:false};
  if(reason!=='flagged'){item.misses=(item.misses||0)+1;item.lastMissedAt=Date.now();}item.reason=reason==='flagged'?'FLAGGED':reason.toUpperCase();item.resolved=false;return item;
}

function showWritingTaskForm() {
  $('#writing-task-form').innerHTML=`<section class="card task-form-card"><div class="side-card-heading"><div><span class="eyebrow">NEW TASK</span><h3>Create a writing task</h3></div><button class="icon-button" data-action="cancel-writing-form">×</button></div><form id="writing-task-form-element"><label>Task title<input name="title" required maxlength="120" placeholder="e.g. Summary practice · Climate adaptation"></label><div class="form-row"><label>Output type<select name="outputType"><option>Summary</option><option>Discussion essay</option><option>Opinion essay</option><option>Argumentative essay</option><option>Other written response</option></select></label><label>Timer (minutes)<input name="durationMinutes" type="number" min="1" max="600" value="35"></label></div><div class="form-row"><label>Minimum words<input name="minWords" type="number" min="0" value="0"></label><label>Maximum words<input name="maxWords" type="number" min="0" value="0"></label></div><label>Exact instructions<textarea name="instructions" required rows="4" placeholder="Paste the task wording here."></textarea></label><label>Source passage (optional)<textarea name="source" rows="5" placeholder="Paste the source passage, if any."></textarea></label><label>Additional requirements<textarea name="requirements" rows="2" placeholder="Register, format, or other constraints."></textarea></label><div class="button-row end-row"><button type="button" class="button soft" data-action="cancel-writing-form">Cancel</button><button class="button primary">Create task</button></div></form></section>`;
  $('#writing-task-form')?.scrollIntoView({behavior:'smooth',block:'nearest'});
}
async function createWritingTask(form) {
  const task={id:uid('writing-task'),kind:'writing-task',title:String(form.get('title')||'Untitled task').trim(),outputType:String(form.get('outputType')||'Other written response'),durationMinutes:Number(form.get('durationMinutes'))||35,minWords:Number(form.get('minWords'))||0,maxWords:Number(form.get('maxWords'))||0,instructions:String(form.get('instructions')||''),source:String(form.get('source')||''),requirements:String(form.get('requirements')||''),createdAt:Date.now(),status:'open'};
  await db.put('sessions',task);activeWritingId=`writing:${task.id}`;await ensureDraft(task);await render();toast('Writing task created.');
}
async function openWritingTask(taskId) {
  const task=await db.get('sessions',taskId);if(!task)return toast('Writing task not found.','error');activeWritingId=`writing:${task.id}`;await ensureDraft(task);await render();
}
async function ensureDraft(task) {
  const id=`writing:${task.id}`;let draft=await db.get('drafts',id);
  if(!draft){draft={id,kind:'writing',taskId:task.id,task,answer:'',notes:'',feedback:'',rubric:{},versions:[],status:'open',timer:{durationSec:Number(task.durationMinutes||35)*60,remainingSec:Number(task.durationMinutes||35)*60,running:false}};await db.put('drafts',draft);}
  drafts=await db.all('drafts');return draft;
}
async function openImportedWriting(examId,taskId) {
  const exam=exams.find(e=>e.id===examId);const row=exam&&allExamQuestions(exam).find(r=>r.task.id===taskId);if(!row)return toast('Imported writing task not found.','error');
  const id=`writing:${examId}:${taskId}`;let task=await db.get('sessions',id);
  if(!task){const source=typeof row.task.content==='string'?row.task.content:(row.task.content||[]).map(block=>typeof block==='string'?block:block.text||'').join('\n\n');task={id,kind:'writing-task',title:row.task.title,outputType:row.task.outputType||'Written response',durationMinutes:row.task.durationMinutes||row.section.durationMinutes||35,minWords:row.task.minWords||0,maxWords:row.task.maxWords||0,instructions:row.task.instructions||'',source,requirements:row.task.requirements||'',examId,examTitle:exam.title,createdAt:Date.now(),status:'open'};await db.put('sessions',task);}
  activeWritingId=`writing:${task.id}`;await ensureDraft(task);await render();
}
async function currentDraft() { return activeWritingId?await db.get('drafts',activeWritingId):null; }
async function queueDraftSave(draft) {
  clearTimeout(queueDraftSave.timer);queueDraftSave.timer=setTimeout(async()=>{try{draft.updatedAt=Date.now();await db.put('drafts',draft);const index=drafts.findIndex(d=>d.id===draft.id);if(index>=0)drafts[index]=draft;else drafts.push(draft);const label=$('#draft-save-state');if(label)label.textContent='Saved on this device';}catch(error){toast(error.message,'error');}},350);
}
function updateWritingDraft() {
  currentDraft().then(draft=>{if(!draft)return;draft.answer=$('#draft-answer')?.value||'';draft.notes=$('#draft-notes')?.value||'';draft.task.minWords=Number($('#draft-min')?.value)||0;draft.task.maxWords=Number($('#draft-max')?.value)||0;draft.feedback=$('#draft-feedback')?.value||'';const stats=writingStats(draft.answer);const min=draft.task.minWords,max=draft.task.maxWords;const state=max&&stats.words>max?'Above maximum':min&&stats.words<min?'Below minimum':min||max?'Within target':'No target';for(const [id,value] of [['draft-word-count',stats.words],['draft-char-count',stats.chars],['draft-sentence-count',stats.sentences],['draft-paragraph-count',stats.paragraphs]]){const node=$(`#${id}`);if(node)node.textContent=value;}const status=$('#draft-word-state');if(status){status.textContent=state;status.className=`word-state ${state==='Above maximum'?'bad':state==='Below minimum'?'warn':'good'}`;}const save=$('#draft-save-state');if(save)save.textContent='Saving…';queueDraftSave(draft);});
}
async function flushWriting() {
  if(activeWritingId){clearTimeout(queueDraftSave.timer);const draft=await currentDraft();if(draft){draft.answer=$('#draft-answer')?.value??draft.answer;draft.notes=$('#draft-notes')?.value??draft.notes;draft.task.minWords=Number($('#draft-min')?.value)||0;draft.task.maxWords=Number($('#draft-max')?.value)||0;draft.feedback=$('#draft-feedback')?.value??draft.feedback;draft.updatedAt=Date.now();await db.put('drafts',draft);}}
}
function bindWritingEditor() {
  const draft=$('#draft-answer');if(draft&&$('#draft-font'))draft.style.fontSize=`${$('#draft-font').value}px`;
  clearInterval(writingTick);writingTick=setInterval(async()=>{const item=await currentDraft();if(item?.timer?.running){const elapsed=Math.max(0,Math.floor((Date.now()-(item.timer.lastTick||Date.now()))/1000));if(elapsed){item.timer.remainingSec=Math.max(0,item.timer.remainingSec-elapsed);item.timer.lastTick=Date.now();const clock=$('#writing-clock');if(clock)clock.textContent=timeLabel(item.timer.remainingSec);await db.put('drafts',item);if(item.timer.remainingSec===0){item.timer.running=false;await db.put('drafts',item);toast('Writing time is up. Your draft remains saved.');}}}},1000);
}
async function saveDraftVersion() {
  await flushWriting();const draft=await currentDraft();if(!draft)return;draft.versions=[...(draft.versions||[]),{createdAt:Date.now(),answer:draft.answer,notes:draft.notes,feedback:draft.feedback,rubric:draft.rubric}].slice(-30);draft.updatedAt=Date.now();await db.put('drafts',draft);drafts=await db.all('drafts');await render();toast('Draft version saved.');
}
async function restoreWritingVersion(index) {
  const draft=await currentDraft();const version=draft?.versions?.[index];if(!version)return;
  if(draft.answer&&draft.answer!==version.answer)draft.versions=[...draft.versions,{createdAt:Date.now(),answer:draft.answer,notes:draft.notes,feedback:draft.feedback,rubric:draft.rubric}].slice(-30);
  draft.answer=version.answer;draft.notes=version.notes||'';draft.feedback=version.feedback||'';draft.rubric=version.rubric||{};await db.put('drafts',draft);await render();toast('Selected version restored.');
}
async function exportDraft() {
  await flushWriting();const draft=await currentDraft();if(!draft)return;
  download(textFile(`${draft.task.title}\n${'='.repeat(draft.task.title.length)}\n\n${draft.task.instructions}\n\n${draft.answer}\n`,'text/plain'),`${safeName(draft.task.title)}.txt`);
}
async function exportWritingWorkspace() {
  await flushWriting();const tasks=(await db.all('sessions')).filter(s=>s.kind==='writing-task');const savedDrafts=await db.all('drafts');
  download(textFile(JSON.stringify({format:'hsg-writing-workspace',version:1,tasks,drafts:savedDrafts.filter(d=>d.kind==='writing'),exportedAt:Date.now()},null,2)),'hsg-writing-workspace.json');
}
async function importWritingWorkspace(file) {
  try{const data=JSON.parse(await file.text());if(data.format!=='hsg-writing-workspace'||!Array.isArray(data.tasks)||!Array.isArray(data.drafts))throw new Error('This is not a supported Writing Studio workspace backup.');for(const task of data.tasks){if(task.kind!=='writing-task'||!task.id)throw new Error('Workspace includes a malformed task.');}for(const draft of data.drafts){if(draft.kind!=='writing'||!draft.id||typeof draft.answer!=='string')throw new Error('Workspace includes a malformed draft.');}for(const task of data.tasks)await db.put('sessions',task);for(const draft of data.drafts)await db.put('drafts',draft);drafts=await db.all('drafts');toast(`Imported ${data.tasks.length} writing tasks.`);render();}catch(error){toast(error.message,'error');}
}
async function deleteWritingTask(id) {
  if(!confirm('Delete this writing task and its current draft? Saved draft versions are part of that draft.'))return;
  await db.remove('sessions',id);await db.remove('drafts',`writing:${id}`);drafts=await db.all('drafts');render();toast('Writing task deleted.');
}
async function toggleWritingTimer() {
  const draft=await currentDraft();if(!draft)return;draft.timer||={durationSec:2100,remainingSec:2100,running:false};
  if(draft.timer.remainingSec<=0)draft.timer.remainingSec=draft.timer.durationSec;
  draft.timer.running=!draft.timer.running;draft.timer.lastTick=draft.timer.running?Date.now():null;await db.put('drafts',draft);const button=$('.timer-card [data-action="writing-timer-toggle"]');if(button)button.textContent=draft.timer.running?'Pause':'Start';
}
async function resetWritingTimer() {
  const draft=await currentDraft();if(!draft)return;const seconds=Math.max(60,Math.min(36000,Number($('#writing-minutes')?.value||35)*60));draft.timer={durationSec:seconds,remainingSec:seconds,running:false,lastTick:null};await db.put('drafts',draft);if($('#writing-clock'))$('#writing-clock').textContent=timeLabel(seconds);const button=$('.timer-card [data-action="writing-timer-toggle"]');if(button)button.textContent='Start';
}

async function showSpeakingTaskForm(editId='') {
  const task=editId?await getSpeakingTask(editId):null;const prompts=(task?.questions||[]).map(q=>q.prompt||q.text||'').join('\n');const followups=(task?.questions||[]).flatMap(q=>q.followUps||[]).join('\n');
  $('#speaking-task-form').innerHTML=`<section class="card task-form-card"><div class="side-card-heading"><div><span class="eyebrow">${task?'EDIT TASK':'NEW TASK'}</span><h3>${task?'Update speaking task':'Create a speaking task'}</h3></div><button class="icon-button" data-action="cancel-speaking-form">×</button></div><form id="speaking-task-form-element" data-edit="${esc(editId)}"><label>Task title<input name="title" maxlength="120" required value="${esc(task?.title||'')}" placeholder="e.g. Technology and public life"></label><div class="form-row"><label>Topic<input name="topic" value="${esc(task?.topic||'')}" placeholder="Society, science, education…"></label><label>Preparation minutes<input name="prepMinutes" type="number" min="0" max="60" value="${task?.prepMinutes??2}"></label><label>Speaking minutes<input name="talkMinutes" type="number" min="1" max="60" value="${task?.talkMinutes??3}"></label></div><label>Prompt${task?.questions?.length>1?'s':''}<textarea name="prompts" required rows="5" placeholder="One speaking prompt per line">${esc(prompts)}</textarea></label><label>Follow-up questions<textarea name="followUps" rows="3" placeholder="One follow-up question per line">${esc(followups)}</textarea></label><label>Instructions<textarea name="instructions" rows="3">${esc(task?.instructions||'Use clear points and specific examples.')}</textarea></label><div class="button-row end-row"><button type="button" class="button soft" data-action="cancel-speaking-form">Cancel</button><button class="button primary">${task?'Save changes':'Create task'}</button></div></form></section>`;
  $('#speaking-task-form')?.scrollIntoView({behavior:'smooth',block:'nearest'});
}
async function createSpeakingTask(form,editId) {
  const prompts=String(form.get('prompts')||'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);if(!prompts.length)return toast('Add at least one prompt.','error');
  const followUps=String(form.get('followUps')||'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  const task=editId?await getSpeakingTask(editId):{id:uid('speaking-task'),kind:'speaking-task',createdAt:Date.now(),notes:'',feedback:'',rubric:{}};
  task.title=String(form.get('title')||'Speaking task').trim();task.topic=String(form.get('topic')||'').trim();task.prepMinutes=Number(form.get('prepMinutes'))||0;task.talkMinutes=Math.max(1,Number(form.get('talkMinutes'))||1);task.instructions=String(form.get('instructions')||'');task.questions=prompts.map((prompt,i)=>({prompt,followUps:i===0?followUps:[]}));task.activeQuestion=Math.min(task.activeQuestion||0,task.questions.length-1);
  await db.put('sessions',task);activeSpeakingId=task.id;await render();toast(editId?'Speaking task updated.':'Speaking task created.');
}
async function getSpeakingTask(id) { return db.get('sessions',id); }
async function importSpeakingTask(examId,taskId) {
  const exam=exams.find(e=>e.id===examId);const row=exam&&allExamQuestions(exam).find(r=>r.task.id===taskId);if(!row)return toast('Task not found.','error');
  const content=row.task.prompts||row.task.questions||row.task.content||[];let prompts=[];
  if(Array.isArray(content))prompts=content.map(item=>typeof item==='string'?item:item.prompt||item.text||'').filter(Boolean);else if(typeof content==='string')prompts=[content];
  if(!prompts.length)prompts=[row.task.instructions||row.task.title];
  const task={id:uid('speaking-task'),kind:'speaking-task',title:row.task.title,topic:row.task.topic||exam.title,questions:prompts.map(prompt=>({prompt})),instructions:row.task.instructions||'',prepMinutes:row.task.prepMinutes||2,talkMinutes:row.task.talkMinutes||3,createdAt:Date.now(),examId,notes:'',feedback:'',rubric:{}};
  await db.put('sessions',task);activeSpeakingId=task.id;await render();
}
async function deleteSpeakingTask(id) {
  if(!confirm('Delete this speaking task? Existing recordings will remain in storage until you delete them separately.'))return;
  await db.remove('sessions',id);if(activeSpeakingId===id)activeSpeakingId=null;render();toast('Speaking task deleted.');
}
async function saveSpeakingTask() {
  const task=await getSpeakingTask(activeSpeakingId);if(!task)return task;
  task.notes=$('#speaking-notes')?.value??task.notes;task.feedback=$('#speaking-feedback')?.value??task.feedback;
  task.prepMinutes=Number($('#prep-minutes')?.value??task.prepMinutes);task.talkMinutes=Number($('#talk-minutes')?.value??task.talkMinutes);
  await db.put('sessions',task);return task;
}
function saveSpeakingDraftFields() { clearTimeout(saveSpeakingDraftFields.timer);saveSpeakingDraftFields.timer=setTimeout(()=>saveSpeakingTask().catch(error=>toast(error.message,'error')),250); }
async function bindSpeakingScreen() { const current=recordings.filter(r=>r.taskId===activeSpeakingId);for(const recording of current)recordingUrl(recording); }
async function startSpeakingPreparation() {
  await saveSpeakingTask();const seconds=Math.max(0,Number($('#prep-minutes')?.value)||0)*60;
  speakingTimerState={phase:seconds?'prep':'ready',durationSec:seconds,remainingSec:seconds,running:seconds>0,lastTick:Date.now()};
  if(seconds===0){toast('Preparation skipped. Start recording when ready.');return render();}
  startSpeakingTicker();toast('Preparation timer started.');
}
function startSpeakingTicker() {
  clearInterval(speakingInterval);speakingInterval=setInterval(()=>{
    if(!speakingTimerState?.running)return;const now=Date.now();const elapsed=Math.max(0,Math.floor((now-(speakingTimerState.lastTick||now))/1000));if(!elapsed)return;
    speakingTimerState.remainingSec=Math.max(0,speakingTimerState.remainingSec-elapsed);speakingTimerState.lastTick=now;const clock=$('#speaking-clock');if(clock)clock.textContent=timeLabel(speakingTimerState.remainingSec);
    if(speakingTimerState.remainingSec<=0){speakingTimerState.running=false;if(speakingTimerState.phase==='speaking'){stopSpeakingRecording(true);}else{speakingTimerState.phase='ready';toast('Preparation time is over. Start recording when ready.');if($('#recording-status'))$('#recording-status').textContent='Preparation complete. Start recording when ready.';}}
  },500);
}
async function startSpeakingRecording() {
  if(mediaRecorder&&mediaRecorder.state!=='inactive')return toast('Finish or resume the current recording first.','error');
  const task=await saveSpeakingTask();if(!task)return;
  const talkSeconds=Math.max(1,Number($('#talk-minutes')?.value)||1)*60;
  try{
    if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)throw new Error('Audio recording needs a recent Chrome or Edge browser on localhost or HTTPS.');
    mediaStream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
    const choices=['audio/webm;codecs=opus','audio/webm','audio/mp4;codecs=mp4a.40.2','audio/mp4','audio/ogg;codecs=opus'];const mime=choices.find(type=>MediaRecorder.isTypeSupported?.(type));
    mediaChunks=[];mediaRecorder=new MediaRecorder(mediaStream,mime?{mimeType:mime,audioBitsPerSecond:64000}:{audioBitsPerSecond:64000});
    mediaRecorder.ondataavailable=e=>{if(e.data?.size)mediaChunks.push(e.data);};mediaRecorder.onerror=()=>toast('The browser reported a recording error.','error');mediaRecorder.onstop=()=>saveCompletedRecording(task,mediaRecorder.mimeType||mime||'audio/webm');
    mediaRecorder.start(1000);recordingStarted=Date.now();speakingTimerState={phase:'speaking',durationSec:talkSeconds,remainingSec:talkSeconds,running:true,lastTick:Date.now()};startSpeakingTicker();
    const status=$('#recording-status');if(status){status.className='recording-status recording';status.textContent='● Recording. Speak naturally and keep an eye on the time.';}$('.speaking-timer .button-row')?.querySelector('[data-action="speak-stop"]')?.removeAttribute('disabled');toast('Recording started.');
  }catch(error){if(mediaStream)mediaStream.getTracks().forEach(track=>track.stop());mediaStream=null;toast(error.name==='NotAllowedError'?'Microphone permission was denied. Allow microphone access for localhost, then try again.':error.message,'error');}
}
async function pauseSpeakingRecording() {
  if(!mediaRecorder)return;
  if(mediaRecorder.state==='recording'){mediaRecorder.pause();if(speakingTimerState)speakingTimerState.running=false;const status=$('#recording-status');if(status)status.textContent='Recording paused.';const button=$('.speaking-timer [data-action="speak-pause"]');if(button)button.textContent='Resume';}
  else if(mediaRecorder.state==='paused'){mediaRecorder.resume();if(speakingTimerState){speakingTimerState.running=true;speakingTimerState.lastTick=Date.now();}const status=$('#recording-status');if(status)status.textContent='● Recording resumed.';const button=$('.speaking-timer [data-action="speak-pause"]');if(button)button.textContent='Pause';}
}
function stopSpeakingRecording(timeUp=false) {
  if(!mediaRecorder||mediaRecorder.state==='inactive')return;
  if(speakingTimerState)speakingTimerState.running=false;clearInterval(speakingInterval);
  if(mediaRecorder.state==='paused')mediaRecorder.resume();mediaRecorder.stop();if(mediaStream)mediaStream.getTracks().forEach(track=>track.stop());mediaStream=null;
  const status=$('#recording-status');if(status)status.textContent=timeUp?'Speaking time is up. Saving the recording…':'Recording finished. Saving locally…';
}
async function saveCompletedRecording(task,mime) {
  const type=String(mime).split(';')[0]||'audio/webm';const blob=new Blob(mediaChunks,{type});if(!blob.size){toast('No audio data was captured. Check the microphone and retry.','error');mediaRecorder=null;return;}
  const ext=/mp4|aac/i.test(mime)?'m4a':/ogg/i.test(mime)?'ogg':'webm';const record={id:uid('recording'),taskId:task.id,createdAt:Date.now(),blob,mimeType:type,extension:ext,durationSeconds:Math.floor((Date.now()-recordingStarted)/1000),prompt:task.questions?.[task.activeQuestion||0]?.prompt||task.title,feedback:task.feedback||'',rubric:task.rubric||{}};
  await db.put('recordings',record);recordings=await db.all('recordings');await recordSkillActivity('speaking',task.id,task.title,record.durationSeconds,task.examId,'speaking');currentSpeakingBlob=blob;mediaRecorder=null;mediaChunks=[];if(mediaStream)mediaStream.getTracks().forEach(track=>track.stop());mediaStream=null;
  await render();toast('Recording saved locally.');
}
async function recordSkillActivity(kind,sourceId,title,durationSeconds=0,examId,signaturePrefix=kind) {
  const signature=`${signaturePrefix}:${sourceId}`;const today=localDateKey(new Date());const repeated=attempts.some(a=>a.signature===signature&&localDateKey(new Date(a.finishedAt||0))===today);
  const finishedAt=Date.now();const xpEarned=repeated?0:xpForAttempt({kind,durationSeconds});const activity={id:uid('activity'),kind,skill:kind,title,examId,status:'completed',startedAt:finishedAt-Math.max(0,durationSeconds)*1000,finishedAt,durationSeconds,signature,xpEarned};
  await db.put('attempts',activity);if(xpEarned)await saveSetting('xp',Number(settings.xp||0)+xpEarned);
  attempts=await db.all('attempts');return activity;
}
function resetSpeakingTimer() {
  if(mediaRecorder&&mediaRecorder.state!=='inactive')return toast('Finish the active recording before resetting.','error');
  clearInterval(speakingInterval);speakingTimerState=null;render();
}
async function downloadRecording(id) {
  const item=recordings.find(r=>r.id===id);if(!item)return;download(item.blob,`${safeName(item.taskId)}-${new Date(item.createdAt).toISOString().slice(0,10)}-${item.id.slice(-5)}.${item.extension||'webm'}`);
}
async function deleteRecording(id) {
  if(!confirm('Delete this recording from local storage?'))return;await db.remove('recordings',id);recordings=await db.all('recordings');const url=recordingUrls.get(id);if(url)URL.revokeObjectURL(url);recordingUrls.delete(id);render();toast('Recording deleted.');
}
async function deleteExam(id) {
  const exam=exams.find(e=>e.id===id);if(!exam)return;
  if(!confirm(`Delete “${exam.title}” and its imported assets? Past attempts will remain in your history.`))return;
  await db.remove('exams',id);exams=await db.all('exams');$('#arena-dialog')?.close();render();toast('Examination removed from the library.');
}
async function deleteAllRecordings() {
  if(!recordings.length)return toast('There are no recordings to delete.');
  if(!confirm(`Delete all ${recordings.length} speaking recordings from local storage?`))return;
  await db.clearStore('recordings');for(const url of recordingUrls.values())URL.revokeObjectURL(url);recordingUrls.clear();recordings=[];render();toast('All recordings deleted.');
}
function bytesToBase64(bytes) {
  const raw=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);let out='';const chunk=0x8000;
  for(let i=0;i<raw.length;i+=chunk)out+=String.fromCharCode(...raw.subarray(i,Math.min(i+chunk,raw.length)));
  return btoa(out);
}
function base64ToBytes(value) { const binary=atob(value);const bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);return bytes; }
async function exportFullBackup() {
  const [allExams,allAttempts,allDrafts,allRecordings,allSessions,allSettings,allReview,allDocuments,allAnnotations,allMistakes,allMistakeEvents,allWallets,allCoinTransactions,allShopItems,allInventory,allMilestones]=await Promise.all(['exams','attempts','drafts','recordings','sessions','settings','review','documents','annotations','mistakes','mistakeEvents','wallets','coinTransactions','shopItems','inventory','milestones'].map(name=>db.all(name)));
  const backup={format:'hsg-english-arena-backup',version:4,createdAt:Date.now(),stores:{
    exams:await Promise.all(allExams.map(async exam=>({...stripExamStorage(exam),packageAssets:await Promise.all((exam.packageAssets||[]).map(async asset=>({path:asset.path,type:asset.blob?.type||'application/octet-stream',data:bytesToBase64(new Uint8Array(await asset.blob.arrayBuffer()))})))}))),
    attempts:allAttempts,drafts:allDrafts,recordings:await Promise.all(allRecordings.map(async recording=>({...recording,blobData:bytesToBase64(new Uint8Array(await recording.blob.arrayBuffer())),blobType:recording.blob.type}))),sessions:allSessions,settings:allSettings,review:allReview,
    documents:await Promise.all(allDocuments.map(async document=>({...document,blobData:bytesToBase64(new Uint8Array(await document.blob.arrayBuffer())),blobType:document.blob.type}))),annotations:allAnnotations,mistakes:allMistakes,mistakeEvents:allMistakeEvents,
    wallets:allWallets,coinTransactions:allCoinTransactions,shopItems:allShopItems,inventory:allInventory,milestones:allMilestones
  }};
  download(textFile(JSON.stringify(backup)),`hsg-english-arena-backup-${new Date().toISOString().slice(0,10)}.json`);toast('Complete backup exported.');
}
async function restoreFullBackup(file) {
  try {
    const backup=JSON.parse(await file.text());if(backup.format!=='hsg-english-arena-backup'||![1,2,3,4].includes(backup.version)||!backup.stores)throw new Error('This is not a supported Arena backup.');
    const names=['exams','attempts','drafts','recordings','sessions','settings','review'];for(const name of names)if(!Array.isArray(backup.stores[name]))throw new Error(`Backup is missing the ${name} collection.`);
    const restored={...backup.stores};restored.exams=restored.exams.map(exam=>{const packageAssets=(exam.packageAssets||[]).map(asset=>({path:asset.path,blob:new Blob([base64ToBytes(asset.data)],{type:asset.type}),size:base64ToBytes(asset.data).length}));const clean={...exam,packageAssets};const check=validateExam({schemaVersion:clean.schemaVersion,packageType:clean.packageType,exam:stripExamStorage(clean)});if(!check.ok)throw new Error(`Backup examination “${exam.title}” is invalid: ${check.errors[0].message}`);return clean;});
    restored.recordings=restored.recordings.map(recording=>{const blob=new Blob([base64ToBytes(recording.blobData)],{type:recording.blobType||recording.mimeType});const {blobData,blobType,...rest}=recording;return {...rest,blob};});
    restored.documents=(restored.documents||[]).map(document=>{const blob=new Blob([base64ToBytes(document.blobData)],{type:document.blobType||document.mimeType||'application/pdf'});const {blobData,blobType,...rest}=document;return {...rest,blob};});
    restored.annotations=Array.isArray(restored.annotations)?restored.annotations:[];
    restored.mistakes=Array.isArray(restored.mistakes)?restored.mistakes:[];restored.mistakeEvents=Array.isArray(restored.mistakeEvents)?restored.mistakeEvents:[];
    restored.wallets=Array.isArray(restored.wallets)?restored.wallets:[defaultWallet()];restored.coinTransactions=Array.isArray(restored.coinTransactions)?restored.coinTransactions:[];restored.shopItems=Array.isArray(restored.shopItems)&&restored.shopItems.length?restored.shopItems:SHOP_CATALOGUE;restored.inventory=Array.isArray(restored.inventory)?restored.inventory:[{id:'theme-classic',itemId:'theme-classic',category:'theme',slot:'theme',quantity:1,ownedAt:Date.now(),equipped:true}];restored.milestones=Array.isArray(restored.milestones)?restored.milestones:[];
    if(!confirm(`Restore this backup? It will replace current Arena records with ${restored.exams.length} exams, ${restored.drafts.length} drafts, and ${restored.recordings.length} recordings.`))return;
    if(!restored.wallets.length)restored.wallets=[defaultWallet()];if(!restored.shopItems.length)restored.shopItems=SHOP_CATALOGUE;if(!restored.inventory.length)restored.inventory=[{id:'theme-classic',itemId:'theme-classic',category:'theme',slot:'theme',quantity:1,ownedAt:Date.now(),equipped:true}];
    await db.replaceMany(restored);[exams,attempts,drafts,recordings,reviewItems,documents,annotations,mistakes,mistakeEvents,wallet,coinTransactions,shopItems,inventory,milestones]=await Promise.all(['exams','attempts','drafts','recordings','review','documents','annotations','mistakes','mistakeEvents'].map(name=>db.all(name)).concat([db.get('wallets','primary'),db.all('coinTransactions'),db.all('shopItems'),db.all('inventory'),db.all('milestones')]));const active=await db.get('sessions','active-attempt');activeAttempt=active||null;const saved=await db.all('settings');settings={theme:'light',fontScale:1,dailyGoalMinutes:15,weeklyGoalMinutes:90,dailyCoinCap:35,restDays:[],autoSubmit:false};for(const item of saved)settings[item.key]=item.value;pendingImport=null;previewShopItemId=null;page='dashboard';await render();toast('Backup restored successfully.');
  } catch(error) { toast(error.message||'Could not restore backup.','error'); }
}
async function exportFullLibrary() {
  if(!exams.length)return toast('The exam library is empty.');
  const files=[['library-index.json',JSON.stringify({format:'hsg-exam-library-export',schemaVersion:'1.0.0',exams:exams.map(e=>({id:e.id,title:e.title,year:e.year,path:`papers/${safeName(e.id)}.hsgpack`}))},null,2)]];
  for(const exam of exams){const pack=makeZip(await buildExamPackFiles(exam));files.push([`papers/${safeName(exam.id)}.hsgpack`,new Uint8Array(await pack.arrayBuffer())]);}
  download(makeZip(files),`hsg-exam-library-${new Date().toISOString().slice(0,10)}.zip`);
}
async function exportProgress() {
  const payload={format:'hsg-arena-progress',version:2,exportedAt:Date.now(),attempts,review:reviewItems,mistakes,mistakeEvents,wallet,coinTransactions,inventory,settings};download(textFile(JSON.stringify(payload,null,2)),`hsg-progress-${new Date().toISOString().slice(0,10)}.json`);
}
async function deleteAllData() {
  if(!confirm('Erase all Arena data from this browser, including exams, progress, writing drafts, settings, and recordings? This cannot be undone.'))return;
  if(!confirm('Confirm permanent removal of all local Arena data.'))return;
  await db.replaceMany({exams:[],attempts:[],drafts:[],recordings:[],sessions:[],settings:[],review:[],documents:[],annotations:[],mistakes:[],mistakeEvents:[],wallets:[],coinTransactions:[],shopItems:[],inventory:[],milestones:[]});exams=[];attempts=[];drafts=[];recordings=[];reviewItems=[];documents=[];annotations=[];mistakes=[];mistakeEvents=[];wallet=defaultWallet();coinTransactions=[];shopItems=[...SHOP_CATALOGUE];inventory=[{id:'theme-classic',itemId:'theme-classic',category:'theme',slot:'theme',quantity:1,ownedAt:Date.now(),equipped:true}];milestones=[];settings={theme:'light',fontScale:1,dailyGoalMinutes:15,weeklyGoalMinutes:90,dailyCoinCap:35,restDays:[],autoSubmit:false,equippedThemeId:'theme-classic'};activeAttempt=null;activeWritingId=null;activeSpeakingId=null;
  await db.put('wallets',wallet);await db.replaceAll('shopItems',shopItems);await db.replaceAll('inventory',inventory);
  for(const url of recordingUrls.values())URL.revokeObjectURL(url);recordingUrls.clear();applyPreferences();page='dashboard';render();toast('Arena data erased.');
}

async function settingsView() {
  const estimate=await db.storageEstimate(); const used=estimate?.usage||0; const quota=estimate?.quota||0;
  return `<div class="page-intro"><div><p class="eyebrow">LOCAL DATA AND PREFERENCES</p><h2>Settings & backup</h2><p class="muted">Manage appearance, storage, and full restore points for this browser.</p></div></div>
    <div class="settings-grid"><section class="card settings-card"><h3>Appearance</h3><label class="settings-line">Display name<input id="setting-name" maxlength="50" value="${esc(settings.name||'')}"></label><label class="settings-line">Theme<select id="setting-theme"><option value="light" ${settings.theme==='light'?'selected':''}>Light</option><option value="dark" ${settings.theme==='dark'?'selected':''}>Dark</option></select></label><label class="settings-line">Interface text size<select id="setting-font"><option value="0.92" ${Number(settings.fontScale)===.92?'selected':''}>Compact</option><option value="1" ${!settings.fontScale||Number(settings.fontScale)===1?'selected':''}>Standard</option><option value="1.08" ${Number(settings.fontScale)===1.08?'selected':''}>Large</option></select></label><label class="settings-line">Daily practice goal (minutes)<input id="setting-goal" type="number" min="5" max="120" value="${settings.dailyGoalMinutes||15}"></label><label class="settings-line">Mock listening plays per segment<input id="setting-audio-replays" type="number" min="1" max="10" value="${Math.max(1,Number(settings.audioReplayLimit)||1)}"></label><label class="checkline"><input type="checkbox" id="setting-reduced-motion" ${settings.reduceMotion?'checked':''}> Reduce motion and celebration effects</label><label class="checkline"><input type="checkbox" id="setting-ambient-effects" ${settings.ambientEffects!==false?'checked':''}> Show ambient theme backgrounds</label><label class="checkline"><input type="checkbox" id="setting-autosubmit" ${settings.autoSubmit?'checked':''}> Auto-submit when a timed practice session expires</label></section>
    <section class="card settings-card"><h3>Storage overview</h3><div class="storage-gauge"><strong>${formatBytes(used)}</strong><span>estimated browser storage used</span></div><div class="progress-track"><i style="width:${quota?Math.min(100,used/quota*100):0}%"></i></div><div class="summary-stat"><span>Imported exams</span><b>${exams.length}</b></div><div class="summary-stat"><span>Writing drafts</span><b>${drafts.filter(d=>d.kind==='writing').length}</b></div><div class="summary-stat"><span>Speaking recordings</span><b>${recordings.length} · ${formatBytes(recordings.reduce((n,r)=>n+(r.blob?.size||0),0))}</b></div><p class="muted small">Storage usage is provided by your browser and may be approximate.</p></section>
    <section class="card settings-card"><h3>Backup and restore</h3><p class="muted">A complete backup includes exam packages, source PDFs and notes, attempts, Mistake Bank history, drafts, recordings, preferences, wallet, coin ledger, and inventory. Exam exports remain separate.</p><div class="button-column"><button class="button primary" data-action="backup-all">Download complete backup</button><label class="button soft file-button">Restore complete backup<input id="backup-file" type="file" accept=".json,application/json"></label><button class="button soft" data-action="export-library">Export full exam library</button><button class="button soft" data-action="export-progress">Export progress only</button></div><div class="notice">Keep an extra copy of your backup outside this browser profile. Clearing browser site data can remove local Arena data.</div></section>
    <section class="card settings-card"><h3>Data management</h3><div class="button-column"><button class="button soft" data-action="delete-recordings-all">Delete all recordings</button><button class="button danger-outline" data-action="delete-all-data">Erase all Arena data</button></div><p class="muted small">Deletion requires confirmation. Export a backup first if you want to keep a copy.</p></section></div>`;
}

// Start the application after the module's functions and state have been defined.
void init();
