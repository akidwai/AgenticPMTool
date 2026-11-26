// GET /api/agent-status?repo=owner/name&key=<runKey>
// Header: x-agent-passphrase
// Returns the workflow run state and, once finished, the draft PR the agent opened.
const L = require('./_lib');

const MAX_SUMMARY = 8000;

function create(env = process.env, fetchImpl = fetch) {
  return async function handler(req, res) {
    if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return L.send(res, 405, { error: 'Use GET.' }); }
    const cfg = L.config(env);
    if (cfg.error) return L.send(res, 503, { error: cfg.error });
    if (!L.checkPass(req.headers['x-agent-passphrase'], cfg.passphrase)) return L.send(res, 401, { error: 'Incorrect agent run passphrase.' });

    const url = new URL(req.url, 'http://localhost');
    const repo = L.parseRepo(url.searchParams.get('repo') || '');
    const key = url.searchParams.get('key') || '';
    if (!repo || !L.RUN_KEY_RE.test(key)) return L.send(res, 400, { error: 'repo and key are required.' });
    if (!L.isAllowed(repo, cfg)) return L.send(res, 403, { error: `${repo.full} is not in AGENT_ALLOWED_REPOS.` });

    const runs = await L.gh(cfg, `/repos/${repo.full}/actions/workflows/${encodeURIComponent(cfg.workflow)}/runs?event=workflow_dispatch&per_page=50`, {}, fetchImpl);
    if (!runs.ok) return L.send(res, 502, { error: L.ghError(runs, 'Reading workflow runs') });
    const title = L.runTitle(key);
    const run = (runs.data.workflow_runs || []).find(r => r.display_title === title || r.name === title) || null;

    let pr = null;
    if (run && run.status === 'completed') {
      const branch = L.agentBranch(key);
      const pulls = await L.gh(cfg, `/repos/${repo.full}/pulls?state=all&per_page=5&head=${encodeURIComponent(`${repo.owner}:${branch}`)}`, {}, fetchImpl);
      if (!pulls.ok) return L.send(res, 502, { error: L.ghError(pulls, 'Reading pull requests') });
      const p = (pulls.data || [])[0];
      if (p) {
        pr = {
          url: p.html_url,
          number: p.number,
          state: p.merged_at ? 'merged' : p.state,
          draft: !!p.draft,
          branch: p.head?.ref || branch,
          sha: p.head?.sha || '',
          summary: String(p.body || '').slice(0, MAX_SUMMARY)
        };
      }
    }

    return L.send(res, 200, {
      found: !!run,
      status: run ? run.status : 'pending',
      conclusion: run ? run.conclusion : null,
      runUrl: run ? run.html_url : null,
      boardStatus: L.boardStatus(run, pr),
      pr
    });
  };
}

module.exports = create();
module.exports.create = create;
