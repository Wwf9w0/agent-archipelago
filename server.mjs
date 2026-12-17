#!/usr/bin/env node
// Agent Bahçesi sunucusu: data/events/*.ndjson dosyalarını izler, canlı olarak tarayıcıya (SSE) akıtır.
// Sıfır bağımlılık. Yalnızca 127.0.0.1 üzerinde dinler.
//
//   node server.mjs            ön planda başlat (Ctrl+C ile durur)
//   node server.mjs start -d   arka planda başlat
//   node server.mjs stop       arka plandaki sunucuyu durdur
//   node server.mjs restart    durdur ve arka planda yeniden başlat (kod güncellemesinden sonra)
//   node server.mjs status     çalışıyor mu?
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
// Bu kadar gündür dokunulmamış session dosyaları açılışta yüklenmez (silinmez). 0 = sınır yok.
const KEEP_MS = Math.max(0, Number(process.env.AGENT_UI_KEEP_DAYS ?? 7)) * 86_400_000;
const PID_FILE = path.join(DATA, 'server.pid');

fs.mkdirSync(EVENTS, { recursive: true });

// ---------- komut satırı: start / stop / restart / status ----------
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
    if (await portUp()) { console.error(`Port ${PORT} kullanımda ama PID dosyası yok (eski bir sürüm olabilir). Süreci elle durdurun.`); return false; }
    console.log('Sunucu zaten çalışmıyor.');
    try { fs.unlinkSync(PID_FILE); } catch {}
    return true;
  }
  process.kill(pid, 'SIGTERM');
  for (let i = 0; i < 50 && (alive(pid) || await portUp()); i++) await new Promise((r) => setTimeout(r, 100));
  console.log(`Sunucu durduruldu (PID ${pid}).`);
  return true;
}
function startDetached() {
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url)], { detached: true, stdio: 'ignore', cwd: ROOT, env: process.env });
  child.unref();
  console.log(`Agent Bahçesi arka planda başladı: http://${HOST}:${PORT}`);
}
const cmd = process.argv[2] || 'start';
const detach = process.argv.includes('-d') || process.argv.includes('--detach');
if (cmd === 'stop') process.exit((await stop()) ? 0 : 1);
if (cmd === 'status') {
  const up = await portUp(); const pid = readPid();
  console.log(up ? `Çalışıyor: http://${HOST}:${PORT}${pid ? ` (PID ${pid})` : ''}` : 'Çalışmıyor.');
  process.exit(up ? 0 : 1);
}
if (cmd === 'restart') { if (!(await stop())) process.exit(1); startDetached(); process.exit(0); }
if (cmd !== 'start') { console.error(`Bilinmeyen komut: ${cmd} (start | stop | restart | status)`); process.exit(2); }
if (detach) { if (await portUp()) console.log(`Zaten çalışıyor: http://${HOST}:${PORT}`); else startDetached(); process.exit(0); }

/** @type {Map<string, any>} */
const sessions = new Map();
const offsets = new Map(); // dosya -> { pos, rest: Buffer }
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
  if (isNew) push({ type: 'status', text: 'sahneye çıktı', status: STATUSES.has(ev.status) ? ev.status : 'idle' });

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

// ---------- proje ikonu: projenin kendi uygulama ikonu (icons.mjs) ----------
const icons = createIcons(DATA);

// klasörü kayıtlı olmayan oturum: aynı Claude oturumunun (aynı kimlik soneki) klasörü bilinen kaydını kullan
function sessionIcon(s) {
  if (s.cwd) return icons.forCwd(s.cwd);
  const tag = (s.id.match(/-([0-9a-f]{6,})$/) || [])[1];
  if (!tag) return null;
  for (const o of sessions.values()) if (o !== s && o.cwd && o.id.endsWith(`-${tag}`)) { const r = icons.forCwd(o.cwd); if (r) return r; }
  return null;
}

const sessionMeta = (s) => ({ id: s.id, name: s.name, cwd: s.cwd, started: s.started, updated: s.updated, icon: sessionIcon(s)?.v || '' });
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
    if (!offsets.has(p) && KEEP_MS && Date.now() - st.mtimeMs > KEEP_MS) continue; // çok eski: yükleme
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
          try { broadcast('update', applyEvent(sid, JSON.parse(line))); } catch { /* bozuk satırı atla */ }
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
    try { fs.unlinkSync(path.join(EVENTS, `${s.id}.ndjson`)); n++; } catch { /* yok */ }
  }
  poll();
  return n;
}

const server = http.createServer((req, res) => {
  // DNS rebinding koruması: yalnızca localhost adlarıyla gelen istekler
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
  if (req.method === 'POST' && url.pathname === '/api/clear') {
    const origin = req.headers.origin;
    if (origin && origin !== `http://127.0.0.1:${PORT}` && origin !== `http://localhost:${PORT}`) { res.writeHead(403); return res.end('forbidden'); }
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
        // adres ikon sürümünü (?v=) taşıdığı için uzun süre saklanabilir
        'Cache-Control': url.searchParams.get('v') ? 'max-age=604800, immutable' : 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      });
      res.end(buf);
    });
  }

  // statik dosyalar
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end('bad request'); }
  if (rel.includes('\0')) { res.writeHead(400); return res.end('bad request'); }
  if (rel === '/') rel = '/index.html';
  const file = path.join(PUBLIC, path.normalize(rel));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end('forbidden'); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    // vendor/ altındaki büyük kütüphaneler (three.js, rapier) değişmez: tarayıcı bir gün saklasın
    const cache = rel.startsWith('/vendor/') ? 'public, max-age=86400' : 'no-cache';
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': cache });
    res.end(buf);
  });
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') { console.log(`Agent Bahçesi zaten çalışıyor: http://${HOST}:${PORT}`); process.exit(0); }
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
  console.log(`Agent Bahçesi: http://${HOST}:${PORT}`);
});
