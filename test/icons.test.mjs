import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createIcons } from '../icons.mjs';
import { tmpDir, fakePng } from './helpers.mjs';

test('finds the project root from a subfolder and picks ~180px from the icon set', () => {
  const proj = tmpDir('proj');
  fs.writeFileSync(path.join(proj, 'package.json'), '{}');
  const set = path.join(proj, 'ios', 'Rocket', 'Images.xcassets', 'AppIcon.appiconset');
  for (const w of [40, 180, 1024]) fakePng(path.join(set, `icon-${w}.png`), w);
  fs.mkdirSync(path.join(proj, 'src', 'deep'), { recursive: true });
  const icons = createIcons(tmpDir('data'));
  const rec = icons.forCwd(path.join(proj, 'src', 'deep'));
  assert.ok(rec, 'icon should be found');
  assert.ok(fs.existsSync(rec.file), 'small copy should be under data/icons');
  const index = JSON.parse(fs.readFileSync(path.join(path.dirname(rec.file), 'index.json'), 'utf8'));
  assert.match(Object.values(index)[0].src, /icon-180\.png$/);
});

test('an icon declared in a config file (Expo app.json) takes priority', () => {
  const proj = tmpDir('expo');
  fs.writeFileSync(path.join(proj, 'package.json'), '{}');
  fs.writeFileSync(path.join(proj, 'app.json'), JSON.stringify({ expo: { icon: './assets/brand.png' } }));
  fakePng(path.join(proj, 'assets', 'brand.png'), 256);
  fakePng(path.join(proj, 'public', 'favicon.png'), 32);
  const dataDir = tmpDir('data');
  assert.ok(createIcons(dataDir).forCwd(proj));
  const index = JSON.parse(fs.readFileSync(path.join(dataDir, 'icons', 'index.json'), 'utf8'));
  assert.match(Object.values(index)[0].src, /brand\.png$/);
});

test('returns null for a project without an icon and never leaves the project', () => {
  const proj = tmpDir('empty');
  fs.writeFileSync(path.join(proj, 'package.json'), '{}');
  assert.equal(createIcons(tmpDir('data')).forCwd(proj), null);
  assert.equal(createIcons(tmpDir('data')).forCwd('relative/path'), null);
});
