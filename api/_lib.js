// Shared helpers for the agent run endpoints. Files prefixed with "_" are not routed by Vercel.
// No npm dependencies: uses Node's built-in fetch and crypto.
const crypto = require('node:crypto');

const GITHUB_API = 'https://api.github.com';
const RUN_KEY_RE = /^[a-z0-9]{8,40}$/;
const BRANCH_RE = /^(?!.*\.\.)(?!\/)(?!.*\/\/)[A-Za-z0-9._\/-]{1,200}(?<![\/.])$/;
const MAX_BRIEF = 60000;
const MAX_TITLE = 200;
const MODES = ['claude', 'dry_run'];
const AGENT_BRANCH_RE = /^hfh-agent\/[a-z0-9]{8,40}$/;

// Per-owner tokens: GITHUB_TOKEN_<OWNER> (owner upper-cased, other characters as _) is used for that
// owner's repositories, e.g. GITHUB_TOKEN_HEALTHFORCEHUB for Healthforcehub/*. GITHUB_TOKEN covers the rest.
// A fine-grained token can only reach one account or organization, hence one token per owner.
function ownerTokenName(owner) {
  return 'GITHUB_TOKEN_' + String(owner || '').toUpperCase().replace(/[^A-Z0-9]/g, '_');
}

function config(env) {
  const clean = v => String(v || '').trim();
  const tokens = {};
  for (const [k, v] of Object.entries(env)) {
    if (/^GITHUB_TOKEN_[A-Z0-9_]+$/.test(k) && clean(v)) tokens[k] = clean(v);
  }
  const token = clean(env.GITHUB_TOKEN);
  const passphrase = clean(env.AGENT_RUN_PASSPHRASE);
  const allowed = new Set((env.AGENT_ALLOWED_REPOS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean));
  const workflow = env.AGENT_WORKFLOW_FILE || 'hfh-agent.yml';
  if ((!token && !Object.keys(tokens).length) || !passphrase || !allowed.size) {
    return { error: 'Agent runs are not configured. Set GITHUB_TOKEN, AGENT_RUN_PASSPHRASE and AGENT_ALLOWED_REPOS in Vercel.' };
  }
  return { token, tokens, passphrase, allowed, workflow };
}

// Constant-time comparison so the passphrase cannot be guessed by timing.
// Stray spaces or line breaks from pasting are ignored on both sides.
function checkPass(given, expected) {
  if (typeof given !== 'string' || !given.trim() || !String(expected || '').trim()) return false;
  given = given.trim(); expected = String(expected).trim();
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

// Accepts "owner/repo", "https://github.com/owner/repo", "...repo.git", or a deeper GitHub URL.
function parseRepo(value) {
  if (typeof value !== 'string') return null;
  let v = value.trim();
  const m = v.match(/^(?:https?:\/\/(?:www\.)?github\.com\/)?([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?(?:[\/?#].*)?$/);
  if (!m || m[2] === '.' || m[2] === '..') return null;
  return { owner: m[1], name: m[2], full: `${m[1]}/${m[2]}` };
}

function isAllowed(repo, cfg) {
  return !!repo && cfg.allowed.has(repo.full.toLowerCase());
}

function newRunKey() {
  return crypto.randomBytes(8).toString('hex');
}

function agentBranch(runKey) {
  return `hfh-agent/${runKey}`;
}

function runTitle(runKey) {
  return `HFH agent ${runKey}`;
}

function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string' && req.body) {
    try { return JSON.parse(req.body); } catch { return null; }
  }
  return {};
}

function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

// Picks the token for the repository's owner from the path (/repos/<owner>/...).
function tokenFor(cfg, path) {
  const m = String(path).match(/^\/repos\/([^/]+)\//);
  return (m && cfg.tokens && cfg.tokens[ownerTokenName(m[1])]) || cfg.token;
}

async function gh(cfg, path, options = {}, fetchImpl = fetch) {
  const token = tokenFor(cfg, path);
  const response = await fetchImpl(GITHUB_API + path, {
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'healthforcehub-pm-agent',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {})
    }
  });
  let data = null;
  const text = await response.text();
  if (text) { try { data = JSON.parse(text); } catch { data = { message: text }; } }
  return { ok: response.ok, status: response.status, data };
}

function ghError(result, action) {
  const detail = result.data?.message ? `: ${result.data.message}` : '';
  if (result.status === 404) return `${action} failed (404). Check the repo is allowlisted, the token can access it, and .github/workflows/hfh-agent.yml exists on the base branch${detail}`;
  if (result.status === 401 || result.status === 403) return `${action} failed (${result.status}). The GitHub token lacks access${detail}`;
  return `${action} failed (${result.status})${detail}`;
}

// Maps a GitHub workflow run + PR to the board's agent status vocabulary.
function boardStatus(run, pr) {
  if (!run) return 'queued';
  if (run.status !== 'completed') return run.status === 'in_progress' ? 'running' : 'queued';
  if (run.conclusion !== 'success') return 'failed';
  return pr ? 'completed' : 'needs_human';
}

module.exports = {
  RUN_KEY_RE, BRANCH_RE, AGENT_BRANCH_RE, MAX_BRIEF, MAX_TITLE, MODES,
  config, checkPass, ownerTokenName, tokenFor, parseRepo, isAllowed, newRunKey, agentBranch, runTitle,
  readBody, send, gh, ghError, boardStatus
};
