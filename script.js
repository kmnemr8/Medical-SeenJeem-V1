/* script.js
   Multiplayer & Single Player Q&A game
   - Server switches turn ONLY on "next"
   - Lifelines fixed & gated by current-turn player
   - Auto pass to next after delay if current player doesn't press
*/

const socket = io();
let roomId = null;
let playerName = null;
let myRole = null;
let isMaster = false;
let isSinglePlayer = false;

// ---------- refs ----------
const modeSelectEl = document.getElementById("modeSelect");
const singleBtn = document.getElementById("singleBtn");
const multiBtn = document.getElementById("multiBtn");

const setupEl = document.getElementById("setup");
const gameEl = document.getElementById("game");
const gameOverEl = document.getElementById("gameOver");
const roomSetupEl = document.getElementById("roomSetup");
const joinRoomBtn = document.getElementById("joinRoomBtn");
const playerNameInput = document.getElementById("playerNameInput");
const roomIdInput = document.getElementById("roomIdInput");
const maxPlayersInput = document.getElementById("maxPlayersInput");
const roleInfo = document.getElementById("roleInfo");

const startBtn = document.getElementById("startBtn");
const restartBtn = document.getElementById("restartBtn");
const rematchBtn = document.getElementById("rematchBtn");
const questionBankSelect = document.getElementById("questionBank");
const customBankInput = document.getElementById("customBank");
const difficultySelect = document.getElementById("difficulty");
const timeLimitInput = document.getElementById("timeLimit");
const numQuestionsInput = document.getElementById("numQuestions");
const showExplanationInput = document.getElementById("showExplanation");
const themeBtn = document.getElementById("themeBtn");
const muteBtn = document.getElementById("muteBtn");

const teamANameEl = document.getElementById("teamAName");
const teamBNameEl = document.getElementById("teamBName");
const scoreAEl = document.getElementById("scoreA");
const scoreBEl = document.getElementById("scoreB");
const lifelinesAEl = document.getElementById("lifelinesA");
const lifelinesBEl = document.getElementById("lifelinesB");

const turnLabel = document.getElementById("turnLabel");
const progressEl = document.getElementById("progress");
const timerEl = document.getElementById("timer");
const qCategoryEl = document.getElementById("qCategory");
const qDifficultyEl = document.getElementById("qDifficulty");
const questionTextEl = document.getElementById("questionText");
const choicesEl = document.getElementById("choices");
const feedbackEl = document.getElementById("feedback");
const nextBtn = document.getElementById("nextBtn");
const use50Btn = document.getElementById("use50");
const usePassBtn = document.getElementById("usePass");
const useConsultBtn = document.getElementById("useConsult");
const finalText = document.getElementById("finalText");

// ⭐ لوحة اللاعبين
const playersListEl = document.getElementById("playersList");
const playersPanelEl = document.getElementById("playersPanel");

// الأصوات
const soundCorrect = document.getElementById("soundCorrect");
const soundWrong = document.getElementById("soundWrong");
const soundTimeout = document.getElementById("soundTimeout");
const soundLifeline = document.getElementById("soundLifeline");
const bgMusic = document.getElementById("bgMusic");

// ---------- state ----------
let allQuestions = [];
let gamePool = [];
let currentIndex = 0;
let currentQuestion = null;
let currentChoices = [];
let timeLimit = 30;
let timer = null;
let timeLeft = 0;
let players = {};
let scores = {};
let lifelines = {};
let isMuted = false;
let showExplanation = true;

// الدور
let playersOrder = [];
let turnIndex = 0;
let turn = null;

let lastInitState = null;

// Auto next delay
let autoNextTimer = null;
const autoNextDelay = 10000; // 10 ثواني (قابلة للتعديل)

// ---------- helpers ----------
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}
function uniqueQuestions(questions) {
  const seen = new Set();
  return questions.filter((q) => {
    if (seen.has(q.question)) return false;
    seen.add(q.question);
    return true;
  });
}

