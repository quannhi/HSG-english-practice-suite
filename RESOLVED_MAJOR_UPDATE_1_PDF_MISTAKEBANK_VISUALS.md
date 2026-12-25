# HSG ENGLISH ARENA — NEXT DEVELOPMENT MILESTONE
## Integrated PDF Examination Experience, Hierarchical Navigation, Performance Tracking and Revision System

You are working on the existing HSG English Arena codebase.

Your task is to upgrade the application using the requirements below. This is an extension of an existing working project, NOT a fresh application.

The application already has working:
- Examination imports.
- JSON and HSG Pack parsing.
- Reading and listening question interfaces.
- Lexico-grammar exercises.
- Writing and speaking studios.
- Answer persistence.
- Examination timers.
- Scoring.
- XP and progression.
- Local backups and restoration.

Preserve working functionality. Do not rewrite existing modules unnecessarily.

Before modifying code:
1. Inspect the current project structure and source files.
2. Read README.md, ARCHITECTURE.md, IMPORT_FORMAT.md and KNOWN_LIMITATIONS.md.
3. Inspect the existing database schema, import engine, question renderer, scoring system, examination attempt logic and analytics.
4. Identify what can be extended and what genuinely needs modification.
5. Produce a concise implementation plan.
6. Then implement and test the changes.

Do not make assumptions about existing functions without inspecting their actual implementation.

---

# 1. NEW CORE ARCHITECTURE: INTEGRATED PDF EXAMINATIONS

The application must support a hybrid examination experience.

The original examination PDF is displayed directly inside Arena using an embedded PDF viewer.

Arena independently manages:
- Examination navigation.
- Section and part organisation.
- Answer inputs.
- Answer persistence.
- Timers.
- Scoring.
- Attempt history.
- Mistake tracking.
- Performance analytics.

The PDF serves as the authoritative visual source document. Arena supplies the interactive examination environment.

## 1.1 Local PDF import

Allow the user to import an original examination PDF through the Import Centre.

Requirements:
- Accept PDF files through file selection and drag-and-drop.
- Store the PDF locally in IndexedDB or an appropriate local document store.
- Associate the PDF with the corresponding examination ID.
- Support multiple PDF documents if an examination contains separate papers or appendices.
- Preserve the original file.
- Do not modify or overwrite the source PDF.
- Detect missing or unavailable documents.
- Provide safe deletion with confirmation.

The JSON examination manifest must be able to reference the associated PDF document.

Do not require the PDF to be embedded inside every JSON file.

Support an optional HSG Pack containing the manifest and PDF as an asset, but also allow the PDF and HSG Pack to be imported separately and associated afterwards.

The user must be able to manage the relationship between the manifest and its source PDF explicitly.

## 1.2 PDF rendering

Use a reliable embedded PDF renderer, preferably Mozilla PDF.js.

The PDF viewer must:
- Display the original PDF inside the application.
- Render pages accurately.
- Support page navigation.
- Support zoom in and zoom out.
- Support fit-to-width and fit-to-page.
- Display the current page number and total page count.
- Allow direct navigation to a specified page.
- Support fullscreen viewing.
- Support collapsible and resizable viewer panels.
- Preserve the user's zoom preference.
- Handle long examination PDFs without freezing the application.

Keep PDF.js and its worker version compatible. Avoid relying on external network services.

## 1.3 PDF navigation enhancements

Implement the following where technically feasible:

Priority features:
- Previous and next page.
- Page number input.
- Zoom controls.
- Fit width.
- Fit page.
- Thumbnail navigation.
- Search within PDF text.
- Automatic page navigation when selecting an examination part.

Optional enhancements:
- Bookmarks.
- Outline navigation.
- Text selection.
- Highlight selected text.
- User annotations.
- Persistent highlight storage.

User annotations must be stored separately from the original PDF, keyed by document ID and page number.

Do not modify the original PDF when highlighting or annotating.

### Important PDF limitation

Text searching and highlighting require an accessible text layer.

Some PDFs contain scanned page images rather than selectable text. The viewer must still render these pages correctly, but must not claim that text search or highlighting works when the underlying text is unavailable.

Do not introduce automatic OCR as a mandatory dependency. If OCR is considered later, make it optional.

---

# 2. HIERARCHICAL EXAMINATION NAVIGATION

This is a major usability requirement.

Do not display every question in an examination as one continuous, enormous scrolling page.

Implement the hierarchy:

EXAMINATION
→ SECTION
→ PART
→ TASK
→ QUESTIONS

Each section and part must be independently accessible.

## 2.1 Navigation layout

Create a dedicated examination workspace with three logical areas:

### A. Examination navigation

A left-side navigation panel containing:
- Examination title.
- Section list.
- Part list nested under each section.
- Completion indicators.
- Unanswered question counts.
- Flagged question counts.
- Section and part scores after submission.

Users must be able to expand and collapse sections.

Selecting a part should open that part directly without resetting other answers.

### B. Source document viewer

A central or left-side resizable PDF viewer.

The viewer should jump to the relevant source pages when the user selects a section or part.

### C. Answer workspace

A separate answer panel displaying:
- Part instructions.
- Relevant question numbers.
- Answer inputs.
- Question navigation.
- Flag controls.
- Answer status.
- Part completion progress.

Do not force users to scroll through unrelated examination content.

## 2.2 PDF page mapping

Extend the examination schema to support explicit source locations.

Example conceptual structure:

- Section: Listening
  - Part 1
    - Questions 1–10
    - PDF pages 1–2
    - Audio segment reference
  - Part 2
    - Questions 11–20
    - PDF page 2
  - Part 3
    - Questions 21–25
    - PDF page 2
  - Part 4
    - Questions 26–35
    - PDF pages 2–3

- Section: Reading
  - Part 1
  - Part 2
  - Part 3
  - Part 4
  - Part 5

- Section: Writing
  - Part 1
  - Part 2

The page mapping must be configurable per examination.

Do not hard-code page numbers or section names.

Each part should support:
- Page start.
- Page end.
- Optional individual question page references.
- Optional source-document identifier.

When selecting a part, Arena should navigate the PDF viewer to the corresponding page.

---

# 3. METADATA AND EXAMINATION DISCOVERABILITY

The application must retain extensive examination metadata.

