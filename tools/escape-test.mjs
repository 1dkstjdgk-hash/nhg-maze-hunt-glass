// node tools/escape-test.mjs [rounds per role and difficulty, default 200]
import assert from 'node:assert/strict';
import { EscapeRules } from '../prototype-web/src/escape/rules.js';
import { TWISTS, tuneFor, PERKS, nextTwist } from '../prototype-web/src/escape/floors.js';
import { makeRng } from '../prototype-web/src/rng.js';
import { ESC } from '../prototype-web/src/escape/config.js';
import * as Bots from '../prototype-web/src/escape/bots.js';
import { CFG } from '../prototype-web/src/config.js';
import { bfs4, DIRS } from '../prototype-web/src/maze.js';
import { DIFFS } from '../prototype-web/src/settings.js';

const n = Number(process.argv[2] ?? 200);
assert(Number.isSafeInteger(n) && n > 0, 'Expected a positive integer');
const tile = (g, p) => Math.floor(p.y) * g.w + Math.floor(p.x);
const field = (g, p) => bfs4(g, Math.floor(p.x), Math.floor(p.y));
const place = (p, tile) => Object.assign(p, { x: tile.x + 0.5, y: tile.y + 0.5 });
const count = (t, dt) => Math.ceil(t / dt - 1e-8);

const floors = [1, 2, 4, 7, 12];
const twists = Object.keys(TWISTS);

function layouts() {
  let minPairs = ESC.GATE_PAIRS, combinations = 0;
  for (const shape of Object.keys(ESC.SHAPES)) for (let seed = 0; seed < floors.length * twists.length; seed++) {
    const game = new EscapeRules({ shape, seed, floor: floors[seed % floors.length], twist: twists[seed % twists.length] });
    game.newRound();
    const { gates, exit, runners, grid, baseGrid } = game;
    minPairs = Math.min(minPairs, gates.length);
    assert.equal(grid.solids, game.plan.solids);
    const d = field(grid, exit), shortest = field(baseGrid, exit);
    assert.equal(DIRS.filter(([x, y]) => grid.isOpen(Math.floor(exit.x) + x, Math.floor(exit.y) + y)).length, 1);
    assert(DIRS.some(([x, y]) => !grid.inner[tile(grid, exit) + x + y * grid.w]));
    const paths = runners.map((p) => d[tile(grid, p)]);
    assert(Math.min(...paths) >= ESC.EXIT_PATH_MIN);
    assert(Math.max(...paths) <= Math.min(...paths) * 1.1);
    for (const p of runners) for (const q of runners) if (p !== q) assert(Math.hypot(p.x - q.x, p.y - q.y) >= grid.cells / 2);
    assert.equal(game.keys.length, ESC.KEYS);
    assert.equal(new Set(runners.map((p) => p.ai.key)).size, Math.min(ESC.KEYS, runners.length));
    for (const key of game.keys) {
      const i = tile(grid, key);
      assert(!grid.t[i] && Math.floor(key.x) % 2 && Math.floor(key.y) % 2);
      for (const p of [...game.keys, ...runners, exit, ...game.objects.orbs, ...game.objects.powers]) {
        if (p !== key) assert.notEqual(i, tile(grid, p));
      }
    }
    for (const p of runners) {
      const route = field(grid, p);
      assert.equal(game.routeOf(p), Math.min(...game.keys.map((k) => route[tile(grid, k)])));
    }
    for (const { a, b } of gates) {
      assert(Math.hypot(a.x - b.x, a.y - b.y) >= 3);
      const g = grid.clone();
      g.set(a.x, a.y, 1);
      g.set(b.x, b.y, 0);
      assert(field(g, exit).some((v, i) => d[i] >= 0 && v - d[i] >= ESC.GATE_DETOUR));
    }
    for (const q of gates) for (const p of [q.a, q.b]) {
      assert.equal((p.x + p.y) % 2, 1);
      assert(shortest[tile(grid, p)] > ESC.EXIT_CLEAR);
    }
    for (let mask = 0; mask < 2 ** gates.length; mask++) {
      const g = baseGrid.clone();
      gates.forEach((q, j) => {
        const p = mask & (1 << j) ? q.a : q.b;
        g.set(p.x, p.y, 1);
      });
      const reach = field(g, exit);
      for (let i = 0; i < g.t.length; i++) if (!g.t[i] && reach[i] < 0) assert.fail([shape, seed, mask, i].join('/'));
      combinations++;
    }
  }
  console.log('Layouts:', combinations, 'connected gate configurations, minimum pairs:', minPairs);
}

