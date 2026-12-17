#!/usr/bin/env node
// Reports the state of a Claude session (and its agents) to Agent Archipelago.
//
//   node report.mjs init --name "Project name" [--cwd /path]    -> opens a new session, prints session=<id>
//   node report.mjs --session ID --agent A [--parent P] [--name N] [--role R] [--animal fox]
//                   [--status working|thinking|waiting|idle|done|error]
//                   [--task "..."] [--tool Bash] [--msg "..."] [--level error]
//
// --tool "" clears the tool. If the server is not running it is started automatically (disable with --no-start).
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA = process.env.AGENT_UI_DATA ? path.resolve(process.env.AGENT_UI_DATA) : path.join(ROOT, 'data');
const EVENTS = path.join(DATA, 'events');
const PORT = Number(process.env.AGENT_UI_PORT || 4777);
const STATUSES = ['working', 'thinking', 'waiting', 'idle', 'done', 'error'];

function parse(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { o._.push(a); continue; }
    const k = a.slice(2);
    const eq = k.indexOf('=');
    if (eq >= 0) o[k.slice(0, eq)] = k.slice(eq + 1);
    else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) o[k] = argv[++i];
    else o[k] = true;
  }
  return o;
}

const slug = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'session';

function fail(msg) { console.error(`report.mjs: ${msg}`); process.exit(1); }

function append(sessionId, ev) {
  fs.mkdirSync(EVENTS, { recursive: true });
  const line = JSON.stringify({ ts: Date.now(), ...ev }) + '\n';
  fs.appendFileSync(path.join(EVENTS, `${sessionId}.ndjson`), line);
}

function serverUp() {
  return new Promise((resolve) => {
    const sock = net.connect({ port: PORT, host: '127.0.0.1' });
    const done = (v) => { sock.destroy(); resolve(v); };
    sock.setTimeout(300, () => done(false));
    sock.on('connect', () => done(true));
    sock.on('error', () => done(false));
  });
}

async function ensureServer() {
  if (await serverUp()) return;
  const child = spawn(process.execPath, [path.join(ROOT, 'server.mjs')], { detached: true, stdio: 'ignore', cwd: ROOT });
  child.unref();
}

const args = parse(process.argv.slice(2));
const cmd = args._[0];

if (cmd === 'init') {
  const cwd = typeof args.cwd === 'string' ? args.cwd : process.cwd();
  const name = typeof args.name === 'string' ? args.name : path.basename(cwd);
  const id = typeof args.session === 'string' ? slug(args.session) : `${slug(path.basename(cwd))}-${crypto.randomBytes(2).toString('hex')}`;
  append(id, {
    session: id, agent: 'main', name: typeof args.agentname === 'string' ? args.agentname : 'Main agent',
    role: 'Main session', status: 'working', sessionName: name, cwd,
    task: typeof args.task === 'string' ? args.task : '',
  });
  if (!args['no-start']) await ensureServer();
  console.log(`session=${id}`);
  console.log(`panel=http://127.0.0.1:${PORT}`);
} else {
  if (typeof args.session !== 'string') fail('--session is required (run `init` first)');
  const id = slug(args.session);
  const ev = { session: id, agent: slug(typeof args.agent === 'string' ? args.agent : 'main') };
  if (typeof args.parent === 'string' && args.parent) ev.parent = slug(args.parent);
  for (const k of ['name', 'role', 'animal', 'task', 'msg', 'level', 'cwd']) if (typeof args[k] === 'string') ev[k] = args[k];
  if (args.tool !== undefined) ev.tool = args.tool === true ? '' : String(args.tool);
  if (args.status !== undefined) {
    if (!STATUSES.includes(args.status)) fail(`invalid --status; must be one of: ${STATUSES.join(', ')}`);
    ev.status = args.status;
  }
  append(id, ev);
  if (!args['no-start']) await ensureServer();
  console.log('ok');
}
