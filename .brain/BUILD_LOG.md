# BUILD_LOG — HealthForceHub PM
Append-only. New entries at the bottom. Corrections go in a new dated entry.

---

## 2026-05-22 — Project initialized; .brain/ memory layer created

**Agent:** Claude Sonnet 4.6 (claude-code)

Reviewed the full `healthforcehub-pm.html` source and established the `.brain/` living memory convention for this project.

**Files created:**
- `.brain/OVERVIEW.md` — product vision, market positioning, active project status
- `.brain/ARCHITECTURE.md` — single-file rationale, dual-mode persistence decision, sprint engine, velocity engine, rendering approach
- `.brain/SCHEMA.md` — full data model for tasks, members, projects, meta, and computed sprints
- `.brain/BUILD_LOG.md` — this file
- `AGENTS.md` — high-level handoff for any agent or contributor onboarding cold

**App state at time of snapshot:**
- Single HTML file (~1,400+ lines), no build system, no npm
- Firebase Firestore + localStorage dual-mode persistence
- Three active projects: EMR Core Platform, Booking Widget Integration, Med Spa UI Redesign
- Sprint engine running from 2026-01-05, 14-day sprints
- Seed team: Alex Chen (Lead Dev), Maria Santos (UI/UX), James Wright (QA)
- Most time-critical workstream: Booking Widget Integration (Stripe + HFH API + Twilio SMS)
- Local dev server confirmed running at http://localhost:8080

**No code changes made this session — documentation only.**

---

## 2026-05-22 — Full Supabase schema designed for Agentic PM tool

**Agent:** Claude Sonnet 4.6 (claude-code)

Designed and wrote the full production database schema for migrating from Firebase/localStorage to Supabase (PostgreSQL + pgvector).

**File created:** `schema.sql` — ready to run in Supabase Dashboard > SQL Editor.

**Key architectural decisions:**
- **pgvector on tasks, projects, agent_memory** — enables semantic search and agent context retrieval via cosine similarity
- **Sprints stored (not computed)** — unlike the current HTML app which generates sprints at runtime; stored sprints are safer for historical data integrity
- **`events` table is append-only** — ground truth audit trail; agents and UI both write here, nothing is ever deleted
- **`agent_memory` has `importance` float + `expires_at`** — allows agents to weight retrieval and purge short-term context
- **`agent_runs.parent_run_id` self-FK** — enables chained/nested agent call trees to be reconstructed
- **`workflows` + `workflow_runs`** — separates pipeline definition from execution instances; `context` jsonb is the shared state bus between steps
- **RLS enabled from day 1** — auth.role() = 'authenticated' baseline; ready to extend with org_id for multi-tenancy

**Tables created:** users, projects, sprints, tasks, task_dependencies, task_comments, agent_runs, agent_memory, events, agent_tools, agent_tool_calls, workflows, workflow_runs

**`.brain/SCHEMA.md` fully rewritten** to reflect the new Supabase schema.

---

## 2026-05-22 â€” Agentic design docs updated to match Supabase-first direction

**Agent:** Codex (GPT-5)

Updated the `.brain/` memory layer to reflect the newer design direction now represented in the HTML app and database schema.

**What changed conceptually:**
- Firebase is no longer the active architecture path
- The browser app is now documented as local-first, with Supabase as the target system of record
- The product is framed as an Agentic PM system rather than a standard kanban board with optional sync
- Event history, agent runs, and structured execution context are now treated as first-class design primitives

**Docs updated:**
- `.brain/OVERVIEW.md`
- `.brain/ARCHITECTURE.md`
- `.brain/SCHEMA.md`

**Important design changes captured in docs:**
- `project_contexts` described as stable project memory for humans and agents
- `task_briefs` described as structured execution context attached to tasks
- Local browser storage keys now include `emr-events` and `emr-agent-runs`
- Task model now includes reviewer, risk level, blocked reason, next action, definition of done, environment, repo URL, PR URL, and agent status
- The architecture is now explicitly "state + structured context + append-only history + agent execution records"

**Reason for update:**
The previous brain docs still described a Firebase/localStorage dual-mode board. That no longer matched the current design. The brain layer now reflects the actual intended system shape so future contributors and agents inherit the right mental model.

---

## 2026-05-26 - TLS helper updated to support `.env` certificate config

**Agent:** Codex (GPT-5)

