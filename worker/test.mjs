// node worker/test.mjs : runs the worker against an in-memory KV
import worker, { insert } from './worker.js';
const store = new Map();
const env = { ALLOWED_ORIGINS: 'https://jseemann.github.io', SCORES: { get: async (k, t) => store.has(k) ? JSON.parse(store.get(k)) : null, put: async (k, v) => store.set(k, v) } };
const req = (m, body) => new Request('https://x.workers.dev/scores', { method: m, headers: { Origin: 'https://jseemann.github.io', 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
const ok = (c, msg) => { if (!c) { console.error('FAIL', msg); process.exit(1); } console.log('ok', msg); };
let r = await worker.fetch(req('GET'), env); let t = await r.json();
ok(t.scores[0] === 1000 && t.names.length === 10, 'default table');
ok(r.headers.get('Access-Control-Allow-Origin') === 'https://jseemann.github.io', 'cors header');
r = await worker.fetch(req('POST', { name: 'ACE', score: 5950 }), env); t = await r.json();
ok(t.rank === 0 && t.names[0] === 'ACE' && t.scores[9] === 200, 'insert at top');
r = await worker.fetch(req('POST', { name: 'LOW', score: 50 }), env); t = await r.json();
ok(t.rank === -1 && !t.names.includes('LOW'), 'too low to rank');
r = await worker.fetch(req('POST', { name: 'X', score: 123 }), env); ok(r.status === 400, 'rejects non-multiple of 25');
r = await worker.fetch(req('POST', { name: '<b>\u0000hi', score: 950 }), env); t = await r.json();
ok(t.names[2] === '<b>hi', 'strips control characters, keeps text as data');
r = await worker.fetch(req('GET'), env); t = await r.json(); ok(t.names[0] === 'ACE', 'persists');
const o = await worker.fetch(new Request('https://x.workers.dev/scores', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } }), env);
ok(o.headers.get('Access-Control-Allow-Origin') === 'null', 'other origins refused');
