# HSG English Arena

A local-first study platform for organising authentic examination papers and building a personal writing and speaking practice portfolio. The included sample is fictional and is labelled as demonstration content; it is not an official HSG paper.

## Start the app

Requirements: Node.js 20 or newer and a modern Chrome or Edge browser.

```powershell
npm start
```

Open [http://127.0.0.1:4180](http://127.0.0.1:4180). The small Node server serves static ES modules and gives the browser a secure localhost context for microphone access. No dependency install, account, API key, remote asset, or backend is required. The app also uses IndexedDB, so do not use a private browsing window if you need data to persist.

To stop the server, press `Ctrl+C` in its terminal. Data remains in the browser profile.

## First use

1. Open **Import centre** and choose `samples/demo-exam.json` or `samples/demo-exam.hsgpack` to inspect the fictional import preview. The listening asset is intentionally missing and its answer key is intentionally unavailable, so the preview demonstrates both warnings.
2. Save it to the library and use **Details** to inspect sections, edit question text or answer keys, or start a paper/section.
3. Use **Session builder** to select tasks across imported papers.
4. Create independent writing or speaking prompts from their studios. Neither module depends on an imported exam.
5. Use **Settings & backup** to export a complete restore point.

Attach a source PDF from the Import Centre. A full paper opens in the integrated exam workspace with a section/part map, PDF page navigation, answer controls, saved answers, and page notes. The PDF.js viewer and worker are vendored locally; the viewer does not send documents to a remote service. Scanned PDFs render, while search depends on selectable text.

The **Mistake Bank** records automatically scored errors, keeps their source context, and supports spaced revision. **Quick Practice** selects answerable task groups from the imported library. XP remains separate from the Shop wallet; coins, purchases, cosmetics, and utility use are saved locally. Practice analytics wait for five scored responses before labelling a skill or question type.

## Project structure

- `src/app.js` — application shell, views, navigation, and workflow coordination.
- `src/db.js` — IndexedDB repositories, versioned migrations, and atomic attempt, mistake, coin, and utility writes.
- `src/exam-package.js` — schema validation, JSON/HSG Pack import, media warnings, and ZIP export.
- `src/pdf-viewer.js` — PDF.js browser viewer integration and document inspection.
- `src/analytics.js` — attempt breakdowns, section comparisons, and performance sorting.
- `src/mistake-bank.js` — canonical mistake records, answer diagnostics, and spaced-review transitions.
- `src/quick-practice.js` — context-preserving task selection for Quick Practice.
- `src/economy.js` — independent coin rewards and local Shop catalogue.
- `src/practice-progression.js` and `src/practice-tools.js` — skill statistics, revision streaks, combos, and optional utility rules.
- `src/score.js` — reusable exact, normalised, partial, manual, and unavailable-key marking.
- `src/answer-state.js` — safe ordered collection of multi-select, matching, and multi-blank answer state.
- `src/progress.js` — rank, streak, and XP rules.
- `src/styles.css` — responsive light/dark design system.
- `schema/exam.schema.json` and `IMPORT_FORMAT.md` — versioned content contract.
- `vendor/pdfjs/` — locally hosted PDF.js browser modules, worker, viewer CSS, support files, and license.
- `samples/` — fictional sample paper and empty-state application backup.
- `test/` — Node's built-in tests for imports, scoring, PDF/economy migrations, Mistake Bank transitions, practice selection, analytics, and rewards.

## Local data and privacy

Exam papers, imported assets and source PDFs, page notes, practice sessions and answers, completed attempts, writing drafts and version snapshots, speaking recordings, review items, Mistake Bank history, settings, wallet, coin ledger, and inventory are stored in IndexedDB. Complete backups include these records and source PDFs. The application makes no network requests for user content. The only network service is the local static server started by `npm start`.

Browser storage is scoped to the current browser profile and origin. Export a complete backup before clearing browser site data or changing profiles. Speaking recordings are only included in a backup if you choose the complete backup action.

## Tests

```powershell
npm test
```

The tests cover schema validation, ZIP round-tripping, answer scoring, IndexedDB v1-to-v4 upgrades, Mistake Bank lifecycle, Quick Practice selection, analytics sample thresholds, economy rewards, and progression rules. Manual browser checks are still needed for PDF rendering/search, responsive layouts, microphone permission, and recording playback.

See [ARCHITECTURE.md](ARCHITECTURE.md), [IMPORT_FORMAT.md](IMPORT_FORMAT.md), and [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).