// ---------- لوحة اللاعبين ----------
function updatePlayersPanel() {
  playersListEl.innerHTML = "";
  Object.keys(players).forEach(role => {
    let icon = "";
    if (role === "A") icon += "👑 ";
    if (role === turn) icon += "🎮 ";

    // ✨ الاسم + النقاط جنب بعض
    const score = scores[role] ?? 0;
    const li = document.createElement("li");
    li.textContent = `${icon}${players[role]} (${score})`;

    if (role === "A") li.classList.add("player-a");
    else if (role === "B") li.classList.add("player-b");
    else li.classList.add("player-other");

    if (role === turn) li.classList.add("active-turn");

    playersListEl.appendChild(li);
  });
  playersPanelEl?.classList?.remove("hidden");
}


function updateLifelineButtons() {
  use50Btn.disabled = !(myRole === turn && lifelines[turn]?.fifty);
  usePassBtn.disabled = !(myRole === turn && lifelines[turn]?.pass);
  useConsultBtn.disabled = !(myRole === turn && lifelines[turn]?.consult);
}

function lockQuestionUI() {
  choicesEl.querySelectorAll("button").forEach((b) => b.classList.add("disabled"));
  use50Btn.disabled = true;
  usePassBtn.disabled = true;
  useConsultBtn.disabled = true;
    if (isSinglePlayer) {
    // في الفردي: أظهر زر Next بس من غير autoNext
    nextBtn.classList.remove("hidden");
    clearTimeout(autoNextTimer);
  } else if (myRole === turn) {
    nextBtn.classList.remove("hidden");
    enableAutoNext();
  }

}

function enableAutoNext() {
  clearTimeout(autoNextTimer);
  // ❌ ما نستخدمش autoNext في الفردي
  if (!isSinglePlayer && myRole === turn) {
    autoNextTimer = setTimeout(() => {
      nextQuestion();
    }, autoNextDelay);
  }
}


// ...
// (⚠️ بقية الكود كما في ملفك السابق تمامًا — نفس الأحداث، السوكيت، عرض الأسئلة، lifelines، الخ)
// مع تعديل زر "التالي" ليوقف المؤقت عند الضغط.

// ⭐ زر "التالي"
nextBtn.addEventListener("click", () => {
  if (isSinglePlayer || myRole === turn) {
    clearTimeout(autoNextTimer);
    nextQuestion();
  }
});

// ...
// (⚠️ باقي الكود لم يتغير — تحميل الأسئلة، الثيم، كتم الصوت، الخ)

// ---------- اختيار الوضع ----------
const modeSelectElExists = !!modeSelectEl;
if (modeSelectElExists) {
singleBtn.addEventListener("click", () => {
  isSinglePlayer = true;
  modeSelectEl.classList.add("hidden");
  setupEl.classList.remove("hidden");

  // في الفردي: مفيش turns ولا playersOrder
  players = { A: "You" };
  playersOrder = []; // 🔥 فضية
  myRole = "A";
  isMaster = true;
  scores = { A: 0 };
  lifelines = { A: { fifty: true, pass: true, consult: true } };
  turn = null; // 🔥 ملهاش لازمة في الفردي

  updatePlayersPanel();
});


  multiBtn.addEventListener("click", () => {
    isSinglePlayer = false;
    modeSelectEl.classList.add("hidden");
    roomSetupEl.classList.remove("hidden");
  });
}

// ---------- socket ----------
joinRoomBtn.addEventListener("click", () => {
  roomId = roomIdInput.value.trim();
  playerName = playerNameInput.value.trim();
  const maxPlayers = parseInt(maxPlayersInput?.value || "2", 10);
  if (!roomId || !playerName) {
    alert("رجاءً اكتب اسمك ومعرّف الغرفة أولاً.");
    return;
  }
  socket.emit("joinRoom", { roomId, playerName, maxPlayers });
});

socket.on("roomFull", () => {
  alert("هذه الغرفة ممتلئة.");
});

