// Ticket intake helpers: normalize tickets from any system and store them in Supabase (pm_tickets).
// The board scores and routes them; this side only validates, de-duplicates and stores.
const crypto = require('node:crypto');

// The board's Supabase project. The API writes with a server-only key, because after team_sign_in.sql
// the public page key can no longer read or change board data.
const DEFAULT_SB_URL = 'https://kzyjrooaehubmkrfvpob.supabase.co';
const PRIORITIES = ['Low', 'Medium', 'High', 'Critical'];
const PRIORITY_ALIASES = { urgent: 'Critical', p0: 'Critical', p1: 'High', high: 'High', normal: 'Medium', p2: 'Medium', medium: 'Medium', low: 'Low', p3: 'Low', critical: 'Critical' };
const MAX_BATCH = 50;
const CONTENT_FIELDS = ['title', 'description', 'steps', 'expected', 'actual', 'criteria', 'files', 'repoUrl', 'priority', 'projectId', 'projectName', 'module', 'tags', 'reporter', 'customer', 'sourceUrl', 'receivedAt'];

function ticketConfig(env) {
  const key = String(env.TICKET_INTAKE_KEY || '').trim();
  if (!key) return { error: 'Ticket intake is not configured. Set TICKET_INTAKE_KEY in Vercel.' };
  const sbKey = String(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_KEY || '').trim();
  if (!sbKey) return { error: 'Ticket intake is not configured. Set SUPABASE_SERVICE_ROLE_KEY in Vercel.' };
  return { key, sbUrl: (env.SUPABASE_URL || DEFAULT_SB_URL).replace(/\/$/, ''), sbKey };
}

const str = (v, max) => String(v ?? '').trim().slice(0, max);
const httpUrl = v => /^https?:\/\/\S+$/i.test(String(v || '').trim()) ? String(v).trim() : '';

// Returns { ticket } or { error }. `projects` is [{id,name}] for resolving a project name.
function normalizeTicket(input, projects = []) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'Each ticket must be a JSON object.' };
  const title = str(input.title || input.subject, 200);
  if (!title) return { error: 'Each ticket needs a title (or subject).' };
  const source = (str(input.source, 40) || 'api').toLowerCase().replace(/[^a-z0-9:_-]/g, '-');
  const externalId = str(input.externalId ?? input.external_id ?? input.ticketId, 120);
  const pRaw = str(input.priority, 20).toLowerCase();
  const priority = PRIORITIES.find(p => p.toLowerCase() === pRaw) || PRIORITY_ALIASES[pRaw] || 'Medium';
  const projectName = str(input.project, 120);
  const project = (input.projectId && projects.find(p => p.id === input.projectId)) || (projectName && projects.find(p => p.name.trim().toLowerCase() === projectName.toLowerCase()));
  const reporter = input.reporter && typeof input.reporter === 'object' ? input.reporter : {};
  const received = str(input.receivedAt || input.createdAt, 40);
  const ticket = {
    id: externalId ? 't-' + crypto.createHash('sha256').update(source + '\n' + externalId).digest('hex').slice(0, 20) : 't-' + crypto.randomBytes(10).toString('hex'),
    externalId, source, sourceUrl: httpUrl(input.sourceUrl || input.url),
    title, description: str(input.description || input.body, 20000), steps: str(input.steps, 8000), expected: str(input.expected, 4000), actual: str(input.actual, 4000),
    criteria: str(input.criteria || input.acceptanceCriteria, 4000), files: str(input.files, 2000), repoUrl: httpUrl(input.repoUrl),
    priority, projectId: project ? project.id : '', projectName: project ? '' : projectName, module: str(input.module, 120),
    tags: Array.isArray(input.tags) ? input.tags.map(t => str(t, 40)).filter(Boolean).slice(0, 20) : [],
    reporter: { name: str(reporter.name || input.reporterName, 120), email: str(reporter.email || input.reporterEmail, 200) },
    customer: str(input.customer, 120),
    receivedAt: received && !isNaN(Date.parse(received)) ? new Date(received).toISOString() : new Date().toISOString(),
    status: 'new', score: null, routing: null, notes: '',
    // A score from an external system (e.g. your Intelligent Ticketing System) is kept for comparison.
    externalScore: input.score && typeof input.score === 'object' ? { value: Number(input.score.value) || 0, recommendation: ['agent', 'human'].includes(input.score.recommendation) ? input.score.recommendation : '', by: str(input.score.by || source, 60) } : null,
    updatedAt: new Date().toISOString()
  };
  return { ticket };
}

// New content from the source system updates an existing ticket, but never undoes the board's decision.
function mergeTicket(existing, incoming) {
  if (!existing) return incoming;
  const merged = { ...existing };
  for (const k of CONTENT_FIELDS) merged[k] = incoming[k];
  if (incoming.externalScore) merged.externalScore = incoming.externalScore;
  merged.updatedAt = incoming.updatedAt;
  if (existing.status === 'scored') merged.status = 'new'; // rescored by the board
  return merged;
}

async function sbFetch(cfg, path, options = {}, fetchImpl = fetch) {
  const res = await fetchImpl(cfg.sbUrl + '/rest/v1/' + path, {
    ...options,
    // Newer Supabase secret keys (sb_secret_...) go only in the apikey header; legacy JWT keys also as a bearer token.
    headers: { apikey: cfg.sbKey, ...(/^eyJ/.test(cfg.sbKey) ? { Authorization: 'Bearer ' + cfg.sbKey } : {}), 'Content-Type': 'application/json', ...(options.headers || {}) }
  });
  const text = await res.text();
  let data = null; if (text) { try { data = JSON.parse(text); } catch { data = { message: text }; } }
  return { ok: res.ok, status: res.status, data };
}

function publicView(t, task) {
  return {
    id: t.id, source: t.source, externalId: t.externalId, title: t.title, status: t.status,
    score: t.score ? { value: t.score.value, recommendation: t.score.recommendation, blocked: t.score.blocked || [] } : null,
    routing: t.routing ? { decision: t.routing.decision, recommended: t.routing.recommended || null, overridden: !!t.routing.overridden, by: t.routing.by, at: t.routing.at, taskId: t.routing.taskId || null } : null,
    task: task ? { id: task.id, title: task.title, status: task.status, assignee: task.assignee || null, reviewStatus: task.delivery?.reviewStatus || null, prUrl: task.delivery?.prUrl || null } : null,
    updatedAt: t.updatedAt
  };
}

module.exports = { MAX_BATCH, DEFAULT_SB_URL, ticketConfig, normalizeTicket, mergeTicket, sbFetch, publicView };
