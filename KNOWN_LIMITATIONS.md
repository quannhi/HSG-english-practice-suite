# Known limitations

- The app intentionally uses native browser APIs. `src/app.js` coordinates most views and interaction handlers, so a larger UI redesign may justify splitting the controller further.
- PDF.js renders scanned pages, but the app has no OCR. Search requires selectable text. PDF text selection is supported; page notes are stored separately from source bytes.
- ZIP import supports Store and DEFLATE archives, not ZIP64 or encrypted ZIP files. One `manifest.json` per package is required.
- Complex one-to-many matching, draggable ordering, hotspot diagrams, inline rich-text passage formatting, and custom scoring rubrics do not have dedicated renderers. `custom` questions use a generic text response.
- Writing self-assessment is manual; the app does not provide automatic examiner scores or AI feedback. Speaking recordings are local, but waveform comparison and storage quotas are not implemented.
- Analytics includes skill and question-type breakdowns with five-response minimums, score trends, and Mistake Bank links. It does not yet infer topic-level knowledge tags, response-time statistics, or a full calendar heat map.
- Revision streaks support configurable rest days and the optional Streak Shield, which automatically bridges up to the number of missed non-rest days covered when revision resumes. Streaks never remove XP or earned coins.
- Automated tests use Node's built-in runner. Browser UI, responsive layout, PDF rendering, and microphone permission workflows still need browser checks; microphone behavior depends on the selected browser and permission state.
- IndexedDB is scoped to the browser profile and origin. Browser storage quota estimates are approximate, and clearing site data removes local records unless a complete backup exists.
