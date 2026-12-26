// Bots share the same movement and actions as a player. Each runner has a
// private map. The director only gets noises and the monsters' sightings.
import { DIRS, bfs4 } from '../maze.js';
import { yawFromTheta } from '../movement.js';
import { DIFFS } from '../settings.js';
import { SKILLS } from '../skills.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const index = (g, p) => Math.floor(p.y) * g.w + Math.floor(p.x);
const center = (g, i) => ({ x: i % g.w + 0.5, y: Math.floor(i / g.w) + 0.5 });
const mapTo = (g, p) => bfs4(g, Math.floor(p.x), Math.floor(p.y));
const active = (p) => p.alive && !p.escaped;
const adjacent = (g, i, d) => i + DIRS[d][0] + DIRS[d][1] * g.w;
const nearest = (list, p) => list.reduce((best, q) => !best || distance(p, q) < distance(p, best) ? q : best, null);

export function init(game) {
  const available = game.keys.slice();
  for (const p of game.runners) {
    const map = game.grid.clone();
    const i = index(map, p);
    available.sort((a, b) => game.keyFields[a.n - 1][i] - game.keyFields[b.n - 1][i]);
    p.ai = { map, key: available.shift(), order: game.rng.shuffle([0, 1, 2, 3]), useT: 0, fear: 0, scan: 0 };
    plan(game, p);
  }
  game.director = { known: new Map(), actT: 0, thinkT: 0, heard: 0, idleT: 0 };
}

function plan(game, p) {
  const ai = p.ai, g = ai.map;
  if (!game.unlocked && (!ai.key || ai.key.taken)) {
    const d = mapTo(g, p);
    ai.key = game.keys.filter((k) => !k.taken).sort((a, b) => d[index(g, a)] - d[index(g, b)])[0];
  }
  ai.route = mapTo(g, game.unlocked ? game.exit : ai.key);
  ai.goal = null;
  ai.held = game.keysHeld;
}

// A shut door is visible up to its front surface. Seeing either numbered
// door tells us which of the pair is open, even when the other one is far away.
function look(game, p) {
  const ai = p.ai, g = ai.map;
  for (const q of game.gates) {
    if (g.isWall(q[q.shut].x, q[q.shut].y)) continue;
    for (const door of [q.a, q.b]) {
      const dx = door.x + 0.5 - p.x, dy = door.y + 0.5 - p.y, d = Math.max(Math.abs(dx), Math.abs(dy));
      if (d > game.tune.MONSTER_SEE) continue;
      const k = d > 0.5 ? 1 - 0.501 / d : 0;
      if (!game.sees(p, { x: p.x + k * dx, y: p.y + k * dy })) continue;
      g.set(q.a.x, q.a.y, +(q.shut === 'a'));
      g.set(q.b.x, q.b.y, +(q.shut === 'b'));
      plan(game, p);
      break;
    }
  }
  const m = nearest(game.monsters.filter((m) => !m.birthT && !m.asleep && distance(m, p) <= game.tune.MONSTER_SEE && game.sees(p, m)), p);
  if (m) {
    ai.enemy = { x: m.x, y: m.y };
    ai.fear = game.tune.SAFE_T;
  }
  ai.power = nearest(game.objects.powers.filter((q) => distance(p, q) < game.tune.MONSTER_GAP / 2 && game.sees(p, q)), p);
}

function inLane({ x0, y0, x1, y1 }, q) {
  return q.x >= Math.min(x0, x1) - 0.1 && q.x <= Math.max(x0, x1) + 0.1 && q.y >= Math.min(y0, y1) - 0.1 && q.y <= Math.max(y0, y1) + 0.1;
}

