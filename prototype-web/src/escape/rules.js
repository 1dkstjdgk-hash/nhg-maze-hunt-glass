// Screen-free rules for the escape mode. Positions are in tiles, timers in seconds.
import { CFG } from '../config.js';
import { SEATS, DIR_ANGLE } from '../rules.js';
import { tuneFor, nextTwist } from './floors.js';
import { makeRng } from '../rng.js';
import { SHAPES } from '../shapes.js';
import { planProps } from '../props.js';
import { DIRS, generateMaze, bfs4 } from '../maze.js';
import { moveFree, moveOnRails, yawFromTheta } from '../movement.js';
import { hasLOS, inCone } from '../vision.js';
import { SKILLS, SKILL_IDS } from '../skills.js';
import { DIFFS } from '../settings.js';
import * as Bots from './bots.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const center = (p) => ({ x: p.x + 0.5, y: p.y + 0.5 });
const idx = (g, p) => Math.floor(p.y) * g.w + Math.floor(p.x);
const field = (g, p) => bfs4(g, Math.floor(p.x), Math.floor(p.y));
const tick = (v, dt) => v <= dt + 1e-9 ? 0 : v - dt;
const active = (p) => p.alive && !p.escaped;
const other = (side) => side === 'a' ? 'b' : 'a';

// Each new opening closes a cycle in a shortest-path tree. Protect the rest of
// that cycle from later cuts, so every removed edge always has its own detour.
function gatesFor(g, exit, starts, rng, tune) {
  const d = field(g, exit), parent = new Int32Array(d.length).fill(-1);
  const steps = [1, g.w, -1, -g.w], tile = (i) => ({ x: i % g.w, y: Math.floor(i / g.w) });
  for (let i = 0; i < d.length; i++) if (d[i] > 0) parent[i] = steps.map((s) => i + s).find((j) => d[j] === d[i] - 1);
  const traffic = new Uint8Array(d.length);
  for (const p of starts) for (let i = idx(g, p); i >= 0; i = parent[i]) traffic[i]++;
  const choices = [];
  for (let i = 0; i < d.length; i++) {
    const b = tile(i);
    if (!g.inner[i] || !g.t[i] || (b.x + b.y) % 2 !== 1) continue;
    const s = b.x % 2 ? g.w : 1;
    let u = i - s, v = i + s;
    if (Math.min(d[u], d[v]) < tune.EXIT_CLEAR) continue;
    const path = [];
    while (u !== v) {
      if (d[u] < d[v]) [u, v] = [v, u];
      if (d[u] % 2) path.push(u);
      u = parent[u];
    }
    const cuts = path.filter((j) => d[j] > tune.EXIT_CLEAR && dist(tile(j), b) >= 3);
    if (!cuts.length) continue;
    // A cut close to the common ancestor sends traffic around the long side.
    cuts.sort((a, b) => traffic[b] - traffic[a] || d[a] - d[b]);
    choices.push({ path, cuts, b, score: traffic[cuts[0]] * 4 + rng.next() * 4 });
  }
  const gates = [], protectedEdges = new Set(), cuts = new Set(), open = g.clone();
  for (const { path, cuts: candidates, b } of choices.sort((a, b) => b.score - a.score)) {
    if (path.some((j) => cuts.has(j))) continue;
    const trial = g.clone();
    trial.set(b.x, b.y, 0);
    const cut = candidates.find((j) => {
      if (protectedEdges.has(j)) return false;
      trial.t[j] = 1;
      const after = field(trial, exit);
      trial.t[j] = 0;
      return after.some((v, i) => d[i] >= 0 && v - d[i] >= tune.GATE_DETOUR);
    });
    if (cut === undefined) continue;
    open.set(b.x, b.y, 0);
    const shortest = field(open, exit);
    if (shortest[cut] <= tune.EXIT_CLEAR || shortest[idx(g, b)] <= tune.EXIT_CLEAR ||
        gates.some((q) => [q.a, q.b].some((p) => shortest[idx(g, p)] <= tune.EXIT_CLEAR))) {
      open.set(b.x, b.y, 1);
      continue;
    }
    cuts.add(cut);
    for (const j of path) protectedEdges.add(j);
    gates.push({ n: gates.length + 1, a: tile(cut), b, shut: 'b', warnT: 0, cd: 0 });
    if (gates.length === tune.GATE_PAIRS) break;
  }
  return { gates, baseGrid: open };
}

