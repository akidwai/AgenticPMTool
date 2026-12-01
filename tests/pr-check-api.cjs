// Tests /api/pr-brief and /api/pr-check with mocked Supabase and GitHub. Run: node tests/pr-check-api.cjs
const assert = require('node:assert/strict');
const P = require('../api/_prcheck');
const brief = require('../api/pr-brief');
const check = require('../api/pr-check');

function mockRes() { return { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; }, json() { return JSON.parse(this.body); } }; }
function mockFetch(routes) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    calls.push({ url, opts });
    const hit = Object.entries(routes).find(([k]) => url.includes(k));
    const [status, data] = hit ? hit[1] : [404, { message: 'Not Found' }];
    return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(data) };
  };
  fn.calls = calls; return fn;
}
const call = async (h, req) => { const res = mockRes(); await h(req, res); return res; };
const get = (path, headers = {}) => ({ method: 'GET', url: path, headers });

(async () => {
  // Linking rules
  assert.deepEqual(P.linkFromPull('hfh/6a4ht8n-fix', ''), { key: '6A4HT8N' });
  assert.deepEqual(P.linkFromPull('hfh/6A4HT8N', ''), { key: '6A4HT8N' });
  assert.equal(P.linkFromPull('hfh/6A4HT8NX-fix', ''), null, 'key must be exactly 7 characters');
  assert.deepEqual(P.linkFromPull('feature/x', 'Fix [6a4ht8n] typo'), { key: '6A4HT8N' });
  assert.deepEqual(P.linkFromPull('hfh-agent/abcdef0123456789', ''), { run: 'abcdef0123456789' });
  assert.equal(P.linkFromPull('main', 'no key'), null);
  assert.equal(P.branchFor('6A4HT8N', 'Typo on the intake form: "Sumbit"!'), 'hfh/6A4HT8N-typo-on-the-intake-form-sumbit');

  // pr-brief
  const env = { PR_REVIEW_KEY: 'review-secret', SUPABASE_URL: 'https://sb.test', SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_k' };
  const H = { 'x-review-key': 'review-secret' };
  assert.equal((await call(brief.create({}, mockFetch({})), get('/api/pr-brief?repo=a/b&key=6A4HT8N', H))).statusCode, 503);
  assert.equal((await call(brief.create(env, mockFetch({})), get('/api/pr-brief?repo=a/b&key=6A4HT8N', { 'x-review-key': 'nope' }))).statusCode, 401);
  const noDb = await call(brief.create({ PR_REVIEW_KEY: 'review-secret' }, mockFetch({})), get('/api/pr-brief?repo=a/b&key=6A4HT8N', H));
  assert.equal(noDb.statusCode, 503); assert.match(noDb.json().error, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.equal((await call(brief.create(env, mockFetch({})), get('/api/pr-brief?repo=a/b&key=bad!', H))).statusCode, 400);
  const task = { id: 'mx9q2w6a4ht8n', title: 'Fix typo', description: 'd', status: 'inprogress', assignee: 'Alex Chen',
    delivery: { objective: 'o', criteria: 'Button says Submit', files: 'intake.html', constraints: 'c', commands: 'npm test', repoUrl: 'https://github.com/akidwai/AgenticPMTool', reviewer: 'm1' } };
  let f = mockFetch({ '/rest/v1/tasks': [200, [task, { ...task, id: 'zzzz6a4ht8x' }]], '/rest/v1/members': [200, [{ name: 'James Wright' }]] });
  let res = await call(brief.create(env, f), get('/api/pr-brief?repo=akidwai/AgenticPMTool&key=6a4ht8n', H));
  assert.equal(res.statusCode, 200, res.body);
  const b = res.json();
  assert.equal(b.key, '6A4HT8N'); assert.equal(b.criteria, 'Button says Submit'); assert.equal(b.commands, 'npm test');
  assert.equal(b.reviewer, 'James Wright'); assert.equal(b.repoMatches, true);
  assert.match(f.calls[0].url, /id=ilike\.\*6a4ht8n/);
  res = await call(brief.create(env, f), get('/api/pr-brief?repo=other/repo&key=6A4HT8N', H));
  assert.equal(res.json().repoMatches, false);
  res = await call(brief.create(env, mockFetch({ '/rest/v1/tasks': [200, []] })), get('/api/pr-brief?repo=a/b&key=6A4HT8N', H));
  assert.equal(res.statusCode, 404);
  res = await call(brief.create(env, mockFetch({ '/rest/v1/tasks': [200, [task, { ...task, id: 'other6a4ht8n' }]] })), get('/api/pr-brief?repo=a/b&key=6A4HT8N', H));
  assert.equal(res.statusCode, 409);
  f = mockFetch({ '/rest/v1/tasks': [200, [task]], '/rest/v1/members': [200, []] });
  res = await call(brief.create(env, f), get('/api/pr-brief?repo=a/b&run=abcdef0123456789', H));
  assert.equal(res.statusCode, 200);
  assert.match(f.calls[0].url, /delivery->agentRun->>key=eq\.abcdef0123456789/);

  // pr-check
  const genv = { GITHUB_TOKEN: 'ghp', AGENT_RUN_PASSPHRASE: 'p', AGENT_ALLOWED_REPOS: 'akidwai/AgenticPMTool' };
  assert.equal((await call(check.create(genv, mockFetch({})), get('/api/pr-check?repo=evil/repo&key=6A4HT8N'))).statusCode, 403);
  const viaList = await call(check.create({ ...genv, AGENT_ALLOWED_REPOS: 'akidwai/agent-sandbox', PR_CHECK_REPOS: 'akidwai/AgenticPMTool' }, mockFetch({ '/pulls?': [200, []] })), get('/api/pr-check?repo=akidwai/AgenticPMTool&key=6A4HT8N'));
  assert.equal(viaList.statusCode, 200, 'PR_CHECK_REPOS allows a repo for checks only');
  assert.equal((await call(check.create(genv, mockFetch({})), get('/api/pr-check?repo=akidwai/AgenticPMTool&key=x'))).statusCode, 400);
  const pulls = [
    { number: 3, html_url: 'https://github.com/akidwai/AgenticPMTool/pull/3', title: 'Other', state: 'open', head: { ref: 'hfh/AAAAAAA-x', sha: 's3' } },
    { number: 4, html_url: 'https://github.com/akidwai/AgenticPMTool/pull/4', title: 'Fix typo', state: 'open', draft: false, head: { ref: 'hfh/6A4HT8N-fix-typo', sha: 'abc123' } }
  ];
  f = mockFetch({
    '/pulls?': [200, pulls],
    '/commits/abc123/check-runs': [200, { check_runs: [{ status: 'completed', conclusion: 'failure', html_url: 'https://github.com/c/1', started_at: '2026-12-01T10:00:00Z' }, { status: 'completed', conclusion: 'success', html_url: 'https://github.com/c/2', started_at: '2026-12-01T11:00:00Z' }] }],
    '/issues/4/comments': [200, [{ body: 'hello' }, { body: P.MARKER + '\n## HFH requirements check: ✅ Ready' }]]
  });
  res = await call(check.create(genv, f), get('/api/pr-check?repo=akidwai/AgenticPMTool&key=6a4ht8n'));
  const c = res.json();
  assert.equal(c.found, true); assert.equal(c.pr.number, 4); assert.equal(c.pr.sha, 'abc123');
  assert.equal(c.check.conclusion, 'success', 'latest check run wins');
  assert.match(c.report, /^## HFH requirements check/);
  assert.ok(f.calls.some(x => x.url.includes('check_name=HFH%20requirements%20check')));
  res = await call(check.create(genv, mockFetch({ '/pulls?': [200, pulls] })), get('/api/pr-check?repo=akidwai/AgenticPMTool&key=BBBBBBB'));
  assert.deepEqual(res.json(), { found: false, branch: null, check: null, pr: null });
  res = await call(check.create(genv, mockFetch({ '/pulls?': [200, [{ ...pulls[1], merged_at: '2026-12-01' }]], '/check-runs': [200, { check_runs: [] }], '/comments': [200, []] })), get('/api/pr-check?repo=akidwai/AgenticPMTool&key=6A4HT8N'));
  assert.equal(res.json().pr.state, 'merged'); assert.equal(res.json().check, null);

  // Private repo with a fine-grained token: check-runs is forbidden, so the result comes from Actions.
  const fpulls = [{ ...pulls[1], head: { ref: 'hfh/6A4HT8N-fix', sha: 'sha9' } }];
  f = mockFetch({
    '/pulls?': [200, fpulls],
    '/check-runs': [403, { message: 'Resource not accessible by personal access token' }],
    '/actions/runs?head_sha=sha9': [200, { workflow_runs: [
      { id: 10, name: 'Web production builds', status: 'completed', conclusion: 'success', created_at: '2026-12-03T10:05:00Z' },
      { id: 11, name: 'HFH PR check', status: 'completed', conclusion: 'failure', created_at: '2026-12-03T10:00:00Z', html_url: 'https://github.com/r/11' },
      { id: 12, name: 'HFH PR check', status: 'completed', conclusion: 'success', created_at: '2026-12-03T10:10:00Z', html_url: 'https://github.com/r/12' }] }],
    '/actions/runs/12/jobs': [200, { jobs: [{ name: 'Find the board task', status: 'completed', conclusion: 'success' }, { name: 'HFH requirements check', status: 'completed', conclusion: 'success', html_url: 'https://github.com/j/99', completed_at: 'x' }] }],
    '/comments': [200, []]
  });
  res = await call(check.create({ ...genv, PR_CHECK_REPOS: 'Healthforcehub/vela-all' }, f), get('/api/pr-check?repo=Healthforcehub/vela-all&key=6A4HT8N'));
  assert.deepEqual(res.json().check, { status: 'completed', conclusion: 'success', url: 'https://github.com/j/99', completedAt: 'x' }, 'latest HFH PR check run, its requirements job');
  f = mockFetch({ '/pulls?': [200, fpulls], '/check-runs': [403, {}], '/actions/runs?head_sha=sha9': [200, { workflow_runs: [{ id: 13, name: 'HFH PR check', status: 'in_progress', conclusion: null, created_at: 'z', html_url: 'https://github.com/r/13' }] }], '/actions/runs/13/jobs': [200, { jobs: [{ name: 'Find the board task', status: 'in_progress' }] }], '/comments': [200, []] });
  res = await call(check.create({ ...genv, PR_CHECK_REPOS: 'Healthforcehub/vela-all' }, f), get('/api/pr-check?repo=Healthforcehub/vela-all&key=6A4HT8N'));
  assert.equal(res.json().check.status, 'in_progress');
  f = mockFetch({ '/pulls?': [200, fpulls], '/check-runs': [403, {}], '/actions/runs?head_sha=sha9': [200, { workflow_runs: [] }], '/comments': [200, []] });
  res = await call(check.create({ ...genv, PR_CHECK_REPOS: 'Healthforcehub/vela-all' }, f), get('/api/pr-check?repo=Healthforcehub/vela-all&key=6A4HT8N'));
  assert.equal(res.json().check, null);

  console.log('Passed: Actions fallback for private repos, pull request linking rules, branch names, brief auth/lookup/ambiguity/repo match/agent runs, check lookup, latest check run, report comment, not found, merged.');
})().catch(e => { console.error(e); process.exit(1); });
