# Project selection and recoverable deletion — 2026-10-22

Activity cards and recent-completion selection are scoped to selectedProject.
A fresh page has no selection unless it is resuming an existing upload. Switching
projects rerenders activity immediately and closes the previous meeting detail;
unsaved editing blocks a manual switch. If a teammate deletes an edited project,
polling preserves the open draft and explains copying/cancelling/restoration.

Authenticated DELETE /api/projects/:id soft-deletes the project transactionally.
It refuses incomplete uploads or jobs actively transcribing/diarizing/summarizing.
Each upload stores its prior status in project_status and becomes project_trashed.
The existing worker only claims ready uploads, so hidden queued jobs cannot run.
Restore reinstates exactly the prior statuses, preserving individual recording
trash, jobs, numbering, results, original files and quota accounting.
The API hides archived-project recording endpoints. Default project seeding does
not recreate archived projects on restart. Deleted names remain reserved for restore.

UI: select a project, choose מחיקת הפרויקט, then confirm recoverable deletion.
סל פרויקטים lists archived projects with restore buttons. No permanent purge exists.

Validation: 27 integration/unit tests passed locally and in the production Node
container before rollout. The new HTTP/SQLite test covers upload/active-job
protection, hidden access, restart, restored bytes/result JSON, individual trash
and monotonic meeting numbering. Independent review found one draft-loss issue;
it was fixed and re-reviewed with no remaining blockers.

Live browser checks confirmed no activity before selection, PDM-only cards,
empty activity after choosing אלגואה, and create/delete/restore of an empty QA
project. That disposable project was left in the project recycle bin. No existing
project was deleted. No horizontal overflow was observed at the current mobile
layout. Both original PDM transcript arrays still match the pre-Gemini backup
(157/705 segments); original file sizes match SQLite (10,393,888/44,936,461 bytes).
Rollout used all four Compose files, replaced only the portal, and kept a consistent
SQLite/source backup in /opt/nix-stt-upload/project-controls-backup-*.