function layout(shape, rng, tune) {
  let best;
  for (let attempt = 0; attempt < 48; attempt++) {
    const grid = generateMaze({ ...SHAPES[shape], cells: tune.SHAPES[shape] }, tune.BRAID, rng);
    const cells = rng.shuffle(grid.cellTiles());
    const edge = cells.filter(({ x, y }) => DIRS.some(([dx, dy]) => !grid.inner[(y + dy) * grid.w + x + dx]) &&
      DIRS.filter(([dx, dy]) => grid.isOpen(x + dx, y + dy)).length === 1);
    if (!edge.length) continue;
    const exit = center(edge[0]), d = field(grid, exit);
    const pool = cells.filter((p) => d[idx(grid, p)] >= tune.EXIT_PATH_MIN);
    let starts, score = -Infinity;
    for (const a of pool) {
      const group = [a];
      while (group.length < SEATS.length - 1) {
        let pick, high = -Infinity;
        for (const b of pool) {
          const gap = Math.min(...group.map((p) => dist(p, b)));
          if (gap < grid.cells / 2) continue;
          const value = gap - 2 * Math.abs(d[idx(grid, b)] - d[idx(grid, a)]);
          if (value > high) { high = value; pick = b; }
        }
        if (!pick) break;
        group.push(pick);
      }
      if (group.length < SEATS.length - 1) continue;
      const ds = group.map((p) => d[idx(grid, p)]);
      if (Math.max(...ds) > Math.min(...ds) * 1.1) continue;
      const value = Math.min(...ds) - 3 * (Math.max(...ds) - Math.min(...ds));
      if (value > score) { score = value; starts = group.map(center); }
    }
    if (!starts) continue;
    const result = { grid, cells, exit, starts: rng.shuffle(starts), ...gatesFor(grid, exit, starts, rng, tune) };
    if (!best || best.gates.length < result.gates.length) best = result;
    if (best.gates.length === tune.GATE_PAIRS) break;
  }
  if (!best) throw new Error('No escape layout for ' + shape);
  return best;
}

export class EscapeRules {
  constructor({ role = 'runner', diff = 'normal', shape = 'mix', seed, floor = 1, twist, lastTwist, perk = null } = {}) {
    Object.assign(this, { role, diff, shapeMode: shape, initialSeed: seed, floor, fixedTwist: twist, lastTwist, perk, tune: tuneFor(role, floor, twist, diff, perk) });
  }

  emit() {}
  drivePeople() {}

  newRound(seed = this.initialSeed ?? Math.random() * 2 ** 32) {
    this.seed = seed >>> 0;
    this.initialSeed = undefined;
    const rng = (this.rng = makeRng(this.seed));
    this.twist = this.floor < 3 ? null : this.fixedTwist !== undefined ? this.fixedTwist : nextTwist(this.lastTwist, makeRng(this.seed ^ 0xa12cf), this.floor);
    this.tune = tuneFor(this.role, this.floor, this.twist, this.diff, this.perk);
    this.lastTwist = this.twist;
    this.shape = this.shapeMode === 'mix' ? rng.pick(Object.keys(this.tune.SHAPES)) : this.shapeMode;
    Object.assign(this, layout(this.shape, rng, this.tune));
    this.theme = 'site';
    const closed = this.grid.clone();
    for (const { a } of this.gates) closed.set(a.x, a.y, 1);
    this.plan = planProps(this.theme, closed, rng);
    this.grid.solids = this.plan.solids;
    const h = this.role === 'hunter' ? 0 : SEATS.length - 1;
    this.players = SEATS.map((seat, id) => ({
      ...seat, id, human: id === 0, role: id === h ? 'hunter' : 'runner', hidden: id === h,
      x: 0, y: 0, vx: 0, vy: 0, dir: -1, theta: 0, yaw: 0, pitch: 0, alive: true, escaped: false,
      lives: this.tune.LIVES, noiseT: 0, safeT: 0, skill: null, dashT: 0, shieldT: 0, dazeT: 0, walked: 0,
    }));
    this.human = this.players[0];
    this.hunter = this.players[h];
    this.runners = this.players.filter((p) => p !== this.hunter);
    this.runners.forEach((p, i) => {
      Object.assign(p, this.starts[i], { noiseT: 1 + i });
      p.theta = DIR_ANGLE[DIRS.findIndex(([dx, dy]) => this.grid.isOpen(Math.floor(p.x) + dx, Math.floor(p.y) + dy))];
      p.yaw = yawFromTheta(p.theta);
    });
    Object.assign(this, { state: 'memo', t: 0, result: null, gateCD: 0, powerT: 0, teamPowerT: 0, monsters: [], noises: [], noiseN: 0,
      objN: 0, wildN: this.tune.UNITS, wildT: this.tune.MONSTER_EVERY, eagerT: 0, version: 0, orbT: this.tune.ORB_RESPAWN, powerSpawnT: this.tune.POWER_RESPAWN,
      trail: [], keys: [], keysHeld: 0, unlocked: false,
      stats: { swaps: 0, bites: 0, charges: 0, hits: 0, monstersEaten: 0, powers: 0, skills: 0 },
      units: Array.from({ length: this.tune.UNITS }, (_, i) => ({ n: i + 1, goal: null, backT: 0 })),
      objects: { orbs: [], powers: [], smokes: [], traps: [], portals: [], portalCD: 0 },
    });
    this.exitField = field(this.grid, this.exit);
    this.placeKeys();
    for (let i = 0; i < this.tune.POWER_N; i++) this.spawn(true);
    for (let i = 0; i < this.tune.ORBS; i++) this.spawn(false, this.starts[i]);
    Bots.init(this);
  }

