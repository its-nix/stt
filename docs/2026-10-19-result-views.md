# Focused meeting results

Implement the user's specified design: a compact meeting panel with explicit
summary and transcript launch buttons, opening a native modal dialog. Keep the
current Assistant/teal design. Inside the dialog allow switching views, playing
audio, following source citations, editing, approving and exporting as before.
Escape and close return focus to the launcher. Protect unsaved editing.

Display consecutive segments with the same known speaker as one speech turn.
Speaker changes always split turns; returning speakers remain separate. Unknown
or overlapping speech remains separate to avoid asserting an identity. Keep all
original segment IDs, text and timestamps for citations, seeking and editing;
the source data and summary model are unchanged.

Plan: test grouping behavior (including non-mutation and exact source order),
implement pure grouping and modal presentation, run relevant existing tests,
deploy only the portal after backing up changed sources, then verify the real
lesson, source navigation, modal keyboard/focus behavior and mobile layout.

## Verification

- Three grouping tests initially failed for the missing module, then passed.
  All 16 local Node tests passed. JavaScript syntax checked after final edits.
- Live browser: summary and transcript are separate views in a native modal;
  source s0025 switches to transcript, focuses the preserved source span and
  seeks audio to 130 seconds. Closing pauses playback and restores launcher
  focus. Escape is blocked during editing; cancel discards the unsaved UI form
  without writing a revision. Summary editing hides transcript fields.
- The actual lesson's 113 source spans display as five turns: three long known
  speaker runs and two unknown-speaker segments. No audio, transcript, summary,
  approval state or source IDs were changed by this release.
- Observed desktop viewport 1280px: dialog width 918px, no horizontal overflow.
  Small-screen rules are implemented; a phone-sized viewport was not exercised
  by the available browser controls. Native dialog supplies modal focus trapping.
- First production npm invocation found zero tests because tests are excluded
  from the runtime image. Do not count that invocation as test coverage. Run the
  test directory mounted read-only in an isolated runtime-image container instead.
  That isolated VPS run subsequently passed all 16 tests (0 failures).
- Deployed only portal; worker and Ollama were not restarted. Source backup:
  `/opt/nix-stt-upload/result-views-backup-1792416200695.tar.gz`.
- Proof: `docs/screenshots/result-summary-dialog.png` and
  `docs/screenshots/result-transcript-dialog.png`.
