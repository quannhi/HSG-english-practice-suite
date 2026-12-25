import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validateExam, makeZip, readZip, readPackageFile } from '../src/exam-package.js';
import { gradeQuestion, gradeAttempt } from '../src/score.js';
import { rankFor, xpForAttempt } from '../src/progress.js';

const demo = JSON.parse(await readFile(new URL('../samples/demo-exam.json', import.meta.url), 'utf8'));

test('fictional sample validates and surfaces missing key/media warnings', () => {
  const result = validateExam(demo);
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.equal(result.sectionCount, 4);
  assert.equal(result.questionCount, 7);
  assert.ok(result.warnings.some(w => w.message.includes('Missing media')));
  assert.ok(result.warnings.some(w => w.message.includes('answer key')));
});

test('duplicate stable IDs and missing marking rules are rejected', () => {
  const bad = structuredClone(demo);
  bad.exam.sections[1].id = bad.exam.sections[0].id;
  delete bad.exam.sections[0].tasks[0].questions[0].marking;
  const result = validateExam(bad);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(e => e.message.includes('Duplicate id')));
  assert.ok(result.errors.some(e => e.path.endsWith('.marking.method')));
});

test('unsupported schema versions are rejected with a useful message', () => {
  const result = validateExam({ ...demo, schemaVersion: '9.0.0' });
  assert.equal(result.ok, false);
  assert.match(result.errors[0].message, /supports 1\.0\.0/);
});

test('HSG Pack ZIP writer and reader preserve manifest and assets', async () => {
  const files = [['manifest.json', JSON.stringify(demo)], ['assets/audio/demo-announcement.wav', new Uint8Array([0, 1, 2, 255])]];
  const blob = makeZip(files);
  const entries = await readZip(blob);
  assert.equal(entries.size, 2);
  assert.deepEqual([...entries.get('assets/audio/demo-announcement.wav')], [0, 1, 2, 255]);
  const file = new Blob([blob]); file.name = 'demo.hsgpack';
  const imported = await readPackageFile(file);
  assert.equal(imported.validation.ok, true);
  assert.ok(imported.assets.has('assets/audio/demo-announcement.wav'));
  assert.equal(imported.validation.warnings.some(w => w.message.includes('Missing media')), false);
});

test('fictional HSG Pack sample parses and keeps its missing-media warning', async () => {
  const bytes = await readFile(new URL('../samples/demo-exam.hsgpack', import.meta.url));
  const file = new Blob([bytes]); file.name = 'demo-exam.hsgpack';
  const imported = await readPackageFile(file);
  assert.equal(imported.validation.ok, true);
  assert.ok(imported.validation.warnings.some(w => w.message.includes('Missing media')));
});

test('malformed JSON is rejected by the import path', async () => {
  const file = new Blob(['{ nope']); file.name = 'bad.json';
  await assert.rejects(() => readPackageFile(file), /Malformed JSON/);
});

test('automatic marking supports accepted alternatives and normalization', () => {
  const question = { marks: 2, acceptedAnswers: ['colour', 'color'], marking: { method: 'normalized', normalization: { caseSensitive: false, trim: true } } };
  assert.equal(gradeQuestion(question, ' Color ').status, 'correct');
  assert.equal(gradeQuestion(question, 'shape').status, 'incorrect');
  assert.equal(gradeQuestion(question, '').status, 'unanswered');
});

test('manual and unavailable answer keys remain unscored', () => {
  assert.equal(gradeQuestion({ marks: 3, marking: { method: 'manual' } }, 'response').earned, null);
  assert.equal(gradeQuestion({ marks: 1, marking: { method: 'unavailable' } }, 'response').status, 'unavailable');
  const result = gradeAttempt([{ id: 'a', marks: 1, marking: { method: 'unavailable' } }], { a: 'x' });
  assert.equal(result.max, 0);
  assert.equal(result.unscored, 1);
  const blank = gradeQuestion({ marks: 1, marking: { method: 'unavailable' } }, '');
  assert.equal(blank.status, 'unanswered');
  assert.equal(blank.earned, null);
});

