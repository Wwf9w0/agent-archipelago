import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { install, removeOurs, EVENTS, hookCommand } from '../setup.mjs';
import { ROOT, tmpDir } from './helpers.mjs';

const HOOK = '/opt/agent-archipelago/claude-hook.mjs';
const foreign = { type: 'command', command: 'echo some-other-hook' };
const count = (s) => Object.values(s.hooks || {}).flat().flatMap((g) => g.hooks).filter((h) => h.command === hookCommand(HOOK)).length;

test('install adds one hook per event and leaves other hooks alone', () => {
  const s = { model: 'x', hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [foreign] }] } };
  install(s, HOOK);
  assert.equal(count(s), EVENTS.length);
  assert.deepEqual(s.hooks.PreToolUse[0], { matcher: 'Bash', hooks: [foreign] });
  assert.equal(s.model, 'x');
  install(s, HOOK); // second time: must not duplicate
  assert.equal(count(s), EVENTS.length);
});

test('an install at an old path is replaced by the new one; uninstall reverts it', () => {
  const old = { type: 'command', command: 'node "$HOME/x/agent-archipelago-old/claude-hook.mjs" 2>/dev/null || true' };
  const s = { hooks: { Stop: [{ hooks: [old] }], PreToolUse: [{ hooks: [foreign, old] }] } };
  const { removed } = install(s, HOOK);
  assert.equal(removed, 2);
  assert.ok(!JSON.stringify(s).includes('$HOME/x/agent-archipelago-old'));
  removeOurs(s, HOOK);
  assert.deepEqual(s, { hooks: { PreToolUse: [{ hooks: [foreign] }] } });
});

test('command line: backs up, installs and uninstalls', () => {
  const dir = tmpDir('cfg');
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ theme: 'dark' }));
  const run = (...a) => spawnSync(process.execPath, [path.join(ROOT, 'setup.mjs'), '--no-start', ...a], { env: { ...process.env, CLAUDE_CONFIG_DIR: dir }, encoding: 'utf8' });
  assert.equal(run().status, 0);
  const s = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'));
  assert.equal(Object.keys(s.hooks).length, EVENTS.length);
  assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('settings.json.bak-agent-archipelago-')));
  assert.equal(run('--uninstall').status, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')), { theme: 'dark' });
});

test('a malformed settings.json is left untouched', () => {
  const dir = tmpDir('cfg-bad');
  fs.writeFileSync(path.join(dir, 'settings.json'), '{ broken');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'setup.mjs'), '--no-start'], { env: { ...process.env, CLAUDE_CONFIG_DIR: dir }, encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.equal(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'), '{ broken');
});