const monster = (x) => ({ n: 1, unit: 1, dir: -1, theta: 0, birthT: 0, stunT: 0, campT: 0, asleep: false, goal: null, target: null,
  chase: false, holdT: 0, lookT: 0, cd: 0, charge: null, ...x });

function fixture(role = 'hunter', dt = 0.05, clear = true) {
  const game = new EscapeRules({ role, seed: 31 });
  game.newRound();
  const events = [];
  game.emit = (type, data) => events.push({ type, data, t: game.t });
  const start = game.runners.map(({ x, y }) => [x, y]);
  for (let i = 0; i < count(ESC.MEMO + ESC.DROP, dt) + 2 && game.state !== 'hunt'; i++) game.update(dt);
  assert.deepEqual(start, game.runners.map(({ x, y }) => [x, y]));
  assert.deepEqual(events.map((e) => e.type), ['drop', 'summon', 'summon', 'hunt']);
  for (const p of game.players) p.human = true; // isolate actions from bot decisions
  if (clear) { // tests that place their own monsters start without the two units
    game.monsters = [];
    for (const u of game.units) u.backT = 1e6;
  }
  return { game, events, p: game.runners[0] };
}

function actions(dt) {
  for (const blocker of ['none', 'runner', 'monster', 'temporary', 'dead']) {
    const { game, p, events } = fixture('hunter', dt), q = game.gates[0];
    assert(game.swapGate(q.n));
    assert(!game.swapGate(q.n));
    if (blocker === 'runner' || blocker === 'temporary') place(p, q.a);
    if (blocker === 'dead') { place(p, q.a); p.alive = false; }
    if (blocker === 'monster') game.monsters.push(place(monster({ birthT: 10 }), q.a));
    for (let i = 0; i < count(ESC.GATE_WARN + ESC.GATE_HOLD, dt) + 2; i++) {
      if (blocker === 'temporary' && game.t >= ESC.GATE_WARN + ESC.GATE_HOLD / 2) Object.assign(p, game.starts[0]);
      game.update(dt);
    }
    const event = events.find((e) => ['swap', 'calloff'].includes(e.type));
    const blocked = blocker === 'runner' || blocker === 'monster';
    assert.equal(event.type, blocked ? 'calloff' : 'swap');
    const wait = blocked ? ESC.GATE_HOLD : blocker === 'temporary' ? ESC.GATE_HOLD / 2 : 0;
    assert(event.t + 1e-8 >= ESC.GATE_WARN + wait && event.t <= ESC.GATE_WARN + wait + dt * 3);
    assert.equal(game.grid.isWall(q.a.x, q.a.y), !blocked);
    assert.equal(game.grid.isWall(q.b.x, q.b.y), blocked);
  }
  units(dt);
  rushes(dt);

  const { game, p } = fixture('runner', dt);
  const m = monster({ x: p.x, y: p.y, birthT: 1 });
  game.monsters.push(m);
  game.contact(m);
  assert.equal(p.lives, 2);
  m.birthT = 0;
  p.skill = 'shield';
  game.useSkill(p);
  game.contact(m);
  assert.equal(p.lives, 2);
  assert.equal(p.shieldT, 0);
  m.stunT = 0;
  p.skill = 'trap';
  game.useSkill(p);
  game.objects.traps[0].arm = 0;
  game.contact(m);
  assert(m.stunT > 0 && game.objects.traps.length === 0);
  m.stunT = 0;
  game.contact(m);
  assert.equal(p.lives, 1);
  assert.equal(p.dashT, ESC.BITE_DASH);
  m.stunT = 0;
  game.contact(m);
  assert.equal(p.lives, 1);
  for (let i = 1; i < count(ESC.SAFE_T, dt); i++) game.update(dt);
  assert(p.alive && p.safeT > 0);
  game.update(dt);
  assert(!p.alive && game.result.reason === 'caught' && !game.result.win);
  for (let i = 0; i < count(ESC.END_WAIT, dt); i++) game.update(dt);
  assert.equal(game.state, 'over');

  const { game: g, p: runner } = fixture('hunter', dt);
  const hound = monster();
  g.monsters.push(hound);
  const [dx, dy] = DIRS.find(([x, y]) => g.grid.isOpen(Math.floor(runner.x) + x, Math.floor(runner.y) + y));
  Object.assign(hound, { x: runner.x + dx, y: runner.y + dy, theta: Math.atan2(-dy, -dx), birthT: 0 });
  assert(g.seenBy(runner));
  runner.skill = 'smoke';
  g.useSkill(runner);
  assert(!g.seenBy(runner));
  Object.assign(runner, { x: g.objects.powers[0].x, y: g.objects.powers[0].y });
  g.pickups(runner);
  assert.equal(g.powerT, ESC.POWER_T);
  Object.assign(hound, { x: runner.x, y: runner.y });
  g.contact(hound);
  assert.equal(g.monsters.length, 0);
  assert.equal(g.stats.monstersEaten, 1);
  assert.equal(g.units[0].backT, ESC.UNIT_BACK);
  g.units[0].backT = 1e6;
  for (let i = 0; i < count(ESC.POWER_T, dt); i++) g.update(dt);
  assert.equal(g.powerT, 0);
  g.t = ESC.TIME - dt;
  g.update(dt);
  assert.equal(g.result.reason, 'time');
  const { game: escape, events } = fixture('runner', dt);
  Object.assign(escape.human, escape.exit);
  escape.update(dt);
  assert(!escape.human.escaped && !escape.unlocked);
  for (let j = 0; j < ESC.KEYS_NEED; j++) {
    const k = escape.keys[j], teammate = escape.runners[1 + j % 2];
    Object.assign(teammate, { x: k.x, y: k.y });
    escape.update(dt);
    assert(k.taken && escape.keysHeld === j + 1);
  }
  assert(escape.unlocked && escape.keys.every((k) => k.taken));
  assert.equal(events.filter((e) => e.type === 'key').length, ESC.KEYS_NEED);
  assert.equal(events.filter((e) => e.type === 'unlock').length, 1);
  assert.equal(escape.routeOf(escape.human), 0);
  assert(escape.result.win && escape.result.reason === 'escaped' && escape.human.hidden);

  for (const lost of [true, false]) {
    const trial = fixture('hunter', dt).game;
    for (const q of trial.runners.slice(0, 2)) {
      if (lost) q.escaped = true;
      else q.alive = false;
      trial.decide();
      if (q === trial.runners[0]) assert.equal(trial.result, null);
    }
    assert.equal(trial.result.reason, lost ? 'lost' : 'stopped');
    assert.equal(trial.result.win, !lost);
  }

  const { game: camp, events: records } = fixture('hunter', dt);
  const sleeper = monster({ ...camp.exit });
  camp.monsters.push(sleeper);
  assert(camp.order(1, camp.exit.x, camp.exit.y));
  camp.moveMonster(sleeper, dt);
  Object.assign(sleeper, camp.starts[0]);
  camp.moveMonster(sleeper, dt);
  assert.equal(sleeper.campT, 0);
  Object.assign(sleeper, camp.exit, { dir: -1, target: null, chase: false });
  assert(camp.order(1, camp.exit.x, camp.exit.y));
  for (let i = 1; i < count(ESC.CAMP_T, dt); i++) camp.update(dt);
  assert(!sleeper.asleep);
  camp.update(dt);
  assert(sleeper.asleep && sleeper.stunT === ESC.CAMP_SLEEP);
  assert.equal(records.filter((e) => e.type === 'sleep').length, 1);
  Object.assign(camp.runners[0], camp.exit);
  camp.contact(sleeper);
  assert.equal(camp.runners[0].lives, ESC.LIVES);
  Object.assign(camp.runners[0], camp.starts[0]);
  for (let i = 0; i < count(ESC.CAMP_SLEEP, dt); i++) camp.update(dt);
  assert(!sleeper.asleep);

  const { game: walk, p: walker } = fixture('runner', dt);
  walk.drivePeople = (step) => walk.walk(walker, 1, 0, step);
  for (let i = 0; i < count(1 / ESC.RUN_SPEED, dt); i++) walk.update(dt);
  assert.equal(walk.trail.length, 1);
  const mark = walk.trail[0];
  assert.equal(mark.id, walker.id);
  assert.equal(mark.t, walk.t);
  walk.drivePeople = () => {};
  for (let i = 1; i < count(ESC.TRAIL_DELAY + ESC.TRAIL_SHOW, dt); i++) walk.update(dt);
  assert.equal(walk.trail.length, 1);
  walk.update(dt);
  assert.equal(walk.trail.length, 0);
}

