// Weapon balance check for NHG: Glass Flip — measures all 4 weapons with 3D dual-layer aiming, flip & glass smash.
// Usage: node tools/balance.mjs [rounds per cell] [weapon,weapon,...]
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const src = new URL('../prototype-web/src/', import.meta.url);
const { CFG } = await import(new URL('config.js', src));
const { WEAPONS, WEAPON_IDS, derive } = await import(new URL('weapons.js', src));
const { Rules } = await import(new URL('rules.js', src));
const { distFrom8Glass, N8, canStep8Glass } = await import(new URL('maze.js', src));
const { hasLOS } = await import(new URL('vision.js', src));
const { throwPitch, track } = await import(new URL('bots.js', src));

const SKILL = { low: { err: 0.055, react: 0.45 }, mid: { err: 0.03, react: 0.32 }, high: { err: 0.015, react: 0.22 } };
const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const DT = 1 / 30;

/** Scripted human hunter: steers, flips floor<->ceiling, smashes glass, aims in 3D, and fires. */
function driver(game, me, skill) {
  const mem = {};
  let field = null, fieldGrav = 1, target = null, plan = 0, seen = null, react = 0, err = 0, errP = 0, hot = 0;
  /** Returns [forward, right, attack, doFlip]. */
  return () => {
    const w = game.weapon, keys = [0, 0, false, false];
    const runners = game.runnersAlive();
    if (!runners.length) return keys;
    const fetch = game.axe && game.axe.state !== 'hand';
    const k = Math.exp(-DT / 0.25);
    err = err * k + gauss() * skill.err * Math.sqrt(1 - k * k);
    errP = errP * k + gauss() * skill.err * Math.sqrt(1 - k * k);
    plan -= DT;
    if (plan <= 0 || !target || fieldGrav !== me.grav || (!fetch && target.runner && !target.runner.alive)) {
      plan = 0.25;
      if (fetch) target = { x: game.axe.x, y: game.axe.y, grav: game.axe.grav };
      else target = track(me, game, mem);
      if (target.runner && game.canSpot(me.x, me.y, target.runner.x, target.runner.y)) {
        target = { x: target.runner.x, y: target.runner.y, grav: target.runner.grav, runner: target.runner };
      }
      fieldGrav = me.grav;
      field = distFrom8Glass(game.layerGrid(me.grav), Math.floor(target.x), Math.floor(target.y), 2.8);
    }

    // Decide whether to flip to target's layer.
    if (me.flipCD <= 0 && target.grav && target.grav !== me.grav) {
      const td = Math.hypot(target.x - me.x, target.y - me.y);
      const hasShot = !fetch && target.runner && game.sees(me.x, me.y, target.x, target.y, me.grav, target.grav);
      if (fetch || w.kind === 'melee' || (!hasShot && td < 7) || td < 3.2) {
        keys[3] = true;
      }
    }

    const g = game.layerGrid(me.grav);
    const tx = Math.floor(me.x), ty = Math.floor(me.y);
    let go = { x: target.x, y: target.y };
    if (!(target.grav === me.grav && Math.hypot(target.x - me.x, target.y - me.y) < 1.6 && hasLOS(g, me.x, me.y, target.x, target.y))) {
      let best = field[ty * g.w + tx];
      go = { x: tx + 0.5, y: ty + 0.5 };
      for (const [dx, dy] of N8) {
        if (!canStep8Glass(g, tx, ty, dx, dy)) continue;
        const v = field[(ty + dy) * g.w + tx + dx];
        if (v < best - 1e-3) { best = v; go = { x: tx + dx + 0.5, y: ty + dy + 0.5 }; }
      }
    }
    const walk = Math.atan2(go.y - me.y, go.x - me.x);

    // Pick visible target (prefer direct clear 3D shot, fallback to spotting through glass for ranged breach).
    let vis = null, vd = Infinity, clear = false;
    if (!fetch) for (const r of runners) {
      const d = Math.hypot(r.x - me.x, r.y - me.y);
      if (d > CFG.SHOT_RANGE || d >= vd) continue;
      const direct = game.sees(me.x, me.y, r.x, r.y, me.grav, r.grav);
      const glassSpot = !direct && w.kind !== 'melee' && d <= Math.min(w.reach, CFG.GLASS_VIEW) && game.canSpot(me.x, me.y, r.x, r.y);
      if (direct || (glassSpot && !clear)) {
        if (direct && !clear) { vis = r; vd = d; clear = true; }
        else if (direct === clear) { vis = r; vd = d; }
      }
    }

    let look = walk;
    me.pitch = 0;
    if (vis) {
      if (seen !== vis) { seen = vis; react = skill.react; }
      react -= DT;
      const lead = w.kind === 'throw' ? (vd * CFG.TILE) / w.flySpeed : 0;
      look = Math.atan2(vis.y + (vis.vy || 0) * lead - me.y, vis.x + (vis.vx || 0) * lead - me.x) + err;
      const oh = game.eyeH(me), th = game.bodyCenterH(vis);
      if (w.kind === 'throw') me.pitch = throwPitch(w, vd, oh, th, me.grav) + errP * 0.45;
      else me.pitch = Math.atan2(th - oh, Math.max(0.5, vd * CFG.TILE)) + errP * 0.45;
    } else seen = null;

    const d = wrap(look - me.theta), step = CFG.BOT_TURN * DT;
    me.theta += Math.max(-step, Math.min(step, d));
    const rel = wrap(walk - me.theta), f = Math.cos(rel), s = Math.sin(rel);
    if (Math.hypot(go.x - me.x, go.y - me.y) > 0.05) {
      if (Math.abs(f) > 0.38) keys[0] = Math.sign(f);
      if (Math.abs(s) > 0.38) keys[1] = Math.sign(s);
    }

    if (!vis || react > 0 || !game.canAttack()) { hot = 0; return keys; }
    if (w.kind === 'melee' || w.kind === 'blast') {
      const on = w.kind === 'melee' ? !!game.meleeTarget(me) : (clear ? game.blastTargets(me, me.pitch).length > 0 : vd <= w.reach * 0.85 && Math.abs(d) < 0.12);
      hot = on ? hot + DT : 0;
      keys[2] = hot >= 0.1 + skill.react * 0.18;
    } else keys[2] = vd <= w.reach && Math.abs(d) < 0.05;
    return keys;
  };
}

