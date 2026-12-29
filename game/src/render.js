// Hammerfall rendering: the whole arena drawn in code on one canvas.
// Left panel: match scoreboard. Centre: the sheet, camera following play.
// Right panel: house close-up, shot readout and the controls that matter
// right now. Every screenshot therefore shows sheet, house, both teams'
// stones, the brush trail, and the end / hammer / score at a glance.

import { SHEET, distanceToButton, inHouse } from "./physics.js";

export const VIEW = { w: 1280, h: 800, sheetCx: 640 };
export const TEAM = {
  player: { name: "YOU", skip: "You", color: "#c1272d", dark: "#7e161c", light: "#f2b8bc" },
  ai: { name: "WREN", skip: "Wren", color: "#e8a812", dark: "#9a6d05", light: "#fbe3a1" },
};

const INK = "#12263f";
const PANEL = "#10233c";
const PANEL2 = "#162f4f";
const PAPER = "#eef5fc";
const MUTED = "#9db8d4";
const GOLD = "#f2c14e";

// Deterministic ice pebble: same sheet every load, no assets.
const PEBBLES = [];
{
  let seed = 20261228;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 900; i++) {
    PEBBLES.push({ x: -3.3 + rnd() * 6.6, y: -1 + rnd() * 34, r: 0.6 + rnd() * 1.5, a: 0.05 + rnd() * 0.13 });
  }
}

