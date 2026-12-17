#!/usr/bin/env node
// Claude Code hook köprüsü: her Claude Code session'ını (ve alt agent'larını) Agent Bahçesi'ne otomatik bildirir.
// ~/.claude/settings.json içindeki hook'lar bu betiği çağırır; olay JSON'u stdin'den gelir.
//
//   echo '{"hook_event_name":"PreToolUse","session_id":"...","cwd":"...","tool_name":"Bash"}' | node claude-hook.mjs
//
// Hiçbir zaman Claude'u engellemez: her hatada sessizce 0 ile çıkar.
// Kapatmak için: AGENT_UI_OFF=1 ortam değişkeni ya da `node setup.mjs --uninstall`.
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA = process.env.AGENT_UI_DATA ? path.resolve(process.env.AGENT_UI_DATA) : path.join(ROOT, 'data');
const EVENTS = path.join(DATA, 'events');
const PORT = Number(process.env.AGENT_UI_PORT || 4777);

const slug = (s) => String(s).toLowerCase().replace(/ı/g, 'i').normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

function readStdin() {
  try { return fs.readFileSync(0, 'utf8'); } catch { return ''; }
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

// Aracın kısa özeti: komutun, dosyanın ya da aramanın ne olduğu (en çok 160 karakter).
function toolSummary(name, input = {}) {
  const i = input || {};
  if (name === 'Bash') return clip(i.description || i.command, 160);
  if (['Read', 'Edit', 'Write', 'NotebookEdit'].includes(name)) return clip(i.file_path || i.notebook_path, 160);
  if (name === 'Grep' || name === 'Glob') return clip(i.pattern, 160);
  if (name === 'Agent' || name === 'Task') return clip(`${i.subagent_type || 'agent'}: ${i.description || ''}`, 160);
  if (name === 'Skill') return clip(i.skill, 160);
  if (name === 'WebFetch' || name === 'WebSearch') return clip(i.url || i.query, 160);
  return clip(i.description || i.prompt || i.query || '', 160);
}

// Session'ın ilk klasörü: session sonradan cd yapsa da panelde aynı ada kalır
// (yoksa her klasör değişiminde ikinci bir hayvan açılırdı).
function firstCwd(h) {
  const sid = slug(h.session_id || 'x').replace(/-/g, '').slice(0, 16) || 'x';
  const dir = path.join(DATA, 'hook-seen');
  const file = path.join(dir, sid);
  try { return fs.readFileSync(file, 'utf8') || h.cwd || ''; } catch {}
  try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, h.cwd || ''); } catch {}
  return h.cwd || '';
}

// Alt agent adları: ana agent Agent/Task aracını çağırınca açıklamasını sıraya koyar,
// SubagentStart gelince aynı türdeki en eski açıklama o agent'ın adı olur. Ad dosyada tutulur ve
// alt agent'ın her olayıyla gönderilir: hook'lar eşzamansız çalıştığı için olaylar sırasız gelebilir.
const seenDir = () => path.join(DATA, 'hook-seen');
const sidKey = (h) => slug(h.session_id || 'x').replace(/-/g, '').slice(0, 16) || 'x';
function readJson(file, def) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return def; } }
function writeJson(file, v) { try { fs.mkdirSync(seenDir(), { recursive: true }); fs.writeFileSync(file, JSON.stringify(v)); } catch {} }
const namesFile = (h) => path.join(seenDir(), `${sidKey(h)}.names.json`);
const pendingFile = (h) => path.join(seenDir(), `${sidKey(h)}.pending.json`);

function rememberSpawn(h) {
  const i = h.tool_input || {};
  const desc = clip(i.description || i.name || '', 60);
  if (!desc) return;
  const now = Date.now();
  const list = readJson(pendingFile(h), []).filter((p) => now - p.ts < 30 * 60000);
  list.push({ type: i.subagent_type || 'general-purpose', desc, ts: now });
  writeJson(pendingFile(h), list.slice(-50));
}

