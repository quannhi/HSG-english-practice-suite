export const SCHEMA_VERSION = '1.0.0';
const SKILLS = new Set(['reading', 'listening', 'lexico-grammar', 'writing', 'speaking', 'mixed', 'other']);
const QUESTION_TYPES = new Set(['single-choice','multiple-select','true-false-not-given','matching','paragraph-matching','matching-headings','gap-fill','multiple-gap-fill','open-cloze','word-formation','sentence-transformation','error-correction','sentence-completion','summary-completion','short-answer','ordering','custom']);

export function validateExam(input) {
  const errors = [];
  const issue = (path, message) => errors.push({ path, message });
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, errors: [{ path: '$', message: 'Package must be a JSON object.' }], warnings: [] };
  if (String(input.schemaVersion) !== SCHEMA_VERSION) issue('schemaVersion', `Unsupported schema version “${input.schemaVersion ?? 'missing'}”. This build supports ${SCHEMA_VERSION}.`);
  if (!['hsg-exam', 'hsg-exam-package'].includes(input.packageType)) issue('packageType', 'Expected packageType “hsg-exam”.');
  const exam = input.exam || input.examination;
  if (!exam || typeof exam !== 'object') issue('exam', 'Exam metadata is required.');
  else {
    for (const key of ['id','title','year','examinationType']) if (exam[key] === undefined || exam[key] === '') issue(`exam.${key}`, `${key} is required.`);
    if (exam.totalDurationMinutes !== undefined && (!Number.isFinite(exam.totalDurationMinutes) || exam.totalDurationMinutes < 0)) issue('exam.totalDurationMinutes', 'Duration must be a non-negative number of minutes.');
    if (exam.totalMarks !== undefined && (!Number.isFinite(exam.totalMarks) || exam.totalMarks < 0)) issue('exam.totalMarks', 'Total marks must be a non-negative number.');
  }
  const sections = exam?.sections;
  if (!Array.isArray(sections) || sections.length === 0) issue('exam.sections', 'Add at least one section.');
  const ids = new Map(); const addId = (id, path) => { if (!id) issue(`${path}.id`, 'A stable id is required.'); else if (ids.has(id)) issue(`${path}.id`, `Duplicate id “${id}” (also used at ${ids.get(id)}).`); else ids.set(id, path); };
  const questionIds = new Set();
  for (const [si, section] of (sections || []).entries()) {
    const sp = `exam.sections[${si}]`; addId(section.id, sp);
    if (!section.title) issue(`${sp}.title`, 'Section title is required.');
    if (section.skill && !SKILLS.has(section.skill)) issue(`${sp}.skill`, `Unknown skill “${section.skill}”.`);
    if (!Array.isArray(section.tasks)) { issue(`${sp}.tasks`, 'Tasks must be an array.'); continue; }
    for (const [ti, task] of section.tasks.entries()) {
      const tp = `${sp}.tasks[${ti}]`; addId(task.id, tp);
      if (!task.title) issue(`${tp}.title`, 'Task title is required.');
      if (!Array.isArray(task.questions)) issue(`${tp}.questions`, 'Questions must be an array.');
      for (const [qi, question] of (task.questions || []).entries()) {
        const qp = `${tp}.questions[${qi}]`; addId(question.id, qp); questionIds.add(question.id);
        if (!question.type || !QUESTION_TYPES.has(question.type)) issue(`${qp}.type`, `Use a supported question type or “custom” (received ${question.type ?? 'missing'}).`);
        if (typeof question.prompt !== 'string' || !question.prompt.trim()) issue(`${qp}.prompt`, 'Question prompt must be non-empty text.');
        if (question.marks !== undefined && (!Number.isFinite(question.marks) || question.marks < 0)) issue(`${qp}.marks`, 'Marks must be a non-negative number.');
        if (!question.marking || !['exact','normalized','partial','manual','unavailable'].includes(question.marking.method)) issue(`${qp}.marking.method`, 'Every question must declare exact, normalized, partial, manual or unavailable marking.');
        if (question.marking?.method === 'exact' || question.marking?.method === 'normalized' || question.marking?.method === 'partial') {
          if (!Array.isArray(question.acceptedAnswers) || question.acceptedAnswers.length === 0) issue(`${qp}.acceptedAnswers`, 'Automatic marking needs one or more accepted answers.');
        }
        if (question.options !== undefined && !Array.isArray(question.options)) issue(`${qp}.options`, 'Options must be an array.');
      }
    }
  }
  const warnings = collectWarnings(input);
  return { ok: errors.length === 0, errors, warnings, questionCount: questionIds.size, sectionCount: sections?.length || 0 };
}

