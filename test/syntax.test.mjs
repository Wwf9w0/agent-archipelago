import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT } from './helpers.mjs';

const files = [
  ...fs.readdirSync(ROOT).filter((f) => f.endsWith('.mjs')),
  'public/app.js',
  ...fs.readdirSync(path.join(ROOT, 'public', 'js')).filter((f) => f.endsWith('.js')).map((f) => `public/js/${f}`),
];

for (const f of files) {
  test(`sözdizimi: ${f}`, () => {
    const r = spawnSync(process.execPath, ['--check', path.join(ROOT, f)], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  });
}
