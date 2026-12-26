// Surfaces, sky, player figures and particles used by world.js.
import * as THREE from 'three';

const canvas = (w, h) => {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  return [cv, cv.getContext('2d')];
};
const texture = (cv, repeat) => {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
};

/** Speckle and soft blotches, so large flat surfaces do not look like plastic. */
function grain(c, w, h, n, dark, light) {
  for (let i = 0; i < n; i++) {
    c.fillStyle = Math.random() < 0.5 ? dark : light;
    c.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
  for (let i = 0; i < 14; i++) {
    const x = Math.random() * w, y = Math.random() * h, r = 40 + Math.random() * 110;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(70,66,58,0.07)');
    g.addColorStop(1, 'rgba(70,66,58,0)');
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

/** Cast concrete: two formwork panels wide, tie holes, water stains, a dark painted skirting. */
export function wallTexture() {
  const W = 512, H = 460, [cv, c] = canvas(W, H);
  c.fillStyle = '#f4f1ea';
  c.fillRect(0, 0, W, H);
  grain(c, W, H, 5000, 'rgba(60,56,48,0.08)', 'rgba(255,255,255,0.25)');
  for (let i = 0; i < 9; i++) { // stains running down from the top
    const x = Math.random() * W, w = 5 + Math.random() * 22, l = 60 + Math.random() * 190;
    const g = c.createLinearGradient(0, 0, 0, l);
    g.addColorStop(0, 'rgba(64,58,48,0.16)');
    g.addColorStop(1, 'rgba(64,58,48,0)');
    c.fillStyle = g;
    c.fillRect(x, 0, w, l);
  }
  const seam = (x, y, w, h) => {
    c.fillStyle = 'rgba(40,38,34,0.5)';
    c.fillRect(x, y, w, h);
    c.fillStyle = 'rgba(255,255,255,0.5)';
    c.fillRect(x + (h > w ? w : 0), y + (w > h ? h : 0), h > w ? 2 : w, w > h ? 2 : h);
  };
  seam(0, 206, W, 3);
  seam(W / 2 - 1, 0, 3, H);
  seam(0, 0, 2, H);
  for (const x of [64, 192, 320, 448]) {
    for (const y of [54, 152, 262, 360]) {
      c.fillStyle = 'rgba(255,255,255,0.55)';
      c.beginPath(); c.arc(x, y + 1.5, 6.5, 0, 7); c.fill();
      c.fillStyle = 'rgba(48,45,40,0.72)';
      c.beginPath(); c.arc(x, y, 5.5, 0, 7); c.fill();
    }
  }
  c.fillStyle = '#4a4a4c';
  c.fillRect(0, H - 34, W, 34);
  c.fillStyle = 'rgba(255,255,255,0.35)';
  c.fillRect(0, H - 36, W, 2);
  return texture(cv);
}

/** One maze tile of floor: four pavers. */
export function floorTexture(w, h) {
  const S = 512, [cv, c] = canvas(S, S);
  c.fillStyle = '#f1f0eb';
  c.fillRect(0, 0, S, S);
  for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    c.fillStyle = `rgba(60,56,48,${0.01 + 0.035 * Math.random()})`;
    c.fillRect((x * S) / 2, (y * S) / 2, S / 2, S / 2);
  }
  grain(c, S, S, 5000, 'rgba(50,48,42,0.10)', 'rgba(255,255,255,0.35)');
  c.fillStyle = 'rgba(40,38,34,0.22)';
  for (const p of [0, S / 2 - 1]) { c.fillRect(p, 0, 3, S); c.fillRect(0, p, S, 3); }
  c.fillRect(S - 2, 0, 2, S);
  c.fillRect(0, S - 2, S, 2);
  const t = texture(cv, true);
  t.repeat.set(w, h);
  return t;
}

/** Soft contact shadow where the floor meets the walls. */
export function floorShade(g) {
  const px = 16, [cv, c] = canvas(g.w * px, g.h * px);
  c.fillStyle = '#fff';
  c.fillRect(0, 0, cv.width, cv.height);
  c.fillStyle = c.shadowColor = '#3a3a3a';
  c.shadowBlur = 11;
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.isWall(x, y)) c.fillRect(x * px, y * px, px, px);
  return new THREE.CanvasTexture(cv);
}

/** Gradient dome that follows the camera in the 3D phase. */
export function buildSky(horizon, zenith) {
  const geo = new THREE.SphereGeometry(220, 32, 24), pos = geo.attributes.position, col = new Float32Array(pos.count * 3);
  const a = new THREE.Color(horizon), b = new THREE.Color(zenith), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    c.copy(a).lerp(b, Math.min(1, Math.max(0, pos.getY(i) / 220 - 0.04) * 1.5) ** 0.7);
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const sky = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, transparent: true, depthWrite: false }));
  sky.renderOrder = -10;
  sky.visible = false;
  sky.frustumCulled = false;
  return sky;
}