  // Prefer a different approach to the exit for each key. Cell centres are
  // permanent floor, including when every gate has swapped.
  placeKeys() {
    const g = this.grid, starts = this.starts.map((s) => field(g, s));
    const fields = [this.exitField, ...starts];
    for (let n = 1; n <= this.tune.KEYS; n++) {
      let best, score = -Infinity;
      const start = this.starts[(n - 1) % this.starts.length], from = starts[(n - 1) % starts.length];
      for (const cell of this.cells) {
        const i = idx(g, cell), gap = Math.min(...fields.map((d) => d[i]));
        if (!gap) continue;
        const extra = from[i] + this.exitField[i] - this.exitField[idx(g, start)];
        const value = Math.min(gap, this.tune.KEY_GAP) * 4 - extra / 2;
        if (value > score) { score = value; best = cell; }
      }
      this.keys.push({ ...center(best), n, taken: false });
      fields.push(field(g, best));
    }
    this.keyFields = fields.slice(1 + starts.length);
  }

  refreshRoutes() {
    this.exitField = field(this.grid, this.exit);
    this.keyFields = this.keys.map((k) => field(this.grid, k));
  }

  routeOf(p) {
    const i = idx(this.grid, p);
    if (this.unlocked) return this.exitField[i];
    let d = Infinity;
    for (const k of this.keys) if (!k.taken) d = Math.min(d, this.keyFields[k.n - 1][i]);
    return d;
  }

  spawn(power, start) {
    const { orbs, powers } = this.objects;
    const avoid = [this.exit, ...this.keys, ...this.runners.filter(active), ...powers, ...orbs];
    let best, gap = -Infinity;
    const from = start && field(this.grid, start);
    for (const cell of this.rng.shuffle(this.cells)) {
      const q = center(cell), d = Math.min(...avoid.map((p) => dist(q, p)));
      if (!d) continue;
      // Put a first tactical choice on the way to a key for each spawn.
      const steps = start && from[idx(this.grid, q)];
      const score = start ? -Math.abs(steps - this.tune.GATE_DETOUR) - (steps + this.routeOf(q) - this.routeOf(start)) : d;
      if (score > gap) { best = q; gap = score; }
      if (!start && d >= (power ? this.tune.MONSTER_GAP : this.tune.EXIT_CLEAR)) break;
    }
    best.n = ++this.objN;
    if (power) powers.push(best);
    else {
      const missing = SKILL_IDS.filter((id) => !orbs.some((o) => o.kind === id));
      orbs.push({ ...best, kind: this.rng.pick(missing.length ? missing : SKILL_IDS) });
    }
  }

  walk(p, f, s, dt) {
    if (this.state !== 'hunt' || p.role !== 'runner' || !active(p) || (!f && !s)) return;
    const speed = this.tune.RUN_SPEED * (p.dashT > 0 ? SKILLS.dash.mult : 1) / Math.hypot(f, s);
    const c = Math.cos(p.theta), sn = Math.sin(p.theta);
    moveFree(p, (c * f - sn * s) * speed, (sn * f + c * s) * speed, dt, this.grid, CFG.PLAYER_R);
  }

  useSkill(p) {
    const s = SKILLS[p.skill];
    if (!s || this.state !== 'hunt' || !active(p) || p.role !== 'runner') return;
    p.skill = null;
    this.stats.skills++;
    this.noise(p, 'skill');
    if (s.id === 'dash') {
      p.dashT = p.startDash ?? s.time;
      p.startDash = null;
    }
    if (s.id === 'shield') p.shieldT = s.time;
    if (s.id === 'smoke') this.objects.smokes.push({ x: p.x, y: p.y, r: s.r, t: s.time, n: ++this.objN });
    if (s.id === 'trap') this.objects.traps.push({ x: p.x, y: p.y, r: 0.9, arm: s.arm, n: ++this.objN });
    this.emit('skill', { id: p.id, kind: s.id, x: p.x, y: p.y });
  }