socket.on("playerRole", ({ role, playerName: name }) => {
  myRole = role;
  isMaster = role === "A";
  players[role] = name;
  scores[role] = 0;
  lifelines[role] = { fifty: true, pass: true, consult: true };
  roleInfo.textContent = `✅ أنت ${name} (${role})`;
  if (!isMaster) startBtn.disabled = true;
  setupEl.classList.remove("hidden");
  roomSetupEl.classList.add("hidden");
  updatePlayersPanel();
});

socket.on("playersUpdate", ({ players: list }) => {
  players = {};
  list.forEach((p) => {
    players[p.role] = p.name;
    if (!(p.role in scores)) scores[p.role] = 0;
    if (!(p.role in lifelines)) {
      lifelines[p.role] = { fifty: true, pass: true, consult: true };
    }
  });

  playersOrder = list.map(p => p.role);
  if (!turn) {
    turn = playersOrder[0];
    turnIndex = 0;
  }

  updatePlayersPanel();
  updateScoreboard();
});

socket.on("gameStart", (state) => {
  if (isSinglePlayer) return;
  applyGameState(state);
  setupEl.classList.add("hidden");
  gameOverEl.classList.add("hidden");
  gameEl.classList.remove("hidden");
  renderQuestion();
  startTimer();
});

socket.on("gameEvent", (event) => {
  if (isSinglePlayer) return;
  handleRemoteEvent(event);
});

// ---------- حالة اللعبة ----------
function buildInitialState(numQuestions, difficulty) {
  let pool = uniqueQuestions(allQuestions.slice());
  if (difficulty && difficulty !== "mixed") {
    pool = pool.filter((q) => q.difficulty === difficulty);
  }
  if (pool.length < numQuestions) numQuestions = pool.length;
  pool = shuffle(pool).slice(0, numQuestions);

  return {
  gamePool: pool,
  currentIndex: 0,
  currentQuestion: pool[0],
  currentChoices: mapAndShuffleChoices(pool[0]),
  scores,
  lifelines,
  players,
  playersOrder,
  turn: isSinglePlayer ? null : playersOrder[0],
  turnIndex: isSinglePlayer ? null : 0,
  timeLimit,
  roomId,
  showExplanation,
};

}

function mapAndShuffleChoices(q) {
  return shuffle(
    q.choices.map((c, i) => ({
      text: c,
      isCorrect: i === q.answerIndex,
      origIndex: i,
    }))
  );
}

function applyGameState(state) {
  gamePool = state.gamePool;
  currentIndex = state.currentIndex;
  currentQuestion = state.currentQuestion;
  currentChoices = state.currentChoices;
  scores = state.scores;
  lifelines = state.lifelines;
  players = state.players;
  playersOrder = state.playersOrder;
  turn = state.turn;
  turnIndex = state.turnIndex;
  timeLimit = state.timeLimit;
  showExplanation = state.showExplanation ?? true;
  updatePlayersPanel();
}

// ---------- المؤقت ----------
function startTimer() {
  clearInterval(timer);
  if (timeLimit <= 0) {
    timerEl.textContent = "";
    timerEl.style.setProperty("--duration", "0s");
    return;
  }
  timeLeft = timeLimit;
  timerEl.textContent = `⏱ ${timeLeft}s`;

  timerEl.style.setProperty("--duration", `${timeLimit}s`);
  timerEl.classList.remove("anim");
  void timerEl.offsetWidth;
  timerEl.classList.add("anim");

  timer = setInterval(() => {
    timeLeft--;
    timerEl.textContent = `⏱ ${timeLeft}s`;
    if (timeLeft <= 0) {
      clearInterval(timer);
      // ⛔ أرسل "timeout" فقط من جهاز صاحب الدور
      if (isSinglePlayer || myRole === turn) {
        const event = { type: "timeout" };
        handleRemoteEvent(event);
        if (!isSinglePlayer) socket.emit("gameEvent", { roomId, event });
      }
    }
  }, 1000);
}