test('partial multi-answer marking and progression are bounded', () => {
  const question = { marks: 2, acceptedAnswers: [['red', 'blue']], marking: { method: 'partial' } };
  assert.equal(gradeQuestion(question, ['red']).earned, 1);
  assert.equal(gradeQuestion(question, ['red', 'blue']).earned, 2);
  assert.equal(rankFor(4500).name, 'Grandmaster');
  assert.equal(xpForAttempt({ kind: 'practice', durationSeconds: 15 }), 0);
  assert.equal(xpForAttempt({ kind: 'exam', durationSeconds: 100 }), 45);
});

import { collectIndexedAnswer, isBlankAnswer } from '../src/answer-state.js';
import { localDateKey, activitySummary } from '../src/progress.js';

test('indexed answer collection handles matching and cloze fields using DOMStringMap keys', () => {
  const fields = [
    { dataset: { blankIndex: '0' }, value: 'despite' },
    { dataset: { blankIndex: '1' }, value: '' },
    { dataset: { blankIndex: '2' }, value: 'whereas' }
  ];
  assert.deepEqual(collectIndexedAnswer(fields, 'blankIndex'), ['despite', '', 'whereas']);
  const matches = [
    { dataset: { matchIndex: '0' }, value: 'heading-c' },
    { dataset: { matchIndex: '1' }, value: 'heading-a' }
  ];
  assert.deepEqual(collectIndexedAnswer(matches, 'matchIndex'), ['heading-c', 'heading-a']);
});

test('indexed answer collection rejects invalid indexes without native Invalid array length errors', () => {
  assert.throws(() => collectIndexedAnswer([{ dataset: { blankIndex: '-1' }, value: 'x' }], 'blankIndex'), /Invalid blankIndex/);
  assert.throws(() => collectIndexedAnswer([{ dataset: { matchIndex: 'not-a-number' }, value: 'x' }], 'matchIndex'), /Invalid matchIndex/);
  assert.throws(() => collectIndexedAnswer([{ dataset: { blankIndex: '10000' }, value: 'x' }], 'blankIndex'), /Invalid blankIndex/);
  assert.deepEqual(collectIndexedAnswer([], 'blankIndex'), []);
});

test('blank array responses are recognised, while partially completed arrays are retained', () => {
  assert.equal(isBlankAnswer(['', null, undefined]), true);
  assert.equal(isBlankAnswer(['', 'answer']), false);
  assert.equal(isBlankAnswer('answer'), false);
});

test('local calendar keys and streaks use local dates rather than UTC date boundaries', () => {
  const late = new Date(2026, 11, 24, 23, 55);
  const early = new Date(2026, 11, 25, 0, 5);
  assert.equal(localDateKey(late), '2026-12-24');
  assert.equal(localDateKey(early), '2026-12-25');
  assert.equal(localDateKey(new Date('invalid')), null);
  const today = new Date();
  const yesterday = new Date(today); yesterday.setDate(yesterday.getDate() - 1);
  const summary = activitySummary([
    { finishedAt: new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12).getTime() },
    { finishedAt: new Date(yesterday.getFullYear(), yesterday.getMonth(), yesterday.getDate(), 12).getTime() }
  ]);
  assert.equal(summary.streak, 2);
});

test('multi-blank, matching and ordering responses are graded positionally', () => {
  const question = { type: 'matching-headings', marks: 3, acceptedAnswers: [['A', 'B', 'C']], marking: { method: 'exact' } };
  assert.equal(gradeQuestion(question, ['A', 'B', 'C']).status, 'correct');
  assert.equal(gradeQuestion(question, ['B', 'A', 'C']).status, 'incorrect');
  const cloze = { type: 'open-cloze', marks: 2, acceptedAnswers: [['despite', 'whereas']], marking: { method: 'normalized' } };
  assert.equal(gradeQuestion(cloze, ['despite', 'whereas']).status, 'correct');
  assert.equal(gradeQuestion(cloze, ['whereas', 'despite']).status, 'incorrect');
});

test('multiple-select responses remain order-insensitive', () => {
  const question = { type: 'multiple-select', marks: 2, acceptedAnswers: [['A', 'C']], marking: { method: 'exact' } };
  assert.equal(gradeQuestion(question, ['C', 'A']).status, 'correct');
  assert.equal(gradeQuestion(question, ['A', 'B']).status, 'incorrect');
});