Improved the Node-side Supabase connectivity scripts so SSL proxy/corporate certificate fixes can be configured once in a local `.env` file instead of requiring manual PowerShell environment setup every session.

**Files changed:**
- `supabase_tls.mjs`
- `.env.example`

**What changed:**
- Added a small built-in `.env` loader with no new dependencies
- `HFH_CA_CERT_PATH`, `NODE_EXTRA_CA_CERTS`, and `HFH_ALLOW_INSECURE_SSL` can now be read from `.env`
- Added `.env.example` showing the expected PEM certificate path format

**Reason for update:**
The runtime error "Unable to connect to API: SSL certificate verification failed" was being caused by Node not trusting a corporate/intercepting CA. This change makes the fix persistent and easier for local developers to apply safely.

---

## 2026-06-25 - Owner creation flow added and stale Firebase code removed

**Agent:** Codex (GPT-5)

Completed the project-owner workflow so a user can create a new owner while editing or creating a project, then assign that owner immediately without leaving the project modal.

**Files changed:**
- `healthforcehub-pm.html`
- `AGENTS.md`
- `.gitignore`

**What changed:**
- Added an inline "New Owner" form inside the project modal
- New owners are saved as team members and auto-selected as the project owner
- Removed remaining dead Firebase `db.collection(...)` member-save/delete paths
- Fixed the related member add/delete flows to use the current local-first save helpers
- Added `.claude/` to `.gitignore` so local Codex app metadata stays out of git
- Updated `AGENTS.md` so the handoff file matches the current local-first/Supabase-target architecture

**Reason for update:**
The project modal could only assign an existing owner, which forced extra context switching and broke the intended quick-entry workflow. There were also stale Firebase code paths causing the member flow to fail after the storage migration work.

---

## 2026-06-25 - Team-facing polish pass for shared GitHub Pages version

**Agent:** Codex (GPT-5)

Cleaned up the shared browser experience after publishing the project board so teammates see a more product-like workspace instead of local/dev-oriented copy.

**Files changed:**
- `healthforcehub-pm.html`
- `AGENTS.md`
- `.brain/OVERVIEW.md`

**What changed:**
- Updated browser metadata and title to "Project Workspace"
- Added an inline SVG favicon
- Replaced the old Firebase-focused header copy with storage-mode wording
- Simplified the main tab labels and search placeholder for a cleaner shared UI
- Restored missing local-first helper functions used during startup so the page can recover cleanly when Supabase is unavailable

**Reason for update:**
The repo had been published for team sharing, but the visible UI still carried local/dev-oriented language and a partially merged startup path. This pass makes the shared experience clearer and more stable for non-developer teammates.

---

## 2026-11-26 - Agent execution via Claude Code in GitHub Actions

**Agent:** Claude Opus 5.5 (Cowork)

Work items can now launch a real agent run instead of only copying a brief.

**Files added:** `api/_lib.js`, `api/agent-run.js`, `api/agent-status.js`, `agent-workflow/hfh-agent.yml`, `agent-workflow/README.md`, `tests/agent-api.cjs`, `tests/agent-dom.cjs`
**Files changed:** `healthforcehub-pm.html`, `.vercelignore` (ships `api/`), `.env.example`, `AGENTS.md`, `.brain/ARCHITECTURE.md`

**What changed:**
- "Run Agent on GitHub" button + base-branch field in the Agent brief section; run status panel with run log / PR links and Check Now
- `delivery.agentRun` state; board polls active runs and updates agent status, branch, commit, PR URL
- Draft PR, agent summary and run log recorded as completion evidence; outcome routed to the human review inbox
- Kanban cards show `Agent: <status>`; review inbox cards show run links
- Vercel functions gated by shared passphrase + repo allowlist; zero npm dependencies

**Verification:** all four test suites pass; UI checked in Chromium with no page errors. Not yet exercised against live GitHub/Vercel (needs env vars and the workflow in a target repo).

---

## 2026-11-27 - Per-project modules, Markdown task import, in-page agent confirmation

**Agent:** Claude Opus 5.5 (Cowork)

**Files added:** `project_modules.sql`, `tests/modules-import-dom.cjs`
**Files changed:** `healthforcehub-pm.html`, `tests/agent-dom.cjs`, `AGENTS.md`, `.brain/ARCHITECTURE.md`

