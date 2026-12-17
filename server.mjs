#!/usr/bin/env node
// Agent Archipelago server: watches data/events/*.ndjson and streams it live to the browser (SSE).
// Zero dependencies. Listens on 127.0.0.1 only.
//
//   node server.mjs            start in the foreground (stop with Ctrl+C)
//   node server.mjs start -d   start in the background
//   node server.mjs stop       stop the background server
//   node server.mjs restart    stop and start again in the background (after a code update)
//   node server.mjs status     is it running?
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createIcons } from './icons.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const DATA = process.env.AGENT_UI_DATA ? path.resolve(process.env.AGENT_UI_DATA) : path.join(ROOT, 'data');
const EVENTS = path.join(DATA, 'events');
const PORT = Number(process.env.AGENT_UI_PORT || 4777);
const HOST = '127.0.0.1';
const MAX_LOGS = 400;
const STATUSES = new Set(['working', 'thinking', 'waiting', 'idle', 'done', 'error']);
const ID_RE = /^[a-z0-9_-]{1,80}$/;
// Session files untouched for this many days are not loaded at startup (they are not deleted). 0 = no limit.
const KEEP_MS = Math.max(0, Number(process.env.AGENT_UI_KEEP_DAYS ?? 7)) * 86_400_000;
const PID_FILE = path.join(DATA, 'server.pid');

fs.mkdirSync(EVENTS, { recursive: true });

// ---------- command line: start / stop / restart / status ----------
const portUp = () => new Promise((resolve) => {
  const sock = net.connect({ port: PORT, host: HOST });
  const done = (v) => { sock.destroy(); resolve(v); };
  sock.setTimeout(400, () => done(false));
  sock.on('connect', () => done(true));
  sock.on('error', () => done(false));
});
const readPid = () => { try { const j = JSON.parse(fs.readFileSync(PID_FILE, 'utf8')); return j.port === PORT ? j.pid : 0; } catch { return 0; } };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function stop() {
  const pid = readPid();
  if (!pid || !alive(pid)) {
    if (await portUp()) { console.error(`Port ${PORT} is in use but there is no PID file (it may be an older version). Stop the process manually.`); return false; }
    console.log('Server is not running.');
    try { fs.unlinkSync(PID_FILE); } catch {}
    return true;
  }
  process.kill(pid, 'SIGTERM');
  for (let i = 0; i < 50 && (alive(pid) || await portUp()); i++) await new Promise((r) => setTimeout(r, 100));
  console.log(`Server stopped (PID ${pid}).`);
  return true;
}
function startDetached() {
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url)], { detached: true, stdio: 'ignore', cwd: ROOT, env: process.env });
  child.unref();
  console.log(`Agent Archipelago started in the background: http://${HOST}:${PORT}`);
}
const cmd = process.argv[2] || 'start';
const detach = process.argv.includes('-d') || process.argv.includes('--detach');
if (cmd === 'stop') process.exit((await stop()) ? 0 : 1);
if (cmd === 'status') {
  const up = await portUp(); const pid = readPid();
  console.log(up ? `Running: http://${HOST}:${PORT}${pid ? ` (PID ${pid})` : ''}` : 'Not running.');
  process.exit(up ? 0 : 1);
}
if (cmd === 'restart') { if (!(await stop())) process.exit(1); startDetached(); process.exit(0); }
if (cmd !== 'start') { console.error(`Unknown command: ${cmd} (start | stop | restart | status)`); process.exit(2); }
if (detach) { if (await portUp()) console.log(`Already running: http://${HOST}:${PORT}`); else startDetached(); process.exit(0); }

/** @type {Map<string, any>} */
const sessions = new Map();
const offsets = new Map(); // file -> { pos, rest: Buffer }
const clients = new Set();

const str = (v, max = 500) => (v == null ? '' : String(v).slice(0, max));