export function worldToScreen(state, x, y) {
  const { camY, scale } = state.camera;
  return { x: VIEW.sheetCx + x * scale, y: VIEW.h / 2 - (y - camY) * scale };
}
export function screenToWorld(state, sx, sy) {
  const { camY, scale } = state.camera;
  return { x: (sx - VIEW.sheetCx) / scale, y: camY + (VIEW.h / 2 - sy) / scale };
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function text(ctx, str, x, y, size, color, align = "left", weight = "bold", font = "Georgia, serif") {
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillText(str, x, y);
}

// Clickable regions, shared by drawing and by main.js input handling.
export function getButtons(state) {
  const b = [];
  const add = (id, label, x, y, w, h, opts = {}) => b.push({ id, label, x, y, w, h, ...opts });
  add("help", "?", 1196, 18, 34, 34);
  add("sound", state.muted ? "♪̸" : "♪", 1238, 18, 34, 34);
  if (state.phase === "title") {
    add("start", "▶  START MATCH", 118, 560, 330, 56, { primary: true });
    add("diff-club", "Club", 118, 478, 104, 40, { active: state.difficulty === "club" });
    add("diff-league", "League", 232, 478, 104, 40, { active: state.difficulty === "league" });
    add("diff-elite", "Elite", 346, 478, 104, 40, { active: state.difficulty === "elite" });
    add("ends-2", "2 ends", 118, 640, 104, 38, { active: state.endsTotal === 2 });
    add("ends-4", "4 ends", 232, 640, 104, 38, { active: state.endsTotal === 4 });
    add("ends-6", "6 ends", 346, 640, 104, 38, { active: state.endsTotal === 6 });
  }
  if (state.phase === "aim") {
    add("preset-draw", "Draw", 884, 566, 84, 38);
    add("preset-guard", "Guard", 976, 566, 84, 38);
    add("preset-freeze", "Freeze", 1068, 566, 84, 38);
    add("preset-takeout", "Takeout", 1160, 566, 92, 38);
    add("deliver", "DELIVER  ⏎", 884, 692, 368, 58, { primary: true });
  }
  if (state.phase === "sliding" && state.turn === "player") {
    add("sweep", "HOLD TO SWEEP", 884, 692, 368, 58, { primary: state.sweeping });
  }
  if (state.phase === "endScore") add("next", state.matchOver ? "FINAL RESULT" : "NEXT END  ⏎", 884, 692, 368, 58, { primary: true });
  if (state.phase === "matchEnd") add("rematch", "REMATCH  (R)", 884, 692, 368, 58, { primary: true });
  if (state.phase !== "title") add("restart", "Restart match", 884, 18, 150, 34);
  return b;
}

function drawButtons(ctx, state) {
  for (const btn of getButtons(state)) {
    const hover = state.hoverId === btn.id;
    ctx.save();
    if (btn.primary) {
      const grad = ctx.createLinearGradient(btn.x, btn.y, btn.x, btn.y + btn.h);
      grad.addColorStop(0, hover ? "#e0454f" : "#c1272d");
      grad.addColorStop(1, "#8c1a20");
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = btn.active ? "#2c5d8f" : hover ? "#22476e" : PANEL2;
    }
    rr(ctx, btn.x, btn.y, btn.w, btn.h, 10); ctx.fill();
    ctx.strokeStyle = btn.active ? GOLD : "rgba(170,205,240,.45)";
    ctx.lineWidth = btn.active ? 2.5 : 1.2; ctx.stroke();
    text(ctx, btn.label, btn.x + btn.w / 2, btn.y + btn.h / 2 + 1, btn.h > 50 ? 24 : 17, "#ffffff", "center");
    ctx.restore();
  }
}

function drawPanels(ctx, state) {
  const grad = ctx.createLinearGradient(0, 0, 0, VIEW.h);
  grad.addColorStop(0, "#14304f"); grad.addColorStop(1, "#0a1a2e");
  ctx.fillStyle = grad; ctx.fillRect(0, 0, VIEW.w, VIEW.h);
  // Arena crowd glow behind the sheet.
  const glow = ctx.createRadialGradient(640, 380, 60, 640, 380, 560);
  glow.addColorStop(0, "rgba(120,180,235,.28)"); glow.addColorStop(1, "rgba(120,180,235,0)");
  ctx.fillStyle = glow; ctx.fillRect(0, 0, VIEW.w, VIEW.h);
  ctx.fillStyle = PANEL;
  rr(ctx, 18, 18, 392, 764, 16); ctx.fill();
  rr(ctx, 870, 18, 392, 764, 16); ctx.fill();
  ctx.strokeStyle = "rgba(160,200,240,.28)"; ctx.lineWidth = 1.5;
  rr(ctx, 18, 18, 392, 764, 16); ctx.stroke();
  rr(ctx, 870, 18, 392, 764, 16); ctx.stroke();
}

function drawScoreboard(ctx, state) {
  text(ctx, "HAMMERFALL", 214, 52, 34, PAPER, "center");
  text(ctx, "a curling duel on one sheet of ice", 214, 82, 15, MUTED, "center", "italic");
  // End / hammer / score strip: always on screen, by design.
  ctx.fillStyle = PANEL2; rr(ctx, 38, 104, 352, 64, 12); ctx.fill();
  text(ctx, state.end > state.endsTotal ? "EXTRA END" : `END ${state.end} / ${state.endsTotal}`, 58, 126, 21, GOLD);
  text(ctx, `HAMMER: ${state.hammer === "player" ? "YOU 🔨" : "WREN 🔨"}`, 58, 152, 17, PAPER);
  text(ctx, `${state.totals.player} — ${state.totals.ai}`, 372, 138, 38, PAPER, "right");
  // Per-end table.
  const cols = Math.max(state.endsTotal, state.scores.player.length, 1);
  const cw = Math.min(52, 250 / cols);
  text(ctx, "END", 58, 196, 14, MUTED);
  for (let i = 0; i < cols; i++) text(ctx, String(i + 1), 118 + i * cw + cw / 2, 196, 15, MUTED, "center");
  text(ctx, "TOT", 118 + cols * cw + 26, 196, 14, GOLD, "center");
  for (const [row, team] of [[0, "player"], [1, "ai"]]) {
    const y = 230 + row * 44;
    ctx.fillStyle = TEAM[team].color; ctx.beginPath(); ctx.arc(52, y, 11, 0, Math.PI * 2); ctx.fill();
    text(ctx, TEAM[team].name, 70, y, 18, PAPER);
    for (let i = 0; i < cols; i++) {
      const v = state.scores[team][i];
      const isCurrent = i === state.end - 1 && state.phase !== "matchEnd";
      if (isCurrent) { ctx.fillStyle = "rgba(242,193,78,.18)"; rr(ctx, 118 + i * cw + 2, y - 17, cw - 4, 34, 7); ctx.fill(); }
      text(ctx, v === undefined ? "·" : String(v), 118 + i * cw + cw / 2, y, 20, v ? PAPER : MUTED, "center");
    }
    text(ctx, String(state.totals[team]), 118 + cols * cw + 26, y, 24, GOLD, "center");
  }
  // Stones remaining this end.
  text(ctx, "STONES LEFT THIS END", 58, 340, 14, MUTED);
  for (const [row, team] of [[0, "player"], [1, "ai"]]) {
    const y = 372 + row * 38;
    text(ctx, TEAM[team].name, 58, y, 16, PAPER);
    for (let i = 0; i < state.stonesPerTeam; i++) {
      const left = i < state.stonesPerTeam - state.thrown[team];
      ctx.beginPath(); ctx.arc(140 + i * 40, y, 14, 0, Math.PI * 2);
      ctx.fillStyle = left ? "#d7dee6" : "rgba(140,160,185,.25)"; ctx.fill();
      ctx.strokeStyle = "rgba(20,40,65,.5)"; ctx.stroke();
      if (left) { ctx.fillStyle = TEAM[team].color; rr(ctx, 140 + i * 40 - 9, y - 3.5, 18, 7, 3.5); ctx.fill(); }
    }
  }
  // Turn + commentary.
  ctx.fillStyle = PANEL2; rr(ctx, 38, 462, 352, 150, 12); ctx.fill();
  const turnLabel = state.phase === "title" ? "WELCOME TO THE SHEET"
    : state.phase === "endScore" ? "END COMPLETE"
    : state.phase === "matchEnd" ? "MATCH COMPLETE"
    : state.turn === "player" ? "YOUR STONE" : "WREN'S STONE";
  text(ctx, turnLabel, 58, 492, 20, state.turn === "player" ? "#ff9aa2" : GOLD);
  const messageEnd = wrapText(ctx, state.message || "", 58, 524, 316, 19, PAPER, 25);
  if (state.subMessage) wrapText(ctx, state.subMessage, 58, Math.max(578, messageEnd + 28), 316, 15, MUTED, 20);
  text(ctx, `Difficulty: ${state.difficultyLabel} · ${state.stonesPerTeam} stones each`, 58, 640, 15, MUTED);
  wrapText(ctx, "Only the team closest to the button scores — one point per stone beating the opponent's best. The loser of an end takes the hammer (last stone).", 58, 672, 330, 14, MUTED, 19);
}

function wrapText(ctx, str, x, y, maxW, size, color, lineH) {
  ctx.fillStyle = color;
  ctx.font = `bold ${size}px Georgia, serif`;
  ctx.textAlign = "left"; ctx.textBaseline = "middle";
  const words = String(str).split(/\s+/).filter(Boolean);
  let line = "", yy = y;
  for (const word of words) {
    const trial = line ? line + " " + word : word;
    if (ctx.measureText(trial).width > maxW && line) { ctx.fillText(line, x, yy); yy += lineH; line = word; }
    else line = trial;
  }
  if (line) ctx.fillText(line, x, yy);
  return yy;
}

function drawSheet(ctx, state) {
  const { scale } = state.camera;
  const topLeft = worldToScreen(state, -3.55, 32.6);
  const botRight = worldToScreen(state, 3.55, -1.6);
  // Boards + advertising hoardings (fictional, ours).
  ctx.fillStyle = "#274b73";
  rr(ctx, topLeft.x - 14, topLeft.y - 10, botRight.x - topLeft.x + 28, botRight.y - topLeft.y + 20, 18); ctx.fill();
  // Ice.
  const ice = ctx.createLinearGradient(topLeft.x, 0, botRight.x, 0);
  ice.addColorStop(0, "#cfe3f2"); ice.addColorStop(0.5, "#eef6fc"); ice.addColorStop(1, "#c9deef");
  ctx.fillStyle = ice;
  ctx.fillRect(topLeft.x, topLeft.y, botRight.x - topLeft.x, botRight.y - topLeft.y);
  // Pebble.
  for (const p of PEBBLES) {
    const s = worldToScreen(state, p.x, p.y);
    if (s.y < -4 || s.y > VIEW.h + 4) continue;
    ctx.fillStyle = `rgba(90,130,170,${p.a})`;
    ctx.beginPath(); ctx.arc(s.x, s.y, p.r, 0, Math.PI * 2); ctx.fill();
  }
  const line = (x1, y1, x2, y2, color, width) => {
    const a = worldToScreen(state, x1, y1), b = worldToScreen(state, x2, y2);
    ctx.strokeStyle = color; ctx.lineWidth = width;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  };
  // Brush trail under everything else on the ice.
  for (const t of state.brushTrail) {
    const s = worldToScreen(state, t.x, t.y);
    ctx.fillStyle = `rgba(255,255,255,${0.34 * t.a})`;
    ctx.beginPath(); ctx.ellipse(s.x, s.y, 0.30 * scale, 0.16 * scale, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = `rgba(140,185,225,${0.20 * t.a})`;
    ctx.beginPath(); ctx.ellipse(s.x, s.y, 0.42 * scale, 0.22 * scale, 0, 0, Math.PI * 2); ctx.fill();
  }
  // House rings: 12ft blue, 8ft white, 4ft red, button white.
  const house = worldToScreen(state, 0, SHEET.teeY);
  const ring = (r, color) => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(house.x, house.y, r * scale, 0, Math.PI * 2); ctx.fill(); };
  ring(1.83, "#2f6fb4"); ring(1.22, "#f4f9fd"); ring(0.61, "#c1272d"); ring(0.15, "#ffffff");
  ctx.strokeStyle = "rgba(18,38,63,.35)"; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(house.x, house.y, 1.83 * scale, 0, Math.PI * 2); ctx.stroke();
  // Lines.
  line(-SHEET.halfWidth, -1, -SHEET.halfWidth, 31.4, "#33506e", 2.5);
  line(SHEET.halfWidth, -1, SHEET.halfWidth, 31.4, "#33506e", 2.5);
  line(0, -1, 0, 31.4, "rgba(51,80,110,.55)", 1.6);
  line(-SHEET.halfWidth, SHEET.teeY, SHEET.halfWidth, SHEET.teeY, "rgba(51,80,110,.7)", 2);
  line(-SHEET.halfWidth, SHEET.backY, SHEET.halfWidth, SHEET.backY, "rgba(51,80,110,.7)", 2);
  // Hog lines: the famous red bands.
  for (const hy of [SHEET.nearHogY, SHEET.farHogY]) {
    const a = worldToScreen(state, -SHEET.halfWidth, hy);
    const b = worldToScreen(state, SHEET.halfWidth, hy);
    ctx.fillStyle = "rgba(193,39,45,.82)";
    ctx.fillRect(a.x, a.y - Math.max(3, 0.09 * scale), b.x - a.x, Math.max(6, 0.18 * scale));
  }
  const hogLabel = worldToScreen(state, SHEET.halfWidth + 0.12, SHEET.farHogY);
  if (hogLabel.y > 20 && hogLabel.y < 790) text(ctx, "HOG", hogLabel.x, hogLabel.y, 13, "#ffd7da", "left");
  // Hack.
  const hack = worldToScreen(state, 0, SHEET.hackY);
  ctx.fillStyle = "#22384f"; rr(ctx, hack.x - 0.32 * scale, hack.y - 5, 0.64 * scale, 10, 4); ctx.fill();
  // Free-guard zone tint while it is protected.
  if (state.deliveryNumber <= 5 && state.phase !== "title") {
    const a = worldToScreen(state, -SHEET.halfWidth, SHEET.teeY);
    const b = worldToScreen(state, SHEET.halfWidth, SHEET.farHogY);
    ctx.fillStyle = "rgba(242,193,78,.10)";
    ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
  }
  // Board lettering.
  const board = worldToScreen(state, 0, 31.9);
  if (board.y > -30) text(ctx, "HAMMERFALL  ·  EST. ON ICE", board.x, board.y, Math.max(13, scale * 0.34), "#dcecf9", "center");
}

function drawStone(ctx, state, stone, opts = {}) {
  const s = opts.at || worldToScreen(state, stone.x, stone.y);
  const r = (opts.r || SHEET.stoneR * state.camera.scale);
  ctx.save();
  ctx.fillStyle = "rgba(20,45,75,.28)";
  ctx.beginPath(); ctx.ellipse(s.x + r * 0.18, s.y + r * 0.30, r * 1.02, r * 0.82, 0, 0, Math.PI * 2); ctx.fill();
  const grad = ctx.createRadialGradient(s.x - r * 0.35, s.y - r * 0.4, r * 0.15, s.x, s.y, r);
  grad.addColorStop(0, "#f2f5f8"); grad.addColorStop(0.65, "#c3ccd6"); grad.addColorStop(1, "#8d99a8");
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "rgba(30,50,75,.55)"; ctx.lineWidth = Math.max(1, r * 0.07); ctx.stroke();
  // Granite speckle, fixed per stone.
  ctx.fillStyle = "rgba(70,90,115,.5)";
  for (let i = 0; i < 7; i++) {
    const a = stone.id * 1.7 + i * 2.39, d = r * (0.25 + ((stone.id * 13 + i * 29) % 50) / 90);
    ctx.beginPath(); ctx.arc(s.x + Math.cos(a) * d, s.y + Math.sin(a) * d, Math.max(0.8, r * 0.05), 0, Math.PI * 2); ctx.fill();
  }
  // Handle, rotated by the stone's spin angle.
  ctx.translate(s.x, s.y); ctx.rotate(stone.angle || 0);
  ctx.fillStyle = TEAM[stone.team].color;
  rr(ctx, -r * 0.72, -r * 0.24, r * 1.44, r * 0.48, r * 0.24); ctx.fill();
  ctx.fillStyle = TEAM[stone.team].dark;
  ctx.beginPath(); ctx.arc(0, 0, r * 0.20, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  if (opts.shot) {
    ctx.strokeStyle = GOLD; ctx.lineWidth = 3;
    ctx.setLineDash([6, 5]);
    ctx.beginPath(); ctx.arc(s.x, s.y, r + 7 + Math.sin(state.time * 4) * 1.5, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    text(ctx, "SHOT", s.x, s.y - r - 18, 13, "#8a5d00", "center");
  }
  if (opts.counting) {
    ctx.strokeStyle = "rgba(242,193,78,.95)"; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.arc(s.x, s.y, r + 4, 0, Math.PI * 2); ctx.stroke();
  }
}

function drawCurler(ctx, state, x, y, team, pose, sweepPhase) {
  const s = worldToScreen(state, x, y);
  const sc = state.camera.scale;
  if (s.y < -60 || s.y > VIEW.h + 60) return;
  ctx.save(); ctx.translate(s.x, s.y);
  ctx.fillStyle = "rgba(20,45,75,.25)";
  ctx.beginPath(); ctx.ellipse(3, 8, 0.20 * sc, 0.30 * sc, 0, 0, Math.PI * 2); ctx.fill();
  // Legs / slide.
  ctx.strokeStyle = "#1c2c40"; ctx.lineWidth = Math.max(3, sc * 0.075); ctx.lineCap = "round";
  if (pose === "deliver") {
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-0.16 * sc, 0.42 * sc); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0.10 * sc, 0.30 * sc); ctx.stroke();
  } else {
    const stride = Math.sin(state.time * 7 + sweepPhase) * 0.10 * sc;
    ctx.beginPath(); ctx.moveTo(0, 0.05 * sc); ctx.lineTo(-0.10 * sc, 0.34 * sc + stride); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, 0.05 * sc); ctx.lineTo(0.12 * sc, 0.34 * sc - stride); ctx.stroke();
  }
  // Body in team colours.
  ctx.fillStyle = TEAM[team].color;
  rr(ctx, -0.15 * sc, -0.34 * sc, 0.30 * sc, 0.44 * sc, 0.12 * sc); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,.85)";
  ctx.fillRect(-0.15 * sc, -0.08 * sc, 0.30 * sc, 0.07 * sc);
  // Head + hat.
  ctx.fillStyle = "#f0c8a0"; ctx.beginPath(); ctx.arc(0, -0.46 * sc, 0.115 * sc, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = TEAM[team].dark;
  ctx.beginPath(); ctx.arc(0, -0.50 * sc, 0.12 * sc, Math.PI, Math.PI * 2); ctx.fill();
  // Broom, working when sweeping.
  if (pose === "sweep" || pose === "skip") {
    const sway = pose === "sweep" && state.sweeping ? Math.sin(state.time * 16 + sweepPhase) * 0.16 * sc : 0;
    ctx.strokeStyle = "#7a4a21"; ctx.lineWidth = Math.max(2.5, sc * 0.045);
    ctx.beginPath(); ctx.moveTo(0.10 * sc, -0.18 * sc); ctx.lineTo(0.34 * sc + sway, 0.30 * sc); ctx.stroke();
    ctx.fillStyle = "#d94f30";
    rr(ctx, 0.20 * sc + sway, 0.28 * sc, 0.30 * sc, 0.10 * sc, 4); ctx.fill();
  }
  ctx.restore();
}

