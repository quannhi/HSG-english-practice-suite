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
