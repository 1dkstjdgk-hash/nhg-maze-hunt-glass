// Bot brains for NHG: Glass Flip — bots use gravity flip, glass vision, and glass-ramming!
import { CFG } from './config.js';
import { OBJ } from './skills.js';
import { DIRS, N8, bfs4, canStep8, canStep8Glass, dijkstra8, distFrom8, distFrom8Glass } from './maze.js';
import { castRay, canSee, hasLOS } from './vision.js';
import { moveFree, turnToward, angleDiff } from './movement.js';
import { DIFFS } from './settings.js';

const HALF = (CFG.VIEW_ANGLE * Math.PI) / 360;
const ORB_PULL = 8;
const diff = (game) => DIFFS[game.diff];
const tileIdx = (g, p) => Math.floor(p.y) * g.w + Math.floor(p.x);

/* ---------------- Phase 1: search the maze ---------------- */

export function initBotPhase1(bot, g) {
  bot.ai = { seen: new Uint8Array(g.w * g.h), field: null, target: null, mode: '', reached: false, replan: 0, scan: 0, knows: false };
}

export function botPhase1(bot, game, dt) {
  const ai = bot.ai, g = game.grid, item = game.item;
  ai.scan -= dt;
  if (ai.scan <= 0) {
    ai.scan = 0.08;
    for (let i = 0; i < 15; i++) {
      const a = bot.theta - HALF + (2 * HALF * i) / 14;
      castRay(g, bot.x, bot.y, Math.cos(a), Math.sin(a), CFG.VIEW_RANGE, ai.seen);
    }
    if (!ai.knows && canSee(g, bot.x, bot.y, bot.theta, item.x + 0.5, item.y + 0.5, HALF, CFG.VIEW_RANGE)) ai.knows = true;
  }
  if (game.revealed) ai.knows = true;
  ai.replan -= dt;

  if (ai.knows) {
    if (ai.replan > 0 && !ai.reached) return;
    ai.replan = 0.4;
    const f = game.itemField, mine = f[tileIdx(g, bot)];
    let other = Infinity;
    for (const p of game.players) if (p !== bot) other = Math.min(other, f[tileIdx(g, p)]);
    const go = game.revealed ? mine <= other + 3 : other > 4 || mine <= other + 1;
    if (go) setTarget(bot, g, item.x, item.y, 'item');
    else if (ai.mode !== 'retreat') {
      const r = retreatTile(bot, game);
      setTarget(bot, g, r.x, r.y, 'retreat');
    }
    return;
  }

  const t = ai.target;
  if (!t || ai.reached || ai.seen[t.y * g.w + t.x] || ai.replan <= 0) {
    ai.replan = 3;
    const n = exploreTile(bot, game);
    setTarget(bot, g, n.x, n.y, 'explore');
  }
}

function setTarget(bot, g, x, y, mode) {
  const ai = bot.ai;
  if (ai.target && ai.target.x === x && ai.target.y === y && ai.mode === mode && !ai.reached) return;
  ai.target = { x, y };
  ai.mode = mode;
  ai.reached = false;
  ai.field = bfs4(g, x, y);
}

export function botChooseDir(bot, g, x, y) {
  const ai = bot.ai, f = ai.field;
  if (!f) return -1;
  const here = f[y * g.w + x];
  if (here <= 0) {
    if (here === 0) ai.reached = true;
    return -1;
  }
  let best = -1, bestV = here;
  for (let d = 0; d < 4; d++) {
    const nx = x + DIRS[d][0], ny = y + DIRS[d][1];
    if (g.isWall(nx, ny)) continue;
    const v = f[ny * g.w + nx];
    if (v >= 0 && v < bestV) { bestV = v; best = d; }
  }
  return best;
}

function exploreTile(bot, game) {
  const g = game.grid, ai = bot.ai;
  const d = bfs4(g, Math.floor(bot.x), Math.floor(bot.y));
  const hint = game.hintOn ? game.hint : null;
  let best = null, bestScore = Infinity;
  for (let y = 1; y < g.h - 1; y += 2) {
    for (let x = 1; x < g.w - 1; x += 2) {
      const i = y * g.w + x;
      if (d[i] <= 0 || ai.seen[i]) continue;
      let near = Infinity;
      for (const p of game.players) if (p !== bot) near = Math.min(near, Math.abs(p.x - x - 0.5) + Math.abs(p.y - y - 0.5));
      let score = d[i] + Math.random() * 5 - 0.5 * Math.min(near, 14);
      if (hint && Math.hypot(x + 0.5 - hint.x, y + 0.5 - hint.y) <= hint.r) score -= 30;
      if (score < bestScore) { bestScore = score; best = { x, y }; }
    }
  }
  if (best) return best;
  const all = g.cellTiles();
  return all[Math.floor(Math.random() * all.length)];
}

