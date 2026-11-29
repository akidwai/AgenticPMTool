# ARCHITECTURE - HealthForceHub PM

## Support Tickets and Routing (2026-11-28)
Goal: support tickets from any system are scored for how safely a Dev Agent could fix them, then a person routes each one to the Dev Agent or a Human Developer.

Intake is source-agnostic. Every source produces the same normalized ticket: title, description, steps, expected, actual, criteria, priority, project, module, files, repoUrl, reporter, source, externalId, sourceUrl. Today the sources are Markdown import, pasted email or .eml (parsed in the browser: headers, multipart, quoted-printable, quoted replies), and `POST /api/tickets`. The API is for future adapters: the Intelligent Ticketing System, Zendesk, Freshdesk, Jira, HubSpot, GoHighLevel. The API only validates, de-duplicates and stores: id = hash(source + externalId), and a re-send updates content but never undoes a routing decision. `GET /api/tickets` returns score, routing and the linked work item's status so the source system can sync back. The API authenticates callers with `TICKET_INTAKE_KEY` and writes with the public anon key, the same access level the board has.

Scoring runs in the browser (`scoreTicket`, a pure function) so there is one implementation. New tickets, from any board or the API, are scored on load or realtime refresh. Open tickets are rescored when the settings change; routed tickets keep the score they were decided on. Rules are weighted signals starting from a base (default 40, agent at 70 or above). Blockers (patient data, security/login/permissions, outage/data loss) force a human and disable the agent button. Keywords match at word starts, and short ones (phi, dob) must also end at a word end. Settings are stored in `pm_settings` (id `ticket_scoring`).

Routing is human-confirmed. Overriding a recommendation or dismissing a ticket needs a note. Accepting creates a Ready for Dev work item linked both ways (`delivery.ticketId` and `ticket.routing.taskId`). An agent route needs a reviewer and sets the agent owner, but a person still clicks Run Agent. Kanban shows Ticket and Agent queue chips.

## Project Modules and Markdown Import (2026-11-27)
Modules moved from one hard-coded EMR list to a per-project list (`project.modules`, ordered strings). Until a list is set explicitly (project editor, cloud, or import), `projectModules()` derives it live from the modules the project's tasks use, so older data needs no backfill. Renaming a module rewrites the module on that project's tasks; removing one clears it (shown in the editor before saving). Storage: `projects.modules` jsonb via `project_modules.sql`. The app probes the column and, if missing, keeps lists in `emr-project-modules` on the device and shows a notice. The task form, module filter and analytics bars all read the active project's list.

Markdown import is three pure steps: `parseTaskMarkdown` (text → items), `planTaskImport` (resolve projects, modules, members, statuses, duplicates, warnings) and `applyTaskImport` (create projects/modules/tasks, validated by `validateWorkItem`). The modal always shows a preview first. Format: `# Project: X`, `## Module: Y` (or `## Y`), quick bullets `- [ ] Title !High @First_Last 3pts due:YYYY-MM-DD`, or `### Title` blocks with `- Key: value` fields (Priority, Status, Assignee, Points, Due, Type, Module, Description, Objective, Files, Notes, Acceptance with nested bullets). Done imports as Testing because Done needs reviewer sign-off. Unknown people are left unassigned. Same-title tasks in the same project are skipped by default.

Agent runs no longer use confirm()/prompt(): the task modal shows an in-page confirmation with a passphrase field. The Claude desktop browser blocks native dialogs, so the previous flow silently cancelled there.

## Agent Execution (2026-11-26)
Decision: the board runs agents as Claude Code inside GitHub Actions on the work item's repository, started through Vercel functions. It does not call the model from the browser.

Flow: `startAgentRun()` saves the item and POSTs the generated brief to `/api/agent-run`. The function checks a shared passphrase (`AGENT_RUN_PASSPHRASE`) and a repo allowlist (`AGENT_ALLOWED_REPOS`), then calls `workflow_dispatch` on `.github/workflows/hfh-agent.yml` with a random run key. The workflow's `run-name` and branch (`hfh-agent/<key>`) embed the key, so `/api/agent-status` finds the run and its PR without storing anything server-side. Claude only edits the working tree; the final workflow step commits, pushes and opens a draft PR with Claude's summary as the body.

State lives in `tasks.delivery.agentRun` (key, repo, branch, status, runUrl, prUrl, startedBy, timestamps), so it syncs through the existing delivery JSONB. Any open board holding the passphrase polls active runs every 20s. `applyAgentStatus()` is idempotent (evidence ids are keyed by run) and reports a change only when something besides the check time moved, so polling does not churn Supabase. Terminal outcomes route to the review inbox: completed → implementation review (item to Testing); needs_human/failed → question review.

Why: real code changes need a repo checkout, tools and a runner. Actions provides that with an audit trail, and the PR keeps humans in control of merges. Secrets: the GitHub PAT is in Vercel env, and the Anthropic key is in each target repo's Actions secrets. Neither reaches the browser.

Accepted trade-offs: the passphrase is shared, not per-user auth (consistent with the no-auth-gate preference). Status is polled, not webhooked. A run that never starts is marked failed after 15 minutes. Runs require the hosted board.

## Delivery Release (2026-11-09)
The current app syncs core tasks, projects and members with the deployed text-ID compatibility schema. For this release, execution context is stored in `tasks.delivery` JSONB, rather than the earlier UUID `task_briefs` proposal. Stakeholders are independent profiles with multiple project IDs in `pm_stakeholders.profile`. This keeps the existing live data model intact.