The original title and institutional attribution are particularly important because the user has a large library of official examinations.

Each examination should support:

### Official identity
- Full examination title.
- Issuing authority.
- Province or institution.
- Competition name.
- Examination type.
- Academic year.
- Examination round.
- Subject.
- Examination date.
- Session or day.
- Official duration.
- Total available marks.
- Original document filename.
- Source attribution.
- Original PDF document ID.

### Content metadata
- Section names.
- Part names.
- Question ranges.
- Skills assessed.
- Number of questions.
- Writing task topics.
- Speaking task topics where applicable.
- Word limits.
- Task types.
- Assessment criteria.
- Available answer keys.
- Media asset references.

### User-generated metadata
- Personal tags.
- Notes.
- Favourite status.
- Difficulty rating.
- Completion status.
- Custom categories.

## 3.1 Writing-task metadata

Writing tasks must be stored as native Arena task records rather than relying on PDF rendering.

For every writing task, support:

- Task title.
- Topic.
- Task type.
- Full user-supplied task instructions.
- Source or contextual background.
- Minimum word count.
- Maximum word count.
- Recommended duration.
- Mark allocation.
- Marking rubric.
- Personal notes.
- Draft history.
- Associated examination ID.
- Associated section and part.

The task must appear directly in Writing Studio and be searchable independently of the original PDF.

Do not require the user to open a PDF merely to access a writing task.

The user must be able to edit or supplement the task text.

Where task wording has not been supplied in an import, retain its descriptive metadata and provide an empty editable task-content field rather than inventing or reconstructing the original wording.

Preserve official task attribution and distinguish original examination requirements from user-added instructions.

---

# 4. EXAMINATION ATTEMPT HISTORY AND SCORE RANKING

The application currently tracks practice and progression. Expand this into a proper examination performance database.

Every completed examination attempt must produce a persistent attempt record.

Do not overwrite previous attempts.

## 4.1 Attempt records

Store:

- Examination ID.
- Unique attempt ID.
- Date and time started.
- Date and time completed.
- Duration.
- Total score earned.
- Total available marks.
- Percentage.
- Section scores.
- Part scores.
- Question-level marks.
- Manual marking status.
- Attempt completion status.
- Number of unanswered questions.
- Number of incorrect answers.
- Number of flagged questions.

Preserve incomplete attempts separately from completed attempts.

Users must be able to resume interrupted attempts.

## 4.2 Examination library sorting

Extend the examination library with sorting and filtering.

Allow sorting by:

- Examination title.
- Year.
- Examination date.
- Issuing authority.
- Total marks.
- Latest attempt score.
- Best attempt score.
- Average attempt score.
- Latest attempt date.
- Reading score.
- Listening score.
- Lexico-grammar score.
- Writing score.
- Speaking score.
- Completion status.

Allow users to switch between ascending and descending order.

Examinations without attempts must still appear in the library and must not receive fabricated scores.

## 4.3 Personal examination rankings

Create a dedicated performance ranking interface.

Display examinations ranked by:
- Highest total score.
- Highest percentage.
- Best Reading performance.
- Best Listening performance.
- Best Lexico-grammar performance.
- Best Writing performance.
- Best Speaking performance.
- Most improved result.
- Most recent result.

Also allow rankings within an examination category or academic year.

Clearly distinguish:
- Actual examination marks.
- Percentages.
- Arena XP.
- Application progression ranks.

Never present XP as an examination result.

Do not compare incompatible examinations using raw marks without normalisation.

A paper out of 150 and a paper out of 200 must not be ranked as though their raw scores were directly comparable.

For cross-examination comparisons, use percentages or an explicitly selected comparable metric.

## 4.4 Attempt comparison

Allow a user to open two attempts of the same examination and compare:

- Total marks.
- Section marks.
- Part marks.
- Correct answers.
- Incorrect answers.
- Unanswered questions.
- Completion time.

Display improvement or decline clearly.

---

# 5. MISTAKE TRACKING AND REVISION SYSTEM

This is another major requirement.

Every incorrectly answered, automatically scored question should be eligible for the central Mistake Bank.

Do not merely display wrong answers on the final results page and discard them afterwards.

## 5.1 Mistake records

For every mistake, store:

- Question ID.
- Examination ID.
- Examination title.
- Section.
- Part.
- Question number.
- Question type.
- Skill category.
- User's submitted answer.
- Official accepted answer or alternatives.
- Awarded marks.
- Available marks.
- Original attempt ID.
- Date of error.
- Explanation, if available.
- Personal notes.
- Review status.

Manual-marking questions must be excluded from automatic error classification until they have been marked.

Distinguish:
- Incorrect answer.
- Unanswered question.
- Partially correct response.
- Pending manual assessment.
- Question with unavailable answer key.

Do not classify an unmarked writing task as an incorrect answer.

## 5.2 Mistake Bank interface

Create a dedicated Mistake Bank accessible from the main dashboard.

Provide filters for:

- Skill.
- Question type.
- Examination.
- Section.
- Date of error.
- Number of previous errors.
- Review status.
- Difficulty.
- Resolved and unresolved mistakes.

Allow users to:
- Retry an individual question.
- Retry an entire task.
- Generate a revision session from selected errors.
- Review all mistakes from an examination.
- Mark an error as resolved.
- Add personal explanations.
- Add notes.
- View the original question location in the PDF.
- Return to the original examination.

## 5.3 Reattempt system

Reattempting a question must not overwrite the historical error.

Store every revision attempt separately.

Track:
- Original response.
- Subsequent responses.
- Whether the answer was eventually corrected.
- Number of attempts required to resolve the mistake.
- Date last reviewed.

A successfully answered revision question can become resolved, but its historical mistake record must remain available.

Do not automatically delete resolved mistakes.

---

# 6. WEAKNESS ANALYSIS

Create a Skill and Weakness Analytics dashboard.

The purpose is to identify what the user is genuinely weak at, rather than merely displaying an overall percentage.

Analyse performance across:

### Major skills
- Reading.
- Listening.
- Lexico-grammar.
- Writing.
- Speaking.

### Subskills and question types
Examples:
- True / False / Not Given.
- Paragraph matching.
- Matching headings.
- Multiple choice.
- Open cloze.
- Word formation.
- Error correction.
- Sentence transformations.
- Summary completion.
- Listening multiple selection.
- Short-answer listening.

