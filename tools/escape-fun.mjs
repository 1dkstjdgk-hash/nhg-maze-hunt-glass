// node tools/escape-fun.mjs [trials per seat model] [floor] [fog|quake|swarm|feast|none|mix] [perk|none] [model]. The same seeds for all
// models, personal results and actual stopping rules rather than team trials.
import assert from 'node:assert/strict';
import { EscapeRules } from '../prototype-web/src/escape/rules.js';
import * as Bots from '../prototype-web/src/escape/bots.js';
import { TWISTS } from '../prototype-web/src/escape/floors.js';
import { DIRS } from '../prototype-web/src/maze.js';
import { makeRng } from '../prototype-web/src/rng.js';

const n = Number(process.argv[2] ?? 200);
const floor = Number(process.argv[3] ?? 1);
const perk = process.argv[5] === 'none' ? null : process.argv[5] ?? null;
const modelArg = process.argv[6];
const twist = process.argv[4] === 'mix' ? undefined : process.argv[4] === 'none' ? null : process.argv[4];
assert(Number.isSafeInteger(floor) && floor > 0 && (twist == null || Object.hasOwn(TWISTS, twist)));
assert(Number.isSafeInteger(n) && n > 0);
const tile = (g, p) => Math.floor(p.x) + Math.floor(p.y) * g.w;
const active = (p) => p.alive && !p.escaped;
const distance = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
const dt = 0.05;

// On 35% of calm junction visits, take a wrong turn for one tile. Do not
// consume the world's RNG stream or peek at changes to the real maze.
function forgetful(p, rng) {
  let last = -1;
  return (game) => {
    const ai = p.ai, g = ai.map, i = tile(g, p);
    const x = Math.floor(p.x) + 0.5, y = Math.floor(p.y) + 0.5;
    if (last === i || Math.hypot(p.x - x, p.y - y) >= 0.07) return;
    const from = last;
    last = i;
    const ways = DIRS.map(([dx, dy]) => ({ x: x + dx, y: y + dy })).filter((q) => !g.t[tile(g, q)]);
    if (ways.length < 3 || rng.next() >= 0.35 || ai.fear > 0 || game.powerT) return;
    const bad = ways.filter((q) => tile(g, q) !== from && ai.route[tile(g, q)] >= ai.route[i]);
    if (bad.length) ai.goal = rng.pick(bad);
  };
}

function run(model, seed, level = floor, variant = twist) {
  const hunter = model === 'hunter', r = new EscapeRules({ perk, role: hunter ? 'hunter' : 'runner', seed, floor: level, twist: variant });
  r.newRound();
  const me = r.human, forget = forgetful(me, makeRng(123456 + seed));
  const watched = hunter ? r.runners : [me];
  let last = 0, gap = 0, near = false, bitten = false, away = 0, changes = 0, decided = null, sleeps = 0;
  const routes = [];
  const event = () => { gap = Math.max(gap, r.t - last); last = r.t; };
  r.drivePeople = (step) => {
    if (hunter) Bots.hunter(r, step);
    else {
      if (model === 'forget') forget(r);
      Bots.runner(r, me, step);
    }
  };
  r.emit = (k, e) => {
    if (k === 'sleep') sleeps++;
    if (k === 'swap' && watched.some((p) => active(p) && r.routeOf(p) !== routes[p.id])) { changes++; event(); }
    if (k === 'bite' && (hunter || e.id === me.id)) bitten = true;
    // A routine ping, distant gate animation or footstep is not a decision.
    if (['power', 'powerend', 'eaten', 'trap', 'key'].includes(k) ||
        (hunter && ['summon', 'warn', 'out', 'escape', 'roar', 'crash'].includes(k)) ||
        ((hunter || e.id === me.id) && ['skill', 'bite', 'orb', 'block'].includes(k))) event();
    if (hunter && (k === 'escape' || k === 'out') && decided === null &&
        (r.runners.filter((p) => p.escaped).length >= r.tune.RUNNERS_TO_WIN ||
         r.runners.filter((p) => p.alive).length < r.tune.RUNNERS_TO_WIN)) decided = r.t;
  };

  const limit = Math.ceil((r.tune.MEMO + r.tune.DROP + r.tune.TIME) / dt) + 4;
  for (let i = 0; i < limit && !r.result; i++) {
    if (r.gates.some((q) => q.warnT)) for (const p of watched) routes[p.id] = r.routeOf(p);
    r.update(dt);
    if (r.state !== 'hunt') continue;
    // One close encounter until every visible monster is at least five tiles away.
    let min = Infinity;
    for (const m of r.monsters) if (!m.birthT) for (const p of watched) {
      if (active(p) && distance(p, m) < 5 && r.sees(m, p)) min = Math.min(min, distance(p, m));
    }
    if (!near && min < 3) { near = true; bitten = false; event(); }
    if (near && min >= 5) { near = false; if (!bitten) away++; event(); }
  }
  assert(r.result, 'Round did not end: ' + seed);
  const { time, win } = r.result;
  return { gapSec: Math.max(gap, time - last), changes, away, extraSec: decided === null ? 0 : time - decided,
    winPct: win ? 100 : 0, seconds: time, keys: r.keysHeld, sleeps };
}

const models = modelArg ? [modelArg] : ['runner', 'forget', 'hunter'];
assert(models.every((m) => ['runner', 'forget', 'hunter'].includes(m)));
console.table(models.map((model) => {
  const rows = Array.from({ length: n }, (_, seed) => run(model, seed));
  const row = { perk, floor, twist: floor < 3 ? 'none' : twist ?? (floor > 2 && twist !== null ? 'mix' : 'none'), model, rounds: n };
  for (const k of Object.keys(rows[0])) row[k] = +(rows.reduce((sum, r) => sum + r[k], 0) / n).toFixed(2);
  return row;
}));
