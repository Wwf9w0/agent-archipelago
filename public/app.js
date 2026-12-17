// Agent Archipelago — the archipelago interface. Data arrives over SSE; the 3D world lives in js/world.js.
import { World, Portrait, hash, toolStyle, STATUS_HEX } from './js/world.js';
import { SPECIES, EMOJI } from './js/animals.js';
import { phaseName } from './js/env.js';
import { Sound } from './js/sound.js';
import { t } from './js/strings.js';

const ST = (st) => t(`status.${st}`);
const STATUS_ORDER = ['waiting', 'error', 'working', 'thinking', 'idle', 'done'];
const STALE_MS = 120000;
const LOG_ICON = { status: '●', tool: '🔧', msg: '💬', task: '🎯' };
const LIGHTS = ['auto', 'day', 'sunset', 'night'];
const QUALITIES = ['auto', 'ultra', 'high', 'low'];
const LIGHT_TXT = (v) => t(`light.${v}`);
const QUALITY_TXT = (v) => t(`quality.${v}`);
const speciesName = (sp) => t(`species.${sp}`);

/** store: every record received from the server. id -> { id, name, cwd, started, updated, agents: Map<id, agent> } */
const store = new Map();
/** sessions: the current view shown on screen (derived from store; finished or stale subagents are filtered out) */
const sessions = new Map();
const DONE_SHOW_MS = 90_000;     // a finished agent stays briefly so its celebration is visible, then disappears
const GONE_MS = 30 * 60_000;     // a subagent silent for this long is no longer considered running
const speciesCache = new Map();
const speciesUsed = new Map();
let selSid = null;
let selAgent = null;
let firstSnapshot = true;
let hoverKey = null;

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const key = (sid, aid) => `${sid}/${aid}`;
const splitKey = (k) => { const i = k.indexOf('/'); return [k.slice(0, i), k.slice(i + 1)]; };
const isStale = (a) => (a.status === 'working' || a.status === 'thinking') && Date.now() - a.updated > STALE_MS;
const effStatus = (a) => (isStale(a) ? 'stale' : a.status);

/** Is this agent part of the current state? The main agent always is; a subagent only while it is still at work. */
function isCurrent(s, a, now) {
  if (!a.parent || a.parent === a.id || !s.agents.has(a.parent)) return true;
  if (selAgent && selAgent.sid === s.id && selAgent.aid === a.id) return true;
  if (a.status === 'done') return now - a.updated < DONE_SHOW_MS;
  if (a.status === 'waiting') return true;
  return now - a.updated < GONE_MS;
}
const viewCache = new Map();
/** store -> sessions: the number of hidden agents is kept in s.hidden */
function rebuildView() {
  const now = Date.now();
  sessions.clear();
  for (const [sid, s] of store) {
    const keep = new Set();
    for (const a of s.agents.values()) {
      if (!settings.showDone && !isCurrent(s, a, now)) continue;
      // ancestors of a visible agent stay visible too (so the tree stays connected)
      for (let x = a, i = 0; x && !keep.has(x.id) && i < 32; x = s.agents.get(x.parent), i++) keep.add(x.id);
    }
    const v = viewCache.get(sid) || {};
    for (const k of Object.keys(v)) delete v[k];
    Object.assign(v, s);
    v.agents = new Map([...s.agents].filter(([id]) => keep.has(id)));
    v.hidden = s.agents.size - v.agents.size;
    viewCache.set(sid, v);
    sessions.set(sid, v);
  }
  for (const sid of [...viewCache.keys()]) if (!store.has(sid)) viewCache.delete(sid);
}
const clock = (ts) => new Date(ts).toLocaleTimeString('en-US', { hour12: false });
const hm = (ts) => new Date(ts).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
const lc = (s) => String(s || '').toLowerCase();
function rel(ts) {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 5) return t('time.now');
  if (s < 60) return t('time.s', s);
  if (s < 3600) return t('time.m', Math.floor(s / 60));
  if (s < 86400) return t('time.h', Math.floor(s / 3600));
  return t('time.d', Math.floor(s / 86400));
}
const ago = (ts) => { const r = rel(ts); return r === t('time.now') ? r : t('time.ago', r); };
const dur = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? t('time.s', s) : s < 3600 ? t('time.m', Math.floor(s / 60)) : t('time.h', (s / 3600).toFixed(1)); };
// Server-side status notes: "joined" and "old → new" are translated; anything else is shown as is.
function statusText(x) {
  if (!x) return '';
  if (x === 'joined') return t('log.joined');
  const m = /^(\w+) → (\w+)$/.exec(x);
  return m ? `${ST(m[1])} → ${ST(m[2])}` : x;
}
const tail = (p) => (p ? p.split('/').filter(Boolean).slice(-2).join('/') : '');

function speciesFor(sid, a) {
  if (a.animal && SPECIES.includes(a.animal)) return a.animal;
  const k = key(sid, a.id);
  if (speciesCache.has(k)) return speciesCache.get(k);
  let used = speciesUsed.get(sid);
  if (!used) speciesUsed.set(sid, (used = new Set()));
  const s = sessions.get(sid);
  if (s) for (const o of s.agents.values()) if (o.animal) used.add(o.animal);
  let i = hash(k) % SPECIES.length;
  for (let n = 0; n < SPECIES.length && used.has(SPECIES[i]); n++) i = (i + 1) % SPECIES.length;
  used.add(SPECIES[i]);
  speciesCache.set(k, SPECIES[i]);
  return SPECIES[i];
}
const emojiOf = (sid, a) => EMOJI[speciesFor(sid, a)] || '🐾';
const isRootAgent = (s, a) => !a.parent || !s.agents.has(a.parent) || a.parent === a.id;
// Unnamed subagents (only an id is known) get a readable name: "Explorer 1", "Helper 2".
const typeLabel = (role) => { if (!role) return t('type.fallback'); const k = `type.${role}`; const v = t(k); return v === k ? role : v; };
const rawLooking = (a) => { const n = a.rawName; return !n || n === a.id || /^[0-9a-f]{10,}$/i.test(n) || n === a.role || n === 'subagent'; };
// tidy up id-like project names such as "cc-project-1a2b3c4d"
function tidySession(s) {
  const tidy = (n) => (!n || n === s.id ? String(s.id).replace(/^cc-/, '').replace(/-[0-9a-f]{6,}$/i, '') || s.id : n);
  s.name = tidy(s.name);
  if ('autoName' in s) s.autoName = tidy(s.autoName);
}
function nameAgents(s) {
  tidySession(s);
  const count = {};
  for (const a of [...s.agents.values()].sort((x, y) => x.started - y.started)) {
    if (a.rawName === undefined) a.rawName = a.name;
    if (!a.parent) { a.name = !a.rawName || a.rawName === 'main' || a.rawName === a.id ? 'Claude' : a.rawName; continue; }
    if (!rawLooking(a)) { a.name = a.rawName; continue; }
    const label = typeLabel(a.role);
    count[label] = (count[label] || 0) + 1;
    a.name = `${label} ${count[label]}`;
  }
}
const agentOf = (k) => { const [sid, aid] = splitKey(k); const s = sessions.get(sid); return s && s.agents.get(aid) ? { s, a: s.agents.get(aid) } : null; };