Calculate:
- Number of attempts.
- Number of questions answered.
- Number correct.
- Number incorrect.
- Accuracy.
- Average marks.
- Improvement over time.
- Recurring mistakes.

Use meaningful sample-size thresholds.

Do not label a skill as the user's greatest weakness based on one or two questions.

When insufficient data exists, display "Not enough data" rather than inventing a weakness.

Distinguish:
- Weakness due to consistently low accuracy.
- Weakness due to frequent unanswered questions.
- Weakness due to incomplete knowledge.
- Improvement after repeated revision.

The dashboard should highlight the most important areas for future practice and link directly to relevant mistakes.

---

# 7. AUDIO AND WRITING INTEGRATION

Preserve the existing Listening and Writing functionality.

## Listening

Associate media assets with individual sections and parts wherever possible.

Support:
- Audio asset references.
- Part-specific audio playback.
- Optional start and end timestamps.
- Replay restrictions.
- Audio availability warnings.

If an examination contains a single continuous audio file, support using that file as the source for several parts.

Do not invent audio timestamps.

If separate segment boundaries are unavailable, display the full recording and make the limitation explicit.

## Writing

Writing tasks must launch directly in Writing Studio.

Provide:
- Native task instructions.
- Topic metadata.
- Configured word limit.
- Configured time limit.
- Planning notes.
- Word counter.
- Draft history.
- Self-assessment rubric.
- Manual marking.
- Export.

Writing performance must appear in examination history, while remaining distinguishable from automatically marked objective questions.

---

# 8. VISUAL DESIGN AND PDF VIEWER USABILITY

The interface should remain polished and distraction-free.

The PDF viewer must not overwhelm the answer interface.

Provide:
- Resizable split layout.
- Collapsible PDF panel.
- Expandable answer panel.
- Fullscreen PDF mode.
- Responsive layout.
- Persistent user preference for panel width.
- Smooth transitions.

On desktop, prioritise a side-by-side viewer and answer workspace.

On smaller screens, use a switchable PDF/Answers view.

Do not make the user continuously scroll through the original document and the answers in one combined long page.

Maintain the existing visual identity and themes.

---

# 9. DATABASE AND MIGRATION REQUIREMENTS

This is an extension of an existing local-first application.

Preserve all existing data.

Extend the database safely to support:

- Source PDF documents.
- PDF annotations.
- Examination-section mappings.
- Part metadata.
- Writing task records.
- Individual attempt records.
- Section and part results.
- Question-level results.
- Mistake records.
- Revision attempts.
- Weakness analytics.

Implement explicit versioned database migrations.

Do not delete or overwrite existing examinations, drafts, recordings or attempts during migration.

Create or recommend a backup before destructive migrations.

Ensure interrupted migrations can be detected and handled safely.

---

# 10. ACCEPTANCE TESTS

Do not claim completion until these scenarios have been tested.

## Test A: Import and examination identity

1. Import an examination manifest.
2. Import its original PDF.
3. Associate the PDF with the examination.
4. Verify the official title, issuing authority, year, round and date.
5. Verify that the metadata is searchable.
6. Verify that all source documents remain intact.

## Test B: Hierarchical navigation

1. Open an examination.
2. Expand Listening.
3. Open Part 1.
4. Confirm the PDF jumps to the associated source page.
5. Enter an answer.
6. Open Part 2.
7. Return to Part 1.
8. Confirm the answer remains saved.
9. Navigate to another section.
10. Confirm each section and part remains independently accessible.

## Test C: PDF viewer

1. Import a multi-page PDF.
2. Navigate between pages.
3. Zoom in and out.
4. Fit to width.
5. Collapse the viewer.
6. Resize the viewer.
7. Search for selectable text.
8. Verify behaviour with a scanned page.
9. Add a highlight if supported.
10. Refresh and confirm annotations persist.

## Test D: Performance tracking

1. Complete an examination.
2. Submit several correct answers.
3. Submit several incorrect answers.
4. Leave some questions unanswered.
5. Complete the examination.
6. Verify the total score.
7. Verify section and part scores.
8. Refresh the application.
9. Confirm the attempt remains in history.
10. Complete a second attempt.
11. Verify that neither attempt overwrites the other.
12. Sort by total and individual section scores.

## Test E: Mistake Bank

1. Create an examination with several deliberately incorrect answers.
2. Submit it.
3. Open the Mistake Bank.
4. Verify that all eligible mistakes appear.
5. Open an incorrect question.
6. Reattempt it.
7. Answer correctly.
8. Verify that the historical mistake remains recorded.
9. Verify that the question's review status changes.
10. Verify that its revision attempt is stored separately.

## Test F: Weakness analytics

1. Complete multiple examinations with different question types.
2. Verify that accuracy is calculated correctly.
3. Verify that section-level statistics are correct.
4. Verify that sample-size limitations are respected.
5. Verify that manual-marking tasks do not distort automated accuracy.
6. Open a weakness category and confirm it links to relevant mistakes.

## Test G: Writing

1. Open a writing task directly from an examination.
2. Verify its native task instructions and metadata.
3. Start its timer.
4. Write a response.
5. Verify the word counter.
6. Save multiple drafts.
7. Manually mark the task.
8. Verify its result appears in examination history.
9. Confirm that the task remains searchable independently of the PDF.

---

# 11. IMPLEMENTATION PRIORITIES

Implement in this order:

### Priority 1 — Essential infrastructure
- Local PDF import and storage.
- Embedded PDF viewer.
- Manifest-to-PDF association.
- Examination hierarchy.
- Section and part navigation.
- Source page mapping.

### Priority 2 — Performance history
- Persistent examination attempts.
- Section and part scores.
- Search and sorting by results.
- Attempt comparisons.

### Priority 3 — Revision and analytics
- Mistake Bank.
- Revision attempts.
- Weakness tracking.
- Skill-specific analytics.

### Priority 4 — PDF enhancements
- Thumbnails.
- Text search.
- Highlights.
- Annotations.
- Bookmarks.
- Additional navigation improvements.

Do not postpone Priority 1 while implementing cosmetic features.

Do not break existing standalone Writing and Speaking workflows.

---

# FINAL REQUIREMENT

