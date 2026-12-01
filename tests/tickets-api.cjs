// Ticket intake API with Supabase REST mocked. Run: node tests/tickets-api.cjs
const assert = require('node:assert/strict');
const T = require('../api/_tickets');
const api = require('../api/tickets');

const env = { TICKET_INTAKE_KEY: 'intake-secret', SUPABASE_URL: 'https://sb.test', SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_test' };
function mockRes() { return { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; }, json() { return JSON.parse(this.body); } }; }
async function call(h, req) { const r = mockRes(); await h(req, r); return r; }
// A tiny in-memory pm_tickets/projects/tasks store behind the Supabase REST paths the API uses.
function store() {
  const db = { pm_tickets: new Map(), projects: [{ id: 'proj-2', name: 'Booking Widget Integration' }], tasks: [{ id: 'task-1', title: 'Fix it', status: 'testing', assignee: 'Alex Chen', delivery: { reviewStatus: 'pending', prUrl: 'https://github.com/x/y/pull/3' } }] };
  const calls = [];
  const fetch = async (url, opts = {}) => {
    calls.push({ url, opts });
    const u = new URL(url); const path = u.pathname.replace('/rest/v1/', ''); const q = u.searchParams;
    const reply = (status, data) => ({ ok: status < 300, status, text: async () => data === undefined ? '' : JSON.stringify(data) });
    if (path === 'projects') return reply(200, db.projects);
    if (path === 'tasks') return reply(200, db.tasks.filter(t => 'eq.' + t.id === q.get('id')));
    if (path === 'pm_tickets' && (opts.method || 'GET') === 'GET') {
      let rows = [...db.pm_tickets.values()];
      if (q.get('id')?.startsWith('in.(')) { const ids = q.get('id').slice(4, -1).split(',').map(decodeURIComponent); rows = rows.filter(r => ids.includes(r.id)); }
      if (q.get('id')?.startsWith('eq.')) rows = rows.filter(r => r.id === q.get('id').slice(3));
      if (q.get('source')) rows = rows.filter(r => 'eq.' + r.ticket.source === q.get('source') && 'eq.' + r.ticket.externalId === q.get('external_id'));
      return reply(200, rows);
    }
    if (path === 'pm_tickets' && opts.method === 'POST') { for (const row of JSON.parse(opts.body)) db.pm_tickets.set(row.id, row); return reply(201); }
    return reply(404, { message: 'not found' });
  };
  return { db, calls, fetch };
}
const post = (body, key = 'intake-secret') => ({ method: 'POST', headers: { 'x-intake-key': key }, body });
const get = (q, key = 'intake-secret') => ({ method: 'GET', url: '/api/tickets?' + q, headers: { 'x-intake-key': key } });

