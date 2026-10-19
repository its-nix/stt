# Content-based meeting titles

Remove the decorative three-step upload strip. Keep the detailed phone upload
guide available from its existing button.

New automatically named recordings retain their stable project/meeting-number
placeholder during upload and transcription. After summarizing all transcript
batches, the worker asks the existing local model for a short Hebrew topic title
using the full reduced overview and selected project as context. Store
`project · ישיבה N · topic` on the recording. Never infer or move projects.

Validate the model's response as a nonempty single-line string of at most 100
characters. Title failure must not fail processing or erase the saved summary;
keep the placeholder and show a warning. Preserve explicit manual/legacy names.
Do not reprocess or rename historical approved meetings in this change.

Verify model request context, malformed outputs, manual-name preservation and
stable numbering with worker tests. Run existing portal tests, then deploy only
the portal and idle worker, inspect the upload UI and exercise a real local-model
title request. No authentication or recording data migration is needed.