/* ---------------- settings ---------------- */
const settings = Object.assign({ quality: 'auto', light: 'auto', sound: false, notify: false, cinematic: true, showDone: false }, JSON.parse(localStorage.getItem('ab-settings') || '{}'));
const urlQ = new URLSearchParams(location.search).get('q');
if (urlQ) settings.quality = urlQ;
const urlL = new URLSearchParams(location.search).get('light'); // ?light=day|sunset|night
if (LIGHTS.includes(urlL)) settings.light = urlL;
const saveSettings = () => localStorage.setItem('ab-settings', JSON.stringify(settings));
const sound = new Sound();

/* ---------------- world ---------------- */
const world = new World($('map'), {
  onPickAgent: (sid, aid) => selectAgent(sid, aid),
  onPickIsland: (sid) => selectProject(sid),
  onHover: (k) => {
    hoverKey = k;
    for (const b of document.querySelectorAll('.ag')) b.classList.toggle('hover', b.dataset.key === k);
    showHoverCard(k);
  },
  onToast: (t) => toast(t),
  onSound: (k) => sound.play(k),
  onQuality: (q) => { toast(t('quality.dropped', QUALITY_TXT(q))); renderFps(); },
});
globalThis.agentArchipelago = world; // for inspection from the browser console
let portrait = null;

/* ---------------- data ---------------- */
function loadSnapshot(list) {
  store.clear();
  for (const s of list) { const x = { ...s, agents: new Map(s.agents.map((a) => [a.id, a])) }; nameAgents(x); store.set(s.id, x); }
  rebuildView();
  if (firstSnapshot) {
    firstSnapshot = false;
    const h = new URLSearchParams(location.hash.slice(1));
    const p = h.get('p'), a = h.get('a');
    renderNow();
    if (p && sessions.has(p)) {
      if (a && sessions.get(p).agents.has(a)) selectAgent(p, a, true);
      else selectProject(p, true);
    } else if (sessions.size === 1) selectProject([...sessions.keys()][0], true);
    else world.focusOverview(true);
    return;
  }
  renderNow();
}

function applyUpdate({ session, agent, logs }) {
  let s = store.get(session.id);
  if (!s) { s = { ...session, agents: new Map() }; store.set(session.id, s); } else Object.assign(s, session);
  let a = s.agents.get(agent.id);
  const prev = a ? a.status : null;
  if (!a) { a = { ...agent, logs: [] }; s.agents.set(agent.id, a); } else Object.assign(a, agent);
  a.rawName = agent.name ?? a.rawName ?? a.name;
  nameAgents(s);
  a.logs = a.logs || [];
  a.logs.push(...logs);
  if (a.logs.length > 400) a.logs.splice(0, a.logs.length - 400);
  renderNow();
  world.notify(session.id, agent.id, logs, prev);
  react(s, a, logs, prev);
  pushFeed(s, a, logs, prev);
  if (selAgent && selAgent.sid === session.id && selAgent.aid === agent.id) appendDrawerLogs(logs);
}

/** 3D reactions to events: speech bubble, sound, notification. */
function react(s, a, logs, prev) {
  const say = (t, k, p) => world.say(s.id, a.id, t, k, p);
  if (!prev) sound.play('arrive');
  for (const e of logs) {
    if (e.type === 'tool') { say(`${e.tool}${e.text ? ` · ${e.text}` : ''}`, 'tool'); sound.play('tool'); }
    else if (e.type === 'msg') say(e.text, e.level === 'error' ? 'error' : a.status === 'waiting' ? 'waiting' : 'msg', a.status === 'waiting');
    else if (e.type === 'task' && prev) say(`🎯 ${e.text}`, 'msg');
  }
  if (prev && prev !== a.status) {
    if (a.status === 'waiting') {
      const m = [...logs].reverse().find((e) => e.type === 'msg');
      say(m ? m.text : t('say.waiting'), 'waiting', true);
      sound.play('waiting');
      if (settings.notify && document.hidden && 'Notification' in window && Notification.permission === 'granted') {
        const n = new Notification(`${emojiOf(s.id, a)} ${t('notify.waiting', a.name)}`, { body: `${s.name || s.id}${m ? `\n${m.text}` : ''}`, tag: key(s.id, a.id) });
        n.onclick = () => { window.focus(); selectAgent(s.id, a.id); n.close(); };
      }
    } else if (a.status === 'done') { if (!logs.some((e) => e.type === 'msg')) say(t('say.done'), 'done'); sound.play('done'); }
    else if (a.status === 'error') sound.play('error');
  }
}

/* ---------------- rendering ---------------- */
let raf = 0;
function scheduleRender() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; renderNow(); }); }
function renderNow() {
  rebuildView();
  if (world.scene) world.sync(sessions, speciesFor);
  renderProjects();
  renderAgents();
  renderHud();
  if (selAgent) refreshDrawer();
  if (hoverKey) showHoverCard(hoverKey, true);
  $('empty').hidden = sessions.size > 0;
  const waiting = [...sessions.values()].reduce((n, s) => n + [...s.agents.values()].filter((a) => a.status === 'waiting').length, 0);
  document.title = waiting ? `(${waiting}) ✋ Agent Archipelago` : 'Agent Archipelago';
}

function countsOf(agents) {
  const c = {};
  for (const a of agents) { const st = isStale(a) ? 'idle' : a.status; c[st] = (c[st] || 0) + 1; }
  return c;
}

const projEls = new Map();
/** project state: waiting/error → 'wait' (red), working → 'run' (green), stopped → 'stop' (gray) */
function projState(agents) {
  const c = countsOf(agents);
  if ((c.waiting || 0) + (c.error || 0)) return 'wait';
  return (c.working || 0) + (c.thinking || 0) ? 'run' : 'stop';
}
const STATE_RANK = { run: 0, wait: 1, stop: 2 };
/** Order: working projects on top, then those waiting for approval, stopped ones at the bottom.
 *  Within a group: working ones by start time (so they stay put), the others by last activity (newest first). */
const orderedSessions = () => [...sessions.values()]
  .map((s) => ({ s, st: projState([...s.agents.values()]) }))
  .sort((x, y) => STATE_RANK[x.st] - STATE_RANK[y.st]
    || (x.st === 'run' ? y.s.started - x.s.started : y.s.updated - x.s.updated)
    || (x.s.id < y.s.id ? -1 : 1))
  .map((x) => x.s);

