// Hammerfall — a curling duel on one sheet of ice.
// You (red) against skip Wren (yellow): alternate stones, closest to the
// button scores, hammer throws last. Aim, weight and curl are yours to
// call; once the stone is away, sweeping is your only argument with physics.

import {
  SHEET, makeStone, stepStones, anyMoving, simulateShot, powerForStopY,
  scoreEnd, distanceToButton, inHouse, inFreeGuardZone,
  snapshotStones, freeGuardViolation, speedOf,
} from "./physics.js";
import { chooseAiShot, suggestShot, DIFFICULTIES } from "./ai.js";
import { drawGame, getButtons, screenToWorld, TEAM } from "./render.js";
import { ensureAudio, setMuted, isMuted, setRumble, clack, releaseWhoosh, scoreChime } from "./audio.js";
import { applyShotScene } from "./shots.js";

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const statusEl = document.getElementById("status");
const params = new URLSearchParams(location.search);

// Small seeded RNG so ?seed= reproduces a match (and screenshots agree).
let seed = Number(params.get("seed") || 20261228) >>> 0;
function rng() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
}

const state = {
  phase: "title", frozen: false, paused: false, showHelp: false,
  stones: [], brushTrail: [], particles: [],
  end: 1, endsTotal: 4, stonesPerTeam: 6,
  thrown: { player: 0, ai: 0 }, deliveryNumber: 1,
  turn: "player", hammer: "player",
  scores: { player: [], ai: [] }, totals: { player: 0, ai: 0 },
  difficulty: "league", difficultyLabel: DIFFICULTIES.league.label,
  aimX: -0.45, stopY: 27.9, spin: 0.85, powerExtra: 0, ghostPath: [],
  deliveredId: null, sweeping: false, sweepPower: 0, sweepHeld: false,
  shotStoneId: null, countingIds: [], scoreSummary: "", matchOver: false,
  message: "", subMessage: "", banner: "", bannerUntil: 0,
  camera: { camY: 24.6, scale: 47 }, time: 0, hoverId: null, muted: false,
  aiTimer: 0, aiCall: null, beforeShot: null, settleTimer: 0,
};

function banner(text, seconds = 2.6) {
  state.banner = text;
  state.bannerUntil = state.time + seconds;
}

function refreshShotReadout() {
  const scored = scoreEnd(state.stones);
  state.shotStoneId = scored.shotStone ? scored.shotStone.id : null;
  state.countingIds = scored.counting;
  return scored;
}

function refreshGhost() {
  if (state.phase !== "aim") { state.ghostPath = []; return; }
  const power = powerForStopY(state.stopY) + state.powerExtra;
  state.ghostPath = simulateShot(state.stones, "player", state.aimX, power, state.spin).path;
}

function applySuggestion(kind) {
  const s = suggestShot(state.stones, "player", kind);
  state.aimX = s.aimX; state.stopY = s.stopY; state.spin = s.spin;
  state.powerExtra = s.extra || 0;
  state.message = `Called: ${s.label}. Fine-tune, then deliver.`;
  refreshGhost();
}

function startEnd(endNumber) {
  state.end = endNumber;
  state.stones = [];
  state.brushTrail = [];
  state.particles = [];
  state.thrown = { player: 0, ai: 0 };
  state.deliveryNumber = 1;
  state.deliveredId = null;
  state.sweeping = false;
  state.matchOver = false;
  refreshShotReadout();
  state.turn = state.hammer === "player" ? "ai" : "player";
  banner(`END ${endNumber} — hammer: ${state.hammer === "player" ? "YOU" : "WREN"}`);
  beginTurn();
}

function startMatch() {
  state.scores = { player: [], ai: [] };
  state.totals = { player: 0, ai: 0 };
  state.hammer = "player";
  state.frozen = false;
  startEnd(1);
}

function beginTurn() {
  const left = state.stonesPerTeam - state.thrown[state.turn];
  if (state.turn === "player") {
    state.phase = "aim";
    applySuggestion("draw");
    state.message = left === 1 && state.hammer === "player"
      ? "Last stone, hammer yours. Make it count."
      : "Your stone. Call the shot, then deliver.";
    state.subMessage = "Aim A/D or mouse · weight ↑↓ · curl Q/E · Enter delivers.";
    refreshGhost();
  } else {
    state.phase = "aiThink";
    state.aiTimer = 1.15;
    state.aiCall = chooseAiShot(
      state.stones, "ai", left, state.hammer, state.difficulty, rng,
    );
    state.message = `Wren calls: ${state.aiCall.name}.`;
    state.subMessage = "Her sweepers are ready at the far end.";
  }
  updateStatus();
}

