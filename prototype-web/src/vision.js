// Line of sight on the tile grid — 2D (Phase 1) and 3D dual-layer glass maze (Phase 2).
import { CFG } from './config.js';

/**
 * DDA ray march. (dx, dy) must be a unit vector.
 * Returns the distance to the first wall, or maxDist if none is closer.
 * If `mark` is given, every open tile the ray passes through gets mark[i] = 1.
 */
export function castRay(g, ox, oy, dx, dy, maxDist, mark) {
  let mx = Math.floor(ox), my = Math.floor(oy);
  if (g.isWall(mx, my)) return 0;
  if (mark) mark[my * g.w + mx] = 1;
  if (dx === 0 && dy === 0) return 0;
  const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
  const tdx = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const tdy = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  let tx = dx > 0 ? (mx + 1 - ox) * tdx : dx < 0 ? (ox - mx) * tdx : Infinity;
  let ty = dy > 0 ? (my + 1 - oy) * tdy : dy < 0 ? (oy - my) * tdy : Infinity;
  for (;;) {
    let t;
    if (tx < ty) { t = tx; tx += tdx; mx += sx; } else { t = ty; ty += tdy; my += sy; }
    if (t >= maxDist) return maxDist;
    if (g.isWall(mx, my)) return t;
    if (mark) mark[my * g.w + mx] = 1;
  }
}

/**
 * DDA ray march that ignores transparent inner glass walls and only stops at opaque outer walls.
 * Used for visual spotting through the glass maze.
 */
export function castOpaqueRay(g, ox, oy, dx, dy, maxDist) {
  const isOpaque = (x, y) => g.isWall(x, y) && !(x >= 0 && y >= 0 && x < g.w && y < g.h && g.inner[y * g.w + x]);
  let mx = Math.floor(ox), my = Math.floor(oy);
  if (isOpaque(mx, my)) return 0;
  if (dx === 0 && dy === 0) return 0;
  const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
  const tdx = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const tdy = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  let tx = dx > 0 ? (mx + 1 - ox) * tdx : dx < 0 ? (ox - mx) * tdx : Infinity;
  let ty = dy > 0 ? (my + 1 - oy) * tdy : dy < 0 ? (oy - my) * tdy : Infinity;
  for (;;) {
    let t;
    if (tx < ty) { t = tx; tx += tdx; mx += sx; } else { t = ty; ty += tdy; my += sy; }
    if (t >= maxDist) return maxDist;
    if (isOpaque(mx, my)) return t;
  }
}

/**
 * 3D dual-layer ray march across floor glass (0..WALL_H) and ceiling glass (ROOM_H-WALL_H..ROOM_H).
 * (dx, dy) is a horizontal unit vector; tanP = dh / dHorizontalMetres.
 * Returns { dist, hit, glass, gx, gy, layer, h } where dist is horizontal tiles traveled.
 */
