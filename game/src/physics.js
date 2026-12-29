// Hammerfall physics: one sheet, honest stones.
//
// World units are metres. x runs across the sheet (centre line x = 0),
// y runs from the hack (y = HACK_Y) toward the house. A stone is a disc
// with a velocity and a spin in [-1, 1]: positive spin is an in-turn for a
// right-handed delivery and curls the stone toward +x, ever more strongly
// as it slows, the way pebbled ice behaves. Sweeping warms the ice in
// front of the stone: friction drops and the curl straightens.

export const SHEET = {
  halfWidth: 2.375,     // side lines at x = +/-2.375
  hackY: 2.0,           // delivery point
  nearHogY: 7.0,
  farHogY: 21.4,        // a delivered stone must fully cross this line
  teeY: 28.0,           // centre of the house (the button)
  backY: 29.9,          // back line, tangent-ish behind the house
  boardY: 31.4,         // end boards: stones reaching here are out
  houseR: 1.83,         // 12-foot ring
  stoneR: 0.145,
};

export const ICE = {
  friction: 1.28,       // m/s^2 of deceleration on unswept ice
  sweptFriction: 1.04,  // while the brushes are working
  curl: 0.052,          // lateral acceleration at full spin, m/s^2
  sweptCurl: 0.45,      // fraction of curl left while sweeping
  restitution: 0.93,    // stone-on-stone, granite is lively but not a pool ball
  stopSpeed: 0.035,     // below this a stone is at rest
};

let nextStoneId = 1;

export function makeStone(team, x, y) {
  return {
    id: nextStoneId++, team, x, y,
    vx: 0, vy: 0, spin: 0, angle: 0,
    moving: false, out: false, delivered: false,
    hitSomething: false, crossedHog: false, trail: [],
  };
}

export function speedOf(stone) {
  return Math.hypot(stone.vx, stone.vy);
}

export function distanceToButton(stone) {
  return Math.hypot(stone.x, stone.y - SHEET.teeY);
}

// Is the stone touching / inside the house, counting its own radius?
export function inHouse(stone) {
  return !stone.out && distanceToButton(stone) <= SHEET.houseR + SHEET.stoneR;
}

// The free guard zone: between the far hog line and the tee line,
// outside the house. Guards live here and early takeouts may not remove them.
export function inFreeGuardZone(stone) {
  return !stone.out
    && stone.y > SHEET.farHogY
    && stone.y < SHEET.teeY
    && distanceToButton(stone) > SHEET.houseR + SHEET.stoneR;
}

export function isOutOfPlay(stone) {
  if (Math.abs(stone.x) > SHEET.halfWidth + SHEET.stoneR) return true;
  if (stone.y > SHEET.boardY) return true;
  if (stone.y < 0.2) return true;
  return false;
}

// Advance every stone by dt seconds. `sweeping` applies to the delivered
// stone only (the one the brushes can reach). Returns collision events
// [{a, b, strength}] so the caller can clack and commentate.
export function stepStones(stones, dt, sweeping, deliveredId) {
  const events = [];
  const live = stones.filter((s) => !s.out);

  for (const s of live) {
    const speed = speedOf(s);
    if (speed <= 0) continue;
    s.moving = true;

    // Curl: lateral acceleration, stronger as the stone slows.
    const swept = sweeping && s.id === deliveredId;
    const curlBoost = 0.55 + 1.15 * Math.max(0, 1 - speed / 7);
    const lat = s.spin * ICE.curl * curlBoost * (swept ? ICE.sweptCurl : 1);
    // Right-hand side of the direction of travel: +spin curls that way,
    // which is toward +x for a stone sliding up the sheet (+y).
    const rx = s.vy / speed, ry = -s.vx / speed;
    s.vx += rx * lat * dt;
    s.vy += ry * lat * dt;

    // Friction opposes travel and can stop the stone dead.
    const decel = swept ? ICE.sweptFriction : ICE.friction;
    const newSpeed = speedOf(s);
    if (newSpeed <= decel * dt || newSpeed < ICE.stopSpeed) {
      s.vx = 0; s.vy = 0; s.moving = false;
    } else {
      const k = (newSpeed - decel * dt) / newSpeed;
      s.vx *= k; s.vy *= k;
    }

    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.angle += s.spin * dt * (0.6 + speed * 0.25);
    if (s.y - SHEET.stoneR > SHEET.farHogY) s.crossedHog = true;
  }

  // Stone-on-stone: equal masses, exchange the normal component of
  // velocity scaled by restitution, separate any overlap.
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const a = live[i], b = live[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const minDist = SHEET.stoneR * 2;
      const d2 = dx * dx + dy * dy;
      if (d2 >= minDist * minDist || d2 === 0) continue;
      const d = Math.sqrt(d2);
      const nx = dx / d, ny = dy / d;
      const overlap = (minDist - d) / 2;
      a.x -= nx * overlap; a.y -= ny * overlap;
      b.x += nx * overlap; b.y += ny * overlap;
      const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      if (rel > 0) {
        const impulse = (rel * (1 + ICE.restitution)) / 2;
        a.vx -= impulse * nx; a.vy -= impulse * ny;
        b.vx += impulse * nx; b.vy += impulse * ny;
        a.hitSomething = true; b.hitSomething = true;
        // A struck stone picks up a whisper of the striker's rotation.
        b.spin += a.spin * 0.18;
        events.push({ a, b, strength: rel });
      }
    }
  }

  for (const s of live) {
    if (isOutOfPlay(s)) { s.out = true; s.vx = 0; s.vy = 0; s.moving = false; }
    if (speedOf(s) === 0) s.moving = false;
  }
  return events;
}