**What changed:**
- Project cards list their modules with task counts and an "Edit modules" link; the project modal has a module editor (add, rename, remove, with task updates)
- Task form module list, module filter and analytics follow the selected or active project; module names are escaped in the list view
- "Import .md" header button: file or pasted Markdown, preview table with warnings, default project, duplicate skipping, template download
- Run Agent uses an in-page confirmation and passphrase field instead of confirm()/prompt()

**Verification:** five test suites pass; UI checked in Chromium (project cards, module editor, import preview, agent confirmation) with no page errors or native dialogs. `project_modules.sql` still needs to be applied to the live Supabase project.

---

## 2026-11-27 - Free dry runs and Claude plan token for agent runs

**Agent:** Claude Opus 5.5 (Cowork)

The first live runs on the preview reached Claude Code but failed with "Credit balance is too low" on the Anthropic API key. Asif wants to stay on free tiers until production.

**What changed:**
- Workflow accepts `CLAUDE_CODE_OAUTH_TOKEN` (Claude plan) and prefers it over `ANTHROPIC_API_KEY`
- New `mode` input: `dry_run` skips Claude, appends a line to `HFH_AGENT_DRY_RUN.md` and opens a `[HFH agent dry run]` draft PR
- `/api/agent-run` accepts `mode`; it only sends the input for dry runs so older workflow files still work for real runs, and explains a 422 from an older file
- Board confirmation offers Real run / Dry run; cards, run panel and PR evidence say "Dry run"

**Verification:** five suites pass (dry-run cases added to agent-api and agent-dom); dry-run shell step run locally with quoting edge cases; confirmation UI checked in Chromium.

---

## 2026-11-28 - First successful end-to-end dry run; stale failure note fix

**Agent:** Claude Opus 5.5 (Cowork)

Dry run on preview agentic-pm-tool-j7acv0nhs opened draft PR #1 in akidwai/agent-sandbox; the board moved the task to Testing and the Review Inbox. Bug found: the failure question written by earlier failed runs stayed on the task. Agent-written questions are now flagged (`delivery.agentQuestion`) and cleared by a successful run or a new run; user-written questions are kept. Run log evidence notes now name the run type and short key.

---

## 2026-11-28 - Support tickets: intake, scoring, human-confirmed routing

**Agent:** Claude Opus 5.5 (Cowork)

Asif wants support tickets scored and routed to a Dev Agent or a Human Developer. Tickets come by Markdown and email for now. Later they will come from a separate Intelligent Ticketing System and tools like Zendesk, Freshdesk, Jira, HubSpot and GoHighLevel through an API. Choices: email by paste or .eml, a rule-based scorecard, and suggest-then-confirm routing.

**Files added:** `support_tickets.sql`, `api/tickets.js`, `api/_tickets.js`, `tickets/README.md`, `tests/tickets-api.cjs`, `tests/tickets-dom.cjs`
**Files changed:** `healthforcehub-pm.html` (Support Tickets tab, scoring, email and Markdown intake, routing, settings, Kanban chips, realtime), `AGENTS.md`, `.brain/ARCHITECTURE.md`

**Verification:** seven suites pass (tickets: about 70 checks covering scoring and blockers, email and Markdown parsing, routing rules, import duplicates, settings rescoring, escaping, API auth, idempotency and read-back). UI checked in Chromium with no errors.

## Agent polish (2026-11-29)
- Workflow: new "Report Claude error" step shows Claude's own error (e.g. usage limit, bad token) as a run annotation.
- Board: starting a new agent run clears the previous run's PR link and commit and sets the new branch, so cards never show a stale PR. Earlier evidence stays as history.
- Evidence section copy now says agent runs fill links in automatically; manual entry is for work done outside the board.
- Test: tests/agent-dom.cjs covers clearing stale links on a second run.

## Failure reason on the card, scoring window styling (2026-11-29)
- `/api/agent-status` returns `failure: {step, message}` for failed runs: the failed step from the run's jobs, and the last meaningful `##[error]` line from that job's log (e.g. the "Report Claude error" step). Uses the token's existing Actions read access; if logs can't be read it still returns the step, and never fails the status call. Cancelled and timed-out runs get a plain message.
- Board stores it as `delivery.agentRun.failure`; `agentFailureText()` shows it in red on the Kanban card (truncated), in the run panel and Review Inbox, in the card chip tooltip, and in the reviewer's question.
- Ticket Scoring window: number and keyword boxes now use the dark theme; always-human keyword boxes line up with the signal keyword column instead of an 80px column.
- Tests: agent-api covers log parsing, failure details, unreadable logs and no extra calls on success; agent-dom covers the reason text, escaping and the review question.