function renderProjects() {
  const nav = $('projects');
  const list = orderedSessions();
  $('projCount').textContent = list.length ? String(list.length) : '';
  let all = projEls.get('');
  if (!all) {
    all = el('div', 'proj all');
    all.tabIndex = 0; all.setAttribute('role', 'button');
    all.addEventListener('click', () => selectProject(null));
    all.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectProject(null); } });
    projEls.set('', all);
  }
  const allAgents = list.flatMap((s) => [...s.agents.values()]);
  fillProj(all, { name: t('proj.all'), sub: t('proj.allSub', list.length, allAgents.length), icon: '🗺️', agents: allAgents, when: null, sel: !selSid, n: 0 });
  const order = [all];
  list.forEach((s, i) => {
    let item = projEls.get(s.id);
    if (!item) {
      item = el('div', 'proj');
      item.tabIndex = 0; item.setAttribute('role', 'button');
      item.addEventListener('click', () => selectProject(s.id));
      item.addEventListener('keydown', (e) => { if (e.target === item && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); selectProject(s.id); } });
      projEls.set(s.id, item);
    }
    // the row being renamed is left alone so the re-render every second does not wipe the field
    if (editingSid !== s.id) fillProj(item, { sid: s.id, name: s.name || s.id, autoName: s.renamed ? s.autoName : '', sub: tail(s.cwd) || s.id, agents: [...s.agents.values()], when: s.updated, sel: selSid === s.id, n: i + 1, iconV: s.icon || '' });
    order.push(item);
  });
  for (const [k, e] of projEls) if (k && !sessions.has(k)) { e.remove(); projEls.delete(k); }
  // if the order changed, rows slide into their new places (FLIP)
  const changed = order.some((e, i) => nav.children[i] !== e);
  if (!changed) return;
  const before = new Map(order.filter((e) => e.isConnected).map((e) => [e, e.getBoundingClientRect().top]));
  order.forEach((e, i) => { if (nav.children[i] !== e) nav.insertBefore(e, nav.children[i] || null); });
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const e of order) {
    const top0 = before.get(e);
    if (top0 == null) continue;
    const dy = top0 - e.getBoundingClientRect().top;
    if (Math.abs(dy) < 1) continue;
    e.animate([{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0)' }], { duration: 420, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
}

// project icon cache: the same <img> is reused until the version changes (no flicker)
const projIcons = new Map(); // sid -> { v, img, failed }
function projIcon(sid, v) {
  if (!v) return null;
  let r = projIcons.get(sid);
  if (!r || r.v !== v) {
    const img = new Image();
    img.alt = ''; img.decoding = 'async'; img.draggable = false;
    r = { v, img, failed: false };
    img.onerror = () => { r.failed = true; img.remove(); renderProjects(); };
    img.src = `/api/icon?session=${encodeURIComponent(sid)}&v=${encodeURIComponent(v)}`;
    projIcons.set(sid, r);
  }
  return r.failed ? null : r.img;
}
const monogram = (name) => (String(name).replace(/^[^\p{L}\p{N}]+/u, '').match(/[\p{L}\p{N}]/gu) || ['?']).slice(0, 1).join('').toUpperCase();

function fillProj(item, { sid, name, autoName, sub, icon, agents, when, sel, n, iconV }) {
  const c = countsOf(agents);
  const active = (c.working || 0) + (c.thinking || 0);
  const waiting = c.waiting || 0, errors = c.error || 0;
  const allDone = agents.length && c.done === agents.length;
  const state = projState(agents);
  item.classList.toggle('sel', sel);
  item.classList.toggle('alert', state === 'wait');
  item.classList.remove('p-run', 'p-wait', 'p-stop');
  if (sid) item.classList.add(`p-${state}`);
  const stateTxt = t(`proj.${state}`);
  item.title = sid ? `${name} — ${stateTxt}\n${sub}${autoName ? `\n${t('proj.folderName', autoName)}` : ''}` : name;
  const sum = el('span', 'p-sub');
  const bits = [];
  if (sid) bits.push(el('b', 'p-state', stateTxt));
  if (waiting) bits.push(document.createTextNode(t('proj.nWaiting', waiting)));
  if (errors) bits.push(document.createTextNode(t('proj.nErrors', errors)));
  if (active) bits.push(document.createTextNode(t('proj.nActive', active)));
  if (!sid && !waiting && !errors && !active) bits.push(document.createTextNode(t(!agents.length ? 'proj.empty' : allDone ? 'proj.allDone' : 'proj.calm')));
  bits.push(document.createTextNode(t('proj.nAgents', agents.length)));
  bits.forEach((b, i) => { if (i) sum.append(document.createTextNode(' · ')); sum.append(b); });
  let ico;
  if (!sid) ico = el('span', 'p-ico', icon);
  else {
    // the project's own app icon (the server finds it for each new session, versioned with ?v=);
    // without an icon, a monogram avatar. The corner dot shows the state.
    const img = projIcon(sid, iconV);
    ico = el('span', `p-ico p-dot ${img ? 'has-img' : 'mono'}`);
    ico.setAttribute('aria-hidden', 'true');
    if (img) ico.append(img);
    else { ico.textContent = monogram(name); ico.style.setProperty('--mh', String(hash(String(sid)) % 360)); }
    ico.append(el('i'));
  }
  const main = el('span', 'p-main');
  const nameEl = el('span', 'p-name', name);
  if (sid) nameEl.addEventListener('dblclick', (e) => { e.stopPropagation(); startRename(sid); });
  main.append(nameEl, sum);
  const side = el('span', 'p-side');
  if (waiting + errors) side.append(el('span', 'p-badge', String(waiting + errors)));
  else if (when) side.append(el('span', 'p-when', rel(when)));
  const parts = [ico, main, side];
  if (n && n <= 9) parts.push(el('span', 'p-key', String(n)));
  if (sid) {
    const ed = el('button', 'p-ed');
    ed.type = 'button';
    ed.title = t('proj.renameTitle');
    ed.setAttribute('aria-label', t('proj.renameAria', name));
    ed.innerHTML = '<svg class="ico" aria-hidden="true"><use href="#i-edit"/></svg>';
    ed.addEventListener('click', (e) => { e.stopPropagation(); startRename(sid); });
    parts.push(ed);
    const x = el('button', 'p-x', '×');
    x.title = t('proj.removeTitle');
    x.setAttribute('aria-label', t('proj.removeAria', name));
    x.addEventListener('click', (e) => {
      e.stopPropagation();
      if (confirm(t('proj.confirmRemove', name))) fetch(`/api/clear?session=${encodeURIComponent(sid)}`, { method: 'POST' });
    });
    parts.push(x);
  }
  item.replaceChildren(...parts);
}

/* ---------------- rename a project ---------------- */
let editingSid = null;
function startRename(sid) {
  const item = projEls.get(sid), s = store.get(sid);
  const nameEl = item?.querySelector('.p-name');
  if (!item || !s || !nameEl || editingSid) return;
  editingSid = sid;
  const auto = s.autoName || s.id;
  const inp = el('input', 'p-edit');
  inp.value = s.name || auto;
  inp.maxLength = 60;
  inp.spellcheck = false;
  inp.autocomplete = 'off';
  inp.placeholder = t('proj.renamePlaceholder', auto);
  inp.setAttribute('aria-label', t('proj.renameAria', s.name || auto));
  nameEl.replaceWith(inp);
  item.classList.add('editing');
  inp.focus();
  inp.select();
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    editingSid = null;
    item.classList.remove('editing');
    const v = inp.value.replace(/\s+/g, ' ').trim();
    const before = s.name;
    if (save && v !== before) {
      s.name = v || auto; // show it right away; the server confirms with a 'sessions' event
      renderNow();
      try {
        const r = await fetch(`/api/rename?session=${encodeURIComponent(sid)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: v }) });
        if (!r.ok) throw new Error(String(r.status));
      } catch { s.name = before; toast(t('proj.renameFailed')); }
    }
    renderNow();
    item.focus({ preventScroll: true });
  };
  inp.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
  inp.addEventListener('blur', () => finish(true));
  for (const ev of ['click', 'dblclick', 'pointerdown']) inp.addEventListener(ev, (e) => e.stopPropagation());
}

const agentEls = new Map();
function treeRows(s) {
  const agents = [...s.agents.values()].sort((a, b) => a.started - b.started);
  const kids = new Map();
  for (const a of agents) { const p = isRootAgent(s, a) ? '' : a.parent; if (!kids.has(p)) kids.set(p, []); kids.get(p).push(a); }
  const rows = [];
  const seen = new Set();
  const walk = (a, d) => { if (seen.has(a.id)) return; seen.add(a.id); rows.push([a, d]); (kids.get(a.id) || []).forEach((c) => walk(c, d + 1)); };
  (kids.get('') || []).forEach((a) => walk(a, 0));
  agents.forEach((a) => walk(a, 0));
  return rows;
}

function renderAgents() {
  const head = $('agentsHead'), ul = $('agentList');
  const s = selSid && sessions.get(selSid);
  head.hidden = ul.hidden = !s;
  if (!s) return;
  $('agentsTitle').textContent = t('agents.title', s.name || s.id);
  $('agentCount').textContent = String(s.agents.size);
  const want = new Set();
  treeRows(s).forEach(([a, d], i) => {
    const k = key(s.id, a.id);
    want.add(k);
    let li = agentEls.get(k);
    if (!li) {
      li = el('li');
      li.style.animationDelay = `${Math.min(i, 12) * 25}ms`;
      const b = el('button', 'ag');
      b.type = 'button';
      b.dataset.key = k;
      b.addEventListener('click', () => selectAgent(s.id, a.id));
      b.addEventListener('pointerenter', () => world.setHover(k));
      b.addEventListener('pointerleave', () => world.setHover(null));
      li.append(b);
      agentEls.set(k, li);
    }
    const b = li.firstChild;
    const st = effStatus(a);
    b.className = `ag st-${st}${selAgent && key(selAgent.sid, selAgent.aid) === k ? ' sel' : ''}${hoverKey === k ? ' hover' : ''}`;
    b.style.setProperty('--depth', d);
    b.style.setProperty('--branch', d ? 1 : 0);
    const parts = [el('span', 'e', emojiOf(s.id, a)), el('span', 'n', `${a.name}${isRootAgent(s, a) ? ' 👑' : ''}`)];
    parts.push(el('span', 's', a.tool && a.status === 'working' ? a.tool : ST(st)));
    parts.push(el('i', 'd'));
    b.replaceChildren(...parts);
    if (ul.children[i] !== li) ul.insertBefore(li, ul.children[i] || null);
  });
  for (const [k, li] of agentEls) if (!want.has(k)) { li.remove(); agentEls.delete(k); }
  // one-line note about hidden finished agents
  if (!hiddenLi) {
    hiddenLi = el('li', 'ag-hidden');
    const b = el('button', 'link');
    b.type = 'button';
    b.addEventListener('click', () => setShowDone(!settings.showDone));
    hiddenLi.append(el('span'), b);
  }
  const n = settings.showDone ? [...s.agents.values()].filter((a) => !isCurrent(store.get(s.id) || s, a, Date.now())).length : s.hidden;
  if (n) {
    hiddenLi.firstChild.textContent = t(settings.showDone ? 'agents.shown' : 'agents.hidden', n);
    hiddenLi.lastChild.textContent = t(settings.showDone ? 'agents.hide' : 'agents.show');
    ul.append(hiddenLi);
  } else hiddenLi.remove();
}
let hiddenLi = null;

function renderHud() {
  const c = $('crumbs');
  const parts = [];
  const crumb = (text, on, cur) => { const b = el('button', cur ? 'cur' : '', text); b.addEventListener('click', on); return b; };
  parts.push(crumb(t('crumb.all'), () => selectProject(null), !selSid));
  const s = selSid && sessions.get(selSid);
  if (s) {
    parts.push(el('span', 'sep', '›'), crumb(s.name || s.id, () => { closeDrawer(); selectProject(s.id); }, !selAgent));
    const a = selAgent && s.agents.get(selAgent.aid);
    if (a) parts.push(el('span', 'sep', '›'), crumb(`${emojiOf(s.id, a)} ${a.name}`, () => world.focusAgent(s.id, a.id), true));
  }
  c.replaceChildren(...parts);
  const agents = s ? [...s.agents.values()] : [...sessions.values()].flatMap((x) => [...x.agents.values()]);
  const counts = countsOf(agents);
  const stats = $('stats');
  const sig = `${STATUS_ORDER.map((st) => counts[st] || 0).join()}`;
  if (stats.dataset.sig === sig) return;
  stats.dataset.sig = sig;
  stats.textContent = '';
  for (const st of STATUS_ORDER) {
    if (!counts[st]) continue;
    const chip = el('span', `stat st-${st}`);
    chip.append(el('i'), el('b', null, String(counts[st])), document.createTextNode(ST(st)));
    stats.append(chip);
  }
}

function renderClock() {
  const h = world.tod.hour;
  const ph = phaseName(h);
  $('clockIco').textContent = ph.icon;
  const hh = Math.floor(h), mm = Math.floor((h - hh) * 60);
  $('clockTxt').textContent = settings.light === 'auto' ? hm(Date.now()) : `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  const name = t(`phase.${ph.id}`);
  $('clockPh').textContent = settings.light === 'auto' ? name : `${name} · ${t('clock.fixed')}`;
}
function renderFps() { if (world.fps) $('fps').textContent = `${Math.round(world.fps.value)} fps · ${QUALITY_TXT(world.qualityName)}${settings.quality === 'auto' ? ` ${t('fps.auto')}` : ''}`; }

/* ---------------- selection ---------------- */
function setHash() {
  const h = new URLSearchParams();
  if (selSid) h.set('p', selSid);
  if (selAgent) h.set('a', selAgent.aid);
  const str = h.toString();
  history.replaceState(null, '', str ? `${location.search}#${str}` : `${location.pathname}${location.search}`);
}

function selectProject(sid, intro) {
  if (sid && !sessions.has(sid)) return;
  if (selAgent && selAgent.sid !== sid) closeDrawer(true);
  selSid = sid;
  if (sid) world.focusIsland(sid, intro); else { closeDrawer(true); world.focusOverview(intro); }
  setHash();
  renderNow();
  document.body.classList.remove('side-shown');
  if (!intro) sound.play('select');
}

function selectAgent(sid, aid, intro) {
  const s = sessions.get(sid);
  if (!s || !s.agents.has(aid)) return;
  selSid = sid;
  selAgent = { sid, aid };
  world.setSelected(sid, aid);
  world.focusAgent(sid, aid, intro);
  openDrawer();
  setHash();
  renderNow();
  document.body.classList.remove('side-shown');
  if (!intro) sound.play('select');
}

/* ---------------- drawer ---------------- */
const drawerInset = () => (innerWidth < 860 ? 0 : Math.min(470, innerWidth));
function openDrawer() {
  const s = sessions.get(selAgent.sid), a = s.agents.get(selAgent.aid);
  $('drawer').hidden = false;
  document.body.classList.add('drawer-open');
  world.setRightInset(drawerInset());
  if (!portrait) { try { portrait = new Portrait($('portrait')); world.portrait = portrait; } catch { /* no WebGL: no portrait */ } }
  portrait?.set(speciesFor(s.id, a), isRootAgent(s, a), a.id);
  const log = $('dLog');
  log.textContent = '';
  for (const e of a.logs || []) log.append(logRow(e, false));
  requestAnimationFrame(() => { $('drawer').querySelector('.drawer-body').scrollTop = 0; });
  refreshDrawer();
}

function refreshDrawer() {
  const s = sessions.get(selAgent.sid);
  const a = s && s.agents.get(selAgent.aid);
  if (!a) { closeDrawer(); return; }
  const st = effStatus(a);
  if (portrait) portrait.status = st === 'stale' ? 'idle' : a.status;
  $('drawer').style.setProperty('--hc', `#${(STATUS_HEX[a.status] || 0x38bdf8).toString(16).padStart(6, '0')}`);
  $('dName').textContent = a.name;
  $('dRole').textContent = a.role || `${speciesName(speciesFor(s.id, a))}${isRootAgent(s, a) ? ` · ${t('drawer.mainAgent')}` : ''}`;
  const badges = [el('span', `badge st st-${st}`, ST(st))];
  if (a.tool && a.status === 'working') badges.push(el('span', 'badge tool', a.tool));
  badges.push(el('span', 'badge', t('drawer.lastSeen', ago(a.updated))));
  $('dBadges').replaceChildren(...badges);

  const m = $('dMeta');
  m.textContent = '';
  const row = (k, v) => { m.append(el('div', 'k', k)); const d = el('div', 'v'); if (typeof v === 'string') d.textContent = v; else d.append(...v); m.append(d); };
  const link = (id) => { const o = s.agents.get(id); const b = el('button', 'link', `${o ? emojiOf(s.id, o) : ''} ${o?.name || id}`); b.addEventListener('click', () => selectAgent(s.id, id)); return b; };
  if (a.task) row(t('drawer.task'), a.task);
  row(t('drawer.project'), s.name || s.id);
  if (s.cwd) row(t('drawer.folder'), s.cwd);
  if (!isRootAgent(s, a)) row(t('drawer.parent'), [link(a.parent)]);
  const kids = [...s.agents.values()].filter((x) => x.parent === a.id && x.id !== a.id);
  if (kids.length) row(t('drawer.children'), kids.map((k) => link(k.id)));
  row(t('drawer.started'), `${clock(a.started)} · ${ago(a.started)}`);
  if (a.name !== a.rawName || a.role) row(t('drawer.id'), `${a.id}${a.role ? ` · ${a.role}` : ''}`);
  renderActivity(a);
}

function renderActivity(a) {
  const logs = a.logs || [];
  const now = Date.now();
  const span = Math.min(30 * 60000, Math.max(5 * 60000, now - a.started));
  const bins = new Array(36).fill(0);
  let n = 0;
  for (const e of logs) {
    const t = now - e.ts;
    if (t < 0 || t > span) continue;
    bins[Math.min(35, Math.floor((1 - t / span) * 36))]++;
    n++;
  }
  $('dActSum').textContent = t('drawer.actSum', n, Math.round(span / 60000));
  const max = Math.max(1, ...bins);
  const W = 400, H = 52;
  const pts = bins.map((v, i) => [(i / 35) * W, H - 4 - (v / max) * (H - 10)]);
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; const cx = (x0 + x1) / 2; d += ` C${cx},${y0} ${cx},${y1} ${x1},${y1}`; }
  const col = getComputedStyle(document.documentElement).getPropertyValue(`--c-${a.status}`).trim() || '#f4c26b';
  const last = pts[pts.length - 1];
  $('dSpark').innerHTML = `<defs><linearGradient id="sg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".45"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>
    <path d="${d} L${W},${H} L0,${H} Z" fill="url(#sg)"/><path d="${d}" fill="none" stroke="${col}" stroke-width="2" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
    <circle cx="${last[0]}" cy="${last[1]}" r="3.5" fill="${col}"><animate attributeName="r" values="3;5;3" dur="1.6s" repeatCount="indefinite"/></circle>`;

  // status ribbon
  const seg = [];
  for (const e of logs) if (e.type === 'status' && e.status) seg.push([e.ts, e.status]);
  if (!seg.length) seg.push([a.started, a.status]);
  const t0 = seg[0][0], total = Math.max(1, now - t0);
  const rib = $('dRibbon');
  rib.textContent = '';
  seg.forEach(([ts, st], i) => {
    const end = i + 1 < seg.length ? seg[i + 1][0] : now;
    const i2 = el('i', `st-${st}`);
    i2.style.flex = String(Math.max(0.004, (end - ts) / total));
    i2.title = `${ST(st)} · ${dur(end - ts)} (${clock(ts)})`;
    rib.append(i2);
  });

  const tot = {};
  seg.forEach(([ts, st], i) => { const end = i + 1 < seg.length ? seg[i + 1][0] : now; tot[st] = (tot[st] || 0) + (end - ts); });
  $('dRibbonKey').replaceChildren(...STATUS_ORDER.filter((st) => tot[st]).map((st) => {
    const sp = el('span', `st-${st}`);
    sp.append(el('i'), document.createTextNode(ST(st)), el('b', null, dur(tot[st])));
    return sp;
  }));
  sparkData = { bins, span, now, pts };

  const tools = new Map();
  for (const e of logs) if (e.type === 'tool') tools.set(e.tool, (tools.get(e.tool) || 0) + 1);
  $('dTools').replaceChildren(...[...tools].sort((x, y) => y[1] - x[1]).slice(0, 10).map(([name, c]) => {
    const sty = toolStyle(name);
    const sp = el('span', 'tc');
    const g = el('span', 'g', sty.glyph.length > 2 ? sty.glyph.slice(0, 1) : sty.glyph);
    g.style.background = sty.bg;
    sp.append(g, document.createTextNode(name), el('b', null, `×${c}`));
    return sp;
  }));
}

let sparkData = null;
$('dSpark').addEventListener('pointermove', (e) => {
  if (!sparkData) return;
  const svg = $('dSpark'), r = svg.getBoundingClientRect();
  const i = Math.max(0, Math.min(35, Math.round(((e.clientX - r.left) / r.width) * 35)));
  const { bins, span, now, pts } = sparkData;
  const t1 = now - span * (1 - (i + 1) / 36), t0 = now - span * (1 - i / 36);
  const tip = $('dSparkTip');
  tip.hidden = false;
  tip.textContent = t('drawer.sparkTip', bins[i], hm(t0), hm(t1));
  tip.style.left = `${(i / 35) * 100}%`;
  let x = svg.querySelector('.spark-x');
  if (!x) { x = document.createElementNS('http://www.w3.org/2000/svg', 'line'); x.setAttribute('class', 'spark-x'); svg.append(x); }
  x.setAttribute('x1', pts[i][0]); x.setAttribute('x2', pts[i][0]); x.setAttribute('y1', 0); x.setAttribute('y2', 56);
});
$('dSpark').addEventListener('pointerleave', () => { $('dSparkTip').hidden = true; $('dSpark').querySelector('.spark-x')?.remove(); });

function logRow(e, fresh) {
  const li = el('li', `log t-${e.type}${e.level === 'error' ? ' err' : ''}${fresh ? ' new' : ''}`);
  const ic = el('span', 'ic', e.level === 'error' ? '⚠️' : LOG_ICON[e.type] || '•');
  if (e.type === 'status' && e.status) ic.style.color = `var(--c-${e.status})`;
  const body = el('div', 'body');
  if (e.type === 'tool') { body.append(el('span', 'tool-name', e.tool)); if (e.text) body.append(document.createTextNode(e.text)); }
  else if (e.type === 'status') body.textContent = e.status ? `${ST(e.status)} — ${statusText(e.text)}` : statusText(e.text);
  else if (e.type === 'task') body.textContent = t('log.task', e.text);
  else body.textContent = e.text;
  li.append(el('time', null, clock(e.ts)), ic, body);
  return li;
}

function appendDrawerLogs(logs) {
  const list = $('dLog');
  const box = $('drawer').querySelector('.drawer-body');
  const near = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  for (const e of logs) list.append(logRow(e, true));
  while (list.children.length > 400) list.firstChild.remove();
  if (near) box.scrollTop = box.scrollHeight;
}

function closeDrawer(silent) {
  if (!selAgent) return;
  selAgent = null;
  $('drawer').hidden = true;
  document.body.classList.remove('drawer-open');
  world.setRightInset(0);
  world.setSelected(null);
  if (portrait) portrait.active = false;
  if (!silent) { setHash(); renderNow(); }
}

$('dClose').addEventListener('click', () => closeDrawer());
$('dFilters').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  for (const x of $('dFilters').children) x.classList.toggle('on', x === b);
  $('dLog').dataset.f = b.dataset.f;
});

/* ---------------- hover card ---------------- */
let pointer = { x: 0, y: 0 };
$('map').addEventListener('pointermove', (e) => {
  const r = $('map').getBoundingClientRect();
  pointer = { x: e.clientX - r.left, y: e.clientY - r.top };
  const hc = $('hovercard');
  if (!hc.hidden) placeCard(hc);
});
function placeCard(hc) {
  const r = $('map').getBoundingClientRect();
  const x = Math.min(pointer.x, r.width - 300), y = Math.min(pointer.y, r.height - hc.offsetHeight - 30);
  hc.style.left = `${x}px`; hc.style.top = `${y}px`;
}
function showHoverCard(k, refresh) {
  const hc = $('hovercard');
  const o = k && agentOf(k);
  if (!o || world.drag) { hc.hidden = true; return; }
  const { s, a } = o;
  const st = effStatus(a);
  const lastMsg = [...(a.logs || [])].reverse().find((e) => e.type === 'msg');
  hc.className = `hovercard glass st-${st}`;
  hc.innerHTML = '';
  const head = el('div', 'hc-head');
  const tt = el('div');
  tt.append(el('div', 'hc-n', a.name), el('div', 'hc-r', a.role || speciesName(speciesFor(s.id, a))));
  head.append(el('span', 'hc-e', emojiOf(s.id, a)), tt, el('span', 'hc-st', ST(st)));
  hc.append(head);
  const row = (label, text) => { if (!text) return; const r = el('div', 'hc-row'); r.append(el('b', null, `${label} `), document.createTextNode(text)); hc.append(r); };
  row(t('hover.task'), a.task);
  if (a.tool && a.status === 'working') row(t('hover.tool'), a.tool);
  row(t('hover.last'), lastMsg?.text);
  const f = el('div', 'hc-foot');
  f.append(el('span', null, s.name || s.id), el('span', null, ago(a.updated)));
  hc.append(f);
  if (!refresh || hc.hidden) { hc.hidden = false; }
  placeCard(hc);
}

/* ---------------- minimap ---------------- */
const mm = $('minimap');
const mmCtx = mm.getContext('2d');
let mmMap = null;
function drawMinimap() {
  if (!world.scene) return;
  const dpr = Math.min(devicePixelRatio, 2);
  const W = mm.clientWidth, H = mm.clientHeight;
  if (!W) return;
  if (mm.width !== W * dpr) { mm.width = W * dpr; mm.height = H * dpr; }
  const g = mmCtx;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const data = world.minimap();
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const i of data.islands) { minX = Math.min(minX, i.x - i.r - 3); maxX = Math.max(maxX, i.x + i.r + 3); minZ = Math.min(minZ, i.z - i.r - 3); maxZ = Math.max(maxZ, i.z + i.r + 3); }
  if (!data.islands.length) { minX = minZ = -30; maxX = maxZ = 30; }
  const span = Math.max(maxX - minX, maxZ - minZ, 40) * 1.15;
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
  const k = W / span;
  const X = (x) => W / 2 + (x - cx) * k, Y = (z) => H / 2 + (z - cz) * k;
  mmMap = { X, Y, k, cx, cz, W, H, data };
  const night = world.tod.p.night;
  const sea = g.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, W * 0.75);
  sea.addColorStop(0, night > 0.5 ? '#123a5e' : '#2a9cc4'); sea.addColorStop(1, night > 0.5 ? '#071a30' : '#13608a');
  g.fillStyle = sea; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(255,255,255,.05)'; g.lineWidth = 1;
  for (let i = 1; i < 6; i++) { g.beginPath(); g.moveTo((i * W) / 6, 0); g.lineTo((i * W) / 6, H); g.moveTo(0, (i * H) / 6); g.lineTo(W, (i * H) / 6); g.stroke(); }
  const T = performance.now() / 1000;
  const selK = selAgent && key(selAgent.sid, selAgent.aid);
  for (const i of data.islands) {
    const x = X(i.x), y = Y(i.z), r = Math.max(4, i.r * k);
    g.fillStyle = 'rgba(255,255,255,.25)'; g.beginPath(); g.arc(x, y, r + 3.5, 0, 7); g.fill();
    g.fillStyle = '#f0d9a3'; g.beginPath(); g.arc(x, y, r + 1.6, 0, 7); g.fill();
    g.fillStyle = i.sid === selSid ? '#8be07a' : '#5fae55'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    if (i.heat > 0.4) { g.fillStyle = `rgba(255,150,60,${0.4 + Math.sin(T * 8) * 0.15})`; g.beginPath(); g.arc(x, y, 2.2, 0, 7); g.fill(); }
    if (i.alert) { const ph = (T * 0.8) % 1; g.strokeStyle = `rgba(244,114,182,${0.9 - ph * 0.9})`; g.lineWidth = 2; g.beginPath(); g.arc(x, y, r + 4 + ph * 8, 0, 7); g.stroke(); }
    if (i.sid === selSid) { g.strokeStyle = '#f4c26b'; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, r + 5, 0, 7); g.stroke(); }
    for (const a of i.agents) {
      g.fillStyle = `#${(STATUS_HEX[a.st] || 0x64748b).toString(16).padStart(6, '0')}`;
      g.beginPath(); g.arc(X(a.x), Y(a.z), a.key === selK ? 2.8 : 1.7, 0, 7); g.fill();
    }
  }
  g.fillStyle = 'rgba(255,255,255,.1)'; g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 1;
  g.beginPath(); data.view.forEach(([x, z], j) => (j ? g.lineTo(X(x), Y(z)) : g.moveTo(X(x), Y(z)))); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = '#fff'; g.beginPath(); g.arc(X(data.target[0]), Y(data.target[1]), 2.2, 0, 7); g.fill();
}
mm.addEventListener('click', (e) => {
  if (!mmMap) return;
  const r = mm.getBoundingClientRect();
  const px = e.clientX - r.left, py = e.clientY - r.top;
  const x = mmMap.cx + (px - mmMap.W / 2) / mmMap.k, z = mmMap.cz + (py - mmMap.H / 2) / mmMap.k;
  const hit = mmMap.data.islands.find((i) => Math.hypot(i.x - x, i.z - z) < i.r + 2);
  if (hit) selectProject(hit.sid); else world.flyToPoint(x, z);
});