function retreatTile(bot, game) {
  const g = game.grid, f = game.itemField;
  const d = bfs4(g, Math.floor(bot.x), Math.floor(bot.y));
  let maxF = 0;
  for (const v of f) if (v > maxF) maxF = v;
  let best = { x: Math.floor(bot.x), y: Math.floor(bot.y) }, bestD = Infinity;
  for (let y = 1; y < g.h - 1; y += 2) {
    for (let x = 1; x < g.w - 1; x += 2) {
      const i = y * g.w + x;
      if (f[i] < maxF * 0.7 || d[i] < 0) continue;
      if (d[i] < bestD) { bestD = d[i]; best = { x, y }; }
    }
  }
  return best;
}

/* ---------------- Phase 2: 3D dual-layer glass hunt ---------------- */

export function initBotPhase2(bot) {
  bot.ai2 = { wp: null, repick: 0, retarget: 0, chase: null, chaseGrav: 1, target: null, aimAt: null, react: 0, fetch: false, useT: 0, flipT: 0.4 + Math.random() * 0.8 };
}

/**
 * Shared maps per gravity plane (1 = floor, -1 = ceiling):
 * dH = hunter's glass-ramming distance on each plane (plus flip cost if opposite plane),
 * los = tiles the hunter can shoot right now,
 * flee = safety fields for runners on each plane.
 */
export function analyze(game) {
  const h = game.hunter, range = game.threatRange(), cost = game.weapon.threatCost;
  const layers = {};
  for (const grav of [1, -1]) {
    const g = game.layerGrid(grav);
    const same = grav === h.grav;
    const dH = distFrom8Glass(g, Math.floor(h.x), Math.floor(h.y), 2.8);
    if (!same) for (let i = 0; i < dH.length; i++) if (dH[i] < Infinity) dH[i] += 4.2;
    const los = new Uint8Array(g.w * g.h);
    const init = new Float32Array(g.w * g.h).fill(Infinity);
    for (let y = 1; y < g.h - 1; y++) {
      for (let x = 1; x < g.w - 1; x++) {
        const i = y * g.w + x;
        if (g.t[i] || dH[i] === Infinity) continue;
        const cx = x + 0.5, cy = y + 0.5;
        if (Math.hypot(cx - h.x, cy - h.y) <= range && game.sees(h.x, h.y, cx, cy, h.grav, grav)) los[i] = 1;
        init[i] = -1.25 * dH[i] + (los[i] ? cost : 0);
      }
    }
    layers[grav] = { dH, los, init, flee: [] };
  }
  game.ai2 = layers;
}

function fleeField(bot, game) {
  const L = game.ai2[bot.grav], g = game.layerGrid(bot.grav), o = game.objects;
  const wantsOrb = !bot.skill && o.orbs.some((q) => q.grav === bot.grav);
  const canPort = o.portalCD <= 0 && o.portals.length === 2;
  const key = (wantsOrb ? 1 : 0) + (canPort ? 2 : 0);
  if (!L.flee[key]) {
    const f = L.init.slice();
    if (canPort) {
      const mine = o.portals.find((p) => p.grav === bot.grav);
      const other = o.portals.find((p) => p.grav !== bot.grav);
      if (mine && other) {
        const otherInit = game.ai2[other.grav].init;
        const mi = tileIdx(g, mine), oi = tileIdx(game.layerGrid(other.grav), other);
        f[mi] = Math.min(f[mi], otherInit[oi] + OBJ.PORTAL_COST);
      }
    }
    if (wantsOrb) {
      for (const q of o.orbs) if (q.grav === bot.grav) f[tileIdx(g, q)] -= ORB_PULL;
    }
    L.flee[key] = dijkstra8(g, f);
  }
  return L.flee[key];
}

