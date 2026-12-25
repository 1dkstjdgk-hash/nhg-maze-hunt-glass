// The rules of a match, without a screen: 2D maze race -> 3D dual-layer glass maze hunt with gravity flip.
// Used three ways: game.js plays it in the browser, server/room.js runs it for an online room, and
// tools/balance.mjs measures it.
import { CFG } from './config.js';
import { makeRng } from './rng.js';
import { DIRS, generateMaze, bfs4, distFrom8, pickLayout, pickCollapse } from './maze.js';
import { SHAPES, RANDOM_SHAPES } from './shapes.js';
import { nextTheme } from './themes.js';
import { castRay3D, hasLOS, hasLOS3D, hasOpaqueLOS } from './vision.js';
import { moveOnRails, moveFree, turnToward, resolveCircle, angleDiff } from './movement.js';
import { WEAPONS, makeDeck } from './weapons.js';
import { SKILLS, SKILL_IDS, OBJ } from './skills.js';
import { DIFFS } from './settings.js';
import * as Bots from './bots.js';

export const DIR_ANGLE = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
const PICKUP_R = 0.55;

export const SEATS = [
  { name: '주황', color: 0xff7a00, css: '#ff7a00' },
  { name: '초록', color: 0x1f9d55, css: '#1f9d55' },
  { name: '파랑', color: 0x1f6feb, css: '#1f6feb' },
  { name: '보라', color: 0x8e44ad, css: '#8e44ad' },
];

export const openDir = (g, x, y) => {
  for (let d = 0; d < 4; d++) if (g.isOpen(x + DIRS[d][0], y + DIRS[d][1])) return d;
  return 0;
};
export const newStats = () => ({ kills: 0, shots: 0, hits: 0, hunts: 0, runs: 0, survived: 0, skills: 0, flips: 0, shatters: 0 });

export class Rules {
  constructor() {
    this.players = SEATS.map((d, id) => ({
      ...d, id, human: false, x: 1.5, y: 1.5, dir: -1, theta: 0, yaw: 0, pitch: 0, grav: 1, flipCD: 0, boostT: 0, smashT: 0, stunT: 0,
      alive: true, role: null, score: 0, kills: 0, roundPts: 0, deathT: 0, stats: newStats(),
    }));
    this.state = 'menu';
    this.rounds = 5;
    this.diff = 'normal';
    this.shapeMode = 'mix';
    this.mode = 'mix';
    this.round = 0;
    this.done = 0;
    this.t = 0;
    this.fireCD = 0;
    this.slowT = 0;
    this.slowK = 1;
    this.trapped = false;
    this.objN = 0;
    this.clearObjects();
    this.axe = null;
    this.deck = makeDeck(this.mode, this.rounds);
  }

  /** Something happened that players may see or hear. */
  emit() {}

  /** Moves everyone who is not a bot, in phase 1 and phase 2. */
  drivePeople() {}

  get bots() { return this.players.filter((p) => !p.human); }

  /** Grid for a given gravity plane (1 = floor, -1 = ceiling). */
  layerGrid(grav = 1) { return grav === -1 && this.gridCeil ? this.gridCeil : (this.gridFloor || this.grid); }

  /** Vertical eye height in metres for player p. */
  eyeH(p) { return p.grav === -1 ? CFG.ROOM_H - CFG.EYE_H : CFG.EYE_H; }

  /** Vertical centre of player p's body in metres. */
  bodyCenterH(p) { return p.grav === -1 ? CFG.ROOM_H - CFG.BODY_H * 0.55 : CFG.BODY_H * 0.55; }

  /** Vertical hit interval [minH, maxH] in metres for player p. */
  bodyRange(p) {
    return p.grav === -1 ? [CFG.ROOM_H - CFG.BODY_H - 0.2, CFG.ROOM_H] : [0, CFG.BODY_H + 0.2];
  }

  /** Tiles within which runners are in danger right now. */
  threatRange() { return this.axe && this.axe.state !== 'hand' ? 0 : this.weapon.threat; }

  hunterSpeed() {
    const h = this.hunter;
    const ceilK = h && h.grav === -1 ? CFG.CEIL_SPEED : 1;
    const smashK = h && h.smashT > 0 ? 1.28 : 1;
    return CFG.P2_SPEED * this.weapon.speed * ceilK * smashK * (this.slowT > 0 ? this.slowK : 1);
  }

  setHuman(p, human) {
    if (p.human === human) return;
    p.human = human;
    if (human) return;
    if (this.state === 'ready' || this.state === 'phase1') Bots.initBotPhase1(p, this.grid);
    else Bots.initBotPhase2(p);
  }

  /* ---------- round setup ---------- */

  pickShape() {
    const pool = RANDOM_SHAPES.filter((id) => id !== this.shape);
    this.shape = SHAPES[this.shapeMode] ? this.shapeMode : pool[Math.floor(Math.random() * pool.length)];
    return SHAPES[this.shape];
  }