/** Player figure about 1.8 m tall, facing -z. Returns the parts that move. */
export function buildFigure(color) {
  const g = new THREE.Group();
  const suit = new THREE.MeshStandardMaterial({ color, roughness: 0.6 });
  const deep = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.55), roughness: 0.75 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.5 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x0d0f13, roughness: 0.12, metalness: 0.5 });
  const add = (to, geo, mat, x, y, z) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    to.add(m);
    return m;
  };
  const torso = new THREE.Group();
  g.add(torso);
  add(torso, new THREE.CapsuleGeometry(0.25, 0.32, 6, 18), suit, 0, 1.14, 0).scale.z = 0.78;
  add(torso, new THREE.CylinderGeometry(0.245, 0.245, 0.09, 20), dark, 0, 0.9, 0).scale.z = 0.8;
  add(torso, new THREE.BoxGeometry(0.32, 0.38, 0.15), deep, 0, 1.18, 0.22);
  add(torso, new THREE.CylinderGeometry(0.09, 0.1, 0.1, 12), dark, 0, 1.46, 0);
  add(torso, new THREE.SphereGeometry(0.2, 22, 16), suit, 0, 1.63, 0).scale.y = 1.05;
  const visor = add(torso, new THREE.SphereGeometry(0.19, 22, 10, Math.PI * 1.08, Math.PI * 0.84, Math.PI * 0.36, Math.PI * 0.28), glass, 0, 1.63, -0.025);
  visor.scale.setScalar(1.08);
  const limb = (x, y, r, l, mat, end, endGeo, ez) => {
    const p = new THREE.Group();
    p.position.set(x, y, 0);
    add(p, new THREE.CapsuleGeometry(r, l, 4, 12), mat, 0, -l / 2 - r * 0.5, 0);
    add(p, endGeo, end, 0, -l - r * 1.3, ez);
    g.add(p);
    return p;
  };
  const boot = new THREE.BoxGeometry(0.19, 0.13, 0.32), glove = new THREE.SphereGeometry(0.095, 12, 10);
  return {
    group: g, torso, suit, deep,
    legs: [limb(-0.13, 0.86, 0.105, 0.63, deep, dark, boot, -0.05), limb(0.13, 0.86, 0.105, 0.63, deep, dark, boot, -0.05)],
    arms: [limb(-0.33, 1.36, 0.08, 0.42, suit, dark, glove, 0), limb(0.33, 1.36, 0.08, 0.42, suit, dark, glove, 0)],
  };
}

let clothMap = null;
/** Woven, creased and dirty fabric, shared by everybody. */
function clothTexture() {
  if (clothMap) return clothMap;
  const [cv, c] = canvas(256, 256);
  c.fillStyle = '#b9b9b5';
  c.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 256; i += 2) { c.fillStyle = `rgba(20,24,26,${0.08 + Math.random() * 0.12})`; c.fillRect(i, 0, 1, 256); c.fillRect(0, i, 256, 1); }
  for (let i = 0; i < 46; i++) { // creases: a dark line with a light edge
    const x = Math.random() * 256, y = Math.random() * 256, a = Math.random() * 6.3, l = 14 + Math.random() * 50, d = Math.random() * 16 - 8;
    for (const [o, col] of [[0, 'rgba(8,10,12,0.5)'], [2, 'rgba(255,255,250,0.2)']]) { c.strokeStyle = col; c.lineWidth = 2; c.beginPath(); c.moveTo(x, y + o); c.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + d, y + o + Math.sin(a) * l * 0.5 + d, x + Math.cos(a) * l, y + o + Math.sin(a) * l); c.stroke(); }
  }
  grain(c, 256, 256, 1800, 'rgba(10,12,14,0.3)', 'rgba(255,255,250,0.1)');
  return (clothMap = texture(cv, true));
}