## Pull request requirements check (2026-12-01)
- Human developers' pull requests are checked against their board task before merge: verification commands, then a Claude review of each acceptance criterion, then risks. The result is posted as one comment and as a required status check, "HFH requirements check".
- New: `api/pr-brief.js`, `api/pr-check.js`, `api/_prcheck.js`, `agent-workflow/hfh-pr-check.yml` (installed in this repo as the pilot).
- Board changes:
  - A Copy branch name button, Check pull request now, and a check status line in the task.
  - A "PR check: ..." card chip, evidence, an automatic review request, approval cleared by new commits, and a Done gate.
- Tests: `tests/pr-check-api.cjs` and `tests/pr-check-dom.cjs`, plus local runs of the workflow's decision script. All 9 suites pass.
- The team sign-in patch (on hold) changes `api/_tickets.js` too, so rebase it before applying.

## Organization repositories and safer verification commands (2026-12-02)
- Per-owner GitHub tokens (`GITHUB_TOKEN_<OWNER>`) so the board can reach Healthforcehub repositories (vela-all) and akidwai's at the same time.
- Keys and passphrases are trimmed before comparing, after two setup failures caused by pasted whitespace.
- hfh-pr-check runs `HFH_VERIFY_COMMANDS` from the repository settings, not commands from the board, unless `HFH_USE_BOARD_COMMANDS=true`. The board is still open (no sign-in), so board-supplied commands must not run next to private code.

## PR check results for private repositories (2026-12-03)
- Fine-grained tokens can't get the Checks permission, so `/api/pr-check` couldn't read check runs on private repositories (vela-all). When check-runs is refused, it now reads the latest "HFH PR check" workflow run for the commit and its "HFH requirements check" job through Actions.
- The Healthforcehub token (`GITHUB_TOKEN_HEALTHFORCEHUB`) has read-only Actions, Issues, Metadata and Pull requests on vela-all.
## Team sign-in and locked database rules (2026-11-30)
- The board now opens behind a sign-in screen: email → 6-digit code (or the email's link) → `hfh_team_member()` check → board loads. No board data is requested before sign-in. People not on `pm_team` see "You're not on the team list yet".
- Their name comes from the team list. A Sign out button clears `emr-` keys from the browser.
- SQL in two steps: `team_sign_in_step1.sql` (team list and functions, safe) and `team_sign_in_step2_lock.sql` (team-only rules on every public table). `team_sign_in_rollback.sql` reopens the tables if needed.
- The ticket API now requires `SUPABASE_SERVICE_ROLE_KEY` and sends new-style secret keys only in the `apikey` header.
- Tests: new `tests/auth-dom.cjs` (fake Supabase client); tickets-api covers the missing server key. All 8 suites pass.
- Known follow-up: review approvals still trust the switchable developer name. A next step is to tie decisions to the signed-in identity.
- (2026-12-03, rebased) `/api/pr-brief` now also requires `SUPABASE_SERVICE_ROLE_KEY`, because after the lock the page key can't read tasks. The `DEFAULT_SB_KEY` fallback is removed everywhere. All 10 test suites pass.

## Password sign-in and a narrower lock (2026-12-03)
- The sign-in screen is now **email and password** (`signInWithPassword`); it sends no email. "Forgot password or first time here?" sends a 6-digit code (`signInWithOtp`). The code alone doesn't open the board: the person must choose a password (`updateUser`) first. `authSettingPassword` holds back the automatic `SIGNED_IN` entry until then.
- Passwords need at least 10 characters, with letters and numbers. A **Password** button next to Sign out changes it while signed in.
- `team_sign_in_step2_lock.sql` now only touches the board's tables (tasks, members, projects, pm_settings, pm_stakeholders, pm_tickets) and limits `events` reads to the team. The first version replaced every table's rules, which would have opened the already deny-all tables (customers, transactions, users, agent_*, workflows...) to team members. The narrower version is what was applied in production on 2026-12-03. The rollback restores the previous open rules for exactly those tables.
- Verified from outside: the public key reads nothing and can't insert.
