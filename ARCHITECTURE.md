# Architecture

## Design decisions

HSG English Arena is a static browser application made from native ES modules. The local environment had no cached React/Vite toolchain, and the application must operate without external services. The app therefore uses browser APIs directly and has no runtime dependency installation. `serve.mjs` is a small local-only static server; it does not accept writes or send study data anywhere.

The main design boundary is between **exam content** and **application behaviour**. The practice runner consumes versioned data packages. Adding a new paper is an import operation rather than an application code change.

## Data flow

```text
JSON / HSG Pack
       │
       ▼
package reader → validator → preview/warnings → IndexedDB exams
                                            │
                                            ▼
                                     reusable practice runner
                                       │             │
                                  scoring rules   attempts/review

Writing tasks → drafts/version snapshots ─┐
Speaking tasks → local audio Blobs ───────┼→ IndexedDB → backup/export
Settings/progress/session state ──────────┘
```

## IndexedDB stores

- `exams`: each paper, preserved metadata, sections/tasks/questions, and imported binary assets.
- `attempts`: completed session snapshots and result rows.
- `sessions`: custom tasks, saved session presets, and the resumable active attempt.
- `drafts`: writing response, separate notes, timer, rubric, feedback, and version history.
- `recordings`: local audio Blob, task reference, duration, and self-assessment.
- `review`: unresolved flagged or incorrect question references.
- `settings`: theme, font scale, streak goal, XP, and timer preferences.

## Package and score boundaries

`exam-package.js` validates package IDs, question types, required marking methods, and answer-key requirements. It accepts one `manifest.json` at any location in a ZIP, then resolves assets relative to that manifest. The ZIP writer emits uncompressed, standards-based ZIP entries; the reader also supports DEFLATE entries in current browsers.

`score.js` returns one of six response states: correct, partial, incorrect, unanswered, manual, or unavailable. Manual and unavailable-key responses are excluded from the percentage denominator. No answer key is guessed.

## Progression

XP is awarded for meaningful completed activity, with same-day repeated question sets receiving no repeat XP. Ranks are application milestones, not exam placement. Streaks derive from completed sessions and do not remove previously earned XP or achievements.

## Backups

Exam JSON and HSG Pack exports contain paper content and assets only. A complete application backup separately serialises application records and base64-encodes binary recordings/assets. Restore validates every included examination before replacing stores in a single IndexedDB transaction.
