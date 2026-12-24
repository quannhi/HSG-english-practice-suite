import * as db from './db.js';
import { validateExam, readPackageFile, asExam, makePackage, makeZip, countQuestions, collectWarnings } from './exam-package.js';
import { gradeAttempt } from './score.js';
import { rankFor, activitySummary, xpForAttempt } from './progress.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = prefix => `${prefix}-${crypto.randomUUID()}`;
const dateLabel = value => value ? new Date(value).toLocaleDateString(undefined, { year:'numeric', month:'short', day:'numeric' }) : '—';
const timeLabel = seconds => `${Math.floor(Math.max(0, seconds) / 60).toString().padStart(2,'0')}:${Math.floor(Math.max(0, seconds) % 60).toString().padStart(2,'0')}`;
const download = (blob, name) => { const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); };
const textFile = (text, type = 'application/json') => new Blob([text], { type });
const samplePath = '/samples/demo-exam.json';
let page = 'dashboard'; let exams = []; let attempts = []; let drafts = []; let recordings = []; let reviewItems = [];
let settings = { theme:'light', fontScale:1, dailyGoalMinutes:15, autoSubmit:false, audioReplayLimit:1 };
let pendingImport = null; let activeAttempt = null; let activeWritingId = null; let activeSpeakingId = null; let practiceTimer = null; let writingTick = null; let speakingTick = null;
let saveAnswerTimer = null; let mediaRecorder = null; let mediaStream = null; let mediaChunks = []; let recordingStarted = 0; let speakingInterval = null; let speakingTimerState = null;
let currentSpeakingBlob = null; let audioUrl = null; const recordingUrls = new Map(); const assetUrls = new Map();
let globalBound = false;

const navItems = [
  ['dashboard','Overview','◫'],['library','Exam library','▤'],['builder','Session builder','＋'],
  ['reading','Reading lab','▧'],['listening','Listening lab','◖'],['grammar','Lexico-grammar','Aa'],
  ['writing','Writing studio','✎'],['speaking','Speaking studio','◉'],['analytics','Performance','↗'],
  ['review','Review queue','↺'],['import','Import centre','⇧'],['settings','Settings & backup','⚙']
];

