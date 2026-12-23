// Shared rules for the pull request requirements check (used by pr-brief, pr-check and tests).
const TASK_KEY_RE = /^[A-Za-z0-9]{7}$/;
const CHECK_NAME = 'HFH requirements check';
const WORKFLOW_NAME = 'HFH PR check';
const MARKER = '<!-- hfh-pr-check -->';

// Finds the board task a pull request belongs to: branch "hfh/<KEY>-...", agent branch
// "hfh-agent/<run>", or "[KEY]" in the title.
function linkFromPull(ref, title) {
  const r = String(ref || ''), t = String(title || '');
  let m = r.match(/^hfh\/([A-Za-z0-9]{7})(?:-|$)/);
  if (m) return { key: m[1].toUpperCase() };
  m = r.match(/^hfh-agent\/([a-z0-9]{8,40})$/);
  if (m) return { run: m[1] };
  m = t.match(/\[([A-Za-z0-9]{7})\]/);
  if (m) return { key: m[1].toUpperCase() };
  return null;
}

// The branch name the board suggests for a task: hfh/<KEY>-short-title.
function branchFor(key, title) {
  const slug = String(title || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/g, '');
  return `hfh/${key}${slug ? '-' + slug : ''}`;
}

module.exports = { TASK_KEY_RE, CHECK_NAME, WORKFLOW_NAME, MARKER, linkFromPull, branchFor };