/**
 * Someone caught on the site: dark parka with the hood up, gas mask, pack, a torch in the right hand.
 * About 1.8 m, facing -z, same moving parts as buildFigure. The player's colour is only on lamps and tape.
 */
export function buildOperative(color) {
  const g = new THREE.Group(), mat = (c, r = 0.9, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m, side: THREE.DoubleSide });
  const cloth = (c) => new THREE.MeshLambertMaterial({ color: c, map: clothTexture(), side: THREE.DoubleSide }); // no sheen: a torch would turn it to clay
  const coat = cloth(0x3b464a), pants = cloth(0x23292d), gear = cloth(0x14181a), metal = mat(0x23292d, 0.45, 0.6), glass = mat(0x0a1418, 0.05, 0.8);
  const deep = mat(new THREE.Color(color).multiplyScalar(0.45), 0.8);
  const suit = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.1, roughness: 0.5 });
  const lens = new THREE.MeshBasicMaterial({ color: 0xfff4dc });
  const add = (to, geo, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.rotation.set(rx, ry, rz);
    o.castShadow = true;
    to.add(o);
    return o;
  };
  /** Turned body: [radius, height] from the bottom up. */
  const lathe = (pts, n = 18) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), n);
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const torso = new THREE.Group();
  g.add(torso);
  // Parka: flared hem, waist, broad back, sloping shoulders.
  add(torso, lathe([[0.215, 0.76], [0.222, 0.8], [0.19, 1.0], [0.196, 1.08], [0.225, 1.28], [0.222, 1.38], [0.165, 1.47], [0.09, 1.53]]), coat).scale.z = 0.7;
  add(torso, new THREE.TorusGeometry(0.192, 0.018, 6, 24), gear, 0, 1.01, 0, Math.PI / 2).scale.y = 0.7;
  add(torso, box(0.012, 0.5, 0.01), gear, 0, 1.17, -0.158, 0.05);
  for (const s of [-1, 1]) {
    add(torso, box(0.034, 0.44, 0.014), gear, s * 0.105, 1.28, -0.142, 0.08, 0, s * -0.12); // straps
    add(torso, box(0.1, 0.1, 0.035), gear, s * 0.105, 1.07, -0.138, 0, s * -0.3); // pouches
  }
  add(torso, box(0.034, 0.05, 0.02), suit, -0.108, 1.33, -0.152);
  // Pack with a rolled mat and a lamp in the player's colour.
  add(torso, new THREE.CapsuleGeometry(0.115, 0.24, 6, 14), gear, 0, 1.24, 0.19).scale.set(1.25, 1, 0.75);
  add(torso, new THREE.CylinderGeometry(0.062, 0.062, 0.36, 14), pants, 0, 1.03, 0.2, 0, 0, Math.PI / 2);
  add(torso, box(0.15, 0.022, 0.02), suit, 0, 1.33, 0.278);
  // Hood around a masked face.
  add(torso, new THREE.SphereGeometry(0.152, 22, 16, Math.PI * 1.8, Math.PI * 1.4, 0, Math.PI * 0.86), coat, 0, 1.655, 0.012, 0.06).scale.set(0.95, 1.14, 1.08);
  add(torso, new THREE.TorusGeometry(0.117, 0.022, 8, 22), coat, 0, 1.655, -0.082, 0.08).scale.set(0.93, 1.16, 1);
  add(torso, new THREE.SphereGeometry(0.112, 18, 14), gear, 0, 1.645, -0.03).scale.set(0.92, 1.12, 0.95);
  for (const s of [-1, 1]) {
    add(torso, new THREE.CylinderGeometry(0.036, 0.036, 0.02, 16), glass, s * 0.045, 1.68, -0.133, Math.PI / 2 - 0.1, 0, s * -0.25);
    add(torso, new THREE.TorusGeometry(0.036, 0.006, 6, 16), metal, s * 0.045, 1.68, -0.143, -0.1, s * -0.25);
  }
  add(torso, new THREE.CylinderGeometry(0.034, 0.042, 0.07, 14), metal, 0, 1.6, -0.15, Math.PI / 2 + 0.35);
  add(torso, new THREE.CylinderGeometry(0.04, 0.04, 0.02, 14), gear, 0, 1.588, -0.185, Math.PI / 2 + 0.35);
  const limb = (x, y) => {
    const p = new THREE.Group();
    p.position.set(x, y, 0);
    g.add(p);
    return p;
  };
  const leg = (s) => {
    const p = limb(s * 0.098, 0.88);
    add(p, lathe([[0.062, -0.76], [0.066, -0.7], [0.068, -0.56], [0.06, -0.46], [0.072, -0.38], [0.092, -0.14], [0.1, 0.02], [0.07, 0.07]], 14), pants);
    add(p, new THREE.SphereGeometry(0.058, 12, 8), gear, 0, -0.42, -0.034).scale.set(1, 1.25, 0.7);
    add(p, lathe([[0.056, -0.8], [0.066, -0.76], [0.072, -0.62], [0.064, -0.61]], 14), gear);
    add(p, new THREE.CapsuleGeometry(0.05, 0.13, 5, 12), gear, 0, -0.815, -0.05, Math.PI / 2).scale.set(1.05, 1, 0.95);
    add(p, box(0.1, 0.022, 0.25), metal, 0, -0.862, -0.05).material = pants;
    return p;
  };
  const sleeve = [[0.05, -0.3], [0.056, -0.24], [0.064, -0.1], [0.074, 0], [0.05, 0.055]], fore = [[0.044, -0.26], [0.052, -0.22], [0.055, -0.06], [0.05, 0.02]];
  const arm = (s, bend) => {
    const p = limb(s * 0.205, 1.4), upper = new THREE.Group(), lower = new THREE.Group();
    upper.rotation.set(bend * 0.12, 0, s * 0.16);
    lower.position.y = -0.29;
    lower.rotation.x = bend;
    p.add(upper);
    upper.add(lower);
    add(upper, lathe(sleeve, 14), coat);
    add(upper, new THREE.CylinderGeometry(0.0675, 0.0665, 0.026, 14), suit, 0, -0.11, 0);
    add(lower, lathe(fore, 14), coat);
    add(lower, new THREE.CapsuleGeometry(0.036, 0.05, 4, 10), gear, 0, -0.31, 0);
    if (s > 0) {
      add(lower, new THREE.CylinderGeometry(0.02, 0.02, 0.18, 12), metal, 0, -0.33, -0.03);
      add(lower, new THREE.CylinderGeometry(0.036, 0.022, 0.06, 14), metal, 0, -0.44, -0.03, Math.PI);
      add(lower, new THREE.CylinderGeometry(0.031, 0.031, 0.006, 14), lens, 0, -0.472, -0.03);
    }
    return p;
  };
  add(torso, box(0.001, 0.001, 0.001), deep); // kept with the figure so that both colours fade together
  return { group: g, torso, suit, deep, legs: [leg(-1), leg(1)], arms: [arm(-1, 0.35), arm(1, 1.35)] };
}