The purpose of this milestone is to transform HSG English Arena from a collection of practice modules into a complete examination and performance-management environment.

The user should be able to import an official examination and then:

1. Search it by its full official identity.
2. Open it in Arena.
3. Navigate between independently organised sections and parts.
4. View its original PDF without leaving the application.
5. Answer questions through Arena's native controls.
6. Complete writing tasks in the integrated Writing Studio.
7. Submit and receive accurate scores.
8. Save every attempt.
9. Identify recurring weaknesses.
10. Revisit previous mistakes.
11. Compare progress across examinations and over time.

The PDF viewer, structured examination data, interactive answer interface and performance database must function as one integrated product.

**Do not turn Arena into a PDF viewer with a basic answer sheet. Build a proper examination environment in which the PDF is one integrated component of a much larger learning system.**



# HSG ENGLISH ARENA — DEVELOPMENT ADDENDUM
## PART II: MISTAKE INTELLIGENCE AND REVISION ECOSYSTEM
## PART III: QUICK PRACTICE, REWARDS, VIRTUAL CURRENCY AND PERSONALISATION

This document extends the existing HSG English Arena development specification.

It introduces two substantial new systems:

1. A comprehensive mistake-logging and revision environment.
2. A gamified quick-practice and cosmetic reward ecosystem.

These features must be integrated into the existing application, not developed as separate websites or disconnected components.

The existing examination engine, import architecture, PDF viewer, writing studio, speaking studio, database and attempt history must remain functional.

Treat these requirements as major product features, not minor interface enhancements.

---

# PART II — MISTAKE INTELLIGENCE AND REVISION ECOSYSTEM

# 1. CORE OBJECTIVE

Build a permanent, automatically maintained Mistake Bank.

Whenever the user submits an examination and gets an objectively markable question wrong, that question must be recorded and made available for later revision.

The user must be able to revise questions originating from different examinations, different years, different institutions and different examination sections without having to reopen each original paper manually.

The core workflow is:

MAIN EXAMINATION
→ INCORRECT ANSWER
→ URGENT MISTAKE QUEUE
→ SUCCESSFUL CORRECTION
→ REINFORCEMENT QUEUE
→ REPEATED SUCCESSFUL REVISION
→ MASTERED ARCHIVE

The user's original examination results must never be changed by subsequent revision.

Every revision attempt must be stored separately.

The Mistake Bank is a long-term learning database, not a temporary list of incorrect answers.

# 2. TWO PRIMARY REVISION MENUS

Add two prominent, visually distinct menus to the main dashboard and navigation sidebar.

They must be accessible independently of the Examination Library.

## 2.1 URGENT REVISION — RED CATEGORY

Name: **Urgent Revision**

Theme: Red.

Purpose: Display questions the user has previously answered incorrectly and has not yet successfully corrected in revision.

When a question is first answered incorrectly in a main examination:

1. Automatically create or update its mistake record.
2. Place it in the Urgent Revision queue.
3. Increase its error count.
4. Preserve the original incorrect response.
5. Preserve the official answer and explanation, if available.
6. Record its source examination, section, part and question number.
7. Record the date and attempt in which the error occurred.

The question must remain in Urgent Revision until the user successfully answers it during a revision session.

### Interface

Use a visually attractive red-accented interface.

Display:
- Total urgent mistakes.
- Number of unresolved mistakes.
- Recently added mistakes.
- Most frequently missed questions.
- Breakdown by skill.
- Breakdown by question type.
- Breakdown by source examination.
- Time since each mistake was last reviewed.

Use attractive but restrained visual indicators.

New or repeatedly incorrect questions can receive stronger visual emphasis.

Do not use flashing elements that interfere with reading.

### Individual mistake cards

Each card should display:

- Question identifier.
- Examination title.
- Examination year.
- Skill.
- Section and part.
- Question type.
- Original question number.
- Number of times answered incorrectly.
- Date of most recent error.
- Last review result.
- Priority indicator.

Clicking a card should open a dedicated revision view.

The revision view must display the original question in its correct context.

For questions that depend on a shared passage, audio segment, table or diagram, preserve that context. Do not display an isolated question without the material needed to answer it.

When an original PDF exists, provide an option to open the corresponding page in the integrated PDF viewer.

### Urgent revision actions

Provide:
- Retry individually.
- Add to current revision session.
- Retry all urgent mistakes.
- Select multiple questions.
- Filter by skill.
- Filter by question type.
- Filter by examination.
- Sort by error frequency.
- Sort by date.
- Sort by priority.

Do not automatically delete a question simply because it has been viewed.

## 2.2 REINFORCEMENT REVISION — YELLOW CATEGORY

Name: **Reinforcement Revision**

Theme: Yellow or amber.

Purpose: Preserve previously incorrect questions that the user has already corrected once or more.

When an Urgent Revision question is answered correctly:

1. Mark the current revision attempt as successful.
2. Remove it from the Urgent Revision queue.
3. Move the mistake record into Reinforcement Revision.
4. Preserve its complete error history.
5. Store the successful correction.
6. Record the date and revision count.

The question is no longer urgent, but it should remain available for further revision.

This menu must contain questions from every imported examination, not merely the latest paper.

### Interface

Use a yellow/amber theme.

Display:
- Total reinforcement questions.
- Questions awaiting review.
- Questions reviewed successfully.
- Questions due for another revision.
- Historical number of incorrect attempts.
- Last successful review date.

Allow the user to:
- Retry individual questions.
- Retry entire groups.
- Create mixed revision sessions.
- Filter by skill and question type.
- Sort by review date.
- Sort by original error frequency.
- View the complete history of attempts.

### Status transition rules

Implement these rules precisely.

**Urgent → Reinforcement**

A question moves from Urgent to Reinforcement after one successful revision attempt.

**Reinforcement → Urgent**

If a question in Reinforcement is answered incorrectly again, move it back into Urgent Revision.

Increment its mistake count and preserve the full history.

**Reinforcement → Mastered**

Introduce an optional mastered state.

A question may enter Mastered after three successful revision occasions across at least two distinct sessions.

Prefer spaced revision rather than three immediate identical attempts.

Mastered questions should be stored in a separate historical archive, never permanently deleted.

If the user answers a mastered question incorrectly in a later practice session, it should return to Urgent Revision.

