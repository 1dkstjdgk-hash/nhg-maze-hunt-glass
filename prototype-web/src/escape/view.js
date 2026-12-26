// Creatures, doors and objects of the site, the marks on the surveillance plan, and picking on it.
import { siteAssets, pose, glow } from './models.js';
import { THEMES } from '../themes.js';
import * as THREE from 'three';
import { conePoints } from '../vision.js';
import { CFG } from '../config.js';
import { SKILLS } from '../skills.js';
import { yawFromTheta } from '../movement.js';
import { ESC } from './config.js';

const T = CFG.TILE;
const H = CFG.WALL_H;
const PI = Math.PI;
const DIRS4 = [[1, 0], [0, 1], [-1, 0], [0, -1]];

// Distinct pair accents so gates are easy to match visually in addition to their number badges.
const PAIR_COLORS = [0xf59e0b, 0x0ea5e9, 0xec4899, 0x84cc16, 0xa855f7, 0x14b8a6];
// Floor quadrant tints (NW, NE, SW, SE) — enriched for clarity even on factory concrete.
const ZONE_COLORS = THEMES.site.zones;
const EXIT_GLOW = 0xafffe0;
const EXIT_LOCKED = 0xff4636;
const CARD = 0xffbe57;
const AFRAID = 0x419bff;
const TRAIL_POOL = 80;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function makeCanvas(w, h) {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  return [cv, cv.getContext('2d')];
}

function makeTex(cv) {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Blast door: ribbed steel, worn hazard band, stencilled number. */
function gateSlabTexture(n) {
  const [cv, c] = makeCanvas(512, 512), g = c.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#59636a');
  g.addColorStop(1, '#3a4249');
  c.fillStyle = g;
  c.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 5; i++) {
    const y = 14 + i * 100;
    c.fillStyle = '#1d2327';
    c.fillRect(0, y, 512, 6);
    c.fillStyle = 'rgba(205,220,226,.3)';
    c.fillRect(0, y + 6, 512, 2);
    for (let x = 34; x < 512; x += 74) { c.fillStyle = '#171c20'; c.beginPath(); c.arc(x, y + 24, 6, 0, 7); c.fill(); c.fillStyle = '#87949a'; c.beginPath(); c.arc(x, y + 23, 4, 0, 7); c.fill(); }
  }
  c.save();
  c.beginPath(); c.rect(0, 432, 512, 52); c.clip();
  c.fillStyle = '#a9821f';
  c.fillRect(0, 432, 512, 52);
  c.fillStyle = '#15191c';
  for (let x = -60; x < 560; x += 72) { c.beginPath(); c.moveTo(x, 484); c.lineTo(x + 52, 432); c.lineTo(x + 88, 432); c.lineTo(x + 36, 484); c.fill(); }
  c.restore();
  for (let i = 0; i < 260; i++) { c.fillStyle = i % 3 ? 'rgba(18,22,25,.3)' : 'rgba(200,215,220,.16)'; c.fillRect(Math.random() * 512, Math.random() * 512, 2 + Math.random() * 26, 1 + Math.random() * 2); }
  for (let i = 0; i < 14; i++) { const x = Math.random() * 512, l = 60 + Math.random() * 200, q = c.createLinearGradient(0, 0, 0, l); q.addColorStop(0, 'rgba(90,48,28,.35)'); q.addColorStop(1, 'rgba(90,48,28,0)'); c.fillStyle = q; c.fillRect(x, 0, 3 + Math.random() * 12, l); }
  c.fillStyle = '#151e25';
  c.fillRect(153, 158, 206, 130);
  c.textAlign = 'center';
  c.fillStyle = '#e6e5d8';
  c.font = 'bold 106px monospace';
  c.fillText(String(n).padStart(2, '0'), 256, 260);
  return makeTex(cv);
}

/** Sign over the exit, and the front of a key card. */
function exitSignTexture() {
  const [cv, c] = makeCanvas(512, 96);
  c.fillStyle = '#05080a';
  c.fillRect(0, 0, 512, 96);
  c.fillStyle = '#d8fff0';
  c.font = '700 58px "Noto Sans KR", "Malgun Gothic", sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('출 구', 256, 50);
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const x = 256 + s * (110 + i * 34); c.beginPath(); c.moveTo(x, 30); c.lineTo(x - s * 20, 48); c.lineTo(x, 66); c.lineTo(x + s * -8, 66); c.lineTo(x - s * 28, 48); c.lineTo(x - s * 8, 30); c.fill(); }
  return makeTex(cv);
}
function cardTexture() {
  const [cv, c] = makeCanvas(512, 320);
  c.fillStyle = '#d5dcde';
  c.fillRect(0, 0, 512, 320);
  c.fillStyle = '#141a1e';
  c.fillRect(0, 0, 512, 74);
  c.fillStyle = '#ffbe57';
  c.font = '700 40px "Noto Sans KR", sans-serif';
  c.fillText('출입 등급 4', 74, 52);
  c.fillStyle = '#7d8a91';
  c.fillRect(74, 110, 120, 150);
  c.fillStyle = '#39444b';
  c.beginPath(); c.arc(134, 164, 30, 0, 7); c.fill();
  c.beginPath(); c.arc(134, 262, 54, Math.PI, 0); c.fill();
  for (let i = 0; i < 4; i++) c.fillRect(224, 116 + i * 30, [220, 170, 200, 130][i], 11);
  for (let i = 0; i < 26; i++) c.fillRect(224 + i * 9, 240, 2 + (i * 7) % 5, 34);
  return makeTex(cv);
}

/** 2D dashed outline texture for an open gate tile. */
function openGateTexture() {
  const S = 128, [cv, c] = makeCanvas(S, S);
  c.clearRect(0, 0, S, S);
  c.fillStyle = 'rgba(255, 255, 255, 0.2)';
  c.fillRect(10, 10, S - 20, S - 20);
  c.strokeStyle = '#ffffff';
  c.lineWidth = 10;
  c.setLineDash([18, 12]);
  c.strokeRect(11, 11, S - 22, S - 22);
  return makeTex(cv);
}

/** 2D solid hatched texture for a closed gate tile. */
function closedGateTexture() {
  const S = 128, [cv, c] = makeCanvas(S, S);
  c.fillStyle = '#1f2b3a';
  c.fillRect(0, 0, S, S);
  c.strokeStyle = 'rgba(125, 211, 252, 0.35)';
  c.lineWidth = 8;
  for (let i = -S; i < S * 2; i += 28) {
    c.beginPath();
    c.moveTo(i, 0);
    c.lineTo(i - S, S);
    c.stroke();
  }
  c.strokeStyle = '#ffffff';
  c.lineWidth = 12;
  c.strokeRect(6, 6, S - 12, S - 12);
  return makeTex(cv);
}

