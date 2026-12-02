// Tests the Vercel agent endpoints with a mocked GitHub API. Run: node tests/agent-api.cjs
const assert = require('node:assert/strict');
const L = require('../api/_lib');
const runApi = require('../api/agent-run');
const statusApi = require('../api/agent-status');

const env = { GITHUB_TOKEN: 'ghp_test', AGENT_RUN_PASSPHRASE: 'open sesame', AGENT_ALLOWED_REPOS: 'akidwai/target-repo, other/repo' };

function mockRes() {
  return { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; }, json() { return JSON.parse(this.body); } };
}
function mockFetch(routes) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    calls.push({ url, opts });
    const key = `${opts.method || 'GET'} ${url.replace('https://api.github.com', '')}`;
    const hit = Object.entries(routes).find(([k]) => key.startsWith(k));
    const [status, data] = hit ? hit[1] : [404, { message: 'Not Found' }];
    return { ok: status >= 200 && status < 300, status, text: async () => (data === undefined ? '' : JSON.stringify(data)) };
  };
  fn.calls = calls;
  return fn;
}
async function call(handler, req) { const res = mockRes(); await handler(req, res); return res; }

(async () => {
  // Pure helpers
  assert.equal(L.parseRepo('https://github.com/akidwai/target-repo').full, 'akidwai/target-repo');
  assert.equal(L.parseRepo('https://github.com/akidwai/target-repo.git').full, 'akidwai/target-repo');
  assert.equal(L.parseRepo('https://github.com/akidwai/target-repo/tree/main/src').full, 'akidwai/target-repo');
  assert.equal(L.parseRepo('akidwai/target-repo').full, 'akidwai/target-repo');
  assert.equal(L.parseRepo('https://gitlab.com/a/b'), null);
  assert.equal(L.parseRepo('a/..'), null);
  assert.ok(L.RUN_KEY_RE.test(L.newRunKey()));
  assert.ok(L.BRANCH_RE.test('main') && L.BRANCH_RE.test('release/2026.11'));
  assert.ok(!L.BRANCH_RE.test('bad..branch') && !L.BRANCH_RE.test('x; rm -rf /') && !L.BRANCH_RE.test('ends/'));
  assert.equal(L.boardStatus(null, null), 'queued');
  assert.equal(L.boardStatus({ status: 'in_progress' }, null), 'running');
  assert.equal(L.boardStatus({ status: 'completed', conclusion: 'success' }, {}), 'completed');
  assert.equal(L.boardStatus({ status: 'completed', conclusion: 'success' }, null), 'needs_human');
  assert.equal(L.boardStatus({ status: 'completed', conclusion: 'cancelled' }, {}), 'failed');

  // agent-run
  const good = { passphrase: 'open sesame', repo: 'https://github.com/akidwai/target-repo', title: 'Add  booking\nwidget', brief: '# Task\nDo it', taskId: 't1' };
  let f = mockFetch({});
  assert.equal((await call(runApi.create(env, f), { method: 'GET' })).statusCode, 405);
  assert.equal((await call(runApi.create({}, f), { method: 'POST', body: good })).statusCode, 503);
  assert.equal((await call(runApi.create(env, f), { method: 'POST', body: { ...good, passphrase: 'nope' } })).statusCode, 401);
  assert.equal((await call(runApi.create(env, f), { method: 'POST', body: { ...good, repo: 'https://github.com/evil/repo' } })).statusCode, 403);
  assert.equal((await call(runApi.create(env, f), { method: 'POST', body: { ...good, brief: '  ' } })).statusCode, 400);
  assert.equal((await call(runApi.create(env, f), { method: 'POST', body: { ...good, brief: 'x'.repeat(L.MAX_BRIEF + 1) } })).statusCode, 400);
  assert.equal((await call(runApi.create(env, f), { method: 'POST', body: { ...good, baseBranch: 'a..b' } })).statusCode, 400);
  assert.equal((await call(runApi.create(env, f), { method: 'POST', body: 'not json' })).statusCode, 400);
  assert.equal(f.calls.length, 0, 'rejected requests must not reach GitHub');

  f = mockFetch({ 'GET /repos/akidwai/target-repo': [200, { default_branch: 'main' }], 'POST /repos/akidwai/target-repo/actions/workflows/hfh-agent.yml/dispatches': [204, undefined] });
  let res = await call(runApi.create(env, f), { method: 'POST', body: good });
  assert.equal(res.statusCode, 202);
  const started = res.json();
  assert.equal(started.baseBranch, 'main');
  assert.equal(started.branch, `hfh-agent/${started.runKey}`);
  const dispatched = JSON.parse(f.calls[1].opts.body);
  assert.equal(dispatched.ref, 'main');
  assert.deepEqual(dispatched.inputs, { run_key: started.runKey, task_title: 'Add booking widget', brief: '# Task\nDo it' });
  assert.equal(f.calls[1].opts.headers.Authorization, 'Bearer ghp_test');
  assert.ok(!res.body.includes('ghp_test'), 'token must never be returned');

  assert.equal(started.mode, 'claude');
  assert.equal('mode' in dispatched.inputs, false, 'real runs do not send mode (older workflows keep working)');

  // Dry runs pass mode through; unknown modes are rejected before GitHub.
  assert.equal((await call(runApi.create(env, mockFetch({})), { method: 'POST', body: { ...good, mode: 'yolo' } })).statusCode, 400);
  f = mockFetch({ 'POST /repos/akidwai/target-repo/actions/workflows/hfh-agent.yml/dispatches': [204, undefined] });
  res = await call(runApi.create(env, f), { method: 'POST', body: { ...good, baseBranch: 'main', mode: 'dry_run' } });
  assert.equal(res.statusCode, 202);
  assert.equal(res.json().mode, 'dry_run');
  assert.equal(JSON.parse(f.calls[0].opts.body).inputs.mode, 'dry_run');
  f = mockFetch({ 'POST /repos/akidwai/target-repo/actions/workflows/hfh-agent.yml/dispatches': [422, { message: 'Unexpected inputs provided: ["mode"]' }] });
  res = await call(runApi.create(env, f), { method: 'POST', body: { ...good, baseBranch: 'main', mode: 'dry_run' } });
  assert.match(res.json().error, /older hfh-agent\.yml/);

  f = mockFetch({ 'POST /repos/akidwai/target-repo/actions/workflows/hfh-agent.yml/dispatches': [204, undefined] });
  res = await call(runApi.create(env, f), { method: 'POST', body: JSON.stringify({ ...good, baseBranch: 'develop' }) });
  assert.equal(res.statusCode, 202);
  assert.equal(f.calls.length, 1, 'explicit base branch skips the repo lookup');
  assert.equal(JSON.parse(f.calls[0].opts.body).ref, 'develop');

  f = mockFetch({ 'GET /repos/akidwai/target-repo': [200, { default_branch: 'main' }] });
  res = await call(runApi.create(env, f), { method: 'POST', body: good });
  assert.equal(res.statusCode, 502);
  assert.match(res.json().error, /hfh-agent\.yml exists/);

  // agent-status
  const key = 'abcdef0123456789';
  const req = (q, pass = 'open sesame') => ({ method: 'GET', url: `/api/agent-status?${q}`, headers: { 'x-agent-passphrase': pass } });
  const q = `repo=akidwai%2Ftarget-repo&key=${key}`;
  const runsPath = 'GET /repos/akidwai/target-repo/actions/workflows/hfh-agent.yml/runs';
  const pullsPath = 'GET /repos/akidwai/target-repo/pulls';
  const run = (status, conclusion) => ({ workflow_runs: [{ display_title: 'HFH agent other', status: 'completed' }, { display_title: `HFH agent ${key}`, status, conclusion, html_url: 'https://github.com/akidwai/target-repo/actions/runs/1' }] });

  assert.equal((await call(statusApi.create(env, mockFetch({})), req(q, 'wrong'))).statusCode, 401);
  assert.equal((await call(statusApi.create(env, mockFetch({})), req('repo=akidwai%2Ftarget-repo&key=BAD!'))).statusCode, 400);
  assert.equal((await call(statusApi.create(env, mockFetch({})), req(`repo=evil%2Frepo&key=${key}`))).statusCode, 403);

  res = await call(statusApi.create(env, mockFetch({ [runsPath]: [200, { workflow_runs: [] }] })), req(q));
  assert.deepEqual([res.json().found, res.json().boardStatus], [false, 'queued']);

  res = await call(statusApi.create(env, mockFetch({ [runsPath]: [200, run('in_progress', null)] })), req(q));
  assert.deepEqual([res.json().found, res.json().boardStatus, res.json().pr], [true, 'running', null]);

  f = mockFetch({ [runsPath]: [200, run('completed', 'success')], [pullsPath]: [200, [{ html_url: 'https://github.com/akidwai/target-repo/pull/7', number: 7, state: 'open', draft: true, head: { ref: `hfh-agent/${key}`, sha: 'abc123' }, body: '## Summary\nDone' }]] });
  res = await call(statusApi.create(env, f), req(q));
  const done = res.json();
  assert.equal(done.boardStatus, 'completed');
  assert.equal(done.pr.number, 7);
  assert.equal(done.pr.sha, 'abc123');
  assert.match(f.calls[1].url, /head=akidwai%3Ahfh-agent%2Fabcdef0123456789/);

  res = await call(statusApi.create(env, mockFetch({ [runsPath]: [200, run('completed', 'success')], [pullsPath]: [200, []] })), req(q));
  assert.equal(res.json().boardStatus, 'needs_human');

  res = await call(statusApi.create(env, mockFetch({ [runsPath]: [200, run('completed', 'failure')], [pullsPath]: [200, []] })), req(q));
  assert.equal(res.json().boardStatus, 'failed');

  // Failure reason: failed step plus the last meaningful ##[error] line from the job log.
  assert.equal(statusApi.errorFromLog('2026-11-29T10:00:00Z ##[error]Claude error: 401 Invalid bearer token\n2026-11-29T10:00:01Z ##[error]Process completed with exit code 1.'), 'Claude error: 401 Invalid bearer token');
  assert.equal(statusApi.errorFromLog('just output'), '');
  const failedRun = { workflow_runs: [{ id: 99, display_title: `HFH agent ${key}`, status: 'completed', conclusion: 'failure', html_url: 'https://github.com/akidwai/target-repo/actions/runs/99' }] };
  const jobsPath = 'GET /repos/akidwai/target-repo/actions/runs/99/jobs';
  const logsPath = 'GET /repos/akidwai/target-repo/actions/jobs/5/logs';
  const jobs = [200, { jobs: [{ id: 5, conclusion: 'failure', steps: [{ name: 'Validate inputs', conclusion: 'success' }, { name: 'Run Claude Code', conclusion: 'failure' }] }] }];
  const logText = 'line\n2026-11-29T10:00:00Z ##[error]You have reached your usage limit\n2026-11-29T10:00:01Z ##[error]Process completed with exit code 1.';
  f = mockFetch({ [runsPath]: [200, failedRun], [pullsPath]: [200, []], [jobsPath]: jobs, [logsPath]: [200, logText] });
  res = await call(statusApi.create(env, f), req(q));
  assert.deepEqual(res.json().failure, { step: 'Run Claude Code', message: 'You have reached your usage limit' });
  // Logs unreadable (token without permission): still reports the step, never an error response.
  f = mockFetch({ [runsPath]: [200, failedRun], [pullsPath]: [200, []], [jobsPath]: jobs, [logsPath]: [403, { message: 'Resource not accessible' }] });
  res = await call(statusApi.create(env, f), req(q));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json().failure, { step: 'Run Claude Code', message: '' });
  // Successful runs never fetch jobs.
  f = mockFetch({ [runsPath]: [200, run('completed', 'success')], [pullsPath]: [200, []] });
  res = await call(statusApi.create(env, f), req(q));
  assert.equal(res.json().failure, null);
  assert.ok(!f.calls.some(c => /\/jobs/.test(c.url)));

  // Keys pasted with stray whitespace still match; empty keys never do.
  assert.equal(L.checkPass(' open sesame\n', 'open sesame'), true);
  assert.equal(L.checkPass('open sesame', ' open sesame \r\n'), true);
  assert.equal(L.checkPass('', ''), false);
  assert.equal(L.checkPass('   ', '   '), false);

  // One token per owner: Healthforcehub repos use GITHUB_TOKEN_HEALTHFORCEHUB, others use GITHUB_TOKEN.
  const multi = L.config({ GITHUB_TOKEN: ' ghp_default ', GITHUB_TOKEN_HEALTHFORCEHUB: 'ghp_org\n', AGENT_RUN_PASSPHRASE: 'p', AGENT_ALLOWED_REPOS: 'x/y' });
  assert.equal(L.ownerTokenName('Healthforcehub'), 'GITHUB_TOKEN_HEALTHFORCEHUB');
  assert.equal(L.ownerTokenName('my-org.io'), 'GITHUB_TOKEN_MY_ORG_IO');
  assert.equal(L.tokenFor(multi, '/repos/Healthforcehub/vela-all/pulls'), 'ghp_org');
  assert.equal(L.tokenFor(multi, '/repos/healthforcehub/vela-all/pulls'), 'ghp_org', 'owner match is case-insensitive');
  assert.equal(L.tokenFor(multi, '/repos/akidwai/agent-sandbox/pulls'), 'ghp_default');
  const seen = [];
  await L.gh(multi, '/repos/Healthforcehub/vela-all/pulls', {}, async (u, o) => { seen.push(o.headers.Authorization); return { ok: true, status: 200, text: async () => '[]' }; });
  assert.deepEqual(seen, ['Bearer ghp_org']);
  assert.ok(!L.config({ GITHUB_TOKEN_HEALTHFORCEHUB: 't', AGENT_RUN_PASSPHRASE: 'p', AGENT_ALLOWED_REPOS: 'x/y' }).error, 'an owner token alone is enough');

  console.log('Passed: key trimming, per-owner tokens, repo parsing, input validation, passphrase + allowlist gates, workflow dispatch payload, dry-run mode, default-branch lookup, GitHub error reporting, run/PR status mapping, and failure reasons from the job log.');
})().catch(e => { console.error(e); process.exit(1); });
