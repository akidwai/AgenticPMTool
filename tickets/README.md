# Support tickets: intake, scoring and routing

Tickets reach the board's **Support Tickets** tab in three ways:

| Way in | How |
|---|---|
| Markdown file | Support Tickets → Import .md (format below; template inside the dialog) |
| Email | Support Tickets → From email: paste the email or choose a saved `.eml` file |
| Any other system | `POST /api/tickets` on the board's Vercel deployment (this document) |

Every ticket gets a **0–100 agent-suitability score** and a recommendation: **Dev Agent** or **Human Developer**. A person always confirms or overrides. Accepting a ticket creates a work item: for a human, owned by the chosen developer; for the agent, with a reviewer, ready for **Run Agent on GitHub**.

## Scoring (rule-based, tunable in Support Tickets → Scoring)

Start at 40, then add or subtract:

| Signal | Points |
|---|---|
| Clear steps to reproduce | +15 |
| Expected and actual behaviour described | +10 |
| Matches a known project module | +10 |
| Points to a specific screen, file or error | +10 |
| Has acceptance criteria | +10 |
| Linked GitHub repository | +5 |
| Small, contained change (typo, label, styling, validation message...) | +15 |
| Too vague to act on (very short, or nothing concrete: no steps, expected/actual, location, criteria or small-change signal) | -20 |
| Large scope (new feature, redesign, migration, integration...) | -20 |
| Touches billing or payments | -20 |
| Critical priority | -10 |

Score ≥ **70** → Dev Agent recommended. A ticket that mentions **patient data (PHI)**, **security / login / permissions**, or an **outage / data loss** is always routed to a Human Developer and cannot be assigned to the agent. All weights, keywords, blockers and the threshold are editable; saving rescores open tickets. Overriding a recommendation requires a note, which is kept on the ticket.

## Intake API

Set these in Vercel (Settings → Environment Variables), then redeploy:

| Variable | Value |
|---|---|
| `TICKET_INTAKE_KEY` | A long random secret. Every caller sends it as the `x-intake-key` header. |
| `SUPABASE_SERVICE_ROLE_KEY` | Required. The Supabase server key (secret or legacy service_role). After team sign-in, the public page key can't write tickets, so the API uses this. Never put it in the page or in Git. |
| `SUPABASE_URL` | Optional. Defaults to the board's own Supabase project. |

Requires `support_tickets.sql` applied in Supabase.

### Send tickets

```
POST https://<board>/api/tickets
x-intake-key: <TICKET_INTAKE_KEY>
Content-Type: application/json
```

Body: one ticket, or `{ "tickets": [ ... ] }` with up to 50.

```json
{
  "source": "zendesk",
  "externalId": "4821",
  "sourceUrl": "https://example.zendesk.com/agent/tickets/4821",
  "title": "Booking page shows the wrong time zone",
  "description": "Patients in Arizona see times one hour off.",
  "steps": "1. Set clinic time zone to America/Phoenix\n2. Open the booking page",
  "expected": "Times match the clinic's local time",
  "actual": "Times are one hour later",
  "criteria": "Times match the clinic time zone all year",
  "priority": "High",
  "project": "Booking Widget Integration",
  "module": "Appointments",
  "files": "src/booking/time.js",
  "repoUrl": "https://github.com/prosper-health/booking-widget",
  "reporter": { "name": "Jane Doe", "email": "jane@example-clinic.com" },
  "customer": "Example Clinic",
  "tags": ["booking"],
  "receivedAt": "2026-11-28T15:04:00Z",
  "score": { "value": 82, "recommendation": "agent", "by": "its" }
}
```

Only `title` (or `subject`) is required. `priority` accepts Low/Medium/High/Critical, P0–P3, Urgent and Normal. `project` is matched by name; `projectId` also works. `score` is optional: a score from your own Intelligent Ticketing System is shown next to the board's score for comparison.

Response `202`: `{ "accepted": 1, "results": [ { "index": 0, "id": "t-…", "created": true } ] }`. Status `207` means some tickets in the batch were invalid; each has an `error`.

**Idempotent:** sending the same `source` + `externalId` again updates the ticket's content (and rescoring if undecided) instead of creating a duplicate. It never undoes a routing decision made on the board.

### Read the decision back

```
GET https://<board>/api/tickets?source=zendesk&externalId=4821
GET https://<board>/api/tickets?id=t-…
x-intake-key: <TICKET_INTAKE_KEY>
```

```json
{
  "id": "t-…", "status": "routed",
  "score": { "value": 85, "recommendation": "agent", "blocked": [] },
  "routing": { "decision": "agent", "recommended": "agent", "overridden": false, "by": "Asif", "at": "…", "taskId": "…" },
  "task": { "id": "…", "title": "…", "status": "testing", "assignee": "…", "reviewStatus": "pending", "prUrl": "https://github.com/…/pull/14" }
}
```

`status` is `new`, `scored`, `routed` or `dismissed`. Poll this to update the original ticket (for example, post the PR link back into Zendesk).

## Connecting other tools

Any tool that can send an HTTP POST with a custom JSON body and header can call the API directly. Others connect through a small adapter, such as your Intelligent Ticketing System, that maps their payload to the format above.

- **Zendesk:** Admin Center → Webhooks: create a webhook to `/api/tickets` (POST, JSON) with an `x-intake-key` header, then a trigger that notifies it with a JSON body using placeholders (make sure free-text values are JSON-escaped), e.g. `{"source":"zendesk","externalId":"{{ticket.id}}","title":"{{ticket.title}}","description":"{{ticket.description}}","priority":"{{ticket.priority}}","sourceUrl":"{{ticket.link}}","reporter":{"name":"{{ticket.requester.name}}","email":"{{ticket.requester.email}}"}}`.
- **Freshdesk, Jira / Jira Align, HubSpot, GoHighLevel:** use their automation webhooks if they allow a custom body and header; otherwise route through your adapter. Keep `source` stable per system (`freshdesk`, `jira`, `hubspot`, `ghl`) and send that system's ticket ID as `externalId`.
- **curl test:**

```
curl -X POST https://<board>/api/tickets -H "x-intake-key: <key>" -H "Content-Type: application/json" -d "{\"source\":\"test\",\"externalId\":\"1\",\"title\":\"Typo on the intake form submit button\"}"
```

On Windows PowerShell, use `curl.exe` or `Invoke-RestMethod`.