function drawGhostAndAim(ctx, state) {
  if (state.phase !== "aim") return;
  // Predicted path: dotted, fading, with the resting marker.
  const path = state.ghostPath || [];
  path.forEach((p, i) => {
    if (i % 2) return;
    const s = worldToScreen(state, p.x, p.y);
    if (s.y < -10 || s.y > VIEW.h + 10) return;
    ctx.fillStyle = `rgba(193,39,45,${0.25 + 0.55 * (i / Math.max(1, path.length))})`;
    ctx.beginPath(); ctx.arc(s.x, s.y, 3.4, 0, Math.PI * 2); ctx.fill();
  });
  if (path.length) {
    const end = path[path.length - 1];
    const s = worldToScreen(state, end.x, end.y);
    ctx.strokeStyle = "#c1272d"; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(s.x, s.y, SHEET.stoneR * state.camera.scale, 0, Math.PI * 2); ctx.stroke();
    text(ctx, "rest", s.x, s.y - SHEET.stoneR * state.camera.scale - 13, 13, "#8c1a20", "center");
  }
  // The skip's broom: where you are aiming.
  const broom = worldToScreen(state, state.aimX, SHEET.teeY);
  ctx.strokeStyle = "#7a4a21"; ctx.lineWidth = 4; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(broom.x, broom.y - 34); ctx.lineTo(broom.x, broom.y + 6); ctx.stroke();
  ctx.fillStyle = "#d94f30"; rr(ctx, broom.x - 17, broom.y + 4, 34, 10, 4); ctx.fill();
  text(ctx, "aim", broom.x, broom.y - 48, 13, "#8c1a20", "center");
}