export function castRay3D(gFloor, gCeil, ox, oy, oh, dx, dy, tanP, maxDist) {
  const ceilBot = CFG.ROOM_H - CFG.WALL_H;
  const T = CFG.TILE;
  let mx = Math.floor(ox), my = Math.floor(oy);

  const checkAt = (x, y, h) => {
    // Out of bounds or opaque outer wall spans full height
    if (x < 0 || y < 0 || x >= gFloor.w || y >= gFloor.h) return { hit: 'outer', layer: h > CFG.ROOM_H / 2 ? -1 : 1 };
    const idx = y * gFloor.w + x;
    if (!gFloor.inner[idx]) {
      if (gFloor.t[idx]) return { hit: 'outer', layer: h > CFG.ROOM_H / 2 ? -1 : 1 };
      return null;
    }
    if (h <= CFG.WALL_H && gFloor.t[idx]) return { hit: 'glass', layer: 1 };
    if (h >= ceilBot && gCeil.t[idx]) return { hit: 'glass', layer: -1 };
    return null;
  };

  // Horizontal cap from hitting floor (h=0) or ceiling (h=ROOM_H)
  let cap = maxDist;
  if (tanP < -1e-6) cap = Math.min(cap, oh / (-tanP * T));
  else if (tanP > 1e-6) cap = Math.min(cap, (CFG.ROOM_H - oh) / (tanP * T));

  // Also check if ray vertically enters a floor/ceiling glass slab inside the current tile
  const verticalCross = (x, y, t0, t1) => {
    if (x < 0 || y < 0 || x >= gFloor.w || y >= gFloor.h) return null;
    const idx = y * gFloor.w + x;
    if (!gFloor.inner[idx]) return null;
    const h0 = oh + tanP * t0 * T, h1 = oh + tanP * t1 * T;
    if (tanP > 1e-6 && h0 < ceilBot && h1 >= ceilBot && gCeil.t[idx]) {
      const tc = (ceilBot - oh) / (tanP * T);
      return { dist: tc, hit: 'glass', glass: true, gx: x, gy: y, layer: -1, h: ceilBot };
    }
    if (tanP < -1e-6 && h0 > CFG.WALL_H && h1 <= CFG.WALL_H && gFloor.t[idx]) {
      const tc = (CFG.WALL_H - oh) / (tanP * T);
      return { dist: tc, hit: 'glass', glass: true, gx: x, gy: y, layer: 1, h: CFG.WALL_H };
    }
    return null;
  };

  const c0 = checkAt(mx, my, oh);
  if (c0) return { dist: 0, hit: c0.hit, glass: c0.hit === 'glass', gx: mx, gy: my, layer: c0.layer, h: oh };
  if (dx === 0 && dy === 0) return { dist: 0, hit: null, glass: false, gx: mx, gy: my, layer: 0, h: oh };

  const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
  const tdx = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const tdy = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  let tx = dx > 0 ? (mx + 1 - ox) * tdx : dx < 0 ? (ox - mx) * tdx : Infinity;
  let ty = dy > 0 ? (my + 1 - oy) * tdy : dy < 0 ? (oy - my) * tdy : Infinity;
  let prevT = 0;

  for (;;) {
    let t;
    const oxTile = mx, oyTile = my;
    if (tx < ty) { t = tx; tx += tdx; mx += sx; } else { t = ty; ty += tdy; my += sy; }
    const stepEnd = Math.min(t, cap);
    const vc = verticalCross(oxTile, oyTile, prevT, stepEnd);
    if (vc) return vc;
    if (t >= cap) {
      const eh = oh + tanP * cap * T;
      return { dist: cap, hit: cap < maxDist ? 'surface' : null, glass: false, gx: oxTile, gy: oyTile, layer: 0, h: Math.max(0, Math.min(CFG.ROOM_H, eh)) };
    }
    const h = oh + tanP * t * T;
    const hit = checkAt(mx, my, h);
    if (hit) return { dist: t, hit: hit.hit, glass: hit.hit === 'glass', gx: mx, gy: my, layer: hit.layer, h };
    prevT = t;
  }
}

export function hasLOS(g, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy);
  if (d < 1e-6) return true;
  return castRay(g, ax, ay, dx / d, dy / d, d) >= d - 1e-6;
}

export function hasOpaqueLOS(g, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy);
  if (d < 1e-6) return true;
  return castOpaqueRay(g, ax, ay, dx / d, dy / d, d) >= d - 1e-6;
}

/** True if a straight 3D line from (ax,ay,ah) to (bx,by,bh) hits neither outer walls nor glass walls. */
export function hasLOS3D(gFloor, gCeil, ax, ay, ah, bx, by, bh) {
  const dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy);
  if (d < 1e-6) return true;
  const tanP = (bh - ah) / (d * CFG.TILE);
  const res = castRay3D(gFloor, gCeil, ax, ay, ah, dx / d, dy / d, tanP, d);
  return res.dist >= d - 1e-4;
}

export function inCone(px, py, theta, tx, ty, half, range) {
  const dx = tx - px, dy = ty - py, d = Math.hypot(dx, dy);
  if (d > range) return false;
  if (d < 0.75) return true;
  const a = Math.atan2(dy, dx) - theta;
  return Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) <= half;
}

export function canSee(g, px, py, theta, tx, ty, half, range) {
  return inCone(px, py, theta, tx, ty, half, range) && hasLOS(g, px, py, tx, ty);
}

/** End points of n rays fanned across the cone, written into out[2n]. */
export function conePoints(g, px, py, theta, half, range, n, out) {
  for (let i = 0; i < n; i++) {
    const a = theta - half + (2 * half * i) / (n - 1);
    const dx = Math.cos(a), dy = Math.sin(a);
    const d = castRay(g, px, py, dx, dy, range);
    out[i * 2] = px + dx * d;
    out[i * 2 + 1] = py + dy * d;
  }
  return out;
}