The user must be able to inspect all previously mastered questions.

### Important rule

The original examination result is immutable.

Moving a question between revision states must never alter:
- The original examination score.
- The original submitted answer.
- The original completion date.
- The original attempt record.

# 3. QUESTION CLASSIFICATION AND MISTAKE DATABASE

Every mistake must be categorised.

Required classification dimensions:

### Major skills
- Reading.
- Listening.
- Lexico-grammar.
- Vocabulary.
- Grammar.
- Writing.
- Speaking.

### Question types
Examples include:
- Multiple choice.
- Multiple selection.
- True / False / Not Given.
- Paragraph matching.
- Matching headings.
- Matching people or opinions.
- Open cloze.
- Multiple gap fill.
- Word formation.
- Sentence transformation.
- Error correction.
- Sentence ordering.
- Sentence completion.
- Summary completion.
- Listening short answer.
- Listening multiple choice.

Support future custom categories without database redesign.

### Mistake record requirements

Each mistake record must preserve:

- Unique mistake ID.
- Original question ID.
- Examination ID.
- Source examination title.
- Original attempt ID.
- Section.
- Part.
- Original question number.
- Skill.
- Question type.
- Submitted answer.
- Official correct answer.
- Accepted alternatives.
- Maximum marks.
- Awarded marks.
- Explanation.
- First error date.
- Most recent error date.
- Number of incorrect attempts.
- Number of successful revisions.
- Current revision state.
- Review history.
- Personal notes.

Use stable identifiers.

Do not use question numbering alone as a unique identifier.

A question numbered 12 in one paper must never overwrite question 12 in another paper.

### Handling special answer types

The system must support:
- Single-choice questions.
- Multiple-select questions.
- Multiple blanks.
- Matching questions.
- Positional matching.
- Multiple fields per question.
- Partial-credit answers.
- Accepted alternative answers.

Determine incorrectness using the examination's actual scoring configuration.

For partial-credit questions, allow the record to capture which fields were incorrect.

Do not classify the entire question as a complete failure when only one component was wrong without preserving partial-credit information.

### Unavailable answer keys and manually assessed work

Do not automatically classify questions without verified answer keys as incorrect.

Do not classify writing and speaking tasks as wrong merely because no automatic marking system exists.

Writing and Speaking may have a separate improvement/revision portfolio based on manually entered feedback and rubric scores.

Manual assessment must be clearly distinguished from automatically calculated mistakes.

# 4. MIXED REVISION SESSION BUILDER

This feature must be particularly powerful.

The user must be able to create a single revision session containing questions from many different examinations.

Example:

Revision Session — Vocabulary and Reading Weaknesses

- 5 questions from An Giang 2026–2027.
- 3 questions from another provincial examination.
- 4 questions from a previous national-team selection paper.
- 5 questions from a specialist mock paper.

The user should not need to open each original examination independently.

### Session configuration

Allow the user to select:
- All urgent questions.
- All reinforcement questions.
- Selected questions.
- One or more skills.
- One or more question types.
- Selected examinations.
- Questions due for review.
- Questions previously answered incorrectly multiple times.

Allow configurable session length.

Provide options for:
- Untimed revision.
- Timed revision.
- Mixed-difficulty practice.
- Single-skill revision.
- Randomised question order.
- Original question order.

### Question context preservation

A revision session must preserve every dependency required to answer a question.

For example:
- Reading questions require the correct passage.
- Listening questions require their associated audio.
- Matching questions require all relevant matching options.
- Cloze questions require the complete passage and blank positions.
- Diagram questions require their original diagram.

Never extract a question into a revision session if doing so makes it impossible to answer correctly.

The session should retain a link to its original PDF page.

### Session conclusion

Display:
- Number of questions revised.
- Correct answers.
- Incorrect answers.
- Accuracy.
- Successful corrections.
- Questions returned to Urgent.
- Questions moved to Reinforcement.
- XP awarded.
- Coins awarded.
- Current combo.
- Revision streak information.

Offer a one-click option to retry the questions answered incorrectly during that revision session.

# 5. REVISION PROGRESSION AND STREAK SYSTEM

Make revision genuinely enjoyable.

Introduce:
- Revision streaks.
- Consecutive-correct combos.
- Visual combo effects.
- Milestone celebrations.
- Personal bests.
- Revision achievements.
- Progress indicators.
- Rank progression.
- Completion animations.

### Combo system

When the user answers consecutive questions correctly in a revision session, increase the combo.

Suggested progression:
- 3 consecutive correct: x1.25 bonus.
- 5 consecutive correct: x1.5 bonus.
- 8 consecutive correct: x2 bonus.
- Maximum multiplier: x2.

The multiplier applies to eligible revision XP, not official examination marks.

A wrong answer resets the current combo but must not remove previously earned XP or coins.

Do not award unlimited rewards for repeatedly answering the same question.

### Revision streak

Track days on which the user completes a meaningful revision session.

Allow the user to configure their daily practice goal.

Support:
- Weekly activity calendar.
- Current streak.
- Longest streak.
- Weekly goal.
- Rest-day configuration.
- Optional streak protection.

A missed day must never delete earned achievements or currency.

Do not create countdowns, intrusive notifications, loss-aversion messages or coercive streak-recovery mechanics.

The user should be encouraged to practise consistently without being punished for taking breaks.

---

# PART III — QUICK PRACTICE, VIRTUAL CURRENCY AND PERSONALISATION

# 6. QUICK PRACTICE / DAILY MIX

Add a prominent new dashboard feature named:

**Quick Practice**

Alternative display name: Daily Mix.

Its purpose is to reduce the effort required to begin studying.

The user should be able to open Arena, click one button and immediately practise a small selection of genuine examination questions.

This must use real imported examination questions, not generated filler questions.

### 6.1 Question selection

Draw questions from the user's imported examination library.

Offer a diverse pool including:
- Reading.
- Listening.
- Lexico-grammar.
- Vocabulary.
- Grammar.
- Word formation.
- Open cloze.
- Multiple choice.
- Matching.
- Sentence transformations.
- Other supported question types.

Allow the user to configure which skills are included.

Default selection should provide approximately 2–3 questions from each selected category.

The user must be able to adjust the session length.

