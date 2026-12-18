'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

// ---------- Word list + trie ----------
const WORDS = new Set();
const trieRoot = { next: new Map(), end: false };
for (const line of fs.readFileSync(path.join(__dirname, 'words.txt'), 'utf8').split('\n')) {
  const w = line.trim();
  if (!w) continue;
  WORDS.add(w);
  let node = trieRoot;
  for (const ch of w) {
    if (!node.next.has(ch)) node.next.set(ch, { next: new Map(), end: false });
    node = node.next.get(ch);
  }
  node.end = true;
}
console.log(`Loaded ${WORDS.size} words`);

const LETTER_VALUES = { a:1,b:3,c:3,d:2,e:1,f:4,g:2,h:4,i:1,j:8,k:5,l:1,m:3,n:1,o:1,p:3,q:10,r:1,s:1,t:1,u:1,v:4,w:4,x:8,y:4,z:10 };
// Score a word. `path`/`board`/`specials` are optional: when given, a gold
// "double" tile scores double for its letter. Digraph tiles (two letters on
// one tile, e.g. "qu") simply contribute both letters, here and in the
// dictionary check, because the board entry itself is the two-letter string.
function scoreWord(word, path, board, specials) {
  let s = 0;
  if (path && board) {
    for (const idx of path) {
      let tileScore = 0;
      for (const ch of board[idx]) tileScore += LETTER_VALUES[ch] || 1;
      if (specials && specials[idx] === 'double') tileScore *= 2;
      s += tileScore;
    }
  } else {
    for (const ch of word) s += LETTER_VALUES[ch] || 1;
  }
  return s + Math.max(0, word.length - 3) * 2; // longer words score more
}

// ---------- Board generation ----------
const LETTER_POOL = 'eeeeeeeeeeeeaaaaaaaaaiiiiiiiiioooooooonnnnnnrrrrrrttttttllllssssuuuuddddgggbbccmmppffhhvvwwyykjxqz';
function randomBoard(size) {
  const board = [];
  for (let i = 0; i < size * size; i++) board.push(LETTER_POOL[Math.floor(Math.random() * LETTER_POOL.length)]);
  return board;
}
function neighbours(idx, size) {
  const r = Math.floor(idx / size), c = idx % size, out = [];
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    if (!dr && !dc) continue;
    const nr = r + dr, nc = c + dc;
    if (nr >= 0 && nr < size && nc >= 0 && nc < size) out.push(nr * size + nc);
  }
  return out;
}
// Solve a board. Tiles may hold two letters (digraphs), so walk the trie one
// character at a time within a tile. Returns the best score achievable for
// each findable word (a word may be reachable with or without a double tile)
// plus the set of tiles used by at least one findable word.
function solveBoard(board, size, specials) {
  const best = new Map(); // word -> best points
  const usedTiles = new Set();
  const maxLen = 10;
  const visited = new Array(size * size).fill(false);
  const path = [];
  function dfs(idx, node, word, letterScore) {
    let cur = node;
    for (const ch of board[idx]) {
      cur = cur.next.get(ch);
      if (!cur) return;
    }
    const w = word + board[idx];
    let tileScore = 0;
    for (const ch of board[idx]) tileScore += LETTER_VALUES[ch] || 1;
    if (specials && specials[idx] === 'double') tileScore *= 2;
    const score = letterScore + tileScore;
    path.push(idx);
    if (cur.end && w.length >= 3) {
      const points = score + Math.max(0, w.length - 3) * 2;
      if (!best.has(w) || points > best.get(w)) best.set(w, points);
      for (const p of path) usedTiles.add(p);
    }
    if (w.length < maxLen) {
      visited[idx] = true;
      for (const n of neighbours(idx, size)) if (!visited[n]) dfs(n, cur, w, score);
      visited[idx] = false;
    }
    path.pop();
  }
  for (let i = 0; i < board.length; i++) dfs(i, trieRoot, '', 0);
  return { words: [...best.entries()].map(([word, points]) => ({ word, points })), usedTiles };
}