function deliver(team, aimX, power, spin, shotName) {
  state.beforeShot = snapshotStones(state.stones);
  const stone = makeStone(team, 0, SHEET.hackY);
  const angle = Math.atan2(aimX, SHEET.teeY - SHEET.hackY);
  stone.vx = Math.sin(angle) * power;
  stone.vy = Math.cos(angle) * power;
  stone.spin = spin;
  stone.delivered = true;
  stone.shotName = shotName;
  state.stones.push(stone);
  state.deliveredId = stone.id;
  state.thrown[team] += 1;
  state.phase = "sliding";
  state.sweeping = false;
  state.sweepPower = 0;
  state.ghostPath = [];
  state.message = team === "player"
    ? "Away it goes — sweep to stretch it, ease off to curl."
    : `Wren delivers: ${shotName}.`;
  state.subMessage = team === "player" ? "Hold SPACE / mouse to sweep." : "";
  ensureAudio(); releaseWhoosh();
  updateStatus();
  return stone;
}

function deliverPlayer() {
  if (state.phase !== "aim") return;
  deliver("player", state.aimX, powerForStopY(state.stopY) + state.powerExtra, state.spin, "Your call");
}

function settleShot() {
  const delivered = state.stones.find((s) => s.id === state.deliveredId);
  const team = delivered ? delivered.team : state.turn;
  let note = "";

  // Free-guard protection first: a removed guard restores the sheet.
  const violated = freeGuardViolation(state.beforeShot || [], state.stones, team, state.deliveryNumber);
  if (violated) {
    for (const snap of state.beforeShot) {
      const s = state.stones.find((x) => x.id === snap.id);
      if (s) { s.x = snap.x; s.y = snap.y; s.out = snap.out; s.vx = 0; s.vy = 0; }
    }
    if (delivered) { delivered.out = true; delivered.vx = 0; delivered.vy = 0; }
    note = "Free-guard violation! The guard is restored and the delivered stone is removed.";
    banner("FREE GUARD — stone removed");
  } else if (delivered && !delivered.out && !delivered.crossedHog && !delivered.hitSomething) {
    // Hog-line rule: short and untouched means out.
    delivered.out = true;
    note = "It never crossed the far hog line and touched nothing — removed.";
    banner("HOG LINE — stone removed");
  }

  const scored = refreshShotReadout();
  if (!note) {
    if (delivered && delivered.out) note = "Through the house and out the back. Too much weight.";
    else if (delivered && inHouse(delivered)) {
      note = `${team === "player" ? "Your" : "Wren's"} stone rests ${distanceToButton(delivered).toFixed(2)} m from the button.`;
    } else if (delivered && inFreeGuardZone(delivered)) note = "A guard, parked in front of the house.";
    else note = "It comes to rest short of the house.";
    if (scored.shotStone) {
      note += ` Shot stone: ${TEAM[scored.shotStone.team].name} (${distanceToButton(scored.shotStone).toFixed(2)} m).`;
    }
  }
  state.message = note;
  state.subMessage = "";
  state.sweeping = false;
  state.deliveredId = null;
  state.deliveryNumber += 1;

  const done = state.thrown.player >= state.stonesPerTeam
    && state.thrown.ai >= state.stonesPerTeam;
  if (done) scoreTheEnd();
  else {
    state.turn = state.turn === "player" ? "ai" : "player";
    beginTurn();
  }
  updateStatus();
}

function scoreTheEnd() {
  const scored = refreshShotReadout();
  const p = scored.scorer === "player" ? scored.points : 0;
  const a = scored.scorer === "ai" ? scored.points : 0;
  state.scores.player.push(p);
  state.scores.ai.push(a);
  state.totals.player += p;
  state.totals.ai += a;
  const lastEnd = state.end >= state.endsTotal;
  state.matchOver = lastEnd && state.totals.player !== state.totals.ai;

  if (scored.scorer === null) {
    state.scoreSummary = `Blank end — nobody scores, so the hammer stays with ${state.hammer === "player" ? "you" : "Wren"}.`;
    banner("BLANK END");
  } else {
    const who = scored.scorer === "player" ? "You score" : "Wren scores";
    state.scoreSummary = `${who} ${scored.points}. Score ${state.totals.player} — ${state.totals.ai}. `
      + `The hammer passes to ${scored.scorer === "player" ? "Wren" : "you"} for the next end.`;
    banner(scored.scorer === "player" ? `YOU SCORE ${scored.points}` : `WREN SCORES ${scored.points}`);
    state.hammer = scored.scorer === "player" ? "ai" : "player";
  }
  if (lastEnd && !state.matchOver) {
    state.scoreSummary += " All square — one extra end decides it.";
    banner("TIED — EXTRA END");
  }
  state.phase = "endScore";
  ensureAudio(); scoreChime(scored.scorer === "player");
  updateStatus();
}

