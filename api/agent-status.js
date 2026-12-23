// GET /api/agent-status?repo=owner/name&key=<runKey>[&branch=hfh-agent/<earlier key>]
// branch: for a revision run, the existing agent branch whose pull request it updates.
// Header: x-agent-passphrase
// Returns the workflow run state and, once finished, the draft PR the agent opened.
const L = require('./_lib');

const MAX_SUMMARY = 8000;
const MAX_REASON = 300;

// Lines GitHub writes for every failed step; they say nothing about why.
const GENERIC_ERROR = /^(Process completed with exit code \d+\.?|The operation was canceled\.?)$/i;

// Pulls the last meaningful "##[error]" line out of a job log, e.g. the
// "Report Claude error" step's message. Secrets are already masked by GitHub.
function errorFromLog(text) {
  const lines = String(text || '').split(/\r?\n/)
    .map(l => { const m = l.match(/##\[error\](.*)$/); return m ? m[1].replace(/[\u0000-\u001f\u007f]/g, ' ').trim() : ''; })
    .filter(l => l && !GENERIC_ERROR.test(l));
  return lines.length ? lines[lines.length - 1].slice(0, MAX_REASON) : '';
}

// Why a finished run failed: the failed step and, if the token can read logs, the error message.
// Never throws; a missing detail just leaves that field empty.
async function failureDetails(cfg, repo, run, fetchImpl) {
  const out = { step: '', message: '' };
  if (run.conclusion === 'cancelled') out.message = 'The run was cancelled.';
  if (run.conclusion === 'timed_out') out.message = 'The run hit its time limit.';
  if (!run.id) return out;
  try {
    const jobs = await L.gh(cfg, `/repos/${repo.full}/actions/runs/${run.id}/jobs?per_page=20`, {}, fetchImpl);
    const list = jobs.ok ? (jobs.data?.jobs || []) : [];
    const job = list.find(j => j.conclusion === 'failure') || list.find(j => j.conclusion && j.conclusion !== 'success');
    if (!job) return out;
    out.step = String((job.steps || []).find(s => s.conclusion === 'failure')?.name || '').slice(0, 120);
    const logs = await L.gh(cfg, `/repos/${repo.full}/actions/jobs/${job.id}/logs`, {}, fetchImpl);
    if (logs.ok) out.message = errorFromLog(typeof logs.data === 'string' ? logs.data : typeof logs.data?.message === 'string' ? logs.data.message : '') || out.message;
  } catch { /* keep what we have */ }
  return out;
}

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
    const reviseBranch = url.searchParams.get('branch') || '';
    if (reviseBranch && !L.AGENT_BRANCH_RE.test(reviseBranch)) return L.send(res, 400, { error: 'branch must be an agent branch (hfh-agent/<run key>).' });
    if (!L.isAllowed(repo, cfg)) return L.send(res, 403, { error: `${repo.full} is not in AGENT_ALLOWED_REPOS.` });

    const runs = await L.gh(cfg, `/repos/${repo.full}/actions/workflows/${encodeURIComponent(cfg.workflow)}/runs?event=workflow_dispatch&per_page=50`, {}, fetchImpl);
    if (!runs.ok) return L.send(res, 502, { error: L.ghError(runs, 'Reading workflow runs') });
    const title = L.runTitle(key);
    const run = (runs.data.workflow_runs || []).find(r => r.display_title === title || r.name === title) || null;

    let pr = null;
    if (run && run.status === 'completed') {
      const branch = reviseBranch || L.agentBranch(key);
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

    const boardStatus = L.boardStatus(run, pr);
    const failure = boardStatus === 'failed' ? await failureDetails(cfg, repo, run, fetchImpl) : null;

    return L.send(res, 200, {
      found: !!run,
      status: run ? run.status : 'pending',
      conclusion: run ? run.conclusion : null,
      runUrl: run ? run.html_url : null,
      boardStatus,
      failure,
      pr
    });
  };
}

module.exports = create();
module.exports.create = create;
module.exports.errorFromLog = errorFromLog;