function botSkill(bot, game, dt) {
  const ai = bot.ai2, L = game.ai2[bot.grav], g = game.layerGrid(bot.grav);
  const i = tileIdx(g, bot), d = L.dH[i], exposed = !!L.los[i];
  const now = {
    dash: d < 4.5 || (exposed && d < 7.5),
    smoke: exposed && d > 1.2,
    trap: d < 5 && game.hunter.grav === bot.grav,
    shield: d < 2.4 || (exposed && d < 9),
  }[bot.skill];
  if (!now) { ai.useT = (0.2 + Math.random() * 0.45) * diff(game).skill; return; }
  ai.useT -= dt;
  if (ai.useT <= 0) game.useSkill(bot);
}

function crowd(bot, game, x, y) {
  let c = 0;
  for (const p of game.players) {
    if (p === bot || !p.alive || p.role !== 'runner' || p.grav !== bot.grav) continue;
    const d = Math.hypot(p.x - x - 0.5, p.y - y - 0.5);
    if (d < 2.5) c += (2.5 - d) * 1.5;
  }
  return c;
}

function steer(bot, wp, speed, g, dt, face, onGlass = null) {
  const dx = wp.x - bot.x, dy = wp.y - bot.y, d = Math.hypot(dx, dy);
  if (d < 1e-3) return;
  const sp = Math.min(speed, d / dt);
  moveFree(bot, (dx / d) * sp, (dy / d) * sp, dt, g, CFG.PLAYER_R, onGlass);
  if (face) turnToward(bot, Math.atan2(dy, dx), CFG.BOT_TURN * dt);
}

function nextWaypoint(bot, g, field, extra, allowGlass = false) {
  const tx = Math.floor(bot.x), ty = Math.floor(bot.y);
  let bestV = field[ty * g.w + tx] + (extra ? extra(tx, ty) : 0), best = null;
  for (const [dx, dy] of N8) {
    if (!(allowGlass ? canStep8Glass(g, tx, ty, dx, dy) : canStep8(g, tx, ty, dx, dy))) continue;
    const nx = tx + dx, ny = ty + dy;
    const v = field[ny * g.w + nx] + (extra ? extra(nx, ny) : 0);
    if (v < bestV - 1e-3) { bestV = v; best = { x: nx + 0.5, y: ny + 0.5 }; }
  }
  return best || { x: tx + 0.5, y: ty + 0.5 };
}

export function botRunner(bot, game, dt) {
  const ai = bot.ai2;
  let g = game.layerGrid(bot.grav);

  // Smart gravity flip: dodge hunter, stomp when right above/below hunter, or flip-smash opposite glass for turbo!
  ai.flipT -= dt;
  if (bot.flipCD <= 0 && ai.flipT <= 0) {
    const h = game.hunter;
    const hd = Math.hypot(h.x - bot.x, h.y - bot.y);
    const L = game.ai2[bot.grav], otherL = game.ai2[-bot.grav];
    const oppG = game.layerGrid(-bot.grav);
    const i = tileIdx(g, bot);
    const exposed = !!L.los[i];
    const sameClose = h.grav === bot.grav && hd < 5.0;
    const canStomp = h.grav !== bot.grav && hd <= CFG.FLIP_STOMP_R * 0.9 && hd > 0.8;
    const overGlass = oppG.inner[i] && oppG.t[i];
    const oppSafer = !otherL.los[i] && otherL.init[i] < L.init[i] - 2.0;
    const blocked = g.isWall(Math.floor(bot.x + Math.cos(bot.theta) * 0.7), Math.floor(bot.y + Math.sin(bot.theta) * 0.7));
    if (canStomp || (sameClose && (exposed || hd < 3.4 || blocked)) || (overGlass && hd < 7.5 && bot.smashT <= 0) || (exposed && oppSafer)) {
      if (game.flip(bot)) {
        ai.wp = null;
        ai.flipT = 0.55 + Math.random() * 0.75;
        g = game.layerGrid(bot.grav);
      }
    } else {
      ai.flipT = 0.22 + Math.random() * 0.3;
    }
  }

  ai.repick -= dt;
  const reached = ai.wp && Math.hypot(bot.x - ai.wp.x, bot.y - ai.wp.y) < 0.12;
  if (!ai.wp || reached || ai.repick <= 0) {
    ai.repick = 0.35;
    ai.wp = nextWaypoint(bot, g, fleeField(bot, game), (x, y) => crowd(bot, game, x, y));
  }
  if (bot.skill) botSkill(bot, game, dt);
  const onGlass = bot.dashT > 0 ? (tx, ty) => game.shatter(bot.grav, tx, ty, bot.id) : null;
  steer(bot, ai.wp, game.runnerSpeed(bot) * diff(game).runner, g, dt, true, onGlass);
}

