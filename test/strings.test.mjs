import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers.mjs';
import { t, KEYS } from '../public/js/strings.js';

test('every string key used in the code exists', () => {
  const used = new Set();
  for (const f of ['public/app.js', 'public/js/world.js']) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    for (const m of src.matchAll(/\bt\('([\w.-]+)'/g)) used.add(m[1]);
  }
  assert.ok(used.size > 40);
  for (const k of used) assert.ok(KEYS.includes(k), `unknown key ${k}`);
});

test('t() formats arguments and plurals', () => {
  assert.equal(t('proj.nAgents', 1), '1 agent');
  assert.equal(t('proj.nAgents', 3), '3 agents');
  assert.equal(t('time.ago', '5m'), '5m ago');
  assert.equal(t('no.such.key'), 'no.such.key');
});

test('the repository is English only (no Turkish characters in any source file)', () => {
  const TURKISH = /[\u00e7\u011f\u0131\u00f6\u015f\u00fc\u00c7\u011e\u0130\u00d6\u015e\u00dc]/;
  const skip = new Set(['node_modules', 'vendor', 'data', '.git', 'docs']);
  const bad = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.') && e.name !== '.github' && e.name !== '.gitignore') continue;
      if (skip.has(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(m?js|html|css|md|json|ya?ml)$|^(LICENSE|\.gitignore)$/.test(e.name)) {
        fs.readFileSync(p, 'utf8').split('\n').forEach((line, i) => { if (TURKISH.test(line)) bad.push(`${path.relative(ROOT, p)}:${i + 1}`); });
      }
    }
  };
  walk(ROOT);
  assert.deepEqual(bad, []);
});
