// GET /api/pr-check?repo=owner/name&key=<7-character task key>
// The board polls this to find the pull request for a task and the result of the
// "HFH requirements check" on its latest commit. Read-only; repos must be in AGENT_ALLOWED_REPOS or PR_CHECK_REPOS.
const L = require('./_lib');
const P = require('./_prcheck');

const MAX_REPORT = 6000;

// Latest "HFH PR check" workflow run for this commit, and its "HFH requirements check" job.
async function checkFromActions(cfg, repo, sha, fetchImpl) {
  const wr = await L.gh(cfg, `/repos/${repo.full}/actions/runs?head_sha=${encodeURIComponent(sha)}&per_page=20`, {}, fetchImpl);
  if (!wr.ok) return null;
  const run = (wr.data?.workflow_runs || []).filter(r => r.name === P.WORKFLOW_NAME)
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || (b.run_attempt || 0) - (a.run_attempt || 0))[0];
  if (!run) return null;
  const jobs = await L.gh(cfg, `/repos/${repo.full}/actions/runs/${run.id}/jobs?per_page=20`, {}, fetchImpl);
  const job = jobs.ok ? (jobs.data?.jobs || []).find(j => j.name === P.CHECK_NAME) : null;
  if (job) return { status: job.status, conclusion: job.conclusion, url: job.html_url, completedAt: job.completed_at };
  // The job hasn't been created yet (earlier jobs still running): report the run's progress.
  return { status: run.status === 'completed' ? 'completed' : 'in_progress', conclusion: run.status === 'completed' ? run.conclusion : null, url: run.html_url, completedAt: null };
}

function create(env = process.env, fetchImpl = fetch) {
  return async function handler(req, res) {
    if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return L.send(res, 405, { error: 'Use GET.' }); }
    const cfg = L.config(env);
    if (cfg.error) return L.send(res, 503, { error: cfg.error });
    const url = new URL(req.url, 'http://localhost');
    const repo = L.parseRepo(url.searchParams.get('repo') || '');
    const key = (url.searchParams.get('key') || '').toUpperCase();
    if (!repo || !P.TASK_KEY_RE.test(key)) return L.send(res, 400, { error: 'repo and key (7 characters) are required.' });
    // Repos can be allowed for agent runs (AGENT_ALLOWED_REPOS) or only for pull request checks (PR_CHECK_REPOS).
    for (const r of String(env.PR_CHECK_REPOS || '').split(',')) if (r.trim()) cfg.allowed.add(r.trim().toLowerCase());
    if (!L.isAllowed(repo, cfg)) return L.send(res, 403, { error: `${repo.full} is not in AGENT_ALLOWED_REPOS or PR_CHECK_REPOS.` });

    const pulls = await L.gh(cfg, `/repos/${repo.full}/pulls?state=all&sort=updated&direction=desc&per_page=50`, {}, fetchImpl);
    if (!pulls.ok) return L.send(res, 502, { error: L.ghError(pulls, 'Reading pull requests') });
    const p = (pulls.data || []).find(x => { const l = P.linkFromPull(x.head?.ref, x.title); return l && l.key === key; });
    if (!p) return L.send(res, 200, { found: false, branch: null, check: null, pr: null });

    const pr = { number: p.number, url: p.html_url, title: p.title, state: p.merged_at ? 'merged' : p.state, draft: !!p.draft, branch: p.head?.ref || '', sha: p.head?.sha || '' };
    let check = null, report = '';
    const runs = await L.gh(cfg, `/repos/${repo.full}/commits/${pr.sha}/check-runs?check_name=${encodeURIComponent(P.CHECK_NAME)}&per_page=5`, {}, fetchImpl);
    if (runs.ok) {
      const c = (runs.data?.check_runs || []).sort((a, b) => String(b.started_at).localeCompare(String(a.started_at)))[0];
      if (c) check = { status: c.status, conclusion: c.conclusion, url: c.html_url, completedAt: c.completed_at };
    } else {
      // Fine-grained tokens have no Checks permission, so private repositories can't list check runs.
      // The check is a GitHub Actions job, so read the same result through Actions (read-only).
      check = await checkFromActions(cfg, repo, pr.sha, fetchImpl);
    }
    const comments = await L.gh(cfg, `/repos/${repo.full}/issues/${pr.number}/comments?per_page=100`, {}, fetchImpl);
    if (comments.ok) {
      const c = (comments.data || []).filter(x => String(x.body || '').includes(P.MARKER)).pop();
      if (c) report = String(c.body).replace(P.MARKER, '').trim().slice(0, MAX_REPORT);
    }
    return L.send(res, 200, { found: true, pr, check, report });
  };
}

module.exports = create();
module.exports.create = create;
