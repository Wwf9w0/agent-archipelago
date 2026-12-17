#!/usr/bin/env node
// Plays back a fake session (~45 s) so you can try the dashboard without a real Claude session.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA = process.env.AGENT_UI_DATA ? path.resolve(process.env.AGENT_UI_DATA) : path.join(ROOT, 'data');
const EVENTS = path.join(DATA, 'events');
const S = 'demo-api-refactor';
fs.mkdirSync(EVENTS, { recursive: true });
const emit = (ev) => fs.appendFileSync(path.join(EVENTS, `${S}.ndjson`), JSON.stringify({ ts: Date.now(), session: S, ...ev }) + '\n');

const steps = [
  [0, { agent: 'main', name: 'Main agent', role: 'Main session', status: 'working', sessionName: 'API refactor (demo)', cwd: '~/projects/api', task: 'Rewrite the authentication layer' }],
  [1500, { agent: 'scout', parent: 'main', name: 'Scout', role: 'Explores the codebase', status: 'working', task: 'Find the auth-related files' }],
  [2500, { agent: 'scout', tool: 'Grep', msg: 'grep -rn "verifyToken" src/' }],
  [4500, { agent: 'scout', tool: 'Read', msg: 'src/auth/middleware.ts' }],
  [6500, { agent: 'test', parent: 'main', name: 'Tester', role: 'Runs the tests', status: 'thinking', task: 'Check the state of the existing tests' }],
  [8000, { agent: 'test', status: 'working', tool: 'Bash', msg: 'npm test -- auth' }],
  [11000, { agent: 'scout', msg: 'Found 14 files, 3 of them directly affected' }],
  [12000, { agent: 'scout', status: 'done', tool: '', task: 'Mapped 14 files' }],
  [13000, { agent: 'writer', parent: 'main', name: 'Writer', role: 'Writes the code', status: 'working', task: 'Replace the JWT verification in middleware.ts' }],
  [14000, { agent: 'writer', tool: 'Edit', msg: 'src/auth/middleware.ts (+42 −17)' }],
  [16000, { agent: 'test', tool: '', status: 'error', msg: '3 tests failed: token expired', level: 'error' }],
  [18000, { agent: 'writer', tool: 'Edit', msg: 'src/auth/tokens.ts (+31 −4)' }],
  [20000, { agent: 'writer', status: 'waiting', tool: '', msg: 'Drop the legacy refresh token format? Waiting for approval.' }],
  [21000, { agent: 'reviewer', parent: 'writer', name: 'Reviewer', role: 'Reviews the changes', status: 'thinking', task: 'Security review of the diff' }],
  [24000, { agent: 'reviewer', status: 'working', tool: 'Bash', msg: 'git diff --stat' }],
  [28000, { agent: 'writer', status: 'working', msg: 'Approved, removing the legacy format' }],
  [30000, { agent: 'reviewer', tool: 'Read', msg: 'src/auth/tokens.ts' }],
  [33000, { agent: 'test', status: 'working', tool: 'Bash', msg: 'npm test -- auth (second run)' }],
  [37000, { agent: 'test', status: 'done', tool: '', msg: 'All tests passed (48/48)' }],
  [39000, { agent: 'reviewer', status: 'done', tool: '', msg: '1 minor note: the token should be truncated in logs' }],
  [41000, { agent: 'writer', status: 'done', tool: '', task: 'JWT verification rewritten' }],
  [43000, { agent: 'main', status: 'done', msg: 'Refactor complete' }],
];

console.log(`Demo started (${S}); dashboard: http://127.0.0.1:${process.env.AGENT_UI_PORT || 4777}`);
for (const [t, ev] of steps) setTimeout(() => emit(ev), t);
