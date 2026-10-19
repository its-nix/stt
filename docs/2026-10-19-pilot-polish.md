# Pilot polish

Implement the user's specific UI choices: persistent light/dark toggle in the
header, exact provided NIX STT logo only in this app, compact project dropdown
with search and keyboard-friendly native controls. Default to dark on first use
because the user explicitly prefers it; remember changes locally.

New uploads get a server-generated project-based title and durable per-project
meeting number. Existing titles/results remain intact. Allocate numbers atomically
and preserve them across retries, cancellation, trash and restart. Use the selected
project as the series; do not infer a new project from incidental spoken topics.

Stop generating follow-up tasks and remove that section from viewing, editing and
Markdown export. Keep decisions, open questions and the full transcript. Preserve
legacy task data on disk; new automatic summaries carry an empty tasks array for
schema compatibility.

Replace the prior owner's configured Git identity with the user-confirmed
Gavriel-N6 / gavrinisim@gmail.com for future commits. Inspect normal authenticated
GitHub state and offer the GitHub plugin connection; do not inspect credential
stores. Do not rewrite previously published history or push under an unverified
account. The user withdrew the organization Projects association request.

Implement/test source changes, inspect live server state, back up code and SQLite
before migration, deploy portal and restart an idle worker for the task-generation
change. Verify UI, numbering, export and no tasks. Ask the user at the passcode
step; never choose a replacement credential without their answer.

## Verification and deployment

20 real Node HTTP/SQLite/file tests and 11 portable worker tests passed on the VPS.
Coverage includes legacy-schema migration without renaming old meetings,
idempotent automatic names, concurrent allocations, per-project series and
non-reuse after cancellation/restart. Exports omit legacy tasks without deleting
them. A model-boundary test forces returned tasks empty even if a model supplies
them. This is not an inference-quality benchmark.

Live browser verified exact logo loading, default dark mode, light-mode persistence
after reload, project search/selection/closure and a summary with only decisions
and open questions. Existing approved lesson remained approved and unchanged.
Observed desktop viewport 1280px: no horizontal overflow. Small-screen CSS exists;
no physical-phone/375px browser test was performed in this run.

Before deploy: zero active/queued jobs, four recording rows. Source and consistent
SQLite backup: `/opt/nix-stt-upload/polish-backup-1792438814892`.
Portal and idle worker rebuilt; gateway/Ollama unchanged.

Git account manager listed only Gavriel-N6 using its normal account-management
command, specifically authorized by the user to inspect/disconnect the former
owner. Git local/global author identity now uses the confirmed user name/email.
No former-owner stored Git account was found. Prior published commit history has
not been rewritten. GitHub plugin offered; installation/connection requires the
user's interaction. The user reported completion, but a fresh plugin-management
check still reports installed=false and no GitHub connector tools are exposed in
this session. Standard Git access remains verified as Gavriel-N6.

Team code: support for six-character codes is tested and deployed. The real code
was changed interactively by the user on 2026-10-19; the helper's
TEAM_CODE_UPDATED success marker was verified. The new credential was neither
read nor stored by the agent. The obsolete local access note was replaced with a
non-secret notice. Existing sessions expired, the portal returns the login screen,
and the public HTTPS health endpoint returns 200.
`deploy/change-team-code.py` is an interactive helper that
requires a terminal, asks twice without echoing, validates 6-32 alphanumeric
characters, updates the private environment and expires sessions, then recreates
only the portal. Browser credential-change rules require the user to enter it.
