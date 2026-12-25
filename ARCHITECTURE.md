# Architecture

## Design decisions

HSG English Arena is a static browser application made from native ES modules. `serve.mjs` is a local-only static server; no account, external runtime service, or remote content upload is required. The exam package is the boundary between content and behavior: papers are validated at import, then rendered by shared practice components.

## Data flow

```text
JSON / HSG Pack ─→ validation ─→ IndexedDB exam records ─┬→ exam / practice runner
                                                         ├→ PDF workspace
                                                         ├→ attempt analytics
                                                         └→ Mistake Bank and revision

Completed attempts ─→ scoring + mistake events + coin rewards ─→ IndexedDB
Writing tasks ─→ drafts / versions ─┐
Speaking tasks ─→ local audio blobs ├→ backup and export
Settings / wallet / inventory ──────┘
```

## IndexedDB stores

The database is at version 4. Upgrade steps only add stores, preserving prior records.

- `exams`, `documents`, and `annotations` hold imported package content, local source PDF blobs, and page notes.
- `sessions` holds task definitions, presets, resumable attempts, and revision/Quick Practice session records.
- `attempts` stores completed, immutable score snapshots with question, section, part, and source context.
- `mistakes` stores one current record per exam/question; `mistakeEvents` preserves individual wrong and successful revision events.
- `wallets`, `coinTransactions`, `shopItems`, `inventory`, and `milestones` keep spendable currency, ledger history, catalogue, ownership, and achievement records separate from XP.
- `drafts`, `recordings`, `review`, and `settings` keep the existing writing, speaking, review, and preference data.

`db.commitAttemptWithMistakes` commits a completed attempt, unique mistake events and resulting mistake state, coin rewards, and opted-in utility consumption in one IndexedDB transaction. Purchases also update the wallet, ledger, and inventory together. The daily coin cap is configurable and starts at 35. XP is never spent as currency.

## Exam and PDF workspace

`exam-package.js` validates JSON and HSG Pack files, answer-key rules, and referenced assets. `pdf-viewer.js` uses the local PDF.js 6.5.438 modules and matching worker. PDF search uses selectable text; scanned pages still render. The hierarchical outline connects sections and parts to question groups and source pages. Answer state and PDF page/notes persist locally.

## Scoring, mistakes, and analytics

`score.js` returns correct, partial, incorrect, unanswered, manual, or unavailable states. Manual and unavailable answers do not create Mistake Bank records or enter automatic-score denominators. Errors create a canonical mistake plus an event with diagnostics and source context. Successful revision moves urgent items to reinforcement; spaced successful reviews can master them, while another error returns the item to urgent.

`analytics.js` derives section and part comparisons from saved attempts. `practice-progression.js` derives skill and question-type signals, unanswered rates, trends, revision streaks, and combo multipliers without modifying examination marks. Skill or question-type weakness labels require at least five automatically scored responses. Combo XP applies only to eligible optional practice progression.

## Backups

Complete backup version 4 serializes all stores and base64-encodes binary exam assets, recordings, and PDFs. Restore accepts versions 1–4, supplies defaults for stores introduced later, validates included exams, and replaces data in one transaction.