  canSwap(n) {
    const q = this.gates[n - 1];
    return this.state === 'hunt' && !this.gateCD && !!q && !q.cd && !q.warnT;
  }

  swapGate(n) {
    if (!this.canSwap(n)) return false;
    const others = this.tune.QUAKE ? this.gates.filter((q) => q.n !== n && this.canSwap(q.n)) : [];
    this.warnGate(n);
    if (others.length) this.warnGate(this.rng.pick(others).n);
    return true;
  }

  warnGate(n) {
    const q = this.gates[n - 1], rush = this.tune.TIME - this.t <= this.tune.RUSH;
    this.gateCD = rush ? this.tune.GATE_CD_RUSH : this.tune.GATE_CD;
    q.cd = rush ? this.tune.GATE_PAIR_CD_RUSH : this.tune.GATE_PAIR_CD;
    q.warnT = this.tune.GATE_WARN;
    q.hold = 0;
    this.emit('warn', { n, a: q.a, b: q.b, shut: q.shut });
  }

  updateGates(dt) {
    this.gateCD = tick(this.gateCD, dt);
    for (const q of this.gates) {
      q.cd = tick(q.cd, dt);
      if (!q.warnT) continue;
      if (!q.hold && (q.warnT = tick(q.warnT, dt))) continue;
      const side = other(q.shut), { x, y } = q[side];
      const overlaps = (p, r) => Math.hypot(Math.max(0, Math.abs(p.x - x - 0.5) - 0.5), Math.max(0, Math.abs(p.y - y - 0.5) - 0.5)) <= r;
      if (this.runners.some((p) => active(p) && overlaps(p, CFG.PLAYER_R)) || this.monsters.some((m) => overlaps(m, this.tune.MONSTER_R))) {
        if (!q.hold) q.hold = this.tune.GATE_HOLD;
        else q.hold = tick(q.hold, dt);
        q.warnT = q.hold ? 0.01 : 0;
        if (!q.hold) this.emit('calloff', { n: q.n });
        continue;
      }
      this.grid.set(x, y, 1);
      // A rail follower may have just left the adjacent centre without
      // touching the door yet. Return it to the decision point in that case.
      for (const m of this.monsters) {
        const cx = Math.floor(m.x) + 0.5, cy = Math.floor(m.y) + 0.5;
        if (Math.hypot(m.x - x - 0.5, m.y - y - 0.5) < 1) { m.x = cx; m.y = cy; }
      }
      this.grid.set(q[q.shut].x, q[q.shut].y, 0);
      q.shut = side;
      q.warnT = q.hold = 0;
      this.version++;
      this.refreshRoutes();
      for (const u of this.units) if (u.goal && this.grid.t[idx(this.grid, u.goal)]) { // the door shut on the place it was sent to
        u.goal = this.nearestOpen(u.goal.x, u.goal.y);
        const m = this.unit(u.n);
        if (m) m.goal = u.goal;
      }
      this.stats.swaps++;
      this.emit('swap', { n: q.n, a: q.a, b: q.b, shut: side });
    }
  }

  sees(a, b) {
    if (!hasLOS(this.grid, a.x, a.y, b.x, b.y)) return false;
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    return l2 < 0.64 || !this.objects.smokes.some((s) => {
      const u = Math.max(0, Math.min(1, ((s.x - a.x) * dx + (s.y - a.y) * dy) / l2));
      return Math.hypot(a.x + dx * u - s.x, a.y + dy * u - s.y) < s.r * 0.85;
    });
  }

  spots(m, p) {
    return active(p) && !m.birthT && !m.asleep && inCone(m.x, m.y, m.theta, p.x, p.y, Math.PI / 2, this.tune.MONSTER_SEE) && this.sees(m, p);
  }

  seenBy(p) { return this.monsters.some((m) => this.spots(m, p)); }

  /** Something the hunter hears: it shows on the map for a moment. */
  noise(p, kind) {
    const q = { n: ++this.noiseN, id: p.id, x: p.x, y: p.y, t: this.t, kind };
    this.noises.push(q);
    this.emit('noise', q);
  }

  /* ---------- the hunter's monsters ---------- */

  unit(n) { return this.monsters.find((m) => m.unit === n); }

