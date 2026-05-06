const serverParam = new URLSearchParams(window.location.search).get("server");
if (serverParam) {
  localStorage.setItem("robotBattleServerUrl", serverParam);
}

const savedServerUrl = localStorage.getItem("robotBattleServerUrl");
const isLocalHost = ["localhost", "127.0.0.1"].includes(window.location.hostname);
const isPrivateNetwork =
  window.location.hostname.startsWith("192.168.") ||
  window.location.hostname.startsWith("10.") ||
  /^172\.(1[6-9]|2\d|3[0-1])\./.test(window.location.hostname);

const SERVER_URL =
  savedServerUrl ||
  (window.location.port === "3000"
    ? window.location.origin
    : isLocalHost || isPrivateNetwork
      ? `${window.location.protocol}//${window.location.hostname}:3000`
      : "https://robot-battle-multiplayer-server-production.up.railway.app");

const socket = io(SERVER_URL, {
  transports: ["websocket", "polling"]
});

const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

const menuScreen = document.getElementById("menuScreen");
const gameUI = document.getElementById("gameUI");
const overlay = document.getElementById("overlay");

const connectionText = document.getElementById("connectionText");
const centerStatus = document.getElementById("centerStatus");
const roomPanel = document.getElementById("roomPanel");
const quickPlayBtn = document.getElementById("quickPlayBtn");
const createRoomBtn = document.getElementById("createRoomBtn");
const joinRoomBtn = document.getElementById("joinRoomBtn");
const roomCodeInput = document.getElementById("roomCodeInput");
const roomStatus = document.getElementById("roomStatus");
const roomCodeText = document.getElementById("roomCodeText");
const currentRoomText = document.getElementById("currentRoomText");

const hpFill1 = document.getElementById("hpFill1");
const hpFill2 = document.getElementById("hpFill2");
const hpText1 = document.getElementById("hpText1");
const hpText2 = document.getElementById("hpText2");
const hudP1Robot = document.getElementById("hudP1Robot");
const hudP2Robot = document.getElementById("hudP2Robot");
const leftHudName = document.getElementById("leftHudName");
const rightHudName = document.getElementById("rightHudName");

const winnerText = document.getElementById("winnerText");
const winnerSubtext = document.getElementById("winnerSubtext");

const restartBtn = document.getElementById("restartBtn");
const backToMenuBtn = document.getElementById("backToMenuBtn");
const playAgainBtn = document.getElementById("playAgainBtn");
const menuBtn = document.getElementById("menuBtn");

const keys = {};
let mySocketId = null;
let currentRoomId = null;
let isSpectator = false;
let gameState = null;
let prevPhase = null;
let lastInputSent = null;
let particles = [];

function setRoomStatus(text) {
  roomStatus.textContent = text;
  connectionText.textContent = text;
}

function setRoomControlsDisabled(disabled) {
  quickPlayBtn.disabled = disabled;
  createRoomBtn.disabled = disabled;
  joinRoomBtn.disabled = disabled;
  roomCodeInput.disabled = disabled;
}

function showRoomCode(roomId) {
  currentRoomId = roomId;
  roomCodeText.textContent = `ROOM ${roomId}`;
  roomCodeText.classList.remove("hidden");
  currentRoomText.textContent = `ROOM ${roomId}`;
  currentRoomText.classList.remove("hidden");

  const url = new URL(window.location.href);
  url.searchParams.set("room", roomId);
  window.history.replaceState({}, "", url);
}

function joinRoomFromInput() {
  const roomId = roomCodeInput.value.trim().toUpperCase();
  if (!roomId) {
    setRoomStatus("Zadej kod room.");
    return;
  }

  setRoomStatus(`Pripojuji se do room ${roomId}...`);
  socket.emit("joinRoom", { roomId });
}

function joinRoomFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const roomId = params.get("room");
  if (!roomId) return;

  roomCodeInput.value = roomId.toUpperCase();
  joinRoomFromInput();
}

function readInput() {
  return {
    left: !!keys.a || !!keys.arrowleft,
    right: !!keys.d || !!keys.arrowright,
    jump: !!keys.w || !!keys.arrowup,
    shoot: !!keys.q || !!keys[" "]
  };
}

function sendInput(force = false) {
  if (!currentRoomId || isSpectator) return;

  const input = readInput();
  if (
    !force &&
    lastInputSent &&
    input.left === lastInputSent.left &&
    input.right === lastInputSent.right &&
    input.jump === lastInputSent.jump &&
    input.shoot === lastInputSent.shoot
  ) {
    return;
  }

  lastInputSent = input;
  socket.emit("input", input);
}

function clearAllKeys() {
  let changed = false;
  for (const key of Object.keys(keys)) {
    if (keys[key]) changed = true;
    keys[key] = false;
  }

  if (changed) sendInput(true);
}