/** Surveillance screen behind the plan: fine grid, faint contour lines, darker towards the edges. */
export function planTexture() {
  const W = 1920, H = 1080, [cv, c] = canvas(W, H);
  c.fillStyle = '#0a0f14';
  c.fillRect(0, 0, W, H);
  for (let x = 0; x <= W; x += 40) { c.fillStyle = x % 200 ? 'rgba(96,150,170,0.045)' : 'rgba(96,150,170,0.11)'; c.fillRect(x, 0, 1, H); }
  for (let y = 0; y <= H; y += 40) { c.fillStyle = (y + 60) % 200 ? 'rgba(96,150,170,0.045)' : 'rgba(96,150,170,0.11)'; c.fillRect(0, y, W, 1); }
  c.fillStyle = 'rgba(130,190,210,0.3)';
  for (let x = 0; x <= W; x += 200) for (let y = 140; y <= H; y += 200) { c.fillRect(x - 5, y, 11, 1); c.fillRect(x, y - 5, 1, 11); }
  const v = c.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.6);
  v.addColorStop(0, 'rgba(70,120,140,0.1)');
  v.addColorStop(1, 'rgba(0,0,0,0.6)');
  c.fillStyle = v;
  c.fillRect(0, 0, W, H);
  return texture(cv);
}