/* ---------------- live feed ---------------- */
function pushFeed(s, a, logs, prev) {
  if (!logs.length) return;
  let pick = null;
  for (const e of logs) {
    const score = e.type === 'status' && (e.status === 'waiting' || e.status === 'error') ? 5 : e.type === 'status' && e.status === 'done' ? 4 : e.level === 'error' ? 4 : e.type === 'tool' ? 3 : e.type === 'task' ? 2 : e.type === 'msg' ? 2 : 1;
    if (!pick || score >= pick.score) pick = { e, score };
  }
  const { e } = pick;
  if (e.type === 'status' && !['waiting', 'error', 'done'].includes(e.status) && prev) return;
  const feed = $('feed');
  const li = el('li');
  li.style.setProperty('--c', `var(--c-${e.status || a.status})`);
  const x = el('span', 'x');
  x.append(el('b', null, a.name));
  if (e.type === 'tool') { x.append(el('code', null, e.tool)); x.append(document.createTextNode(e.text || '')); }
  else if (e.type === 'status') x.append(document.createTextNode(e.status === 'waiting' ? t('feed.waiting') : e.status === 'done' ? t('feed.done') : e.status === 'error' ? t('feed.error') : e.status ? ST(e.status) : statusText(e.text)));
  else if (e.type === 'task') x.append(document.createTextNode(t('feed.task', e.text)));
  else x.append(document.createTextNode(e.text));
  li.title = `${s.name || s.id} · ${a.name}`;
  li.append(el('span', 'e', emojiOf(s.id, a)), x, el('time', null, clock(e.ts)));
  li.addEventListener('click', () => selectAgent(s.id, a.id));
  feed.append(li);
  while (feed.children.length > 4) feed.firstChild.remove();
  setTimeout(() => { li.classList.add('out'); setTimeout(() => li.remove(), 650); }, e.status === 'waiting' ? 40000 : 16000);
}

