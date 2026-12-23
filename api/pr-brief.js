// GET /api/pr-brief?repo=owner/name&key=<7-character task key>   (or &run=<agent run key>)
// Header: x-review-key (PR_REVIEW_KEY). Used by the hfh-pr-check GitHub workflow to read the
// task's requirements: objective, acceptance criteria, files, constraints and verification commands.
const L = require('./_lib');
const T = require('./_tickets');
const P = require('./_prcheck');

function create(env = process.env, fetchImpl = fetch) {
  return async function handler(req, res) {
    if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return L.send(res, 405, { error: 'Use GET.' }); }
    const reviewKey = String(env.PR_REVIEW_KEY || '').trim();
    if (!reviewKey) return L.send(res, 503, { error: 'Pull request checks are not configured. Set PR_REVIEW_KEY in Vercel.' });
    if (!L.checkPass(req.headers['x-review-key'], reviewKey)) return L.send(res, 401, { error: 'Missing or incorrect x-review-key header.' });

    const url = new URL(req.url, 'http://localhost');
    const repo = L.parseRepo(url.searchParams.get('repo') || '');
    const key = (url.searchParams.get('key') || '').toUpperCase();
    const run = url.searchParams.get('run') || '';
    if (!repo || (!P.TASK_KEY_RE.test(key) && !L.RUN_KEY_RE.test(run))) return L.send(res, 400, { error: 'Pass repo and either key (7 characters) or run.' });

    // Board data is limited to signed-in team members, so the server reads it with the server-only key.
    const sbKey = String(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_KEY || '').trim();
    if (!sbKey) return L.send(res, 503, { error: 'Pull request checks are not configured. Set SUPABASE_SERVICE_ROLE_KEY in Vercel.' });
    const cfg = { sbUrl: (env.SUPABASE_URL || T.DEFAULT_SB_URL).replace(/\/$/, ''), sbKey };
    const filter = P.TASK_KEY_RE.test(key) ? 'id=ilike.*' + key.toLowerCase() : 'delivery->agentRun->>key=eq.' + run;
    const r = await T.sbFetch(cfg, 'tasks?select=id,title,description,status,assignee,delivery&' + filter, {}, fetchImpl);
    if (!r.ok) return L.send(res, 502, { error: 'Reading tasks failed (' + r.status + ').' });
    // ilike is case-insensitive and matches the end of the id; confirm the exact 7-character suffix.
    const rows = (r.data || []).filter(t => !key || String(t.id).slice(-7).toUpperCase() === key);
    if (!rows.length) return L.send(res, 404, { error: `No board task matches ${key || 'run ' + run}. Check the key on the task card.` });
    if (rows.length > 1) return L.send(res, 409, { error: `More than one task matches ${key}. Put the full link in the pull request description and ask the board owner.` });

    const t = rows[0], d = t.delivery || {};
    let reviewer = '';
    if (d.reviewer) {
      const m = await T.sbFetch(cfg, 'members?select=name&id=eq.' + encodeURIComponent(d.reviewer), {}, fetchImpl);
      if (m.ok) reviewer = m.data?.[0]?.name || '';
    }
    const taskRepo = L.parseRepo(d.repoUrl || '');
    return L.send(res, 200, {
      taskId: t.id, key: String(t.id).slice(-7).toUpperCase(), title: t.title, status: t.status, assignee: t.assignee || '',
      description: String(t.description || '').slice(0, 8000), objective: String(d.objective || '').slice(0, 8000),
      criteria: String(d.criteria || '').slice(0, 8000), files: String(d.files || '').slice(0, 4000),
      constraints: String(d.constraints || '').slice(0, 8000), commands: String(d.commands || '').slice(0, 4000),
      reviewer, repoMatches: !taskRepo || taskRepo.full.toLowerCase() === repo.full.toLowerCase(), taskRepo: taskRepo ? taskRepo.full : ''
    });
  };
}

module.exports = create();
module.exports.create = create;