function nextAfterEnd() {
  if (state.matchOver) {
    state.phase = "matchEnd";
    const won = state.totals.player > state.totals.ai;
    state.scoreSummary = won
      ? `You win ${state.totals.player} — ${state.totals.ai}. The hammer falls your way tonight.`
      : `Wren wins ${state.totals.ai} — ${state.totals.player}. She reads ice like a letter. Rematch?`;
    state.message = state.scoreSummary;
    banner(won ? "🏆 YOU WIN THE MATCH" : "WREN TAKES THE MATCH", 4);
    ensureAudio(); scoreChime(won);
  } else {
    startEnd(state.end + 1);
  }
  updateStatus();
}

function updateStatus() {
  statusEl.textContent = `Hammerfall · End ${state.end}/${state.endsTotal} · `
    + `You ${state.totals.player} — ${state.totals.ai} Wren · Hammer ${state.hammer === "player" ? "you" : "Wren"} · ${state.message}`;
}

// ---- camera -------------------------------------------------------------
function cameraTarget() {
  const delivered = state.stones.find((s) => s.id === state.deliveredId && !s.out);
  switch (state.phase) {
    case "title": return { camY: 24.6, scale: 47 };
    case "aim": return { camY: 18.6, scale: 32 };
    case "aiThink": return { camY: 20.5, scale: 38 };
    case "sliding": {
      const y = delivered ? delivered.y : 16;
      return { camY: Math.max(8.5, Math.min(25.2, y + 3.2)), scale: 52 };
    }
    case "endScore": case "matchEnd": return { camY: 26.2, scale: 58 };
    default: return { camY: 20, scale: 40 };
  }
}

// ---- simulation step ------------------------------------------------------
function step(dt) {
  state.time += dt;
  const target = cameraTarget();
  const k = Math.min(1, dt * 2.6);
  state.camera.camY += (target.camY - state.camera.camY) * k;
  state.camera.scale += (target.scale - state.camera.scale) * k;

  // Brush trail + spray fade.
  for (const t of state.brushTrail) t.a -= dt * 0.055;
  state.brushTrail = state.brushTrail.filter((t) => t.a > 0.02).slice(-260);
  for (const p of state.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.a -= dt * 1.6; }
  state.particles = state.particles.filter((p) => p.a > 0);

  if (state.frozen || state.paused) return;

  if (state.phase === "aiThink") {
    state.aiTimer -= dt;
    if (state.aiTimer <= 0 && state.aiCall) {
      const call = state.aiCall;
      // Wren's sweepers work draws and guards; she takes a touch of
      // weight off to allow for the warmer ice.
      const willSweep = /draw|guard|come around|freeze/i.test(call.name);
      state.aiWillSweep = willSweep;
      deliver("ai", call.aimX, call.power - (willSweep ? 0.18 : 0), call.spin, call.name);
    }
    return;
  }

  if (state.phase !== "sliding") { setRumble(0, false); return; }

  const delivered = state.stones.find((s) => s.id === state.deliveredId);
  if (delivered && delivered.team === "ai") {
    state.sweeping = Boolean(state.aiWillSweep) && delivered.y > 20.5 && delivered.y < 26.4 && speedOf(delivered) > 1.0;
  } else {
    state.sweeping = state.sweepHeld;
  }
  state.sweepPower = Math.max(0, Math.min(1,
    state.sweepPower + (state.sweeping ? dt * 2.4 : -dt * 1.8)));

  // Sub-step for stable collisions at any frame rate.
  const sub = Math.max(1, Math.ceil(dt / (1 / 240)));
  for (let i = 0; i < sub; i++) {
    const events = stepStones(state.stones, dt / sub, state.sweeping, state.deliveredId);
    for (const e of events) if (e.strength > 0.25) clack(e.strength);
  }

  if (delivered && !delivered.out && speedOf(delivered) > 0) {
    state.brushTrail.push({ x: delivered.x, y: delivered.y + 0.32, a: state.sweeping ? 1 : 0.4 });
    if (state.sweeping) {
      for (let i = 0; i < 3; i++) {
        state.particles.push({
          x: delivered.x + (rng() - 0.5) * 0.8, y: delivered.y + 0.45 + rng() * 0.3,
          vx: (rng() - 0.5) * 0.7, vy: 0.5 + rng() * 0.8,
          r: 1.5 + rng() * 2.4, a: 0.75,
        });
      }
    }
    setRumble(Math.min(1, speedOf(delivered) / 9), state.sweeping);
  }

  if (!anyMoving(state.stones)) {
    state.settleTimer += dt;
    if (state.settleTimer > 0.55) { state.settleTimer = 0; setRumble(0, false); settleShot(); }
  } else state.settleTimer = 0;
}