The hierarchy enforces adjacent work levels and a shared project. Existing tasks remain unparented. Parent progress counts done leaf items. Parent project/type changes and deletion are blocked while incompatible children exist. An additive database trigger also validates parent relationships after migration.

Completion requires acceptance criteria, evidence, resolved blockers, completed children and implementation approval. Plans/questions can be answered without approving implementation. Editing reviewed content invalidates the sign-off. Reviewer identity is the selected local developer name, not authenticated identity.

New cache keys: `emr-stakeholders` and `emr-delivery-pending`. The pending task snapshots preserve unsynced delivery metadata across cloud refreshes and are cleared only after successful migrated writes. Stakeholder tombstones retain deletion state for synchronization. The app probes both the metadata column and stakeholder table before using the new cloud features; a visible notice explains local-only operation when migration is missing.

Verification: `node tests/delivery-workflows.cjs`; `tests/delivery-dom.cjs` additionally uses a temporary `linkedom` installation via `NODE_PATH`. The latter exercises actual inline startup and forms with cloud disabled. Production is deployed at https://agentic-pm-tool.vercel.app. On 2026-11-13 the migration was applied in the Supabase SQL Editor, after parenthesizing a CASE expression in hierarchy validation. Public API probes returned HTTP 200 for both new resources. An anonymous-role transaction verified task metadata and stakeholder insert/update/read, then rolled back; the live UI showed Supabase connected without a migration warning.

## Stack Decision: Single HTML File
Decision:
The operational UI stays in one `healthforcehub-pm.html` file with inline CSS and inline JavaScript.

Why:
- Zero setup friction for the internal team
- Opens immediately from disk or a static server
- No npm, bundler, or framework maintenance burden
- Fits the current scale of the product

Accepted trade-off:
- Manual organization discipline is required
- No component isolation
- No type system inside the browser app
- Large-file maintenance gets harder as features grow

## Persistence Strategy: Local-First, Supabase-Target
Decision:
The browser app currently operates local-first using `localStorage`, but the system-of-record design is Supabase.

Why:
- The team can keep using the PM tool immediately while the backend settles
- Data model changes can be tested locally without blocking frontend work
- The local browser model now mirrors the direction of the Supabase schema more closely than the older Firebase design did

Current local keys:
- `emr-tasks`
- `emr-members`
- `emr-projects`
- `emr-scfg`
- `emr-hist`
- `emr-user`
- `emr-events`
- `emr-agent-runs`

Planned Supabase mapping:
- local tasks -> `tasks` + `task_briefs`
- local projects -> `projects` + `project_contexts`
- local comments -> `task_comments`
- local events -> `events`
- local agent queue / history -> `agent_runs`

## Data Model Direction
Decision:
The product should store more than board state. It should store execution context, operating memory, and historical change data.

That means the architecture is built around four layers:
1. Current state
   Tasks, projects, members, sprint assignments, statuses
2. Structured execution context
   Reviewer, next action, blocked reason, definition of done, risk level, environment, repo/PR links, agent status
3. Append-only history
   Events for create/update/move/comment/delete and future workflow transitions
4. Agent execution record
   Agent runs, tool calls, and workflow runs

## Browser App Runtime Model
All views still render from in-memory arrays and re-render via `renderAll()`.

Why this is still acceptable:
- Task volume is small
- Single internal team
- Simplicity is worth more than frontend abstraction right now

Important change from older design:
The browser app now includes agent-aware task fields, local event logging, and local agent run tracking. It is no longer just a kanban surface.

## Sprint Model
Current browser behavior:
- Sprints are still computed from a start date and fixed sprint length
- Historical velocity overrides remain stored as raw text

Backend target:
- Supabase stores `sprints` explicitly

Why the split exists:
- Computed sprints are fast and lightweight in the current HTML app
- Stored sprints are safer for analytics, auditability, and long-term historical integrity

## Event-Centric Design
Decision:
Events are a first-class system concept, not an optional audit trail.

Why:
- Agents need timelines, not only snapshots
- Product operations benefit from append-only history
- Blockers, moves, comments, and workflow changes become queryable later in Supabase

Current browser behavior:
- The app records local events for task/member/project changes and agent queueing

Backend target:
- Supabase `events` becomes the durable timeline and replay source

## Agentic Design Assumptions
The PM system assumes future agent participation in planning and delivery, including:
- Planning or triage runs
- Execution-oriented runs
- Review or QA-oriented runs
- Workflow-triggered runs

A task therefore needs separate human-delivery and agent-delivery signals.

Examples:
- Task status may be `inprogress`
- Agent status may independently be `queued`, `running`, `needs_human`, or `failed`

## Security / Auth Position
Current UI:
- Still internal-use oriented
- "Switch Developer" remains a lightweight local identity picker
- No auth gate has been added in the browser app

Backend position:
- Supabase schema is prepared for authenticated use and row-level security
- The data model is ready for stronger auth later
- The UI intentionally avoids friction until the team actually needs it

## Near-Term Integration Path
1. Keep local-first browser usage working.
2. Add Supabase read/write adapters for tasks, task briefs, events, and agent runs.
3. Replay local events into Supabase.
4. Gradually move analytics and history views to backend-backed data.
5. Preserve the single-file UI unless the codebase becomes meaningfully harder to maintain than a split version.
