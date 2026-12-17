import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT, tmpDir, fakePng } from './helpers.mjs';

const PORT = 41000 + Math.floor(Math.random() * 2000);
const DATA = tmpDir('srv');
let srv;

/** Plain http request so the Host header and raw path can be controlled */
function get(p, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: PORT, path: p, headers }, (res) => {
      let body = '';
      res.on('data', (d) => { body += d; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 5000) {
  const t0 = Date.now();
  for (;;) {
    try { const v = await fn(); if (v) return v; } catch {}
    if (Date.now() - t0 > ms) throw new Error('timed out');
    await wait(100);
  }
}

before(async () => {
  srv = spawn(process.execPath, [path.join(ROOT, 'server.mjs')], { env: { ...process.env, AGENT_UI_DATA: DATA, AGENT_UI_PORT: String(PORT) }, stdio: 'ignore' });
  await until(async () => (await get('/api/state')).status === 200);
});
after(() => { srv?.kill('SIGTERM'); });

test('page and security headers', async () => {
  const r = await get('/');
  assert.equal(r.status, 200);
  assert.match(r.body, /<title>Agent Archipelago<\/title>/);
  assert.equal(r.headers['x-content-type-options'], 'nosniff');
  assert.equal(r.headers['x-frame-options'], 'DENY');
});

test('event file is read live, state and project icon are served', async () => {
  const proj = tmpDir('icon-proj');
  fs.writeFileSync(path.join(proj, 'package.json'), '{}');
  fakePng(path.join(proj, 'icon.png'), 128);
  const line = (o) => JSON.stringify({ ts: Date.now(), session: 'test-session', ...o }) + '\n';
  fs.appendFileSync(path.join(DATA, 'events', 'test-session.ndjson'),
    line({ agent: 'main', status: 'working', sessionName: 'Test', cwd: proj }) + line({ agent: 'helper', parent: 'main', name: 'Helper', status: 'thinking' }));
  const s = await until(async () => JSON.parse((await get('/api/state')).body).find((x) => x.id === 'test-session' && x.agents.length === 2));
  assert.equal(s.name, 'Test');
  assert.ok(s.icon, 'icon version should be present');
  const ic = await get(`/api/icon?session=test-session&v=${s.icon}`);
  assert.equal(ic.status, 200);
  assert.match(ic.headers['content-security-policy'], /sandbox/);
});

test('foreign Host header is rejected (DNS rebinding)', async () => {
  assert.equal((await get('/api/state', { Host: 'evil.example:4777' })).status, 403);
});

test('malformed and evasive paths do not crash the server or escape public/', async () => {
  assert.equal((await get('/%E0%A4%A')).status, 400);
  for (const p of ['/..%2fserver.mjs', '/%2e%2e/server.mjs', '/vendor/..%2f..%2fserver.mjs', '/a%00b']) {
    const r = await get(p);
    assert.notEqual(r.status, 200, p);
    assert.doesNotMatch(r.body, /createServer/, p);
  }
  assert.equal((await get('/api/state')).status, 200, 'server should stay up');
});

test('clear request from another site is rejected', async () => {
  const r = await new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port: PORT, path: '/api/clear', method: 'POST', headers: { Origin: 'https://evil.example' } }, (res) => { res.resume(); resolve(res.statusCode); });
    req.end();
  });
  assert.equal(r, 403);
});

function post(p, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: PORT, path: p, method: 'POST', headers: { 'Content-Type': 'application/json', ...headers } }, (res) => {
      let b = '';
      res.on('data', (d) => { b += d; });
      res.on('end', () => resolve({ status: res.statusCode, body: b }));
    });
    req.on('error', reject);
    req.end(body == null ? undefined : typeof body === 'string' ? body : JSON.stringify(body));
  });
}

test('a project can be renamed; the name is kept per folder and can be reset', async () => {
  const cwd = path.join(DATA, 'my-folder');
  const ev = (sid) => JSON.stringify({ ts: Date.now(), session: sid, agent: 'main', status: 'working', sessionName: 'my-folder', cwd }) + '\n';
  fs.appendFileSync(path.join(DATA, 'events', 'cc-my-folder-aaaaaaaa.ndjson'), ev('cc-my-folder-aaaaaaaa'));
  const find = async (sid) => (JSON.parse((await get('/api/state')).body)).find((s) => s.id === sid);
  await until(() => find('cc-my-folder-aaaaaaaa'));

  const r = await post('/api/rename?session=cc-my-folder-aaaaaaaa', { name: '  Boopfall \n' });
  assert.equal(r.status, 200);
  assert.deepEqual(JSON.parse(r.body), { name: 'Boopfall', renamed: true });
  const s = await find('cc-my-folder-aaaaaaaa');
  assert.equal(s.name, 'Boopfall');
  assert.equal(s.autoName, 'my-folder');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(DATA, 'names.json'), 'utf8')), { [`dir:${cwd}`]: 'Boopfall' });

  // a later session in the same folder gets the custom name too
  fs.appendFileSync(path.join(DATA, 'events', 'cc-my-folder-bbbbbbbb.ndjson'), ev('cc-my-folder-bbbbbbbb'));
  assert.equal((await until(() => find('cc-my-folder-bbbbbbbb'))).name, 'Boopfall');

  // an empty name goes back to the folder name
  assert.equal((await post('/api/rename?session=cc-my-folder-aaaaaaaa', { name: '' })).status, 200);
  assert.equal((await find('cc-my-folder-aaaaaaaa')).name, 'my-folder');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(DATA, 'names.json'), 'utf8')), {});
});

test('rename rejects bad input and other sites', async () => {
  assert.equal((await post('/api/rename?session=nope', { name: 'x' })).status, 400);
  assert.equal((await post('/api/rename?session=../x', { name: 'x' })).status, 400);
  assert.equal((await post('/api/rename?session=cc-my-folder-aaaaaaaa', 'name=x', { 'Content-Type': 'application/x-www-form-urlencoded' })).status, 415);
  assert.equal((await post('/api/rename?session=cc-my-folder-aaaaaaaa', '{bad')).status, 400);
  assert.equal((await post('/api/rename?session=cc-my-folder-aaaaaaaa', { name: 'x' }, { Origin: 'https://evil.example' })).status, 403);
});
