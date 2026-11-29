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
