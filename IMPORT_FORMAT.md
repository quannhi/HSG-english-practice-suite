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

## What the current renderer can display (important)

The schema preserves unknown JSON properties, but preserving data does not automatically create a visual component. In schema 1.0.0, the current application renderer has a finite set of display and response controls:

- `single-choice` and `true-false-not-given`: radio options.
- `multiple-select`: checkboxes.
- `matching`, `paragraph-matching`, `matching-headings`, and `ordering`: one selectable option for each item.
- Questions with `blanks[]`: one text input per blank, with answer positions preserved.
- Other supported written-response formats, including `sentence-transformation`, `error-correction`, `short-answer`, and `custom`: a free-response text area unless a more specific built-in control applies.

Task content blocks currently render `heading`, `paragraph`, `list`, `table`, `image`, `quote`, and text-only `custom` blocks. Unsupported block types are rejected during preview rather than silently disappearing. An image must be referenced by an `image` content block and packaged asset, for example:

```json
{
  "type": "image",
  "asset": { "path": "assets/images/figure-1.png", "mimeType": "image/png" },
  "alt": "Diagram supplied with the original paper",
  "caption": "Figure 1"
}
```

The image file must be present inside the `.hsgpack`. A bare `task.images[]` asset reference is recognised for missing-file warnings, but is not automatically laid out as an inline passage image. The preview warns when these references are not placed in `task.content`.

### What happens with an unfamiliar exercise?

If its visual material can be represented with the existing content blocks and its response can be represented with one of the existing controls, it can usually be imported as data without changing application code. For example, a new passage about a diagram can use paragraph/table/image blocks, while a novel instruction asking the learner to choose one location can use a supported choice or matching response.

However, setting `type` to a brand-new value is rejected by schema 1.0.0 validation. Setting `type` to `custom` allows the question to import, and unknown fields are preserved, but the current renderer displays a generic text area; it does not interpret arbitrary custom layout or interaction fields. Unknown properties are therefore forward-compatible storage, not an extensible plug-in system yet. The same restriction applies to passage blocks: the importer validates the supported block vocabulary, and new visual block types require an explicit renderer implementation.

Do not embed raw HTML or JavaScript in JSON. The application treats imported text as data and escapes it. To support genuinely new layouts or response interactions, the renderer and schema must be deliberately extended (ideally through declarative content blocks and a versioned response-control registry), then covered by tests.