/** Crisp badge texture (text inside a rounded high-contrast pill). */
function badgeTexture(text, bg, fg = '#ffffff', border = '#ffffff', size = 128, fontScale = 0.52) {
  const [cv, c] = makeCanvas(size, size);
  const pad = Math.round(size * 0.08), r = Math.round(size * 0.22);
  c.fillStyle = bg;
  c.beginPath();
  c.roundRect(pad, pad, size - pad * 2, size - pad * 2, r);
  c.fill();
  c.strokeStyle = border;
  c.lineWidth = Math.max(4, Math.round(size * 0.07));
  c.stroke();
  c.fillStyle = fg;
  c.font = `900 ${Math.round(size * fontScale)}px "Black Han Sans", "Noto Sans KR", "Malgun Gothic", sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, size / 2, size / 2 + size * 0.03);
  return makeTex(cv);
}

/** Plan mark: a thin ring with a line icon inside. */
function markTexture(color, draw) {
  const S = 256, [cv, c] = makeCanvas(S, S);
  c.fillStyle = '#070b0f';
  c.beginPath(); c.arc(S / 2, S / 2, S * 0.42, 0, PI * 2); c.fill();
  c.strokeStyle = c.fillStyle = color;
  c.lineWidth = 11;
  c.stroke();
  c.lineWidth = 13;
  draw(c);
  return makeTex(cv);
}
const lockedExitBadgeTexture = () => markTexture('#ff5a48', (c) => {
  c.strokeRect(86, 122, 84, 62);
  c.beginPath(); c.arc(128, 120, 28, PI, 0); c.stroke();
});
const openExitBadgeTexture = () => markTexture('#afffe0', (c) => {
  c.beginPath(); c.moveTo(128, 64); c.lineTo(76, 64); c.lineTo(76, 192); c.lineTo(128, 192); c.stroke();
  c.beginPath(); c.moveTo(104, 128); c.lineTo(192, 128); c.moveTo(162, 98); c.lineTo(192, 128); c.lineTo(162, 158); c.stroke();
});
const keyBadgeTexture = () => markTexture('#ffbe57', (c) => {
  c.strokeRect(66, 88, 124, 80);
  c.fillRect(66, 106, 124, 16);
  c.fillRect(84, 140, 44, 11);
});

/** Footprint + forward chevron texture (white, tinted per runner seat color). */
function footprintTexture() {
  const S = 128, [cv, c] = makeCanvas(S, S);
  c.fillStyle = '#ffffff';
  // Left & right shoe prints pointing up (-z after -PI/2 X rotation)
  for (const [x, y] of [[44, 62], [84, 78]]) {
    c.beginPath();
    c.ellipse(x, y - 10, 12, 18, 0, 0, PI * 2);
    c.fill();
    c.beginPath();
    c.ellipse(x, y + 18, 9, 9, 0, 0, PI * 2);
    c.fill();
  }
  // Small forward direction chevron at the top
  c.strokeStyle = '#ffffff';
  c.lineWidth = 8;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.beginPath();
  c.moveTo(46, 26); c.lineTo(64, 10); c.lineTo(82, 26);
  c.stroke();
  return makeTex(cv);
}

function bfsWaveBands(g, sx, sy, maxDist = 3) {
  const bands = [[], [], []]; // index 0 -> dist 1, 1 -> dist 2, 2 -> dist 3
  if (!g) return bands;
  const seen = new Uint8Array(g.w * g.h);
  const q = [[sx, sy, 0]];
  if (sx >= 0 && sy >= 0 && sx < g.w && sy < g.h) seen[sy * g.w + sx] = 1;
  for (let head = 0; head < q.length; head++) {
    const [x, y, d] = q[head];
    if (d >= maxDist) continue;
    for (const [dx, dy] of DIRS4) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= g.w || ny >= g.h) continue;
      const idx = ny * g.w + nx;
      if (seen[idx] || g.isWall(nx, ny)) continue;
      seen[idx] = 1;
      bands[d].push([nx, ny]);
      q.push([nx, ny, d + 1]);
    }
  }
  return bands;
}

/** Build a single BufferGeometry of horizontal orange floor border strips across a set of floor tiles. */
function buildWaveBandGeo(tiles) {
  const pos = [];
  const y0 = 0.058, inset = 0.24, thick = 0.34;
  const quad = (x0, z0, x1, z1) => {
    pos.push(x0, y0, z0, x0, y0, z1, x1, y0, z1, x0, y0, z0, x1, y0, z1, x1, y0, z0);
  };
  for (const [tx, ty] of tiles) {
    const x0 = tx * T + inset, x1 = (tx + 1) * T - inset;
    const z0 = ty * T + inset, z1 = (ty + 1) * T - inset;
    // Hollow glowing orange floor frame + center cross stripe on each tile
    quad(x0, z0, x1, z0 + thick);
    quad(x0, z1 - thick, x1, z1);
    quad(x0, z0 + thick, x0 + thick, z1 - thick);
    quad(x1 - thick, z0 + thick, x1, z1 - thick);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return geo;
}

// A single reusable transparent layer above the plan. Distances are in tiles.
const unitColor = unit => '#' + glow(unit).toString(16).padStart(6, '0');
const RAYS = 161;

function ring(c, x, y, r, width, color, opacity) {
  c.beginPath();
  c.arc(x, y, r, 0, 2 * PI);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.globalAlpha = opacity;
  c.stroke();
}

function arrow(c, x, y, theta, size, color) {
  c.save();
  c.translate(x, y);
  c.rotate(theta);
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(-size, -size * 0.66);
  c.lineTo(-size * 0.7, 0);
  c.lineTo(-size, size * 0.66);
  c.closePath();
  c.fillStyle = color;
  c.fill();
  c.restore();
}

class Surveillance {
  constructor(view) {
    const [cv, c] = makeCanvas(1024, 1024);
    this.c = c;
    this.tex = view.tex(makeTex(cv));
    this.tex.generateMipmaps = false;
    this.tex.anisotropy = 1;
    this.tex.minFilter = THREE.LinearFilter;
    const mat = view.mat(new THREE.MeshBasicMaterial({ map: this.tex, transparent: true,
      depthTest: false, depthWrite: false, toneMapped: false, fog: false }));
    this.layer = new THREE.Mesh(view.geo(new THREE.PlaneGeometry(1, 1).rotateX(-PI / 2)), mat);
    this.layer.renderOrder = 100;
    view.root.add(this.layer);
    this.rays = new Float32Array(RAYS * 2);
    this.flashes = Array.from({ length: 12 }, () => ({ life: 0 }));
    this.cursor = 0;
    this.reset();
  }

  reset() {
    this.layer.visible = false;
    this.mask = null;
    this.version = -1;
    for (const f of this.flashes) f.life = 0;
  }

  flash(kind, data) {
    const f = this.flashes[this.cursor++ % this.flashes.length];
    Object.assign(f, { kind, life: 0.52, color: unitColor(data.n), x: data.x, y: data.y });
  }

  coverage(rules, m) {
    const c = this.c, ray = this.rays;
    const range = (rules.tune ?? ESC).MONSTER_SEE;
    // inCone takes a half-angle. Clip triangles crossing door corners to open cells.
    conePoints(rules.grid, m.x, m.y, m.theta || 0, PI / 2, range, RAYS, ray);
    c.beginPath();
    c.moveTo(m.x, m.y);
    for (let i = 0; i < RAYS; i++) c.lineTo(ray[2 * i], ray[2 * i + 1]);
    c.closePath();
    c.fillStyle = unitColor(m.unit);
    c.globalAlpha = m.unit ? 0.2 : 0.09;
    c.fill();
  }

  path(rules, m, color) {
    if (!m.goal) return;
    const points = rules.pathOf?.(m);
    if (!points?.length) return;
    const { x, y } = m.goal, c = this.c;
    c.beginPath();
    c.moveTo(m.x, m.y);
    for (const p of points) c.lineTo(p.x, p.y);
    c.lineTo(x, y);
    c.globalAlpha = 0.9;
    c.setLineDash([0.32, 0.21]);
    c.strokeStyle = color;
    c.lineWidth = 0.132;
    c.stroke();
    c.setLineDash([]);
    ring(c, x, y, 0.34, 0.105, color, 1);
    c.fillStyle = color;
    c.fillRect(x - 0.099, y - 0.099, 0.198, 0.198);
    const eta = rules.etaOf?.(m);
    if (!Number.isFinite(eta)) return;
    const tx = clamp(x, 1.25, rules.grid.w - 1.25);
    let ty = y < 1.6 ? y + 1.02 : y - 0.98;
    if (Math.abs(tx - this.etaX) < 2.2 && Math.abs(ty - this.etaY) < 1) {
      ty = clamp(y + (ty > y ? -1 : 1), 0.55, rules.grid.h - 0.55);
    }
    this.etaX = tx;
    this.etaY = ty;
    c.fillStyle = '#070e14';
    c.fillRect(tx - 1.06, ty - 0.46, 2.12, 0.92);
    c.font = 'bold 0.73px sans-serif';
    c.fillStyle = color;
    c.fillText(Math.ceil(eta) + '초', tx, ty, 1.99);
  }

  corridor(m, lane, color, time, calm) {
    const { x0, y0, x1, y1 } = lane, c = this.c;
    const a = Math.atan2(y1 - y0, x1 - x0);
    const charging = !!m.charge, roar = m.charge?.w > 0;
    c.beginPath();
    c.moveTo(x0, y0);
    c.lineTo(x1, y1);
    c.strokeStyle = color;
    c.lineWidth = 0.89;
    c.globalAlpha = roar ? (calm ? 0.8 : 0.65 + 0.32 * Math.cos(time * 24)) : charging ? 0.42 : 0.24;
    c.stroke();
    c.globalAlpha = charging ? 1 : 0.74;
    c.strokeStyle = charging ? '#fff5d5' : color;
    c.lineWidth = charging ? 0.154 : 0.072;
    c.stroke();
    arrow(c, x1, y1, a, 0.86, c.strokeStyle);
    if (charging && !roar && !calm) {
      for (let i = 1; i <= 3; i++) {
        if (Math.hypot(m.x - x0, m.y - y0) < i * 0.6) break;
        c.globalAlpha = 0.88 - i * 0.19;
        arrow(c, m.x - i * 0.6 * Math.cos(a), m.y - i * 0.6 * Math.sin(a), a, 0.69, color);
      }
    }
  }

  mark(m, scale, fear, other) {
    const c = this.c, color = unitColor(m.unit), r = (m.unit ? 0.63 : 0.37) * scale;
    c.save();
    // Separate the two numbers when both orders converge on a single tile.
    let x = m.x, y = m.y;
    if (other) {
      const dx = x - other.x, dy = y - other.y, d = Math.hypot(dx, dy);
      const offset = Math.max(0, r * 1.08 - d / 2);
      x += offset * (d ? dx / d : m.unit === 1 ? -1 : 1);
      y += offset * (d ? dy / d : 0);
    }
    c.translate(x, y);
    c.globalAlpha = m.asleep || m.birthT ? 0.74 : 1;
    const theta = m.theta || 0;
    arrow(c, Math.cos(theta) * r * 1.87, Math.sin(theta) * r * 1.87, theta, r * 0.87, color);
    c.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i + 0.5) * PI / 4;
      c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    c.closePath();
    c.strokeStyle = fear ? '#8adfff' : '#050911';
    c.lineWidth = 0.14;
    c.stroke();
    c.fillStyle = color;
    c.fill();
    if (m.unit) {
      c.font = '900 ' + (r * 1.54) + 'px Arial';
      c.fillStyle = '#070c12';
      c.fillText(String(m.unit), 0, 0.044);
    }
    if (m.stunT > 0 || m.asleep) {
      c.fillStyle = '#e9f1f6';
      c.fillRect(-r * 0.5, r, r, 0.116);
    }
    c.restore();
  }

  draw(rules, dt, time, scale, calm) {
    const c = this.c, g = rules.grid, list = rules.monsters ?? [];
    const sx = c.canvas.width / g.w, sy = c.canvas.height / g.h;
    this.layer.position.set(g.w * T / 2, H + 0.48, g.h * T / 2);
    this.layer.scale.set(g.w * T, 1, g.h * T);
    c.setTransform(sx, 0, 0, sy, 0, 0);
    c.clearRect(0, 0, g.w, g.h);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    if (!this.mask || this.version !== rules.version) {
      this.version = rules.version;
      this.mask = new Path2D();
      for (let i = 0; i < g.t.length; i++) if (!g.t[i]) this.mask.rect(i % g.w, Math.floor(i / g.w), 1, 1);
    }
    c.save();
    c.clip(this.mask);
    for (const m of list) if (!m.birthT && !m.asleep) this.coverage(rules, m);
    c.restore();
    for (const p of rules.noises ?? []) {
      const age = (rules.t - p.t) / (rules.tune ?? ESC).PING_SHOW;
      if (age < 0 || age >= 1) continue;
      const color = rules.players?.[p.id]?.css ?? '#b3efff';
      const radius = (p.kind === 'step' ? 1.22 : 2.13) * (calm ? 0.91 : 0.39 + 0.75 * age);
      for (const k of [0.53, 1]) ring(c, p.x, p.y, radius * k, 0.086, color, 0.88 * (1 - age));
      c.fillStyle = color;
      c.fillRect(p.x - 0.13, p.y - 0.13, 0.26, 0.26);
    }
    this.etaX = Infinity;
    for (const m of list) {
      const color = unitColor(m.unit);
      if (m.unit) this.path(rules, m, color);
      const lane = m.charge ?? rules.lane?.(m);
      if (lane) this.corridor(m, lane, color, time, calm);
    }
    for (const f of this.flashes) {
      if (f.life <= 0) continue;
      const t = f.life / 0.52, hit = f.kind !== 'order';
      const r = calm ? 0.96 : 0.34 + (1 - t) * (hit ? 1.9 : 1.05);
      ring(c, f.x, f.y, r, hit ? 0.21 : 0.12, f.color, t);
      if (hit) {
        ring(c, f.x, f.y, r * 0.8, 0.084, '#ffffff', t);
        c.font = 'bold 0.87px sans-serif';
        c.fillStyle = '#ffffff';
        c.fillText(f.kind === 'bite' ? '적중' : '충돌', f.x, f.y - 1.49);
      }
      f.life -= dt;
    }
    for (const m of list) if (!m.unit) this.mark(m, scale, rules.powerT);
    for (const m of list) if (m.unit) this.mark(m, scale, rules.powerT, list.find(q => q.unit && q !== m));
    this.tex.needsUpdate = true;
  }
}

export class EscapeView {
  constructor(world) {
    this.world = world;
    this.root = new THREE.Group();
    this.roundGroup = new THREE.Group();
    this.dynGroup = new THREE.Group();
    this.root.add(this.roundGroup, this.dynGroup);
    world.scene.add(this.root);

    this.sharedGeos = [];
    this.sharedMats = [];
    this.sharedTexs = [];
    this.roundRes = [];

    this.gates = new Map();       // gate.n -> visual entry
    this.keys = new Map();        // key.n -> visual entry
    this.monsters = new Map();    // monster.n -> visual entry
    this.powers = new Map();      // power.n -> visual entry
    this.focus = { n: 0, x: 0, y: 0, k: 0, smooth: {} };
    this.time = 0;
    this.mapScale = 1;
    this.fogActive = false;
    this.lastGrid = null;
    this.ray = new THREE.Raycaster();
    this.ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.hitPt = new THREE.Vector3();

    this.initShared();
    this.initPersistentNodes();

    this.surveillance = new Surveillance(this);
    this.initChargeLanes();
  }

  trackShared(obj, list) { list.push(obj); return obj; }
  geo(g) { return this.trackShared(g, this.sharedGeos); }
  mat(m) { return this.trackShared(m, this.sharedMats); }
  tex(t) { return this.trackShared(t, this.sharedTexs); }

  initShared() {
    // Textures
    this.texGateSlab = Array.from({ length: ESC.GATE_PAIRS }, (_, i) => this.tex(gateSlabTexture(i + 1)));
    this.texGateOpen = this.tex(openGateTexture());
    this.texGateClosed = this.tex(closedGateTexture());
    this.texExit2D = this.tex(openExitBadgeTexture());
    this.texExit2DLocked = this.tex(lockedExitBadgeTexture());
    this.texKey2D = this.tex(keyBadgeTexture());
    this.texFootprint = this.tex(footprintTexture());
    this.texSelf = this.tex(badgeTexture('나', '#070b0f', '#ffffff', '#ff7a00', 128, 0.5));
    this.texNums = [];
    for (let i = 0; i <= 9; i++) {
      const col = '#' + PAIR_COLORS[(Math.max(1, i) - 1) % PAIR_COLORS.length].toString(16).padStart(6, '0');
      this.texNums.push(this.tex(badgeTexture(String(i), '#16181c', '#ffffff', col, 128, 0.56)));
    }
    // Gate geometries
    this.geoGateSlab = this.geo(this.world.wallGeo.clone().scale(0.96, 0.98, 0.96));
    this.geoGatePad = this.geo(new THREE.PlaneGeometry(T * 0.94, T * 0.94));
    this.geoGatePad.rotateX(-PI / 2);
    this.geoGateRing = this.geo(new THREE.RingGeometry(T * 0.38, T * 0.48, 4));
    this.geoGateRing.rotateX(-PI / 2);
    this.geoGateRing.rotateY(PI / 4);
    this.geoBadge = this.geo(new THREE.PlaneGeometry(T * 0.68, T * 0.68));
    this.geoBadge.rotateX(-PI / 2);

    // Exit geometries (strictly below WALL_H = 3.6m so exit cannot be seen over walls)
    this.geoExitPad = this.geo(new THREE.CircleGeometry(T * 0.44, 36));
    this.geoExitPad.rotateX(-PI / 2);
    this.geoExitRing = this.geo(new THREE.RingGeometry(T * 0.48, T * 0.62, 40));
    this.geoExitRing.rotateX(-PI / 2);
    this.geoExitBadge = this.geo(new THREE.PlaneGeometry(T * 1.24, T * 1.24));
    this.geoExitBadge.rotateX(-PI / 2);
    this.geoKeyFloor = this.geo(new THREE.RingGeometry(0.82, 1.12, 32));
    this.geoKeyFloor.rotateX(-PI / 2);
    this.geoKeyBadge = this.geo(new THREE.PlaneGeometry(T * 0.96, T * 0.96));
    this.geoKeyBadge.rotateX(-PI / 2);

    this.exitSign = this.mat(new THREE.MeshBasicMaterial({ map: this.tex(exitSignTexture()) }));
    this.cardFace = this.mat(new THREE.MeshStandardMaterial({ map: this.tex(cardTexture()), color: 0x9ba3ac, roughness: 0.77, emissive: 0x1a160f }));
    this.models = siteAssets(this);
    this.geoPowerFloor = this.geo(new THREE.RingGeometry(1.02, 1.38, 36));
    this.geoPowerFloor.rotateX(-PI / 2);
    this.geoPower2DCap = this.geo(new THREE.CircleGeometry(1.08, 32));
    this.geoPower2DCap.rotateX(-PI / 2);
    this.geoPower2DRim = this.geo(new THREE.RingGeometry(1.05, 1.42, 32));
    this.geoPower2DRim.rotateX(-PI / 2);

    // Trail footprint geometry
    this.geoFootprint = this.geo(new THREE.PlaneGeometry(T * 0.72, T * 0.72));
    this.geoFootprint.rotateX(-PI / 2);

    this.geoSelfRing = this.geo(new THREE.RingGeometry(1.45, 2.05, 40));
    this.geoSelfRing.rotateX(-PI / 2);
    this.geoSelfBadge = this.geo(new THREE.PlaneGeometry(T * 1.05, T * 1.05));
    this.geoSelfBadge.rotateX(-PI / 2);

    // Shared materials
    this.matKeyFloor = this.mat(new THREE.MeshBasicMaterial({ color: 0xffbe57, transparent: true, opacity: 0.26, depthWrite: false, side: THREE.DoubleSide }));
    this.matKeyBadge = this.mat(new THREE.MeshBasicMaterial({ map: this.texKey2D, transparent: true, depthWrite: false }));

    this.matPowerCore = this.mat(new THREE.MeshBasicMaterial({ color: 0x8fe0ff }));
    this.matPowerFloor = this.mat(new THREE.MeshBasicMaterial({ color: 0x52ceff, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide }));
    this.matPower2DRim = this.mat(new THREE.MeshBasicMaterial({ color: 0x1c7fb0, transparent: true, opacity: 0.92, depthWrite: false, side: THREE.DoubleSide }));

    // Exit materials (updated dynamically for locked vs unlocked)
    this.matExitPad = this.mat(new THREE.MeshBasicMaterial({ color: EXIT_GLOW, transparent: true, opacity: 0.36, depthWrite: false, side: THREE.DoubleSide }));
    this.matExitRing = this.mat(new THREE.MeshBasicMaterial({ color: EXIT_GLOW, transparent: true, opacity: 0.92, depthWrite: false, side: THREE.DoubleSide }));
    this.matExitBadge = this.mat(new THREE.MeshBasicMaterial({ map: this.texExit2D, transparent: true, depthWrite: false }));

    // Enriched quadrant floor tint (opacity 0.40 so zones stay visible in Factory and Ruins)
    this.matZone = this.mat(new THREE.MeshLambertMaterial({
      vertexColors: true, transparent: true, opacity: 0.4, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    this.matSelfRing = this.mat(new THREE.MeshBasicMaterial({ color: 0xff7a00, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide }));
    this.matSelfBadge = this.mat(new THREE.MeshBasicMaterial({ map: this.texSelf, transparent: true, depthWrite: false }));

    this.matNumBadges = this.texNums.map((t) => this.mat(new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false })));
  }

  initPersistentNodes() {
    // Up to 2 PointLights for monsters in 3D (strictly capped at 2 per contract).
    this.monsterLights = [
      new THREE.PointLight(0xff1f3d, 0, 16, 1.5),
      new THREE.PointLight(0xff1f3d, 0, 16, 1.5),
    ];
    this.exitLight = new THREE.PointLight(EXIT_GLOW, 0, 13, 1.5);
    this.root.add(this.monsterLights[0], this.monsterLights[1], this.exitLight);

    // Self highlight during memo (for runner).
    this.selfBeacon = new THREE.Group();
    this.selfRing = new THREE.Mesh(this.geoSelfRing, this.matSelfRing);
    this.selfRing.position.y = H + 0.18;
    this.selfBadge = new THREE.Mesh(this.geoSelfBadge, this.matSelfBadge);
    this.selfBadge.position.set(0, H + 0.28, -T * 0.72);
    this.selfBeacon.add(this.selfRing, this.selfBadge);
    this.selfBeacon.visible = false;
    this.root.add(this.selfBeacon);

    // Reusable footprint pool for hunter trail (zero runtime geometry/material allocations).
    this.trailPool = [];
    for (let i = 0; i < TRAIL_POOL; i++) {
      const mat = this.mat(new THREE.MeshBasicMaterial({
        map: this.texFootprint, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide,
      }));
      const mesh = new THREE.Mesh(this.geoFootprint, mat);
      mesh.position.y = H + 0.14;
      mesh.visible = false;
      this.root.add(mesh);
      this.trailPool.push({ mesh, mat });
    }
  }

  /* ---------- round lifecycle ---------- */

  clearRound() {
    for (const o of [...this.roundGroup.children]) this.roundGroup.remove(o);
    for (const r of this.roundRes) r.dispose?.();
    this.roundRes = [];

    for (const g of this.gates.values()) this.disposeGateEntry(g);
    this.gates.clear();

    for (const k of this.keys.values()) this.dynGroup.remove(k.node);
    this.keys.clear();

    for (const m of this.monsters.values()) this.disposeMonsterEntry(m);
    this.monsters.clear();

    for (const p of this.powers.values()) this.dynGroup.remove(p.node);
    this.powers.clear();

    this.world.focus = null;
    this.focus.k = 0;
    this.surveillance.reset();
    for (const lane of this.lanes) lane.mesh.visible = false;

    for (const tp of this.trailPool) tp.mesh.visible = false;

    this.exitNode = null;
    this.exit2D = null;
    this.exitRing = null;
    this.airlock = null;
    this.doorK = 0;
    this.exitUnlockedState = null;
    this.selfBeacon.visible = false;
    this.exitLight.intensity = 0;
    for (const l of this.monsterLights) l.intensity = 0;
    this.restoreFog(true);
  }

  restoreFog(map = true) {
    if (!this.fogActive) return;
    this.fogActive = false;
    this.world.atmosK = -1;
    this.world.setAtmos(map ? 0 : 1);
  }

  build(rules) {
    this.clearRound();
    const g = rules.baseGrid || rules.grid;
    this.lastGrid = g;
    // Scale 2D markers up gently on larger grids (e.g. 31x31 diamond -> ~1.35x) so numbers & monsters stay readable.
    this.mapScale = Math.max(1, (g?.w || 23) / 23);
    this.buildZones(g);
    this.buildExit(rules.exit, g);
    for (const gate of rules.gates || []) this.buildGate(gate, g);
  }

  /** Four floor quadrant colors, strictly on open floor tiles so walls are never covered. */
  buildZones(g) {
    const midX = g.w / 2, midY = g.h / 2;
    const pos = [], nor = [], col = [];
    const c = new THREE.Color(), y0 = 0.022;
    for (let ty = 0; ty < g.h; ty++) {
      for (let tx = 0; tx < g.w; tx++) {
        if (g.isWall(tx, ty) || g.void?.[ty * g.w + tx]) continue;
        const q = (tx + 0.5 >= midX ? 1 : 0) + (ty + 0.5 >= midY ? 2 : 0);
        c.set(ZONE_COLORS[q]);
        const x0 = tx * T, x1 = x0 + T, z0 = ty * T, z1 = z0 + T;
        pos.push(
          x0, y0, z0, x0, y0, z1, x1, y0, z1,
          x0, y0, z0, x1, y0, z1, x1, y0, z0,
        );
        for (let k = 0; k < 6; k++) {
          nor.push(0, 1, 0);
          col.push(c.r, c.g, c.b);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.roundRes.push(geo);
    const mesh = new THREE.Mesh(geo, this.matZone);
    mesh.receiveShadow = true;
    this.roundGroup.add(mesh);
  }

  /** Single exit: an airlock, shut with red lamps or open with light pouring out, strictly <= WALL_H. */
  buildExit(exit, g) {
    if (!exit) return;
    const node = new THREE.Group();
    node.position.set(exit.x * T, 0, exit.y * T);

    const tx = Math.floor(exit.x), ty = Math.floor(exit.y);
    const arch = new THREE.Group();
    const [dx, dz] = DIRS4.find(([x, z]) => !g.isWall(tx + x, ty + z)) || [0, 1];
    arch.rotation.y = Math.atan2(dx, dz);
    this.airlock = this.models.airlock(arch);
    node.add(arch);

    const pad = new THREE.Mesh(this.geoExitPad, this.matExitPad);
    pad.position.y = 0.04;
    const ring = new THREE.Mesh(this.geoExitRing, this.matExitRing);
    ring.position.y = 0.06;
    node.add(pad, ring);
    this.exitRing = ring;

    // 2D overhead badge (hidden in 3D so nothing floats above the arch).
    const badge = new THREE.Group();
    const bg = new THREE.Mesh(this.geoExitBadge, this.matExitBadge);
    bg.position.y = H + 0.18;
    const ring2D = new THREE.Mesh(this.geoExitRing, this.matExitRing);
    ring2D.position.y = H + 0.14;
    ring2D.scale.setScalar(1.35);
    badge.add(bg, ring2D);
    badge.scale.setScalar(this.mapScale);
    node.add(badge);

    this.exitNode = node;
    this.exit2D = badge;
    this.exit2DRing = ring2D;
    this.exitUnlockedState = null;
    this.exitLight.position.set(exit.x * T, 2.1, exit.y * T);
    this.roundGroup.add(node);
  }

  /** One gate pair: two blast doors (a, b), 3D 3-tile floor warning wave bands, 2D markers & hunter badges. */
  buildGate(gate, g) {
    const pairColor = PAIR_COLORS[(Math.max(1, gate.n) - 1) % PAIR_COLORS.length];
    const group = new THREE.Group();
    const makeSlot = (tile, isShut) => {
      const s = new THREE.Group();
      s.position.set((tile.x + 0.5) * T, 0, (tile.y + 0.5) * T);

      const slabMat = new THREE.MeshStandardMaterial({
        map: this.texGateSlab[gate.n - 1], roughness: 0.5, metalness: 0.4,
        emissive: new THREE.Color(0x000000), emissiveIntensity: 0,
      });
      const { frame, slab, beacon, rotor } = this.models.gate(tile, slabMat);

      const floorMat = new THREE.MeshBasicMaterial({
        map: this.texGateOpen, color: pairColor, transparent: true, opacity: 0.65,
        depthWrite: false, side: THREE.DoubleSide,
      });
      const floorPad = new THREE.Mesh(this.geoGatePad, floorMat);
      floorPad.position.y = 0.045;

      const mapMat = new THREE.MeshBasicMaterial({
        map: isShut ? this.texGateClosed : this.texGateOpen,
        color: isShut ? 0xffffff : pairColor,
        transparent: true, opacity: 0.95, depthWrite: false,
      });
      const mapPad = new THREE.Mesh(this.geoGatePad, mapMat);
      mapPad.position.y = H + 0.09;

      const warnMat = new THREE.MeshBasicMaterial({
        color: 0xff4500, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide,
      });
      const warnRing = new THREE.Mesh(this.geoGateRing, warnMat);
      warnRing.position.y = H + 0.13;

      const badge = new THREE.Mesh(this.geoBadge, this.matNumBadges[clamp(gate.n, 0, 9)]);
      badge.position.y = H + 0.24;
      badge.scale.setScalar(this.mapScale);

      s.add(frame, floorPad, mapPad, warnRing, badge);
      group.add(s);
      return {
        tile, node: s, frame, slab, beacon, rotor, slabMat, floorPad, floorMat, mapPad, mapMat, warnRing, warnMat, badge,
        lift: isShut ? 1 : 0, wasShut: isShut,
      };
    };

    const slotA = makeSlot(gate.a, gate.shut === 'a');
    const slotB = makeSlot(gate.b, gate.shut === 'b');

    // 3D 3-tile floor warning wave bands around both gate slots (merged per distance 1, 2, 3)
    const bandsA = bfsWaveBands(g, gate.a.x, gate.a.y, 3);
    const bandsB = bfsWaveBands(g, gate.b.x, gate.b.y, 3);
    const waveBands = [];
    for (let d = 0; d < 3; d++) {
      const merged = [...bandsA[d], ...bandsB[d]];
      const wGeo = buildWaveBandGeo(merged);
      const wMat = new THREE.MeshBasicMaterial({
        color: 0xff5a00, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide,
      });
      const wMesh = new THREE.Mesh(wGeo, wMat);
      wMesh.visible = false;
      group.add(wMesh);
      waveBands.push({ mesh: wMesh, geo: wGeo, mat: wMat });
    }

    // Connecting line between the pair (hunter map view only).
    const ax = (gate.a.x + 0.5) * T, az = (gate.a.y + 0.5) * T;
    const bx = (gate.b.x + 0.5) * T, bz = (gate.b.y + 0.5) * T;
    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(ax, H + 0.16, az),
      new THREE.Vector3(bx, H + 0.16, bz),
    ]);
    const lineMat = new THREE.LineBasicMaterial({ color: pairColor, transparent: true, opacity: 0.65 });
    const line = new THREE.Line(lineGeo, lineMat);
    group.add(line);

    this.roundGroup.add(group);
    this.gates.set(gate.n, {
      n: gate.n, color: pairColor, group, a: slotA, b: slotB, line, lineGeo, lineMat, waveBands, puffT: 0,
    });
  }

  disposeGateEntry(e) {
    this.roundGroup.remove(e.group);
    for (const s of [e.a, e.b]) {
      s.slabMat.dispose();
      s.floorMat.dispose();
      s.mapMat.dispose();
      s.warnMat.dispose();
    }
    for (const wb of e.waveBands || []) {
      wb.geo.dispose();
      wb.mat.dispose();
    }
    e.lineGeo.dispose();
    e.lineMat.dispose();
  }

  /* ---------- keys ---------- */

  createKeyEntry(k) {
    const node = new THREE.Group();
    node.position.set(k.x * T, 0, k.y * T);

    const { stand: model, badge: card } = this.models.card(node);

    const floorRing = new THREE.Mesh(this.geoKeyFloor, this.matKeyFloor);
    floorRing.position.y = 0.06;

    const badge2D = new THREE.Mesh(this.geoKeyBadge, this.matKeyBadge);
    badge2D.position.y = H + 0.22;
    badge2D.scale.setScalar(this.mapScale);

    node.add(floorRing, badge2D);
    this.dynGroup.add(node);
    return { node, model, card, floorRing, badge2D };
  }

  /* ---------- monsters ---------- */

  createMonsterEntry(m) {
    const root = new THREE.Group();
    const creature = this.models.predator(root, m.n);

    this.dynGroup.add(root);
    return { n: m.n, root, ...creature };
  }

  disposeMonsterEntry(e) {
    this.dynGroup.remove(e.root);
    e.veins.dispose();
  }

  /* ---------- power pellets ---------- */

  createPowerEntry(p) {
    const node = new THREE.Group();
    node.position.set(p.x * T, 0, p.y * T);
    const orb = new THREE.Group();
    orb.position.y = 1.3;
    this.models.core(orb);

    const floorRing = new THREE.Mesh(this.geoPowerFloor, this.matPowerFloor);
    floorRing.position.y = 0.06;

    const cap2D = new THREE.Group();
    const cap = new THREE.Mesh(this.geoPower2DCap, this.matPowerCore);
    cap.position.y = H + 0.14;
    const rim = new THREE.Mesh(this.geoPower2DRim, this.matPower2DRim);
    rim.position.y = H + 0.12;
    cap2D.add(cap, rim);

    node.add(orb, floorRing, cap2D);
    this.dynGroup.add(node);
    return { node, orb, floorRing, cap2D };
  }

  initChargeLanes() {
    // Reusable hazard strips point down the corridor. Local +Z is the travel direction.
    const [cv, c] = makeCanvas(128, 128);
    c.fillStyle = 'rgba(255,255,255,0.19)';
    c.fillRect(0, 0, 128, 128);
    c.fillStyle = '#fff';
    for (const x of [3, 119]) c.fillRect(x, 0, 6, 128);
    c.strokeStyle = '#fff';
    c.lineWidth = 6;
    for (const y of [27, 53]) {
      c.beginPath();
      c.moveTo(25, y);
      c.lineTo(64, y + 31);
      c.lineTo(103, y);
      c.stroke();
    }
    const plane = this.geo(new THREE.PlaneGeometry(1, 1).rotateX(-PI / 2));
    this.lanes = [1, 2].map(unit => {
      const tex = this.tex(makeTex(cv));
      tex.wrapT = THREE.RepeatWrapping;
      const mat = this.mat(new THREE.MeshBasicMaterial({ map: tex, color: glow(unit),
        transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }));
      const mesh = new THREE.Mesh(plane, mat);
      mesh.visible = false;
      this.root.add(mesh);
      return { mesh, mat, tex, dust: 0 };
    });
  }

  updateCharge(dt, rules, map, hunting) {
    const w = this.world;
    const active = rules.state === 'hunt';
    const focus = this.focus;
    let lock = null;
    for (const lane of this.lanes) lane.mesh.visible = false;
    if (active) for (const m of rules.monsters || []) {
      const q = m.charge, lane = this.lanes[m.unit - 1];
      if (!q || !lane) continue;
      if (!lock || m.n === focus.n) lock = m;
      const dx = q.x1 - q.x0, dz = q.y1 - q.y0, length = Math.hypot(dx, dz);
      if (!map && length > 0) {
        lane.mesh.visible = true;
        lane.mesh.position.set((q.x0 + dx / 2) * T, 0.081, (q.y0 + dz / 2) * T);
        lane.mesh.rotation.y = Math.atan2(dx, dz);
        lane.mesh.scale.set(0.89 * T, 1, length * T);
        lane.tex.repeat.y = length;
        lane.tex.offset.y = w.calm ? 0 : this.time * 1.8;
        lane.mat.opacity = w.calm ? 0.94 : q.w > 0 ? 0.75 + 0.25 * Math.cos(this.time * 24) : 0.68;
        if (!w.calm && !q.w && (lane.dust -= dt) <= 0) {
          lane.dust = 0.06;
          w.puff(m.x * T, 0.27, m.y * T, 3, 1.35, 0.32, 0.62, 0x9eabae);
          w.burst(m.x * T, 0.76, m.y * T, 3, glow(m.unit), 2);
        }
      }
    }
    if (!active || !hunting || w.calm) {
      focus.k = 0;
      w.focus = null;
      return;
    }
    if (lock) {
      const q = lock.charge;
      const x = (q.x0 + q.x1) / 2, y = (q.y0 + q.y1) / 2;
      const step = focus.k === 0 ? 1 : Math.min(1, dt * 10);
      focus.x += (x - focus.x) * step;
      focus.y += (y - focus.y) * step;
      focus.n = lock.n;
    }
    focus.k = clamp(focus.k + (lock ? dt / 0.25 : -dt / 0.4), 0, 1);
    focus.smooth.k = focus.k ** 2 * (3 - 2 * focus.k);
    focus.smooth.x = focus.x;
    focus.smooth.y = focus.y;
    w.focus = focus.k > 0 ? focus.smooth : null;
  }

  update(dt, rules, opts = {}) {
    const map = !!opts.map && ['overhead', 'tween'].includes(this.world.camMode);
    this.matZone.opacity = map ? 0.27 : 0.025;
    if (this.exitRing) this.exitRing.visible = map || !!rules.unlocked;
    const elapsed = dt;
    if (this.world.calm) dt = 0;
    const hunter = !!opts.hunter;
    const showGateMap = map && (hunter || rules.state === 'memo');
    const showHunterOverlay = map && hunter;
    this.time += dt;

    this.updateExit(rules, map, dt);
    this.updateKeys(dt, rules, map, hunter);
    this.updateGates(dt, rules, showGateMap, showHunterOverlay, map);
    this.updateMonsters(dt, rules, map);
    this.updatePowers(dt, rules, map);
    this.updateTrail(rules, showHunterOverlay);
    this.updateCharge(elapsed, rules, map, showHunterOverlay);
    this.surveillance.layer.visible = showHunterOverlay && rules.state !== 'memo' && rules.state !== 'drop';
    if (this.surveillance.layer.visible) this.surveillance.draw(rules, elapsed, this.time, this.mapScale, this.world.calm);
    this.updateSelfBeacon(rules, map, hunter);
    this.updateFog(rules, map);
  }

  /** Apply fog twist in 3D hunt view (tune.FOG_M metres); hunter map stays clear, restored on round end. */
  updateFog(rules, map) {
    const tune = rules.tune ?? ESC;
    const fogM = tune.FOG_M;
    const want = !map && rules.state === 'hunt' && fogM > 0;
    if (want) {
      this.fogActive = true;
      const f = this.world.scene.fog;
      f.near = Math.max(1.5, fogM * 0.22);
      f.far = fogM;
    } else if (this.fogActive) {
      this.restoreFog(map);
    }
  }

  updateExit(rules, map, dt) {
    if (!this.exitNode) return;
    const hasKeys = Array.isArray(rules.keys) && rules.keys.length > 0;
    const unlocked = rules.unlocked ?? !hasKeys;

    if (this.exitUnlockedState !== unlocked) {
      this.exitUnlockedState = unlocked;
      this.matExitPad.color.set(unlocked ? EXIT_GLOW : EXIT_LOCKED);
      this.matExitRing.color.set(unlocked ? EXIT_GLOW : EXIT_LOCKED);
      this.matExitBadge.map = unlocked ? this.texExit2D : this.texExit2DLocked;
      this.matExitBadge.needsUpdate = true;
      this.airlock.light.visible = unlocked;
      for (const l of this.airlock.lamps) l.material = unlocked ? this.models.mint : this.models.alarm;
    }

    this.doorK += ((unlocked ? 1 : 0) - this.doorK) * (this.world.calm ? 1 : 1 - Math.exp(-6 * dt)); // the leaves slide into the frame
    for (const { door, s } of this.airlock.doors) door.position.x = s * (0.703 + 1.12 * this.doorK);
    this.airlock.arch.visible = !map;
    this.exit2D.visible = map;
    if (unlocked) {
      const pulse = 1 + 0.12 * Math.sin(this.time * 4.5);
      this.exitRing.scale.setScalar(pulse);
      this.exit2DRing.visible = true;
      this.exit2DRing.scale.setScalar(1.25 + 0.18 * Math.sin(this.time * 5));
      this.exitLight.color.set(EXIT_GLOW);
      this.exitLight.intensity = map ? 0 : 26;
    } else {
      this.exitRing.scale.setScalar(1);
      this.exit2DRing.visible = false;
      this.exitLight.color.set(0xff3121);
      this.exitLight.intensity = map ? 0 : 7;
    }
  }

  updateKeys(dt, rules, map, hunter) {
    const list = (rules.keys ?? []).filter((k) => !k.taken);
    const show2D = map && (hunter || rules.state === 'memo');
    const alive = new Set();
    for (const k of list) {
      const id = k.n ?? `${k.x}_${k.y}`;
      alive.add(id);
      let e = this.keys.get(id);
      if (!e) {
        e = this.createKeyEntry(k);
        this.keys.set(id, e);
      }
      e.node.position.set(k.x * T, 0, k.y * T);
      e.model.visible = !map;
      e.floorRing.visible = !map;
      e.badge2D.visible = show2D;
      if (!map) {
        const cp = this.world.camera.position;
        e.card.rotation.y = Math.atan2(cp.x - e.node.position.x, cp.z - e.node.position.z) + 0.31 * Math.sin(this.time * 1.3 + k.x);
        e.card.position.y = 1.52 + Math.sin(this.time * 2 + k.x) * 0.05;
        e.floorRing.scale.setScalar(1 + 0.12 * Math.sin(this.time * 5 + k.y));
      } else if (show2D) {
        e.badge2D.scale.setScalar(this.mapScale * (0.96 + 0.08 * Math.sin(this.time * 4.5 + k.x)));
      }
    }
    for (const [id, e] of [...this.keys.entries()]) {
      if (!alive.has(id)) {
        this.dynGroup.remove(e.node);
        this.keys.delete(id);
      }
    }
  }

  updateGates(dt, rules, showGateMap, showHunterOverlay, map) {
    const list = rules.gates || [];
    for (const gate of list) {
      let e = this.gates.get(gate.n);
      if (!e) {
        this.buildGate(gate, this.lastGrid);
        e = this.gates.get(gate.n);
      }
      const warn = gate.warnT > 0;
      const flash = warn ? (Math.sin(this.time * 22) * 0.5 + 0.5) : 0;
      const onCD = !warn && ((gate.cd || 0) > 0 || (rules.gateCD || 0) > 0);

      // Periodic dust puff while warning (stronger tremor during quake twist)
      const quake = rules.twist === 'quake';
      if (warn && !this.world.calm) {
        e.puffT -= dt;
        if (e.puffT <= 0) {
          e.puffT = quake ? 0.18 : 0.24;
          for (const slot of [gate.a, gate.b]) {
            this.world.puff((slot.x + 0.5) * T, 0.5, (slot.y + 0.5) * T, quake ? 3 : 2, T * 0.65, 0.4, 0.95, 0x7d8588);
          }
          if (!map) this.world.shake(quake ? 0.38 : 0.14);
        }
      } else {
        e.puffT = 0;
      }

      // 3D floor warning shockwaves across 3 open corridor tiles around both gate slots
      for (let d = 0; d < e.waveBands.length; d++) {
        const wb = e.waveBands[d];
        wb.mesh.visible = warn && !map;
        if (wb.mesh.visible) {
          const wave = Math.sin(this.time * 12 - d * 1.45) * 0.5 + 0.5;
          wb.mat.opacity = (0.18 + 0.68 * wave) * (1 - d * 0.16);
        }
      }

      for (const side of ['a', 'b']) {
        const s = e[side];
        const isShut = gate.shut === side;
        const speed = 3.2; // ~0.31s full rise/drop
        // The closing slab starts early, so it is up when the wall becomes solid; it sinks back if somebody is in the way.
        const rising = !isShut && warn && !(gate.hold > 0) && gate.warnT <= 1 / speed;
        const target = isShut || rising ? 1 : 0;
        if (this.world.calm) s.lift = +isShut;
        else if (s.lift < target) s.lift = Math.min(target, s.lift + dt * speed);
        else if (s.lift > target) s.lift = Math.max(target, s.lift - dt * speed);

        // Keep the descending panel inside the ceiling plane.
        s.frame.visible = !map;
        s.beacon.visible = warn;
        s.rotor.rotation.y = this.time * 6;
        s.beacon.scale.x = this.world.calm ? 1 : 0.65 + 0.33 * Math.cos(s.rotor.rotation.y * 2);
        s.slab.visible = s.lift > 0.015;
        const drop = isShut ? s.lift : s.lift ** 2;
        s.slab.scale.y = drop;
        s.slab.position.y = (1 - drop) * 3.1 + (warn && isShut && !this.world.calm ? Math.sin(this.time * 70) * 0.012 : 0);
        if (warn) {
          s.slabMat.emissive.set(0xff2a18);
          s.slabMat.emissiveIntensity = 0.05 + flash * 0.2;
        } else {
          s.slabMat.emissive.set(0x000000);
          s.slabMat.emissiveIntensity = 0;
        }

        // Floor hazard frame (3D + warning flash)
        s.floorPad.visible = !map || warn;
        if (warn) {
          s.floorMat.color.set(0xff4500);
          s.floorMat.opacity = 0.45 + flash * 0.5;
        } else {
          s.floorMat.color.set(e.color);
          s.floorMat.opacity = isShut ? 0.25 : 0.62;
        }

        // 2D gate representation (visible to hunter always, and to everyone during memo)
        s.mapPad.visible = showGateMap;
        if (showGateMap) {
          if (s.wasShut !== isShut) {
            s.wasShut = isShut;
            s.mapMat.map = isShut ? this.texGateClosed : this.texGateOpen;
            s.mapMat.needsUpdate = true;
          }
          s.mapMat.color.set(warn ? 0xff6b2b : isShut ? 0xffffff : e.color);
          s.mapMat.opacity = onCD && showHunterOverlay ? 0.55 : 0.96;
        }

        s.warnRing.visible = showGateMap && warn;
        if (s.warnRing.visible) {
          s.warnMat.opacity = 0.4 + flash * 0.6;
          s.warnRing.scale.setScalar(1 + 0.14 * flash);
        }

        s.badge.visible = showHunterOverlay;
      }

      e.line.visible = showHunterOverlay;
      e.lineMat.opacity = warn ? 0.91 : onCD ? 0.16 : 0.36;
    }
  }

  updateMonsters(dt, rules, map) {
    const tune = rules.tune ?? ESC;
    const list = rules.monsters || [];
    const alive = new Set();
    const frightened = (rules.powerT || 0) > 0;
    const blink = !this.world.calm && frightened && rules.powerT <= 1.5 && Math.floor(this.time * 10) % 2 === 0;

    if (map) {
      for (const e of this.monsters.values()) e.root.visible = false;
      for (const l of this.monsterLights) l.intensity = 0;
      return;
    }
    for (const m of list) {
      alive.add(m.n);
      let e = this.monsters.get(m.n);
      if (!e) {
        e = this.createMonsterEntry(m);
        this.monsters.set(m.n, e);
      }
      e.root.visible = true;
      e.root.position.set(m.x * T, 0, m.y * T);
      e.root.rotation.y = yawFromTheta(m.theta || 0);

      // Birth rising animation
      const birth = m.birthT > 0;
      const birthK = birth ? 1 - clamp(m.birthT / Math.max(0.1, tune.MONSTER_BIRTH ?? ESC.MONSTER_BIRTH), 0, 1) : 1;
      const easeOut = 1 - (1 - birthK) ** 3;

      const asleep = !!m.asleep && !birth;

      pose(e, m, dt, this.time, birth ? easeOut : 1, frightened, this.world.calm);
      e.body.rotation.y = frightened && !asleep && !birth && !m.stunT ? PI : 0;
      e.body.position.y = birth ? (easeOut - 1) * 1.1 : 0;
      if (blink) e.veins.color.set(0xe6f4ff); // the core is about to run out
    }

    for (const [n, e] of [...this.monsters.entries()]) {
      if (!alive.has(n)) {
        this.disposeMonsterEntry(e);
        this.monsters.delete(n);
      }
    }

    // Assign up to 2 PointLights in 3D view (closest 2 monsters to camera).
    if (!list.length) {
      for (const l of this.monsterLights) l.intensity = 0;
    } else {
      const cp = this.world.camera.position;
      const sorted = [...list].sort(
        (a, b) => Math.hypot(a.x * T - cp.x, a.y * T - cp.z) - Math.hypot(b.x * T - cp.x, b.y * T - cp.z),
      );
      for (let i = 0; i < 2; i++) {
        const m = sorted[i], l = this.monsterLights[i];
        if (!m) { l.intensity = 0; continue; }
        const offset = frightened && !m.asleep && !m.birthT && !m.stunT ? -1.5 : 1.5;
        l.position.set(m.x * T + Math.cos(m.theta || 0) * offset, m.stunT ? 0.45 : 1.2, m.y * T + Math.sin(m.theta || 0) * offset); // out of its throat
        l.color.set(frightened ? AFRAID : glow(m.n));
        l.intensity = m.charge ? (m.charge.w > 0 ? 31 : 24) : m.asleep ? 1.5 : m.birthT > 0 ? 8 : 9;
      }
    }
  }

  updatePowers(dt, rules, map) {
    const list = rules.objects?.powers || [];
    const alive = new Set();
    for (const p of list) {
      const key = p.n ?? `${p.x}_${p.y}`;
      alive.add(key);
      let e = this.powers.get(key);
      if (!e) {
        e = this.createPowerEntry(p);
        this.powers.set(key, e);
      }
      e.node.position.set(p.x * T, 0, p.y * T);
      e.orb.position.y = 1.32 + Math.sin(this.time * 3 + p.x) * 0.14;
      e.orb.visible = e.floorRing.visible = !map;
      e.orb.rotation.y = this.time * 0.8;
      const pulse = 1 + 0.12 * Math.sin(this.time * 5 + p.y);
      e.floorRing.scale.setScalar(pulse);
      e.cap2D.visible = map;
      if (map) e.cap2D.scale.setScalar(this.mapScale * (0.95 + 0.12 * Math.sin(this.time * 5)));
    }
    for (const [k, e] of [...this.powers.entries()]) {
      if (!alive.has(k)) {
        this.dynGroup.remove(e.node);
        this.powers.delete(k);
      }
    }
  }

  /** Runner footprints on hunter map: shown only when age is in [TRAIL_DELAY, TRAIL_DELAY + TRAIL_SHOW). */
  updateTrail(rules, showHunterOverlay) {
    const tune = rules.tune ?? ESC;
    const list = showHunterOverlay ? (rules.trail ?? []) : [];
    const delay = tune.TRAIL_DELAY ?? ESC.TRAIL_DELAY ?? 2;
    const dur = tune.TRAIL_SHOW ?? ESC.TRAIL_SHOW ?? 2;
    let used = 0;
    for (let i = list.length - 1; i >= 0 && used < this.trailPool.length; i--) {
      const fp = list[i];
      const age = rules.t - fp.t;
      if (age < delay || age >= delay + dur) continue;
      const slot = this.trailPool[used++];
      const u = (age - delay) / Math.max(0.01, dur);
      const col = rules.players?.[fp.id]?.color ?? 0xff7a00;
      slot.mat.color.set(col);
      slot.mat.opacity = (1 - u) * 0.72;
      slot.mesh.position.set(fp.x * T, H + 0.14, fp.y * T);
      slot.mesh.rotation.y = yawFromTheta(fp.theta || 0);
      slot.mesh.scale.setScalar(this.mapScale);
      slot.mesh.visible = true;
    }
    for (let i = used; i < this.trailPool.length; i++) {
      this.trailPool[i].mesh.visible = false;
    }
  }

  updateSelfBeacon(rules, map, hunter) {
    const show = map && !hunter && rules.state === 'memo' && rules.human;
    this.selfBeacon.visible = !!show;
    if (!show) return;
    const me = rules.human;
    this.selfBeacon.position.set(me.x * T, 0, me.y * T);
    const pulse = (1.05 + 0.28 * Math.sin(this.time * 8)) * this.mapScale;
    this.selfRing.scale.setScalar(pulse);
    this.selfBadge.scale.setScalar(this.mapScale);
  }

  on(type, data, rules) {
    const w = this.world;
    const impact = type === 'crash' || (type === 'bite' && data?.charged);
    if (data && (type === 'order' || impact)) this.surveillance.flash(type, data);
    if (type === 'end') {
      w.focus = null;
      this.focus.k = 0;
    }
    if (impact && !w.calm) {
      w.burst(data.x * T, 1.04, data.y * T, 36, glow(data.n), 9);
      w.puff(data.x * T, 0.66, data.y * T, 8, T * 0.69, 0.44, 0.97, 0xa8b4bf);
      if (w.camMode === 'fps') w.shake(0.68);
    }
    if (w.calm) return;
    const quake = rules?.twist === 'quake';
    if (type === 'warn' && data) {
      w.shake(quake ? 0.6 : 0.28);
      for (const s of [data.a, data.b]) {
        if (s) w.puff((s.x + 0.5) * T, 0.8, (s.y + 0.5) * T, quake ? 6 : 4, T * 0.7, 0.45, 1.15, 0x7d8588);
      }
    } else if (type === 'swap' && data) {
      w.shake(quake ? 0.85 : 0.55);
      for (const s of [data.a, data.b]) {
        if (!s) continue;
        const cx = (s.x + 0.5) * T, cz = (s.y + 0.5) * T;
        w.puff(cx, 1.1, cz, 7, T * 0.85, 0.5, 1.6, 0x8a9296);
        w.burst(cx, 1.5, cz, 16, 0x38bdf8, 5);
      }
    } else if (type === 'calloff' && data) {
      const e = this.gates.get(data.n);
      if (e) {
        for (const s of [e.a.tile, e.b.tile]) {
          w.puff((s.x + 0.5) * T, 0.6, (s.y + 0.5) * T, 3, T * 0.5, 0.3, 0.8);
        }
      }
    } else if (type === 'key' && data) {
      w.burst(data.x * T, 1.3, data.y * T, 28, CARD, 6);
      w.burst(data.x * T, 1.3, data.y * T, 10, 0xffffff, 4.5);
    } else if (type === 'unlock' && rules?.exit) {
      w.burst(rules.exit.x * T, 1.6, rules.exit.y * T, 36, EXIT_GLOW, 7);
      w.burst(rules.exit.x * T, 1.6, rules.exit.y * T, 18, CARD, 6);
      w.shake(0.35);
    } else if (type === 'sleep' && data) {
      w.puff(data.x * T, 1.6, data.y * T, 5, 1.2, 0.45, 1.2, 0x93c5fd);
    } else if (type === 'summon' && data) {
      w.burst(data.x * T, 1.0, data.y * T, 26, glow(data.n || 1), 6);
      w.puff(data.x * T, 0.8, data.y * T, 5, 1.6, 0.45, 1.3, 0x991b1b);
    } else if (type === 'bite' && data) {
      w.burst(data.x * T, 1.2, data.y * T, 28, glow(data.n || 1), 6.5);
      if (rules?.human?.id === data.id) w.shake(0.75);
    } else if (type === 'out' && data) {
      w.burst(data.x * T, 1.2, data.y * T, 36, glow(data.n || 1), 7.5);
      w.burst(data.x * T, 1.2, data.y * T, 12, 0xffffff, 5);
      if (rules?.human?.id === data.id) w.shake(1);
    } else if (type === 'block' && data) {
      w.burst(data.x * T, 1.2, data.y * T, 30, SKILLS.shield.color, 6);
    } else if (type === 'escape' && data) {
      w.burst(data.x * T, 1.4, data.y * T, 36, EXIT_GLOW, 7);
      w.burst(data.x * T, 1.4, data.y * T, 14, 0xffffff, 5);
    } else if (type === 'power' && data && rules?.players?.[data.id]) {
      const p = rules.players[data.id];
      w.burst(p.x * T, 1.3, p.y * T, 30, 0xffffff, 6.5);
      w.burst(p.x * T, 1.3, p.y * T, 18, 0x60a5fa, 5.5);
    } else if (type === 'eaten' && data) {
      w.burst(data.x * T, 1.2, data.y * T, 34, AFRAID, 7);
      w.burst(data.x * T, 1.2, data.y * T, 16, 0xffffff, 5.5);
      w.shake(0.45);
    } else if (type === 'trap' && data) {
      w.burst(data.x * T, 0.9, data.y * T, 24, SKILLS.trap.color, 5.5);
    } else if (type === 'skill' && data && SKILLS[data.kind]) {
      w.burst(data.x * T, 1.0, data.y * T, 18, SKILLS[data.kind].color, 4.5);
    }
  }

  /* ---------- map picking ---------- */

  raycastGround(ndcX, ndcY) {
    this.ray.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.world.camera);
    return this.ray.ray.intersectPlane(this.ground, this.hitPt);
  }

  /** Project client coords onto the ground plane via world.camera. */
  pick(clientX, clientY, rules) {
    const rect = this.world.renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    const pt = this.raycastGround(ndcX, ndcY);
    if (!pt) return null;

    const tx = pt.x / T, ty = pt.z / T;

    // The rules resolve blocked tiles to open destinations.
    const g = rules?.grid || this.lastGrid;
    const ix = Math.floor(tx), iy = Math.floor(ty);
    if (g && ix >= 0 && iy >= 0 && ix < g.w && iy < g.h && !g.void?.[iy * g.w + ix]) {
      return { tile: { x: ix, y: iy } };
    }
    return null;
  }

  /* ---------- cleanup ---------- */

  clear() {
    this.clearRound();
    this.world.scene.remove(this.root);
    for (const g of this.sharedGeos) g.dispose();
    for (const m of this.sharedMats) m.dispose();
    for (const t of this.sharedTexs) t.dispose();
    this.sharedGeos = [];
    this.sharedMats = [];
    this.sharedTexs = [];
  }
}