/** Glove and sleeve for the first-person view, reaching to (x, y, z) from the lower right (or left). */
export function buildHand(color, x, y, z, side = 1) {
  const g = new THREE.Group(), to = new THREE.Vector3(0.13 * side, -0.2, 0.36);
  const glove = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 12), new THREE.MeshStandardMaterial({ color: 0x24262b, roughness: 0.7 }));
  glove.name = 'glove';
  glove.scale.set(0.95, 1.05, 1.2);
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.055, to.length(), 16), new THREE.MeshStandardMaterial({ color, roughness: 0.75 }));
  sleeve.name = 'sleeve'; // takes the player's colour, see World.createPlayers
  sleeve.position.copy(to).multiplyScalar(0.55);
  sleeve.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), to.clone().normalize());
  g.add(glove, sleeve);
  g.position.set(x, y, z);
  return g;
}

function dotTexture(stops) {
  const [cv, c] = canvas(64, 64), g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [at, a] of stops) g.addColorStop(at, `rgba(255,255,255,${a})`);
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
}

export function flashTexture() {
  const [cv, c] = canvas(128, 128);
  c.translate(64, 64);
  for (let i = 0; i < 9; i++) {
    c.rotate((Math.PI * 2) / 9);
    c.fillStyle = 'rgba(255,190,90,0.8)';
    c.beginPath(); c.moveTo(-7, 0); c.lineTo(0, i % 2 ? 60 : 38); c.lineTo(7, 0); c.fill();
  }
  const g = c.createRadialGradient(0, 0, 0, 0, 0, 34);
  g.addColorStop(0, 'rgba(255,255,240,1)');
  g.addColorStop(1, 'rgba(255,200,110,0)');
  c.fillStyle = g;
  c.beginPath(); c.arc(0, 0, 34, 0, 7); c.fill();
  return texture(cv);
}

/** Fixed-size pool of fading points. `soft` = dust clouds, otherwise sparks. */
export class Particles {
  constructor(max, size, soft) {
    Object.assign(this, { max, n: 0, soft });
    this.p = new Float32Array(max * 3);
    this.c = new Float32Array(max * 4);
    this.v = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.full = new Float32Array(max);
    this.alpha = new Float32Array(max);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.c, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setDrawRange(0, 0);
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({
      size, map: dotTexture(soft ? [[0, 0.7], [0.5, 0.35], [1, 0]] : [[0, 1], [0.55, 1], [1, 0]]),
      vertexColors: true, transparent: true, depthWrite: false,
    }));
    this.points.frustumCulled = false;
    this.col = new THREE.Color();
  }

  add(x, y, z, vx, vy, vz, color, alpha, life) {
    const i = this.n < this.max ? this.n++ : Math.floor(Math.random() * this.max);
    this.col.set(color);
    this.p.set([x, y, z], i * 3);
    this.v.set([vx, vy, vz], i * 3);
    this.c.set([this.col.r, this.col.g, this.col.b, alpha], i * 4);
    this.life[i] = this.full[i] = life;
    this.alpha[i] = alpha;
  }

  update(dt) {
    const { p, v, c, life } = this, drag = Math.pow(this.soft ? 0.12 : 0.35, dt);
    for (let i = 0; i < this.n; i++) {
      life[i] -= dt;
      if (life[i] <= 0) { // move the last one here
        const j = --this.n;
        if (i !== j) {
          p.copyWithin(i * 3, j * 3, j * 3 + 3);
          v.copyWithin(i * 3, j * 3, j * 3 + 3);
          c.copyWithin(i * 4, j * 4, j * 4 + 4);
          life[i] = life[j]; this.full[i] = this.full[j]; this.alpha[i] = this.alpha[j];
          i--;
        }
        continue;
      }
      if (!this.soft) v[i * 3 + 1] -= 12 * dt;
      for (let k = 0; k < 3; k++) { v[i * 3 + k] *= drag; p[i * 3 + k] += v[i * 3 + k] * dt; }
      if (p[i * 3 + 1] < 0.04) { p[i * 3 + 1] = 0.04; v[i * 3 + 1] *= -0.35; }
      c[i * 4 + 3] = this.alpha[i] * Math.min(1, (life[i] / this.full[i]) * 1.6);
    }
    const g = this.points.geometry;
    g.setDrawRange(0, this.n);
    if (this.n) g.attributes.position.needsUpdate = g.attributes.color.needsUpdate = true;
  }

  clear() { this.n = 0; }
}
