#!/usr/bin/env node
// Agent Bahçesi kurulumu: Claude Code hook'larını ~/.claude/settings.json dosyasına ekler (ya da kaldırır).
//
//   node setup.mjs               hook'ları kur / güncelle ve sunucuyu arka planda başlat
//   node setup.mjs --dry-run     değişiklik yapmadan ne yapılacağını göster
//   node setup.mjs --uninstall   hook'ları kaldır (diğer hook'lara dokunmaz)
//   node setup.mjs --no-start    sunucuyu başlatma
//
// Güvenli: önce yedek alır (settings.json.bak-agent-bahcesi-<zaman>), dosyayı atomik yazar,
// yalnızca bu projenin hook'larına dokunur; tekrar çalıştırmak aynı hook'u ikinci kez eklemez.
// Ayar klasörü CLAUDE_CONFIG_DIR ile değiştirilebilir.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const HOOK = path.join(ROOT, 'claude-hook.mjs');
const CONFIG_DIR = process.env.CLAUDE_CONFIG_DIR ? path.resolve(process.env.CLAUDE_CONFIG_DIR) : path.join(os.homedir(), '.claude');
const SETTINGS = path.join(CONFIG_DIR, 'settings.json');
const PORT = Number(process.env.AGENT_UI_PORT || 4777);

/** Arayüzün dinlediği Claude Code olayları */
export const EVENTS = [
  'SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure',
  'Notification', 'Stop', 'SubagentStart', 'SubagentStop', 'SessionEnd',
];

const args = new Set(process.argv.slice(2));
const DRY = args.has('--dry-run');
const UNINSTALL = args.has('--uninstall');
const NO_START = args.has('--no-start');

const shellQuote = (p) => `"${p.replace(/(["\\$`])/g, '\\$1')}"`;
export const hookCommand = (hookPath = HOOK) => `node ${shellQuote(hookPath)}`;

/** Bu projeye ait bir hook mu? (bu klasör ya da eski bir kopyası) */
export function isOurs(cmd, hookPath = HOOK) {
  const c = String(cmd || '');
  if (!c.includes('claude-hook.mjs')) return false;
  return c.includes(hookPath) || c.includes(path.dirname(hookPath)) || /agent[-_ ]?(bah[cç]esi|aray[uü]z)/i.test(c);
}

/** settings nesnesinden bu projenin hook'larını çıkarır; boşalan grupları/olayları siler. Kaç tane çıktığını döner. */
export function removeOurs(settings, hookPath = HOOK) {
  let removed = 0;
  const hooks = settings.hooks;
  if (!hooks || typeof hooks !== 'object') return 0;
  for (const ev of Object.keys(hooks)) {
    if (!Array.isArray(hooks[ev])) continue;
    hooks[ev] = hooks[ev].map((g) => {
      if (!g || !Array.isArray(g.hooks)) return g;
      const before = g.hooks.length;
      const kept = g.hooks.filter((h) => !(h && h.type === 'command' && isOurs(h.command, hookPath)));
      removed += before - kept.length;
      return kept.length === before ? g : { ...g, hooks: kept };
    }).filter((g) => !g || !Array.isArray(g.hooks) || g.hooks.length > 0);
    if (!hooks[ev].length) delete hooks[ev];
  }
  if (!Object.keys(hooks).length) delete settings.hooks;
  return removed;
}

/** bu projenin hook'larını ekler (önce eskilerini temizler) */
export function install(settings, hookPath = HOOK) {
  const removed = removeOurs(settings, hookPath);
  settings.hooks ||= {};
  for (const ev of EVENTS) {
    settings.hooks[ev] ||= [];
    settings.hooks[ev].push({ hooks: [{ type: 'command', command: hookCommand(hookPath), timeout: 5, async: true }] });
  }
  return { removed, added: EVENTS.length };
}

function readSettings() {
  if (!fs.existsSync(SETTINGS)) return {};
  const raw = fs.readFileSync(SETTINGS, 'utf8');
  if (!raw.trim()) return {};
  try { return JSON.parse(raw); } catch (e) {
    console.error(`✖ ${SETTINGS} geçerli JSON değil, dokunulmadı: ${e.message}`);
    process.exit(1);
  }
}

function writeSettings(obj) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  if (fs.existsSync(SETTINGS)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    fs.copyFileSync(SETTINGS, `${SETTINGS}.bak-agent-bahcesi-${stamp}`);
  }
  const tmp = `${SETTINGS}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n');
  fs.renameSync(tmp, SETTINGS);
}

function main() {
  const [major] = process.versions.node.split('.').map(Number);
  if (major < 20) { console.error(`✖ Node.js 20 ya da üstü gerekli (şu an ${process.versions.node}).`); process.exit(1); }

  const settings = readSettings();
  if (UNINSTALL) {
    const n = removeOurs(settings);
    if (!n) { console.log('Kurulu Agent Bahçesi hook\'u bulunamadı; değişiklik yok.'); return; }
    if (DRY) { console.log(`(deneme) ${n} hook kaldırılacaktı: ${SETTINGS}`); return; }
    writeSettings(settings);
    console.log(`✔ ${n} hook kaldırıldı: ${SETTINGS}`);
    console.log('  Sunucuyu durdurmak için: node server.mjs stop');
    return;
  }

  const { removed, added } = install(settings);
  if (DRY) {
    console.log(`(deneme) ${SETTINGS} dosyasına ${added} olay için şu hook eklenecekti${removed ? ` (${removed} eski kayıt yerine)` : ''}:`);
    console.log(`  ${hookCommand()}`);
    return;
  }
  writeSettings(settings);
  console.log(`✔ Claude Code hook'ları kuruldu (${added} olay${removed ? `, ${removed} eski kayıt güncellendi` : ''}).`);
  console.log(`  ${SETTINGS}`);
  if (!NO_START) {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'server.mjs'), 'start', '-d'], { stdio: 'inherit', env: process.env });
    if (r.status !== 0) console.error('  Sunucu başlatılamadı; elle deneyin: node server.mjs');
  }
  console.log(`\n  Panel: http://127.0.0.1:${PORT}`);
  console.log('  Yeni açılan Claude Code oturumları panele kendiliğinden düşer.');
  console.log('  Açık oturumlar için Claude Code içinde /hooks menüsünü bir kez açıp kapatmak yeterli.');
}

const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
if (process.argv[1] && real(path.resolve(process.argv[1])) === real(fileURLToPath(import.meta.url))) main();
