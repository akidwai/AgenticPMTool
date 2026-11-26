// POST /api/agent-run
// Starts the Claude Code GitHub Actions workflow for one board task.
// Body: { passphrase, repo, baseBranch?, taskId, title, brief }
const L = require('./_lib');

function create(env = process.env, fetchImpl = fetch) {
  return async function handler(req, res) {
    if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return L.send(res, 405, { error: 'Use POST.' }); }
    const cfg = L.config(env);
    if (cfg.error) return L.send(res, 503, { error: cfg.error });
    const body = L.readBody(req);
    if (!body) return L.send(res, 400, { error: 'Request body must be JSON.' });
    if (!L.checkPass(body.passphrase, cfg.passphrase)) return L.send(res, 401, { error: 'Incorrect agent run passphrase.' });

    const repo = L.parseRepo(body.repo);
    if (!repo) return L.send(res, 400, { error: 'Set a GitHub repository URL on the task first.' });
    if (!L.isAllowed(repo, cfg)) return L.send(res, 403, { error: `${repo.full} is not in AGENT_ALLOWED_REPOS.` });

    const title = typeof body.title === 'string' ? body.title.trim().replace(/\s+/g, ' ') : '';
    const brief = typeof body.brief === 'string' ? body.brief.trim() : '';
    if (!title || title.length > L.MAX_TITLE) return L.send(res, 400, { error: `Task title is required (max ${L.MAX_TITLE} characters).` });
    if (!brief) return L.send(res, 400, { error: 'The agent brief is empty.' });
    if (brief.length > L.MAX_BRIEF) return L.send(res, 400, { error: `The agent brief is too long (max ${L.MAX_BRIEF} characters).` });

    let base = typeof body.baseBranch === 'string' ? body.baseBranch.trim() : '';
    if (base && !L.BRANCH_RE.test(base)) return L.send(res, 400, { error: 'Base branch name is not valid.' });
    if (!base) {
      const info = await L.gh(cfg, `/repos/${repo.full}`, {}, fetchImpl);
      if (!info.ok) return L.send(res, 502, { error: L.ghError(info, 'Reading the repository') });
      base = info.data.default_branch;
    }

    const runKey = L.newRunKey();
    const dispatch = await L.gh(cfg, `/repos/${repo.full}/actions/workflows/${encodeURIComponent(cfg.workflow)}/dispatches`, {
      method: 'POST',
      body: JSON.stringify({ ref: base, inputs: { run_key: runKey, task_title: title, brief } })
    }, fetchImpl);
    if (!dispatch.ok) return L.send(res, 502, { error: L.ghError(dispatch, 'Starting the agent workflow') });

    return L.send(res, 202, {
      runKey,
      repo: repo.full,
      baseBranch: base,
      branch: L.agentBranch(runKey),
      workflowUrl: `https://github.com/${repo.full}/actions/workflows/${cfg.workflow}`,
      startedAt: new Date().toISOString()
    });
  };
}

module.exports = create();
module.exports.create = create;
