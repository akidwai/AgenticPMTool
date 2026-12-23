# AGENTS.md - HealthForceHub PM

## What this is
A single-file project management board (`healthforcehub-pm.html`) for tracking the HealthForceHub EMR build and related client integrations. No framework, no build step, no npm.

## Stack
- **Frontend:** Vanilla JS + inline CSS, single HTML file
- **Storage:** localStorage-first with Supabase sync path
- **Backend target:** Supabase PostgREST + Realtime
- **Hosting:** Open directly in browser or via any static file server

## Running locally
```
python serve.py
# then open http://localhost:8080/healthforcehub-pm.html
```
Agent runs need the `/api` functions, so they only work on Vercel (or `vercel dev`).

Tests: `node tests/delivery-workflows.cjs`, `node tests/agent-api.cjs`, and with linkedom on `NODE_PATH`: `tests/delivery-dom.cjs`, `tests/agent-dom.cjs`, `tests/modules-import-dom.cjs`, `tests/tickets-dom.cjs`; plus `node tests/tickets-api.cjs`.

## Key files
| Path | Purpose |
|---|---|
| `healthforcehub-pm.html` | Entire application |
| `.brain/OVERVIEW.md` | Product vision, active projects, market context |
| `.brain/ARCHITECTURE.md` | Technical decisions and rationale |
| `.brain/SCHEMA.md` | Data model reference |
| `.brain/BUILD_LOG.md` | Append-only work journal |
| `api/` | Vercel functions that start and track Claude Code agent runs (no npm deps) |
| `support_tickets.sql` | Additive migration: `pm_tickets` and `pm_settings` (+ realtime) |
| `tickets/README.md` | Ticket intake API, normalized format, scoring rules, adapter notes |
| `project_modules.sql` | Additive migration: `projects.modules` jsonb for per-project module lists |
| `agent-workflow/` | GitHub Actions workflow to copy into target repos + setup guide |

## Active projects (2026-05-22)
1. **EMR Core Platform** - foundation modules (patient reg, clinical notes, prescriptions)
2. **Booking Widget Integration** - Stripe + HealthForceHub API + Twilio SMS (most urgent)
3. **Med Spa UI Redesign** - premium light-mode UI targeting med spa market

## Team
- Alex Chen - Lead Developer (Full-stack, owns backend API and integrations)
- Maria Santos - UI/UX Designer (owns frontend design, UX flows)
- James Wright - QA Engineer (owns QA checklists, Stripe/SMS testing)

## Preferences
- Keep the app as a single HTML file unless complexity forces a split
- No frameworks, no bundlers - vanilla JS only
- localStorage mode must always work without cloud connectivity
- Do not add auth gates (current team is small and internal)

## Current status
Support tickets (2026-11-28): a Support Tickets tab takes tickets from Markdown, pasted email / .eml, and `POST /api/tickets` (any helpdesk, CRM or the planned Intelligent Ticketing System). Each ticket gets a tunable rule-based 0–100 agent-suitability score; patient data, security/login and outages always route to a human. A person accepts or overrides (override needs a note) and the ticket becomes a work item for a Dev Agent (with reviewer) or a Human Developer. Storage: `pm_tickets` / `pm_settings` via `support_tickets.sql`. API and format: `tickets/README.md`.

Projects and import (2026-11-27): each project owns an editable module list (project card chips + "Edit modules"; stored in `projects.modules` after `project_modules.sql`, otherwise per device). "Import .md" in the header turns a Markdown file into tasks with a preview first; the format is in the downloadable template (`TASK_MD_TEMPLATE`). Agent runs confirm in-page (no browser pop-ups).

Agent execution (2026-11-26): "Run Agent on GitHub" starts Claude Code in GitHub Actions on the work item's repo via `api/agent-run.js`; the board polls `api/agent-status.js`, records the draft PR, summary and run log as evidence, and routes the item to the human review inbox. Setup: `agent-workflow/README.md`.