// ---------- Special tiles ----------
// Most rounds mix the board up a little; some stay classic. A special round
// gets gold "double" tiles (that letter scores double) and/or digraph tiles
// (two letters on one tile, both count, e.g. QU, TH, ER). Everyone in the
// room sees the same board and specials; the server validates and scores.
const DIGRAPHS = ['qu', 'th', 'er', 'in', 'on', 'an', 'en', 'at', 'es', 'st',
  'or', 'te', 'ed', 'ar', 'al', 'le', 'se', 're', 'ng', 'ch', 'sh', 'ck', 'ou', 'ea', 'ie'];
function pickSpecialPlan(size) {
  // Test hook only: WORDAMENT_SPECIALS=both|double|digraph|none forces a plan.
  const forced = process.env.WORDAMENT_SPECIALS;
  let kind;
  if (['both', 'double', 'digraph', 'none'].includes(forced)) kind = forced;
  else {
    const roll = Math.random();
    kind = roll < 0.35 ? 'none' : roll < 0.60 ? 'double' : roll < 0.80 ? 'digraph' : 'both';
  }
  const doubles = { 3: 1, 4: 2, 5: 2, 6: 3, 7: 3 }[size];
  const digraphs = size >= 6 ? 2 : 1;
  return {
    doubleCount: (kind === 'double' || kind === 'both') ? doubles : 0,
    digraphCount: (kind === 'digraph' || kind === 'both') ? digraphs : 0,
  };
}
function applySpecials(board, size, plan) {
  const specials = new Array(size * size).fill(null);
  const spots = [...board.keys()].sort(() => Math.random() - 0.5);
  let i = 0;
  for (let n = 0; n < plan.digraphCount; n++, i++) {
    board[spots[i]] = DIGRAPHS[Math.floor(Math.random() * DIGRAPHS.length)];
    specials[spots[i]] = 'digraph';
  }
  for (let n = 0; n < plan.doubleCount; n++, i++) specials[spots[i]] = 'double';
  return specials;
}

const MIN_WORDS = { 3: 25, 4: 80, 5: 150, 6: 250, 7: 400 };
function generateBoard(size) {
  const plan = pickSpecialPlan(size);
  let best = null;
  for (let attempt = 0; attempt < 60; attempt++) {
    const board = randomBoard(size);
    const specials = applySpecials(board, size, plan);
    const letters = board.join('');
    const vowels = [...letters].filter(c => 'aeiou'.includes(c)).length;
    if (vowels < size || vowels > letters.length * 0.65) continue;
    const { words, usedTiles } = solveBoard(board, size, specials);
    // Prefer boards where every special tile can actually be used in a word.
    const specialsUsable = specials.every((s, idx) => !s || usedTiles.has(idx));
    const candidate = { board, specials, allWords: words, specialsUsable };
    if (!best || (candidate.specialsUsable && !best.specialsUsable) ||
        (candidate.specialsUsable === best.specialsUsable && words.length > best.allWords.length)) best = candidate;
    if (words.length >= MIN_WORDS[size] && specialsUsable) break;
  }
  return best;
}

// ---------- Rooms ----------
const rooms = new Map();
const DURATIONS = [60, 90, 120, 180];
const GRID_SIZES = [3, 4, 5, 6, 7];
function makeCode() {
  const letters = 'ABCDEFGHJKMNPQRSTUVWXYZ';
  let code;
  do { code = Array.from({ length: 4 }, () => letters[Math.floor(Math.random() * letters.length)]).join(''); }
  while (rooms.has(code));
  return code;
}
function cleanSettings(s, fallback) {
  return {
    durationSec: DURATIONS.includes(Number(s && s.durationSec)) ? Number(s.durationSec) : fallback.durationSec,
    gridSize: GRID_SIZES.includes(Number(s && s.gridSize)) ? Number(s.gridSize) : fallback.gridSize,
  };
}
function publicState(room, playerId) {
  const players = [...room.players.values()].map(p => ({
    id: p.id, name: p.name, total: p.total, roundScore: p.roundScore,
    wordCount: p.words.length, isHost: p.id === room.hostId,
    words: room.phase === 'results' ? p.words : undefined,
  })).sort((a, b) => (b.total + (room.phase === 'playing' ? b.roundScore : 0)) - (a.total + (room.phase === 'playing' ? a.roundScore : 0)));
  return {
    code: room.code, phase: room.phase, round: room.round,
    settings: room.settings, board: room.phase === 'lobby' ? [] : room.board,
    specials: room.phase === 'lobby' ? [] : room.specials,
    endsAt: room.endsAt, serverNow: Date.now(), players,
    you: playerId || null, isHost: playerId === room.hostId,
    bestMissed: room.phase === 'results' ? room.bestMissed : undefined,
    totalPossibleWords: room.phase === 'results' ? room.allWords.length : undefined,
  };
}