  /** Puts a monster far from every runner, from the exit and from the other monsters. */
  release(unit) {
    const g = this.grid, exit = this.exitField, paths = this.runners.filter(active).map((p) => field(g, p));
    let best, gap = -Infinity;
    for (const cell of this.rng.shuffle(this.cells)) {
      const i = idx(g, cell), q = center(cell);
      if (exit[i] <= this.tune.EXIT_CLEAR || this.monsters.some((m) => dist(m, q) < 1)) continue;
      const near = Math.min(...paths.map((d) => d[i]));
      const d = Math.min(near, this.tune.MONSTER_GAP) * 100 + Math.min(this.tune.MONSTER_GAP, ...this.monsters.map((m) => dist(m, q)));
      if (d > gap) { best = q; gap = d; }
    }
    if (!best) return;
    const dir = DIRS.findIndex(([dx, dy]) => g.isOpen(Math.floor(best.x) + dx, Math.floor(best.y) + dy));
    const n = unit || ++this.wildN;
    this.monsters.push({ ...best, n, unit, dir, theta: DIR_ANGLE[dir], birthT: this.tune.MONSTER_BIRTH, stunT: 0, campT: 0, asleep: false,
      goal: unit ? this.units[unit - 1].goal : null, target: null, chase: false, holdT: 0, lookT: 0, cd: 0, charge: null });
    this.emit('summon', { ...best, n });
  }

  updateUnits(dt) {
    for (const u of this.units) {
      if (this.unit(u.n)) continue;
      if (!(u.backT = tick(u.backT, dt))) this.release(u.n);
    }
    const wild = this.monsters.filter((m) => !m.unit).length;
    if (wild < this.tune.MONSTER_MAX - this.tune.UNITS && !(this.wildT = tick(this.wildT, dt))) {
      this.wildT = this.tune.MONSTER_EVERY;
      this.release(0);
    }
    if (this.eagerT) {
      if (this.charge()) this.eagerT = 0;
      else this.eagerT = tick(this.eagerT, dt);
    }
  }

  nearestOpen(x, y) {
    const g = this.grid;
    let best, gap = Infinity;
    for (let i = 0; i < g.t.length; i++) {
      if (this.exitField[i] < 0) continue;
      const q = { x: i % g.w + 0.5, y: Math.floor(i / g.w) + 0.5 }, d = Math.hypot(x - q.x, y - q.y);
      if (d < gap) { best = q; gap = d; }
    }
    return best;
  }

  /** Sends unit n to the open tile closest to (x, y). A unit that is away gets the order when it is back. */
  order(n, x, y) {
    const u = this.units[n - 1];
    if (this.state !== 'hunt' || !u || !Number.isFinite(x) || !Number.isFinite(y)) return false;
    const goal = (u.goal = this.nearestOpen(x, y));
    const m = this.unit(n);
    if (m) Object.assign(m, { goal, target: null, chase: false, turn: true, holdT: m.chase ? this.tune.ORDER_HOLD : 0, obey: this.powerT > 0 });
    this.emit('order', { n, ...goal });
    return true;
  }

  /** The way a monster takes to where it was sent, as tile centres. */
  pathOf(m) {
    const g = this.grid;
    if (!m?.goal || m.chase || m.charge) return [];
    const key = `${this.version}/${m.goal.x}/${m.goal.y}`;
    if (m.wayKey !== key) { m.wayKey = key; m.way = field(g, m.goal); }
    const path = [];
    let i = idx(g, m);
    while (m.way[i] > 0) {
      i = [1, g.w, -1, -g.w].map((s) => i + s).find((j) => m.way[j] === m.way[i] - 1);
      path.push({ x: i % g.w + 0.5, y: Math.floor(i / g.w) + 0.5 });
    }
    return path;
  }

  etaOf(m) { return this.pathOf(m).length / this.speedOf(m); }

  speedOf() {
    const [lo, hi] = this.tune.MONSTER_SPEED, factor = this.hunter.human ? 1 : DIFFS[this.diff].hunter;
    return this.tune.RUN_SPEED * (this.powerT ? this.tune.POWER_SPEED : lo + (hi - lo) * this.t / this.tune.TIME) * factor;
  }

