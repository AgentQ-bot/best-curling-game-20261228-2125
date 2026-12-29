// The opponent: a skip named Wren who reads the house before calling a shot.
//
// Wren does not cheat the physics. For each candidate call — draw to the
// button, draw behind a guard, guard the centre, freeze to the shot stone,
// hit and roll, plain takeout — she simulates the delivery on a cloned
// sheet (physics.simulateShot) and grades the resting position the way a
// skip would: who is shot, by how much, what is guarded, what is exposed.
// Difficulty widens or narrows the error she adds to the chosen call, and
// a club-level Wren sometimes simply calls the wrong shot.

import { SHEET, simulateShot, scoreEnd, distanceToButton, inHouse, inFreeGuardZone, powerForStopY } from "./physics.js";

export const DIFFICULTIES = {
  club:   { label: "Club",   aimErr: 0.34, powerErr: 0.30, blunder: 0.22 },
  league: { label: "League", aimErr: 0.20, powerErr: 0.17, blunder: 0.08 },
  elite:  { label: "Elite",  aimErr: 0.10, powerErr: 0.09, blunder: 0.0 },
};

function gauss(rng) {
  // Box-Muller, one value.
  const u = Math.max(1e-9, rng()), v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// Grade a resting sheet from `team`'s point of view. Higher is better.
export function gradePosition(stones, team) {
  const foe = team === "ai" ? "player" : "ai";
  const scored = scoreEnd(stones);
  let grade = 0;
  if (scored.scorer === team) grade += 3 + scored.points * 1.6;
  if (scored.scorer === foe) grade -= 3 + scored.points * 1.6;
  for (const s of stones) {
    if (s.out) continue;
    const d = distanceToButton(s);
    const sign = s.team === team ? 1 : -1;
    if (inHouse(s)) grade += sign * Math.max(0, 1.5 - d) * 0.9;
    if (inFreeGuardZone(s)) {
      // A centre guard is a promise; a wide guard is decoration.
      grade += sign * Math.max(0, 0.55 - Math.abs(s.x) * 0.32);
    }
    // Stones buried behind a friendly guard are hard to move: bonus.
    if (inHouse(s)) {
      const guarded = stones.some((g) => g.team === s.team && inFreeGuardZone(g)
        && Math.abs(g.x - s.x) < 0.34 && g.y < s.y);
      if (guarded) grade += sign * 0.45;
    }
  }
  return grade;
}

function candidateCalls(stones, team, stonesLeft, hammer) {
  const calls = [];
  const add = (name, aimX, stopY, spin, extraPower = 0) => {
    calls.push({ name, aimX, power: powerForStopY(stopY) + extraPower, spin });
  };
  const shot = scoreEnd(stones).shotStone;
  const myGuards = stones.filter((s) => s.team === team && inFreeGuardZone(s));
  const foeInHouse = stones.filter((s) => s.team !== team && inHouse(s));

  // Draws: to the button, and to either side of it, both turns.
  for (const spin of [-0.85, 0.85]) {
    add("Draw to the button", -spin * 0.45, SHEET.teeY - 0.1, spin);
    add("Draw to the four-foot", -spin * 0.38, SHEET.teeY - 0.75, spin);
    add("Draw behind cover", -spin * 0.58, SHEET.teeY + 0.55, spin);
  }
  // Guards: centre and corner, early or when protecting a lead in the end.
  if (stonesLeft >= 3 || (shot && shot.team === team)) {
    add("Centre guard", -0.35, 24.6, 0.85);
    add("Centre guard", 0.35, 24.6, -0.85);
    add("Corner guard", -1.35, 25.4, 0.7);
    add("Corner guard", 1.35, 25.4, -0.7);
  }
  // Come around a friendly guard.
  for (const g of myGuards) {
    const spin = g.x >= 0 ? -0.9 : 0.9;
    add("Come around the guard", g.x - spin * 0.30, SHEET.teeY - 0.2, spin);
  }
  // Freeze to the shot stone, or tap it back.
  if (shot && shot.team !== team) {
    add("Freeze to shot stone", shot.x - 0.35, shot.y - 0.35, 0.8);
    add("Tap it back", shot.x + 0.30, shot.y + 0.1, -0.75, 0.55);
  }
  // Takeouts on every opposing stone in the house: hit it square, with
  // enough weight to remove it and, ideally, roll somewhere useful.
  for (const target of foeInHouse) {
    for (const roll of [-0.35, 0, 0.35]) {
      add("Takeout", target.x + roll - 0.30, target.y + 2.6, 0.75, 1.15);
      add("Takeout", target.x + roll + 0.30, target.y + 2.6, -0.75, 1.15);
    }
    add("Hit and stay", target.x - 0.32, target.y + 0.9, 0.8, 0.35);
  }
  // With hammer and the last stone, nothing but the button will do;
  // without it, a guard that forces a blank is worth trying.
  if (stonesLeft === 1 && hammer === team) {
    add("Last-stone draw", -0.45, SHEET.teeY, 0.85);
    add("Last-stone draw", 0.45, SHEET.teeY, -0.85);
  }
  return calls;
}

// Choose a shot. Returns { name, aimX, power, spin, grade } with the
// difficulty error already applied, ready to deliver.
export function chooseAiShot(stones, team, stonesLeft, hammer, difficulty, rng) {
  const diff = DIFFICULTIES[difficulty] || DIFFICULTIES.league;
  const calls = candidateCalls(stones, team, stonesLeft, hammer);
  let best = null;
  for (const call of calls) {
    const sim = simulateShot(stones, team, call.aimX, call.power, call.spin);
    // A shot that removes a protected guard early is not a shot at all.
    let grade = gradePosition(sim.stones, team);
    if (sim.stone.out) grade -= 1.2;
    if (!best || grade > best.grade) best = { ...call, grade };
  }
  if (rng() < diff.blunder && calls.length > 3) {
    const pick = calls[Math.floor(rng() * calls.length)];
    best = { ...pick, grade: best.grade, name: pick.name + " (a gamble)" };
  }
  return {
    name: best.name,
    aimX: best.aimX + gauss(rng) * diff.aimErr,
    power: Math.max(4.5, best.power + gauss(rng) * diff.powerErr),
    spin: Math.max(-1, Math.min(1, best.spin + gauss(rng) * 0.08)),
    grade: best.grade,
  };
}

// The same machinery, offered to the player as shot suggestions.
export function suggestShot(stones, team, kind) {
  const shot = scoreEnd(stones).shotStone;
  if (kind === "guard") return { aimX: -0.35, stopY: 24.6, spin: 0.85, label: "Centre guard" };
  if (kind === "takeout" && shot && shot.team !== team) {
    return { aimX: shot.x - 0.30, stopY: shot.y + 2.6, spin: 0.75, extra: 1.15, label: "Takeout" };
  }
  if (kind === "freeze" && shot && shot.team !== team) {
    return { aimX: shot.x - 0.35, stopY: shot.y - 0.35, spin: 0.8, label: "Freeze" };
  }
  return { aimX: -0.45, stopY: SHEET.teeY - 0.1, spin: 0.85, label: "Draw to button" };
}