function units(dt) {
  // Two from the start, away from runners and the exit, never on the same tile.
  for (const role of ['runner', 'hunter']) for (let seed = 0; seed < 20; seed++) {
    const game = new EscapeRules({ role, seed });
    game.newRound();
    game.skipMemo();
    game.update(ESC.DROP);
    assert.deepEqual(game.monsters.map((m) => m.unit), [1, 2]);
    for (const m of game.monsters) {
      const i = tile(game.grid, m);
      assert(game.exitField[i] > ESC.EXIT_CLEAR);
      for (const q of game.runners) assert(field(game.grid, q)[i] >= ESC.MONSTER_GAP);
    }
    assert(Math.hypot(game.monsters[0].x - game.monsters[1].x, game.monsters[0].y - game.monsters[1].y) >= 1);
  }
  const { game, events } = fixture('hunter', dt, false), m = game.unit(1);
  for (const q of game.runners) q.escaped = true; // nobody to chase
  game.decide = () => {};
  assert(!game.order(3, 1, 1) && !game.order(1, NaN, 1));
  const goal = game.cells.map((c) => ({ x: c.x + 0.5, y: c.y + 0.5 })).filter((q) => game.exitField[tile(game.grid, q)] > ESC.CAMP_R)
    .sort((a, b) => Math.hypot(b.x - m.x, b.y - m.y) - Math.hypot(a.x - m.x, a.y - m.y))[0];
  assert(game.order(1, goal.x + 0.2, goal.y - 0.2));
  assert.deepEqual(m.goal, goal);
  assert.equal(game.unit(2).goal, null);
  assert.equal(events.filter((e) => e.type === 'order').length, 1);
  const path = game.pathOf(m);
  assert.deepEqual(path.at(-1), goal);
  assert.equal(game.unitState(1).state, m.birthT ? 'birth' : 'go');
  const due = game.etaOf(m) + ESC.MONSTER_BIRTH;
  let when = null;
  for (let i = 0; i < count(due * 1.1 + 1, dt); i++) {
    game.update(dt);
    if (when === null && Math.hypot(m.x - goal.x, m.y - goal.y) < 1e-3) when = game.t;
  }
  assert(when !== null && when <= due + 0.5, 'Arrives when the map says');
  assert.equal(game.unitState(1).state, 'wait');
  const seen = new Set();
  for (let i = 0; i < count(6, dt); i++) { game.update(dt); seen.add(m.theta); }
  assert(Math.hypot(m.x - goal.x, m.y - goal.y) < 1e-3);
  const ways = DIRS.filter(([x, y]) => game.grid.isOpen(Math.floor(goal.x) + x, Math.floor(goal.y) + y)).length;
  assert.equal(seen.size, ways, 'A waiting unit looks down every corridor');
  // Between two centres a new order turns it around at once.
  const back = path[0];
  assert(game.order(1, back.x, back.y));
  for (let i = 0; i < 200 && Math.hypot(m.x - goal.x, m.y - goal.y) < 0.3; i++) game.update(dt);
  const { x, y } = m;
  assert(game.order(1, goal.x, goal.y));
  game.update(dt);
  assert(Math.hypot(m.x - goal.x, m.y - goal.y) < Math.hypot(x - goal.x, y - goal.y));
  // A door shutting on the goal moves the goal, not the unit into the wall.
  const q = game.gates.find((g) => g.shut === 'b' && Math.hypot(g.a.x + 0.5 - m.x, g.a.y + 0.5 - m.y) > 3);
  assert(game.order(1, q.a.x + 0.5, q.a.y + 0.5));
  game.warnGate(q.n);
  m.stunT = 100;
  for (let i = 0; i < count(ESC.GATE_WARN, dt) + 2; i++) game.update(dt);
  assert(game.grid.isWall(q.a.x, q.a.y) && !game.grid.t[tile(game.grid, m.goal)]);
  // Caught: gone for a while, an order in between waits for it.
  game.monsters = game.monsters.filter((k) => k !== m);
  game.units[0].backT = 1;
  assert.equal(game.unitState(1).state, 'back');
  assert(game.order(1, goal.x, goal.y));
  for (let i = 0; i < count(1, dt) + 1; i++) game.update(dt);
  assert.equal(game.unit(1).goal, game.units[0].goal);

  // The corner of a tile is no shelter.
  const nook = fixture('hunter', dt), beast = monster({ ...place({}, nook.game.cells[0]) });
  nook.game.monsters.push(beast);
  Object.assign(nook.p, { x: beast.x + 0.4, y: beast.y + 0.4 });
  nook.game.contact(beast);
  assert.equal(nook.p.lives, ESC.LIVES - 1);

  // Moving makes noise, standing still does not.
  const { game: loud, p } = fixture('runner', dt);
  for (let i = 0; i < count(8, dt); i++) loud.update(dt);
  assert.equal(loud.noiseN, 0);
  loud.drivePeople = (step) => { p.theta += 0.1; loud.walk(p, 1, 0, step); };
  for (let i = 0; i < count(ESC.NOISE_EVERY + 1, dt); i++) loud.update(dt);
  assert(loud.noiseN >= 1);
  loud.drivePeople = () => {};
  for (let i = 0; i < count(ESC.PING_SHOW, dt) + 1; i++) loud.update(dt);
  assert.equal(loud.noises.length, 0);
}