// WebSocket subscribers: code -> Set<ws>
const subscribers = new Map();
function broadcast(room) {
  const set = subscribers.get(room.code);
  if (!set) return;
  for (const ws of set) {
    if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'state', state: publicState(room, ws.playerId) }));
  }
}
function endRound(room) {
  if (room.phase !== 'playing') return;
  clearTimeout(room.timer);
  room.phase = 'results';
  room.endsAt = null;
  const foundByAnyone = new Set();
  for (const p of room.players.values()) {
    p.total += p.roundScore;
    for (const w of p.words) foundByAnyone.add(w.word);
  }
  room.bestMissed = room.allWords
    .filter(w => !foundByAnyone.has(w.word))
    .sort((a, b) => b.points - a.points || b.word.length - a.word.length)
    .slice(0, 10);
  broadcast(room);
}
function startRound(room) {
  const { board, specials, allWords } = generateBoard(room.settings.gridSize);
  room.board = board; room.specials = specials; room.allWords = allWords; room.bestMissed = [];
  room.phase = 'playing'; room.round += 1;
  room.endsAt = Date.now() + room.settings.durationSec * 1000;
  for (const p of room.players.values()) { p.roundScore = 0; p.words = []; }
  clearTimeout(room.timer);
  room.timer = setTimeout(() => endRound(room), room.settings.durationSec * 1000 + 250);
  broadcast(room);
}

