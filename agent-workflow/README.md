# Agent runs: setup

"Run Agent on GitHub" in a work item starts Claude Code in GitHub Actions on the item's repository. Claude edits the code, the workflow pushes `hfh-agent/<run key>` and opens a **draft PR**, and the board puts the PR, summary and run log into completion evidence and sends the item to the reviewer.

```
Board (browser) ──POST /api/agent-run──▶ Vercel function ──workflow_dispatch──▶ GitHub Actions (Claude Code)
      ▲                                                                                │
      └──── polls /api/agent-status every 20s ◀── run status + draft PR ◀──────────────┘
```

## 1. Each target repository (once per repo)

1. Copy `hfh-agent.yml` to `.github/workflows/hfh-agent.yml` on the default branch (or whichever branch agents start from).
2. **Settings → Secrets and variables → Actions:** add one credential for real runs:
   - `CLAUDE_CODE_OAUTH_TOKEN`: uses your Claude plan (Pro/Max), so no API credits are needed. Create it on your computer with `npx @anthropic-ai/claude-code setup-token` (Windows PowerShell: `npx.cmd ...`) and paste the token it prints.
   - or `ANTHROPIC_API_KEY`: uses prepaid Anthropic API credits.
   If both are set, the plan token is used. Dry runs need neither.
3. **Settings → Actions → General → Workflow permissions:** turn on "Allow GitHub Actions to create and approve pull requests".
4. Optional: add `HFH_AGENT_PR_TOKEN` (fine-grained PAT, Contents + Pull requests: write) if CI should run on agent PRs. PRs opened with the default token do not trigger other workflows.

## 2. Vercel (once)

Project → Settings → Environment Variables (Production), then redeploy:

| Variable | Value |
|---|---|
| `GITHUB_TOKEN` | Fine-grained PAT limited to the target repos: **Actions: Read and write**, **Pull requests: Read**, **Contents: Read**, Metadata: Read |
| `AGENT_RUN_PASSPHRASE` | Shared phrase teammates enter once per browser. Stops anyone with the public URL from starting runs. |
| `AGENT_ALLOWED_REPOS` | Comma-separated `owner/repo` list, e.g. `akidwai/hfh-booking-widget,akidwai/hfh-emr` |
| `AGENT_WORKFLOW_FILE` | Optional. Defaults to `hfh-agent.yml`. |

The Claude credential (plan token or API key) never touches Vercel or the browser. It lives only in the target repo's Actions secrets.

## Dry runs (free)

The confirmation box offers **Dry run: free pipeline test, no AI**. GitHub Actions adds one line to `HFH_AGENT_DRY_RUN.md`, opens a draft PR titled `[HFH agent dry run] ...`, and the board treats it like a real run: card status, PR evidence, and the review inbox. Use it to test the board, GitHub token, workflow and review flow without spending model usage. Close dry-run PRs without merging.

## 3. Using it

In a work item: set the **Repository URL**, a **Human reviewer** and **Acceptance criteria**, fill in the agent brief, then click **Run Agent on GitHub**. The card shows `Agent: Queued → Running → PR ready`. Outcomes:

- **PR ready:** draft PR + summary added as evidence; item moves to Testing and lands in the reviewer's inbox as an implementation review.
- **Needs human:** Claude made no changes (usually an unclear or blocked brief). Reviewer gets a question pointing at the run log.
- **Failed:** workflow failed, or GitHub never started it within 15 minutes. Reviewer gets a question with the run log link. The board shows the reason in red on the card and in the run panel: the failed step and the error message from the job log, read with the token's existing Actions read access. The run's **Annotations** show the same message (for example `401 Invalid bearer token` for a badly pasted plan token, or `Credit balance is too low` for an API key without credit).

Approving still requires the reviewer to sign off; merging the PR is done in GitHub.

## Security notes

- Claude runs with Read/Edit/Write and Bash inside the ephemeral Actions runner (needed to run verification commands). `git push`, `git commit` and `gh` are blocked for Claude, and checkout does not persist credentials; only the workflow's final step pushes.
- The job's token is limited to `contents: write` and `pull-requests: write` on that one repo.
- Runs only work on the hosted board (Vercel), not when the HTML file is opened from disk.

## Pull request requirements check (`hfh-pr-check.yml`)

This workflow checks pull requests opened by people against their board task before they can be merged.

**How developers use it**
1. Open the task on the board, go to **GitHub and completion evidence**, and click **Copy branch name** (for example `hfh/6A4HT8N-fix-intake-typo`). You can also put `[6A4HT8N]` in the pull request title instead. The key is the 7 characters on the task card.
2. Push the branch and open a pull request. The check runs on every push.
3. The check posts one comment showing:
   - whether the task's verification commands passed;
   - each acceptance criterion as met, not met or unclear, with evidence;
   - any risks it found.
   It fails if anything isn't met, tests fail, or there's a high risk.
4. The board finds the pull request by itself (every minute, or when you click **Check pull request now**). It shows **PR check: Passed / Changes needed / Running** on the card and records the result as evidence.
   - When the check passes, the task moves to Testing and the reviewer is asked to review.
   - New commits after an approval clear the approval.
   - Done is blocked until the latest commit passes.

**Setup for a repository**
1. Copy `hfh-pr-check.yml` to `.github/workflows/` on the default branch.
2. Add these Actions secrets:
   - `HFH_REVIEW_KEY`: the same value as `PR_REVIEW_KEY` in Vercel.
   - `CLAUDE_CODE_OAUTH_TOKEN`: or `ANTHROPIC_API_KEY`.
3. Add the repository to `PR_CHECK_REPOS` in Vercel (comma separated), or to `AGENT_ALLOWED_REPOS` if agents should also run there. If the repository belongs to another account or organization, also add a token for it named `GITHUB_TOKEN_<OWNER>`, for example `GITHUB_TOKEN_HEALTHFORCEHUB`. That token needs read-only Actions, Issues and Pull requests (fine-grained tokens have no Checks permission; the board reads the check result through Actions), plus Actions write if agents should run. Redeploy.
3b. Add the repository variable `HFH_VERIFY_COMMANDS` (for example `npm ci && npm test`). Only set `HFH_USE_BOARD_COMMANDS=true` for repositories whose code is public anyway. Until the board has sign-in, anyone who can open it could edit a task's commands.
4. Go to **Settings > Branches > Add rule** for `main`. Turn on **Require status checks to pass before merging** and select **HFH requirements check**. This is free for public repositories; private repositories need GitHub Team.

**Security**
- Pull requests from forks are skipped; they never receive your secrets.
- The verification commands come from the board task. They run in a separate job with read-only access and no secrets.
- Claude can read the code but can't edit, commit or push.