  /** The corridor a unit could rush down right now, or null. */
  lane(m) {
    if (this.state !== 'hunt' || !m?.unit || m.birthT || m.stunT || m.asleep || m.cd || m.charge || this.powerT) return null;
    const g = this.grid, tx = Math.floor(m.x), ty = Math.floor(m.y);
    let found = null, near = this.tune.CHARGE_MAX;
    for (const p of this.runners) {
      if (!active(p) || p.safeT) continue;
      const dx = p.x - m.x, dy = p.y - m.y, d = Math.max(Math.abs(dx), Math.abs(dy));
      if (d < this.tune.CHARGE_MIN || d > near) continue;
      const row = Math.floor(p.y) === ty, column = Math.floor(p.x) === tx;
      if (row === column || !this.spots(m, p)) continue;
      const dir = DIRS.findIndex(([x, y]) => row ? x === Math.sign(dx) && !y : y === Math.sign(dy) && !x);
      let n = 0;
      while (n < this.tune.CHARGE_LANE && g.isOpen(tx + DIRS[dir][0] * (n + 1), ty + DIRS[dir][1] * (n + 1))) n++;
      if (n < Math.abs(row ? Math.floor(p.x) - tx : Math.floor(p.y) - ty)) continue;
      near = d;
      found = { id: p.id, dir, d, x0: tx + 0.5, y0: ty + 0.5, x1: tx + 0.5 + DIRS[dir][0] * n, y1: ty + 0.5 + DIRS[dir][1] * n };
    }
    return found;
  }

  /** Lets a unit rush: the given one, or the one closest to its runner. */
  charge(n) {
    let m, lane;
    for (const q of this.monsters) {
      const l = (!n || q.unit === n) && this.lane(q);
      if (l && (!lane || l.d < lane.d)) { m = q; lane = l; }
    }
    if (!m) return false;
    const { dir, x0, y0, x1, y1 } = lane;
    Object.assign(m, { charge: { w: this.tune.CHARGE_WIND, dir, x0, y0, x1, y1 }, cd: this.tune.CHARGE_CD, dir, theta: DIR_ANGLE[dir] });
    this.stats.charges++;
    this.emit('roar', { n: m.n, x: m.x, y: m.y, dir, x1, y1 });
    return true;
  }

  /** The hunter's key: a press just before the chance comes still counts. */
  tryCharge() {
    if (this.state !== 'hunt') return false;
    if (this.charge()) return true;
    this.eagerT = this.tune.CHARGE_EARLY;
    return false;
  }

  rush(m, dt) {
    const c = m.charge, [dx, dy] = DIRS[c.dir];
    if (c.w > 0) {
      // It may have been between two tiles when it turned: step into the middle of the corridor.
      if (dx) m.y += Math.max(-dt, Math.min(dt, c.y0 - m.y));
      else m.x += Math.max(-dt, Math.min(dt, c.x0 - m.x));
      if ((c.w = tick(c.w, dt))) return;
      if (dx) m.y = c.y0;
      else m.x = c.x0;
      this.emit('charge', { n: m.n, x: m.x, y: m.y, dir: c.dir, x1: c.x1, y1: c.y1 });
      return;
    }
    const left = (c.x1 - m.x) * dx + (c.y1 - m.y) * dy, step = Math.min(left, this.speedOf(m) * this.tune.CHARGE_MULT * dt);
    const x = m.x + dx * step, y = m.y + dy * step;
    if (this.grid.isWall(Math.floor(x + dx * 0.49), Math.floor(y + dy * 0.49))) { // a door shut in its way
      m.x = Math.floor(m.x) + 0.5;
      m.y = Math.floor(m.y) + 0.5;
    } else {
      m.x = x;
      m.y = y;
      if (step < left - 1e-6) return;
      m.x = c.x1;
      m.y = c.y1;
    }
    Object.assign(m, { charge: null, stunT: this.tune.CHARGE_MISS });
    this.emit('crash', { n: m.n, x: m.x, y: m.y });
  }

  /** What unit n is doing, for the screens. */
  unitState(n) {
    const m = this.unit(n), backT = this.units?.[n - 1]?.backT ?? 0;
    let state;
    if (!m) state = this.state === 'hunt' ? 'back' : 'off';
    else if (m.birthT) state = 'birth';
    else if (m.asleep) state = 'sleep';
    else if (m.stunT) state = 'stun';
    else if (this.powerT) state = 'afraid';
    else if (m.charge) state = m.charge.w > 0 ? 'roar' : 'charge';
    else if (this.lane(m)) state = 'ready';
    else if (m.chase) state = 'chase';
    else if (m.goal) state = m.dir < 0 ? 'wait' : 'go';
    else state = 'roam';
    return { n, m: m ?? null, state, backT, cd: m?.cd ?? 0 };
  }

