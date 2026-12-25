# HSG English Arena — Deep Audit Report

**Audit scope:** source archive `HSG-English-Arena.zip`, including Markdown documentation, application entry point, IndexedDB layer, exam package reader/validator, question rendering and answer state, grading, progression, writing, speaking, backup/restore, and automated tests.

**Outcome:** critical matching/open-cloze answer failure patched; several related scoring, validation, warning, and progression defects corrected. The project passes 25 automated tests, JavaScript syntax checks, and local HTTP smoke checks. A full interactive browser automation run was not available in this environment, so the final end-to-end interaction check remains with the user.

## 1. Critical defect reported by the user

### Cause

`updatePracticeAnswer()` attempted to construct a CSS selector from `dataset.matchIndex` / `dataset.blankIndex`. The corresponding HTML attributes were `data-match-index` / `data-blank-index`, but the dynamically generated selector used camel-case attribute names. The query therefore found no sibling controls. `Math.max(...[])` returned `-Infinity`, and `Array(-Infinity)` raised `RangeError: Invalid array length`.

This broke both matching dropdown answers and multi-blank/open-cloze text inputs before the response could be added to the active attempt or persisted.

### Fix

- Added `src/answer-state.js` with `collectIndexedAnswer()` and `isBlankAnswer()` helpers.
- Collects controls via DOMStringMap keys after scoping to the current question card. No brittle CSS selector is built from a dataset property name.
- Validates indexes as safe, non-negative integers and rejects impossible or duplicate indexes with descriptive errors rather than a native invalid-array-length failure.
- Keeps blank array slots and preserves the positional order of matching/cloze responses.
- Added debounced persistence and an explicit flush before navigation and grading, so the latest keystroke is written before submission.
- Split `input` and `change` handling by control type to avoid processing the same interaction through both event paths.

## 2. Additional defects found and corrected

### Scoring array order

The previous array scoring normalised and sorted every array. That is appropriate for multiple-select (where order is irrelevant), but incorrect for matching, matching headings, ordering and multiple blanks (where each answer belongs to a specific position).

- Arrays are now positional by default.
- Multiple-select remains order-insensitive.
- Partial scoring for multiple-select now prevents duplicate selections from receiving credit twice for one expected answer and penalises excess/wrong selections.
- Questions without an explicit mark allocation safely default to one mark instead of producing `NaN` totals.

### Result response lookup

Practice answers are keyed by the composite exam/question key (`examId::questionId`). The results view previously attempted to look up a response by the local question ID alone. The lookup now uses the composite key stored with each result row, so incorrect answers display the actual submitted response.

### Completion type and XP

A whole-paper attempt, section attempt and task attempt must be distinguishable. `startAttemptFromRows()` now records an explicit kind (`exam`, `section`, `task`, `practice`, or `review`). Only whole-paper attempts count as completed papers. XP bonus calculation now uses the attempt kind rather than confusing exam-simulation mode with a full-paper completion.

### Review-queue flag handling

Unflagging an item previously re-added/retained it as a flagged review item. It now resolves a flag-only item when unflagged, while preserving a question that also has an actual recorded miss.

### Timer and manual-mark persistence

- Submitting an attempt now pauses and clears the persisted timer running state.
- Manual result marks are written to both the completed attempt record and the active result snapshot.

### Import validation resilience

Malformed nested structures (for example, a `null` question or section) could make the validator itself throw a generic TypeError instead of returning a structured validation result. The validator and warning collector now guard malformed section, task, question, content and transcription-note structures and report actionable validation errors.

### Media preview warnings

Image assets referenced by inline `task.content` image blocks were not previously checked by the warning collector. Those references are now checked. The importer also warns when images are declared in `task.images[]` but are not actually placed into the rendered passage content.

### Startup guard

The exact ZIP snapshot supplied for this audit did not contain the explicit `void init();` invocation at the bottom of `src/app.js`, despite the user confirming that their currently running local copy displayed correctly. The patched project includes the invocation and a regression test so this earlier blank-page failure cannot silently recur in the delivered snapshot.