let toastT = 0;
function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.hidden = false;
  t.style.animation = 'none'; void t.offsetWidth; t.style.animation = '';
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.hidden = true; }, 2600);
}

/* ---------------- command palette ---------------- */
let palItems = [], palIdx = 0;
function score(q, text) {
  if (!q) return 1;
  if (!text) return -1;
  const t = lc(text), i = t.indexOf(q);
  if (i >= 0) return 100 - i + (i === 0 ? 30 : 0);
  let j = 0;
  for (const ch of t) if (ch === q[j]) j++;
  return j === q.length ? 10 : -1;
}
function mark(text, q) {
  const span = el('span', 'pi-n');
  const i = q ? lc(text).indexOf(q) : -1;
  if (i < 0) { span.textContent = text; return span; }
  span.append(document.createTextNode(text.slice(0, i)), el('mark', null, text.slice(i, i + q.length)), document.createTextNode(text.slice(i + q.length)));
  return span;
}
function buildPalette() {
  const q = lc($('palQ').value.trim());
  const items = [];
  for (const s of orderedSessions()) for (const a of s.agents.values()) {
    const st = effStatus(a);
    const sc = Math.max(score(q, a.name), score(q, a.task) - 20, score(q, a.role) - 25);
    if (sc < 0) continue;
    items.push({ grp: st === 'waiting' && !q ? 'waiting' : 'agents', e: emojiOf(s.id, a), n: a.name, sub: `${s.name || s.id} · ${ST(st)}${a.task ? ` · ${a.task}` : ''}`, st, sc: sc + (st === 'waiting' ? 50 : 0), run: () => selectAgent(s.id, a.id) });
  }
  for (const s of orderedSessions()) {
    const sc = Math.max(score(q, s.name || s.id), score(q, s.cwd) - 30);
    if (sc < 0) continue;
    items.push({ grp: 'projects', e: '🏝️', icon: s.icon ? `/api/icon?session=${encodeURIComponent(s.id)}&v=${encodeURIComponent(s.icon)}` : '', n: s.name || s.id, sub: `${t('proj.nAgents', s.agents.size)} · ${tail(s.cwd)}`, sc, run: () => selectProject(s.id) });
  }
  const cmds = [
    ['🗺️', t('cmd.all'), () => selectProject(null)],
    ...LIGHTS.map((v) => ['🌓', t('cmd.light', LIGHT_TXT(v)), () => setLight(v)]),
    ...QUALITIES.map((v) => ['✨', t('cmd.quality', QUALITY_TXT(v)), () => setQuality(v)]),
    ['🔈', t(settings.sound ? 'cmd.soundOff' : 'cmd.soundOn'), () => setSound(!settings.sound)],
    ['🎬', t(settings.cinematic ? 'cmd.cineOff' : 'cmd.cineOn'), () => setCinematic(!settings.cinematic)],
    ['❓', t('cmd.help'), () => togglePop('help', true)],
    ['🧹', t('cmd.clear'), () => fetch('/api/clear', { method: 'POST' })],
  ];
  for (const [e, n, run] of cmds) { const sc = score(q, n); if (sc >= 0) items.push({ grp: 'commands', e, n, sc: sc - 5, run }); }
  const order = ['waiting', 'projects', 'agents', 'commands'];
  items.sort((a, b) => (q ? b.sc - a.sc : order.indexOf(a.grp) - order.indexOf(b.grp)));
  palItems = items.slice(0, 40);
  palIdx = Math.min(palIdx, Math.max(0, palItems.length - 1));
  const ul = $('palList');
  ul.textContent = '';
  if (!palItems.length) { ul.append(el('li', 'pal-empty', t('pal.empty'))); return; }
  let lastGrp = '';
  palItems.forEach((it, i) => {
    if (!q && it.grp !== lastGrp) { ul.append(el('li', 'grp', t(`pal.${it.grp}`))); lastGrp = it.grp; }
    const li = el('li', `pal-item${i === palIdx ? ' on' : ''}${it.st ? ` st-${it.st}` : ''}`);
    li.setAttribute('role', 'option');
    const tx = el('span', 'pi-t');
    tx.append(mark(it.n, q));
    if (it.sub) tx.append(el('div', 'pi-s', it.sub));
    const pe = el('span', 'pi-e', it.icon ? null : it.e);
    if (it.icon) { const im = new Image(); im.alt = ''; im.src = it.icon; im.onerror = () => { im.remove(); pe.textContent = it.e; }; pe.append(im); }
    li.append(pe, tx);
    if (it.st) li.append(el('i', 'pi-d'));
    li.addEventListener('mousemove', () => { if (palIdx !== i) { palIdx = i; buildPalette(); } });
    li.addEventListener('click', () => runPal(i));
    ul.append(li);
  });
  ul.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
}
function runPal(i) { const it = palItems[i]; closePalette(); it?.run(); }
function openPalette() { $('paletteWrap').hidden = false; $('palQ').value = ''; palIdx = 0; buildPalette(); $('palQ').focus(); }
function closePalette() { $('paletteWrap').hidden = true; }
$('openPalette').addEventListener('click', openPalette);
$('palQ').addEventListener('input', () => { palIdx = 0; buildPalette(); });
$('palQ').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') { e.preventDefault(); palIdx = Math.min(palItems.length - 1, palIdx + 1); buildPalette(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); palIdx = Math.max(0, palIdx - 1); buildPalette(); }
  else if (e.key === 'Enter') { e.preventDefault(); runPal(palIdx); }
  else if (e.key === 'Escape') { e.preventDefault(); closePalette(); }
});
$('paletteWrap').addEventListener('click', (e) => { if (e.target === $('paletteWrap')) closePalette(); });