The project board now supports inline owner creation from the project modal: users can create a new team member as an owner and assign them to a new or existing project in one flow. The shared browser-facing experience has been cleaned up for teammates: project workspace branding, storage status copy, page metadata, and favicon are in place. Local development uses `serve.py` for UTF-8/no-cache responses, and the public share link is GitHub Pages-backed. Critical path remains Booking Widget (HFH API credentials -> middleware server -> Stripe webhook -> Twilio SMS -> QA -> launch).

## Pull request requirements check (2026-12-01)
- `.github/workflows/hfh-pr-check.yml` (template in `agent-workflow/`) checks every pull request against its board task. It has three jobs:
  1. `brief`: finds the task from the branch `hfh/<KEY>-...`, `hfh-agent/<run>` or `[KEY]` in the title, then calls `/api/pr-brief` with `x-review-key`.
  2. `tests`: runs the task's verification commands with read-only access and no secrets.
  3. `review`: the required status check **"HFH requirements check"**. Claude Code writes `.hfh-review/result.json`, and a script posts one comment marked `<!-- hfh-pr-check -->` and fails on any not met or unclear criterion, failing tests or a high risk.
- `/api/pr-brief` (requires `PR_REVIEW_KEY`) reads the task from Supabase. `/api/pr-check` (read-only; repos from `AGENT_ALLOWED_REPOS` or `PR_CHECK_REPOS`) returns the pull request, its latest check run and the comment.
- The board polls `/api/pr-check` every 60 seconds for tasks that have a repo and are in ready, inprogress or testing (up to 8 per cycle), and stores the result in `delivery.prCheck`.
  - Evidence ids are `pr-<n>` and `pr-check-<sha12>-<conclusion>`.
  - When the check passes, a review is requested. A new commit clears the approval. `validateWorkItem` blocks Done until the latest commit passes.

## Repositories in other accounts and organizations (2026-12-02)
- The API picks a GitHub token by repository owner: `GITHUB_TOKEN_<OWNER>` (for example `GITHUB_TOKEN_HEALTHFORCEHUB`), falling back to `GITHUB_TOKEN`. A fine-grained token only reaches one owner.
- All keys and passphrases are compared with surrounding whitespace ignored.
- The PR check's verification commands come from the repository variable `HFH_VERIFY_COMMANDS`. The task's commands are used only if the repository sets `HFH_USE_BOARD_COMMANDS=true` (AgenticPMTool does; private repositories shouldn't until sign-in).
## Team sign-in (2026-11-30)
- The hosted board requires sign-in with email and password (Supabase Auth). First-time users and forgotten passwords get a 6-digit email code, then must choose a password (at least 10 characters, with letters and numbers). The Password button changes it.
- Access is controlled by the `pm_team` table (email, name, role). It has no policies, so it's managed only in the Supabase SQL editor. The person's name from this list becomes their developer name on the board.
- `team_sign_in_step1.sql` adds the team list and the `hfh_is_team()` / `hfh_team_member()` functions. It's safe to run and changes no existing rules.
- `team_sign_in_step2_lock.sql` sets "signed-in team members only" on the board's tables (tasks, members, projects, pm_settings, pm_stakeholders, pm_tickets) and team-only reads on events. Deny-all tables are left alone. The public page key then gets nothing. Undo with `team_sign_in_rollback.sql`.
- Until step 1 is applied, any signed-in person gets in, so the board can be deployed before the database change.
- Sign out clears the browser's `emr-` data. Opening the file directly (no Supabase library) still works in local mode.
- The ticket API writes with `SUPABASE_SERVICE_ROLE_KEY` (Vercel, server only) and needs `TICKET_INTAKE_KEY`.
- Supabase Auth settings: Site URL and redirect URLs must include the production URL. The email templates (Magic link, Confirm signup) must show `{{ .Token }}`. The built-in email sender is limited to a few emails per hour; add custom SMTP for a larger team.
- The demo (hfh-pm-demo.vercel.app) is unaffected; it never loads Supabase.