test('partial credit for matching and cloze respects answer positions', () => {
  const question = { type: 'matching', marks: 3, acceptedAnswers: [['A', 'B', 'C']], marking: { method: 'partial' } };
  assert.equal(gradeQuestion(question, ['A', 'X', 'C']).earned, 1);
  assert.equal(gradeQuestion(question, ['B', 'A', 'C']).earned, 0);
  const multipleChoice = { type: 'multiple-select', marks: 2, acceptedAnswers: [['A', 'C']], marking: { method: 'partial' } };
  assert.equal(gradeQuestion(multipleChoice, ['A']).earned, 1);
  assert.equal(gradeQuestion(multipleChoice, ['A', 'B']).earned, 0);
});

test('matching question packages must include renderable items and selectable options', () => {
  const bad = structuredClone(demo);
  const question = bad.exam.sections[0].tasks[0].questions[0];
  question.type = 'matching-headings';
  delete question.items;
  delete question.options;
  const result = validateExam(bad);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.path.endsWith('.items')));
  assert.ok(result.errors.some(error => error.path.endsWith('.options')));
});

test('unknown question types are rejected while the documented custom type remains importable', () => {
  const unknown = structuredClone(demo);
  unknown.exam.sections[0].tasks[0].questions[0].type = 'drag-and-drop-hotspot';
  assert.equal(validateExam(unknown).ok, false);
  const custom = structuredClone(demo);
  custom.exam.sections[0].tasks[0].questions[0].type = 'custom';
  assert.equal(validateExam(custom).ok, true);
});

test('app entry point invokes init so the application cannot silently remain blank', async () => {
  const source = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');
  assert.match(source, /void\s+init\(\)\s*;\s*$/);
});

test('validator reports malformed nested structures as validation errors instead of throwing', () => {
  const malformed = structuredClone(demo);
  malformed.exam.sections[0].tasks[0].questions[0] = null;
  const result = validateExam(malformed);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => /Each question must be an object/.test(error.message)));

  const malformedSection = structuredClone(demo);
  malformedSection.exam.sections[0] = null;
  const sectionResult = validateExam(malformedSection);
  assert.equal(sectionResult.ok, false);
  assert.ok(sectionResult.errors.some(error => /Each section must be an object/.test(error.message)));
});

test('missing image assets referenced in passage content are reported during preview', () => {
  const withImage = structuredClone(demo);
  withImage.exam.sections[0].tasks[0].content = [
    { type: 'image', asset: { path: 'assets/images/missing-figure.png' }, alt: 'Figure' }
  ];
  const result = validateExam(withImage);
  assert.ok(result.warnings.some(warning => warning.message.includes('assets/images/missing-figure.png')));
});

test('partial multiple-select scoring does not award duplicate selections twice', () => {
  const question = { type: 'multiple-select', marks: 2, acceptedAnswers: [['A', 'C']], marking: { method: 'partial' } };
  assert.equal(gradeQuestion(question, ['A', 'A']).earned, 0);
  assert.equal(gradeQuestion(question, ['A', 'A', 'C']).earned, 1);
  assert.equal(gradeQuestion(question, ['A', 'C']).earned, 2);
});

test('questions without explicit marks safely default to one mark', () => {
  const result = gradeQuestion({ marking: { method: 'exact' }, acceptedAnswers: ['yes'] }, 'yes');
  assert.equal(result.max, 1);
  assert.equal(result.earned, 1);
});

test('unsupported passage block layouts are rejected instead of silently disappearing', () => {
  const malformed = structuredClone(demo);
  malformed.exam.sections[0].tasks[0].content = [{ type: 'diagram-hotspot', text: 'This renderer does not support this block.' }];
  const result = validateExam(malformed);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.path.endsWith('.content[0].type')));
});

test('top-level image assets are warned when they are not placed in task content', () => {
  const withImage = structuredClone(demo);
  withImage.exam.sections[0].tasks[0].images = [{ path: 'assets/images/figure.png' }];
  const result = validateExam(withImage);
  assert.ok(result.warnings.some(warning => warning.message.includes('not placed in task.content')));
});