function applyEvent(sid, ev) {
  const ts = Number(ev.ts) || Date.now();
  let s = sessions.get(sid);
  if (!s) {
    s = { id: sid, name: sid, cwd: '', started: ts, updated: ts, agents: new Map() };
    sessions.set(sid, s);
  }
  if (ev.sessionName) s.name = str(ev.sessionName, 120);
  if (ev.cwd) s.cwd = str(ev.cwd, 300);
  s.updated = Math.max(s.updated, ts);

  const aid = str(ev.agent || 'main', 80);
  let a = s.agents.get(aid);
  const isNew = !a;
  if (!a) {
    a = { id: aid, parent: null, name: aid, role: '', animal: '', status: 'idle', task: '', tool: '', started: ts, updated: ts, logs: [] };
    s.agents.set(aid, a);
  }
  a.updated = Math.max(a.updated, ts);
  const logs = [];
  const push = (entry) => { entry.ts = ts; a.logs.push(entry); logs.push(entry); };

  if (ev.parent) a.parent = str(ev.parent, 80);
  if (ev.name) a.name = str(ev.name, 80);
  if (ev.role) a.role = str(ev.role, 120);
  if (ev.animal) a.animal = str(ev.animal, 16);

  if (ev.task !== undefined && str(ev.task, 400) !== a.task) {
    a.task = str(ev.task, 400);
    if (a.task) push({ type: 'task', text: a.task });
  }
  if (isNew) push({ type: 'status', text: 'joined', status: STATUSES.has(ev.status) ? ev.status : 'idle' });

  if (STATUSES.has(ev.status) && ev.status !== a.status) {
    const old = a.status;
    a.status = ev.status;
    if (!isNew) push({ type: 'status', text: `${old} → ${ev.status}`, status: ev.status });
    if (ev.status === 'done' || ev.status === 'error') a.tool = '';
  } else if (isNew && STATUSES.has(ev.status)) {
    a.status = ev.status;
  }

  if (ev.tool !== undefined) {
    a.tool = str(ev.tool, 60);
    if (a.tool) push({ type: 'tool', tool: a.tool, text: str(ev.msg, 1500) });
  } else if (ev.msg) {
    push({ type: 'msg', level: ev.level === 'error' ? 'error' : 'info', text: str(ev.msg, 1500) });
  }

  if (a.logs.length > MAX_LOGS) a.logs.splice(0, a.logs.length - MAX_LOGS);
  return { session: sessionMeta(s), agent: agentMeta(a), logs };
}

// ---------- project icon: the project's own app icon (icons.mjs) ----------
const icons = createIcons(DATA);

// session with no recorded folder: use the record of the same Claude session (same id suffix) whose folder is known
function sessionIcon(s) {
  if (s.cwd) return icons.forCwd(s.cwd);
  const tag = (s.id.match(/-([0-9a-f]{6,})$/) || [])[1];
  if (!tag) return null;
  for (const o of sessions.values()) if (o !== s && o.cwd && o.id.endsWith(`-${tag}`)) { const r = icons.forCwd(o.cwd); if (r) return r; }
  return null;
}

// ---------- custom project names (renamed in the sidebar, kept in data/names.json) ----------
const NAMES_FILE = path.join(DATA, 'names.json');
const NAME_MAX = 60;
let names = {};
try { const j = JSON.parse(fs.readFileSync(NAMES_FILE, 'utf8')); if (j && typeof j === 'object' && !Array.isArray(j)) names = j; } catch { /* none yet */ }
function saveNames() {
  fs.mkdirSync(DATA, { recursive: true });
  const tmp = `${NAMES_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(names, null, 2) + '\n');
  fs.renameSync(tmp, NAMES_FILE);
}
// A name belongs to the project folder, so later sessions in the same folder keep it.
// Sessions without a folder borrow it from the record of the same Claude session (same id suffix), else use their id.
function projectKey(s) {
  if (s.cwd) return `dir:${s.cwd}`;
  const tag = (s.id.match(/-([0-9a-f]{6,})$/) || [])[1];
  if (tag) for (const o of sessions.values()) if (o !== s && o.cwd && o.id.endsWith(`-${tag}`)) return `dir:${o.cwd}`;
  return `id:${s.id}`;
}
const cleanName = (v) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);

const sessionMeta = (s) => {
  const custom = Object.hasOwn(names, projectKey(s)) ? names[projectKey(s)] : '';
  return { id: s.id, name: custom || s.name, autoName: s.name, renamed: !!custom, cwd: s.cwd, started: s.started, updated: s.updated, icon: sessionIcon(s)?.v || '' };
};
const agentMeta = ({ logs, ...rest }) => rest;
const snapshot = () => [...sessions.values()].map((s) => ({ ...sessionMeta(s), agents: [...s.agents.values()] }));

function broadcast(event, data) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(msg);
}

function poll() {
  let files;
  try { files = fs.readdirSync(EVENTS).filter((f) => f.endsWith('.ndjson')); } catch { return; }
  const seen = new Set();
  for (const f of files) {
    const sid = f.slice(0, -'.ndjson'.length);
    if (!ID_RE.test(sid)) continue;
    const p = path.join(EVENTS, f);
    seen.add(p);
    let st;
    try { st = fs.statSync(p); } catch { continue; }
    if (!offsets.has(p) && KEEP_MS && Date.now() - st.mtimeMs > KEEP_MS) continue; // too old: skip
    let o = offsets.get(p) || { pos: 0, rest: Buffer.alloc(0) };
    if (st.size < o.pos) o = { pos: 0, rest: Buffer.alloc(0) };
    if (st.size > o.pos) {
      const buf = Buffer.alloc(st.size - o.pos);
      const fd = fs.openSync(p, 'r');
      try { fs.readSync(fd, buf, 0, buf.length, o.pos); } finally { fs.closeSync(fd); }
      o.pos = st.size;
      const data = Buffer.concat([o.rest, buf]);
      const idx = data.lastIndexOf(10);
      if (idx >= 0) {
        const complete = data.subarray(0, idx).toString('utf8');
        o.rest = data.subarray(idx + 1);
        for (const line of complete.split('\n')) {
          if (!line.trim()) continue;
          try { broadcast('update', applyEvent(sid, JSON.parse(line))); } catch { /* skip malformed line */ }
        }
      } else {
        o.rest = data;
      }
    }
    offsets.set(p, o);
  }
  for (const p of [...offsets.keys()]) {
    if (!seen.has(p)) {
      offsets.delete(p);
      const sid = path.basename(p, '.ndjson');
      if (sessions.delete(sid)) broadcast('remove', { session: sid });
    }
  }
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.wasm': 'application/wasm' };

function clearSessions(filter) {
  let n = 0;
  for (const s of [...sessions.values()]) {
    if (!filter(s)) continue;
    try { fs.unlinkSync(path.join(EVENTS, `${s.id}.ndjson`)); n++; } catch { /* missing */ }
  }
  poll();
  return n;
}

// POSTs from other sites are refused (a missing Origin means a non-browser client such as curl)
function sameOrigin(req) {
  const origin = req.headers.origin;
  return !origin || origin === `http://127.0.0.1:${PORT}` || origin === `http://localhost:${PORT}`;
}