/** A unit and a runner in one straight corridor of the given length, the runner `gap` tiles away. */
function corridor(dt, gap = 3, length = 5) {
  for (let seed = 1; seed < 200; seed++) {
    const f = fixture('hunter', dt), { game, p } = f, g = game.grid;
    for (const k of game.cells) for (let d = 0; d < 4; d++) {
      let len = 0;
      while (g.isOpen(k.x + DIRS[d][0] * (len + 1), k.y + DIRS[d][1] * (len + 1))) len++;
      if (len < length || game.exitField[tile(g, { x: k.x, y: k.y })] <= ESC.CAMP_R + 3) continue;
      for (const q of game.runners) if (q !== p) Object.assign(q, { alive: false });
      game.decide = () => {};
      game.objects.powers = [];
      const m = monster({ ...place({}, k), dir: d, theta: Math.atan2(DIRS[d][1], DIRS[d][0]) });
      game.monsters.push(m);
      place(p, { x: k.x + DIRS[d][0] * gap, y: k.y + DIRS[d][1] * gap });
      p.lives = 5;
      return { ...f, m, d, len };
    }
  }
  assert.fail('No corridor');
}

function rushes(dt) {
  const run = (game, s) => { for (let i = 0; i < count(s, dt); i++) game.update(dt); };
  { // stands in the way: warned for the wind-up, then hit once
    const { game, events, m, p } = corridor(dt);
    assert.equal(game.unitState(1).state, 'ready');
    assert(game.tryCharge() && !game.charge());
    assert.equal(game.unitState(1).state, 'roar');
    run(game, ESC.CHARGE_WIND - dt);
    assert.equal(p.lives, 5);
    run(game, 1);
    assert.equal(p.lives, 4);
    assert.deepEqual([game.stats.charges, game.stats.hits], [1, 1]);
    assert(events.find((e) => e.type === 'bite').data.charged && !m.charge && !events.some((e) => e.type === 'crash'));
    assert.deepEqual(events.map((e) => e.type).filter((k) => ['roar', 'charge', 'bite'].includes(k)), ['roar', 'charge', 'bite']);
    assert(!game.lane(m));
  }
  { // steps out of the way: runs to the end and stands there
    const { game, events, m, p, len, d } = corridor(dt), x = m.x, y = m.y;
    assert(game.charge(1));
    p.safeT = 1e6; // out of its reach
    run(game, 3);
    const crash = events.find((e) => e.type === 'crash');
    const far = Math.min(len, ESC.CHARGE_LANE);
    assert(crash && Math.abs(crash.data.x - x - DIRS[d][0] * far) < 1e-6 && Math.abs(crash.data.y - y - DIRS[d][1] * far) < 1e-6);
    assert.equal(game.stats.hits, 0);
    assert(m.cd > 0 && !game.charge(1));
  }
  { // too close, too far, afraid, stunned, out of sight: no rush; a power core stops one
    const { game, m, p } = corridor(dt, 1);
    assert.equal(game.lane(m), null);
    const c = corridor(dt), state = (o) => { Object.assign(c.m, o); return c.game.lane(c.m); };
    assert(state({}));
    assert.equal(state({ stunT: 1 }), null);
    assert.equal(state({ stunT: 0, theta: c.m.theta + Math.PI }), null);
    assert(state({ theta: c.m.theta - Math.PI }));
    assert(c.game.charge());
    c.game.powerT = 1;
    c.game.update(dt);
    assert.equal(c.m.charge, null);
    assert.equal(c.game.unitState(1).state, 'afraid');
    assert(p.lives === 5 && m.unit === 1);
  }
  { // pressed a moment too early
    const { game, m } = corridor(dt);
    m.stunT = ESC.CHARGE_EARLY / 2;
    assert(!game.tryCharge());
    run(game, ESC.CHARGE_EARLY / 2 + 2 * dt);
    assert(m.charge);
  }
}

