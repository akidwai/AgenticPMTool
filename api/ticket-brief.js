// POST /api/ticket-brief
// Turns one support ticket into a draft agent brief (objective, acceptance criteria, files to look at,
// constraints) plus the questions to ask the reporter, using Claude through the Anthropic API.
// A team lead reviews and edits the draft on the board before anything is routed.
//
// Auth: "Authorization: Bearer <Supabase access token>" of a signed-in board user who is in pm_team.
// Body: { ticket: { title, description, steps, expected, actual, criteria, module, files, priority } }
// Needs: SUPABASE_SERVICE_ROLE_KEY (to check the team list) and ANTHROPIC_API_KEY. Without
// ANTHROPIC_API_KEY it answers 503 with fallback: true, and the board drafts from the ticket's own text.
// Optional: TICKET_BRIEF_MODEL (default claude-sonnet-5-6).
const L = require('./_lib');
const T = require('./_tickets');

const DEFAULT_MODEL = 'claude-sonnet-5-6';
const LIMITS = { title: 200, description: 6000, steps: 3000, expected: 1500, actual: 1500, criteria: 2000, module: 120, files: 1000, priority: 20 };
// Patient identifiers never go to the model. The board blocks patient-data tickets too; this is a second net.
const PHI_PATTERNS = [/\b\d{3}-\d{2}-\d{4}\b/, /\b(dob|date of birth|ssn|social security|mrn|medical record (number|no))\b/i];

const SYSTEM = `You turn customer support tickets for a healthcare software product into clear briefs for a developer (often an AI coding agent).
Rules:
- Use only what the ticket says. Never invent product behaviour, file names or numbers. If something is unknown, leave it out and ask about it in "questions".
- Acceptance criteria: 2-6 short, testable statements a reviewer can check, in plain language.
- files: only paths or screens the ticket names. Empty if none.
- constraints: things the fix must not break or must respect, only if the ticket implies them. Always keep: no patient data in code, logs or tests.
- questions: what a developer would need to ask the reporter before starting (max 5). Empty if the ticket is clear.
Reply with one JSON object only, no prose: {"objective": string, "criteria": [string], "files": [string], "constraints": string, "questions": [string]}`;

function cleanTicket(t) {
  if (!t || typeof t !== 'object') return null;
  const out = {};
  for (const [k, max] of Object.entries(LIMITS)) out[k] = String(t[k] ?? '').trim().slice(0, max);
  return out.title ? out : null;
}
function parseDraft(text) {
  const m = String(text || '').match(/\{[\s\S]*\}/);
  if (!m) return null;
  let j; try { j = JSON.parse(m[0]); } catch { return null; }
  const list = (v, n, max) => (Array.isArray(v) ? v : []).map(x => String(x ?? '').trim()).filter(Boolean).slice(0, n).map(x => x.slice(0, max));
  const objective = String(j.objective ?? '').trim().slice(0, 600);
  if (!objective) return null;
  return { objective, criteria: list(j.criteria, 8, 300), files: list(j.files, 10, 200), constraints: String(j.constraints ?? '').trim().slice(0, 800), questions: list(j.questions, 5, 300) };
}

function create(env = process.env, fetchImpl = fetch) {
  return async function handler(req, res) {
    if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return L.send(res, 405, { error: 'Use POST.' }); }
    const sbKey = String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    if (!sbKey) return L.send(res, 503, { error: 'Set SUPABASE_SERVICE_ROLE_KEY in Vercel.', fallback: true });
    const cfg = { sbUrl: (env.SUPABASE_URL || T.DEFAULT_SB_URL).replace(/\/$/, ''), sbKey };

    // Signed-in team members only.
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    if (!token) return L.send(res, 401, { error: 'Sign in to the board first.' });
    const who = await fetchImpl(cfg.sbUrl + '/auth/v1/user', { headers: { apikey: sbKey, Authorization: 'Bearer ' + token } }).catch(() => null);
    const user = who && who.ok ? await who.json().catch(() => null) : null;
    const email = String(user?.email || '').toLowerCase();
    if (!email) return L.send(res, 401, { error: 'Your sign-in has expired. Sign in again.' });
    const team = await T.sbFetch(cfg, 'pm_team?select=email&email=eq.' + encodeURIComponent(email), {}, fetchImpl);
    if (!team.ok) return L.send(res, 502, { error: 'Could not check the team list (' + team.status + ').' });
    if (!Array.isArray(team.data) || !team.data.length) return L.send(res, 403, { error: 'Only board team members can use the brief assistant.' });

    const body = L.readBody(req);
    const ticket = cleanTicket(body?.ticket);
    if (!ticket) return L.send(res, 400, { error: 'Send { ticket: { title, ... } }.' });
    const text = Object.values(ticket).join('\n');
    if (PHI_PATTERNS.some(re => re.test(text))) return L.send(res, 422, { error: 'This ticket looks like it contains patient details, so it was not sent to Claude. Remove them, or write the brief by hand.' });

    const apiKey = String(env.ANTHROPIC_API_KEY || '').trim();
    if (!apiKey) return L.send(res, 503, { error: 'The brief assistant needs ANTHROPIC_API_KEY in Vercel.', fallback: true });
    const model = String(env.TICKET_BRIEF_MODEL || DEFAULT_MODEL).trim();
    const prompt = Object.entries(ticket).filter(([, v]) => v).map(([k, v]) => `## ${k}\n${v}`).join('\n\n');
    const r = await fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model, max_tokens: 1500, system: SYSTEM, messages: [{ role: 'user', content: 'Support ticket:\n\n' + prompt }] })
    }).catch(e => ({ ok: false, status: 0, json: async () => ({ error: { message: e.message } }) }));
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return L.send(res, 502, { error: 'Claude did not answer: ' + String(data?.error?.message || 'HTTP ' + r.status).slice(0, 200), fallback: true });
    const draft = parseDraft((data.content || []).filter(c => c.type === 'text').map(c => c.text).join('\n'));
    if (!draft) return L.send(res, 502, { error: 'Claude\'s answer could not be read. Try again.', fallback: true });
    return L.send(res, 200, { source: 'claude', model, draft });
  };
}

module.exports = create();
module.exports.create = create;
module.exports.parseDraft = parseDraft;
module.exports.cleanTicket = cleanTicket;