  setupRound() {
    this.weapon = WEAPONS[this.deck[Math.min(this.done, this.deck.length - 1)]];
    this.seed = (Math.random() * 2 ** 32) >>> 0;
    const rng = makeRng(this.seed);
    const shape = this.pickShape();
    let g, layout;
    for (let i = 0; i < 12; i++) {
      const g2 = generateMaze(shape, CFG.BRAID, rng), l2 = pickLayout(g2, CFG.VIEW_RANGE, rng);
      if (!layout || l2.spread < layout.spread) { g = g2; layout = l2; }
      if (layout.spread <= 0.1) break;
    }
    this.grid = g;
    const spawns = rng.shuffle(layout.spawns);
    this.item = layout.item;
    this.spread = layout.spread;
    this.itemField = bfs4(g, this.item.x, this.item.y);
    this.clearRound();
    this.players.forEach((p, i) => {
      const s = spawns[i];
      p.x = s.x + 0.5;
      p.y = s.y + 0.5;
      p.theta = DIR_ANGLE[openDir(g, s.x, s.y)];
      if (!p.human) Bots.initBotPhase1(p, g);
    });
  }

  clearRound() {
    for (const p of this.players) {
      Object.assign(p, {
        dir: -1, alive: true, role: null, kills: 0, roundPts: 0, deathT: 0, pitch: 0, grav: 1, flipCD: 0, boostT: 0, smashT: 0, stunT: 0,
        skill: null, dashT: 0, shieldT: 0, dazeT: 0, walked: 0, lx: null, wk: -1, wd: -1,
      });
    }
    Object.assign(this, {
      hunter: null, grid2: null, gridFloor: null, gridCeil: null, ai2: null, hint: null, hintOn: false, revealed: false,
      tickAt: -1, heartT: 0, ammo: 0, axe: null, fireCD: 0, slowT: 0, slowK: 1, trapped: false, endTimer: -1, endReason: '',
      pings: [], pingN: 0, pingT: 0,
    });
    this.clearObjects();
  }

  nextRound() {
    this.round = this.done + 1;
    this.setupRound();
    this.state = 'ready';
    this.t = 0;
  }

  update(dt) {
    if (this.fireCD > 0) this.fireCD -= dt;
    if (this.slowT > 0) this.slowT -= dt;
    else { this.trapped = false; this.slowK = 1; }
    for (const p of this.players) {
      if (p.flipCD > 0) p.flipCD = Math.max(0, p.flipCD - dt);
      if (p.boostT > 0) p.boostT = Math.max(0, p.boostT - dt);
      if (p.smashT > 0) p.smashT = Math.max(0, p.smashT - dt);
      if (p.stunT > 0) p.stunT = Math.max(0, p.stunT - dt);
    }
    this.t += dt;
    if (this.state === 'ready') {
      if (this.t < CFG.READY) return;
      this.state = 'phase1';
      this.t = 0;
      this.tickAt = -1;
    } else if (this.state === 'phase1') this.updatePhase1(dt);
    else if (this.state === 'transition') { if (this.t >= CFG.TRANSITION) this.beginPhase2(); }
    else if (this.state === 'phase2') this.updatePhase2(dt);
  }

  /* ---------- phase 1: fast 2D search ---------- */

  walk1(p, dir, dt) {
    moveOnRails(p, CFG.P1_SPEED * dt, this.grid, () => dir);
    if (p.dir >= 0) turnToward(p, DIR_ANGLE[p.dir], 14 * dt);
  }

  updatePhase1(dt) {
    const g = this.grid, step = CFG.P1_SPEED * dt;
    this.drivePeople(dt);
    for (const b of this.bots) {
      Bots.botPhase1(b, this, dt);
      moveOnRails(b, step, g, (x, y) => Bots.botChooseDir(b, g, x, y));
      if (b.dir >= 0) turnToward(b, DIR_ANGLE[b.dir], 14 * dt);
    }

    if (!this.hintOn && this.t >= CFG.P1_HINT) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * 2;
      this.hint = { x: this.item.x + 0.5 + Math.cos(a) * r, y: this.item.y + 0.5 + Math.sin(a) * r, r: CFG.HINT_RADIUS };
      this.hintOn = true;
      this.emit('hint', this.hint);
    }
    if (!this.revealed && this.t >= CFG.P1_REVEAL) {
      this.revealed = true;
      this.emit('reveal', {});
    }