function goToGameScreen() {
  menuScreen.classList.add("hidden");
  gameUI.classList.remove("hidden");
}

function goToMenuScreen() {
  overlay.classList.add("hidden");
  gameUI.classList.add("hidden");
  menuScreen.classList.remove("hidden");
}

function updateHudFromState() {
  if (!gameState) return;

  const p1 = gameState.players.find((p) => p.slot === 1);
  const p2 = gameState.players.find((p) => p.slot === 2);

  leftHudName.textContent = "Hrac 1";
  rightHudName.textContent = "Hrac 2";

  updatePlayerHud(p1, hpFill1, hpText1, hudP1Robot);
  updatePlayerHud(p2, hpFill2, hpText2, hudP2Robot);

  if (gameState.phase === "waiting") {
    centerStatus.textContent = "Cekam na druheho hrace...";
  } else if (gameState.phase === "playing") {
    centerStatus.textContent = "A/D = pohyb, W = skok, Q = strelba";
  } else if (gameState.phase === "gameover") {
    centerStatus.textContent = "Zapas skoncil";
  }
}

function updatePlayerHud(player, hpFill, hpText, robotText) {
  if (!player) {
    hpFill.style.width = "0%";
    hpText.textContent = "Ceka se...";
    robotText.textContent = "-";
    return;
  }

  hpFill.style.width = `${Math.max(0, (player.hp / player.maxHp) * 100)}%`;
  hpText.textContent = `${Math.max(0, Math.round(player.hp))} / ${player.maxHp}`;
  robotText.textContent = player.name;
}

function spawnHitParticles(x, y, color) {
  for (let i = 0; i < 8; i++) {
    particles.push({
      x,
      y,
      vx: (Math.random() - 0.5) * 240,
      vy: (Math.random() - 0.5) * 240,
      life: 0.35 + Math.random() * 0.25,
      size: 2 + Math.random() * 3,
      color
    });
  }
}

function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
    p.vx *= 0.96;
    p.vy *= 0.96;

    if (p.life <= 0) particles.splice(i, 1);
  }
}

function drawBackground() {
  const gradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
  gradient.addColorStop(0, "#071126");
  gradient.addColorStop(1, "#030612");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.save();
  ctx.globalAlpha = 0.22;
  for (let i = 0; i < 22; i++) {
    const x = (i * 73) % canvas.width;
    const y = (i * 41) % canvas.height;
    ctx.fillStyle = i % 2 === 0 ? "#00f6ff" : "#ff2bd6";
    ctx.fillRect(x, y, 2, 2);
  }
  ctx.restore();
}

function drawGrid() {
  ctx.save();
  ctx.strokeStyle = "rgba(0,246,255,0.08)";
  ctx.lineWidth = 1;

  for (let x = 0; x <= canvas.width; x += 50) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
  }

  for (let y = 0; y <= canvas.height; y += 50) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }

  ctx.restore();
}

function drawPlatforms() {
  if (!gameState) return;

  for (const p of gameState.platforms) {
    ctx.save();
    ctx.shadowBlur = 16;
    ctx.shadowColor = p.y > 560 ? "#00f6ff" : "#ff2bd6";
    ctx.fillStyle = p.y > 560 ? "#102641" : "#1a1f49";
    ctx.fillRect(p.x, p.y, p.width, p.height);
    ctx.fillStyle = p.y > 560 ? "#00f6ff" : "#ff2bd6";
    ctx.fillRect(p.x, p.y, p.width, 4);
    ctx.restore();
  }
}

function drawBullets() {
  if (!gameState) return;

  for (const b of gameState.bullets) {
    ctx.save();
    ctx.shadowBlur = 18;
    ctx.shadowColor = b.color;
    ctx.fillStyle = b.color;
    ctx.fillRect(b.x, b.y, b.width, b.height);
    ctx.restore();
  }
}

function drawParticles() {
  for (const p of particles) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.shadowBlur = 12;
    ctx.shadowColor = p.color;
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x, p.y, p.size, p.size);
    ctx.restore();
  }
}

