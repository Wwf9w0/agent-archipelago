#!/usr/bin/env node
// Arayüzü gerçek bir Claude session'ı olmadan denemek için sahte bir session oynatır (~45 sn).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA = process.env.AGENT_UI_DATA ? path.resolve(process.env.AGENT_UI_DATA) : path.join(ROOT, 'data');
const EVENTS = path.join(DATA, 'events');
const S = 'demo-api-refaktor';
fs.mkdirSync(EVENTS, { recursive: true });
const emit = (ev) => fs.appendFileSync(path.join(EVENTS, `${S}.ndjson`), JSON.stringify({ ts: Date.now(), session: S, ...ev }) + '\n');

const steps = [
  [0, { agent: 'main', name: 'Ana agent', role: 'Ana session', status: 'working', sessionName: 'API refaktörü (demo)', cwd: '~/projects/api', task: 'Kimlik doğrulama katmanını yeniden yaz' }],
  [1500, { agent: 'kasif', parent: 'main', name: 'Kaşif', role: 'Kod tabanını tarar', status: 'working', task: 'auth ile ilgili dosyaları bul' }],
  [2500, { agent: 'kasif', tool: 'Grep', msg: 'grep -rn "verifyToken" src/' }],
  [4500, { agent: 'kasif', tool: 'Read', msg: 'src/auth/middleware.ts' }],
  [6500, { agent: 'test', parent: 'main', name: 'Test', role: 'Testleri koşar', status: 'thinking', task: 'Mevcut testlerin durumunu çıkar' }],
  [8000, { agent: 'test', status: 'working', tool: 'Bash', msg: 'npm test -- auth' }],
  [11000, { agent: 'kasif', msg: '14 dosya bulundu, 3 tanesi doğrudan etkileniyor' }],
  [12000, { agent: 'kasif', status: 'done', tool: '', task: '14 dosya haritalandı' }],
  [13000, { agent: 'yazar', parent: 'main', name: 'Yazar', role: 'Kodu yazar', status: 'working', task: 'middleware.ts içindeki JWT doğrulamasını değiştir' }],
  [14000, { agent: 'yazar', tool: 'Edit', msg: 'src/auth/middleware.ts (+42 −17)' }],
  [16000, { agent: 'test', tool: '', status: 'error', msg: '3 test başarısız: token süresi dolmuş durumda', level: 'error' }],
  [18000, { agent: 'yazar', tool: 'Edit', msg: 'src/auth/tokens.ts (+31 −4)' }],
  [20000, { agent: 'yazar', status: 'waiting', tool: '', msg: 'Eski refresh token formatı kaldırılsın mı? Onay bekliyor.' }],
  [21000, { agent: 'gozcu', parent: 'yazar', name: 'Gözcü', role: 'Değişiklikleri gözden geçirir', status: 'thinking', task: 'diff üzerinde güvenlik incelemesi' }],
  [24000, { agent: 'gozcu', status: 'working', tool: 'Bash', msg: 'git diff --stat' }],
  [28000, { agent: 'yazar', status: 'working', msg: 'Onay alındı, eski format kaldırılıyor' }],
  [30000, { agent: 'gozcu', tool: 'Read', msg: 'src/auth/tokens.ts' }],
  [33000, { agent: 'test', status: 'working', tool: 'Bash', msg: 'npm test -- auth (ikinci deneme)' }],
  [37000, { agent: 'test', status: 'done', tool: '', msg: 'Tüm testler geçti (48/48)' }],
  [39000, { agent: 'gozcu', status: 'done', tool: '', msg: '1 küçük uyarı: log\'da token kısaltılmalı' }],
  [41000, { agent: 'yazar', status: 'done', tool: '', task: 'JWT doğrulaması yenilendi' }],
  [43000, { agent: 'main', status: 'done', msg: 'Refaktör tamam' }],
];

console.log(`Demo başladı (${S}); panel: http://127.0.0.1:${process.env.AGENT_UI_PORT || 4777}`);
for (const [t, ev] of steps) setTimeout(() => emit(ev), t);