function drawHouseInset(ctx, state) {
  const cx = 1066, cy = 252, R = 148;
  text(ctx, "THE HOUSE", cx, 78, 17, MUTED, "center");
  ctx.fillStyle = "#dcecf7"; ctx.beginPath(); ctx.arc(cx, cy, R + 12, 0, Math.PI * 2); ctx.fill();
  const k = R / 2.15;
  const ring = (r, color) => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(cx, cy, r * k, 0, Math.PI * 2); ctx.fill(); };
  ring(1.83, "#2f6fb4"); ring(1.22, "#f4f9fd"); ring(0.61, "#c1272d"); ring(0.15, "#ffffff");
  ctx.strokeStyle = "rgba(51,80,110,.5)"; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(cx - R - 12, cy); ctx.lineTo(cx + R + 12, cy); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx, cy - R - 12); ctx.lineTo(cx, cy + R + 12); ctx.stroke();
  for (const stone of state.stones) {
    if (stone.out) continue;
    const d = distanceToButton(stone);
    if (d > 2.35) continue;
    drawStone(ctx, state, stone, {
      at: { x: cx + stone.x * k, y: cy - (stone.y - SHEET.teeY) * k },
      r: SHEET.stoneR * k,
      shot: state.shotStoneId === stone.id,
      counting: state.countingIds.includes(stone.id),
    });
  }
  const shot = state.stones.find((s) => s.id === state.shotStoneId && !s.out);
  const label = shot
    ? `Shot stone: ${TEAM[shot.team].name} · ${distanceToButton(shot).toFixed(2)} m from button`
    : "No stone in the house yet";
  text(ctx, label, cx, 432, 16, shot ? GOLD : MUTED, "center");
  if (state.deliveryNumber <= 5 && state.phase !== "title") {
    text(ctx, "Free-guard zone protected (first 5 stones)", cx, 458, 14, MUTED, "center");
  }
}