function waypoint(game, p) {
  const ai = p.ai, g = ai.map, i = index(g, p);
  // A frightened target may have fled or been eaten since the last scan.
  // Once in reach, discard its stale position instead of chasing it again.
  if (game.powerFor(p) && ai.enemy && distance(p, ai.enemy) <= game.tune.MONSTER_R) ai.enemy = null;
  const enemy = ai.fear > 0 && ai.enemy;
  const hunt = game.powerFor(p) > 0 && enemy && distance(p, enemy) > game.tune.MONSTER_R && distance(p, enemy) < game.powerFor(p) * game.tune.RUN_SPEED / 2;
  const target = hunt ? enemy : ai.power;
  if (target && distance(p, target) > 0.1 && distance(p, target) < 1 && game.sees(p, target)) return target;
  const route = target ? mapTo(g, target) : ai.route;
  // After doubling back twice in a corridor, commit to the objective
  // until the next junction instead of fleeing the same stale sighting.
  const danger = enemy && !game.powerFor(p) && !p.safeT && !p.shieldT && !ai.commit && distance(p, enemy) < game.tune.MONSTER_SEE / 2;
  const threat = danger && mapTo(g, enemy);
  const rushes = game.monsters.filter((m) => m.charge && distance(p, m) <= game.tune.MONSTER_SEE);
  let best, low = Infinity;
  for (const dir of ai.order) {
    const j = adjacent(g, i, dir);
    if (route[j] < 0) continue;
    const risk = danger && threat[j] <= threat[i] ? game.tune.MONSTER_SEE : 0;
    // Get out of a corridor a monster is about to rush down.
    const swept = rushes.some((m) => inLane(m.charge, center(g, j))) ? game.tune.MONSTER_SEE : 0;
    const cost = route[j] + risk + swept + (j === ai.last ? 1 : 0);
    if (cost < low) { best = j; low = cost; }
  }
  if (i !== ai.last) {
    ai.reversals = best === ai.last ? (ai.reversals || 0) + 1 : 0;
    if (ai.reversals >= 2) ai.commit = true;
    else if (ai.commit && ai.order.filter((d) => !g.t[adjacent(g, i, d)]).length > 2) ai.commit = false;
    ai.last = i;
  }
  return best === undefined ? center(g, i) : center(g, best);
}

export function runner(game, p, dt) {
  if (!active(p)) return;
  const ai = p.ai, diff = DIFFS[p.human || !game.hunter.human ? 'normal' : game.diff];
  if (ai.held !== game.keysHeld) plan(game, p);
  ai.fear -= dt;
  ai.scan -= dt;
  if (ai.scan <= 0) {
    ai.scan = 0.15 * diff.react;
    look(game, p);
  }
  if (p.skill && (p.skill === 'dash' || (ai.fear > 0 && !game.powerFor(p) && !p.safeT))) {
    ai.useT += dt;
    if (ai.useT >= game.tune.SKILL_DELAY * diff.skill) { game.useSkill(p); ai.useT = 0; }
  } else ai.useT = 0;
  const step = game.tune.RUN_SPEED * dt * diff.runner * (p.dashT ? SKILLS.dash.mult : 1);
  if (!ai.goal || distance(p, ai.goal) < Math.max(0.07, step / 2 + 1e-5) || ai.stuck > 0.15) {
    if (ai.stuck > 0.15) look(game, p);
    ai.goal = waypoint(game, p);
    ai.stuck = 0;
  }
  const { x, y } = p;
  p.theta = Math.atan2(ai.goal.y - y, ai.goal.x - x);
  p.yaw = yawFromTheta(p.theta);
  game.walk(p, 1, 0, dt * diff.runner);
  ai.stuck = Math.hypot(x - p.x, y - p.y) < 1e-5 ? ai.stuck + dt : 0;
}

// Cache both sides of each possible swap until a door or the objective changes.
function routes(game, g) {
  if (game.unlocked) return mapTo(g, game.exit);
  const maps = game.keys.filter((k) => !k.taken).map((k) => mapTo(g, k));
  const best = maps[0];
  for (let j = 1; j < maps.length; j++) for (let i = 0; i < best.length; i++) best[i] = Math.min(best[i], maps[j][i]);
  return best;
}