// ---------- الواجهة ----------
function updateScoreboard() {
  // خلي الاسم + النقاط في نفس السطر
  teamANameEl.textContent = players.A ? `${players.A} (${scores.A ?? 0})` : "";
  teamBNameEl.textContent = players.B ? `${players.B} (${scores.B ?? 0})` : "";

  // أخفي خانة الـ turn في الملتي بلاير
  if (isSinglePlayer) {
    turnLabel.textContent = "Single Player Mode";
  } else {
    turnLabel.textContent = ""; // 🔥 مفيش Turn يتعرض
  }

  progressEl.textContent = `Q ${currentIndex + 1} / ${gamePool.length}`;

  lifelinesAEl.textContent =
    `50:50 ${lifelines.A?.fifty ? "●" : "✕"} · Pass ${lifelines.A?.pass ? "●" : "✕"} · Consult ${lifelines.A?.consult ? "●" : "✕"}`;

  if (lifelines.B) {
    lifelinesBEl.textContent =
      `50:50 ${lifelines.B.fifty ? "●" : "✕"} · Pass ${lifelines.B.pass ? "●" : "✕"} · Consult ${lifelines.B.consult ? "●" : "✕"}`;
  }
}


// ---------- عرض السؤال ----------
function renderQuestion() {
  if (!currentQuestion) {
    if (isMaster && !isSinglePlayer) {
      socket.emit("gameEvent", {
        roomId,
        event: { type: "gameOver", scores, winner: calcWinner() }
      });
    } else if (isSinglePlayer) {
      showGameOver(calcWinner());
    }
    return;
  }

  updateScoreboard();
  updatePlayersPanel();

  qCategoryEl.textContent = currentQuestion.category || "";
  qDifficultyEl.textContent = currentQuestion.difficulty?.toUpperCase() || "";
  questionTextEl.textContent = currentQuestion.question || "—";
  choicesEl.innerHTML = "";
  feedbackEl.textContent = "";
  nextBtn.classList.add("hidden");

  currentChoices.forEach((c, idx) => {
    const btn = document.createElement("button");
    btn.className = "choice-btn";
    btn.innerText = c.text;
    btn.dataset.idx = idx;
    btn.disabled = !isSinglePlayer && myRole !== turn; // الإجابة فقط لصاحب الدور
    btn.addEventListener("click", () => onChoiceClick(idx));
    choicesEl.appendChild(btn);
  });

  updateLifelineButtons();
  startTimer();
}
function calcWinner() {
  let winner = "Draw";
  const maxScore = Math.max(...Object.values(scores));
  const winners = Object.keys(scores).filter(r => scores[r] === maxScore);
  if (winners.length === 1) winner = players[winners[0]];
  return winner;
}

function showGameOver(winner) {
  gameEl.classList.add("hidden");
  gameOverEl.classList.remove("hidden");

  if (isSinglePlayer) {
    const totalQs = gamePool.length;
    const correctCount = (scores.A || 0) / 10;
    const percent = Math.round((correctCount / totalQs) * 100);
    finalText.textContent = `✅ Training Finished!\nScore: ${correctCount}/${totalQs} (${percent}%)`;
  } else {
    finalText.textContent = `${Object.values(players).join(" · ")} | Winner: ${winner}`;
  }
}




// ---------- الأحداث ----------
function onChoiceClick(idx) {
  if (!isSinglePlayer && myRole !== turn) return;

  if (isSinglePlayer) {
    clearInterval(timer);
    const chosen = currentChoices[idx];
    const isCorrect = chosen.isCorrect;

    // تلوين الإجابة
    const buttons = choicesEl.querySelectorAll("button");
    buttons.forEach((b) => b.classList.add("disabled"));
    buttons.forEach((b) => {
      const i = Number(b.dataset.idx);
      if (currentChoices[i].isCorrect) b.classList.add("correct");
      if (i === idx && !currentChoices[i].isCorrect) b.classList.add("wrong");
    });

    // النقاط
    if (isCorrect) {
      scores.A = (scores.A || 0) + 10;
      feedbackEl.style.color = "green";
      feedbackEl.textContent = "✅ Correct!";
      if (!isMuted) soundCorrect?.play().catch(() => {});
    } else {
      feedbackEl.style.color = "red";
      feedbackEl.textContent = "❌ Wrong!";
      if (!isMuted) soundWrong?.play().catch(() => {});
    }

    if (showExplanation && currentQuestion.explanation) {
      const exp = document.createElement("div");
      exp.className = "explanation";
      exp.textContent = "💡 " + currentQuestion.explanation;
      feedbackEl.appendChild(exp);
    }

    lockQuestionUI();
    updateScoreboard();
    updatePlayersPanel(); // ✨ تحديث فوراً
    return;
  }

  // multiplayer زي ما هو
  const event = { type: "answer", idx, by: turn };
  handleRemoteEvent(event);
  socket.emit("gameEvent", { roomId, event });
}




