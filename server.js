// server.js — Multiplayer FPS Server
// Node.js + Express + Socket.IO

const express = require('express');
const http    = require('http');
const { Server } = require('socket.io');
const https   = require('https');
const path    = require('path');

const app    = express();
const server = http.createServer(app);
const io     = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

// =====================================================================
//  GAME STATE
// =====================================================================

const games = {}; // gameId -> { players, timer, started, ended }

// Spawn positions pool — jauh dari tengah agar tidak spawn di atas musuh
const SPAWN_POINTS = [
  { x: -30, z: -30 },
  { x:  30, z:  30 },
  { x: -30, z:  30 },
  { x:  30, z: -30 },
  { x:   0, z: -35 },
  { x:   0, z:  35 },
  { x: -35, z:   0 },
  { x:  35, z:   0 },
];

function getRandomSpawn() {
  const sp = SPAWN_POINTS[Math.floor(Math.random() * SPAWN_POINTS.length)];
  return { x: sp.x, y: 1.7, z: sp.z }; // y=1.7 = eye level
}

function getGame(gameId) {
  if (!games[gameId]) {
    games[gameId] = {
      players: {},
      timer: null,
      remainingSeconds: 300,
      started: false,
      ended: false,
    };
  }
  return games[gameId];
}

// =====================================================================
//  REGISTRATION — kirim data ke smmpanel1st.com/register
// =====================================================================

function registerPlayer(username, gameId, place) {
  return new Promise((resolve) => {
    const postData = JSON.stringify({ username, game_id: gameId, place });

    const options = {
      hostname: 'smmpanel1st.com',
      port: 443,
      path: '/register',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData),
      },
    };

    const req = https.request(options, (res) => {
      let body = '';
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => {
        console.log(`[REGISTER] ${username} (${place}) -> ${res.statusCode}: ${body.slice(0, 100)}`);
        resolve(); // tidak perlu validasi, langsung resolve
      });
    });

    req.on('error', (err) => {
      console.error(`[REGISTER ERROR] ${username}:`, err.message);
      resolve(); // tetap resolve meski error, agar game tidak terhenti
    });

    req.write(postData);
    req.end();
  });
}

// =====================================================================
//  SOCKET.IO
// =====================================================================

io.on('connection', (socket) => {
  console.log(`[CONNECT] ${socket.id}`);

  // ── JOIN GAME ──
  socket.on('joinGame', ({ username, gameId, count }) => {
    const game = getGame(gameId);

    if (game.ended) {
      socket.emit('gameFull');
      return;
    }

    const spawn = getRandomSpawn();

    game.players[socket.id] = {
      id:       socket.id,
      username: username || `Player_${socket.id.slice(0, 4)}`,
      position: spawn,
      rotation: { x: 0, y: 0 },
      hp:       100,
      alive:    true,
      kills:    0,      // kills TIDAK pernah direset
      isMoving: false,
      isJumping: false,
    };

    // Durasi game dari URL param (menit), default 5
    const minutes = Math.max(1, Math.min(60, parseInt(count) || 5));
    game.remainingSeconds = minutes * 60;

    socket.join(gameId);
    socket.gameId    = gameId;
    socket.username  = game.players[socket.id].username;

    console.log(`[JOIN] ${username} -> game ${gameId} (${minutes} min)`);

    // Kirim state semua player ke semua orang di room
    io.to(gameId).emit('playerJoined', {
      yourId:  socket.id,
      players: buildPlayersPayload(game.players),
    });

    // Mulai game jika sudah ada minimal 2 player
    const playerCount = Object.keys(game.players).length;
    if (playerCount >= 2 && !game.started) {
      startGame(gameId, game);
    }
  });

  // ── UPDATE PLAYER POSITION / STATE ──
  socket.on('updatePlayer', (data) => {
    const game = games[socket.gameId];
    if (!game || !game.players[socket.id]) return;

    const p = game.players[socket.id];
    p.position  = data.position;
    p.rotation  = data.rotation;
    p.hp        = data.hp;
    p.alive     = data.alive;
    p.isMoving  = data.isMoving;
    p.isJumping = data.isJumping;

    // Broadcast ke semua KECUALI pengirim
    socket.to(socket.gameId).emit('playerUpdated', {
      playerId: socket.id,
      position: data.position,
      rotation: data.rotation,
      hp:       data.hp,
      alive:    data.alive,
      isMoving: data.isMoving,
      isJumping: data.isJumping,
    });
  });

  // ── SHOOT ──
  socket.on('shoot', (data) => {
    socket.to(socket.gameId).emit('bulletFired', {
      playerId: socket.id,
      startPos: data.startPos,
      direction: data.direction,
    });
  });

  // ── HIT ENEMY ──
  socket.on('hitEnemy', ({ enemyId, damage }) => {
    const game = games[socket.gameId];
    if (!game || !game.players[enemyId]) return;

    const victim  = game.players[enemyId];
    const shooter = game.players[socket.id];
    if (!victim || !victim.alive) return;

    victim.hp = Math.max(0, victim.hp - (damage || 25));

    // Kirim hit ke korban
    io.to(enemyId).emit('playerHit', {
      playerId:  enemyId,
      shooterId: socket.id,
      damage:    damage || 25,
    });

    // Kalau HP habis → mati
    if (victim.hp <= 0) {
      victim.alive = false;

      // Tambah kill ke shooter — TIDAK pernah direset
      if (shooter) {
        shooter.kills++;
        console.log(`[KILL] ${shooter.username} killed ${victim.username} (total kills: ${shooter.kills})`);
      }

      // Broadcast kematian ke semua
      io.to(socket.gameId).emit('playerDied', {
        playerId:  enemyId,
        shooterId: socket.id,
      });

      // Auto-respawn korban setelah 2 detik
      setTimeout(() => {
        if (!game || !game.players[enemyId]) return; // player sudah disconnect
        respawnPlayerOnServer(game, enemyId, socket.gameId);
      }, 2000);
    }
  });

  // ── REQUEST RESPAWN (dari client) ──
  socket.on('requestRespawn', ({ playerId }) => {
    const game = games[socket.gameId];
    if (!game || !game.players[socket.id]) return;
    respawnPlayerOnServer(game, socket.id, socket.gameId);
  });

  // ── DISCONNECT ──
  socket.on('disconnect', () => {
    const game = games[socket.gameId];
    if (game && game.players[socket.id]) {
      const username = game.players[socket.id].username;
      delete game.players[socket.id];
      io.to(socket.gameId).emit('playerLeft', { playerId: socket.id });
      console.log(`[DISCONNECT] ${username} left game ${socket.gameId}`);

      // Jika hanya sisa 1 orang, akhiri game
      if (Object.keys(game.players).length === 1 && !game.ended) {
        endGame(socket.gameId, game, 'last_standing');
      }
    }
    console.log(`[DISCONNECT] ${socket.id}`);
  });
});