/**
 * What a hunter may know: pings, glass-transparent sight (canSpot), and nearby footsteps.
 */
export function track(h, game, mem) {
  const know = (mem.know ??= new Map()), used = (mem.used ??= new WeakSet());
  for (const p of game.pings) {
    if (used.has(p)) continue;
    used.add(p);
    know.set(p.id, { x: p.x, y: p.y, grav: p.grav });
  }
  let best = null, bd = Infinity;
  for (const r of game.runnersAlive()) {
    const g = game.layerGrid(r.grav);
    const dLayer = game.ai2[r.grav].dH[tileIdx(g, r)];
    const near = dLayer < 3.5;
    const live = near || game.canSpot(h.x, h.y, r.x, r.y) || (Math.hypot(r.x - h.x, r.y - h.y) <= CFG.SHOT_RANGE && game.sees(h.x, h.y, r.x, r.y, h.grav, r.grav));
    if (live) know.set(r.id, { x: r.x, y: r.y, grav: r.grav });
    const k = know.get(r.id);
    if (!k) continue;
    if (!live && k.grav === h.grav && Math.hypot(k.x - h.x, k.y - h.y) < 0.8) { know.delete(r.id); continue; }
    const d = game.ai2[k.grav].dH[tileIdx(game.layerGrid(k.grav), k)];
    if (d < bd) { bd = d; best = { x: k.x, y: k.y, grav: k.grav, runner: r }; }
  }
  if (best) { mem.roam = null; return best; }
  if (!mem.roam || Math.hypot(mem.roam.x - h.x, mem.roam.y - h.y) < 0.8) mem.roam = game.freeSpot(5, h.grav);
  return { ...mem.roam, runner: null };
}