function drawControlsPanel(ctx, state) {
  if (state.phase === "aim") {
    text(ctx, "CALL YOUR SHOT", 884, 492, 18, GOLD);
    // Weight meter: where the stone would rest, guard to back line.
    text(ctx, "WEIGHT  ↑↓", 884, 518, 14, MUTED);
    const bx = 884, bw = 368, by = 530;
    ctx.fillStyle = PANEL2; rr(ctx, bx, by, bw, 14, 7); ctx.fill();
    const frac = (state.stopY - 21) / (31.5 - 21);
    ctx.fillStyle = "#c1272d"; rr(ctx, bx, by, bw * Math.max(0.02, Math.min(1, frac)), 14, 7); ctx.fill();
    for (const [yy, lab] of [[24.6, "guard"], [28, "button"], [29.9, "back"]]) {
      const x = bx + bw * ((yy - 21) / 10.5);
      ctx.strokeStyle = "rgba(255,255,255,.7)"; ctx.beginPath(); ctx.moveTo(x, by - 3); ctx.lineTo(x, by + 17); ctx.stroke();
      text(ctx, lab, x, by + 26, 12, MUTED, "center");
    }
    text(ctx, "CURL  Q / E", 884, 626, 14, MUTED);
    const cx = 1068;
    ctx.fillStyle = PANEL2; rr(ctx, bx, 642, bw, 14, 7); ctx.fill();
    ctx.fillStyle = GOLD;
    ctx.beginPath(); ctx.arc(cx + state.spin * 170, 649, 11, 0, Math.PI * 2); ctx.fill();
    text(ctx, "◀ out-turn", bx, 674, 13, MUTED);
    text(ctx, "in-turn ▶", bx + bw, 674, 13, MUTED, "right");
  } else if (state.phase === "sliding") {
    text(ctx, state.turn === "player" ? "SWEEP!  HOLD SPACE / MOUSE" : "WREN'S STONE SLIDES…", 1068, 500, 19, GOLD, "center");
    wrapText(ctx, state.turn === "player"
      ? "Sweeping warms the ice: the stone runs farther and curls less. Ease off to let it bite and bend."
      : "Watch the line. Wren's sweepers are working the ice in front of her stone.", 900, 540, 336, 16, PAPER, 22);
    // Sweep effort meter.
    ctx.fillStyle = PANEL2; rr(ctx, 884, 612, 368, 20, 10); ctx.fill();
    ctx.fillStyle = state.sweeping ? "#e0454f" : "#5b7ea3";
    rr(ctx, 884, 612, 368 * Math.max(0.03, state.sweepPower), 20, 10); ctx.fill();
    text(ctx, state.sweeping ? "BRUSHES WORKING — ice warming" : "brushes up", 1068, 656, 15, MUTED, "center");
  } else if (state.phase === "aiThink") {
    text(ctx, "WREN READS THE HOUSE…", 1068, 510, 20, GOLD, "center");
    wrapText(ctx, "She weighs the draw, the guard and the takeout before calling her shot.", 900, 552, 336, 16, PAPER, 22);
  } else if (state.phase === "endScore" || state.phase === "matchEnd") {
    text(ctx, state.phase === "matchEnd" ? "FULL TIME ON ICE" : "END SCORED", 1068, 505, 22, GOLD, "center");
    wrapText(ctx, state.scoreSummary || "", 900, 548, 336, 18, PAPER, 25);
  } else {
    wrapText(ctx, "Draw, guard, freeze or take out. Sweep to stretch a stone; let it curl to bend around a guard.", 900, 505, 336, 16, PAPER, 22);
  }
}

