// server.js
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");
const fs = require("fs");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const LEADERBOARD_FILE = path.join(__dirname, "leaderboard.json");
const HISTORY_FILE = path.join(__dirname, "history.json");

// --- تحميل/حفظ Leaderboard ---
function loadLeaderboard() {
  try {
    if (fs.existsSync(LEADERBOARD_FILE)) {
      const data = fs.readFileSync(LEADERBOARD_FILE, "utf8");
      return JSON.parse(data);
    }
  } catch (err) {
    console.error("❌ Error reading leaderboard file:", err);
  }
  return [];
}
function saveLeaderboard() {
  try {
    fs.writeFileSync(LEADERBOARD_FILE, JSON.stringify(leaderboard, null, 2));
  } catch (err) {
    console.error("❌ Error writing leaderboard file:", err);
  }
}

// --- تحميل/حفظ History ---
function loadHistory() {
  try {
    if (fs.existsSync(HISTORY_FILE)) {
      return JSON.parse(fs.readFileSync(HISTORY_FILE, "utf8"));
    }
  } catch (err) {
    console.error("❌ Error reading history:", err);
  }
  return [];
}
function saveHistory() {
  try {
    fs.writeFileSync(HISTORY_FILE, JSON.stringify(history, null, 2));
  } catch (err) {
    console.error("❌ Error writing history file:", err);
  }
}

// 🏆 بيانات
let rooms = {};
let leaderboard = loadLeaderboard();
let history = loadHistory();

app.use(express.static(path.join(__dirname)));
app.use(express.urlencoded({ extended: true }));

// --- Socket.IO ---
io.on("connection", (socket) => {
  console.log("🔌 New client connected:", socket.id);

  // انضمام لاعب
  socket.on("joinRoom", ({ roomId, playerName, maxPlayers }) => {
    if (!rooms[roomId]) {
      rooms[roomId] = {
        players: {},
        playersOrder: [],
        turnIndex: 0,
        turn: null,
        maxPlayers: maxPlayers || 2,
        scores: {},
        currentQuestion: null,
        currentChoices: null,
      };
    }

    const room = rooms[roomId];
    if (Object.keys(room.players).length >= room.maxPlayers) {
      socket.emit("roomFull");
      return;
    }

    const role = String.fromCharCode(65 + Object.keys(room.players).length);
    room.players[role] = { name: playerName, id: socket.id };
    room.playersOrder.push(role);
    room.scores[role] = 0;

    if (room.turn === null) room.turn = role;

    socket.join(roomId);
    socket.emit("playerRole", { role, playerName });
    io.to(roomId).emit("playersUpdate", {
      players: Object.entries(room.players).map(([role, p]) => ({
        role,
        name: p.name,
      })),
    });

    console.log(`👤 ${playerName} joined room ${roomId} as ${role}`);
  });

  // بدء اللعبة
  socket.on("gameStart", (state) => {
    const roomId = state.roomId;
    const room = rooms[roomId];
    if (!room) return;

    room.playersOrder = state.playersOrder;
    room.turnIndex = 0;
    room.turn = room.playersOrder[0];
    room.scores = {};
    room.playersOrder.forEach((r) => (room.scores[r] = 0));

    room.currentQuestion = state.currentQuestion;
    room.currentChoices = state.currentChoices;

    io.to(roomId).emit("gameStart", state);
  });

  // أحداث اللعبة
  socket.on("gameEvent", ({ roomId, event }) => {
    const room = rooms[roomId];
    if (!room) return;

    const senderRole = Object.keys(room.players).find(
      (r) => room.players[r].id === socket.id
    );

    if (["answer", "timeout", "lifeline", "next"].includes(event.type)) {
      if (senderRole !== room.turn) return;
    }

    // تحقق من الإجابة
    if (event.type === "answer") {
      let isCorrect = false;
      if (
        room.currentChoices &&
        Array.isArray(room.currentChoices) &&
        typeof event.idx === "number"
      ) {
        const chosen = room.currentChoices[event.idx];
        if (chosen && chosen.isCorrect) isCorrect = true;
      }
      if (isCorrect) {
        room.scores[room.turn] = (room.scores[room.turn] || 0) + 10;
      }
      event.correct = isCorrect;
      event.scores = room.scores;
    }

    // حفظ النتائج عند انتهاء اللعبة
    if (event.type === "gameOver") {
      const now = new Date();

      // 🆕 أضف سجل جديد للتاريخ
      const gameRecord = {
        id: history.length + 1,
        players: Object.entries(event.scores).map(([role, score]) => ({
          name: room.players[role]?.name || role,
          score,
        })),
        winner: event.winner,
        date: now.toISOString(),
      };
      history.push(gameRecord);
      saveHistory();

      // 🏆 تحديث leaderboard (أفضل نتيجة لكل لاعب)
      Object.entries(event.scores).forEach(([role, score]) => {
        const playerName = room.players[role]?.name || role;
        const existing = leaderboard.find((e) => e.name === playerName);
        if (!existing || score > existing.score) {
          if (existing) {
            existing.score = score;
            existing.date = now.toISOString();
          } else {
            leaderboard.push({
              name: playerName,
              score,
              date: now.toISOString(),
            });
          }
        }
      });

      saveLeaderboard();
      io.emit("leaderboardUpdate", leaderboard);
    }

    // تبديل الدور عند next
    if (event.type === "next") {
      room.turnIndex = (room.turnIndex + 1) % room.playersOrder.length;
      room.turn = room.playersOrder[room.turnIndex];
      event.nextTurn = room.turn;
      room.currentQuestion = event.nextQuestion;
      room.currentChoices = event.nextChoices;
    }

    io.to(roomId).emit("gameEvent", event);
  });

  // قطع الاتصال
  socket.on("disconnect", () => {
    console.log("❌ Client disconnected:", socket.id);

    for (const [roomId, room] of Object.entries(rooms)) {
      const role = Object.keys(room.players).find(
        (r) => room.players[r].id === socket.id
      );
      if (role) {
        console.log(`👋 Player ${role} left room ${roomId}`);
        delete room.players[role];
        delete room.scores[role];
        room.playersOrder = room.playersOrder.filter((r) => r !== role);

        io.to(roomId).emit("playersUpdate", {
          players: Object.entries(room.players).map(([role, p]) => ({
            role,
            name: p.name,
          })),
        });

        if (room.playersOrder.length === 0) {
          delete rooms[roomId];
        }
        break;
      }
    }
  });
});