export function anyMoving(stones) {
  return stones.some((s) => !s.out && speedOf(s) > 0);
}

// Simulate one delivery on a cloned sheet, without touching the real one.
// Used for the player's ghost line and for the opponent's shot search.
// `stones` are the stones already at rest; the new stone starts at the hack.
export function simulateShot(stones, team, aimX, power, spin, maxSeconds = 16) {
  const clones = stones.filter((s) => !s.out).map((s) => ({ ...s, trail: [] }));
  const stone = makeStone(team, 0, SHEET.hackY);
  const angle = Math.atan2(aimX - 0, SHEET.teeY - SHEET.hackY);
  stone.vx = Math.sin(angle) * power;
  stone.vy = Math.cos(angle) * power;
  stone.spin = spin;
  stone.delivered = true;
  clones.push(stone);
  const path = [{ x: stone.x, y: stone.y }];
  const dt = 1 / 120;
  let t = 0, firstHit = null;
  while (t < maxSeconds && anyMoving(clones)) {
    const events = stepStones(clones, dt, false, stone.id);
    if (!firstHit && events.length) firstHit = events[0];
    t += dt;
    if (path.length === 0 || Math.hypot(stone.x - path[path.length - 1].x, stone.y - path[path.length - 1].y) > 0.35) {
      path.push({ x: stone.x, y: stone.y });
    }
  }
  path.push({ x: stone.x, y: stone.y });
  return { stones: clones, stone, path, firstHit, seconds: t };
}

// The launch speed whose unswept, unobstructed stone stops near stopY.
// (The ghost line shows the truth; this is the dial the player turns.)
export function powerForStopY(stopY) {
  const dist = Math.max(1, stopY - SHEET.hackY);
  return Math.sqrt(2 * ICE.friction * dist);
}

// Score an end: only the team with the shot stone scores, one point per
// stone in the house closer than the opponent's best. Returns
// { scorer: 'player'|'ai'|null, points, shotStone, counting: [ids] }.
export function scoreEnd(stones) {
  const inPlay = stones.filter((s) => inHouse(s));
  if (!inPlay.length) return { scorer: null, points: 0, shotStone: null, counting: [] };
  const sorted = [...inPlay].sort((a, b) => distanceToButton(a) - distanceToButton(b));
  const shot = sorted[0];
  const oppBest = sorted.find((s) => s.team !== shot.team);
  const limit = oppBest ? distanceToButton(oppBest) : Infinity;
  const counting = sorted.filter((s) => s.team === shot.team && distanceToButton(s) < limit);
  return { scorer: shot.team, points: counting.length, shotStone: shot, counting: counting.map((s) => s.id) };
}

export function snapshotStones(stones) {
  return stones.map((s) => ({ id: s.id, x: s.x, y: s.y, out: s.out, team: s.team }));
}

// Free-guard rule, simplified and enforced: during the first five
// deliveries of an end, an opponent stone resting in the free guard zone
// may not be removed from play. If a shot does remove one, the caller
// restores the snapshot and removes the delivered stone instead.
export function freeGuardViolation(before, afterStones, deliveredTeam, deliveryNumber) {
  if (deliveryNumber > 5) return null;
  for (const snap of before) {
    if (snap.team === deliveredTeam || snap.out) continue;
    const wasGuard = snap.y > SHEET.farHogY && snap.y < SHEET.teeY
      && Math.hypot(snap.x, snap.y - SHEET.teeY) > SHEET.houseR + SHEET.stoneR;
    if (!wasGuard) continue;
    const now = afterStones.find((s) => s.id === snap.id);
    if (now && now.out) return now;
  }
  return null;
}