function handleAction(body) {
  const type = body.type;
  if (type === 'create') {
    const name = String(body.name || '').trim().slice(0, 24) || 'Player';
    const settings = cleanSettings(body, { durationSec: 120, gridSize: 4 });
    const code = makeCode();
    const playerId = crypto.randomUUID();
    const room = {
      code, hostId: playerId, phase: 'lobby', round: 0, settings,
      board: [], specials: [], allWords: [], bestMissed: [], endsAt: null, timer: null,
      players: new Map([[playerId, { id: playerId, name, total: 0, roundScore: 0, words: [] }]]),
      lastActive: Date.now(),
    };
    rooms.set(code, room);
    return { ok: true, code, playerId, state: publicState(room, playerId) };
  }
  const room = rooms.get(String(body.code || '').toUpperCase());
  if (!room) return { ok: false, error: 'Game not found. Check the code and try again.' };
  room.lastActive = Date.now();

  if (type === 'join') {
    const name = String(body.name || '').trim().slice(0, 24) || 'Player';
    const playerId = crypto.randomUUID();
    room.players.set(playerId, { id: playerId, name, total: 0, roundScore: 0, words: [] });
    broadcast(room);
    return { ok: true, code: room.code, playerId, state: publicState(room, playerId) };
  }
  const player = room.players.get(body.playerId);
  if (!player) return { ok: false, error: 'You are not in this game. Join again with the code.' };

  if (type === 'settings') {
    if (player.id !== room.hostId) return { ok: false, error: 'Only the host can change settings.' };
    if (room.phase === 'playing') return { ok: false, error: 'Settings can be changed in the lobby or between rounds.' };
    room.settings = cleanSettings(body, room.settings);
    broadcast(room);
    return { ok: true, state: publicState(room, player.id) };
  }
  if (type === 'start') {
    if (player.id !== room.hostId) return { ok: false, error: 'Only the host can start the round.' };
    if (room.phase === 'playing') return { ok: false, error: 'A round is already running.' };
    startRound(room);
    return { ok: true, state: publicState(room, player.id) };
  }
  if (type === 'end') {
    if (player.id !== room.hostId) return { ok: false, error: 'Only the host can end the round early.' };
    endRound(room);
    return { ok: true, state: publicState(room, player.id) };
  }
  if (type === 'submit') {
    if (room.phase !== 'playing' || Date.now() > room.endsAt) return { ok: false, error: 'The round has finished.' };
    const size = room.settings.gridSize;
    const pathIdx = Array.isArray(body.path) ? body.path.map(Number) : [];
    if (!pathIdx.length) return { ok: false, error: 'Words need at least 3 letters.' };
    if (new Set(pathIdx).size !== pathIdx.length) return { ok: false, error: 'You cannot reuse a tile in one word.' };
    for (let i = 0; i < pathIdx.length; i++) {
      if (!Number.isInteger(pathIdx[i]) || pathIdx[i] < 0 || pathIdx[i] >= size * size) return { ok: false, error: 'Invalid tile.' };
      if (i > 0 && !neighbours(pathIdx[i - 1], size).includes(pathIdx[i])) return { ok: false, error: 'Letters must be neighbours.' };
    }
    const word = pathIdx.map(i => room.board[i]).join('');
    if (word.length < 3) return { ok: false, error: 'Words need at least 3 letters.' };
    if (!WORDS.has(word)) return { ok: false, error: `"${word.toUpperCase()}" is not in the word list.` };
    if (player.words.some(w => w.word === word)) return { ok: false, error: `You already found ${word.toUpperCase()}.` };
    const points = scoreWord(word, pathIdx, room.board, room.specials);
    const usedDouble = pathIdx.some(i => room.specials[i] === 'double');
    player.words.push({ word, points });
    player.roundScore += points;
    broadcast(room);
    return { ok: true, word, points, usedDouble, state: publicState(room, player.id) };
  }
  return { ok: false, error: 'Unknown action.' };
}

// Clean up idle rooms every 10 minutes
setInterval(() => {
  const cutoff = Date.now() - 2 * 60 * 60 * 1000;
  for (const [code, room] of rooms) if (room.lastActive < cutoff) { clearTimeout(room.timer); rooms.delete(code); subscribers.delete(code); }
}, 10 * 60 * 1000).unref();

// ---------- HTTP ----------
const indexHtml = fs.readFileSync(path.join(__dirname, 'public', 'index.html'));
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/' || url.pathname === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    return res.end(indexHtml);
  }
  if (url.pathname === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
  if (url.pathname === '/api/state' && req.method === 'GET') {
    const room = rooms.get((url.searchParams.get('code') || '').toUpperCase());
    res.writeHead(room ? 200 : 404, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(room ? { ok: true, state: publicState(room, url.searchParams.get('playerId')) } : { ok: false, error: 'Game not found.' }));
  }
  if (url.pathname === '/api/action' && req.method === 'POST') {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 100000) req.destroy(); });
    req.on('end', () => {
      let body;
      try { body = JSON.parse(data || '{}'); } catch { body = {}; }
      const result = handleAction(body);
      res.writeHead(result.ok ? 200 : 400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(result));
    });
    return;
  }
  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not found');
});

// ---------- WebSocket (live updates; polling fallback in the page) ----------
const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', ws => {
  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (msg.type === 'subscribe') {
      const code = String(msg.code || '').toUpperCase();
      ws.code = code; ws.playerId = msg.playerId;
      if (!subscribers.has(code)) subscribers.set(code, new Set());
      subscribers.get(code).add(ws);
      const room = rooms.get(code);
      if (room && ws.readyState === 1) ws.send(JSON.stringify({ type: 'state', state: publicState(room, ws.playerId) }));
    }
  });
  ws.on('close', () => { const set = subscribers.get(ws.code); if (set) set.delete(ws); });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Wordament listening on port ${PORT}`));
