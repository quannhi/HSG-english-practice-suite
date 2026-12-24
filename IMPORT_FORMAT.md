# Examination import format (schema 1.0.0)

HSG English Arena accepts a standalone `.json` content package or a `.hsgpack` ZIP archive. Both formats use the same manifest object. The JSON Schema is in `schema/exam.schema.json`.

## Package envelope

```json
{
  "schemaVersion": "1.0.0",
  "packageType": "hsg-exam",
  "exam": { "id": "stable-id", "title": "Paper title", "year": 2025,
    "examinationType": "National HSG", "sections": [] },
  "assets": [],
  "transcriptionNotes": []
}
```

`exam` may also be named `examination` when importing, but new exports use `exam`. IDs must be stable and unique across the examination, sections, tasks, and questions. Unknown additional properties are preserved so a package can carry provenance and future metadata.

## Hierarchy

`exam.sections[]` contains section `id`, `title`, optional `skill`, `instructions`, `durationMinutes`, and `maximumMarks`. Each section contains ordered `tasks[]`. A task has `id`, `title`, instructions, optional source `content`, media references, and `questions[]`.

Content can be a string or structured blocks. Supported block types include `heading`, `paragraph`, `list`, `table`, `image`, `quote`, and `custom`. Put paragraph labels in `label` so matching questions retain their source references.

Tasks may include `audio: [{"path":"assets/audio/part-1.mp3","mimeType":"audio/mpeg"}]`, `images`, and an optional `transcript`. A transcript is only shown in learning mode. An absent referenced asset is reported during preview.

Each question requires `id`, `type`, `prompt`, and `marking`. Common types are `single-choice`, `multiple-select`, `true-false-not-given`, `matching`, `paragraph-matching`, `matching-headings`, `gap-fill`, `multiple-gap-fill`, `open-cloze`, `word-formation`, `sentence-transformation`, `error-correction`, `sentence-completion`, `summary-completion`, `short-answer`, `ordering`, and `custom`. Unknown question shapes should use `custom` and carry extra fields.

Single-choice options can be strings or `{ "value": "A", "label": "Option text" }`. Multi-part questions use `blanks[]` and can use arrays in `acceptedAnswers`, for example `[["by", "with"], ["through", "with"]]`. `items[]` and `options[]` describe matching sets. Include the original question number, marks, page reference, and explanation where supplied.

## Marking rules

Every question must state a marking method:

- `exact`: compare submitted value with any item in `acceptedAnswers`.
- `normalized`: compare after optional case, whitespace, and punctuation normalisation.
- `partial`: score configured portions of a multi-part answer. Current UI supports array-answer partial credit.
- `manual`: keep a question for self-marking. It is not silently scored as zero.
- `unavailable`: no verified answer key is present. It is excluded from automatic score totals.

Never add a plausible-looking answer as an official key. If the supplied paper has no key, use `{"method":"unavailable"}`. Transcription certainty is recorded under `verification.status` (`verified`, `uncertain`, or `unverified`) with a note and optional confidence.

## HSG Pack layout

An `.hsgpack` is a ZIP file containing exactly one file whose basename is `manifest.json`. It can live in a subdirectory. All other files are assets. Paths in the manifest are relative to the manifest directory. The importer rejects absolute paths and `..` traversal. ZIP entries may use Store or DEFLATE compression; export uses Store for broad compatibility.

```text
my-paper.hsgpack
├── manifest.json
└── assets/
    ├── audio/section-a.mp3
    └── images/diagram-1.png
```

## Re-imports and exports

The stable examination `id` detects a duplicate. The preview asks before replacing paper content; existing attempt history is retained. Invalid packages are not written. Individual paper exports are available as JSON or HSG Pack. Full-library ZIP export and complete application backup have different formats; the latter also includes progress, drafts, settings, and recordings.

## Fictional sample

`samples/demo-exam.json` demonstrates reading, true/false/not-given, paragraph matching, cloze, listening media references, writing, and an intentionally unavailable answer key. All text is fictional demonstration content and must not be represented as an official examination.
