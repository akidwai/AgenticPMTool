// POST /api/agent-run
// Starts the Claude Code GitHub Actions workflow for one board task.
// Body: { passphrase, repo, baseBranch?, taskId, title, brief, mode?, reviseBranch? }  mode: 'claude' (default) | 'dry_run'
// reviseBranch: an earlier run's hfh-agent/<key> branch. The workflow then runs on that branch and pushes
// the agent's follow-up changes to the same pull request instead of opening a new one.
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

    const mode = body.mode === undefined || body.mode === '' ? 'claude' : body.mode;
    if (!L.MODES.includes(mode)) return L.send(res, 400, { error: 'mode must be "claude" or "dry_run".' });

    const revise = typeof body.reviseBranch === 'string' ? body.reviseBranch.trim() : '';
    if (revise && !L.AGENT_BRANCH_RE.test(revise)) return L.send(res, 400, { error: 'reviseBranch must be an agent branch (hfh-agent/<run key>).' });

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
      // Only send `mode` for dry runs so older workflow files without that input keep working for real runs.
      body: JSON.stringify({ ref: revise || base, inputs: { run_key: runKey, task_title: title, brief, ...(mode === 'dry_run' ? { mode } : {}) } })
    }, fetchImpl);
    if (!dispatch.ok) {
      const unexpected = dispatch.status === 422 && /unexpected inputs/i.test(dispatch.data?.message || '');
      return L.send(res, 502, { error: unexpected ? 'This repository has an older hfh-agent.yml without dry-run support. Copy the latest agent-workflow/hfh-agent.yml into it.' : L.ghError(dispatch, 'Starting the agent workflow') });
    }

    return L.send(res, 202, {
      runKey,
      repo: repo.full,
      baseBranch: base,
      branch: revise || L.agentBranch(runKey),
      revision: !!revise,
      mode,
      workflowUrl: `https://github.com/${repo.full}/actions/workflows/${cfg.workflow}`,
      startedAt: new Date().toISOString()
    });
  };
}

module.exports = create();
module.exports.create = create;