function drawRobot(player) {
  if (!player) return;

  ctx.save();
  ctx.translate(player.x, player.y);
  ctx.shadowBlur = 22;
  ctx.shadowColor = player.bodyColor;

  ctx.fillStyle = player.bodyColor;
  ctx.beginPath();
  ctx.moveTo(22, 6);
  ctx.lineTo(38, 18);
  ctx.lineTo(33, 44);
  ctx.lineTo(11, 44);
  ctx.lineTo(6, 18);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#dffbff";
  ctx.beginPath();
  ctx.arc(22, 20, 8, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(18, 18, 3, 3);
  ctx.fillRect(23, 18, 3, 3);

  ctx.fillStyle = "#9befff";
  if (player.dir === 1) {
    ctx.fillRect(36, 23, 12, 5);
  } else {
    ctx.fillRect(-4, 23, 12, 5);
  }

  ctx.fillRect(12, 44, 5, 9);
  ctx.fillRect(27, 44, 5, 9);

  if (player.id === mySocketId) {
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.strokeRect(-4, -4, player.width + 8, player.height + 8);
  }

  ctx.restore();
}

function drawScene() {
  drawBackground();
  drawGrid();
  if (!gameState) return;

  drawPlatforms();
  drawParticles();
  drawBullets();
  gameState.players.forEach(drawRobot);
}

function showWinner(data) {
  winnerText.textContent = data.winnerSlot ? `Vyhral Hrac ${data.winnerSlot}!` : "Konec zapasu";
  winnerSubtext.textContent = data.message || "Zapas skoncil.";
  overlay.classList.remove("hidden");
}

function requestRestart() {
  socket.emit("requestRestart");
}

function backToMenu() {
  overlay.classList.add("hidden");
  goToMenuScreen();
}

socket.on("connect", () => {
  mySocketId = socket.id;
  setRoomStatus("Pripojeno k serveru.");
  joinRoomFromUrl();
});

socket.on("disconnect", () => {
  currentRoomId = null;
  isSpectator = false;
  prevPhase = null;
  lastInputSent = null;
  setRoomControlsDisabled(false);
  roomCodeText.classList.add("hidden");
  currentRoomText.classList.add("hidden");
  connectionText.textContent = "Odpojeno od serveru.";
  centerStatus.textContent = "Spojeni se serverem spadlo.";
});

socket.on("roomJoined", ({ roomId, slot, isSpectator: spectator }) => {
  isSpectator = !!spectator;
  showRoomCode(roomId);
  setRoomControlsDisabled(true);
  roomPanel.classList.add("joined");

  if (isSpectator) {
    setRoomStatus(`Room kod: ${roomId}. Jsi spectator.`);
    goToGameScreen();
    return;
  }

  setRoomStatus(`Room kod: ${roomId}. Jsi Hrac ${slot}. Cekam na druheho hrace.`);
  goToGameScreen();
});

socket.on("roomError", (text) => {
  setRoomStatus(text);
  setRoomControlsDisabled(false);
});

socket.on("state", (state) => {
  const oldBullets = gameState ? gameState.bullets.length : 0;
  const newBullets = state.bullets.length;

  if (newBullets < oldBullets && state.bullets[0]) {
    spawnHitParticles(state.bullets[0].x, state.bullets[0].y, state.bullets[0].color);
  }

  if (state.phase === "playing" && prevPhase !== "playing") {
    overlay.classList.add("hidden");
    sendInput(true);
  }

  gameState = state;
  prevPhase = state.phase;
  updateHudFromState();

  if (currentRoomId) {
    goToGameScreen();
  }

  if (state.phase === "gameover" && state.winner) {
    showWinner(state.winner);
  }
});

socket.on("serverMessage", (text) => {
  centerStatus.textContent = text;
  if (!currentRoomId) roomStatus.textContent = text;
});

socket.on("spectator", () => {
  connectionText.textContent = "Room je plna. Jsi spectator.";
});

window.addEventListener("keydown", (e) => {
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) {
    e.preventDefault();
  }

  if (document.activeElement === roomCodeInput) return;

  const key = e.key.toLowerCase();
  if (keys[key]) return;
  keys[key] = true;
  sendInput();
});

window.addEventListener("keyup", (e) => {
  if (document.activeElement === roomCodeInput) return;

  keys[e.key.toLowerCase()] = false;
  sendInput();
});

window.addEventListener("blur", clearAllKeys);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) clearAllKeys();
});

quickPlayBtn.addEventListener("click", () => {
  setRoomStatus("Hledam volnou room...");
  socket.emit("quickPlay");
});
createRoomBtn.addEventListener("click", () => {
  setRoomStatus("Vytvarim room...");
  socket.emit("createRoom");
});
joinRoomBtn.addEventListener("click", joinRoomFromInput);
roomCodeInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") joinRoomFromInput();
});
restartBtn.addEventListener("click", requestRestart);
playAgainBtn.addEventListener("click", requestRestart);
backToMenuBtn.addEventListener("click", backToMenu);
menuBtn.addEventListener("click", backToMenu);

let lastTime = performance.now();

function frame(now) {
  const dt = Math.min((now - lastTime) / 1000, 0.033);
  lastTime = now;

  if (gameState && gameState.phase === "playing") {
    sendInput();
  }

  updateParticles(dt);
  drawScene();

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