/* ---------------- settings appliers ---------------- */
function setQuality(v) {
  settings.quality = v; saveSettings();
  world.autoQuality = v === 'auto';
  if (world.scene) world.setQuality(v === 'auto' ? (devicePixelRatio > 1.5 ? 'ultra' : 'high') : v);
  syncSettingsUi(); renderFps();
}
function setLight(v) { settings.light = v; saveSettings(); world.setLightMode(v); syncSettingsUi(); renderClock(); }
async function setSound(v) {
  settings.sound = v; saveSettings();
  try { await sound.setOn(v); } catch { /* audio not supported */ }
  const b = $('btnSound');
  b.querySelector('use').setAttribute('href', v ? '#i-sound-on' : '#i-sound-off');
  b.classList.toggle('on', v); b.setAttribute('aria-pressed', String(v)); syncSettingsUi();
}
function setShowDone(v) { settings.showDone = v; saveSettings(); syncSettingsUi(); renderNow(); }
function setCinematic(v) { settings.cinematic = v; saveSettings(); world.cinematic = v; syncSettingsUi(); }
async function setNotify(v) {
  if (v && 'Notification' in window && Notification.permission !== 'granted') {
    const p = await Notification.requestPermission();
    if (p !== 'granted') { toast(t('toast.notifyDenied')); v = false; }
  }
  settings.notify = v; saveSettings(); syncSettingsUi();
}
function syncSettingsUi() {
  for (const seg of document.querySelectorAll('.seg')) for (const b of seg.children) b.classList.toggle('on', settings[seg.dataset.set] === b.dataset.v);
  for (const inp of document.querySelectorAll('.tog input')) inp.checked = !!settings[inp.dataset.set];
}
for (const seg of document.querySelectorAll('.seg')) seg.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (seg.dataset.set === 'quality') setQuality(b.dataset.v); else setLight(b.dataset.v);
});
for (const inp of document.querySelectorAll('.tog input')) inp.addEventListener('change', () => {
  ({ sound: setSound, notify: setNotify, cinematic: setCinematic, showDone: setShowDone })[inp.dataset.set](inp.checked);
});
function cycleLight() { setLight(LIGHTS[(LIGHTS.indexOf(settings.light) + 1) % 4]); toast(t('toast.light', LIGHT_TXT(settings.light))); }
function togglePop(id, force) {
  const p = $(id);
  const show = force ?? p.hidden;
  for (const x of ['help', 'settings']) $(x).hidden = true;
  p.hidden = !show;
  $('btnHelp').classList.toggle('on', id === 'help' && show);
  $('btnSettings').classList.toggle('on', id === 'settings' && show);
}