    const ix = this.item.x + 0.5, iy = this.item.y + 0.5;
    let best = null, bd = PICKUP_R;
    for (const p of this.players) {
      const d = Math.hypot(p.x - ix, p.y - iy);
      if (d < bd) { bd = d; best = p; }
    }
    if (!best && this.t >= CFG.P1_MAX) {
      bd = Infinity;
      for (const p of this.players) {
        const v = this.itemField[Math.floor(p.y) * g.w + Math.floor(p.x)];
        if (v >= 0 && v < bd) { bd = v; best = p; }
      }
    }
    if (best) this.pickup(best);
  }

  pickup(p) {
    const ix = this.item.x + 0.5, iy = this.item.y + 0.5;
    const list = pickCollapse(this.grid, ix, iy, CFG.COLLAPSE_RATIO, CFG.COLLAPSE_FALLOFF, makeRng(this.seed ^ 0x9e3779b9));
    const d = { id: p.id, list: list.map((w) => [w.x, w.y]), theme: nextTheme(this.theme), ps: (Math.random() * 2 ** 32) >>> 0, ix, iy };
    this.applyPickup(d);
    this.emit('pickup', d);
  }

  /**
   * Weapon found: inner walls in `d.list` lift up to form the ceiling glass maze (`gridCeil`),
   * while the remaining inner walls become the floor glass maze (`gridFloor`).
   */
  applyPickup(d) {
    this.pick = d;
    const p = (this.hunter = this.players[d.id]);
    for (const q of this.players) {
      q.role = q === p ? 'hunter' : 'runner';
      q.dir = -1;
      q.grav = 1;
      q.flipCD = 0;
      q.boostT = 0;
      q.smashT = 0;
      q.stunT = 0;
    }
    this.ammo = this.weapon.ammo || Infinity;
    this.fireCD = 0;
    this.axe = this.weapon.kind === 'throw' ? { state: 'hand', x: p.x, y: p.y, h: CFG.EYE_H, grav: 1, pierce: 1 } : null;

    // Floor keeps remaining inner walls; ceiling gets the lifted inner walls (zero overlap!).
    const floor = this.grid.clone();
    const ceil = this.grid.clone();
    for (let i = 0; i < ceil.t.length; i++) if (ceil.inner[i]) ceil.t[i] = 0;
    for (const [x, y] of d.list) {
      floor.set(x, y, 0);
      ceil.set(x, y, 1);
    }
    this.gridFloor = this.grid2 = floor;
    this.gridCeil = ceil;
    this.theme = d.theme;
    this.plan = { arches: [], corners: [], solids: new Map() };
    this.state = 'transition';
    this.t = 0;
  }

  /* ---------- phase 2: 3D dual-layer glass hunt ---------- */

  beginPhase2() {
    this.grid = this.gridFloor;
    this.state = 'phase2';
    this.t = 0;
    this.endTimer = -1;
    this.placeObjects();
    this.ping();
    for (const b of this.players) Bots.initBotPhase2(b);
    Bots.analyze(this);
    this.analyzeT = 0.25;
    this.emit('hunt', {});
  }

  /** Shatter an inner glass wall tile on `layer` (1 = floor, -1 = ceiling). */
  shatter(layer, tx, ty, byId = -1) {
    const g = this.layerGrid(layer);
    if (!g || tx < 0 || ty < 0 || tx >= g.w || ty >= g.h) return false;
    const idx = ty * g.w + tx;
    if (!g.inner[idx] || !g.t[idx]) return false;
    g.t[idx] = 0;
    if (byId >= 0 && this.players[byId]) this.players[byId].stats.shatters++;
    this.emit('shatter', { layer, x: tx, y: ty, by: byId });
    return true;
  }

  /**
   * Flip between floor (grav=1) and ceiling (grav=-1) with huge tactical payoffs:
   * 1) Flip-Smash: deliberately flipping into an opposite-layer glass wall shatters it for a turbo boost + 45% CD refund (+ hunter CD/ammo refresh).
   * 2) Flip-Stomp Shockwave: landing near an opponent on the destination plane triggers a shockwave stun/slow!
   */
  flip(p) {
    if (this.state !== 'phase2' || !p.alive || this.endTimer >= 0 || p.flipCD > 0) return false;
    if (p.role === 'hunter' && this.t < CFG.HUNTER_FREEZE) return false;
    p.grav = -p.grav;
    const baseCD = p.role === 'hunter' ? (this.weapon.flipCD ?? CFG.FLIP_CD_HUNTER) : CFG.FLIP_CD;
    p.flipCD = baseCD;
    p.stats.flips++;

    const dest = this.layerGrid(p.grav);
    const r = CFG.PLAYER_R + 0.14; // slightly generous so aiming for a glass tile reliably triggers Flip-Smash!
    const x0 = Math.floor(p.x - r), x1 = Math.floor(p.x + r);
    const y0 = Math.floor(p.y - r), y1 = Math.floor(p.y + r);
    let broke = false;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (dest.isWall(x, y) && this.shatter(p.grav, x, y, p.id)) broke = true;
      }
    }
    resolveCircle(p, dest, CFG.PLAYER_R);

    // Payoff 1: Flip-Smash through glass wall!
    let ammoRefill = false;
    if (broke) {
      p.smashT = CFG.FLIP_SMASH_T;
      p.flipCD *= 1 - CFG.FLIP_SMASH_CD_CUT;
      if (p.role === 'hunter') {
        this.fireCD = 0;
        if (this.weapon.ammo && this.ammo < this.weapon.ammo) {
          this.ammo++;
          ammoRefill = true;
        }
      }
    }

    // Payoff 2: Flip-Stomp Shockwave on nearby opponent(s) on the destination plane!
    let stomp = false;
    if (p.role === 'runner') {
      const h = this.hunter;
      if (h && h.alive && h.grav === p.grav && Math.hypot(h.x - p.x, h.y - p.y) <= CFG.FLIP_STOMP_R) {
        this.slowT = Math.max(this.slowT, CFG.FLIP_STOMP_T);
        this.slowK = Math.min(this.slowK, CFG.FLIP_STOMP_SLOW);
        p.flipCD = 0; // ankle-breaker reset!
        stomp = true;
      }
    } else {
      for (const q of this.runnersAlive()) {
        if (q.grav === p.grav && Math.hypot(q.x - p.x, q.y - p.y) <= CFG.FLIP_STOMP_R) {
          q.stunT = Math.max(q.stunT, CFG.FLIP_STOMP_T);
          stomp = true;
        }
      }
    }

    this.emit('flip', { id: p.id, grav: p.grav, x: p.x, y: p.y, broke, stomp, ammoRefill });
    return true;
  }

  /** Walk in 3D: f = forward/back, s = right/left relative to p.theta (world horizontal). */
  walk2(p, f, s, dt) {
    if (!f && !s) return;
    if (p.role === 'hunter' && this.t < CFG.HUNTER_FREEZE) return;
    const c = Math.cos(p.theta), sn = Math.sin(p.theta);
    const vx = c * f - sn * s, vy = sn * f + c * s, l = Math.hypot(vx, vy);
    const sp = p.role === 'hunter' ? this.hunterSpeed() : this.runnerSpeed(p);
    const g = this.layerGrid(p.grav);
    const canRam = p.role === 'hunter' || p.dashT > 0;
    const onGlass = canRam ? (tx, ty) => {
      if (!this.shatter(p.grav, tx, ty, p.id)) return false;
      if (p.role === 'hunter') {
        this.slowT = Math.max(this.slowT, this.weapon.ramT ?? CFG.GLASS_RAM_T);
        this.slowK = Math.min(this.slowK, this.weapon.ramSlow ?? CFG.GLASS_RAM_SLOW);
      }
      return true;
    } : null;
    moveFree(p, (vx / l) * sp, (vy / l) * sp, dt, g, CFG.PLAYER_R, onGlass);
  }

  act(p) {
    if (p.role !== 'hunter') { this.useSkill(p); return true; }
    const ok = this.attack(p, p.pitch);
    if (ok) p.stats.shots++;
    return ok;
  }

  updatePhase2(dt) {
    this.analyzeT -= dt;
    if (this.analyzeT <= 0) {
      this.analyzeT = 0.25;
      Bots.analyze(this);
    }
    this.pingT -= dt;
    if (this.pingT <= 0 && this.endTimer < 0) this.ping();
    for (const p of this.players) { p.px = p.x; p.py = p.y; }
    this.drivePeople(dt);
    for (const b of this.bots) {
      if (!b.alive) continue;
      if (b.role === 'hunter') Bots.botHunter(b, this, dt);
      else Bots.botRunner(b, this, dt);
    }
    if (dt > 0) for (const p of this.players) { p.vx = (p.x - p.px) / dt; p.vy = (p.y - p.py) / dt; }
    if (this.axe) this.updateAxe(dt);
    this.updateObjects(dt);

    if (this.endTimer < 0) {
      const alive = this.runnersAlive().length;
      if (alive === 0) { this.endTimer = 1.2; this.endReason = 'ace'; }
      else if (this.ammo <= 0) { this.endTimer = 1.0; this.endReason = 'ammo'; }
      else if (this.t >= CFG.P2_TIME) { this.endTimer = 0; this.endReason = 'time'; }
    } else {
      this.endTimer -= dt;
      if (this.endTimer <= 0) this.endRound();
    }
  }

  runnersAlive() { return this.players.filter((p) => p.role === 'runner' && p.alive); }

  /* ---------- vision & hunter map ---------- */

  mark(p) { return { id: p.id, x: p.x, y: p.y, grav: p.grav, css: p.css, t: this.t }; }

  ping() {
    this.pings = this.runnersAlive().map((p) => this.mark(p));
    this.pingN++;
    this.pingT = CFG.PING_EVERY;
    if (this.t > 0) this.emit('ping', {});
  }

  runnerSpeed(p) {
    const ceilK = p.grav === -1 ? CFG.CEIL_SPEED : 1;
    const smashK = p.smashT > 0 ? CFG.FLIP_SMASH_MULT : 1;
    const dashK = p.dashT > 0 ? SKILLS.dash.mult : 1;
    const boostK = p.boostT > 0 ? OBJ.PORTAL_BOOST : 1;
    const stunK = p.stunT > 0 ? 0.42 : 1;
    return CFG.P2_SPEED * ceilK * Math.max(smashK, dashK, boostK) * stunK;
  }

  clearObjects() { this.objects = { orbs: [], portals: [], smokes: [], traps: [], portalCD: 0 }; }

  /** True if a smoke cloud blocks the horizontal segment between (ax, ay) and (bx, by). */
  smokeBlocked(ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    if (l2 < 0.64) return false;
    return this.objects.smokes.some((s) => {
      const u = Math.max(0, Math.min(1, ((s.x - ax) * dx + (s.y - ay) * dy) / l2));
      return Math.hypot(ax + dx * u - s.x, ay + dy * u - s.y) < s.r * 0.85;
    });
  }

  /** Clear physical shot line in 3D (blocked by outer walls, glass walls, AND smoke). */
  sees(ax, ay, bx, by, aGrav = 1, bGrav = 1) {
    const ah = aGrav === -1 ? CFG.ROOM_H - CFG.EYE_H : CFG.EYE_H;
    const bh = bGrav === -1 ? CFG.ROOM_H - CFG.BODY_H * 0.55 : CFG.BODY_H * 0.55;
    if (!hasLOS3D(this.gridFloor, this.gridCeil, ax, ay, ah, bx, by, bh)) return false;
    return !this.smokeBlocked(ax, ay, bx, by);
  }

  /** Visual sight through transparent glass (only blocked by opaque outer walls & smoke, within GLASS_VIEW). */
  canSpot(ax, ay, bx, by) {
    if (Math.hypot(bx - ax, by - ay) > CFG.GLASS_VIEW) return false;
    if (!hasOpaqueLOS(this.gridFloor, ax, ay, bx, by)) return false;
    return !this.smokeBlocked(ax, ay, bx, by);
  }

  /** Random reachable floor/ceiling tile on `grav` plane. */
  freeSpot(gap, grav = 1) {
    const g = this.layerGrid(grav), h = this.hunter, near = [h, ...this.objects.orbs, ...this.objects.portals];
    const reach = grav === -1 ? this.reachCeil : this.reachFloor;
    let best = null, bd = -1;
    for (let i = 0; i < 60 && bd < gap; i++) {
      const x = 1 + Math.floor(Math.random() * (g.w - 2)), y = 1 + Math.floor(Math.random() * (g.h - 2));
      const idx = y * g.w + x;
      if (g.isWall(x, y) || (reach && reach[idx] === Infinity)) continue;
      const d = Math.min(...near.map((o) => Math.hypot(o.x - x - 0.5, o.y - y - 0.5)));
      if (d > bd) { bd = d; best = { x: x + 0.5, y: y + 0.5, grav }; }
    }
    return best || { x: h.x, y: h.y, grav };
  }

  placeObjects() {
    this.clearObjects();
    const h = this.hunter, o = this.objects;
    this.reachFloor = this.reach = distFrom8(this.gridFloor, Math.floor(h.x), Math.floor(h.y));
    // Find an open ceiling tile near hunter to seed ceiling reachability
    let cx = Math.floor(h.x), cy = Math.floor(h.y);
    if (this.gridCeil.isWall(cx, cy)) {
      const open = this.gridCeil.cellTiles().find((c) => !this.gridCeil.isWall(c.x, c.y));
      if (open) { cx = open.x; cy = open.y; }
    }
    this.reachCeil = distFrom8(this.gridCeil, cx, cy);

    // Cross-layer slingshot portal pair: portal A on floor (1), portal B on ceiling (-1)!
    const a = this.freeSpot(6, 1);
    let b = null;
    const off = (p) => Math.abs(Math.hypot(p.x - a.x, p.y - a.y) - OBJ.PORTAL_GAP);
    for (let i = 0; i < 24; i++) {
      const c = this.freeSpot(6, -1);
      if (!b || off(c) < off(b)) b = c;
    }
    o.portals.push(a, b);

    const kinds = makeRng(this.seed).shuffle([...SKILL_IDS]);
    this.runnersAlive().forEach((p, i) => {
      const s = this.spotNear(p);
      if (s) o.orbs.push({ ...s, grav: 1, kind: kinds[i % kinds.length], n: ++this.objN });
    });
    while (o.orbs.length < OBJ.ORBS) this.spawnOrb();
    this.orbT = OBJ.ORB_RESPAWN;
  }

  spotNear(p) {
    const g = this.gridFloor, d = distFrom8(g, Math.floor(p.x), Math.floor(p.y)), { orbs, portals } = this.objects;
    let best = null, bv = -Infinity;
    for (let y = 1; y < g.h - 1; y++) {
      for (let x = 1; x < g.w - 1; x++) {
        const i = y * g.w + x;
        if (g.isWall(x, y) || d[i] < 2 || d[i] > 4) continue;
        if ([...orbs, ...portals].some((o) => Math.hypot(o.x - x - 0.5, o.y - y - 0.5) < 1)) continue;
        const v = this.reachFloor[i] + Math.random();
        if (v > bv) { bv = v; best = { x: x + 0.5, y: y + 0.5 }; }
      }
    }
    return best;
  }

  spawnOrb() {
    const o = this.objects.orbs, missing = SKILL_IDS.filter((id) => !o.some((q) => q.kind === id));
    const pool = missing.length ? missing : SKILL_IDS;
    const ceilCount = o.filter((q) => q.grav === -1).length;
    const grav = ceilCount < 5 ? -1 : 1; // keep ~5 orbs on ceiling, ~7 on floor
    o.push({ ...this.freeSpot(4, grav), kind: pool[Math.floor(Math.random() * pool.length)], n: ++this.objN });
  }

  updateObjects(dt) {
    const o = this.objects, h = this.hunter;
    for (const s of o.smokes) s.t -= dt;
    o.smokes = o.smokes.filter((s) => s.t > 0);
    if (o.orbs.length < OBJ.ORBS) {
      this.orbT -= dt;
      if (this.orbT <= 0) { this.orbT = OBJ.ORB_RESPAWN; this.spawnOrb(); }
    } else this.orbT = OBJ.ORB_RESPAWN;

    o.portalCD = Math.max(0, o.portalCD - dt);
    for (const p of this.runnersAlive()) {
      p.dashT = Math.max(0, p.dashT - dt);
      p.shieldT = Math.max(0, p.shieldT - dt);
      p.dazeT = Math.max(0, p.dazeT - dt);
      if (!p.skill) {
        const i = o.orbs.findIndex((q) => q.grav === p.grav && Math.hypot(q.x - p.x, q.y - p.y) < OBJ.PICK_R);
        if (i >= 0) {
          p.skill = o.orbs[i].kind;
          o.orbs.splice(i, 1);
          this.emit('orb', { id: p.id });
        }
      }
      if (o.portalCD <= 0) {
        const i = o.portals.findIndex((q) => q.grav === p.grav && Math.hypot(q.x - p.x, q.y - p.y) < OBJ.PORTAL_R);
        if (i >= 0) this.teleport(p, o.portals[1 - i]);
      }
    }
    for (const t of o.traps) t.arm -= dt;
    const hit = o.traps.findIndex((t) => t.arm <= 0 && t.grav === h.grav && Math.hypot(t.x - h.x, t.y - h.y) < SKILLS.trap.r);
    if (hit >= 0) {
      o.traps.splice(hit, 1);
      this.slowT = SKILLS.trap.slowT;
      this.slowK = SKILLS.trap.slow;
      this.trapped = true;
      this.emit('trap', { id: h.id, x: h.x, y: h.y, grav: h.grav });
    }
  }

  teleport(p, to) {
    p.x = p.px = to.x;
    p.y = p.py = to.y;
    p.grav = to.grav;
    this.objects.portalCD = OBJ.PORTAL_CD;
    p.boostT = OBJ.PORTAL_BOOST_T; // fast slingshot burst!
    this.pings = [...this.pings.filter((m) => m.id !== p.id), this.mark(p)];
    const g = this.layerGrid(p.grav);
    if (p.human) p.theta = DIR_ANGLE[openDir(g, Math.floor(to.x), Math.floor(to.y))];
    else if (p.ai2) p.ai2.wp = null;
    this.emit('portal', { id: p.id, x: p.x, y: p.y, grav: p.grav, th: p.theta });
  }

  useSkill(p) {
    const s = SKILLS[p.skill];
    if (!s || !p.alive || this.endTimer >= 0) return;
    p.skill = null;
    p.stats.skills++;
    if (s.id === 'dash') p.dashT = s.time;
    else if (s.id === 'shield') p.shieldT = s.time;
    else if (s.id === 'smoke') this.objects.smokes.push({ x: p.x, y: p.y, grav: p.grav, r: s.r, t: s.time, n: ++this.objN });
    else this.objects.traps.push({ x: p.x, y: p.y, grav: p.grav, r: 0.9, arm: s.arm, n: ++this.objN });
    this.emit('skill', { id: p.id, kind: s.id, x: p.x, y: p.y, grav: p.grav });
  }

  /* ---------- 3D dual-layer attacks ---------- */

  canAttack() {
    return this.ammo > 0 && this.fireCD <= 0 && this.t >= CFG.HUNTER_FREEZE && this.endTimer < 0 && !(this.axe && this.axe.state !== 'hand');
  }

  attack(h, pitch, target = null) {
    if (!this.canAttack()) return false;
    const w = this.weapon;
    this.fireCD = h.human ? w.cd : w.botCd ?? w.cd;
    if (w.ammo) this.ammo--;
    if (w.kind === 'melee') this.swing(h);
    else if (w.kind === 'blast') this.blast(h, pitch);
    else if (w.kind === 'throw') this.throwAxe(h, pitch);
    else if (h.human) this.aimedShot(h, pitch);
    else this.botShot(h, target);
    return true;
  }

  /** Pistol shot in 3D: hits nearest runner before any wall/glass, or shatters the first glass wall hit. */
  aimShot(me, pitch) {
    const dx = Math.cos(me.theta), dy = Math.sin(me.theta), tanP = Math.tan(pitch);
    const oh = this.eyeH(me), maxR = this.weapon.reach || CFG.SHOT_RANGE;
    const ray = castRay3D(this.gridFloor, this.gridCeil, me.x, me.y, oh, dx, dy, tanP, maxR);
    let hit = null, hs = ray.dist, hh = ray.h;
    for (const r of this.runnersAlive()) {
      if (r.hidden) continue;
      const rx = r.x - me.x, ry = r.y - me.y, along = rx * dx + ry * dy;
      if (along <= 0 || along >= hs) continue;
      if (Math.abs(rx * dy - ry * dx) > CFG.HIT_R) continue;
      const h = oh + tanP * along * CFG.TILE;
      const [lo, hi] = this.bodyRange(r);
      if (h < lo || h > hi) continue;
      hit = r;
      hs = along;
      hh = h;
    }
    return {
      hit,
      end: { x: me.x + dx * hs, y: me.y + dy * hs, h: hh },
      glass: !hit && ray.glass ? ray : null,
    };
  }

  aimedShot(me, pitch) {
    const { hit, end, glass } = this.aimShot(me, pitch);
    this.emit('shot', { id: me.id, ends: [end] });
    if (hit) this.kill(me, hit);
    else if (glass && this.shatter(glass.layer, glass.gx, glass.gy, me.id)) {
      if (this.weapon.ammo) this.ammo++;
      this.fireCD = Math.max(this.fireCD, 1.65);
    }
  }

  botShot(b, target) {
    const oh = this.eyeH(b), th = this.bodyCenterH(target);
    const d = Math.hypot(target.x - b.x, target.y - b.y);
    const dx = (target.x - b.x) / Math.max(d, 1e-6), dy = (target.y - b.y) / Math.max(d, 1e-6);
    const tanP = (th - oh) / Math.max(d * CFG.TILE, 0.1);
    const maxR = this.weapon.reach || CFG.SHOT_RANGE;
    const ray = castRay3D(this.gridFloor, this.gridCeil, b.x, b.y, oh, dx, dy, tanP, Math.min(maxR, d + 0.5));
    if (ray.glass && ray.dist < d - 0.1) {
      const end = { x: b.x + dx * ray.dist, y: b.y + dy * ray.dist, h: ray.h };
      this.emit('shot', { id: b.id, ends: [end] });
      if (this.shatter(ray.layer, ray.gx, ray.gy, b.id) && this.weapon.ammo) this.ammo++;
      this.fireCD = Math.max(this.fireCD, 1.65);
      return;
    }
    const crossPen = b.grav !== target.grav ? 0.92 : 1;
    const chance = Math.max(0.3, Math.min(0.9, 0.95 - 0.045 * d)) * crossPen * (target.human ? 0.85 : 1);
    const hit = Math.random() < 1 - (1 - chance) * DIFFS[this.diff].err;
    let to;
    if (hit) to = { x: target.x, y: target.y, h: th };
    else {
      const side = (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.6);
      const ang = Math.atan2(target.y - b.y, target.x - b.x) + Math.atan2(side, Math.max(d, 1));
      const mray = castRay3D(this.gridFloor, this.gridCeil, b.x, b.y, oh, Math.cos(ang), Math.sin(ang), tanP, CFG.SHOT_RANGE);
      to = { x: b.x + Math.cos(ang) * mray.dist, y: b.y + Math.sin(ang) * mray.dist, h: mray.h };
      if (mray.glass) this.shatter(mray.layer, mray.gx, mray.gy, b.id);
    }
    this.emit('shot', { id: b.id, ends: [to] });
    if (hit) this.kill(b, target);
  }

  /** Knife: nearest runner on the SAME gravity plane within arm's reach. */
  meleeTarget(h) {
    const w = this.weapon, g = this.layerGrid(h.grav);
    let best = null, bd = w.reach;
    for (const r of this.runnersAlive()) {
      if (r.hidden || r.grav !== h.grav) continue;
      const d = Math.hypot(r.x - h.x, r.y - h.y);
      if (d > bd) continue;
      if (d > 0.15 && Math.abs(angleDiff(h.theta, Math.atan2(r.y - h.y, r.x - h.x))) > w.arcR) continue;
      if (!hasLOS(g, h.x, h.y, r.x, r.y)) continue;
      best = r;
      bd = d;
    }
    return best;
  }

  swing(h) {
    const w = this.weapon, hit = this.meleeTarget(h);
    // Slash also shatters any glass tile directly in front on the same plane!
    let broke = false;
    const dx = Math.cos(h.theta), dy = Math.sin(h.theta);
    for (const step of [0.55, 1.05]) {
      const tx = Math.floor(h.x + dx * step), ty = Math.floor(h.y + dy * step);
      if (this.shatter(h.grav, tx, ty, h.id)) broke = true;
    }
    this.slowT = hit ? w.hitT : broke ? 0.2 : w.missT;
    this.slowK = hit ? w.hitSlow : broke ? 0.8 : w.missSlow;
    this.emit('swing', { id: h.id, hit: !!hit });
    if (hit) this.kill(h, hit);
  }

  /** Shotgun: everyone inside the 3D cone within range and with clear 3D LOS. */
  blastTargets(h, pitch) {
    const w = this.weapon, tanP = Math.tan(pitch), dx = Math.cos(h.theta), dy = Math.sin(h.theta);
    const oh = this.eyeH(h);
    return this.runnersAlive().filter((r) => {
      const rx = r.x - h.x, ry = r.y - h.y, along = rx * dx + ry * dy;
      if (r.hidden || along <= 0 || Math.hypot(rx, ry) > w.reach) return false;
      const spread = along * w.tanSpread;
      if (Math.abs(rx * dy - ry * dx) > CFG.HIT_R + spread) return false;
      const y = oh + tanP * along * CFG.TILE, sm = spread * CFG.TILE;
      const [lo, hi] = this.bodyRange(r);
      return y + sm >= lo && y - sm <= hi && hasLOS3D(this.gridFloor, this.gridCeil, h.x, h.y, oh, r.x, r.y, this.bodyCenterH(r));
    });
  }

  /** Pellets cast in 3D, also collecting glass tiles hit for shattering. */
  blastTrace(h, pitch) {
    const w = this.weapon, oh = this.eyeH(h), ends = [], glassHits = new Map();
    for (let i = 0; i < 9; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * Math.atan(w.tanSpread);
      const th = h.theta + Math.cos(a) * r;
      const p = pitch + Math.sin(a) * r;
      const ray = castRay3D(this.gridFloor, this.gridCeil, h.x, h.y, oh, Math.cos(th), Math.sin(th), Math.tan(p), w.reach);
      ends.push({ x: h.x + Math.cos(th) * ray.dist, y: h.y + Math.sin(th) * ray.dist, h: ray.h });
      if (ray.glass && ray.dist <= w.reach * 0.92) {
        const key = `${ray.layer}:${ray.gx},${ray.gy}`;
        if (!glassHits.has(key)) glassHits.set(key, ray);
      }
    }
    return { ends, glassHits: [...glassHits.values()] };
  }

  blastEnds(h, pitch) { return this.blastTrace(h, pitch).ends; }

  blast(h, pitch) {
    const hits = this.blastTargets(h, pitch);
    const { ends, glassHits } = this.blastTrace(h, pitch);
    this.emit('blast', { id: h.id, ends });
    let broke = 0;
    for (const g of glassHits) if (this.shatter(g.layer, g.gx, g.gy, h.id)) broke++;
    if (!hits.length && broke > 0 && this.weapon.ammo) this.ammo++; // breaching glass without a kill refunds the shell
    for (const r of hits) this.kill(h, r);
  }

  throwAxe(h, pitch) {
    const w = this.weapon;
    this.axe = {
      state: 'fly', x: h.x, y: h.y, h: this.eyeH(h), grav: h.grav, pierce: 1, theta: h.theta,
      vx: (Math.cos(h.theta) * w.flySpeed) / CFG.TILE, vy: (Math.sin(h.theta) * w.flySpeed) / CFG.TILE,
      vh: Math.max(-2.2, Math.min(2.2, Math.tan(pitch))) * w.flySpeed,
    };
    this.emit('throw', { id: h.id });
  }

  updateAxe(dt) {
    const a = this.axe, w = this.weapon, h = this.hunter;
    if (a.state === 'ground') {
      if (a.grav === h.grav && Math.hypot(a.x - h.x, a.y - h.y) <= w.pickR) {
        a.state = 'hand';
        this.fireCD = w.cd;
        this.emit('grab', { id: h.id });
      }
    } else if (a.state === 'fly') {
      const n = Math.max(1, Math.ceil((w.flySpeed * dt) / 0.3)), s = dt / n;
      const ceilBot = CFG.ROOM_H - CFG.WALL_H;
      for (let i = 0; i < n && a.state === 'fly'; i++) {
        const ox = a.x, oy = a.y;
        a.x += a.vx * s;
        a.y += a.vy * s;
        a.h += a.vh * s;
        a.vh -= w.gravity * a.grav * s; // arcs toward the thrower's plane
        const tx = Math.floor(a.x), ty = Math.floor(a.y);
        const outerWall = tx < 0 || ty < 0 || tx >= this.gridFloor.w || ty >= this.gridFloor.h || (!this.gridFloor.inner[ty * this.gridFloor.w + tx] && this.gridFloor.t[ty * this.gridFloor.w + tx]);
        if (outerWall) { a.x = ox; a.y = oy; this.landAxe(a.h > CFG.ROOM_H / 2 ? -1 : 1); break; }
        // Check floor / ceiling glass hit: axe shatters 1 glass pane and keeps flying!
        const hitLayer = a.h <= CFG.WALL_H && this.gridFloor.isWall(tx, ty) ? 1 : a.h >= ceilBot && this.gridCeil.isWall(tx, ty) ? -1 : 0;
        if (hitLayer) {
          this.shatter(hitLayer, tx, ty, h.id);
          if (a.pierce > 0) {
            a.pierce--;
            a.vx *= 0.85;
            a.vy *= 0.85;
          } else {
            a.x = ox;
            a.y = oy;
            this.landAxe(hitLayer);
            break;
          }
        }
        if (this.endTimer < 0) {
          const hit = this.runnersAlive().find((r) => {
            const [lo, hi] = this.bodyRange(r);
            return a.h >= lo - 0.15 && a.h <= hi + 0.15 && Math.hypot(r.x - a.x, r.y - a.y) <= w.hitR;
          });
          if (hit) { this.kill(h, hit); this.landAxe(hit.grav); break; }
        }
        if (a.h <= 0) this.landAxe(1);
        else if (a.h >= CFG.ROOM_H) this.landAxe(-1);
      }
    }
  }

  landAxe(grav = 1) {
    const a = this.axe;
    a.state = 'ground';
    a.grav = grav;
    a.h = grav === -1 ? CFG.ROOM_H : 0;
    resolveCircle(a, this.layerGrid(grav), 0.15);
    this.emit('land', { x: a.x, y: a.y, grav });
  }

  kill(killer, victim) {
    if (!victim.alive) return;
    if (victim.shieldT > 0) {
      victim.shieldT = 0;
      this.emit('block', { id: victim.id, x: victim.x, y: victim.y, grav: victim.grav });
      return;
    }
    victim.alive = false;
    victim.deathT = this.t;
    killer.kills++;
    killer.stats.kills++;
    killer.stats.hits++;
    this.emit('kill', { k: killer.id, v: victim.id, n: killer.kills, x: victim.x, y: victim.y, grav: victim.grav });
  }

  /* ---------- results ---------- */

  endRound() {
    const h = this.hunter, runners = this.players.filter((p) => p.role === 'runner');
    const dead = runners.filter((r) => !r.alive).length;
    h.roundPts = h.kills * CFG.SCORE_KILL + (dead === runners.length ? CFG.SCORE_ACE : 0);
    for (const r of runners) r.roundPts = r.alive ? CFG.SCORE_SURVIVE : Math.floor(r.deathT);
    for (const p of this.players) {
      p.score += p.roundPts;
      if (p === h) p.stats.hunts++;
      else { p.stats.runs++; if (p.alive) p.stats.survived++; }
    }
    this.done++;
    this.state = 'results';
    this.t = 0;
    this.emit('end', { reason: this.endReason });
  }
}