function checkFrame(game, seed) {
  if (game.monsters.length > game.tune.MONSTER_MAX) assert.fail('Monster cap');
  if (new Set(game.monsters.map((m) => m.n)).size !== game.monsters.length || game.monsters.some((m) => m.unit && m.unit !== m.n)) assert.fail('Monster numbers');
  for (const m of game.monsters) {
    if (!Number.isFinite(game.t + game.powerT + game.gateCD + m.cd + m.stunT + m.holdT)) assert.fail('Invalid timer');
    game.pathOf(m);
    if (m.unit) assert(game.unitState(m.unit).state);
  }
  const g = game.grid;
  function check(p, r) {
    const { x, y, theta } = p;
    if (!Number.isFinite(x + y + theta)) assert.fail('Non-finite position, seed ' + seed);
    for (let iy = Math.floor(y - r); iy <= y + r; iy++) for (let ix = Math.floor(x - r); ix <= x + r; ix++) {
      if (!g.isWall(ix, iy)) continue;
      const dx = Math.max(0, Math.abs(x - ix - 0.5) - 0.5), dy = Math.max(0, Math.abs(y - iy - 0.5) - 0.5);
      if (dx * dx + dy * dy < r * r - 1e-7) assert.fail(JSON.stringify({ seed, role: game.role, diff: game.diff, t: game.t, x, y, ix, iy }));
    }
  }
  for (const p of game.runners) if (p.alive && !p.escaped) check(p, CFG.PLAYER_R);
  for (const m of game.monsters) check(m, ESC.MONSTER_R);
}