Suggested presets:
- 3-minute warm-up.
- 5-minute practice.
- 10-minute mixed session.
- 15-minute challenge.
- Custom session.

Do not force a large daily examination.

### 6.2 Source quality

Only use questions that already exist in imported examination packages.

Every question must retain:
- Its original examination.
- Original question number.
- Skill.
- Part.
- Question type.
- Answer key status.
- Associated passage, audio or diagram.
- PDF source reference.

Do not include questions with unavailable answer keys in automatically scored Quick Practice unless the user explicitly chooses manual-review mode.

Avoid selecting the same question repeatedly in consecutive sessions unless the user intentionally chooses mistake revision.

Prioritise:
- Questions not previously attempted.
- Questions due for revision.
- Underpractised question types.
- Weakness categories with sufficient historical data.

The user must be able to disable or adjust adaptive selection.

### 6.3 Dependency-aware selection

Never select a question without its required context.

A Reading question must retain its passage.

A Listening question must retain the relevant audio.

A Matching question must retain the entire matching set.

Where a task contains several linked questions, treat the task as a reusable practice unit.

Do not break a question group into isolated fragments.

### 6.4 Quick Practice interface

Create a visually attractive, highly accessible practice interface.

Include:
- Session progress.
- Question number.
- Skill label.
- Source examination.
- Optional timer.
- Answer controls.
- Correct/incorrect feedback.
- Combo effects.
- Session result.

The user must be able to exit without losing previously saved long-term progress.

### 6.5 Completion and rewards

Award modest XP and coins for meaningful completion.

Reward quality and genuine revision rather than endless question repetition.

Allow the user to start another Quick Practice session without forcing them to maintain a daily login streak.

Quick Practice must remain available even when no imported papers exist, with an explanatory empty state.

---

# 7. SEPARATE VIRTUAL CURRENCY: COINS

Introduce a new virtual currency named **Coins**.

Coins are completely separate from XP.

### XP
- Represents learning progression.
- Determines application level and rank.
- Is not spent.
- Is retained permanently.

### Coins
- Represent a spendable reward currency.
- Are earned through meaningful learning activity.
- Can be spent in the in-application Shop.
- Must be stored separately from XP.

Do not mix the two systems.

Display both balances prominently but unobtrusively.

### 7.1 Earning coins

Introduce a transparent and balanced earning system.

Suggested starting values:

| Activity | Suggested reward |
|---|---:|
| Complete a meaningful Quick Practice session | 12 coins |
| Correctly resolve a new Urgent mistake | 2 coins |
| Successfully review a due Reinforcement question | 1 coin |
| Complete a substantial revision session | 8 coins |
| Achieve a user-defined weekly practice goal | 15 coins |

These values are initial design parameters and may be adjusted during testing.

### Reward restrictions

- Set a configurable daily coin earning cap, initially 35 coins.
- Do not award unlimited coins for repeating the same easy question.
- Do not award coins for merely opening the application.
- Do not reward artificial time inflation.
- Do not reward deliberately incorrect answers.
- Reward meaningful completion and successful learning.
- Preserve a complete coin transaction ledger.
- Never silently remove earned coins.

Coins must be earned through application activity, not purchased with real money.

Do not implement real-money currency purchases.

### 7.2 Coin transaction history

Create a wallet interface showing:

- Current balance.
- Total coins earned.
- Total coins spent.
- Earning source.
- Purchase history.
- Transaction date.
- Reward description.

All transactions must be persistent.

Prevent duplicate rewards caused by refreshing, repeated event handlers or reopening a completed session.

Use transaction-safe database operations.

---

# 8. SHOP — THEMES, AVATARS AND COSMETICS

Create a dedicated Shop accessible from the main dashboard.

The visual inspiration is Discord's customisation shop, but the application should retain its own identity.

The Shop should feel premium, varied and rewarding to explore.

It must contain directly purchasable items with transparent prices.

Do not use random loot boxes, gambling-style mechanics or paid purchases.

## 8.1 Cosmetic categories

Create the following categories.

### A. Interface themes

Offer a diverse collection of themes.

Examples:
- Midnight Ink.
- Arctic Frost.
- Emerald Observatory.
- Solar Ember.
- Violet Nebula.
- Sakura Dawn.
- Deep Ocean.
- Amber Library.
- Monochrome Studio.
- Aurora Glass.
- Celestial Night.
- Forest Archive.

Each theme should have:
- Distinct background.
- Accent colours.
- Card styling.
- Button styling.
- Progress indicators.
- Appropriate text contrast.
- A preview before purchase.

Themes must be implemented through configurable CSS variables or an equivalent theme system.

Purchasing a theme must not require modifying individual application components.

### B. Avatar and profile customisation

Introduce a personal profile/avatar display.

Allow customisation through:
- Avatar frames.
- Decorative borders.
- Rank badges.
- Small animated accessories.
- Profile backgrounds.
- Profile accent effects.

These should be implemented using CSS, SVG or lightweight locally bundled assets.

Do not require external image hosting.

### C. Animated backgrounds

Add a collection of subtle, lightweight background effects.

Examples:
- Floating particles.
- Drifting stars.
- Gentle aurora gradients.
- Slow-moving geometric shapes.
- Floating leaves.
- Soft light effects.
- Subtle constellation animations.
- Ambient gradient movement.

The animations must not interfere with examination reading or reduce text legibility.

Provide:
- Reduced-motion setting.
- Animation disable switch.
- Performance-conscious rendering.
- Ability to disable effects in examination mode.

Prefer CSS animations for simple effects.

Avoid expensive continuous canvas rendering unless clearly necessary.

### 8.2 Suggested shop pricing

Use the following as initial pricing guidance:

| Cosmetic | Suggested cost |
|---|---:|
| Basic themes | 150–250 coins |
| Advanced themes | 300–450 coins |
| Premium animated themes | 500–800 coins |
| Avatar frames | 100–250 coins |
| Animated avatar accessories | 250–500 coins |
| Profile effects | 200–450 coins |
| Cosmetic bundles | 700–1,200 coins |

Prices should be calibrated against the actual earning rate.

Do not create an economy where ordinary cosmetic items take unreasonable amounts of time to obtain.

Provide at least one attractive free theme and free avatar configuration.

### 8.3 Shop functionality