export function botHunter(bot, game, dt) {
  const ai = bot.ai2, w = game.weapon, axe = game.axe;
  const runners = game.runnersAlive();
  if (!runners.length) return;
  const frozen = game.t < CFG.HUNTER_FREEZE;
  let g = game.layerGrid(bot.grav);

  const onGlass = !frozen ? (tx, ty) => {
    if (!game.shatter(bot.grav, tx, ty, bot.id)) return false;
    game.slowT = Math.max(game.slowT, w.ramT ?? CFG.GLASS_RAM_T);
    game.slowK = Math.min(game.slowK, w.ramSlow ?? CFG.GLASS_RAM_SLOW);
    return true;
  } : null;

  // Thrown axe: go fetch it (flipping layer if it landed on the opposite plane).
  if (axe && axe.state !== 'hand') {
    if (axe.state === 'fly') return;
    if (axe.grav !== bot.grav && bot.flipCD <= 0 && !frozen) {
      game.flip(bot);
      g = game.layerGrid(bot.grav);
      ai.fetch = false;
    }
    if (!ai.fetch || ai.chaseGrav !== bot.grav) {
      ai.fetch = true;
      ai.wp = null;
      ai.chaseGrav = bot.grav;
      ai.chase = distFrom8Glass(g, Math.floor(axe.x), Math.floor(axe.y), 1.4);
    }
    follow(bot, ai, g, dt, axe.grav === bot.grav ? axe : null, game.hunterSpeed() * diff(game).hunter, true, onGlass);
    return;
  }
  if (ai.fetch) { ai.fetch = false; ai.retarget = 0; ai.aimAt = null; }

  // Track nearest known runner.
  ai.retarget -= dt;
  if (ai.retarget <= 0 || !ai.chase || ai.chaseGrav !== bot.grav || (ai.target && !ai.target.alive)) {
    ai.retarget = 0.28;
    const go = track(bot, game, (ai.mem ??= {}));
    ai.target = go.runner;
    ai.targetGrav = go.grav;
    ai.chaseGrav = bot.grav;
    ai.chase = distFrom8Glass(g, Math.floor(go.x), Math.floor(go.y), 2.8);
  }

  // Flip to match target's gravity plane when needed (always for melee, or when close/obstructed).
  if (!frozen && bot.flipCD <= 0 && ai.target && ai.target.alive && ai.target.grav !== bot.grav) {
    const td = Math.hypot(ai.target.x - bot.x, ai.target.y - bot.y);
    const hasShot = game.sees(bot.x, bot.y, ai.target.x, ai.target.y, bot.grav, ai.target.grav);
    if (w.kind === 'melee' || (!hasShot && td < 7) || td < 3.2) {
      if (game.flip(bot)) {
        g = game.layerGrid(bot.grav);
        ai.wp = null;
        ai.retarget = 0;
      }
    }
  }

  // Attack the nearest runner with clear 3D shot (or through 1 glass pane for guns/shotgun/axe!).
  let vis = null, vd = Infinity, clear = false;
  for (const r of runners) {
    const d = Math.hypot(r.x - bot.x, r.y - bot.y);
    if (d > CFG.SHOT_RANGE || d >= vd) continue;
    const direct = game.sees(bot.x, bot.y, r.x, r.y, bot.grav, r.grav);
    const throughGlass = !direct && w.kind !== 'melee' && d <= Math.min(w.reach, CFG.GLASS_VIEW) && game.canSpot(bot.x, bot.y, r.x, r.y);
    if (direct || (throughGlass && !clear)) {
      if (direct && !clear) { vd = d; vis = r; clear = true; }
      else if (direct === clear) { vd = d; vis = r; }
    }
  }

  if (vis) {
    if (ai.aimAt !== vis) {
      ai.aimAt = vis;
      ai.react = (CFG.BOT_REACT[0] + Math.random() * (CFG.BOT_REACT[1] - CFG.BOT_REACT[0])) * diff(game).react;
    }
    ai.react -= dt;
    const lead = w.kind === 'throw' ? (vd * CFG.TILE) / w.flySpeed : 0;
    const ax = vis.x + (vis.vx || 0) * lead, ay = vis.y + (vis.vy || 0) * lead;
    const want = Math.atan2(ay - bot.y, ax - bot.x);
    turnToward(bot, want, CFG.BOT_TURN * dt);
    const near = w.kind === 'melee' ? (vis.grav === bot.grav && vd <= w.reach * 0.95) : vd <= w.reach * 0.95;
    if (!frozen && near && ai.react <= 0 && game.canAttack() && Math.abs(angleDiff(bot.theta, want)) < 0.22) {
      const oh = game.eyeH(bot), th = game.bodyCenterH(vis);
      const aimPitch = w.kind === 'throw' ? throwPitch(w, vd, oh, th, bot.grav) : Math.atan2(th - oh, Math.max(0.5, vd * CFG.TILE));
      if (w.kind === 'gun') game.attack(bot, aimPitch, vis);
      else {
        const keep = bot.theta;
        bot.theta = want + gauss() * CFG.BOT_AIM_ERR * diff(game).err;
        game.attack(bot, aimPitch);
        bot.theta = keep;
      }
    }
  } else ai.aimAt = null;
  if (frozen) return;

  const speed = game.hunterSpeed() * diff(game).hunter * (vis ? w.aimSlow : 1);
  const direct = vis && vis === ai.target && vis.grav === bot.grav && vd < 1.8 ? vis : null;
  follow(bot, ai, g, dt, direct, speed, !vis, onGlass);
}

function follow(bot, ai, g, dt, direct, speed, face = true, onGlass = null) {
  if (direct && Math.hypot(direct.x - bot.x, direct.y - bot.y) < 1.8 && hasLOS(g, bot.x, bot.y, direct.x, direct.y)) {
    ai.wp = null;
    steer(bot, direct, speed, g, dt, face, onGlass);
    return;
  }
  ai.repick -= dt;
  const reached = ai.wp && Math.hypot(bot.x - ai.wp.x, bot.y - ai.wp.y) < 0.12;
  if (!ai.wp || reached || ai.repick <= 0) {
    ai.repick = 0.28;
    ai.wp = nextWaypoint(bot, g, ai.chase, null, true);
  }
  steer(bot, ai.wp, speed, g, dt, face, onGlass);
}

const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());

/** Pitch that brings the thrown axe from `oh` to `th` after `d` tiles under gravity `grav`. */
export function throwPitch(w, d, oh = CFG.EYE_H, th = 1.0, grav = 1) {
  const t = Math.max(0.05, (d * CFG.TILE) / w.flySpeed);
  return Math.atan(((th - oh) / t + (w.gravity * grav * t) / 2) / w.flySpeed);
}