// Let the team finish even after the simulated human runner gets out.
class TeamTrial extends EscapeRules {
  drivePeople(dt) {
    if (this.role === 'runner') Bots.runner(this, this.human, dt);
    else Bots.hunter(this, dt);
  }

  decide() {
    if (this.runners.every((p) => !p.alive || p.escaped)) this.finish('all');
    else if (this.t + 1e-9 >= ESC.TIME) this.finish('time');
  }
}

function simulate(role, diff) {
  let escaped = 0, wins = 0, seconds = 0, bites = 0, swaps = 0, eaten = 0;
  for (let i = 0; i < n; i++) {
    const seed = 2 * i + Number(role === 'hunter'), game = new TeamTrial({ role, diff, seed });
    game.newRound();
    const dt = i % 4 === 0 ? 0.016 : 0.05;
    const limit = count(ESC.MEMO + ESC.DROP + ESC.TIME + ESC.END_WAIT, dt) + 5;
    for (let frame = 0; frame < limit && game.state !== 'over'; frame++) {
      game.update(dt);
      if (game.state === 'hunt' || game.state === 'end') checkFrame(game, seed);
    }
    assert.equal(game.state, 'over');
    escaped += game.result.escaped;
    wins += +(game.result.escaped >= ESC.RUNNERS_TO_WIN);
    seconds += game.result.time;
    bites += game.stats.bites;
    swaps += game.stats.swaps;
    eaten += game.stats.monstersEaten;
  }
  const avg = (v) => +(v / n).toFixed(2);
  return { role, diff, rounds: n, escaped: avg(escaped), runnersWinPct: avg(100 * wins), seconds: avg(seconds), bites: avg(bites), swaps: avg(swaps), eaten: avg(eaten) };
}

function campAt(game, mode) {
  // Both units sit on the objective and nothing else is done.
  let last;
  game.drivePeople = () => {
    const goal = mode === 'exit' ? game.exit : game.keys.find((k) => !k.taken) || game.exit;
    if (last === goal && game.monsters.every((m) => m.goal)) return;
    last = goal;
    for (const n of [1, 2]) game.order(n, goal.x, goal.y);
  };
}

function strategy(mode) {
  const rounds = Math.min(100, n);
  let wins = 0, sleeps = 0;
  for (let seed = 0; seed < rounds; seed++) {
    const game = new EscapeRules({ seed, role: mode === 'hide' ? 'runner' : 'hunter' });
    game.newRound();
    if (mode !== 'hide') campAt(game, mode);
    game.emit = (type) => { if (type === 'sleep') sleeps++; };
    for (let i = 0; i < count(ESC.MEMO + ESC.DROP + ESC.TIME, 0.05) + 5 && !game.result; i++) {
      game.update(0.05);
      if (game.state === 'hunt') checkFrame(game, seed);
    }
    assert(game.result);
    if (game.result.win) wins++;
  }
  if (mode === 'hide') assert.equal(wins, 0);
  if (rounds >= 50) assert(wins < rounds, 'Dominant strategy: ' + mode);
  return { mode, rounds, wins, sleeps };
}