function drawTitle(ctx, state) {
  ctx.save();
  ctx.fillStyle = "rgba(8,22,40,.88)";
  rr(ctx, 84, 64, 500, 672, 20); ctx.fill();
  ctx.strokeStyle = "rgba(242,193,78,.65)"; ctx.lineWidth = 2; ctx.stroke();
  text(ctx, "HAMMERFALL", 334, 128, 54, PAPER, "center");
  text(ctx, "— a curling duel on one sheet of ice —", 334, 168, 18, GOLD, "center", "italic");
  wrapText(ctx, "You and skip Wren trade stones toward the house. Closest to the button scores; the hammer throws last. Read the ice, call the shot, then sweep it home.", 118, 212, 432, 18, PAPER, 26);
  const rows = [
    ["A / D or mouse", "aim the broom"],
    ["↑ / ↓", "weight — where it rests"],
    ["Q / E", "curl: out-turn / in-turn"],
    ["Enter / click", "deliver the stone"],
    ["Hold SPACE", "sweep: farther, straighter"],
    ["H · P · M · R", "help · pause · mute · restart"],
  ];
  rows.forEach(([key, what], i) => {
    const y = 284 + i * 28;
    text(ctx, key, 118, y, 16, GOLD);
    text(ctx, what, 292, y, 16, PAPER);
  });
  text(ctx, "OPPONENT", 118, 452, 14, MUTED);
  text(ctx, `End ${state.end} · Hammer: ${state.hammer === "player" ? "YOU" : "WREN"} · Score ${state.totals.player} — ${state.totals.ai}`, 334, 716, 16, MUTED, "center");
  ctx.restore();
}