function delay(game, known, idle) {
  const g = game.grid, ai = game.director;
  if (ai.held !== game.keysHeld || ai.layout !== game.version) {
    ai.held = game.keysHeld;
    ai.layout = game.version;
    ai.changes = new Map();
  }
  let best, high = 0, personal = 0, back, loss = Infinity;
  for (const q of game.gates) {
    if (!game.canSwap(q.n)) continue;
    if (!ai.changes.has(q)) {
      const next = g.clone();
      next.set(q.a.x, q.a.y, +(q.shut === 'b'));
      next.set(q.b.x, q.b.y, +(q.shut === 'a'));
      ai.changes.set(q, routes(game, next));
    }
    const after = ai.changes.get(q);
    let score = 0, human = 0;
    for (const p of known) {
      const i = index(g, p), before = game.routeOf(p);
      if (before < 0 || after[i] < 0) continue;
      score += after[i] - before;
      if (p.id === game.human.id) human = after[i] - before;
    }
    if (human > personal || (human === personal && score > high)) {
      personal = human;
      high = score;
      best = q;
    }
    // Reopen a used route after an idle spell, starting with the least
    // costly reset. A newly open shortcut is a chance to race the next swap.
    if (q.shut === 'a' && -score < loss) { back = q; loss = -score; }
  }
  best ??= idle ? back : null;
  if (best) game.swapGate(best.n);
}

function downhill(g, i, field) {
  let dir = -1, low = field[i];
  for (let d = 0; d < DIRS.length; d++) {
    const j = adjacent(g, i, d);
    if (field[j] >= 0 && field[j] < low) { low = field[j]; dir = d; }
  }
  return dir;
}

export function hunter(game, dt) {
  const ai = game.director, g = game.grid;
  for (const q of game.noises) if (q.n > ai.heard) { ai.heard = q.n; ai.known.set(q.id, q); }
  for (const p of game.runners) {
    if (!active(p)) ai.known.delete(p.id);
    else if (game.seenBy(p)) ai.known.set(p.id, { id: p.id, x: p.x, y: p.y });
  }
  const known = [...ai.known.values()], react = DIFFS[game.hunter.human ? 'normal' : game.diff].react;
  ai.idleT = game.gateCD ? 0 : ai.idleT + dt;
  for (const m of game.monsters) {
    const lane = game.lane(m);
    m.chanceT = lane && (!game.tune.CHARGE_SMART || trapped(game, lane)) ? (m.chanceT || 0) + dt : 0;
    if (m.chanceT > game.tune.CHARGE_REACT * react) game.charge(m.unit);
  }
  if ((ai.actT -= dt) <= 0 && known.length) {
    ai.actT = react;
    if (!game.gateCD) delay(game, known, ai.idleT > game.tune.GATE_WARN);
  }
  if ((ai.thinkT -= dt) <= 0 && known.length && !game.powerT) {
    ai.thinkT = 2.5 * react;
    pincer(game, g, known);
  }
}

// Is there no side way the runner could reach before the rush arrives?
function trapped(game, { id, dir, d, x1, y1 }) {
  const g = game.grid, p = game.players[id], [dx, dy] = DIRS[dir];
  const speed = game.speedOf() * game.tune.CHARGE_MULT, x = Math.floor(p.x), y = Math.floor(p.y);
  for (let k = -2; k <= 6; k++) {
    const tx = x + dx * k, ty = y + dy * k;
    if (g.isWall(tx, ty)) { if (k > 0) break; continue; }
    if (!g.isOpen(tx + dy, ty + dx) && !g.isOpen(tx - dy, ty - dx)) continue;
    // It has to be out of the corridor, not only at the corner.
    const run = (Math.abs(k) + 0.6) / game.tune.RUN_SPEED, rush = game.tune.CHARGE_WIND + (d + k) / speed;
    if (run < rush) return false;
  }
  return true;
}

