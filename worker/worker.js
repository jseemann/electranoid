// Shared Electranoid top 8, stored in Cloudflare Workers KV.
//   GET  /scores                              -> { names, scores, levels, devices } (8 each)
//   POST /scores  { name, score, level, device } -> the updated table
// level is the level the player reached (1-10); device is 'C' (computer)
// or 'M' (mobile). Both are optional and shown blank when missing.
// name must be one of PLAYERS. The table also keeps each player's best:
//   bests: { Katie: { score, level, device }, ... }
// Anyone can post a score: the game runs in the browser, so a determined
// player can fake one. The checks below only keep out garbage.

const KEY = 'top10';   // the stored key keeps its old name
export const SIZE = 8;
const DEFAULT = {
  names: Array(SIZE).fill('Anonymous'),
  scores: [1000, 900, 800, 700, 600, 500, 400, 300],
  levels: Array(SIZE).fill(0),
  devices: Array(SIZE).fill(''),
  bests: {},
};
const MAX_SCORE = 10_000_000;
export const PLAYERS = ['Katie', 'Ellie', 'Jason', 'Ann', 'David', 'Debra'];

function cors(origin, allowed) {
  const ok = allowed === '*' || allowed.split(',').map(s => s.trim()).includes(origin);
  return {
    'Access-Control-Allow-Origin': ok ? (allowed === '*' ? '*' : origin) : 'null',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}

function json(body, status, headers) {
  return new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  });
}

async function load(env) {
  const t = await env.SCORES.get(KEY, 'json');
  if (!(t && Array.isArray(t.names) && Array.isArray(t.scores))) return structuredClone(DEFAULT);
  // tables saved before levels and devices existed
  if (!Array.isArray(t.levels)) t.levels = Array(SIZE).fill(0);
  if (!Array.isArray(t.devices)) t.devices = Array(SIZE).fill('');
  // tables saved when this was a top 10
  t.names.length = t.scores.length = t.levels.length = t.devices.length = SIZE;
  if (!t.bests || typeof t.bests !== 'object') t.bests = {};
  return t;
}

export function cleanName(name) {
  if (typeof name !== 'string') return null;
  const n = name.replace(/[^\x20-\x7e]/g, '').trim().slice(0, 16);
  return n.length ? n : 'Anonymous';
}

export function validScore(score) {
  // every way to score in the game (blocks 25/50/75, enemies 250/500) is a multiple of 25
  return Number.isInteger(score) && score > 0 && score <= MAX_SCORE && score % 25 === 0;
}

export function player(name) {
  if (typeof name !== 'string') return null;
  return PLAYERS.find(p => p.toLowerCase() === name.trim().toLowerCase()) || null;
}

export function updateBest(table, name, score, level, device) {
  const b = table.bests[name];
  if (b && b.score >= score) return false;
  table.bests[name] = { score, level, device };
  return true;
}

export function cleanLevel(level) {
  return Number.isInteger(level) && level >= 1 && level <= 10 ? level : 0;
}

export function cleanDevice(device) {
  return device === 'C' || device === 'M' ? device : '';
}

export function insert(table, name, score, level = 0, device = '') {
  const i = table.scores.findIndex(s => score > s);
  if (i < 0) return { table, rank: -1 };
  table.names.splice(i, 0, name); table.scores.splice(i, 0, score);
  table.levels.splice(i, 0, level); table.devices.splice(i, 0, device);
  table.names.length = table.scores.length = table.levels.length = table.devices.length = SIZE;
  return { table, rank: i };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const headers = cors(request.headers.get('Origin') || '', env.ALLOWED_ORIGINS || '*');
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (url.pathname !== '/scores') return json({ error: 'not found' }, 404, headers);

    if (request.method === 'GET') return json(await load(env), 200, headers);

    if (request.method === 'POST') {
      let body;
      try { body = await request.json(); } catch { return json({ error: 'bad json' }, 400, headers); }
      const name = player(body && body.name);
      const score = body && body.score;
      if (!name || !validScore(score)) return json({ error: 'invalid entry' }, 400, headers);
      const level = cleanLevel(body.level), device = cleanDevice(body.device);
      const { table, rank } = insert(await load(env), name, score, level, device);
      const best = updateBest(table, name, score, level, device);
      if (rank >= 0 || best) await env.SCORES.put(KEY, JSON.stringify(table));
      return json({ ...table, rank }, 200, headers);
    }
    return json({ error: 'method not allowed' }, 405, headers);
  },
};