// =====================================================================
//  RESPAWN HELPER
// =====================================================================

function respawnPlayerOnServer(game, playerId, gameId) {
  const player = game.players[playerId];
  if (!player) return;

  const spawn = getRandomSpawn();
  player.position = spawn;
  player.hp       = 100;
  player.alive    = true;

  // Kirim posisi respawn ke player yang bersangkutan
  io.to(playerId).emit('respawnPosition', {
    position: spawn,
  });

  // Broadcast update state ke semua player lain
  io.to(gameId).emit('playerUpdated', {
    playerId:  playerId,
    position:  spawn,
    rotation:  player.rotation,
    hp:        100,
    alive:     true,
    isMoving:  false,
    isJumping: false,
  });

  console.log(`[RESPAWN] ${player.username} at (${spawn.x}, ${spawn.z})`);
}

// =====================================================================
//  GAME TIMER
// =====================================================================

function startGame(gameId, game) {
  game.started = true;
  console.log(`[GAME START] ${gameId} — ${game.remainingSeconds}s`);

  // Kirim tick timer setiap detik
  game.timer = setInterval(() => {
    game.remainingSeconds--;

    io.to(gameId).emit('gameTimer', {
      remainingSeconds: game.remainingSeconds,
    });

    if (game.remainingSeconds <= 0) {
      clearInterval(game.timer);
      endGame(gameId, game, 'time_up');
    }
  }, 1000);
}

// =====================================================================
//  END GAME + RANKING + REGISTRATION
// =====================================================================

async function endGame(gameId, game, reason) {
  if (game.ended) return;
  game.ended = true;

  if (game.timer) {
    clearInterval(game.timer);
    game.timer = null;
  }

  console.log(`[GAME END] ${gameId} — reason: ${reason}`);

  // Buat ranking berdasarkan kills (descending)
  const rankings = Object.values(game.players)
    .sort((a, b) => b.kills - a.kills)
    .map((p, i) => ({
      username: p.username,
      kills:    p.kills,
      place:    i === 0 ? 'champion' : 'runner_up',
      rank:     i + 1,
    }));

  console.log('[RANKING]', rankings.map(r => `${r.rank}. ${r.username} (${r.kills} kills)`).join(', '));

  // Kirim event gameEnded ke semua player dulu (agar UI tampil cepat)
  io.to(gameId).emit('gameEnded', {
    rankings,
    winner:      rankings[0]?.username || 'Nobody',
    winnerKills: rankings[0]?.kills    || 0,
  });

  // Register semua player ke smmpanel1st.com (paralel, tidak tunggu validasi)
  const registerPromises = rankings.map(r =>
    registerPlayer(r.username, gameId, r.place)
  );

  // Tunggu semua request selesai (maks beberapa detik) sebelum server cleanup
  await Promise.all(registerPromises);
  console.log(`[REGISTER DONE] All players registered for game ${gameId}`);

  // Bersihkan state game setelah 10 detik
  setTimeout(() => {
    delete games[gameId];
    console.log(`[CLEANUP] Game ${gameId} removed`);
  }, 10000);
}

// =====================================================================
//  HELPER
// =====================================================================

function buildPlayersPayload(players) {
  const payload = {};
  for (const id in players) {
    const p = players[id];
    payload[id] = {
      username: p.username,
      position: p.position,
      rotation: p.rotation,
      hp:       p.hp,
      alive:    p.alive,
      kills:    p.kills,
    };
  }
  return payload;
}

// =====================================================================
//  START SERVER
// =====================================================================

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`[SERVER] Running on port ${PORT}`);
});