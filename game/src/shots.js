// Screenshot staging (?shot=cover|play|sweep|house).
// Each scene is a real game state the renderer draws — stones, brush
// trail, scoreboard and all — frozen so the capture is reproducible.
// The cover is the title over a live end: house, both teams' stones,
// a swept trail curving in, and end / hammer / score on screen.

import { makeStone } from "./physics.js";

function place(team, x, y, angle = 0.4) {
  const s = makeStone(team, x, y);
  s.delivered = true;
  s.angle = angle;
  s.crossedHog = y > 21.4;
  return s;
}

function sweptTrail(fromY, toY, bend) {
  const trail = [];
  for (let i = 0; i <= 46; i++) {
    const t = i / 46;
    trail.push({
      x: bend * Math.sin(t * Math.PI * 0.72) * (1 - t * 0.55),
      y: fromY + (toY - fromY) * t,
      a: 0.35 + 0.65 * t,
    });
  }
  return trail;
}

// A believable mid-end position: red shot stone biting the button,
// yellow counting second, guards front, one stone wide.
export function stagedEnd() {
  return [
    place("player", 0.28, 27.72, 0.5),   // shot stone, on the four-foot
    place("ai", -0.62, 28.55, -0.8),     // second shot
    place("player", -0.62, 25.0, 1.1),   // centre guard, draw bends past it
    place("ai", 1.05, 26.35, 0.2),       // corner guard / come-around threat
    place("player", 0.95, 28.9, -0.4),    // back house
    place("ai", -1.35, 27.4, 0.9),       // wide in the twelve-foot
  ];
}

export function applyShotScene(state, name) {
  state.frozen = true;
  state.stones = stagedEnd();
  state.brushTrail = sweptTrail(19.5, 27.6, 0.85);
  state.thrown = { player: 3, ai: 3 };
  state.deliveryNumber = 7;
  state.end = 3;
  state.endsTotal = 4;
  state.scores = { player: [2, 0], ai: [0, 1] };
  state.totals = { player: 2, ai: 1 };
  state.hammer = "player";
  state.turn = "player";
  state.camera = { camY: 24.6, scale: 47 };

  if (name === "cover") {
    state.phase = "title";
    state.message = "End 3, hammer yours. Wren guards the front; your shot stone bites the button.";
    state.subMessage = "Sweep it home — or take hers out.";
  } else if (name === "play") {
    state.phase = "aim";
    state.aimX = -0.45; state.stopY = 27.9; state.spin = 0.85; state.powerExtra = 0;
    state.camera = { camY: 18.6, scale: 32 };
    state.message = "Your stone. The ghost line bends around your guard toward the button.";
    state.subMessage = "Aim A/D · weight ↑↓ · curl Q/E · Enter delivers.";
  } else if (name === "sweep") {
    state.phase = "sliding";
    const stone = place("player", 0.34, 24.9, 0.9);
    stone.vx = 0.12; stone.vy = 3.4; stone.spin = 0.85; stone.moving = true;
    state.stones.push(stone);
    state.deliveredId = stone.id;
    state.sweeping = true; state.sweepPower = 0.86;
    state.brushTrail = sweptTrail(16.5, 24.8, 0.7);
    state.camera = { camY: 25.4, scale: 52 };
    state.message = "Sweeping! The brushes warm the ice and the stone stretches toward the house.";
    state.subMessage = "Hold SPACE to sweep · ease off to let it curl.";
  } else if (name === "house") {
    state.phase = "endScore";
    state.countingIds = [state.stones[0].id];
    state.shotStoneId = state.stones[0].id;
    state.scoreSummary = "You score 1. Your stone on the four-foot beats Wren's best, so the hammer passes to Wren for end 4.";
    state.message = "End 3 scored: you take one, Wren takes the hammer.";
    state.subMessage = "One end to play. Protect the house.";
    state.camera = { camY: 26.2, scale: 58 };
  }
  return state;
}