function drawHelp(ctx, state) {
  ctx.save();
  ctx.fillStyle = "rgba(5,14,26,.86)"; ctx.fillRect(0, 0, VIEW.w, VIEW.h);
  ctx.fillStyle = "#10233c"; rr(ctx, 290, 70, 700, 660, 18); ctx.fill();
  ctx.strokeStyle = GOLD; ctx.lineWidth = 2; rr(ctx, 290, 70, 700, 660, 18); ctx.stroke();
  text(ctx, "HOW CURLING WORKS HERE", 640, 118, 30, PAPER, "center");
  const lines = [
    ["The end", "Teams alternate stones (6 each). The hammer team throws last; the other team leads off."],
    ["Scoring", "Only the team with the stone closest to the button scores: 1 point per stone in the house beating the opponent's best. A blank end (nobody scores) keeps the hammer where it is."],
    ["Hammer", "The team that did not score takes the hammer next end. Tied after the last end? One extra end, hammer to the team that did not score last."],
    ["Hog line", "A delivered stone must fully cross the far (red) hog line or strike a stone in play, else it is removed. Stones sliding past the back line or off the side are out."],
    ["Free guards", "For the first 5 deliveries, a stone resting in the free-guard zone (hog line to tee line, outside the house) cannot be removed by an opponent takeout. Try it and your stone is removed instead, guards restored."],
    ["Curl & sweep", "Spin bends the stone sideways, more as it slows. Sweeping (hold SPACE) warms the ice: less friction, less curl — the stone runs farther and straighter."],
    ["Shots", "Draw: rest in the house. Guard: block the front. Freeze: snuggle the shot stone. Takeout: remove theirs, roll yours safe. Presets set a sensible line; fine-tune with aim, weight and curl."],
  ];
  let y = 162;
  for (const [head, body] of lines) {
    text(ctx, head, 330, y, 17, GOLD);
    y = wrapText(ctx, body, 470, y, 470, 15, PAPER, 20) + 34;
  }
  text(ctx, "Press H or click ? to close", 640, 700, 16, MUTED, "center");
  ctx.restore();
}