// One unit follows the runner that is easiest to reach, the other one goes to
// the first point ahead on that runner's way which it can reach in time.
function pincer(game, g, known) {
  const units = game.monsters.filter((m) => m.unit && !m.charge);
  let first, prey, low = Infinity;
  for (const m of units) {
    const d = mapTo(g, m);
    for (const p of known) {
      const v = d[index(g, p)];
      if (v >= 0 && v < low) { low = v; first = m; prey = p; }
    }
  }
  if (!first) return;
  if (!first.target) game.order(first.unit, prey.x, prey.y);
  for (const m of units) {
    if (m === first || m.target) continue;
    const way = routes(game, g), to = mapTo(g, m);
    let i = index(g, prey);
    for (let n = 0; n < 14; n++) {
      const dir = downhill(g, i, way);
      if (dir < 0 || game.exitField[i] <= game.tune.CAMP_R) break;
      i = adjacent(g, i, dir);
      if (to[i] >= 0 && to[i] <= n + 2) break;
    }
    const q = center(g, i);
    game.order(m.unit, q.x, q.y);
  }
}

function leaveExit(game, i) {
  return DIRS.findIndex((_, d) => game.exitField[adjacent(game.grid, i, d)] > game.exitField[i]);
}

// Monsters know only what they see themselves.
export function observe(game, m) {
  m.seen = false;
  if (m.holdT) return;
  const p = nearest(game.runners.filter((p) => game.spots(m, p)), m);
  if (!p) return;
  m.target = { x: p.x, y: p.y };
  m.seen = true;
  if (m.unit && !m.chase && !game.powerT) m.chase = m.turn = true;
}

// Between two centres a monster keeps its direction, or it would oscillate
// across a boundary. Only a new order or a new prey may turn it around there.
function segment(game, m, x, y) {
  if (!m.turn) return m.dir;
  m.turn = false;
  const g = game.grid, goal = m.target || m.goal;
  if (!goal) return m.dir;
  const [dx, dy] = DIRS[m.dir], d = mapTo(g, goal);
  const along = (m.x - x - 0.5) * dx + (m.y - y - 0.5) * dy; // from the centre of its tile
  const next = along > 0 ? [x + dx, y + dy, 1 - along] : [x, y, -along];
  const back = along > 0 ? [x, y, along] : [x - dx, y - dy, 1 + along];
  const cost = ([a, b, s]) => d[b * g.w + a] < 0 ? Infinity : d[b * g.w + a] + s;
  return cost(back) < cost(next) ? (m.dir + 2) % 4 : m.dir;
}

export function direction(game, m, x, y) {
  const g = game.grid, i = y * g.w + x;
  if (Math.hypot(m.x - x - 0.5, m.y - y - 0.5) > 1e-4 && m.dir >= 0) return segment(game, m, x, y);
  m.turn = false;
  const commanded = m.unit && game.hunter.human;
  if (m.campT >= game.tune.CAMP_T / 2 && !commanded) {
    const out = leaveExit(game, i);
    if (out !== -1) return out;
  }
  if (m.seen && index(g, m.target) === i && !game.powerT) { // on its heels: follow within the tile
    const dx = m.target.x - x - 0.5, dy = m.target.y - y - 0.5;
    const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 0 : 2) : dy > 0 ? 1 : 3;
    if (!g.t[adjacent(g, i, dir)]) return dir;
    return -1; // it stands in a corner of this very tile
  }
  if (m.target && (index(g, m.target) === i || g.t[index(g, m.target)])) {
    m.target = null;
    if (m.chase) { m.chase = false; m.goal = game.units[m.unit - 1].goal = null; }
  }
  if (m.goal && (!m.target || m.obey)) {
    const dir = downhill(g, i, mapTo(g, m.goal));
    if (dir >= 0 || index(g, m.goal) === i) return dir;
    m.goal = null;
  }
  if (!m.patrol || index(g, m.patrol) === i) m.patrol = game.rng.pick(game.cells);
  const target = m.target || m.patrol, d = mapTo(g, target);
  if (game.powerT && m.target) {
    const exits = [0, 1, 2, 3].filter((dir) => d[adjacent(g, i, dir)] > d[i]);
    if (exits.length) return exits.includes(m.dir) ? m.dir : game.rng.pick(exits);
  }
  const dir = downhill(g, i, d);
  return dir >= 0 ? dir : DIRS.findIndex((_, k) => !g.t[adjacent(g, i, k)]);
}
