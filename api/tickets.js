// /api/tickets — generic ticket intake for any helpdesk, CRM or your own ticketing system.
//   POST  body: one ticket object, or { tickets: [...] } (max 50). Header: x-intake-key.
//         Re-sending the same source + externalId updates that ticket instead of duplicating it.
//   GET   ?id=...  or  ?source=...&externalId=...   Header: x-intake-key.
//         Returns the ticket's score, routing decision and the linked work item's status.
// See tickets/README.md for the format and adapter examples.
const L = require('./_lib');
const T = require('./_tickets');

function create(env = process.env, fetchImpl = fetch) {
  return async function handler(req, res) {
    if (req.method !== 'POST' && req.method !== 'GET') { res.setHeader('Allow', 'GET, POST'); return L.send(res, 405, { error: 'Use GET or POST.' }); }
    const cfg = T.ticketConfig(env);
    if (cfg.error) return L.send(res, 503, { error: cfg.error });
    if (!L.checkPass(req.headers['x-intake-key'], cfg.key)) return L.send(res, 401, { error: 'Missing or incorrect x-intake-key header.' });

    if (req.method === 'GET') {
      const url = new URL(req.url, 'http://localhost');
      const id = url.searchParams.get('id') || '';
      const source = (url.searchParams.get('source') || '').toLowerCase();
      const externalId = url.searchParams.get('externalId') || '';
      let filter;
      if (/^t-[a-z0-9-]{4,60}$/i.test(id)) filter = 'id=eq.' + encodeURIComponent(id);
      else if (source && externalId) filter = 'source=eq.' + encodeURIComponent(source) + '&external_id=eq.' + encodeURIComponent(externalId);
      else return L.send(res, 400, { error: 'Pass ?id=... or ?source=...&externalId=...' });
      const r = await T.sbFetch(cfg, 'pm_tickets?select=ticket&' + filter, {}, fetchImpl);
      if (!r.ok) return L.send(res, 502, { error: 'Reading tickets failed (' + r.status + ').' });
      const t = r.data?.[0]?.ticket;
      if (!t) return L.send(res, 404, { error: 'No such ticket.' });
      let task = null;
      if (t.routing?.taskId) {
        const tr = await T.sbFetch(cfg, 'tasks?select=id,title,status,assignee,delivery&id=eq.' + encodeURIComponent(t.routing.taskId), {}, fetchImpl);
        if (tr.ok) task = tr.data?.[0] || null;
      }
      return L.send(res, 200, T.publicView(t, task));
    }

    const body = L.readBody(req);
    if (!body) return L.send(res, 400, { error: 'Request body must be JSON.' });
    const list = Array.isArray(body.tickets) ? body.tickets : [body];
    if (!list.length || list.length > T.MAX_BATCH) return L.send(res, 400, { error: `Send between 1 and ${T.MAX_BATCH} tickets.` });

    const pr = await T.sbFetch(cfg, 'projects?select=id,name', {}, fetchImpl);
    const projects = pr.ok && Array.isArray(pr.data) ? pr.data : [];
    const results = [], valid = [];
    list.forEach((input, i) => {
      const n = T.normalizeTicket(input, projects);
      if (n.error) results[i] = { index: i, error: n.error };
      else { valid.push(n.ticket); results[i] = { index: i, id: n.ticket.id }; }
    });
    if (!valid.length) return L.send(res, 400, { error: 'No valid tickets.', results });

    const ids = [...new Set(valid.map(t => t.id))];
    const ex = await T.sbFetch(cfg, 'pm_tickets?select=id,ticket&id=in.(' + ids.map(encodeURIComponent).join(',') + ')', {}, fetchImpl);
    if (!ex.ok) return L.send(res, 502, { error: ex.status === 404 ? 'Tickets table missing. Apply support_tickets.sql in Supabase.' : 'Reading tickets failed (' + ex.status + ').' });
    const existing = new Map((ex.data || []).map(r => [r.id, r.ticket]));
    const byId = new Map();
    for (const t of valid) byId.set(t.id, T.mergeTicket(existing.get(t.id) || byId.get(t.id), t));
    const rows = [...byId.values()].map(t => ({ id: t.id, ticket: t, updated_at: t.updatedAt }));
    const up = await T.sbFetch(cfg, 'pm_tickets?on_conflict=id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(rows) }, fetchImpl);
    if (!up.ok) return L.send(res, 502, { error: 'Saving tickets failed (' + up.status + ')' + (up.data?.message ? ': ' + up.data.message : '') });

    for (const r of results) if (r.id) r.created = !existing.has(r.id);
    return L.send(res, results.some(r => r.error) ? 207 : 202, { accepted: valid.length, results });
  };
}

module.exports = create();
module.exports.create = create;
