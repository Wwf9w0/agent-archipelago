#!/usr/bin/env node
// Agent Archipelago setup: adds the Claude Code hooks to ~/.claude/settings.json (or removes them).
//
//   node setup.mjs               install / update the hooks and start the server in the background
//   node setup.mjs --dry-run     show what would be done without changing anything
//   node setup.mjs --uninstall   remove the hooks (other hooks are left alone)
//   node setup.mjs --no-start    do not start the server
//
// Safe: takes a backup first (settings.json.bak-agent-archipelago-<time>), writes the file atomically,
// touches only this project's hooks; running it again does not add the same hook twice.
// The config folder can be changed with CLAUDE_CONFIG_DIR.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const HOOK = path.join(ROOT, 'claude-hook.mjs');
const CONFIG_DIR = process.env.CLAUDE_CONFIG_DIR ? path.resolve(process.env.CLAUDE_CONFIG_DIR) : path.join(os.homedir(), '.claude');
const SETTINGS = path.join(CONFIG_DIR, 'settings.json');
const PORT = Number(process.env.AGENT_UI_PORT || 4777);

/** Claude Code events the dashboard listens to */
export const EVENTS = [
  'SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure',
  'Notification', 'Stop', 'SubagentStart', 'SubagentStop', 'SessionEnd',
];

const args = new Set(process.argv.slice(2));
const DRY = args.has('--dry-run');
const UNINSTALL = args.has('--uninstall');
const NO_START = args.has('--no-start');

const shellQuote = (p) => `"${p.replace(/(["\\$`])/g, '\\$1')}"`;
export const hookCommand = (hookPath = HOOK) => `node ${shellQuote(hookPath)}`;

/** Does this hook belong to this project? (this folder or an older copy of it) */
export function isOurs(cmd, hookPath = HOOK) {
  const c = String(cmd || '');
  if (!c.includes('claude-hook.mjs')) return false;
  return c.includes(hookPath) || c.includes(path.dirname(hookPath)) || /agent[-_ ]?archipelago/i.test(c);
}

/** Removes this project's hooks from the settings object; deletes groups/events left empty. Returns how many were removed. */
export function removeOurs(settings, hookPath = HOOK) {
  let removed = 0;
  const hooks = settings.hooks;
  if (!hooks || typeof hooks !== 'object') return 0;
  for (const ev of Object.keys(hooks)) {
    if (!Array.isArray(hooks[ev])) continue;
    hooks[ev] = hooks[ev].map((g) => {
      if (!g || !Array.isArray(g.hooks)) return g;
      const before = g.hooks.length;
      const kept = g.hooks.filter((h) => !(h && h.type === 'command' && isOurs(h.command, hookPath)));
      removed += before - kept.length;
      return kept.length === before ? g : { ...g, hooks: kept };
    }).filter((g) => !g || !Array.isArray(g.hooks) || g.hooks.length > 0);
    if (!hooks[ev].length) delete hooks[ev];
  }
  if (!Object.keys(hooks).length) delete settings.hooks;
  return removed;
}

/** Adds this project's hooks (removing old ones first) */
export function install(settings, hookPath = HOOK) {
  const removed = removeOurs(settings, hookPath);
  settings.hooks ||= {};
  for (const ev of EVENTS) {
    settings.hooks[ev] ||= [];
    settings.hooks[ev].push({ hooks: [{ type: 'command', command: hookCommand(hookPath), timeout: 5, async: true }] });
  }
  return { removed, added: EVENTS.length };
}

function readSettings() {
  if (!fs.existsSync(SETTINGS)) return {};
  const raw = fs.readFileSync(SETTINGS, 'utf8');
  if (!raw.trim()) return {};
  try { return JSON.parse(raw); } catch (e) {
    console.error(`✖ ${SETTINGS} is not valid JSON, left untouched: ${e.message}`);
    process.exit(1);
  }
}

function writeSettings(obj) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  if (fs.existsSync(SETTINGS)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    fs.copyFileSync(SETTINGS, `${SETTINGS}.bak-agent-archipelago-${stamp}`);
  }
  const tmp = `${SETTINGS}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n');
  fs.renameSync(tmp, SETTINGS);
}

function main() {
  const [major] = process.versions.node.split('.').map(Number);
  if (major < 20) { console.error(`✖ Node.js 20 or later is required (currently ${process.versions.node}).`); process.exit(1); }

  const settings = readSettings();
  if (UNINSTALL) {
    const n = removeOurs(settings);
    if (!n) { console.log('No installed Agent Archipelago hooks found; nothing changed.'); return; }
    if (DRY) { console.log(`(dry run) would remove ${n} hook(s): ${SETTINGS}`); return; }
    writeSettings(settings);
    console.log(`✔ Removed ${n} hook(s): ${SETTINGS}`);
    console.log('  To stop the server: node server.mjs stop');
    return;
  }

  const { removed, added } = install(settings);
  if (DRY) {
    console.log(`(dry run) would add this hook for ${added} events to ${SETTINGS}${removed ? ` (replacing ${removed} old entries)` : ''}:`);
    console.log(`  ${hookCommand()}`);
    return;
  }
  writeSettings(settings);
  console.log(`✔ Claude Code hooks installed (${added} events${removed ? `, ${removed} old entries updated` : ''}).`);
  console.log(`  ${SETTINGS}`);
  if (!NO_START) {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'server.mjs'), 'start', '-d'], { stdio: 'inherit', env: process.env });
    if (r.status !== 0) console.error('  Could not start the server; try it manually: node server.mjs');
  }
  console.log(`\n  Dashboard: http://127.0.0.1:${PORT}`);
  console.log('  New Claude Code sessions show up on the dashboard automatically.');
  console.log('  For sessions that are already open, open and close the /hooks menu in Claude Code once.');
}

const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
if (process.argv[1] && real(path.resolve(process.argv[1])) === real(fileURLToPath(import.meta.url))) main();