function drawBanner(ctx, state) {
  if (!state.banner || state.time > state.bannerUntil) return;
  ctx.save();
  ctx.globalAlpha = Math.min(1, (state.bannerUntil - state.time) / 0.5);
  ctx.fillStyle = "rgba(8,22,40,.88)";
  rr(ctx, 430, 26, 420, 58, 14); ctx.fill();
  ctx.strokeStyle = GOLD; ctx.lineWidth = 1.8; rr(ctx, 430, 26, 420, 58, 14); ctx.stroke();
  text(ctx, state.banner, 640, 56, 23, PAPER, "center");
  ctx.restore();
}

export function drawGame(ctx, state) {
  drawPanels(ctx, state);
  drawSheet(ctx, state);
  drawGhostAndAim(ctx, state);
  // Stones, far to near so overlaps read correctly.
  const sorted = [...state.stones].filter((s) => !s.out).sort((a, b) => b.y - a.y);
  for (const stone of sorted) {
    drawStone(ctx, state, stone, {
      shot: state.shotStoneId === stone.id && state.phase !== "sliding",
      counting: state.countingIds.includes(stone.id),
    });
  }
  // People: deliverer at the hack, sweepers with the sliding stone,
  // skips standing by the house.
  const delivered = state.stones.find((s) => s.id === state.deliveredId && !s.out);
  if (state.phase === "aim") {
    drawCurler(ctx, state, -0.55, SHEET.hackY - 0.15, "player", "deliver", 0);
    drawCurler(ctx, state, state.aimX + 0.55, SHEET.teeY + 0.4, "player", "skip", 2);
  }
  if (state.phase === "sliding" && delivered) {
    drawCurler(ctx, state, delivered.x - 0.52, delivered.y + 0.55, delivered.team, "sweep", 0);
    drawCurler(ctx, state, delivered.x + 0.52, delivered.y + 0.95, delivered.team, "sweep", 2.4);
    drawCurler(ctx, state, 1.9, SHEET.teeY + 0.6, delivered.team === "player" ? "ai" : "player", "skip", 4);
  }
  if (state.phase === "title" || state.phase === "endScore" || state.phase === "matchEnd") {
    drawCurler(ctx, state, -1.15, 25.2, "player", "sweep", 0);
    drawCurler(ctx, state, 1.35, 29.6, "ai", "skip", 2);
  }
  // Ice spray particles while sweeping.
  for (const p of state.particles) {
    const s = worldToScreen(state, p.x, p.y);
    ctx.fillStyle = `rgba(255,255,255,${p.a})`;
    ctx.beginPath(); ctx.arc(s.x, s.y, p.r, 0, Math.PI * 2); ctx.fill();
  }
  if (state.phase !== "title") drawScoreboard(ctx, state);
  drawHouseInset(ctx, state);
  drawControlsPanel(ctx, state);
  if (state.phase === "title") drawTitle(ctx, state);
  drawButtons(ctx, state);
  drawBanner(ctx, state);
  if (state.paused) {
    ctx.fillStyle = "rgba(5,14,26,.55)"; ctx.fillRect(0, 0, VIEW.w, VIEW.h);
    text(ctx, "PAUSED — press P to resume", 640, 400, 34, PAPER, "center");
  }
  if (state.showHelp) drawHelp(ctx, state);
}
