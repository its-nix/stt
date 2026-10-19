# Mobile Upload Implementation Plan

> **For agentic workers:** Execute inline with superpowers:executing-plans. Use test-first verification and a final fresh code review.

**Goal:** Give team members a phone-friendly route for uploading meeting audio to the VPS.

**Architecture:** A dependency-free Node 24 application owns authenticated APIs,
SQLite metadata and durable audio storage. Static browser UI sends resumable chunks.
A reverse proxy supplies HTTPS after the private service passes verification.

**Tech Stack:** Node 24, node:sqlite, node:test, native browser APIs, Docker.

**Spec:** docs/superpowers/specs/2026-10-19-mobile-upload-design.md

## Global Constraints

- Hebrew RTL; 2 GiB/file; 4 MiB chunks; 10 GiB quota.
- Shared team access with authenticated downloads; all team members see all projects.
- VPS owns data; no paid service or laptop dependency.
- Upload pilot only: show honest pending transcription state.

## Review Focus

- Lost chunk acknowledgement must not duplicate bytes.
- Restart after append but before offset persistence must recover safely.
- Concurrent chunks/finalization must not corrupt a recording.
- Malicious names and cross-site mutations must not escape storage or authentication.
- Reloaded mobile page must explain reselecting the original file to resume.

### Task 1: Durable authenticated upload API

Files: server.mjs, lib/storage.mjs, lib/auth.mjs, tests/api.test.mjs, package.json.
Interface: createApp({dataDir,password,secureCookies,maxFileBytes,quotaBytes,chunkBytes})
returns {server,close}; /api/login, /api/session, /api/projects, /api/uploads,
/api/uploads/:id, /api/uploads/:id/chunk, /api/uploads/:id/complete,
/api/recordings, /api/recordings/:id/download.

- [x] Write API integration tests for authentication and upload failure/recovery paths.
- [x] Run `node --test` and observe missing implementation failure.
- [x] Implement API, storage and authentication against those tests.
- [x] Run the full suite; require all tests passing.

### Task 2: Mobile Hebrew portal

Files: public/index.html, public/style.css, public/app.js.
Consumes Task 1 APIs. Produces login, project selection/creation, meeting upload,
resumable progress and completed recording list.

- [x] Build responsive UI with semantic controls and no external font/CDN requirement.
- [x] Exercise login, project creation and file upload in a real browser; exact download verified over HTTP.
- [x] Inspect 390px layout; restart/resume behavior verified through HTTP integration tests. Physical phone reselect remains an end-user trial.

### Task 3: Private deployment and review

Files: Dockerfile, compose.yaml, README.md, .gitignore, docs/implementation-log.md.

- [x] Package and start on VPS localhost with a private data directory and generated secret.
- [x] Test remote health and real upload/download; leave other services untouched.
- [x] Request fresh review; fix important findings with reproducing tests.
- [x] Confirm public exposure immediately before configuring externally reachable HTTPS.
