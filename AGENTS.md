# Repository Guidelines

## Project Structure

`src/` holds the native browser ES modules. `app.js` coordinates the UI; `db.js` owns IndexedDB version 4 and atomic writes; `pdf-viewer.js` integrates the local PDF.js build; `exam-package.js` validates imports; `score.js` and `answer-state.js` handle marking; `mistake-bank.js` maintains revision history; `quick-practice.js`, `economy.js`, and `practice-progression.js` implement practice selection and progression. `schema/` and `IMPORT_FORMAT.md` define exam packages, `samples/` contains fictional examples, `vendor/pdfjs/` contains the local PDF.js distribution, and `test/` contains Node tests.

## Development Commands

- `npm start` serves the app at `http://127.0.0.1:4180`.
- `npm test` runs the Node built-in test suite.

Use Node.js 20 or newer. No install, build, or lint step is configured. Browser-facing changes should also be checked in Chrome or Edge.

## Coding Style

Use native JavaScript ES modules, two-space indentation, semicolons, and single-quoted strings. Use `camelCase` for variables and functions. Keep behavior in its owning module and preserve local-only data handling. Update package documentation when changing the import contract.

## Testing

Tests use `node:test` and `node:assert/strict`, named for the behavior they cover (for example, `test/mistake-bank.test.js`). Run `npm test` after code changes. For UI work, check PDF rendering/navigation, answer saving, revision transitions, wallet purchases, and any affected responsive view in the browser; microphone workflows need a separate browser permission check.

## Commits and Pull Requests

This checkout has no Git history, so no existing commit convention can be confirmed. Use a short imperative message, optionally prefixed with `feat:`, `fix:`, or `docs:`. Summarize visible changes and tests in pull requests, and include screenshots for visual changes.

## Data and Privacy

Keep papers, PDFs, answers, recordings, mistakes, settings, and economy records in browser storage. Do not add remote collection, credentials, or real-money purchases. Keep sample content clearly fictional and never commit personal recordings or backups.
