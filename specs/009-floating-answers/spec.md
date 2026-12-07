# Floating answers for long questions

User-authorized follow-up: make choices reachable at the bottom while reading long questions, default on, with an off switch in settings. Public deployment authorization carries forward.

- Compact numbered answer dock only while reading a question whose stem/choices exceed the available screen and whose complete original choices are not visible. Works in single-question and list views.
- Clearly identify the active question; optional nonmodal, scrollable full-choice panel preserves reading position. Selecting a number is a draft; submit explicitly. Existing inline grading stays compatible. Multi-answer selection uses the same draft state. Unknown answers only open the explanation and never fabricate a grade.
- Wrong-question review never exposes the old answer. Submitted answers show the result; hidden/revealed/subjective questions do not receive an inappropriate dock.
- Default on and persistent setting under study tools. Sync the boolean independently using existing owner-only preferences records, including account isolation and older-client compatibility.
- Hide while the menu, editor, chat or another overlay is in use, during input, and during pinch zoom. Respect safe areas, keyboard, focus, long text and 44px touch targets. Reserve page-end space and avoid scroll-position oscillation.
- Check actual question data, 320px to desktop, both themes, one/multiple/ten choices, source reading, long lists, switch/retry, setting persistence/sync, offline updates and deployment.

Implementation: a presentation controller in floating-answers.js delegates selection and grading to app.js. No new framework or question-data changes. Evidence and reference rationale: docs/floating-answers.md.