(async () => {
  // Normalization
  const n = T.normalizeTicket({ subject: 'Wrong time zone', source: 'Zendesk', externalId: 4821, priority: 'P1', project: 'booking widget integration', reporter: { name: 'Jane', email: 'j@c.com' }, sourceUrl: 'javascript:alert(1)', tags: ['a', '', 'b'] }, [{ id: 'proj-2', name: 'Booking Widget Integration' }]).ticket;
  assert.equal(n.title, 'Wrong time zone');
  assert.equal(n.source, 'zendesk');
  assert.equal(n.externalId, '4821');
  assert.equal(n.priority, 'High');
  assert.equal(n.projectId, 'proj-2');
  assert.equal(n.sourceUrl, '', 'non-http links are dropped');
  assert.deepEqual(n.tags, ['a', 'b']);
  assert.equal(n.status, 'new');
  assert.equal(T.normalizeTicket({ title: 'x', source: 'zendesk', externalId: '4821' }).ticket.id, n.id, 'same source + externalId gives the same id');
  assert.ok(T.normalizeTicket({ description: 'no title' }).error);
  assert.ok(T.normalizeTicket([]).error);
  // Merge never undoes a decision
  const routed = { ...n, status: 'routed', routing: { decision: 'agent', taskId: 'task-1' }, score: { value: 90 } };
  const m = T.mergeTicket(routed, { ...n, title: 'Wrong time zone (updated)' });
  assert.equal(m.title, 'Wrong time zone (updated)');
  assert.equal(m.status, 'routed');
  assert.equal(m.routing.taskId, 'task-1');
  assert.equal(T.mergeTicket({ ...n, status: 'scored', score: { value: 50 } }, n).status, 'new', 'undecided tickets are rescored after an update');

  // Auth and config
  let s = store();
  assert.equal((await call(api.create({}, s.fetch), post({ title: 'x' }))).statusCode, 503);
  // The intake key alone is not enough: the server-only database key must be set too.
  const noDb = await call(api.create({ TICKET_INTAKE_KEY: 'intake-secret' }, s.fetch), post({ title: 'x' }));
  assert.equal(noDb.statusCode, 503);
  assert.match(noDb.json().error, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.equal((await call(api.create(env, s.fetch), post({ title: 'x' }, 'wrong'))).statusCode, 401);
  assert.equal((await call(api.create(env, s.fetch), { method: 'DELETE', headers: {} })).statusCode, 405);
  assert.equal(s.calls.length, 0, 'nothing reaches Supabase without a valid key');
  assert.equal((await call(api.create(env, s.fetch), post({ tickets: Array.from({ length: 51 }, (_, i) => ({ title: 't' + i })) }))).statusCode, 400);
  assert.equal((await call(api.create(env, s.fetch), post('not json'))).statusCode, 400);

  // Create, partial batch, idempotent update
  let r = await call(api.create(env, s.fetch), post({ tickets: [{ source: 'zendesk', externalId: '4821', title: 'Wrong time zone', priority: 'Urgent', project: 'Booking Widget Integration' }, { description: 'missing title' }] }));
  assert.equal(r.statusCode, 207);
  assert.equal(r.json().accepted, 1);
  assert.match(r.json().results[1].error, /title/);
  assert.equal(r.json().results[0].created, true);
  const id = r.json().results[0].id;
  assert.equal(s.db.pm_tickets.get(id).ticket.priority, 'Critical');
  assert.equal(s.db.pm_tickets.get(id).ticket.projectId, 'proj-2');
  assert.match(s.calls.find(c => c.opts.method === 'POST').url, /on_conflict=id/);
  const postHeaders = s.calls.find(c => c.opts.method === 'POST').opts.headers;
  assert.equal(postHeaders.apikey, 'sb_secret_test');
  assert.equal(postHeaders.Authorization, undefined, 'new-style secret keys are not sent as a bearer token');
  // Board routes it; the source re-sends: content updates, decision stays.
  s.db.pm_tickets.get(id).ticket = { ...s.db.pm_tickets.get(id).ticket, status: 'routed', score: { value: 85, recommendation: 'agent', blocked: [] }, routing: { decision: 'agent', recommended: 'agent', overridden: false, by: 'Asif', at: '2026-11-28T10:00:00Z', taskId: 'task-1' } };
  r = await call(api.create(env, s.fetch), post({ source: 'zendesk', externalId: '4821', title: 'Wrong time zone in Arizona' }));
  assert.equal(r.statusCode, 202);
  assert.equal(r.json().results[0].created, false);
  assert.equal(s.db.pm_tickets.size, 1, 'no duplicate');
  assert.equal(s.db.pm_tickets.get(id).ticket.title, 'Wrong time zone in Arizona');
  assert.equal(s.db.pm_tickets.get(id).ticket.status, 'routed');

  // Read back by source + externalId, with the linked work item.
  r = await call(api.create(env, s.fetch), get('source=zendesk&externalId=4821'));
  assert.equal(r.statusCode, 200);
  const v = r.json();
  assert.equal(v.status, 'routed');
  assert.equal(v.routing.decision, 'agent');
  assert.equal(v.task.status, 'testing');
  assert.equal(v.task.prUrl, 'https://github.com/x/y/pull/3');
  assert.equal('description' in v, false, 'read-back exposes status, not ticket content');
  assert.equal((await call(api.create(env, s.fetch), get('id=' + id))).json().id, id);
  assert.equal((await call(api.create(env, s.fetch), get('id=t-nope0000'))).statusCode, 404);
  assert.equal((await call(api.create(env, s.fetch), get('source=zendesk'))).statusCode, 400);
  assert.equal((await call(api.create(env, s.fetch), get('id=' + id, 'wrong'))).statusCode, 401);

  // Missing table gives a clear message.
  const broken = { fetch: async (url, o = {}) => ({ ok: url.includes('projects'), status: url.includes('projects') ? 200 : 404, text: async () => url.includes('projects') ? '[]' : '{"message":"relation does not exist"}' }) };
  r = await call(api.create(env, broken.fetch), post({ title: 'x' }));
  assert.match(r.json().error, /support_tickets\.sql/);

  console.log('Passed: normalization (aliases, project match, link safety, stable ids), merge keeps decisions, key auth, limits, partial batches, idempotent updates, read-back with work item status, and missing-table message.');
})().catch(e => { console.error(e); process.exit(1); });