function progression() {
  const original = structuredClone(ESC);
  let peak = 0, rounds = 0;
  for (const role of ['runner', 'hunter']) for (const floor of floors) {
    const mix = new EscapeRules({ role, floor, lastTwist: 'fog' });
    for (let i = 0; i < 8; i++) {
      const last = mix.lastTwist;
      mix.newRound(i);
      if (floor < 3) assert.equal(mix.twist, null);
      else assert(twists.includes(mix.twist) && mix.twist !== last);
    }
    const base = tuneFor(role, floor);
    if (floor < 3) for (const twist of twists) assert.deepEqual(tuneFor(role, floor, twist), base);
    assert.equal(base.MONSTER_MAX, role === 'hunter' || floor < 3 ? 2 : floor < 6 ? 3 : 4);
    for (const twist of floor < 3 ? [null] : twists) {
      const cases = [null, null, null, null];
      if ([1, 4, 7].includes(floor)) cases.push(...Object.keys(PERKS[role]));
      for (const [trial, perk] of cases.entries()) {
        const game = new EscapeRules({ role, floor, twist, perk });
        const seed = 1000 + rounds++, rng = makeRng(seed);
        game.newRound(seed);
        const t = game.tune;
        assert.equal(game.twist, twist);
        assert.equal(t.ORBS, floor === 1 ? 0 : ESC.ORBS);
        assert.equal(game.objects.orbs.length, t.ORBS);
        assert.deepEqual(t, tuneFor(role, Math.min(7, floor), twist, game.diff, perk));
        assert.equal(t.MONSTER_MAX, base.MONSTER_MAX + +(twist === 'swarm'));
        assert.equal(game.objects.powers.length, twist === 'feast' ? 4 : ESC.POWER_N);
        if (twist === 'fog') assert(t.FOG_M > 0 && t.MONSTER_SEE < base.MONSTER_SEE);
        else assert.equal(t.FOG_M, null);
        if (twist === 'swarm') assert(t.MONSTER_EVERY < base.MONSTER_EVERY && t.MONSTER_SPEED[0] < base.MONSTER_SPEED[0]);
        if (twist === 'feast') assert(t.POWER_RESPAWN < base.POWER_RESPAWN && t.MONSTER_SPEED[0] > base.MONSTER_SPEED[0]);
        assert.equal(game.monsters.length, 0);
        if (rng.next() < 0.5) game.skipMemo(); else game.update(t.MEMO);
        game.update(t.DROP);
        assert.equal(game.state, 'hunt');
        const events = [];
        game.emit = (k, data) => events.push({ k, ...data });
        assert(game.swapGate(1));
        const warns = events.filter((e) => e.k === 'warn');
        assert.equal(warns.length, twist === 'quake' ? 2 : 1);
        const p = game.runners[0], start = { x: p.x, y: p.y };
        place(p, game.gates[0].a);
        for (let i = 0; i < count(t.GATE_WARN + t.GATE_HOLD, 0.05) + 2; i++) game.updateGates(0.05);
        assert(events.some((e) => e.k === 'calloff' && e.n === 1));
        assert.equal(game.stats.swaps, warns.length - 1);
        Object.assign(p, start);
        assert.deepEqual(game.monsters.map((m) => m.unit), [1, 2]);
        game.drivePeople = (dt) => {
          if (role === 'runner') {
            if (trial === 0) Bots.runner(game, game.human, dt);
            else {
              if (rng.next() < 0.08) game.human.theta = rng.next() * Math.PI * 2;
              if (rng.next() < 0.1) game.useSkill(game.human);
              game.walk(game.human, 1, rng.pick([-1, 0, 1]), dt);
            }
          } else {
            if (rng.next() < 0.1) game.swapGate(rng.pick(game.gates).n);
            if (rng.next() < 0.1) game.order(rng.pick([1, 2]), rng.next() * game.grid.w, rng.next() * game.grid.h);
            if (rng.next() < 0.2) game.tryCharge();
          }
        };
        const motion = new Map();
        for (let j = 0; j < count(t.TIME, 0.016) + 2 && !game.result; j++) {
          game.update(rng.pick([0.016, 0.05, 0.05]));
          checkFrame(game, seed);
          peak = Math.max(peak, game.monsters.length);
          for (const bot of [...game.runners, ...game.monsters]) {
            if (bot.human || bot.escaped || bot.alive === false) continue;
            if (bot.unit && role === 'hunter') { motion.delete(bot); continue; } // random orders may keep turning it around
            if (bot.goal && Math.hypot(bot.x - bot.goal.x, bot.y - bot.goal.y) < 1e-3) { motion.delete(bot); continue; }
            if (bot.unit !== undefined && game.runners.some((p) => p.alive && tile(game.grid, p) === tile(game.grid, bot))) { motion.delete(bot); continue; } // on its prey
            const prev = motion.get(bot);
            if (!prev || bot.stunT || bot.birthT || Math.hypot(bot.x - prev.x, bot.y - prev.y) > 0.35) {
              motion.set(bot, { x: bot.x, y: bot.y, t: game.t });
            } else if (game.t - prev.t > 2) assert.fail('Stationary bot: ' + JSON.stringify([seed, bot.id ?? bot.n, game.t, bot.unit && game.unitState(bot.unit).state, bot.x, bot.y, bot.dir, bot.goal, bot.target, bot.campT, bot.turn, game.exit]));
          }
        }
        assert(game.result);
      }
    }
  }
  assert.deepEqual(ESC, original);
  assert(peak >= 4);
  console.log('Floor and twist checks:', rounds, 'rounds, peak monsters:', peak);
}

