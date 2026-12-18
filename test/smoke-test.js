'use strict';
// End-to-end smoke test: starts the server, simulates two players.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const WebSocket = require('ws');

const PORT = 3456;
const BASE = `http://127.0.0.1:${PORT}`;
const WORDS = new Set(fs.readFileSync(path.join(__dirname, '..', 'words.txt'), 'utf8').split('\n').map(s => s.trim()).filter(Boolean));

function assert(cond, msg) { if (!cond) throw new Error('ASSERT FAILED: ' + msg); console.log('  ok -', msg); }
async function action(body) {
  const res = await fetch(BASE + '/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return res.json();
}
function findWordPath(board, size, exclude) {
  const dirs = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
  let best = null;
  function dfs(idx, used, word, p) {
    if (word.length >= 3 && WORDS.has(word) && !exclude.has(word) && (!best || word.length > best.word.length)) best = { word, path: [...p] };
    if (word.length >= 7) return;
    const r = Math.floor(idx / size), c = idx % size;
    for (const [dr, dc] of dirs) {
      const nr = r + dr, nc = c + dc;
      if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue;
      const n = nr * size + nc;
      if (used.has(n)) continue;
      used.add(n); p.push(n);
      dfs(n, used, word + board[n], p);
      p.pop(); used.delete(n);
    }
  }
  for (let i = 0; i < board.length; i++) dfs(i, new Set([i]), board[i], [i]);
  return best;
}

(async () => {
  const server = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(PORT) } });
  try {
    await new Promise((resolve, reject) => {
      server.stdout.on('data', d => { if (String(d).includes('listening')) resolve(); });
      server.on('exit', () => reject(new Error('server exited early')));
      setTimeout(() => reject(new Error('server start timeout')), 10000);
    });
    console.log('Server up');

    const home = await (await fetch(BASE + '/')).text();
    assert(home.includes('WORDAMENT'), 'home page served');

    // Host creates a 5x5, 90-second game (non-defaults)
    const created = await action({ type: 'create', name: 'Atif', durationSec: 90, gridSize: 5 });
    assert(created.ok && /^[A-Z]{4}$/.test(created.code), 'room created with 4-letter code ' + created.code);
    const code = created.code, hostId = created.playerId;

    const joined = await action({ type: 'join', name: 'Tim', code });
    assert(joined.ok, 'second player joined with code');
    const guestId = joined.playerId;
    assert(joined.state.players.length === 2, 'lobby shows 2 players');

    const badJoin = await action({ type: 'join', name: 'Nope', code: 'ZZZZ' });
    assert(!badJoin.ok, 'joining with a wrong code is rejected');

    // WebSocket live updates
    const wsMessages = [];
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    await new Promise(r => ws.on('open', r));
    ws.on('message', m => wsMessages.push(JSON.parse(m)));
    ws.send(JSON.stringify({ type: 'subscribe', code, playerId: guestId }));
    await new Promise(r => setTimeout(r, 300));
    assert(wsMessages.some(m => m.type === 'state'), 'WebSocket delivered initial state');

    const started = await action({ type: 'start', code, playerId: hostId });
    assert(started.ok && started.state.phase === 'playing', 'round started');
    assert(started.state.board.length === 25, 'board is 5x5 (25 tiles)');
    assert(started.state.settings.durationSec === 90, 'round length is 90 seconds');
    const board = started.state.board;

    const w1 = findWordPath(board, 5, new Set());
    assert(w1, 'found a valid word on the board: ' + w1.word);
    const sub1 = await action({ type: 'submit', code, playerId: hostId, path: w1.path });
    assert(sub1.ok && sub1.points > 0, `host submitted ${w1.word.toUpperCase()} for +${sub1.points}`);

    const dup = await action({ type: 'submit', code, playerId: hostId, path: w1.path });
    assert(!dup.ok && /already/.test(dup.error), 'duplicate word rejected');

    // Non-word: three neighbouring tiles spelling something not in the list (search for one)
    let nonWord = null;
    outer: for (let i = 0; i < 25; i++) for (let j = 0; j < 25; j++) for (let k = 0; k < 25; k++) {
      const adj = (a, b) => Math.abs(Math.floor(a/5)-Math.floor(b/5)) <= 1 && Math.abs(a%5-b%5) <= 1 && a !== b;
      if (adj(i,j) && adj(j,k) && i !== k && !WORDS.has(board[i]+board[j]+board[k])) { nonWord = [i,j,k]; break outer; }
    }
    const bad = await action({ type: 'submit', code, playerId: hostId, path: nonWord });
    assert(!bad.ok, 'non-word rejected: ' + bad.error);

    const reuse = await action({ type: 'submit', code, playerId: hostId, path: [w1.path[0], w1.path[1], w1.path[0]] });
    assert(!reuse.ok, 'tile reuse rejected');

    const w2 = findWordPath(board, 5, new Set([w1.word]));
    const sub2 = await action({ type: 'submit', code, playerId: guestId, path: w2.path });
    assert(sub2.ok, `guest submitted ${w2.word.toUpperCase()} for +${sub2.points}`);

    // Polling fallback endpoint
    const polled = await (await fetch(`${BASE}/api/state?code=${code}&playerId=${guestId}`)).json();
    assert(polled.ok && polled.state.players.length === 2, 'polling state endpoint works');
    const leader = polled.state.players[0];
    assert(leader.roundScore >= polled.state.players[1].roundScore, 'leaderboard sorted by round score');
    await new Promise(r => setTimeout(r, 300));
    assert(wsMessages.filter(m => m.type === 'state').length >= 3, 'WebSocket pushed live updates (' + wsMessages.length + ' messages)');
    ws.close();

    const ended = await action({ type: 'end', code, playerId: hostId });
    assert(ended.ok && ended.state.phase === 'results', 'host ended round, results shown');
    const hostRow = ended.state.players.find(p => p.id === hostId);
    assert(hostRow.total === sub1.points && hostRow.words.length === 1, 'host total accumulated: ' + hostRow.total);
    assert(Array.isArray(ended.state.bestMissed) && ended.state.bestMissed.length > 0, 'best missed words shown: ' + ended.state.bestMissed.slice(0,3).map(w=>w.word).join(', '));

    // Change settings between rounds: 3x3, 60 seconds; scores carry over
    const set = await action({ type: 'settings', code, playerId: hostId, durationSec: 60, gridSize: 3 });
    assert(set.ok && set.state.settings.gridSize === 3, 'settings changed between rounds');
    const round2 = await action({ type: 'start', code, playerId: hostId });
    assert(round2.ok && round2.state.board.length === 9 && round2.state.round === 2, 'round 2 on 3x3 board');
    assert(round2.state.players.find(p => p.id === hostId).total === sub1.points, 'totals carry into round 2');
    await action({ type: 'end', code, playerId: hostId });

    console.log('\nALL TESTS PASSED');
  } finally {
    server.kill();
  }
})().catch(e => { console.error(e); process.exit(1); });