  moveMonster(m, dt) {
    for (const key of ['birthT', 'stunT', 'cd', 'holdT']) m[key] = tick(m[key], dt);
    if (m.asleep) {
      if (m.stunT) return;
      m.asleep = false;
    }
    if (this.exitField[idx(this.grid, m)] > this.tune.CAMP_R) m.campT = 0;
    else if ((m.campT += dt) + 1e-9 >= this.tune.CAMP_T && !m.charge) {
      m.campT = 0;
      m.asleep = true;
      m.stunT = this.tune.CAMP_SLEEP;
      this.emit('sleep', { n: m.n, x: m.x, y: m.y });
    }
    if (this.powerT) Object.assign(m, { charge: null, chase: false });
    else m.obey = false;
    if (m.birthT || m.stunT) return;
    if (m.charge) { this.rush(m, dt); return; }
    Bots.observe(this, m);
    moveOnRails(m, this.speedOf(m) * dt, this.grid, (x, y) => Bots.direction(this, m, x, y));
    if (m.dir >= 0) {
      m.theta = DIR_ANGLE[m.dir];
      m.lookT = this.tune.LOOK_EVERY;
    } else if (!(m.lookT = tick(m.lookT, dt))) { // on guard: one corridor after the other
      m.lookT = this.tune.LOOK_EVERY;
      const now = DIR_ANGLE.findIndex((a) => Math.abs(a - m.theta) < 1e-6);
      for (let k = 1; k <= 4; k++) {
        const [dx, dy] = DIRS[(now + k) % 4];
        if (!this.grid.isOpen(Math.floor(m.x) + dx, Math.floor(m.y) + dy)) continue;
        m.theta = DIR_ANGLE[(now + k) % 4];
        break;
      }
    }
  }

  pickups(p) {
    const o = this.objects, near = (q) => dist(q, p) < this.tune.PICK_R;
    const key = this.keys.find((k) => !k.taken && near(k));
    if (key) {
      key.taken = true;
      this.keysHeld++;
      this.noise(p, 'key');
      this.emit('key', { id: p.id, n: key.n, x: key.x, y: key.y, held: this.keysHeld });
      if (this.keysHeld >= this.tune.KEYS_NEED) {
        this.unlocked = true;
        for (const k of this.keys) k.taken = true;
        this.emit('unlock', {});
      }
    }
    const i = o.powers.findIndex(near);
    if (i >= 0) {
      o.powers.splice(i, 1);
      this.teamPowerT = this.tune.TEAM_POWER_T;
      this.powerT = this.tune.POWER_T;
      this.stats.powers++;
      this.emit('power', { id: p.id });
    }
    const j = o.orbs.findIndex(near);
    if (!p.skill && j >= 0) {
      p.skill = o.orbs.splice(j, 1)[0].kind;
      this.emit('orb', { id: p.id });
    }
  }

  contact(m) {
    if (m.birthT) return;
    const o = this.objects, trap = o.traps.findIndex((q) => !q.arm && dist(q, m) <= SKILLS.trap.r);
    const { x, y, n } = m;
    if (trap >= 0 && !m.asleep) {
      o.traps.splice(trap, 1);
      m.charge = null;
      m.stunT = SKILLS.trap.slowT;
      this.emit('trap', { n, x, y });
    }
    for (const p of this.runners) {
      const gap = dist(p, m);
      if (!active(p) || gap > (idx(this.grid, p) === idx(this.grid, m) ? this.tune.CORNER_R : this.tune.MONSTER_R)) continue;
      const id = p.id;
      if (this.powerFor(p)) {
        this.monsters.splice(this.monsters.indexOf(m), 1);
        if (m.unit) Object.assign(this.units[m.unit - 1], { goal: null, backT: this.tune.UNIT_BACK });
        this.stats.monstersEaten++;
        this.emit('eaten', { id, n, x, y });
        return;
      }
      if (p.safeT || m.stunT) continue;
      const charged = !!m.charge && !m.charge.w;
      m.stunT = charged && !p.shieldT ? this.tune.CHARGE_HIT : this.tune.MONSTER_STUN;
      m.charge = null;
      if (p.shieldT) {
        p.shieldT = 0;
        this.emit('block', { id, x: p.x, y: p.y });
        continue;
      }
      p.lives--;
      p.safeT = this.tune.SAFE_T;
      p.dashT = Math.max(p.dashT, this.tune.BITE_DASH);
      this.stats.bites++;
      if (charged) this.stats.hits++;
      this.emit('bite', { id, n, x: p.x, y: p.y, lives: p.lives, charged });
      if (!p.lives) {
        p.alive = false;
        this.emit('out', { id, x: p.x, y: p.y });
      }
    }
  }

  powerFor(p) { return this.perk === 'power' && p !== this.human ? this.teamPowerT : this.powerT; }

  skipMemo() {
    if (this.state === 'memo') this.update(this.tune.MEMO);
  }

