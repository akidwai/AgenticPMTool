// Revision runs: the board sends reviewer / requirements-check notes back to the Dev Agent, which
// updates the same pull request. API with mocked GitHub; board with linkedom and mocked /api.
// Run with NODE_PATH pointing to a temporary linkedom installation.
const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm');
const L = require('../api/_lib');
const runApi = require('../api/agent-run');
const statusApi = require('../api/agent-status');
const env = { GITHUB_TOKEN: 'ghp_test', AGENT_RUN_PASSPHRASE: 'open sesame', AGENT_ALLOWED_REPOS: 'akidwai/target-repo' };
function mockRes() { return { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; }, json() { return JSON.parse(this.body); } }; }
function mockFetch(routes) {
  const calls = [];
  const fn = async (url, opts = {}) => { calls.push({ url, opts }); const key = `${opts.method || 'GET'} ${url.replace('https://api.github.com', '')}`; const hit = Object.entries(routes).find(([k]) => key.startsWith(k)); const [status, data] = hit ? hit[1] : [404, { message: 'Not Found' }]; return { ok: status >= 200 && status < 300, status, text: async () => (data === undefined ? '' : JSON.stringify(data)) }; };
  fn.calls = calls; return fn;
}
async function call(handler, req) { const res = mockRes(); await handler(req, res); return res; }

