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

## Project structure

- `src/app.js` — application shell, views, navigation, and workflow coordination.
- `src/db.js` — IndexedDB repositories and atomic store replacement for restore.
- `src/exam-package.js` — schema validation, JSON/HSG Pack import, media warnings, and ZIP export.
- `src/score.js` — reusable exact, normalised, partial, manual, and unavailable-key marking.
- `src/progress.js` — rank, streak, and XP rules.
- `src/styles.css` — responsive light/dark design system.
- `schema/exam.schema.json` and `IMPORT_FORMAT.md` — versioned content contract.
- `samples/` — fictional sample paper and empty-state application backup.
- `test/` — Node's built-in test suite for package validation and scoring.

## Local data and privacy

Exam papers, imported assets, practice sessions, answers, writing drafts and version snapshots, speaking recordings, review items, settings, and progress are stored in IndexedDB. The application makes no network requests for user content. The only network service is the local static server started by `npm start`.

Browser storage is scoped to the current browser profile and origin. Export a complete backup before clearing browser site data or changing profiles. Speaking recordings are only included in a backup if you choose the complete backup action.

## Tests

```powershell
npm test
```

The tests cover schema validation, malformed/unsupported package cases, missing-media and unavailable-key warnings, ZIP round-tripping, accepted answers, partial credit, and unscored states. Manual browser checks are still needed for microphone permission, recording playback, responsive layouts, and user-specific browser behaviour.

See [ARCHITECTURE.md](ARCHITECTURE.md), [IMPORT_FORMAT.md](IMPORT_FORMAT.md), and [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).