function nextQuestion() {
  const nextIndex = currentIndex + 1;

  // لو خلصت كل الأسئلة
  if (nextIndex >= gamePool.length) {
    if (isSinglePlayer) {
      showGameOver(calcWinner());
    } else {
      const event = { type: "gameOver", scores, winner: calcWinner() };
      socket.emit("gameEvent", { roomId, event });
    }
    return;
  }

if (isSinglePlayer) {
  // ❌ ما نستعملش handleRemoteEvent خالص في الفردي
  currentIndex = nextIndex;
  currentQuestion = gamePool[nextIndex];
  currentChoices = mapAndShuffleChoices(currentQuestion);
  renderQuestion();
} else {
  const nextQuestion = gamePool[nextIndex];
  const nextChoices = mapAndShuffleChoices(nextQuestion);
  const event = { type: "next", nextIndex, nextQuestion, nextChoices };
  handleRemoteEvent(event);
  socket.emit("gameEvent", { roomId, event });
}

}




function handleLifeline(type) {
  const event = { type: "lifeline", lifeline: type, player: turn };
  handleRemoteEvent(event);
  if (!isSinglePlayer) socket.emit("gameEvent", { roomId, event });
}


function handleRemoteEvent(event) {
  if (event.type === "answer") {
    clearInterval(timer);
    const idx = event.idx;
    const chosen = currentChoices[idx];
    const buttons = choicesEl.querySelectorAll("button");
    buttons.forEach((b) => b.classList.add("disabled"));

    // تلوين الإجابة الصحيحة والخاطئة
    buttons.forEach((b) => {
      const i = Number(b.dataset.idx);
      if (currentChoices[i].isCorrect) b.classList.add("correct");
      if (i === idx && !currentChoices[i].isCorrect) b.classList.add("wrong");
    });

    if (event.correct) {
      if (!isMuted) soundCorrect?.play().catch(() => {});
      feedbackEl.style.color = "green";
      feedbackEl.textContent = "✅ Correct!";
    } else {
      if (!isMuted) soundWrong?.play().catch(() => {});
      feedbackEl.style.color = "red";
      feedbackEl.textContent = "❌ Wrong!";
    }

    // ✨ استخدم النقاط القادمة من السيرفر
    if (event.scores) {
      scores = event.scores;
    }

    if (showExplanation && currentQuestion.explanation) {
      const exp = document.createElement("div");
      exp.className = "explanation";
      exp.textContent = "💡 " + currentQuestion.explanation;
      feedbackEl.appendChild(exp);
    }

    lockQuestionUI();
    updateScoreboard();
    updatePlayersPanel(); // ✨ تحديث قائمة اللاعبين مباشرة
  }

  if (event.type === "timeout") {
    clearInterval(timer);
    feedbackEl.textContent = "⏰ Time's up!";
    if (!isMuted) soundTimeout?.play().catch(() => {});
    lockQuestionUI();
    updateScoreboard();
  }
if (event.type === "next") {
  if (isSinglePlayer) {
    // تجاهل أي next جاي من handleRemoteEvent في وضع الفردي
    
    return;
  }

  if (event.nextTurn) {
    turn = event.nextTurn;
  }

  currentIndex = event.nextIndex;
  currentQuestion = event.nextQuestion;
  currentChoices = event.nextChoices;

  updatePlayersPanel();
  updateScoreboard();
  renderQuestion();
}



  if (event.type === "lifeline") {
    if (event.player !== turn) return;

    if (!lifelines[event.player]) lifelines[event.player] = { fifty: true, pass: true, consult: true };
    lifelines[event.player][event.lifeline] = false;

    if (!isMuted) soundLifeline?.play().catch(() => {});
    feedbackEl.style.color = "orange";

    if (event.lifeline === "fifty") {
      feedbackEl.textContent = "💡 50:50 used";
      let wrong = currentChoices
        .map((c, i) => (c.isCorrect ? -1 : i))
        .filter((i) => i >= 0);
      wrong = shuffle(wrong).slice(0, 2);
      wrong.forEach((idx) => {
        const b = choicesEl.querySelector(`button[data-idx='${idx}']`);
        if (b) b.style.visibility = "hidden";
      });
      updateLifelineButtons();
    }

    if (event.lifeline === "pass") {
      feedbackEl.textContent = "💡 Passed — press Next to continue";
      clearInterval(timer);
      lockQuestionUI();
    }

    if (event.lifeline === "consult") {
      feedbackEl.textContent = "💡 Consult: narrowed to two";
      const correctIdx = currentChoices.findIndex((c) => c.isCorrect);
      const others = currentChoices.map((_, i) => i).filter((i) => i !== correctIdx);
      const keepOther = shuffle(others)[0];
      const keep = new Set([correctIdx, keepOther]);
      currentChoices.forEach((_, i) => {
        if (!keep.has(i)) {
          const b = choicesEl.querySelector(`button[data-idx='${i}']`);
          if (b) b.style.visibility = "hidden";
        }
      });
      updateLifelineButtons();
    }

    updateScoreboard();
    updatePlayersPanel();
  }
  if (event.type === "gameOver") {
  showGameOver(event.winner);
}

}


