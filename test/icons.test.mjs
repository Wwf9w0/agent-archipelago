import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createIcons } from '../icons.mjs';
import { tmpDir, fakePng } from './helpers.mjs';

test('alt klasörden proje kökü bulunur ve ikon setinden ~180px seçilir', () => {
  const proj = tmpDir('proj');
  fs.writeFileSync(path.join(proj, 'package.json'), '{}');
  const set = path.join(proj, 'ios', 'Rocket', 'Images.xcassets', 'AppIcon.appiconset');
  for (const w of [40, 180, 1024]) fakePng(path.join(set, `icon-${w}.png`), w);
  fs.mkdirSync(path.join(proj, 'src', 'deep'), { recursive: true });
  const icons = createIcons(tmpDir('data'));
  const rec = icons.forCwd(path.join(proj, 'src', 'deep'));
  assert.ok(rec, 'ikon bulunmalı');
  assert.ok(fs.existsSync(rec.file), 'küçük kopya data/icons altında olmalı');
  const index = JSON.parse(fs.readFileSync(path.join(path.dirname(rec.file), 'index.json'), 'utf8'));
  assert.match(Object.values(index)[0].src, /icon-180\.png$/);
});

test('ayar dosyasında tanımlı ikon (Expo app.json) önce gelir', () => {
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

test('ikonu olmayan projede null döner, proje dışına çıkmaz', () => {
  const proj = tmpDir('bos');
  fs.writeFileSync(path.join(proj, 'package.json'), '{}');
  assert.equal(createIcons(tmpDir('data')).forCwd(proj), null);
  assert.equal(createIcons(tmpDir('data')).forCwd('göreli/yol'), null);
});