## 3. Import flexibility: what JSON can and cannot do

JSON can describe structured content and data. The application renderer decides how that data appears and how the user interacts with it. JSON alone cannot invent a new UI component.

### Supported by the current renderer

- Radio options: single-choice and True/False/Not Given.
- Checkboxes: multiple-select.
- One dropdown per row: matching, paragraph matching, matching headings and ordering.
- One text input per configured blank: cloze / multi-blank tasks.
- Generic free-response textarea for short answer, transformations, error correction, word formation and `custom` questions where no dedicated renderer is selected.
- Passage content blocks: heading, paragraph, list, table, image and quote; custom content blocks are text-only.

A diagram or figure can be represented by an image content block that references a binary image asset in an `.hsgpack`. For example, JSON can describe where the image belongs and its caption/alt text; the actual image bytes must be included in the package. JSON cannot recreate a missing diagram from a filename or arbitrarily draw a complex interface by itself.

### Not yet dynamically extensible

- Unknown question `type` values are rejected in schema 1.0.0.
- `type: "custom"` imports but currently receives a generic text area; arbitrary extra fields are preserved but not interpreted as custom form definitions.
- Unsupported content block types are rejected rather than rendered.
- Advanced features such as draggable ordering, one-to-many matching, diagram hotspots, two-column/side-by-side reading layouts, inline bold/italic runs, and special tables need explicit renderer work.

The schema is forward-compatible for metadata, but it is not a plug-in architecture. A future version should introduce a declarative component registry with a constrained list of safe block and response-control definitions. That would let future JSON packages select approved visual components and interaction patterns without embedding executable HTML or JavaScript. Each new renderer/control would still require implementation and tests once; subsequent papers could reuse it without changing the UI again.

## 4. Other reviewed areas

- Writing Studio custom tasks, autosave path, draft versions, word count, export/import and timers were inspected. No new blocking regression was established in source review; actual browser editing and storage behaviour was already manually confirmed by the user.
- Speaking Studio recording and persistence flows were inspected. Browser microphone access/MediaRecorder behaviour remains browser-specific and is not fully automatable in the Node test suite; the user has already confirmed basic recording works locally.
- Backup restore uses a single IndexedDB `replaceMany()` transaction for the store replacement and validates included exams before replacement. The user reports Round 5 restore testing works.
- Local streak dates now use local calendar dates rather than UTC date slices, avoiding date-boundary inconsistencies for the user's timezone.
- Every static `data-action` string in `app.js` was compared against an event handler branch; all currently declared actions have handlers.
- Full-library export exists, but the import centre currently accepts one JSON/HSG Pack at a time. Batch restore of the nested full-library archive is not implemented.

## 5. Automated verification

`npm test`: **25 passed, 0 failed**.

Additional checks:
- `node --check` on every source JavaScript module, `serve.mjs` and test module: passed.
- Local HTTP smoke test for `/`, application modules, schema, sample JSON and Markdown import guide: all returned HTTP 200.
- ZIP archive integrity: verified after packaging.

A headless Chromium session did not complete in the build environment, so the updated app was not independently driven through a real DOM in automated browser testing. The reported issue is covered at the helper/data level and should now be retested manually in the user's browser using matching and multi-blank sample questions.

## 6. Recommended user retest

1. Use the patched project, stop the old server, and run `npm start` again.
2. Import the fictional demo paper.
3. In Reading, test paragraph matching: fill several dropdowns, navigate away and back, and verify choices remain selected.
4. In Lexico-Grammar, type into every blank of a multi-blank question, leave one blank empty, navigate away and back, and verify the partial response persists.
5. Submit and verify all answers are marked against their correct positions. Deliberately swap two matching answers to confirm order matters.
6. Check the result page displays the real submitted answer for incorrect questions.
7. Flag then unflag a question and verify a flag-only review entry is resolved.
8. Recheck backup/export once more before importing valuable official papers.

**Do not use the first 200-paper batch as the first regression test.** Validate one representative paper from each common format, then expand the library.