$('btnAll').addEventListener('click', () => selectProject(null));
$('btnFocus').addEventListener('click', () => (selAgent ? world.focusAgent(selAgent.sid, selAgent.aid) : selSid ? world.focusIsland(selSid) : world.focusOverview()));
$('btnSound').addEventListener('click', () => setSound(!settings.sound));
$('btnSettings').addEventListener('click', () => togglePop('settings'));
$('btnHelp').addEventListener('click', () => togglePop('help'));
$('clock').addEventListener('click', cycleLight);
$('clearDone').addEventListener('click', () => fetch('/api/clear', { method: 'POST' }));
$('sideOpen').addEventListener('click', () => document.body.classList.add('side-shown'));
$('sideClose').addEventListener('click', () => document.body.classList.remove('side-shown'));
document.addEventListener('pointerdown', (e) => {
  for (const id of ['help', 'settings']) { const p = $(id); if (!p.hidden && !p.contains(e.target) && !e.target.closest('#btnHelp, #btnSettings')) togglePop(id, false); }
});

function stepAgent(dir) {
  const s = selSid && sessions.get(selSid);
  if (!s) return;
  const keys = treeRows(s).map(([a]) => a.id);
  if (!keys.length) return;
  const cur = selAgent ? keys.indexOf(selAgent.aid) : -1;
  selectAgent(s.id, keys[(cur + dir + keys.length) % keys.length]);
}