Every item must have:
- Name.
- Description.
- Category.
- Price.
- Preview.
- Purchase button.
- Ownership state.
- Equip/unequip functionality.

Prevent duplicate purchases of unique items.

Purchased items must remain permanently owned.

Allow the user to switch between purchased themes freely.

No artificial expiry dates, rotating scarcity or limited-time pressure.

---

# 9. PRACTICE UPGRADES AND UTILITY ITEMS

Introduce a second Shop category called **Practice Utilities**.

These are functional items rather than cosmetics.

They should use earned coins and provide small conveniences in optional revision modes.

They must never alter official examination results.

They must never be usable to manipulate the recorded score of a completed examination.

## Suggested utilities

### A. Streak Shield

Protects one missed practice day from resetting the current streak.

- Price: 60 coins.
- Maximum inventory: 2.
- Can be activated before or according to a clearly documented missed-day rule.
- Never removes an earned achievement.
- Must not be necessary to maintain progress.

Provide a free configurable rest-day option as well.

### B. Time Extension

Adds 30 seconds to an optional timed revision question or practice session.

- Price: 20 coins.
- Limited to designated revision modes.
- Cannot modify an official examination timer or result.

### C. Focus Freeze

Pauses an optional revision timer for up to 30 seconds.

- Price: 25 coins.
- Limited to timed practice sessions.
- Must not affect the actual recorded time of an official examination.

### D. Hint Token

Offers a limited hint where the question format supports it.

- Price: 20 coins.
- May reveal a contextual clue or eliminate one distractor.
- Must never reveal the entire correct answer automatically.
- Must not alter original examination scoring.

### E. Combo Protection

Preserves the current Quick Practice or Revision combo through one incorrect response.

- Price: 35 coins.
- Optional consumption.
- No effect on the actual answer or official score.

### Utility rules

- Items are purchased with earned virtual coins only.
- The user must see their remaining inventory.
- Items must not disappear without being used.
- Purchases must be confirmed before coins are deducted.
- Items must not be consumable in official examination simulation mode.
- Every utility must have a clear description and visible usage rules.

The upgrade system must remain optional.

---

# 10. GAMIFICATION AND VISUAL FEEDBACK

The application should feel rewarding to use.

Add:
- Level-up animations.
- Coin collection animations.
- Achievement celebrations.
- Combo indicators.
- Unlock notifications.
- Progress milestones.
- Theme previews.
- Avatar customisation.
- Revision streak indicators.
- Personal records.

Use visual and audio feedback selectively.

Provide independent settings for:
- Sound effects.
- Animation intensity.
- Reduced motion.
- Celebration effects.
- Streak display.
- Quick Practice notifications.

Do not use:
- Gambling-style random rewards.
- Loot boxes.
- Real-money purchases.
- Punitive loss of earned progress.
- Fake scarcity.
- Artificial countdown pressure.
- Intrusive reminders.
- Unavoidable streak warnings.

Do not make the user feel guilty for taking breaks.

The system should encourage learning through competence, discovery, personalisation and visible progress.

---

# 11. DASHBOARD REORGANISATION

Update the main dashboard to expose the new systems clearly.

Add prominent navigation cards or buttons for:

1. Examination Library.
2. Integrated Examination Workspace.
3. Urgent Revision — red.
4. Reinforcement Revision — yellow.
5. Mastered Archive.
6. Quick Practice.
7. Writing Studio.
8. Speaking Studio.
9. Performance Analytics.
10. Shop.
11. Profile and Inventory.

Display:
- XP.
- Coins.
- Current level.
- Current rank.
- Revision streak.
- Quick Practice shortcut.
- Urgent mistake count.
- Reinforcement count.
- Weakest sufficiently sampled skill.
- Recent examination performance.

Do not overload the dashboard.

Use expandable cards or well-organised dashboard sections.

The user must be able to navigate to the new systems without searching through several menus.

---

# 12. DATABASE AND ARCHITECTURAL REQUIREMENTS

These features must be integrated into the existing local-first IndexedDB database.

Extend the existing architecture; do not introduce a separate disconnected persistence system.

Required persistent entities:

- Mistake items.
- Mistake events.
- Revision attempts.
- Revision sessions.
- Quick Practice sessions.
- Coin wallet.
- Coin transactions.
- Shop catalogue.
- Purchased cosmetics.
- Equipped cosmetics.
- Utility inventory.
- Revision streak records.
- Combo and milestone records.
- Mastered-question history.

Use stable identifiers.

Implement versioned migrations.

Preserve all existing data.

Do not reset the user's XP, examinations, attempts, drafts, recordings or settings.

## Duplicate mistake handling

A question can be answered incorrectly multiple times.

The system must:
- Maintain one canonical mistake record per examination question.
- Maintain a separate history of every incorrect occurrence.
- Track repeated errors.
- Avoid duplicate cards in the Mistake Bank.
- Update the canonical status correctly.

For example, the same question answered incorrectly in three separate attempts must not produce three indistinguishable cards.

Instead, display one question card with three historical error events.

## Transaction safety

Coin rewards, purchases, mistake transitions and revision attempts must be committed safely.

Prevent:
- Double rewards.
- Double purchases.
- Lost answers.
- Incorrect status transitions.
- Duplicate revision records.

Use database transactions wherever multiple records must change together.

---

# 13. ANALYTICS AND ADAPTIVE REVISION

Connect Mistake Bank data to the existing Performance Centre.

Add:

### Mistake frequency
Identify questions and question types that the user repeatedly misses.

### Skill weaknesses
Calculate accuracy using adequate sample sizes.

### Repeated error patterns
Identify:
- Recurrent vocabulary mistakes.
- Common grammar weaknesses.
- Specific reading question types.
- Listening formats with low accuracy.
- Repeated matching errors.

### Review due indicators
Display questions that are due for spaced review.

### Adaptive Quick Practice
Use historical performance to prioritise weak categories.

Do not permanently restrict the user to weak areas. Allow balanced practice and manual category selection.

Do not use an insufficient number of questions to make definitive claims about ability.

Clearly distinguish objective test results from subjective writing and speaking assessments.

---

# 14. TESTING AND ACCEPTANCE CRITERIA

Do not mark these features complete after testing only their visual appearance.

Test the full workflows.

