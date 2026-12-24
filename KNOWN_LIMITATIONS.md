# Known limitations

- The app is intentionally dependency-free and uses native browser APIs instead of React/Vite/Dexie. It is modular, but `src/app.js` still coordinates most view rendering and interaction handlers.
- ZIP import supports ordinary Store and DEFLATE archives, not ZIP64 or encrypted ZIP files. A package must contain exactly one `manifest.json` by basename.
- The question runner supports common objective forms and multiple blanks. Complex one-to-many matching, custom scoring rubrics, and paper-specific layouts may need a manual/self-marking path or a future renderer extension.
- Practice sessions are resumable with answer and timer state. The current session builder saves question selections as presets, but its preset list/reopen interface is not yet exposed.
- Listening media imports and local playback are supported through bundled package assets. Mock mode limits segment plays and blocks rewinding; transcript reveal is available in learning mode and after submission.
- Writing self-assessment is manual. No automatic examiner score or AI feedback is generated.
- Speaking recordings support local capture, pause/resume, playback, download, deletion, and full-backup export. Cross-attempt side-by-side waveform comparison and recording storage quotas are not implemented.
- Performance charts show scored attempt percentages and skill averages. Topic-level trends, response-time statistics, personal-best achievements, and detailed streak calendar views are not included yet.
- No automated browser UI or real microphone permission test is included. Manual checks should be performed in the target Chrome/Edge profile.
- `navigator.storage.estimate()` is approximate and some browsers may omit it. IndexedDB quota behaviour is browser-managed.