  compass() {
    if (this.perk !== 'compass' || this.state !== 'hunt' || this.t + 1e-9 < 3 ||
        (this.t + 1e-9 - 3) % 12 >= 2.5) return null;
    if (this.unlocked) return { x: this.exit.x, y: this.exit.y, kind: 'exit' };
    const target = this.keys.filter((k) => !k.taken).sort((a, b) => dist(this.human, a) - dist(this.human, b))[0];
    return target ? { x: target.x, y: target.y, kind: 'key' } : null;
  }

  update(dt) {
    if (this.state === 'over' || !(dt > 0)) return;
    this.t += dt;
    if (this.state !== 'hunt') {
      const delay = { memo: this.tune.MEMO, drop: this.tune.DROP, end: this.tune.END_WAIT }[this.state];
      if (this.t + 1e-9 < delay) return;
      this.state = { memo: 'drop', drop: 'hunt', end: 'over' }[this.state];
      this.t = 0;
      if (this.state === 'hunt') {
        if (this.perk === 'dash') Object.assign(this.human, { skill: 'dash', startDash: this.tune.START_DASH });
        this.updateUnits(0);
      }
      if (this.state !== 'over') this.emit(this.state, {});
      return;
    }

    this.updateGates(dt);
    this.trail = this.trail.filter((q) => this.t - q.t + 1e-9 < this.tune.TRAIL_DELAY + this.tune.TRAIL_SHOW);
    this.updateUnits(dt);
    this.teamPowerT = tick(this.teamPowerT, dt);
    if (this.powerT && !(this.powerT = tick(this.powerT, dt))) this.emit('powerend', {});
    this.noises = this.noises.filter((q) => this.t - q.t + 1e-9 < this.tune.PING_SHOW);
    const o = this.objects;
    o.smokes = o.smokes.filter((s) => (s.t = tick(s.t, dt)));
    for (const q of o.traps) q.arm = tick(q.arm, dt);
    if (o.orbs.length < this.tune.ORBS && !(this.orbT = tick(this.orbT, dt))) { this.spawn(false); this.orbT = this.tune.ORB_RESPAWN; }
    if (o.powers.length < this.tune.POWER_N && !(this.powerSpawnT = tick(this.powerSpawnT, dt))) { this.spawn(true); this.powerSpawnT = this.tune.POWER_RESPAWN; }
    for (const p of this.runners) {
      for (const key of ['safeT', 'shieldT', 'dashT']) p[key] = tick(p[key], dt);
      p.px = p.x;
      p.py = p.y;
    }
    this.drivePeople(dt);
    if (!this.hunter.human) Bots.hunter(this, dt);
    for (const p of this.runners) if (active(p)) {
      if (!p.human) Bots.runner(this, p, dt);
      p.vx = (p.x - p.px) / dt;
      p.vy = (p.y - p.py) / dt;
      const step = Math.hypot(p.x - p.px, p.y - p.py);
      p.walked += step;
      if (step > 1e-4 && !(p.noiseT = tick(p.noiseT, dt))) {
        p.noiseT = this.tune.NOISE_EVERY;
        this.noise(p, 'step');
      }
      if (p.walked >= 1) {
        p.walked -= 1;
        this.trail.push({ id: p.id, x: p.x, y: p.y, theta: p.theta, t: this.t });
      }
      this.pickups(p);
    }
    if (this.unlocked) for (const p of this.runners) {
      if (active(p) && dist(p, this.exit) <= this.tune.EXIT_R) {
        p.hidden = p.escaped = true;
        this.emit('escape', { id: p.id, x: p.x, y: p.y });
      }
    }
    for (const m of [...this.monsters]) {
      this.moveMonster(m, dt);
      this.contact(m);
    }
    this.decide();
  }

  decide() {
    const me = this.human;
    if (me.role === 'runner' && !active(me)) this.finish(me.escaped ? 'escaped' : 'caught');
    else if (me.role === 'hunter' && this.runners.filter((p) => p.escaped).length >= this.tune.RUNNERS_TO_WIN) this.finish('lost');
    else if (me.role === 'hunter' && this.runners.filter((p) => p.alive).length < this.tune.RUNNERS_TO_WIN) this.finish('stopped');
    else if (!this.runners.some(active)) this.finish('all');
    else if (this.t + 1e-9 >= this.tune.TIME) this.finish('time');
  }

  finish(reason) {
    const escaped = this.runners.filter((p) => p.escaped).length;
    const win = this.human.role === 'runner' ? this.human.escaped : escaped < this.tune.RUNNERS_TO_WIN;
    this.result = { win, escaped, reason, time: Math.min(this.tune.TIME, this.t) };
    this.state = 'end';
    this.t = 0;
    this.emit('end', this.result);
  }
}
