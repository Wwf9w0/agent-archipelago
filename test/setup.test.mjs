import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { install, removeOurs, EVENTS, hookCommand } from '../setup.mjs';
import { ROOT, tmpDir } from './helpers.mjs';

const HOOK = '/opt/agent-bahcesi/claude-hook.mjs';
const foreign = { type: 'command', command: 'echo başka-bir-hook' };
const count = (s) => Object.values(s.hooks || {}).flat().flatMap((g) => g.hooks).filter((h) => h.command === hookCommand(HOOK)).length;

test('kurulum her olaya tek hook ekler, başka hook\'lara dokunmaz', () => {
  const s = { model: 'x', hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [foreign] }] } };
  install(s, HOOK);
  assert.equal(count(s), EVENTS.length);
  assert.deepEqual(s.hooks.PreToolUse[0], { matcher: 'Bash', hooks: [foreign] });
  assert.equal(s.model, 'x');
  install(s, HOOK); // ikinci kez: çoğalmamalı
  assert.equal(count(s), EVENTS.length);
});

test('eski yoldaki kurulum yenisiyle değiştirilir; kaldırma geri alır', () => {
  const old = { type: 'command', command: 'node "$HOME/x/agent-arayüz/claude-hook.mjs" 2>/dev/null || true' };
  const s = { hooks: { Stop: [{ hooks: [old] }], PreToolUse: [{ hooks: [foreign, old] }] } };
  const { removed } = install(s, HOOK);
  assert.equal(removed, 2);
  assert.ok(!JSON.stringify(s).includes('$HOME/x/agent-arayüz'));
  removeOurs(s, HOOK);
  assert.deepEqual(s, { hooks: { PreToolUse: [{ hooks: [foreign] }] } });
});

test('komut satırı: yedek alır, kurar ve kaldırır', () => {
  const dir = tmpDir('cfg');
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ theme: 'dark' }));
  const run = (...a) => spawnSync(process.execPath, [path.join(ROOT, 'setup.mjs'), '--no-start', ...a], { env: { ...process.env, CLAUDE_CONFIG_DIR: dir }, encoding: 'utf8' });
  assert.equal(run().status, 0);
  const s = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'));
  assert.equal(Object.keys(s.hooks).length, EVENTS.length);
  assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('settings.json.bak-agent-bahcesi-')));
  assert.equal(run('--uninstall').status, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')), { theme: 'dark' });
});

test('bozuk settings.json\'a dokunulmaz', () => {
  const dir = tmpDir('cfg-bad');
  fs.writeFileSync(path.join(dir, 'settings.json'), '{ bozuk');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'setup.mjs'), '--no-start'], { env: { ...process.env, CLAUDE_CONFIG_DIR: dir }, encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.equal(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'), '{ bozuk');
});