const server = http.createServer((req, res) => {
  // DNS rebinding protection: only accept requests addressed to localhost names
  const host = (req.headers.host || '').split(':')[0];
  if (host !== '127.0.0.1' && host !== 'localhost') { res.writeHead(403); return res.end('forbidden'); }
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch { res.writeHead(400); return res.end('bad request'); }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');

  if (url.pathname === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(`retry: 2000\nevent: snapshot\ndata: ${JSON.stringify(snapshot())}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (url.pathname === '/api/state') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(snapshot()));
  }
  if (req.method === 'POST' && !sameOrigin(req)) { res.writeHead(403); return res.end('forbidden'); }
  if (req.method === 'POST' && url.pathname === '/api/rename') {
    const sid = url.searchParams.get('session') || '';
    const s = ID_RE.test(sid) && sessions.get(sid);
    if (!s) { res.writeHead(400); return res.end('bad session'); }
    // JSON only: a cross-site form cannot send it without a preflight
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) { res.writeHead(415); return res.end('json required'); }
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (c) => { body += c; if (body.length > 2048) req.destroy(); });
    req.on('end', () => {
      let name;
      try { name = cleanName(JSON.parse(body).name); } catch { res.writeHead(400); return res.end('bad json'); }
      const k = projectKey(s);
      if (name && name !== s.name) names[k] = name; else delete names[k];
      try { saveNames(); } catch { res.writeHead(500); return res.end('could not save'); }
      const changed = [...sessions.values()].filter((o) => projectKey(o) === k).map(sessionMeta);
      broadcast('sessions', changed);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ name: sessionMeta(s).name, renamed: !!names[k] }));
    });
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/clear') {
    const only = url.searchParams.get('session');
    let n;
    if (only) {
      if (!ID_RE.test(only)) { res.writeHead(400); return res.end('bad session'); }
      n = clearSessions((s) => s.id === only);
    } else {
      n = clearSessions((s) => s.agents.size > 0 && [...s.agents.values()].every((a) => a.status === 'done'));
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ cleared: n }));
  }

  if (url.pathname === '/api/icon') {
    const sid = url.searchParams.get('session') || '';
    const s = ID_RE.test(sid) && sessions.get(sid);
    const rec = s && sessionIcon(s);
    if (!rec) { res.writeHead(404); return res.end('no icon'); }
    return fs.readFile(rec.file, (err, buf) => {
      if (err) { res.writeHead(404); return res.end('no icon'); }
      const ext = path.extname(rec.file).toLowerCase();
      res.writeHead(200, {
        'Content-Type': ext === '.jpg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : MIME[ext] || 'application/octet-stream',
        // the URL carries the icon version (?v=), so it can be cached for a long time
        'Cache-Control': url.searchParams.get('v') ? 'max-age=604800, immutable' : 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      });
      res.end(buf);
    });
  }

  // static files
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end('bad request'); }
  if (rel.includes('\0')) { res.writeHead(400); return res.end('bad request'); }
  if (rel === '/') rel = '/index.html';
  const file = path.join(PUBLIC, path.normalize(rel));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end('forbidden'); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    // large libraries under vendor/ (three.js, rapier) never change: let the browser cache them for a day
    const cache = rel.startsWith('/vendor/') ? 'public, max-age=86400' : 'no-cache';
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': cache });
    res.end(buf);
  });
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') { console.log(`Agent Archipelago is already running: http://${HOST}:${PORT}`); process.exit(0); }
  throw e;
});

function shutdown() {
  try { if (readPid() === process.pid) fs.unlinkSync(PID_FILE); } catch {}
  for (const res of clients) res.end();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

poll();
setInterval(poll, 400);
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 15000);
server.listen(PORT, HOST, () => {
  try { fs.writeFileSync(PID_FILE, JSON.stringify({ pid: process.pid, port: PORT, started: Date.now() })); } catch {}
  console.log(`Agent Archipelago: http://${HOST}:${PORT}`);
});