async function init() {
  try {
    await db.openDb();
    const [allExams, allAttempts, allDrafts, allRecordings, review, storedSettings, active] = await Promise.all([
      db.all('exams'), db.all('attempts'), db.all('drafts'), db.all('recordings'), db.all('review'), db.all('settings'), db.get('sessions','active-attempt')
    ]);
    exams = allExams; attempts = allAttempts; drafts = allDrafts; recordings = allRecordings; reviewItems = review;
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
  document.documentElement.style.setProperty('--font-scale', Number(settings.fontScale || 1));
}
function saveSetting(key, value) { settings[key] = value; return db.put('settings',{ key, value }); }
function navLabel() { return navItems.find(item => item[0] === page)?.[1] || 'Arena'; }
function shell(content) {
  return `<div class="layout ${activeAttempt?.status === 'in-progress' && page === 'practice' ? 'in-practice' : ''}">
    <aside class="sidebar"><a class="brand" href="#" data-action="navigate" data-page="dashboard"><span class="brand-mark">H</span><span><b>HSG English</b><small>ARENA · LOCAL STUDY</small></span></a>
      <nav class="primary-nav" aria-label="Main navigation">${navItems.map(([id,label,icon]) => `<button class="nav-link ${page === id || ((page==='practice') && ['reading','listening','grammar'].includes(id)) ? 'active':''}" data-action="navigate" data-page="${id}"><span class="nav-icon">${icon}</span><span>${label}</span>${id==='library' ? `<em>${exams.length}</em>`:''}</button>`).join('')}</nav>
      <div class="sidebar-foot"><span class="local-dot"></span> Stored on this device <button class="theme-mini" data-action="theme" title="Toggle theme" aria-label="Toggle theme">◐</button></div>
    </aside>
    <main class="main"><header class="topbar"><div><p class="eyebrow">PERSONAL EXAM PREPARATION</p><h1>${esc(navLabel())}</h1></div><div class="top-actions"><span class="privacy-chip"><span class="local-dot"></span> Local-first</span><button class="icon-button" data-action="theme" aria-label="Toggle theme">${settings.theme === 'dark' ? '☼':'◐'}</button><button class="avatar" data-action="navigate" data-page="settings">${esc((settings.name || 'C').slice(0,1).toUpperCase())}</button></div></header>
      <section class="page-body">${content}</section><footer class="app-footer"><span>HSG English Arena</span><span>Your papers, drafts and recordings stay in this browser.</span></footer></main>
  </div>`;
}
function card(title, body, cls = '') { return `<section class="card ${cls}"><h2>${title}</h2>${body}</section>`; }
function empty(title, message, action = '') { return `<div class="empty-state"><div class="empty-mark">⌁</div><h3>${title}</h3><p>${message}</p>${action}</div>`; }
function metric(label, value, hint, icon) { return `<article class="metric-card"><div class="metric-top"><span>${label}</span><span class="metric-icon">${icon}</span></div><strong>${value}</strong><small>${hint}</small></article>`; }

async function render() {
  if (page === 'dashboard') $('#app').innerHTML = shell(await dashboardView());
  else if (page === 'library') $('#app').innerHTML = shell(libraryView());
  else if (page === 'import') $('#app').innerHTML = shell(importView());
  else if (page === 'builder') $('#app').innerHTML = shell(builderView());
  else if (page === 'practice' || ['reading','listening','grammar'].includes(page)) $('#app').innerHTML = shell(practiceView());
  else if (page === 'results') $('#app').innerHTML = shell(resultsView());
  else if (page === 'writing') $('#app').innerHTML = shell(await writingView());
  else if (page === 'speaking') $('#app').innerHTML = shell(await speakingView());
  else if (page === 'analytics') $('#app').innerHTML = shell(analyticsView());
  else if (page === 'review') $('#app').innerHTML = shell(reviewView());
  else if (page === 'settings') $('#app').innerHTML = shell(await settingsView());
  applyPreferences();
  if (page === 'practice' && activeAttempt?.status === 'in-progress') { bindPracticeInputs(); startPracticeTicker(); }
  if (page === 'writing' && activeWritingId) bindWritingEditor();
  if (page === 'speaking' && activeSpeakingId) bindSpeakingScreen();
}

async function dashboardView() {
  const xp = Number(settings.xp || 0); const rank = rankFor(xp); const activity = activitySummary(attempts, settings);
  const completedExams = new Set(attempts.filter(a => a.kind === 'exam' && a.status === 'completed').map(a => a.examId)).size;
  const latestScored=[...attempts].filter(a=>Number.isFinite(a.percent)).sort((a,b)=>(b.finishedAt||b.startedAt)-(a.finishedAt||a.startedAt))[0];
  const recent = [...attempts].sort((a,b)=>(b.finishedAt||b.startedAt)-(a.finishedAt||a.startedAt)).slice(0,5);
  const flagged = reviewItems.filter(item => !item.resolved).length;
  const achievements=[['First paper',completedExams>0],['Writing portfolio',attempts.some(a=>a.kind==='writing')],['Speaking portfolio',attempts.some(a=>a.kind==='speaking')],['Seven-day streak',activity.streak>=7],['Perfect section',attempts.some(a=>a.percent===100)]];
  const continueCard = activeAttempt?.status === 'in-progress' ? `<div class="resume-banner"><div><span class="eyebrow">SESSION IN PROGRESS</span><h2>${esc(activeAttempt.title || 'Practice session')}</h2><p>${Object.keys(activeAttempt.answers || {}).length} answers saved · timer ${activeAttempt.timer?.running ? 'running':'paused'}</p></div><button class="button primary" data-action="resume-attempt">Resume session</button></div>` : '';
  const week = activity.recent.map(day=>`<div class="week-day"><span>${new Date(day.date).toLocaleDateString(undefined,{weekday:'short'}).slice(0,2)}</span><i class="${day.active?'done':''}"></i></div>`).join('');
  return `${continueCard}<div class="welcome-row"><div><p class="eyebrow">YOUR STUDY SPACE</p><h2 class="welcome-title">Good ${new Date().getHours()<12?'morning':new Date().getHours()<18?'afternoon':'evening'}${settings.name ? `, ${esc(settings.name)}`:''}.</h2><p class="muted">Build steady progress across papers, skills, and your own practice.</p></div><button class="button primary" data-action="navigate" data-page="library">Browse examination library <span>→</span></button></div>
    <div class="metric-grid">${metric('Current rank',esc(rank.name),`${xp.toLocaleString()} XP earned`,'✦')}${metric('Practice streak',`${activity.streak} day${activity.streak===1?'':'s'}`,`Daily goal · ${activity.goal} min`,'◷')}${metric('Completed papers',completedExams,`${attempts.filter(a=>a.status==='completed').length} completed sessions`,'▤')}${metric('Latest scored result',latestScored?`${Math.round(latestScored.percent)}%`:'—',latestScored?esc(latestScored.title):'Submit an automatically marked session','↗')}</div>
    <div class="dashboard-grid"><div class="dashboard-main">${card('Practice by skill',`<div class="skill-grid">${[['reading','Reading lab','Passage analysis','▧'],['listening','Listening lab','Audio practice','◖'],['grammar','Lexico-grammar','Precision and range','Aa'],['writing','Writing studio','Draft and refine','✎'],['speaking','Speaking studio','Prepare and record','◉']].map(([p,t,d,i])=>`<button class="skill-card" data-action="navigate" data-page="${p}"><span class="skill-icon">${i}</span><span><b>${t}</b><small>${d}</small></span><span class="arrow">↗</span></button>`).join('')}</div>`)}
      ${card('Recent sessions',recent.length?`<div class="table-wrap"><table><thead><tr><th>Session</th><th>Completed</th><th>Result</th></tr></thead><tbody>${recent.map(a=>`<tr><td><b>${esc(a.title || 'Practice session')}</b><small>${esc(a.skill || a.kind || 'Study')}</small></td><td>${dateLabel(a.finishedAt||a.startedAt)}</td><td>${a.percent===undefined?'Unscored':`${Math.round(a.percent)}%`}</td></tr>`).join('')}</tbody></table></div>`:empty('No sessions yet','Import a paper or start a custom writing or speaking task.'))}</div>
      <div class="dashboard-side">${card('Your week',`<div class="week-strip">${week}</div><p class="muted small">Practice days are based on completed sessions. Rest days do not remove earned progress.</p><div class="goal-line"><span>Next rank · ${rank.next?esc(rank.next.name):'Top rank'}</span><span>${rank.next?`${Math.max(0,rank.next.xp-xp)} XP to go`:'Complete'}</span></div><div class="progress-track"><i style="width:${rank.next?Math.min(100,Math.round((xp-rank.xp)/(rank.next.xp-rank.xp)*100)):100}%"></i></div>`)}
      ${card('Review focus',`<div class="review-count"><strong>${flagged}</strong><span>open review items</span></div><p class="muted small">Flagged and incorrect questions stay here until you resolve them.</p><button class="button soft full" data-action="navigate" data-page="review">Open review queue <span>→</span></button>`)}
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
  return `<div class="page-intro"><div><p class="eyebrow">AUTHENTIC MATERIAL, KEPT IN ORDER</p><h2>Examination library</h2><p class="muted">Search and organise imported papers. Each paper keeps its source metadata and original task sequence.</p></div><button class="button primary" data-action="navigate" data-page="import">＋ Import paper</button></div>
  <div class="filter-row"><label class="search-box"><span>⌕</span><input id="library-search" placeholder="Search title, year, source, or tag" autocomplete="off"></label><select id="library-skill"><option value="">All skills</option>${['reading','listening','lexico-grammar','writing','speaking','mixed'].map(s=>`<option>${s}</option>`).join('')}</select><select id="library-status"><option value="">Any completion status</option><option value="completed">Completed</option><option value="new">Not completed</option></select><select id="library-sort"><option value="year">Newest year</option><option value="title">Title</option><option value="imported">Recently imported</option><option value="performance">Best result</option></select></div>
  <div id="library-results">${list.length?`<div class="exam-grid">${list.map(examCard).join('')}</div>`:empty('Your library is ready','Import authentic examination JSON or HSG Pack files. No exam questions are bundled as official content.','<button class="button primary" data-action="navigate" data-page="import">Open Import Centre</button>')}</div>`;
}
function examCard(exam) {
  const qs=countQuestions(exam); const skills=[...new Set((exam.sections||[]).map(s=>s.skill).filter(Boolean))];
  const done=attempts.some(a=>a.examId===exam.id&&a.kind==='exam'&&a.status==='completed'); const fav=!!exam.favorite;
  return `<article class="exam-card"><div class="exam-card-top"><span class="exam-year">${esc(exam.year ?? 'Year n/a')}</span><button class="icon-button small-icon" data-action="favorite-exam" data-id="${esc(exam.id)}" title="${fav?'Remove favourite':'Add favourite'}">${fav?'★':'☆'}</button></div><h3>${esc(exam.title)}</h3><p class="muted">${esc(exam.examinationType||'Examination')}${exam.source?` · ${esc(exam.source)}`:''}</p><div class="tag-row">${skills.map(s=>`<span class="tag">${esc(s)}</span>`).join('')}<span class="tag">${qs} questions</span>${done?'<span class="tag done-tag">Completed</span>':''}</div><div class="exam-meta">${exam.totalDurationMinutes?`<span>◷ ${exam.totalDurationMinutes} min</span>`:''}${exam.totalMarks?`<span>◎ ${exam.totalMarks} marks</span>`:''}<span>Imported ${dateLabel(exam.importedAt)}</span></div><div class="exam-actions"><button class="button primary" data-action="start-exam" data-id="${esc(exam.id)}">Start full paper</button><button class="button soft" data-action="exam-details" data-id="${esc(exam.id)}">Details</button><button class="button text-button" data-action="export-exam" data-id="${esc(exam.id)}">Export</button></div></article>`;
}

function importView() {
  const preview = pendingImport ? importPreview() : '';
  return `<div class="page-intro"><div><p class="eyebrow">VERSIONED CONTENT PACKAGES</p><h2>Import centre</h2><p class="muted">Add a text-only JSON paper or an HSG Pack. Validation runs before anything is written to your library.</p></div></div>
    <div class="import-grid"><section class="card import-drop" id="drop-zone"><div class="upload-mark">⇧</div><h3>Bring in an examination package</h3><p class="muted">Drop a .json or .hsgpack here, or choose a file from your device.</p><div class="button-row"><label class="button primary file-button">Choose package<input id="package-file" type="file" accept=".json,.hsgpack,.zip,application/json,application/zip"></label><button class="button soft" data-action="load-sample">Preview fictional sample</button></div><small>Schema ${'1.0.0'} · Content stays in this browser</small></section>
    <aside class="card format-card"><h3>Package checks</h3><ul class="check-list"><li>Stable IDs and supported schema version</li><li>Section, task, and question structure</li><li>Explicit marking rule on each question</li><li>Media file and answer key warnings</li><li>Duplicate IDs and safe re-import handling</li></ul><button class="text-link" data-action="download-schema">Download schema JSON →</button></aside></div>
    ${preview}<section class="card import-guide"><div><span class="eyebrow">NEED THE FORMAT?</span><h3>One schema for every source</h3><p class="muted">Papers remain data packages. The practice interface does not contain paper-specific question logic.</p></div><div class="guide-links"><button class="button soft" data-action="download-doc" data-file="IMPORT_FORMAT.md">Import format guide</button><button class="button soft" data-action="download-doc" data-file="README.md">Project README</button></div></section>`;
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
function answerControl(question, answer, key = question.id) {
  const type=question.type; const opts=question.options||[];
  if (['single-choice','true-false-not-given'].includes(type)) return `<div class="answer-options">${opts.map((option,i)=>{const value=typeof option==='object'?option.value:option;const label=typeof option==='object'?option.label:option;return `<label class="answer-option ${String(answer)===String(value)?'selected':''}"><input type="radio" data-answer-question="${esc(key)}" name="answer-${esc(key)}" value="${esc(value)}" ${String(answer)===String(value)?'checked':''}><span class="option-letter">${String.fromCharCode(65+i)}</span><span>${esc(label)}</span></label>`}).join('')}</div>`;
  if (type==='multiple-select') return `<div class="answer-options">${opts.map((option,i)=>{const value=typeof option==='object'?option.value:option;const label=typeof option==='object'?option.label:option;const on=Array.isArray(answer)&&answer.map(String).includes(String(value));return `<label class="answer-option ${on?'selected':''}"><input type="checkbox" data-answer-question="${esc(key)}" value="${esc(value)}" ${on?'checked':''}><span class="option-letter">${String.fromCharCode(65+i)}</span><span>${esc(label)}</span></label>`}).join('')}</div>`;
  if (['matching','paragraph-matching','matching-headings','ordering'].includes(type) && Array.isArray(question.items)) return `<div class="matching-list">${question.items.map((item,i)=>`<label>${esc(item.label||item.text||`Item ${i+1}`)}<select data-answer-question="${esc(key)}" data-match-index="${i}"><option value="">Choose…</option>${(question.options||[]).map(op=>`<option value="${esc(typeof op==='object'?op.value:op)}" ${answer?.[i]=== (typeof op==='object'?op.value:op)?'selected':''}>${esc(typeof op==='object'?op.label:op)}</option>`).join('')}</select></label>`).join('')}</div>`;
  if (Array.isArray(question.blanks) && question.blanks.length) return `<div class="blanks-list">${question.blanks.map((blank,i)=>`<label><span>${esc(blank.label||blank.prompt||`Blank ${i+1}`)}</span><input data-answer-question="${esc(key)}" data-blank-index="${i}" value="${esc(Array.isArray(answer)?answer[i]||'':'')}" autocomplete="off"></label>`).join('')}</div>`;
  return `<textarea class="answer-text" data-answer-question="${esc(key)}" rows="2" placeholder="Write your answer">${esc(answer)}</textarea>`;
}
function attemptView() {
  const rows=flattenAttemptQuestions(); const exam=exams.find(e=>e.id===activeAttempt.examId);
  const isReading=rows.some(row=>row.section.skill==='reading'&&row.task.content);
  const media=renderAttemptMedia(rows);
  const answered=new Set(Object.keys(activeAttempt.answers||{}));
  const timed=(activeAttempt.timer?.durationSec||0)>0;
  return `<div class="attempt-head"><div><span class="eyebrow">${esc(activeAttempt.mode==='exam'?'EXAM SIMULATION':'LEARNING MODE')}</span><h2>${esc(activeAttempt.title)}</h2><p class="muted">${esc(exam?.title||'Custom session')} · ${rows.length} questions</p></div><div class="attempt-head-actions"><div class="timer-chip"><span>${timed?'TIME LEFT':'UNTIMED'}</span><strong id="practice-clock">${timed?timeLabel(activeAttempt.timer?.remainingSec||0):'—'}</strong></div><button class="button soft" data-action="timer-toggle" ${timed?'':'disabled'}>${activeAttempt.timer?.running?'Pause timer':'Start timer'}</button>${timed?`<button class="button soft" data-action="timer-reset">Reset</button>`:''}<button class="button primary" data-action="submit-attempt">Submit session</button></div></div><details class="question-map"><summary>Question map · ${answered.size} of ${rows.length} answered</summary><div>${rows.map((row,index)=>{const key=row.key||`${row.examId}::${row.question.id}`;return `<button class="${answered.has(key)?'answered':''} ${(activeAttempt.flagged||[]).includes(key)?'flagged':''}" data-action="jump-question" data-id="${esc(key)}">${row.question.number??index+1}</button>`}).join('')}<button class="button text-button" data-action="jump-unanswered">Next unanswered</button></div></details>${media}
    ${isReading?`<div class="practice-split"><section class="passage-pane card"><div class="pane-title"><span class="eyebrow">SOURCE PASSAGES</span><button class="button text-button" data-action="font-up">A＋</button><button class="button text-button" data-action="font-down">A−</button></div>${renderReadingPassages(rows,exam)}</section><div class="question-pane">${rows.map((r,i)=>questionCard(r,i)).join('')}</div></div>`:`<div class="question-pane all-questions">${renderQuestionGroups(rows,exam)}</div>`}
    <div class="submit-bar"><span><b id="answered-count">${Object.keys(activeAttempt.answers||{}).length}</b> of ${rows.length} answered</span><button class="button soft" data-action="flag-unanswered">Flag unanswered</button><button class="button primary" data-action="submit-attempt">Submit session →</button></div>`;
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
  return `<article class="question-card ${flagged?'flagged':''}" id="q-${esc(key)}"><div class="question-meta"><span class="question-num">${q.number??index+1}</span><span>${esc(q.type)}</span><span>${q.marks??1} mark${q.marks===1?'':'s'}</span><button class="flag-button" data-action="flag-question" data-id="${esc(key)}">${flagged?'⚑ Flagged':'⚐ Mark for review'}</button></div><h3>${esc(q.prompt)}</h3>${q.context?`<p class="question-context">${esc(q.context)}</p>`:''}${q.sourcePage?`<small class="source-page">Source page ${esc(q.sourcePage)}</small>`:''}${answerControl(q,answer,key)}${q.explanation&&activeAttempt.mode!=='exam'?`<details class="explanation"><summary>Answer explanation</summary><p>${esc(q.explanation)}</p></details>`:''}</article>`;
}
function resultsView() {
  if (!activeAttempt?.results) return `<div class="page-intro"><div><h2>No submitted result</h2></div></div>`;
  const rows=activeAttempt.results.rows||[]; const correct=rows.filter(r=>r.status==='correct').length; const mistakes=rows.filter(r=>['incorrect','unanswered'].includes(r.status));
  return `<div class="result-hero"><div><span class="eyebrow">SESSION COMPLETE</span><h2>${esc(activeAttempt.title)}</h2><p class="muted">${dateLabel(activeAttempt.finishedAt)} · ${activeAttempt.mode==='exam'?'Exam simulation':'Learning mode'}</p></div><div class="result-score"><strong>${activeAttempt.percent===undefined?'—':`${Math.round(activeAttempt.percent)}%`}</strong><span>${activeAttempt.results.earned} / ${activeAttempt.results.max} scored marks</span></div></div><div class="metric-grid result-metrics">${metric('Correct',correct,`${rows.length} total questions`,'✓')}${metric('Needs review',mistakes.length,'Incorrect or unanswered','↺')}${metric('Unscored',activeAttempt.results.unscored,'Manual or unavailable key','—')}${metric('XP earned',activeAttempt.xpEarned||0,'Meaningful practice','✦')}</div>
    ${activeAttempt.results.unscored?`<div class="notice warn">${activeAttempt.results.unscored} question${activeAttempt.results.unscored===1?' remains':'s remain'} unscored because an official answer key is unavailable or the question requires manual marking.</div>`:''}
    <div class="result-list">${rows.map((row,i)=>`<article class="question-card result-question"><div class="question-meta"><span class="question-num">${i+1}</span><span class="status-pill ${row.status}">${statusLabel(row.status)}</span><span>${row.earned===null?'Not included in score':`${row.earned} / ${row.max}`}</span></div><h3>${esc(row.question.prompt)}</h3>${row.status==='incorrect'?`<p class="result-answer">Your response: <b>${esc(displayAnswer(activeAttempt.answers?.[row.question.id]))}</b></p><p class="result-answer">Accepted: <b>${esc(displayAnswer(row.question.acceptedAnswers?.[0]??row.question.answer))}</b></p>`:''}${row.earned===null?`<div class="manual-mark-row"><label>Self mark out of ${row.max}<input id="manual-mark-${i}" type="number" min="0" max="${row.max}" step="0.5" value="${row.manuallyScored?row.earned:''}"></label><button class="button soft" data-action="save-manual-mark" data-index="${i}">Save manual mark</button></div>`:''}${row.question.explanation?`<p class="muted">${esc(row.question.explanation)}</p>`:''}${taskTranscript(row.key)?`<details class="explanation"><summary>Reveal listening transcript</summary><p>${esc(taskTranscript(row.key))}</p></details>`:''}<button class="button text-button" data-action="review-question" data-exam="${esc(row.examId)}" data-id="${esc(row.question.id)}">Add to retry practice</button></article>`).join('')}</div><div class="button-row end-row"><button class="button soft" data-action="navigate" data-page="library">Back to library</button><button class="button primary" data-action="retry-attempt">Retry this session</button></div>`;
}
function taskTranscript(key) { return activeAttempt?.questionRows?.find(row=>(row.key||`${row.examId}::${row.question.id}`)===key)?.task?.transcript; }
function statusLabel(status) { return ({correct:'Correct',partial:'Partial credit',incorrect:'Incorrect',unanswered:'Unanswered',manual:'Manual mark',unavailable:'Key unavailable'})[status]||status; }
function displayAnswer(value) { return value===undefined||value===null||value===''?'No response':Array.isArray(value)?value.join(', '):String(value); }

function analyticsView() {
  const scored=attempts.filter(a=>a.percent!==undefined).sort((a,b)=>(a.finishedAt||0)-(b.finishedAt||0));
  const latestPaper=[...scored].reverse().find(a=>a.examId);const paperIds=[...new Set(scored.filter(a=>a.examId).map(a=>a.examId))];
  const selectedExam=paperIds.includes(settings.analyticsExamId)?settings.analyticsExamId:latestPaper?.examId;
  const series=scored.filter(a=>a.examId===selectedExam).slice(-10);const selectedTitle=exams.find(e=>e.id===selectedExam)?.title||series[0]?.title||'Selected paper';
  const skillNames=['reading','listening','lexico-grammar','writing','speaking'];
  const skillRows=skillNames.map(skill=>{const rows=attempts.filter(a=>a.skill===skill&&a.percent!==undefined);const value=skillPercent(skill)??(rows.length?Math.round(rows.reduce((n,a)=>n+a.percent,0)/rows.length):null);return `<div class="skill-performance"><div><b>${esc(skill)}</b><small>${rows.length} scored sessions</small></div><div class="performance-meter"><i style="width:${value??0}%"></i></div><strong>${value===null?'—':`${value}%`}</strong></div>`}).join('');
  const points=series; const chart=points.length?`<div class="chart" role="img" aria-label="Repeated attempts for the same paper">${points.map((a,i)=>`<div class="chart-col"><span>${Math.round(a.percent)}%</span><i style="height:${Math.max(3,a.percent/100*100)}%"></i><small>${i+1}</small></div>`).join('')}</div>`:empty('No scored attempts for this paper','Select a paper with a submitted, automatically marked result.');
  const needsManual=attempts.reduce((n,a)=>n+(a.unscored||0),0);
  return `<div class="page-intro"><div><p class="eyebrow">MEASURE WHAT CAN BE MEASURED</p><h2>Performance centre</h2><p class="muted">Writing and speaking self-assessments remain separate from examination marks.</p></div><button class="button soft" data-action="export-progress">Export progress data</button></div>
    <div class="analytics-grid"><div>${card(`Repeated attempts · ${esc(selectedTitle)}`,`<label class="analytics-filter">Paper<select id="analytics-paper">${paperIds.map(id=>`<option value="${esc(id)}" ${selectedExam===id?'selected':''}>${esc(exams.find(e=>e.id===id)?.title||id)}</option>`).join('')||'<option value="">No scored papers yet</option>'}</select></label>${chart}`)}${card('Skill overview · scored questions',skillRows||'')}</div><div>${card('Session summary',`<div class="summary-stat"><span>Completed sessions</span><b>${attempts.filter(a=>a.status==='completed').length}</b></div><div class="summary-stat"><span>Scored sessions</span><b>${scored.length}</b></div><div class="summary-stat"><span>Responses left unscored</span><b>${needsManual}</b></div><div class="summary-stat"><span>Open review items</span><b>${reviewItems.filter(r=>!r.resolved).length}</b></div><p class="muted small">The attempt chart stays within one paper so different exam totals are not blended.</p>`)}${card('Attempt history',attempts.length?`<div class="attempt-list">${[...attempts].sort((a,b)=>(b.finishedAt||b.startedAt)-(a.finishedAt||a.startedAt)).slice(0,8).map(a=>`<div><span><b>${esc(a.title)}</b><small>${dateLabel(a.finishedAt||a.startedAt)}</small></span><strong>${a.percent===undefined?'Unscored':`${Math.round(a.percent)}%`}</strong></div>`).join('')}</div>`:'<p class="muted">Complete an examination, writing task, or speaking practice to see history here.</p>')}</div></div>`;
}

function reviewView() {
  const items=reviewItems.filter(r=>!r.resolved);
  return `<div class="page-intro"><div><p class="eyebrow">RETURN TO THE DIFFICULT QUESTIONS</p><h2>Review queue</h2><p class="muted">Incorrect and flagged questions remain available for repeat practice until you mark them resolved.</p></div><button class="button soft" data-action="review-all">Start review drill</button></div>
  ${items.length?`<div class="review-list">${items.map(item=>{const exam=exams.find(e=>e.id===item.examId); const row=exam?allExamQuestions(exam).find(r=>r.question.id===item.questionId||`${r.examId}::${r.question.id}`===item.questionId):null;return `<article class="review-card card"><div><span class="eyebrow">${esc(item.reason||'FLAGGED')} · ${esc(exam?.title||'Paper unavailable')}</span><h3>${esc(row?.question.prompt||'Question text unavailable')}</h3><p class="muted">${esc(row?.section.skill||item.skill||'Question')} · ${item.misses||1} review ${item.misses===1?'item':'attempts'}</p></div><div class="button-row"><button class="button primary" data-action="review-question" data-exam="${esc(item.examId)}" data-id="${esc(item.questionId)}">Retry</button><button class="button soft" data-action="resolve-review" data-id="${esc(item.id)}">Mark resolved</button></div></article>`}).join('')}</div>`:empty('Nothing waiting for review','Flag an uncertain answer or submit a practice attempt with mistakes to build this queue.')}`;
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
  if (page==='writing' && activeWritingId) await flushWriting().catch(()=>{});
  if (page==='speaking' && activeSpeakingId) await saveSpeakingTask().catch(()=>{});
  if (page==='practice' && activeAttempt?.status==='in-progress') db.put('sessions',activeAttempt).catch(()=>{});
  if (activeAttempt?.status==='completed' && target!=='results') { activeAttempt=null; db.remove('sessions','active-attempt').catch(()=>{}); }
  page=target; activeWritingId=null; activeSpeakingId=null; document.body.classList.remove('focus-mode'); render(); window.scrollTo(0,0);
}
function bindGlobal() {
  if (globalBound) return; globalBound=true;
  document.addEventListener('click', onClick);
  document.addEventListener('change', onChange);
  document.addEventListener('input', onInput);
  document.addEventListener('submit', onSubmit);
  document.addEventListener('dragover', event=>{ if (event.target.closest('#drop-zone')) event.preventDefault(); });
  document.addEventListener('drop', event=>{ const zone=event.target.closest('#drop-zone'); if (!zone) return; event.preventDefault(); const file=event.dataTransfer.files?.[0]; if (file) processImport(file); });
  window.addEventListener('beforeunload',()=>{ if (activeAttempt?.status==='in-progress') db.put('sessions',activeAttempt).catch(()=>{}); if (mediaStream) mediaStream.getTracks().forEach(track=>track.stop()); for (const url of recordingUrls.values()) URL.revokeObjectURL(url); });
}

async function onClick(event) {
  const el=event.target.closest('[data-action]'); if (!el) return; event.preventDefault();
  const action=el.dataset.action; const id=el.dataset.id;
  try {
    if (action==='navigate') return navigate(el.dataset.page);
    if (action==='theme') { await saveSetting('theme',settings.theme==='dark'?'light':'dark'); applyPreferences(); render(); return; }
    if (action==='load-sample') return loadSample();
    if (action==='clear-import') { pendingImport=null; return render(); }
    if (action==='confirm-import') return confirmImport();
    if (action==='download-schema') return download(textFile(await (await fetch('/schema/exam.schema.json')).text()),'hsg-exam-schema.json');
    if (action==='download-doc') { const file=el.dataset.file; return download(textFile(await (await fetch(`/${file}`)).text(),'text/markdown'),file); }
    if (action==='favorite-exam') { const exam=exams.find(e=>e.id===id); if (exam) { exam.favorite=!exam.favorite; await db.put('exams',exam); render(); } return; }
    if (action==='start-exam') return startExam(id);
    if (action==='start-task') return startTask(el.dataset.exam,el.dataset.task);
    if (action==='resume-attempt') { page='practice'; return render(); }
    if (action==='submit-attempt') return submitAttempt();
    if (action==='timer-toggle') return togglePracticeTimer();
    if (action==='timer-reset') return resetPracticeTimer();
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
    if (action==='download-exam-json') { $('#arena-dialog')?.close(); return downloadExamJson(id); }
    if (action==='download-exam-pack') { $('#arena-dialog')?.close(); return downloadExamPack(id); }
    if (action==='builder-start') return startBuilderSession();
    if (action==='builder-select-visible') { $$('.builder-question:not([hidden]) .builder-check').forEach(input=>input.checked=true); updateBuilderCount(); return; }
    if (action==='builder-clear') { $$('.builder-check').forEach(input=>input.checked=false); updateBuilderCount(); return; }
    if (action==='builder-save') return saveBuilderPreset();
    if (action==='review-all') return startReviewDrill();
    if (action==='resolve-review') { const item=reviewItems.find(r=>r.id===id); if(item){item.resolved=true;await db.put('review',item);render();}return; }
    if (action==='review-question') return startReviewQuestion(el.dataset.exam,id);
    if (action==='save-manual-mark') return saveManualMark(Number(el.dataset.index));
    if (action==='retry-attempt') { if (activeAttempt) return startAttemptFromRows(activeAttempt.title,activeAttempt.questionRows||flattenAttemptQuestions(),activeAttempt.skill,activeAttempt.mode,activeAttempt.timer?.durationSec||0,activeAttempt.examId); }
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
  if (target.id==='package-file' && target.files[0]) return processImport(target.files[0]);
  if (target.id==='backup-file' && target.files[0]) return restoreFullBackup(target.files[0]);
  if (target.id==='writing-import-file' && target.files[0]) return importWritingWorkspace(target.files[0]);
  if (target.matches('.builder-check')) return updateBuilderCount();
  if (target.id==='library-search'||target.id==='library-skill'||target.id==='library-status'||target.id==='library-sort') return filterLibrary();
  if (target.id==='builder-skill'||target.id==='builder-mode'||target.id==='builder-duration'||target.id==='builder-name') return;
  if (target.id==='speaking-question-select' && activeSpeakingId) { const task=await getSpeakingTask(activeSpeakingId); task.activeQuestion=Number(target.value); await db.put('sessions',task); return render(); }
  if (target.id==='analytics-paper') { await saveSetting('analyticsExamId',target.value);return render(); }
  if (target.matches('[data-answer-question]')) return updatePracticeAnswer(target);
  if (target.matches('[data-rubric]')) { const draft=await currentDraft(); if(draft){draft.rubric={...(draft.rubric||{}),[target.dataset.rubric]:target.value};await queueDraftSave(draft);}return; }
  if (target.matches('[data-speaking-rubric]')) { const task=await getSpeakingTask(activeSpeakingId); if(task){task.rubric={...(task.rubric||{}),[target.dataset.speakingRubric]:target.value};await db.put('sessions',task);}return; }
  if (target.id==='writing-done') { const draft=await currentDraft(); if(draft){const wasComplete=draft.status==='complete';draft.status=target.checked?'complete':'open';await queueDraftSave(draft);const task=await db.get('sessions',draft.taskId);if(task){task.status=draft.status;await db.put('sessions',task);if(target.checked&&!wasComplete)await recordSkillActivity('writing',task.id,task.title,0,task.examId,'writing');}toast(target.checked?'Task marked complete.':'Task reopened.');}return; }
  if (target.id==='writing-minutes') { const draft=await currentDraft();if(draft){const seconds=Math.max(60,Math.min(36000,Number(target.value||35)*60));draft.timer={durationSec:seconds,remainingSec:seconds,running:false,lastTick:null};await db.put('drafts',draft);const clock=$('#writing-clock');if(clock)clock.textContent=timeLabel(seconds);}return; }
  if (target.id==='draft-font') { $('#draft-answer').style.fontSize=`${target.value}px`;return; }
  if (target.id==='setting-theme') { await saveSetting('theme',target.value);applyPreferences();return; }
  if (target.id==='setting-font') { await saveSetting('fontScale',Number(target.value));applyPreferences();return; }
  if (target.id==='setting-name') { await saveSetting('name',target.value.trim());return; }
  if (target.id==='setting-goal') { await saveSetting('dailyGoalMinutes',Math.max(5,Number(target.value)||15));return; }
  if (target.id==='setting-autosubmit') { await saveSetting('autoSubmit',target.checked);return; }
  if (target.id==='setting-audio-replays') { await saveSetting('audioReplayLimit',Math.max(1,Math.min(10,Number(target.value)||1)));return; }
}

function onInput(event) {
  const t=event.target;
  if (t.id==='library-search'||t.id==='library-skill'||t.id==='library-status'||t.id==='library-sort') return filterLibrary();
  if (t.id==='builder-search') { const q=t.value.trim().toLowerCase(); $$('.builder-question').forEach(row=>row.hidden=q&&!row.dataset.search.includes(q));return; }
  if (t.matches('[data-answer-question]')) { updatePracticeAnswer(t); return; }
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
async function loadSample() {
  try { const response=await fetch(samplePath); if(!response.ok) throw new Error('Sample package is missing.'); const manifest=await response.json(); pendingImport={manifest,assets:new Map(),validation:validateExam(manifest),fileName:'demo-exam.json'}; await render(); }
  catch(error){toast(error.message,'error');}
}
async function confirmImport() {
  if (!pendingImport?.validation?.ok) return;
  const exam=asExam(pendingImport.manifest); const existing=exams.find(e=>e.id===exam.id);
  if (existing && !confirm(`Replace “${existing.title}” with the newly validated package? Existing attempt history will remain.`)) return;
  const packageAssets=[...pendingImport.assets].map(([path,bytes])=>({path,blob:bytes instanceof Blob?bytes:new Blob([bytes]),size:bytes.size??bytes.byteLength??0}));
  const record={...exam,importedAt:existing?.importedAt||Date.now(),updatedAt:Date.now(),packageType:pendingImport.manifest.packageType,schemaVersion:pendingImport.manifest.schemaVersion,packageAssets,transcriptionNotes:pendingImport.manifest.transcriptionNotes||[]};
  await db.put('exams',record); exams=await db.all('exams'); pendingImport=null; page='library'; await render(); toast(`Imported “${record.title}” with ${countQuestions(record)} questions.`);
}
async function filterLibrary() {
  const q=($('#library-search')?.value||'').toLowerCase().trim(); const skill=$('#library-skill')?.value||''; const status=$('#library-status')?.value||''; const sort=$('#library-sort')?.value||'year';
  let list=exams.filter(e=>{const questionText=allExamQuestions(e).map(r=>`${r.task.title} ${r.task.instructions||''} ${r.question.prompt}`).join(' ');const searchable=[e.title,e.year,e.source,e.examinationType,e.tags?.join(' '),e.notes,questionText].join(' ').toLowerCase();const hasSkill=!skill||(e.sections||[]).some(s=>s.skill===skill);const done=attempts.some(a=>a.examId===e.id&&a.kind==='exam'&&a.status==='completed');return (!q||searchable.includes(q))&&hasSkill&&(!status||(status==='completed'?done:!done));});
  if(sort==='title') list.sort((a,b)=>a.title.localeCompare(b.title)); else if(sort==='imported') list.sort((a,b)=>(b.importedAt||0)-(a.importedAt||0)); else if(sort==='performance') list.sort((a,b)=>bestResult(b.id)-bestResult(a.id)); else list.sort((a,b)=>Number(b.year||0)-Number(a.year||0));
  $('#library-results').innerHTML=list.length?`<div class="exam-grid">${list.map(examCard).join('')}</div>`:empty('No matching papers','Try another search term or filter.');
}
function bestResult(examId) { return Math.max(0,...attempts.filter(a=>a.examId===examId&&a.percent!==undefined).map(a=>a.percent)); }
function showExamDetails(id) {
  const exam=exams.find(e=>e.id===id); if(!exam)return;
  const prior=attempts.filter(a=>a.examId===id).sort((a,b)=>(b.finishedAt||b.startedAt)-(a.finishedAt||a.startedAt));
  const questions=allExamQuestions(exam);
  showDialog(`<span class="eyebrow">EXAMINATION DETAILS</span><h2>${esc(exam.title)}</h2><p>${esc(exam.examinationType||'')}${exam.year?` · ${esc(exam.year)}`:''}${exam.source?` · ${esc(exam.source)}`:''}</p><div class="preview-metrics"><div><b>${countQuestions(exam)}</b><span>questions</span></div><div><b>${exam.sections?.length||0}</b><span>sections</span></div><div><b>${exam.totalDurationMinutes??'—'}</b><span>minutes</span></div><div><b>${exam.totalMarks??'—'}</b><span>marks</span></div></div><h3>Sections</h3><div class="dialog-sections">${(exam.sections||[]).map(s=>`<div><b>${esc(s.title)}</b><span>${esc(s.skill||'')} · ${s.tasks?.length||0} tasks · ${(s.tasks||[]).reduce((n,t)=>n+t.questions.length,0)} questions</span><button class="button soft" data-action="start-section" data-exam="${esc(id)}" data-section="${esc(s.id)}">Start section</button></div>`).join('')}</div><details class="dialog-question-edit"><summary>Edit question wording or answer keys</summary>${questions.map(row=>`<div><span><b>${esc(row.task.title)} · ${esc(row.question.number??row.question.id)}</b><small>${esc(row.question.prompt)}</small></span><button class="button text-button" data-action="edit-question" data-exam="${esc(id)}" data-id="${esc(row.question.id)}">Edit</button></div>`).join('')}</details><h3>Previous attempts</h3>${prior.length?prior.map(a=>`<p class="dialog-attempt">${dateLabel(a.finishedAt||a.startedAt)} <b>${a.percent===undefined?'Unscored':`${Math.round(a.percent)}%`}</b></p>`).join(''):'<p class="muted">No attempts recorded.</p>'}<div class="button-row end-row"><button class="button danger-outline" data-action="delete-exam" data-id="${esc(id)}">Delete paper</button><button class="button primary" data-action="start-exam" data-id="${esc(id)}">Start full paper</button></div>`);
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
  showDialog(`<span class="eyebrow">EXPORT PAPER</span><h2>${esc(exam.title)}</h2><p>Choose an examination content export. User progress remains separate.</p><div class="button-column"><button class="button primary" data-action="download-exam-json" data-id="${esc(id)}">Download JSON</button><button class="button soft" data-action="download-exam-pack" data-id="${esc(id)}">Download HSG Pack</button></div>`);
}
function stripExamStorage(exam) { const {packageAssets,importedAt,updatedAt,favorite,...data}=exam; return data; }
async function downloadExamJson(id) { const exam=exams.find(e=>e.id===id);if(!exam)return;download(textFile(JSON.stringify(makePackage(stripExamStorage(exam)),null,2)) ,`${safeName(exam.title)}.json`); }
async function downloadExamPack(id) {
  const exam=exams.find(e=>e.id===id);if(!exam)return;
  const files=[['manifest.json',JSON.stringify(makePackage(stripExamStorage(exam),(exam.packageAssets||[]).map(a=>({path:a.path,mimeType:a.blob?.type||'application/octet-stream'}))),null,2)]];
  for(const asset of exam.packageAssets||[])files.push([asset.path,new Uint8Array(await asset.blob.arrayBuffer())]);
  download(makeZip(files),`${safeName(exam.title)}.hsgpack`);
}
function safeName(name) { return String(name||'exam').normalize('NFKD').replace(/[^\w.-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,80)||'exam'; }

function startExam(id) {
  const exam=exams.find(e=>e.id===id); if(!exam)return;
  $('#arena-dialog')?.close();
  const rows=allExamQuestions(exam).map(row=>({...row,key:`${row.examId}::${row.question.id}`}));
  if(!rows.length)return toast('This paper has no questions to practise.','error');
  return startAttemptFromRows(exam.title,rows,'mixed','exam',Number(exam.totalDurationMinutes||0)*60,id);
}
function startSection(examId,sectionId) {
  $('#arena-dialog')?.close(); const exam=exams.find(e=>e.id===examId);const section=exam?.sections.find(s=>s.id===sectionId);if(!exam||!section)return;
  const rows=allExamQuestions(exam).filter(row=>row.section.id===sectionId).map(row=>({...row,key:`${row.examId}::${row.question.id}`}));
  return startAttemptFromRows(`${exam.title} · ${section.title}`,rows,section.skill||'mixed','exam',Number(section.durationMinutes||0)*60,examId);
}
function startTask(examId,taskId) {
  const exam=exams.find(e=>e.id===examId);const rows=exam?allExamQuestions(exam).filter(row=>row.task.id===taskId).map(row=>({...row,key:`${row.examId}::${row.question.id}`})):[];
  if(!rows.length)return toast('Task not found.','error');
  return startAttemptFromRows(rows[0].task.title,rows,rows[0].section.skill||'mixed','learning',Number(rows[0].task.durationMinutes||rows[0].section.durationMinutes||0)*60,examId);
}
function startAttemptFromRows(title,rows,skill='mixed',mode='learning',durationSec=0,examId=rows[0]?.examId) {
  if(!rows.length)return toast('Select at least one question.','error');
  if(activeAttempt?.status==='in-progress'&&!confirm('Replace the current in-progress session? Its current answers have been saved.'))return;
  const duration=Math.max(0,Number(durationSec)||0);
  activeAttempt={id:uid('attempt'),key:'active-attempt',title,examId,examIds:[...new Set(rows.map(r=>r.examId))],questionRows:rows,questionIds:rows.map(r=>r.question.id),skill,mode,status:'in-progress',startedAt:Date.now(),answers:{},flagged:[],timer:{durationSec:duration,remainingSec:duration,running:false,lastTick:null}};
  page='practice'; db.put('sessions',{...activeAttempt,id:'active-attempt'}).then(()=>render()).catch(error=>toast(error.message,'error'));
}
function startBuilderSession() {
  const selected=$$('.builder-check:checked'); if(!selected.length)return toast('Select one or more questions first.','error');
  const idsByExam=new Map(); for(const input of selected){const list=idsByExam.get(input.dataset.exam)||[];list.push(input.value);idsByExam.set(input.dataset.exam,list);}
  const rows=[]; for(const [examId,ids] of idsByExam){const exam=exams.find(e=>e.id===examId);if(exam)for(const row of allExamQuestions(exam).filter(r=>ids.includes(r.question.id)))rows.push({...row,key:`${row.examId}::${row.question.id}`});}
  const name=$('#builder-name')?.value.trim()||'Custom practice';const skill=$('#builder-skill')?.value||'mixed';const mode=$('#builder-mode')?.value||'learning';const minutes=Math.max(0,Number($('#builder-duration')?.value)||0);
  return startAttemptFromRows(name,rows,skill,mode,minutes*60,rows[0]?.examId);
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
  return startAttemptFromRows(`Review · ${row.task.title}`,[{...row,key:`${exam.id}::${row.question.id}`}],row.section.skill||'mixed','learning',0,exam.id);
}
async function startReviewDrill() {
  const open=reviewItems.filter(r=>!r.resolved); if(!open.length)return toast('There are no open review items.');
  const byExam=new Map();for(const item of open){const list=byExam.get(item.examId)||[];list.push(item.questionId);byExam.set(item.examId,list);}
  const rows=[];for(const [examId,ids] of byExam){const exam=exams.find(e=>e.id===examId);if(exam)for(const row of allExamQuestions(exam).filter(r=>ids.some(id=>id===r.question.id||id===`${r.examId}::${r.question.id}`)))rows.push({...row,key:`${examId}::${row.question.id}`});}
  return startAttemptFromRows('Review queue drill',rows,'mixed','learning',0,rows[0]?.examId);
}
async function persistActive() { await db.put('sessions',{...activeAttempt,id:'active-attempt'}); }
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
  const key=target.dataset.answerQuestion; if(!key)return;
  let value;
  if(target.type==='radio') value=target.value;
  else if(target.type==='checkbox') value=$$(`[data-answer-question="${CSS.escape(key)}"]:checked`).map(input=>input.value);
  else if(target.dataset.matchIndex!==undefined||target.dataset.blankIndex!==undefined) {
    const attr=target.dataset.matchIndex!==undefined?'matchIndex':'blankIndex';const index=Number(target.dataset[attr]);const siblings=$$(`[data-answer-question="${CSS.escape(key)}"][data-${attr}]`);value=Array(Math.max(...siblings.map(el=>Number(el.dataset[attr])))+1).fill('');siblings.forEach(el=>value[Number(el.dataset[attr])]=el.value);
  } else value=target.value;
  if (Array.isArray(value)&&value.every(v=>v==='')) delete activeAttempt.answers[key]; else if(value==='') delete activeAttempt.answers[key]; else activeAttempt.answers[key]=value;
  const article=target.closest('.question-card'); article?.querySelectorAll('.answer-option').forEach(label=>label.classList.toggle('selected',!!label.querySelector('input:checked')));
  const counter=$('#answered-count');if(counter)counter.textContent=Object.keys(activeAttempt.answers).length;
  const mapButton=$$('[data-action="jump-question"]').find(button=>button.dataset.id===key);mapButton?.classList.toggle('answered',Object.hasOwn(activeAttempt.answers,key));
  const mapSummary=$('.question-map summary');if(mapSummary)mapSummary.textContent=`Question map · ${Object.keys(activeAttempt.answers).length} of ${flattenAttemptQuestions().length} answered`;
  clearTimeout(saveAnswerTimer);saveAnswerTimer=setTimeout(()=>persistActive().catch(error=>toast(error.message,'error')),250);
}
async function toggleFlag(key) {
  if(!activeAttempt)return;const flags=new Set(activeAttempt.flagged||[]);if(flags.has(key))flags.delete(key);else flags.add(key);activeAttempt.flagged=[...flags];await persistActive();
  const row=flattenAttemptQuestions().find(r=>(r.key||`${r.examId}::${r.question.id}`)===key);if(row){const item=await upsertReview(row,'flagged');if(item)await db.put('review',item);reviewItems=await db.all('review');}
  render();
}
function startPracticeTicker() {
  clearInterval(practiceTimer);if(!activeAttempt||activeAttempt.status!=='in-progress')return;
  practiceTimer=setInterval(async()=>{
    const timer=activeAttempt?.timer;if(!timer?.running)return;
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
async function submitAttempt() {
  if(!activeAttempt||activeAttempt.status!=='in-progress')return;
  const rows=flattenAttemptQuestions();const gradeInput=rows.map(row=>({...row.question,id:row.key||`${row.examId}::${row.question.id}`}));
  const graded=gradeAttempt(gradeInput,activeAttempt.answers||{});const gradeRows=graded.rows.map((result,index)=>({...result,examId:rows[index].examId,skill:rows[index].section.skill,sourceQuestionId:rows[index].question.id,key:rows[index].key||`${rows[index].examId}::${rows[index].question.id}`}));
  const durationSeconds=Math.max(0,Math.round((Date.now()-activeAttempt.startedAt)/1000));const scorePercent=graded.max?100*graded.earned/graded.max:undefined;
  const day=new Date().toISOString().slice(0,10);const signature=[...new Set(gradeRows.map(r=>r.key))].sort().join('|');
  const repeated=attempts.some(a=>a.signature===signature&&new Date(a.finishedAt||0).toISOString().slice(0,10)===day);
  const attempt={...activeAttempt,id:activeAttempt.id,status:'completed',finishedAt:Date.now(),durationSeconds,results:{rows:gradeRows,earned:graded.earned,max:graded.max,unscored:graded.unscored},percent:scorePercent,signature};
  attempt.xpEarned=repeated?0:xpForAttempt({kind:attempt.mode==='exam'?'exam':'practice',durationSeconds,review:attempt.title.toLowerCase().includes('review')});
  await db.put('attempts',attempt);for(const result of gradeRows){if(result.status==='incorrect'||result.status==='unanswered'){const sourceRow=rows.find(row=>(row.key||`${row.examId}::${row.question.id}`)===result.key);const item=await upsertReview(sourceRow,result.status);if(item)await db.put('review',item);}}
  const xp=Number(settings.xp||0)+attempt.xpEarned;await saveSetting('xp',xp);attempts=await db.all('attempts');reviewItems=await db.all('review');activeAttempt=attempt;await db.put('sessions',{...activeAttempt,id:'active-attempt'});clearInterval(practiceTimer);page='results';await render();toast(attempt.xpEarned?`Session complete · +${attempt.xpEarned} XP`:'Session complete · no repeat XP awarded today.');
}
async function saveManualMark(index) {
  const row=activeAttempt?.results?.rows?.[index];const input=$(`#manual-mark-${index}`);if(!row||!input)return;
  const score=Number(input.value);if(input.value===''||!Number.isFinite(score)||score<0||score>row.max)return toast(`Enter a mark from 0 to ${row.max}.`,'error');
  if(row.earned===null){activeAttempt.results.unscored=Math.max(0,activeAttempt.results.unscored-1);activeAttempt.results.max+=row.max;activeAttempt.results.earned+=score;}else activeAttempt.results.earned+=score-row.earned;
  row.earned=score;row.status='manual';row.manuallyScored=true;activeAttempt.percent=activeAttempt.results.max?100*activeAttempt.results.earned/activeAttempt.results.max:undefined;
  await db.put('attempts',activeAttempt);attempts=await db.all('attempts');render();toast('Manual mark saved to this attempt.');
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
  const signature=`${signaturePrefix}:${sourceId}`;const today=new Date().toISOString().slice(0,10);const repeated=attempts.some(a=>a.signature===signature&&new Date(a.finishedAt||0).toISOString().slice(0,10)===today);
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
  const [allExams,allAttempts,allDrafts,allRecordings,allSessions,allSettings,allReview]=await Promise.all(['exams','attempts','drafts','recordings','sessions','settings','review'].map(name=>db.all(name)));
  const backup={format:'hsg-english-arena-backup',version:1,createdAt:Date.now(),stores:{
    exams:await Promise.all(allExams.map(async exam=>({...stripExamStorage(exam),packageAssets:await Promise.all((exam.packageAssets||[]).map(async asset=>({path:asset.path,type:asset.blob?.type||'application/octet-stream',data:bytesToBase64(new Uint8Array(await asset.blob.arrayBuffer()))})))}))),
    attempts:allAttempts,drafts:allDrafts,recordings:await Promise.all(allRecordings.map(async recording=>({...recording,blobData:bytesToBase64(new Uint8Array(await recording.blob.arrayBuffer())),blobType:recording.blob.type}))),sessions:allSessions,settings:allSettings,review:allReview
  }};
  download(textFile(JSON.stringify(backup)),`hsg-english-arena-backup-${new Date().toISOString().slice(0,10)}.json`);toast('Complete backup exported.');
}
async function restoreFullBackup(file) {
  try {
    const backup=JSON.parse(await file.text());if(backup.format!=='hsg-english-arena-backup'||backup.version!==1||!backup.stores)throw new Error('This is not a supported Arena backup.');
    const names=['exams','attempts','drafts','recordings','sessions','settings','review'];for(const name of names)if(!Array.isArray(backup.stores[name]))throw new Error(`Backup is missing the ${name} collection.`);
    const restored={...backup.stores};restored.exams=restored.exams.map(exam=>{const packageAssets=(exam.packageAssets||[]).map(asset=>({path:asset.path,blob:new Blob([base64ToBytes(asset.data)],{type:asset.type}),size:base64ToBytes(asset.data).length}));const clean={...exam,packageAssets};const check=validateExam({schemaVersion:clean.schemaVersion,packageType:clean.packageType,exam:stripExamStorage(clean)});if(!check.ok)throw new Error(`Backup examination “${exam.title}” is invalid: ${check.errors[0].message}`);return clean;});
    restored.recordings=restored.recordings.map(recording=>{const blob=new Blob([base64ToBytes(recording.blobData)],{type:recording.blobType||recording.mimeType});const {blobData,blobType,...rest}=recording;return {...rest,blob};});
    if(!confirm(`Restore this backup? It will replace current Arena records with ${restored.exams.length} exams, ${restored.drafts.length} drafts, and ${restored.recordings.length} recordings.`))return;
    await db.replaceMany(restored);[exams,attempts,drafts,recordings,reviewItems]=await Promise.all(['exams','attempts','drafts','recordings','review'].map(name=>db.all(name)));const active=await db.get('sessions','active-attempt');activeAttempt=active||null;const saved=await db.all('settings');settings={theme:'light',fontScale:1,dailyGoalMinutes:15,autoSubmit:false};for(const item of saved)settings[item.key]=item.value;pendingImport=null;page='dashboard';await render();toast('Backup restored successfully.');
  } catch(error) { toast(error.message||'Could not restore backup.','error'); }
}
async function exportFullLibrary() {
  if(!exams.length)return toast('The exam library is empty.');
  const files=[['library-index.json',JSON.stringify({format:'hsg-exam-library-export',schemaVersion:'1.0.0',exams:exams.map(e=>({id:e.id,title:e.title,year:e.year,path:`papers/${safeName(e.id)}.hsgpack`}))},null,2)]];
  for(const exam of exams){const packFiles=[['manifest.json',JSON.stringify(makePackage(stripExamStorage(exam),(exam.packageAssets||[]).map(a=>({path:a.path,mimeType:a.blob?.type||'application/octet-stream'}))),null,2)]];for(const asset of exam.packageAssets||[])packFiles.push([asset.path,new Uint8Array(await asset.blob.arrayBuffer())]);const pack=makeZip(packFiles);files.push([`papers/${safeName(exam.id)}.hsgpack`,new Uint8Array(await pack.arrayBuffer())]);}
  download(makeZip(files),`hsg-exam-library-${new Date().toISOString().slice(0,10)}.zip`);
}
async function exportProgress() {
  const payload={format:'hsg-arena-progress',version:1,exportedAt:Date.now(),attempts,review:reviewItems,settings};download(textFile(JSON.stringify(payload,null,2)),`hsg-progress-${new Date().toISOString().slice(0,10)}.json`);
}
async function deleteAllData() {
  if(!confirm('Erase all Arena data from this browser, including exams, progress, writing drafts, settings, and recordings? This cannot be undone.'))return;
  if(!confirm('Confirm permanent removal of all local Arena data.'))return;
  await db.replaceMany({exams:[],attempts:[],drafts:[],recordings:[],sessions:[],settings:[],review:[]});exams=[];attempts=[];drafts=[];recordings=[];reviewItems=[];settings={theme:'light',fontScale:1,dailyGoalMinutes:15,autoSubmit:false};activeAttempt=null;activeWritingId=null;activeSpeakingId=null;
  for(const url of recordingUrls.values())URL.revokeObjectURL(url);recordingUrls.clear();applyPreferences();page='dashboard';render();toast('Arena data erased.');
}

async function settingsView() {
  const estimate=await db.storageEstimate(); const used=estimate?.usage||0; const quota=estimate?.quota||0;
  return `<div class="page-intro"><div><p class="eyebrow">LOCAL DATA AND PREFERENCES</p><h2>Settings & backup</h2><p class="muted">Manage appearance, storage, and full restore points for this browser.</p></div></div>
    <div class="settings-grid"><section class="card settings-card"><h3>Appearance</h3><label class="settings-line">Display name<input id="setting-name" maxlength="50" value="${esc(settings.name||'')}"></label><label class="settings-line">Theme<select id="setting-theme"><option value="light" ${settings.theme==='light'?'selected':''}>Light</option><option value="dark" ${settings.theme==='dark'?'selected':''}>Dark</option></select></label><label class="settings-line">Interface text size<select id="setting-font"><option value="0.92" ${Number(settings.fontScale)===.92?'selected':''}>Compact</option><option value="1" ${!settings.fontScale||Number(settings.fontScale)===1?'selected':''}>Standard</option><option value="1.08" ${Number(settings.fontScale)===1.08?'selected':''}>Large</option></select></label><label class="settings-line">Daily practice goal (minutes)<input id="setting-goal" type="number" min="5" max="120" value="${settings.dailyGoalMinutes||15}"></label><label class="settings-line">Mock listening plays per segment<input id="setting-audio-replays" type="number" min="1" max="10" value="${Math.max(1,Number(settings.audioReplayLimit)||1)}"></label><label class="checkline"><input type="checkbox" id="setting-autosubmit" ${settings.autoSubmit?'checked':''}> Auto-submit when a timed practice session expires</label></section>
    <section class="card settings-card"><h3>Storage overview</h3><div class="storage-gauge"><strong>${formatBytes(used)}</strong><span>estimated browser storage used</span></div><div class="progress-track"><i style="width:${quota?Math.min(100,used/quota*100):0}%"></i></div><div class="summary-stat"><span>Imported exams</span><b>${exams.length}</b></div><div class="summary-stat"><span>Writing drafts</span><b>${drafts.filter(d=>d.kind==='writing').length}</b></div><div class="summary-stat"><span>Speaking recordings</span><b>${recordings.length} · ${formatBytes(recordings.reduce((n,r)=>n+(r.blob?.size||0),0))}</b></div><p class="muted small">Storage usage is provided by your browser and may be approximate.</p></section>
    <section class="card settings-card"><h3>Backup and restore</h3><p class="muted">A complete backup includes examination data, progress, drafts, settings, review items, and recordings. Exam exports remain separate.</p><div class="button-column"><button class="button primary" data-action="backup-all">Download complete backup</button><label class="button soft file-button">Restore complete backup<input id="backup-file" type="file" accept=".json,application/json"></label><button class="button soft" data-action="export-library">Export full exam library</button><button class="button soft" data-action="export-progress">Export progress only</button></div><div class="notice">Keep an extra copy of your backup outside this browser profile. Clearing browser site data can remove local Arena data.</div></section>
    <section class="card settings-card"><h3>Data management</h3><div class="button-column"><button class="button soft" data-action="delete-recordings-all">Delete all recordings</button><button class="button danger-outline" data-action="delete-all-data">Erase all Arena data</button></div><p class="muted small">Deletion requires confirmation. Export a backup first if you want to keep a copy.</p></section></div>`;
}