// --- صفحة Leaderboard ---
app.get("/leaderboard", (req, res) => {
  const rows = leaderboard
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
    .map(
      (e, i) => `
        <tr>
          <td>${i + 1}</td>
          <td>${e.name}</td>
          <td><strong>${e.score}</strong></td>
          <td>${new Date(e.date).toLocaleDateString()} ${new Date(
        e.date
      ).toLocaleTimeString()}</td>
        </tr>`
    )
    .join("");

  res.send(`
    <!doctype html>
    <html lang="en">
    <head>
      <meta charset="utf-8"/>
      <title>Leaderboard</title>
      <style>
        body { font-family: Arial, sans-serif; background:#f9fafb; padding:20px; }
        h1 { color:#2563eb; text-align:center; margin-bottom:20px; }
        table {
          width:100%; max-width:700px; margin:0 auto;
          border-collapse: collapse; background:white;
          box-shadow:0 2px 8px rgba(0,0,0,0.1);
          border-radius:8px; overflow:hidden;
        }
        th, td { padding:12px; text-align:center; border-bottom:1px solid #ddd; }
        th { background:#2563eb; color:white; text-transform:uppercase; font-size:14px; }
        tr:hover { background:#f1f5f9; }
        .actions { display:flex; justify-content:center; gap:10px; margin-top:20px; }
        .btn { padding:10px 16px; border:none; border-radius:6px; font-weight:bold; cursor:pointer; text-decoration:none; display:inline-block; }
        .btn-back { background:#2563eb; color:white; }
        .btn-back:hover { background:#1e40af; }
        .btn-reset { background:#e53e3e; color:white; }
        .btn-reset:hover { background:#b91c1c; }
      </style>
    </head>
    <body>
      <h1>🏆 Top 10 Leaderboard</h1>
      <table>
        <tr><th>#</th><th>Player</th><th>Score</th><th>Date</th></tr>
        ${rows || "<tr><td colspan='4'>No scores yet</td></tr>"}
      </table>
      <div class="actions">
        <a href="/" class="btn btn-back">⬅ Back to Game</a>
        <form method="POST" action="/leaderboard/reset" style="margin:0;">
          <button type="submit" class="btn btn-reset">♻ Reset Leaderboard</button>
        </form>
      </div>
    </body>
    </html>
  `);
});

// --- صفحة Game History ---
app.get("/history", (req, res) => {
  const rows = history
    .slice()
    .reverse()
    .map(
      (g) => `
      <tr>
        <td>Game #${g.id}</td>
        <td>${g.players
          .map((p) => `${p.name}: <strong>${p.score}</strong>`)
          .join("<br/>")}</td>
        <td style="color:green;font-weight:bold">${g.winner}</td>
        <td>${new Date(g.date).toLocaleDateString()} ${new Date(
        g.date
      ).toLocaleTimeString()}</td>
      </tr>`
    )
    .join("");

  res.send(`
    <!doctype html>
    <html lang="en">
    <head>
      <meta charset="utf-8"/>
      <title>Game History</title>
      <style>
        body { font-family: Arial, sans-serif; background:#f9fafb; padding:20px; }
        h1 { color:#2563eb; text-align:center; margin-bottom:20px; }
        table {
          width:100%; max-width:800px; margin:0 auto;
          border-collapse: collapse; background:white;
          box-shadow:0 2px 8px rgba(0,0,0,0.1);
          border-radius:8px; overflow:hidden;
        }
        th, td { padding:12px; text-align:center; border-bottom:1px solid #ddd; }
        th { background:#2563eb; color:white; text-transform:uppercase; font-size:14px; }
        tr:hover { background:#f1f5f9; }
        .actions { display:flex; justify-content:center; gap:10px; margin-top:20px; }
        .btn { padding:10px 16px; border:none; border-radius:6px; font-weight:bold; cursor:pointer; text-decoration:none; display:inline-block; }
        .btn-back { background:#2563eb; color:white; }
        .btn-back:hover { background:#1e40af; }
        .btn-reset { background:#e53e3e; color:white; }
        .btn-reset:hover { background:#b91c1c; }
      </style>
    </head>
    <body>
      <h1>📜 Game History</h1>
      <table>
        <tr><th>Game</th><th>Players & Scores</th><th>Winner</th><th>Date</th></tr>
        ${rows || "<tr><td colspan='4'>No games yet</td></tr>"}
      </table>
      <div class="actions">
        <a href="/" class="btn btn-back">⬅ Back to Game</a>
        <form method="POST" action="/history/reset" style="margin:0;">
          <button type="submit" class="btn btn-reset">♻ Reset History</button>
        </form>
      </div>
    </body>
    </html>
  `);
});

// Reset Leaderboard
app.post("/leaderboard/reset", (req, res) => {
  leaderboard = [];
  saveLeaderboard();
  io.emit("leaderboardUpdate", leaderboard);
  res.redirect("/leaderboard");
});

// Reset History
app.post("/history/reset", (req, res) => {
  history = [];
  saveHistory();
  res.redirect("/history");
});

server.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
});