function perkTests() {
  const initial = structuredClone(ESC);
  for (const role of ['runner', 'hunter']) {
    const wrong = role === 'runner' ? 'hands' : 'dash';
    assert.deepEqual(Object.keys(PERKS[role]), role === 'runner' ? ['dash', 'compass', 'power'] : ['hands', 'drive', 'signal']);
    for (const perk of [wrong, 'memory', 'feet', 'ambush', 'track', 'unknown', 'constructor', '']) {
      assert.throws(() => new EscapeRules({ role, perk }), RangeError);
    }
    for (const perk of [null, ...Object.keys(PERKS[role])]) {
      for (let seed = 0; seed < 500; seed++) {
        const rng = makeRng(seed), last = rng.pick(twists), next = nextTwist(last, rng, 3);
        assert.equal(nextTwist(last, rng, 1), null);
        assert.equal(nextTwist(last, rng, 2), null);
        assert(twists.includes(next) && next !== last);
      }
      const game = new EscapeRules({ role, perk, floor: 2, seed: 25 });
      game.newRound();
      const t = game.tune, base = tuneFor(role, 2);
      assert.notEqual(t, base);
      assert.notEqual(t.MONSTER_SPEED, base.MONSTER_SPEED);
      assert.equal(game.perk, perk);
      assert.equal(game.compass(), null);
      assert.equal(t.MEMO, 5);
      game.update(4.9);
      assert.equal(game.state, 'memo');
      game.skipMemo();
      assert.equal(game.state, 'drop');
      for (const state of ['drop', 'hunt', 'end', 'over']) {
        assert.equal(game.state, state);
        const time = game.t;
        game.skipMemo();
        assert.equal(game.state, state);
        assert.equal(game.t, time);
        if (state === 'drop') game.update(t.DROP);
        if (state === 'hunt') {
          assert.equal(game.human.skill, perk === 'dash' ? 'dash' : null);
          for (const p of game.runners) {
            if (!p.human) assert.equal(p.skill, null);
          }
          assert.deepEqual(t.MONSTER_SPEED, base.MONSTER_SPEED);
          assert.equal(t.CHARGE_CD, base.CHARGE_CD - (perk === 'drive' ? 2.5 : 0));
          assert.equal(t.PING_SHOW, perk === 'signal' ? 3 : 1.5);
          for (const [k, delta] of Object.entries({ GATE_CD: 2.5, GATE_CD_RUSH: 1, GATE_PAIR_CD: 4, GATE_PAIR_CD_RUSH: 2 })) {
            assert.equal(t[k], base[k] - (perk === 'hands' ? delta : 0));
          }
          if (role === 'runner') {
            if (perk === 'dash') {
              game.useSkill(game.human);
              assert.equal(game.human.dashT, 8);
              game.human.skill = 'dash';
              game.useSkill(game.human);
              assert.equal(game.human.dashT, 2.5);
            }
            const me = game.human, orb = game.objects.powers[0];
            Object.assign(me, { x: orb.x, y: orb.y });
            game.pickups(me);
            assert.equal(game.powerFor(me), perk === 'power' ? 13 : 6);
            assert.equal(game.powerFor(game.runners[1]), 6);
            for (const time of [2.999, 5.5, 14.999, 17.5]) {
              game.t = time;
              assert.equal(game.compass(), null);
            }
            game.t = 3;
            if (perk === 'compass') {
              for (const time of [3, 5.499, 15]) {
                game.t = time;
                const k = game.keys.filter((q) => !q.taken).sort((a, b) =>
                  Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0];
                assert.deepEqual(game.compass(), { x: k.x, y: k.y, kind: 'key' });
                if (time === 3) k.taken = true;
              }
              game.unlocked = true;
              assert.deepEqual(game.compass(), { x: game.exit.x, y: game.exit.y, kind: 'exit' });
            } else assert.equal(game.compass(), null);
          }
          game.finish('time');
          assert.equal(game.compass(), null);
        } else if (state === 'end') game.update(t.END_WAIT);
      }
    }
  }
  assert.deepEqual(ESC, initial);
}

perkTests();
progression();
layouts();
for (const dt of [0.05, 0.016]) actions(dt);
console.log('Actions OK. Team metrics continue after the player finishes.');
console.table(['exit', 'key', 'hide'].map(strategy));
console.table(['runner', 'hunter'].flatMap((role) => Object.keys(DIFFS).map((diff) => simulate(role, diff))));