// ---------- بدء اللعبة ----------
async function startGame() {
  if (!isMaster && !isSinglePlayer) {
    alert("Only Player A can start the game.");
    return;
  }

  let bankFile = questionBankSelect?.value || "";
  let loaded = null;

  showExplanation = !!(showExplanationInput && showExplanationInput.checked);

  if (customBankInput?.files && customBankInput.files[0]) {
    try {
      const text = await customBankInput.files[0].text();
      loaded = JSON.parse(text);
      bankFile = "custom";
    } catch {
      alert("❌ Invalid JSON file.");
      return;
    }
  } else if (bankFile) {
    loaded = await smartFetchJSON(bankFile);
  } else {
    const bankFiles = [
      "Academic/questions_medicine.json",
      "Academic/questions_misc.json",
      "Academic/questions_obgyn.json",
      "Academic/questions_pediatrics.json",
      "Academic/questions_surgery.json",
      "Academic/questions_physiology.json",
      "Academic/questions_ethics.json",
      "Academic/questions_microbiology.json",
      "Academic/questions_pharmacology.json"
    ];
    let combined = [];
    for (const f of bankFiles) {
      const data = await smartFetchJSON(f);
      if (Array.isArray(data) && data.length) combined = combined.concat(data);
    }
    loaded = combined;
    bankFile = "all";
  }

  if (!Array.isArray(loaded) || loaded.length === 0) {
    console.warn("⚠️ Using fallback sample questions.");
    loaded = [
      {
        question: "What is the normal adult heart rate range?",
        choices: ["30–50 bpm", "60–100 bpm", "110–140 bpm", ">150 bpm"],
        answerIndex: 1,
        explanation: "Normal resting HR is 60–100 bpm.",
        difficulty: "easy"
      }
    ];
  }

  allQuestions = uniqueQuestions(loaded);
  const difficulty = difficultySelect.value;
  timeLimit = clamp(parseInt((timeLimitInput?.value || "30"), 10), 0, 600);
  const numQuestions = clamp(parseInt((numQuestionsInput?.value || "10"), 10), 1, 500);

  const initState = buildInitialState(numQuestions, difficulty);
  initState.bankFile = bankFile;

  if (isSinglePlayer) {
    applyGameState(initState);
    lastInitState = initState;
    setupEl.classList.add("hidden");
    gameOverEl.classList.add("hidden");
    gameEl.classList.remove("hidden");
    renderQuestion();
    if (!isMuted) bgMusic?.play().catch(() => {});
  } else {
    socket.emit("gameStart", initState);
    applyGameState(initState);
    lastInitState = initState;
    setupEl.classList.add("hidden");
    gameOverEl.classList.add("hidden");
    gameEl.classList.remove("hidden");
    renderQuestion();
    if (!isMuted) bgMusic?.play().catch(() => {});
  }
}