// ---- input ----------------------------------------------------------------
function canvasPos(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * (canvas.width / rect.width),
    y: (event.clientY - rect.top) * (canvas.height / rect.height),
  };
}
function buttonAt(pos) {
  return getButtons(state).find((b) => pos.x >= b.x && pos.x <= b.x + b.w && pos.y >= b.y && pos.y <= b.y + b.h);
}

function pressButton(id) {
  ensureAudio();
  if (id === "help") state.showHelp = !state.showHelp;
  else if (id === "sound") { state.muted = setMuted(!isMuted()); }
  else if (id === "start") startMatch();
  else if (id === "restart" || id === "rematch") startMatch();
  else if (id.startsWith("diff-")) {
    state.difficulty = id.slice(5);
    state.difficultyLabel = DIFFICULTIES[state.difficulty].label;
  } else if (id.startsWith("ends-")) state.endsTotal = Number(id.slice(5));
  else if (id.startsWith("preset-")) applySuggestion(id.slice(7));
  else if (id === "deliver") deliverPlayer();
  else if (id === "next") nextAfterEnd();
  updateStatus();
}

canvas.addEventListener("pointermove", (event) => {
  const pos = canvasPos(event);
  const btn = buttonAt(pos);
  state.hoverId = btn ? btn.id : null;
  if (state.phase === "aim" && pos.x > 410 && pos.x < 870) {
    const world = screenToWorld(state, pos.x, pos.y);
    state.aimX = Math.max(-2.3, Math.min(2.3, world.x));
    refreshGhost();
  }
});
canvas.addEventListener("pointerdown", (event) => {
  ensureAudio();
  const pos = canvasPos(event);
  const btn = buttonAt(pos);
  if (btn && btn.id === "sweep") { state.sweepHeld = true; return; }
  if (btn) { pressButton(btn.id); return; }
  if (state.phase === "sliding" && state.turn === "player") state.sweepHeld = true;
});
window.addEventListener("pointerup", () => { state.sweepHeld = false; });

window.addEventListener("keydown", (event) => {
  const key = event.key.toLowerCase();
  if ([" ", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)) event.preventDefault();
  ensureAudio();
  if (key === "h") state.showHelp = !state.showHelp;
  else if (key === "p") state.paused = !state.paused;
  else if (key === "m") state.muted = setMuted(!isMuted());
  else if (key === "r" && state.phase !== "title") startMatch();
  else if (key === " " && state.phase === "sliding") state.sweepHeld = true;
  else if (state.phase === "title" && (key === "enter" || key === " ")) startMatch();
  else if (state.phase === "aim") {
    if (key === "a" || key === "arrowleft") state.aimX = Math.max(-2.3, state.aimX - 0.07);
    else if (key === "d" || key === "arrowright") state.aimX = Math.min(2.3, state.aimX + 0.07);
    else if (key === "w" || key === "arrowup") { state.stopY = Math.min(31.5, state.stopY + 0.22); state.powerExtra = 0; }
    else if (key === "s" || key === "arrowdown") { state.stopY = Math.max(19, state.stopY - 0.22); state.powerExtra = 0; }
    else if (key === "q") state.spin = Math.max(-1, state.spin - 0.12);
    else if (key === "e") state.spin = Math.min(1, state.spin + 0.12);
    else if (key === "1") applySuggestion("draw");
    else if (key === "2") applySuggestion("guard");
    else if (key === "3") applySuggestion("freeze");
    else if (key === "4") applySuggestion("takeout");
    else if (key === "enter") deliverPlayer();
    refreshGhost();
  } else if (state.phase === "endScore" && key === "enter") nextAfterEnd();
  else if (state.phase === "matchEnd" && key === "enter") startMatch();
  updateStatus();
});
window.addEventListener("keyup", (event) => {
  if (event.key === " ") state.sweepHeld = false;
});

// ---- boot -------------------------------------------------------------------
const shotName = params.get("shot");
if (shotName) {
  applyShotScene(state, shotName);
  refreshShotReadout();
  if (shotName === "play") refreshGhost();
  if (shotName === "house") refreshShotReadout();
} else {
  // Title over a live-looking end, then Start clears the sheet.
  applyShotScene(state, "cover");
  state.frozen = false;
  state.end = 1; state.scores = { player: [], ai: [] }; state.totals = { player: 0, ai: 0 };
  state.thrown = { player: 0, ai: 0 }; state.deliveryNumber = 1;
  state.message = "Four ends. Six stones each. Hammer throws last.";
  state.subMessage = "Pick an opponent and a match length, then start.";
  refreshShotReadout();
}
updateStatus();

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  step(dt);
  drawGame(ctx, state);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// A small handle for automated play-testing (not used by the game itself).
window.__hammerfall = { state, startMatch, deliverPlayer, applySuggestion, nextAfterEnd };