function playRound(weapon, hunterKind) {
  const game = new Rules(), all = game.players;
  game.shapeMode = process.env.SHAPE || 'mix';
  game.deck = [weapon];
  game.nextRound();
  let guard = 0;
  while ((game.state === 'ready' || game.state === 'phase1') && guard++ < 3000) game.update(DT);
  const h = game.hunter;
  if (hunterKind !== 'bot') {
    h.human = true;
    const drive = driver(game, h, SKILL[hunterKind]);
    game.drivePeople = () => {
      const [f, s, fire, doFlip] = drive();
      if (doFlip) game.flip(h);
      game.walk2(h, f, s, DT);
      if (fire) game.act(h);
    };
  }
  let first = null, attacks = 0, flips = 0, shatters = 0;
  const orig = game.attack.bind(game);
  game.attack = (...a) => { const r = orig(...a); if (r) attacks++; return r; };
  const origFlip = game.flip.bind(game);
  game.flip = (...a) => { const r = origFlip(...a); if (r) flips++; return r; };
  const origShat = game.shatter.bind(game);
  game.shatter = (...a) => { const r = origShat(...a); if (r) shatters++; return r; };
  let skills = 0;
  const use = game.useSkill.bind(game);
  game.useSkill = (p) => { if (p.skill) skills++; use(p); };
  while (game.state !== 'results' && guard++ < 6000) {
    game.update(DT);
    if (first === null && h.kills) first = game.t;
  }
  if (game.state !== 'results') throw new Error('round did not finish');
  const surv = all.filter((p) => p.role === 'runner').reduce((s, p) => s + p.roundPts, 0) / 3;
  return { kills: h.kills, pts: h.roundPts, surv, first, attacks, skills, flips, shatters };
}

export function measure(weapon, kind, n) {
  const r = Array.from({ length: n }, () => playRound(weapon, kind));
  const avg = (f) => r.reduce((s, x) => s + f(x), 0) / n;
  const f = r.filter((x) => x.first !== null).map((x) => x.first).sort((a, b) => a - b);
  return {
    kills: avg((x) => x.kills), se: Math.sqrt(avg((x) => x.kills ** 2) - avg((x) => x.kills) ** 2) / Math.sqrt(n),
    zero: avg((x) => (x.kills === 0 ? 1 : 0)), ace: avg((x) => (x.kills === 3 ? 1 : 0)),
    pts: avg((x) => x.pts), surv: avg((x) => x.surv), first: f[f.length >> 1] ?? NaN,
    acc: avg((x) => x.kills) / Math.max(1e-9, avg((x) => x.attacks)),
    skills: avg((x) => x.skills), flips: avg((x) => x.flips), shatters: avg((x) => x.shatters),
  };
}

const n = Number(process.argv[2] ?? 60);
const ids = process.argv[3] ? process.argv[3].split(',') : WEAPON_IDS;
if (ids.length > 1) {
  console.log(`${n} rounds per cell\nweapon    hunter  kills  (±se)  0-kill   ace   hunterPts  runnerPts  1st kill  kills/atk  skills  flips  shatters`);
  const outs = await Promise.all(ids.map((id) => new Promise((done) => {
    let out = '';
    const c = spawn(process.execPath, [fileURLToPath(import.meta.url), String(n), id], { stdio: ['ignore', 'pipe', 'inherit'] });
    c.stdout.on('data', (d) => { out += d; });
    c.on('close', () => done(out));
  })));
  process.stdout.write(outs.join(''));
} else {
  const id = ids[0], all = [];
  if (process.env.TRYOBJ) Object.assign((await import(new URL('skills.js', src))).OBJ, JSON.parse(process.env.TRYOBJ));
  if (process.env.TRYCFG) Object.assign(CFG, JSON.parse(process.env.TRYCFG));
  if (process.env.TRY) { Object.assign(WEAPONS[id], JSON.parse(process.env.TRY)); derive(WEAPONS[id]); }
  const row = (kind, m) => console.log(
    `${id.padEnd(9)} ${kind.padEnd(6)} ${m.kills.toFixed(2).padStart(6)}  ±${m.se.toFixed(2)}  ${(m.zero * 100).toFixed(0).padStart(5)}% ${(m.ace * 100).toFixed(0).padStart(5)}%  ${m.pts.toFixed(0).padStart(8)}  ${m.surv.toFixed(0).padStart(9)}  ${m.first.toFixed(1).padStart(7)}s  ${m.acc.toFixed(2).padStart(9)}  ${m.skills.toFixed(1).padStart(6)}  ${m.flips.toFixed(1).padStart(5)}  ${m.shatters.toFixed(1).padStart(8)}`,
  );
  for (const kind of ['bot', 'low', 'mid', 'high']) {
    const m = measure(id, kind, n);
    all.push(m);
    row(kind, m);
  }
  const mean = {};
  for (const k of Object.keys(all[0])) mean[k] = all.reduce((s, m) => s + m[k], 0) / all.length;
  mean.se /= Math.sqrt(all.length);
  row('MEAN', mean);
}