export function collectWarnings(pkg, assetPaths = null) {
  const warnings = [];
  const exam = pkg?.exam || pkg?.examination;
  for (const [si, section] of (exam?.sections || []).entries()) {
    for (const [ti, task] of (section.tasks || []).entries()) {
      const location = `Section ${si + 1} / ${task.title || `Task ${ti + 1}`}`;
      for (const media of [...(task.audio || []), ...(task.images || []), ...(task.assets || [])]) {
        const path = typeof media === 'string' ? media : media?.path;
        if (path && (!assetPaths || !assetPaths.has(path))) warnings.push({ path: location, message: `Missing media file: ${path}` });
      }
      for (const [qi, q] of (task.questions || []).entries()) {
        const loc = `${location} / Question ${q.number ?? qi + 1}`;
        if (q.marking?.method === 'unavailable' || q.answerStatus === 'unavailable') warnings.push({ path: loc, message: 'Answer key unavailable; this response will not be scored automatically.' });
        else if (q.marking?.method === 'manual') warnings.push({ path: loc, message: 'This question requires manual marking.' });
        if (q.verification?.status && q.verification.status !== 'verified') warnings.push({ path: loc, message: `Transcription status: ${q.verification.status}${q.verification.note ? ` — ${q.verification.note}` : ''}` });
      }
    }
  }
  for (const [index, note] of (pkg?.transcriptionNotes || []).entries()) warnings.push({ path: note.questionId || `Transcription note ${index + 1}${note.page ? ` · page ${note.page}` : ''}`, message: note.note || 'Transcription note supplied.' });
  return warnings;
}

export function countQuestions(exam) {
  return (exam?.sections || []).reduce((sum, section) => sum + (section.tasks || []).reduce((n, task) => n + (task.questions || []).length, 0), 0);
}

const decoder = new TextDecoder();
function findEocd(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) if (view.getUint32(i, true) === 0x06054b50) return i;
  throw new Error('HSG Pack is not a valid ZIP archive (end record missing).');
}
async function inflateRaw(data) {
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot unpack compressed HSG Packs. Use an uncompressed ZIP or a current Chrome/Edge release.');
  try { return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()); }
  catch { throw new Error('Could not decompress one of the HSG Pack files.'); }
}
export async function readZip(file) {
  const bytes = new Uint8Array(await file.arrayBuffer()); const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = findEocd(bytes); const count = view.getUint16(end + 10, true); let cursor = view.getUint32(end + 16, true);
  if (count > 50000) throw new Error('HSG Pack contains an unusually large number of files.');
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    if (view.getUint32(cursor, true) !== 0x02014b50) throw new Error('Invalid ZIP directory entry.');
    const method = view.getUint16(cursor + 10, true); const packedSize = view.getUint32(cursor + 20, true);
    const nameLen = view.getUint16(cursor + 28, true); const extraLen = view.getUint16(cursor + 30, true); const commentLen = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true); const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen)).replaceAll('\\','/');
    cursor += 46 + nameLen + extraLen + commentLen;
    if (name.startsWith('/') || name.split('/').includes('..')) throw new Error(`Unsafe asset path in package: ${name}`);
    if (name.endsWith('/')) continue;
    if (view.getUint32(localOffset, true) !== 0x04034b50) throw new Error(`Invalid local ZIP record for ${name}.`);
    const localNameLen = view.getUint16(localOffset + 26, true); const localExtraLen = view.getUint16(localOffset + 28, true);
    const start = localOffset + 30 + localNameLen + localExtraLen; const packed = bytes.subarray(start, start + packedSize);
    const data = method === 0 ? packed.slice() : method === 8 ? await inflateRaw(packed) : null;
    if (!data) throw new Error(`Unsupported ZIP compression method ${method} for ${name}.`);
    entries.set(name, data);
  }
  return entries;
}

