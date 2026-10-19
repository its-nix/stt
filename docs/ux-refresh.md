# NIX interface refresh — 2026-10-19

User brief: make the portal attractive and intuitive; consistent Assistant font,
natural readable Hebrew, and an obvious trash action next to recordings. Inspect
the newly uploaded Bible lesson without deleting it or interrupting its processing.

## Design and interaction

- Self-hosted variable Assistant from Google Fonts, including its OFL license.
  All headings, body text, controls, editor fields and branding inherit Assistant.
  Natural letter spacing; white surfaces, slate text, restrained teal accents.
- Clear upload steps, visible field labels, mobile layout, 44px primary touch
  targets, visible keyboard focus and reduced-motion support.
- Trash icon has a recording-specific accessible name. Active audio processing
  is protected; users can delete after it completes. Backend enforces this too.
- Deletion moves a recording into the project's recycle bin, preserving the
  original audio, transcript, summary and queue record. Undo restores it immediately;
  the recycle-bin view also provides restoration. There is no permanent-delete or
  automatic purge action. Retained trash still counts toward the disk quota.
- SQLite write transactions serialize deletion against worker claiming. A queued
  recording in trash cannot be claimed because its upload status is no longer ready.
- Results and original audio are unavailable through normal API routes while in
  trash. Restore keeps the original ID and processing state.
- Refresh skips rebuilding unchanged lists, preserving focus. Editing is blocked
  while deletion is pending to prevent a hidden editor from trapping navigation.
- During summarization, the finished transcript is readable and the summary panel
  explicitly says it is being prepared, instead of displaying empty outcome lists.

## Skills and verification

Installed ui-ux-pro-max from nextlevelbuilder/ui-ux-pro-max-skill using the skill
installer; read and applied it together with the existing frontend-design skill.
Search guidance supported minimal dashboard styling, clear destructive-action
feedback, touch target sizes and accessible labels. Marketing page patterns and
suggested non-Hebrew font pairings did not fit this brief; Assistant is the user's
explicit choice.

13 HTTP/SQLite/file integration tests passed locally and on the VPS. Live browser
verification covered moving the silent server-connection test to trash, undoing,
and moving it back to trash; the teacher recording was not deleted. Assistant
was confirmed loaded via the browser FontFaceSet. At the observed 629px viewport,
document scroll width equalled viewport width (no horizontal page overflow).
The teacher recording decoded to 536.799 seconds and produced 113 timestamped
segments; its opening correctly identified Genesis chapter 21. This is an
operational check, not a measured transcription accuracy score.

The real lesson finished processing at 09:26 UTC (started 09:07 UTC). Review
found a substantive model error: the automatic overview used an incidental
chapter-17 reference as the main subject and overemphasized the final section.
The lesson's draft overview was manually corrected against all transcript
segments; two explicitly unresolved interpretation questions were added with
segment citations. This saved revision 2 as a draft; it was not approved.
Original audio and transcript were not modified.

The summarization requests were then changed to carry a capped, verbatim opening
excerpt through every map/reduction step, distinguish main subject from incidental
references, and request chronological coverage. Opening context cannot supply
outcome citations outside each source batch. Ten portable worker tests now pass.
These guardrails and a small model regression do not establish general summary
accuracy; human review remains required.

The real-model primary-topic regression FAILED with the deployed 4-bit 4B model:
it omitted the declared chapter despite the opening context. This is an unresolved
semantic quality limitation, not a successful regression. Source hashes in the
worker matched the local processor and fixture exactly, excluding transfer
corruption. A shorter-prompt diagnostic and the existing outcome fixtures were
run separately.

The deployed prompt passed the existing real-model explicit-outcome and historical
narration fixtures (`SUMMARY_ACCEPTANCE_PASSED`). The short diagnostic prompt
passed the topic/coverage fixture (`REAL_MODEL_GROUNDING_CHECK_PASSED`), suggesting
instruction complexity may contribute to the failure. However, the concise
candidate retaining citation and outcome constraints FAILED the primary-topic
fixture too. It stopped before its outcome fixtures. Neither experimental prompt
was deployed. The current worker retains the tested outcome rules and opening
context, but its primary-topic/coverage quality remains unresolved. Further
quality work needs a model/pipeline evaluation rather than more speculative
prompt edits. No repeat processing or overwrite of the corrected lesson occurred.

The interface deployment rebuilt only the portal with --no-deps, leaving the
teacher recording processing uninterrupted. After that job finished, the worker
was rebuilt separately for the context change, with no queued or active jobs.
Ollama was not restarted. Source and SQLite backup:
`/opt/nix-stt-upload/ux-backup-20261019-092006`.