function nameFor(h) {
  const names = readJson(namesFile(h), {});
  if (names[h.agent_id]) return names[h.agent_id];
  if (h.hook_event_name !== 'SubagentStart') return '';
  const list = readJson(pendingFile(h), []);
  let i = list.findIndex((p) => p.type === h.agent_type);
  if (i < 0) i = list.findIndex((p) => !h.agent_type || p.type === 'general-purpose');
  if (i < 0) return '';
  const [p] = list.splice(i, 1);
  writeJson(pendingFile(h), list);
  names[h.agent_id] = p.desc;
  writeJson(namesFile(h), names);
  return p.desc;
}

function sessionId(h) {
  const proj = slug(path.basename(h.cwd || 'claude')).slice(0, 40) || 'claude';
  const sid = slug(h.session_id || 'x').replace(/-/g, '').slice(0, 8) || 'x';
  return `cc-${proj}-${sid}`;
}

function build(h) {
  h = { ...h, cwd: firstCwd(h) };
  const ev = h.hook_event_name;
  const sub = h.agent_id ? slug(h.agent_id).slice(0, 60) : '';
  // Proje adı her olayla gider: hook'lar kurulmadan önce açılmış session'lar da adını alır.
  const base = { session: sessionId(h), agent: sub || 'main', sessionName: path.basename(h.cwd || 'Claude'), cwd: h.cwd || '' };
  if (sub) {
    base.parent = 'main';
    const nm = nameFor(h);
    if (nm) base.name = nm;
    if (h.agent_type) base.role = clip(h.agent_type, 100);
  }
  if (ev === 'PreToolUse' && (h.tool_name === 'Agent' || h.tool_name === 'Task')) rememberSpawn(h);
  const out = [];
  switch (ev) {
    case 'SessionStart':
      out.push({ ...base, agent: 'main', name: 'Claude', role: 'Ana session', status: 'idle',
        sessionName: path.basename(h.cwd || 'Claude'), cwd: h.cwd || '', msg: `session başladı (${h.source || 'startup'})` });
      break;
    case 'UserPromptSubmit':
      out.push({ ...base, agent: 'main', name: 'Claude', sessionName: path.basename(h.cwd || 'Claude'), cwd: h.cwd || '',
        status: 'thinking', task: clip(h.prompt, 200) });
      break;
    case 'PreToolUse':
      out.push({ ...base, status: 'working', tool: h.tool_name || '', msg: toolSummary(h.tool_name, h.tool_input) });
      break;
    case 'PostToolUse':
      out.push({ ...base, status: 'thinking', tool: '' });
      break;
    case 'PostToolUseFailure':
      out.push({ ...base, status: 'thinking', tool: '', level: 'error', msg: clip(`${h.tool_name} hata: ${h.error || ''}`, 300) });
      break;
    case 'Notification':
      out.push({ ...base, agent: 'main', status: 'waiting', msg: clip(h.message, 300) });
      break;
    case 'PermissionRequest':
      out.push({ ...base, status: 'waiting', msg: clip(`izin bekliyor: ${h.tool_name || ''}`, 300) });
      break;
    case 'Stop':
      out.push({ ...base, agent: 'main', status: 'idle', tool: '' });
      break;
    case 'SubagentStart':
      out.push({ ...base, status: 'working', name: base.name || clip(h.agent_type || 'alt agent', 60), role: clip(h.agent_type || '', 100) });
      break;
    case 'SubagentStop':
      out.push({ ...base, status: 'done' });
      break;
    case 'SessionEnd':
      out.push({ ...base, agent: 'main', status: 'done', msg: `session bitti (${h.reason || ''})` });
      break;
    default:
      return [];
  }
  return out;
}

async function main() {
  if (process.env.AGENT_UI_OFF) return;
  let h;
  try { h = JSON.parse(readStdin() || '{}'); } catch { return; }
  const events = build(h);
  if (!events.length) return;
  fs.mkdirSync(EVENTS, { recursive: true });
  const file = path.join(EVENTS, `${events[0].session}.ndjson`);
  fs.appendFileSync(file, events.map((e) => JSON.stringify({ ts: Date.now(), ...e })).join('\n') + '\n');
  await ensureServer();
}

export { build, sessionId, toolSummary };

// Doğrudan çalıştırıldıysa (hook olarak) işle; testlerde içe aktarılınca çalışmaz.
const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
if (process.argv[1] && real(path.resolve(process.argv[1])) === real(fileURLToPath(import.meta.url))) {
  main().catch(() => {}).finally(() => process.exit(0));
}