(async () => {
  // --- API ---
  assert.ok(L.AGENT_BRANCH_RE.test('hfh-agent/abcdef0123456789'));
  assert.ok(!L.AGENT_BRANCH_RE.test('main') && !L.AGENT_BRANCH_RE.test('hfh-agent/../main') && !L.AGENT_BRANCH_RE.test('hfh/ABC-x'));
  const base = { passphrase: 'open sesame', repo: 'akidwai/target-repo', baseBranch: 'main', taskId: 't1', title: 'Fix typo', brief: '# Task\n## Revision requested\nUse Submit.' };
  let f = mockFetch({ 'POST /repos/akidwai/target-repo/actions/workflows/hfh-agent.yml/dispatches': [204, undefined] });
  let res = await call(runApi.create(env, f), { method: 'POST', body: { ...base, reviseBranch: 'hfh-agent/abcdef0123456789' } });
  assert.equal(res.statusCode, 202);
  const sent = JSON.parse(f.calls[0].opts.body);
  assert.equal(sent.ref, 'hfh-agent/abcdef0123456789', 'a revision runs on the existing agent branch');
  assert.ok(!('mode' in sent.inputs), 'no new workflow inputs, so older workflow files still accept it');
  assert.equal(res.json().branch, 'hfh-agent/abcdef0123456789');
  assert.equal(res.json().revision, true);
  res = await call(runApi.create(env, mockFetch({})), { method: 'POST', body: { ...base, reviseBranch: 'main' } });
  assert.equal(res.statusCode, 400, 'only agent branches can be revised');
  res = await call(runApi.create(env, mockFetch({})), { method: 'POST', body: { ...base, reviseBranch: 'hfh-agent/x; rm -rf /' } });
  assert.equal(res.statusCode, 400);

  // Status looks the pull request up on the revised branch.
  const key = '1111222233334444', oldBranch = 'hfh-agent/abcdef0123456789';
  const runsPath = 'GET /repos/akidwai/target-repo/actions/workflows/hfh-agent.yml/runs';
  f = mockFetch({ [runsPath]: [200, { workflow_runs: [{ id: 9, display_title: L.runTitle(key), status: 'completed', conclusion: 'success', html_url: 'https://github.com/r/9' }] }],
    'GET /repos/akidwai/target-repo/pulls': [200, [{ html_url: 'https://github.com/akidwai/target-repo/pull/7', number: 7, state: 'open', draft: true, head: { ref: oldBranch, sha: 'def456' }, body: '## Revision (board run `1111222233334444`)\n## Summary\nFixed' }]] });
  res = await call(statusApi.create(env, f), { method: 'GET', url: `/api/agent-status?repo=akidwai/target-repo&key=${key}&branch=${encodeURIComponent(oldBranch)}`, headers: { 'x-agent-passphrase': 'open sesame' } });
  assert.equal(res.statusCode, 200);
  assert.match(f.calls[1].url, /head=akidwai%3Ahfh-agent%2Fabcdef0123456789/);
  assert.equal(res.json().boardStatus, 'completed');
  assert.equal(res.json().pr.sha, 'def456');
  res = await call(statusApi.create(env, mockFetch({})), { method: 'GET', url: `/api/agent-status?repo=akidwai/target-repo&key=${key}&branch=main`, headers: { 'x-agent-passphrase': 'open sesame' } });
  assert.equal(res.statusCode, 400);

  // Workflow: revisions push to the same branch and update the pull request.
  const wf = fs.readFileSync('agent-workflow/hfh-agent.yml', 'utf8');
  assert.match(wf, /REF_NAME" =~ \^hfh-agent\/\[a-z0-9\]\{8,40\}\$/);
  assert.match(wf, /gh pr comment "\$PR"/);
  assert.match(wf, /gh pr edit "\$PR" --repo "\$REPO" --body-file/);
  assert.match(wf, /made no changes for this revision/);

  // --- Board ---
  const { parseHTML } = require('linkedom');
  const html = fs.readFileSync('healthforcehub-pm.html', 'utf8');
  const { window } = parseHTML(html);
  Object.defineProperty(window.HTMLSelectElement.prototype, 'value', { get() { return this.querySelector('option[selected]')?.value || this.querySelector('option')?.value || ''; }, set(v) { this.querySelectorAll('option').forEach(o => { if (o.value === v) o.setAttribute('selected', ''); else o.removeAttribute('selected'); }); }, configurable: true });
  const cache = new Map([['emr-tasks', '[]'], ['emr-members', '[]'], ['emr-projects', '[]'], ['emr-agent-pass', 'open sesame']]);
  const requests = []; let statusReply = null;
  const fetchStub = async (url, opts = {}) => { requests.push({ url, opts }); if (url.startsWith('/api/agent-run')) return { ok: true, status: 202, json: async () => ({ runKey: key, repo: 'akidwai/target-repo', baseBranch: 'main', branch: oldBranch, revision: true, startedAt: new Date().toISOString() }) }; return { ok: true, status: 200, json: async () => statusReply }; };
  const ctx = vm.createContext({ document: window.document, window, navigator: { clipboard: { writeText: async () => {} } }, URL, console, fetch: fetchStub, location: { protocol: 'https:' }, setTimeout: () => {}, clearTimeout: () => {}, alert: () => {}, confirm: () => { throw new Error('no confirm'); }, prompt: () => { throw new Error('no prompt'); },
    localStorage: { getItem: k => cache.get(k) || null, setItem: (k, v) => cache.set(k, v), removeItem: k => cache.delete(k) } });
  vm.runInContext([...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m => m[1]).join('\n'), ctx);
  const run = c => vm.runInContext(c, ctx);
  run(`var T=normalizeTask({id:'rev1',title:'Fix intake typo',desc:'',module:'',status:'testing',priority:'Low',assignee:'Alex Chen',due:'',progress:0,storyPoints:0,sprintId:'',projectId:'',notes:'',blockedBy:[],comments:[],
    delivery:{...defaultDelivery(),reviewer:members[0].id,criteria:'Button says Submit',repoUrl:'https://github.com/akidwai/target-repo',prUrl:'https://github.com/akidwai/target-repo/pull/7',branch:'${oldBranch}',reviewStatus:'pending',reviewKind:'implementation',
    evidence:[{id:'e1',type:'pr',text:'PR',url:'https://github.com/akidwai/target-repo/pull/7',createdAt:isoNow(),author:'x'}],
    agentRun:{key:'abcdef0123456789',mode:'claude',repo:'akidwai/target-repo',baseBranch:'main',branch:'${oldBranch}',status:'completed',startedAt:isoNow(),finishedAt:isoNow()}}});tasks.push(T);`);
  assert.equal(run('reviseReason(T)'), '', 'nothing to send while the review is pending');
  // Reviewer requests changes in the inbox with the "send to agent" box ticked.
  run(`currentUser=members[0].name;switchTab('reviews');`);
  const box = window.document.getElementById('review-revise-rev1');
  assert.ok(box && box.hasAttribute('checked'), 'inbox offers to send notes to the agent');
  box.checked = true; // linkedom doesn't reflect the checked attribute into the property
  window.document.getElementById('review-note-rev1').value = 'The label still says Sumbit on mobile.';
  window.document.querySelector('[data-review-id="rev1"][data-decision="changes_requested"]').onclick();
  await new Promise(r => setImmediate(r));
  const post = requests.find(r => r.url === '/api/agent-run');
  assert.ok(post, 'revision was sent');
  const body = JSON.parse(post.opts.body);
  assert.equal(body.reviseBranch, oldBranch);
  assert.match(body.brief, /## Revision requested \(revision 1\)/);
  assert.match(body.brief, /Sumbit on mobile/);
  const d = JSON.parse(JSON.stringify(run('T.delivery')));
  assert.equal(d.agentRun.revision, 1);
  assert.equal(d.agentRun.key, key);
  assert.equal(d.agentRun.branch, oldBranch);
  assert.equal(d.prUrl, 'https://github.com/akidwai/target-repo/pull/7', 'same pull request kept');
  assert.equal(d.revisions.length, 1);
  assert.equal(d.reviewHistory.at(-1).decision, 'changes_requested');
  assert.equal(run('T.status'), 'inprogress');
  // Polling asks about the old branch; completion goes back to review with revision evidence.
  statusReply = { found: true, status: 'completed', conclusion: 'success', runUrl: 'https://github.com/r/9', boardStatus: 'completed', pr: { url: 'https://github.com/akidwai/target-repo/pull/7', number: 7, state: 'open', branch: oldBranch, sha: 'def456', summary: 'Fixed on mobile' } };
  await run('pollAgentRuns(true)');
  assert.match(requests.at(-1).url, /&branch=hfh-agent%2Fabcdef0123456789/);
  const d2 = JSON.parse(JSON.stringify(run('T.delivery')));
  assert.equal(d2.reviewStatus, 'pending');
  assert.equal(d2.commit, 'def456');
  assert.ok(d2.evidence.some(e => /Revision 1 pushed to PR #7/.test(e.text)));
  assert.equal(d2.agentHistory.at(-1).revision, 1);
  // Cap: three revisions.
  run(`T.delivery.revisions=[{},{},{}];T.delivery.reviewStatus='changes_requested';T.delivery.reviewNotes='x';`);
  assert.equal(run('reviseOffered(T)'), false);
  // A failed requirements check is also a reason.
  run(`T.delivery.revisions=[];T.delivery.reviewStatus='draft';T.delivery.prCheck={state:'open',status:'completed',conclusion:'failure',report:'Criterion 2 not met'};`);
  assert.match(run('reviseReason(T)'), /requirements check/);
  assert.match(run('buildRevisionBrief(T)'), /Criterion 2 not met/);
  // Dry runs are never revised.
  run(`T.delivery.agentRun.mode='dry_run';`);
  assert.equal(run('reviseOffered(T)'), false);
  console.log('revision tests passed');
})().catch(e => { console.error(e); process.exit(1); });