export async function readPackageFile(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith('.json') || file.type.includes('json')) {
    let value; try { value = JSON.parse(await file.text()); } catch (error) { throw new Error(`Malformed JSON: ${error.message}`); }
    const validation = validateExam(value); return { manifest: value, assets: new Map(), validation };
  }
  if (!name.endsWith('.hsgpack') && !name.endsWith('.zip')) throw new Error('Choose a .json or .hsgpack file.');
  const entries = await readZip(file); const manifests = [...entries.keys()].filter(path => path.split('/').at(-1) === 'manifest.json');
  if (manifests.length !== 1) throw new Error(`Expected exactly one manifest.json in the HSG Pack; found ${manifests.length}.`);
  let manifest; try { manifest = JSON.parse(decoder.decode(entries.get(manifests[0]))); } catch (error) { throw new Error(`Invalid manifest.json: ${error.message}`); }
  const base = manifests[0].includes('/') ? manifests[0].slice(0, manifests[0].lastIndexOf('/') + 1) : '';
  const assets = new Map([...entries].filter(([path]) => path !== manifests[0]).map(([path, bytes]) => [path.startsWith(base) ? path.slice(base.length) : path, bytes]));
  const validation = validateExam(manifest); validation.warnings = collectWarnings(manifest, new Set(assets.keys()));
  return { manifest, assets, validation };
}

function crc32(bytes) {
  let crc = -1; for (const byte of bytes) { crc ^= byte; for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); } return (crc ^ -1) >>> 0;
}
export function makeZip(files) {
  const enc = new TextEncoder(); const locals = []; const centrals = []; let offset = 0;
  const u16 = (view, at, val) => view.setUint16(at, val, true); const u32 = (view, at, val) => view.setUint32(at, val, true);
  for (const [name, content] of files) {
    const nameBytes = enc.encode(name); const data = typeof content === 'string' ? enc.encode(content) : content; const crc = crc32(data);
    const local = new Uint8Array(30 + nameBytes.length + data.length); const lv = new DataView(local.buffer);
    u32(lv,0,0x04034b50); u16(lv,4,20); u16(lv,6,0x0800); u16(lv,8,0); u16(lv,10,0); u16(lv,12,0); u32(lv,14,crc); u32(lv,18,data.length); u32(lv,22,data.length); u16(lv,26,nameBytes.length); u16(lv,28,0); local.set(nameBytes,30); local.set(data,30+nameBytes.length); locals.push(local);
    const central = new Uint8Array(46 + nameBytes.length); const cv = new DataView(central.buffer);
    u32(cv,0,0x02014b50); u16(cv,4,20); u16(cv,6,20); u16(cv,8,0x0800); u16(cv,10,0); u32(cv,16,crc); u32(cv,20,data.length); u32(cv,24,data.length); u16(cv,28,nameBytes.length); u16(cv,30,0); u16(cv,32,0); u16(cv,34,0); u16(cv,36,0); u32(cv,38,0); u32(cv,42,offset); central.set(nameBytes,46); centrals.push(central); offset += local.length;
  }
  const centralSize = centrals.reduce((n, item) => n + item.length, 0); const end = new Uint8Array(22); const ev = new DataView(end.buffer);
  u32(ev,0,0x06054b50); u16(ev,8,files.length); u16(ev,10,files.length); u32(ev,12,centralSize); u32(ev,16,offset);
  return new Blob([...locals, ...centrals, end], { type: 'application/zip' });
}

export function asExam(pkg) { return pkg.exam || pkg.examination; }
export function makePackage(exam, assets = []) { return { schemaVersion: SCHEMA_VERSION, packageType: 'hsg-exam', exam, assets: assets.map(asset => ({ path: asset.path, mimeType: asset.mimeType })) }; }