## A. Mistake logging

1. Import an examination with verified answer keys.
2. Deliberately answer several questions incorrectly.
3. Submit the examination.
4. Confirm each eligible question enters Urgent Revision.
5. Verify all original source references.
6. Verify the submitted answers and official answers.
7. Refresh the application.
8. Confirm every mistake remains available.

## B. Red-to-yellow transition

1. Open an Urgent question.
2. Answer correctly.
3. Confirm that it leaves Urgent Revision.
4. Confirm that it enters Reinforcement Revision.
5. Confirm the successful revision attempt is recorded.
6. Confirm the original error remains in history.

## C. Yellow-to-red transition

1. Open a question in Reinforcement.
2. Answer incorrectly.
3. Confirm that it returns to Urgent.
4. Verify that its error counter increases.
5. Verify that its previous successful revision remains recorded.

## D. Mastery

1. Correctly revise a question on multiple occasions.
2. Confirm the configured mastery rule is applied.
3. Confirm the question enters Mastered Archive.
4. Answer it incorrectly later.
5. Confirm that it returns to Urgent.

## E. Mixed revision sessions

1. Select questions from several different examinations.
2. Include several question types.
3. Confirm all passage and media dependencies are retained.
4. Complete the session.
5. Check scoring, rewards and status transitions.

## F. Quick Practice

1. Import multiple examination papers.
2. Launch Quick Practice.
3. Confirm that the selected questions originate from genuine imported records.
4. Confirm the correct passage or audio is available.
5. Complete a session.
6. Confirm the session record is saved.
7. Refresh and confirm the result remains.
8. Repeat the session and verify coin-farming protections.

## G. Currency and Shop

1. Earn coins through eligible learning activities.
2. Confirm XP and coins update independently.
3. Refresh the application.
4. Confirm both balances persist.
5. Purchase a theme.
6. Confirm that the price is deducted exactly once.
7. Equip and unequip it.
8. Verify that it persists after restart.
9. Attempt to purchase the same unique item again.
10. Verify that duplicate purchase is prevented.
11. Purchase a Practice Utility.
12. Use it in an eligible revision mode.
13. Confirm it cannot affect an official examination result.

## H. Reward integrity

1. Repeat a previously completed easy activity.
2. Verify that it does not generate unlimited coins.
3. Complete a meaningful revision session.
4. Verify that legitimate rewards are issued.
5. Miss a practice day.
6. Verify that earned coins and achievements remain untouched.
7. Verify that optional rest-day and streak-protection rules work.

## I. Data migration

1. Back up the existing working application.
2. Apply the database migration.
3. Confirm all existing imported examinations remain.
4. Confirm previous attempts remain.
5. Confirm Writing and Speaking data remains.
6. Confirm new tables and indexes exist.
7. Restore a backup and verify compatibility.

---

# 15. IMPLEMENTATION ORDER

This is a major expansion. Implement it incrementally.

### Milestone 1 — Mistake Bank foundation
- Database records.
- Automatic mistake detection.
- Duplicate handling.
- Red Urgent queue.
- Yellow Reinforcement queue.
- Mastered Archive.
- Revision history.

### Milestone 2 — Revision experience
- Mixed revision sessions.
- Question context preservation.
- Status transitions.
- Revision scoring.
- Combo system.
- Revision streak.

### Milestone 3 — Quick Practice
- Question selection engine.
- Category distribution.
- Context-aware question bundles.
- Session generation.
- Completion tracking.
- XP and coin rewards.

### Milestone 4 — Virtual economy
- Separate coin wallet.
- Transaction history.
- Reward limits.
- Shop catalogue.
- Cosmetics.
- Inventory.
- Equip and preview functionality.

### Milestone 5 — Practice Utilities
- Streak Shield.
- Time Extension.
- Focus Freeze.
- Hint Token.
- Combo Protection.

### Milestone 6 — Polish and integration
- Dashboard redesign.
- Animation effects.
- Performance analytics integration.
- Responsive layouts.
- Accessibility and reduced-motion controls.
- Full regression testing.

Do not attempt to implement all milestones in one uncontrolled code change.

Complete, test and verify each milestone before proceeding.

---

# 16. DEVELOPMENT CONSTRAINTS

1. Preserve the existing examination engine.
2. Preserve all existing examination packages.
3. Preserve the PDF viewer and document associations.
4. Preserve Writing and Speaking functionality.
5. Do not rewrite the application merely to introduce gamification.
6. Use the existing IndexedDB architecture.
7. Do not create duplicate scoring engines.
8. Do not fabricate examination questions.
9. Quick Practice must use imported examination content.
10. Preserve source examination attribution.
11. Preserve original attempt history.
12. Keep XP separate from Coins.
13. Never remove earned currency or permanent achievements.
14. Never introduce real-money purchases.
15. Never make cosmetic purchases affect official examination scores.
16. Never allow revision utilities to modify original examination results.
17. Provide graceful empty states when the library or mistake bank is empty.
18. Document all new database entities and transitions.
19. Create automated tests for every critical workflow.
20. Never claim completion without demonstrating the required acceptance tests.

Before each milestone, inspect the current implementation and document the files that will be modified.

After implementation, provide:
- Summary of changes.
- Files modified.
- Database changes.
- New features.
- Automated test results.
- Known limitations.
- Manual testing instructions.

---

# FINAL PRODUCT VISION

The user should be able to:

1. Import authentic examinations.
2. Complete them inside Arena.
3. Have every objectively incorrect answer recorded automatically.
4. Access all unresolved errors in one red Urgent Revision menu.
5. Correct them and move them into a yellow Reinforcement menu.
6. Revise questions from hundreds of different papers in one session.
7. Build a permanent record of mistakes and eventual mastery.
8. Open Quick Practice and complete a small, varied selection of authentic questions.
9. Earn XP and Coins through meaningful learning.
10. Unlock a diverse collection of themes, avatar decorations and visual effects.
11. Purchase optional revision utilities using earned Coins.
12. Track progress, maintain flexible practice streaks and identify areas needing attention.

**The Mistake Bank should eliminate the need to manually revisit stacks of old examination papers. Quick Practice should make starting a study session effortless. The Shop should make sustained progress visually rewarding. Together, these systems should turn Arena into a complete, long-term English learning environment.**