document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('paletteWrap').hidden ? openPalette() : closePalette(); return; }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target.matches('input, textarea')) return;
  world.poke?.();
  if (e.key === 'Escape') {
    if (!$('help').hidden || !$('settings').hidden) togglePop('help', false);
    else if (selAgent) closeDrawer();
    else if (selSid) selectProject(null);
  } else if (e.key === '/') { e.preventDefault(); openPalette(); }
  else if (e.key === '?') togglePop('help');
  else if (e.key === 'n' || e.key === 'N') cycleLight();
  else if (e.key === 'm' || e.key === 'M') setSound(!settings.sound);
  else if (e.key === 'f' || e.key === 'F') $('btnFocus').click();
  else if (e.key === '[') stepAgent(-1);
  else if (e.key === ']') stepAgent(1);
  else if (/^[0-9]$/.test(e.key)) {
    const n = Number(e.key);
    if (n === 0) selectProject(null);
    else { const s = orderedSessions()[n - 1]; if (s) selectProject(s.id); }
  }
});
addEventListener('resize', () => { if (selAgent) world.setRightInset(drawerInset()); });

/* ---------------- live connection ---------------- */
function connect() {
  const es = new EventSource('/events');
  const conn = $('conn');
  es.onopen = () => { conn.className = 'conn live'; $('connText').textContent = t('conn.live'); };
  es.onerror = () => { conn.className = 'conn lost'; $('connText').textContent = t('conn.lost'); };
  es.addEventListener('snapshot', (e) => loadSnapshot(JSON.parse(e.data)));
  es.addEventListener('update', (e) => applyUpdate(JSON.parse(e.data)));
  // session details changed without an agent event (e.g. a project was renamed)
  es.addEventListener('sessions', (e) => {
    for (const meta of JSON.parse(e.data)) { const s = store.get(meta.id); if (s) { Object.assign(s, meta); nameAgents(s); } }
    renderNow();
  });
  es.addEventListener('remove', (e) => {
    const sid = JSON.parse(e.data).session;
    store.delete(sid);
    if (selSid === sid) { closeDrawer(true); selSid = null; world.focusOverview(); setHash(); }
    renderNow();
  });
}

(async () => {
  try {
    world.autoQuality = settings.quality === 'auto';
    world.qualityName = settings.quality === 'auto' ? (devicePixelRatio > 1.5 ? 'ultra' : 'high') : settings.quality;
    world.cinematic = settings.cinematic;
    world.tod.mode = settings.light;
    world.tod.hour = world.tod.target();
    world.tod.compute();
    await world.init();
  } catch (err) {
    console.error(err);
    $('ldTxt').textContent = t('load.webgl');
    return;
  }
  syncSettingsUi();
  // Browsers only allow audio after a user gesture
  if (settings.sound) addEventListener('pointerdown', () => setSound(true), { once: true });
  $('loading').classList.add('gone');
  setTimeout(() => $('loading').remove(), 1100);
  connect();
  renderClock(); renderFps();
  setInterval(() => { scheduleRender(); renderClock(); renderFps(); sound.night = world.tod.p.night; }, 1000);
  setInterval(drawMinimap, 120);
})();