// ---------- إعادة/مباراة جديدة ----------
function restart() {
  clearInterval(timer);
  setupEl.classList.remove("hidden");
  gameEl.classList.add("hidden");
  gameOverEl.classList.add("hidden");
  roomSetupEl.classList.add("hidden");
  feedbackEl.textContent = "";
  nextBtn.classList.add("hidden");
  try { bgMusic.pause(); } catch(e){}
}

startBtn.addEventListener("click", startGame);
restartBtn.addEventListener("click", restart);
rematchBtn.addEventListener("click", () => {
  if (!lastInitState) return;
  applyGameState(lastInitState);
  setupEl.classList.add("hidden");
  gameOverEl.classList.add("hidden");
  gameEl.classList.remove("hidden");
  renderQuestion();
});

// ⭐ زر "التالي": الآن لصاحب الدور فقط
nextBtn.addEventListener("click", () => {
  if (isSinglePlayer || myRole === turn) nextQuestion();
});

// المساعدات لصاحب الدور فقط
use50Btn.addEventListener("click", () => {
  if (isSinglePlayer || myRole === turn) handleLifeline("fifty");
});
usePassBtn.addEventListener("click", () => {
  if (isSinglePlayer || myRole === turn) handleLifeline("pass");
});
useConsultBtn.addEventListener("click", () => {
  if (isSinglePlayer || myRole === turn) handleLifeline("consult");
});

// الثيم
themeBtn.addEventListener("click", () => {
  const isDark = document.documentElement.getAttribute("data-theme") === "dark";
  if (isDark) {
    document.documentElement.removeAttribute("data-theme");
    themeBtn.textContent = "🌙 Dark";
  } else {
    document.documentElement.setAttribute("data-theme", "dark");
    themeBtn.textContent = "☀️ Light";
  }
});

// كتم/إلغاء كتم الصوت — يشمل كل الأصوات
muteBtn.addEventListener("click", () => {
  isMuted = !isMuted;

  if (soundCorrect) soundCorrect.muted = isMuted;
  if (soundWrong) soundWrong.muted = isMuted;
  if (soundTimeout) soundTimeout.muted = isMuted;
  if (soundLifeline) soundLifeline.muted = isMuted;
  if (bgMusic) bgMusic.muted = isMuted;

  if (isMuted) {
    try { bgMusic?.pause(); } catch(e){}
    muteBtn.textContent = "🔊 Unmute";
  } else {
    bgMusic?.play().catch(() => {});
    muteBtn.textContent = "🔇 Mute";
  }
});

// تحميل بنك أسئلة مخصص يدويًا
customBankInput.addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const text = await file.text();
  try {
    allQuestions = JSON.parse(text);
    questionBankSelect.value = "";
    alert("✅ Custom questions loaded successfully!");
  } catch {
    alert("❌ Invalid JSON file.");
  }
});

// ---------- fetch helpers ----------
async function smartFetchJSON(path) {
  if (!path) return null;
  const candidates = [ path, "./" + path, "./questions/" + path, path.replace(/^questions\//, "") ];
  for (const p of candidates) {
    try {
      const res = await fetch(p, { cache: "no-store" });
      if (res.ok) return await res.json();
    } catch (_) {}
  }
  return null;
}
