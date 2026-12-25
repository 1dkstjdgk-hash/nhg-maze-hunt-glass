// Everything Three.js for NHG: Glass Flip — 2D overhead maze that transforms into a 3D dual-layer
// transparent glass arena (cyan floor glass <-> magenta ceiling glass) with 180-degree gravity flip!
import * as THREE from 'three';
import { CFG } from './config.js';
import { WEAPON_IDS } from './weapons.js';
import { SKILLS, SKILL_IDS, OBJ } from './skills.js';
import { tracedEdge, outline } from './shapes.js';
import { THEMES } from './themes.js';
import { yawFromTheta, thetaFromYaw } from './movement.js';
import { Scenery, themeTextures, tintSky } from './scenery.js';
import { wallTexture, floorTexture, floorShade, buildSky, buildFigure, buildHand, flashTexture, Particles } from './look.js';

const T = CFG.TILE;
const K = T / 2.4;
const D2R = Math.PI / 180;
export const CONE_RAYS = 61;

const PAL = {
  sky: 0xdcdedd,
  dusk: 0xead9c2,
  zenith: 0x6f9ab8,
  wallTop: 0x1b1d22,
  wallSide: 0xc6c1b5,
  floorGlass: 0x26d9f5,
  ceilGlass: 0xff45a3,
  ceilSlab: 0x14182b,
  cone: [1.0, 0.72, 0.0],
  hint: 0x0a6cff,
  red: 0xe4002b,
};

export { yawFromTheta, thetaFromYaw };
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const angLerp = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

function blendMap(mat, uniforms) {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.fragmentShader = s.fragmentShader
      .replace('#include <map_pars_fragment>', '#include <map_pars_fragment>\nuniform sampler2D map2;\nuniform float mixK;\nuniform vec3 gain;')
      .replace('#include <map_fragment>', 'diffuseColor *= mix(texture2D(map, vMapUv), vec4(texture2D(map2, vMapUv).rgb * gain, 1.0), mixK);');
  };
  return mat;
}

/** Procedural tempered-glass tile texture: transparent centre + glossy streak + crisp neon frame. */
function makeGlassTexture(fillRgba, edgeHex, glowRgba) {
  const S = 256, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d');
  c.clearRect(0, 0, S, S);
  // Subtle tinted glass fill
  c.fillStyle = fillRgba;
  c.fillRect(0, 0, S, S);
  // Diagonal glass reflection streaks
  const g = c.createLinearGradient(0, 0, S, S);
  g.addColorStop(0, 'rgba(255,255,255,0.0)');
  g.addColorStop(0.28, 'rgba(255,255,255,0.18)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.03)');
  g.addColorStop(0.62, 'rgba(255,255,255,0.13)');
  g.addColorStop(0.7, 'rgba(255,255,255,0.0)');
  c.fillStyle = g;
  c.fillRect(0, 0, S, S);
  // Subtle internal cross mullions for instant depth perception
  c.strokeStyle = glowRgba;
  c.lineWidth = 2;
  c.strokeRect(20, 20, S - 40, S - 40);
  // Crisp bright outer frame so glass edges are unmistakable
  c.strokeStyle = edgeHex;
  c.lineWidth = 14;
  c.strokeRect(7, 7, S - 14, S - 14);
  // Inner crisp white specular rim
  c.strokeStyle = 'rgba(255,255,255,0.75)';
  c.lineWidth = 3;
  c.strokeRect(15, 15, S - 30, S - 30);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Procedural neon footprint guide projected onto floor/ceiling so opposite-layer glass walls are instantly readable! */
function makeGuideTexture(edgeHex, fillRgba) {
  const S = 128, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d');
  c.clearRect(0, 0, S, S);
  c.fillStyle = fillRgba;
  c.fillRect(10, 10, S - 20, S - 20);
  // Diagonal target cross inside so you immediately know "Flip here = Glass Smash Turbo!"
  c.strokeStyle = fillRgba;
  c.lineWidth = 4;
  c.beginPath();
  c.moveTo(16, 16); c.lineTo(S - 16, S - 16);
  c.moveTo(S - 16, 16); c.lineTo(16, S - 16);
  c.stroke();
  c.strokeStyle = edgeHex;
  c.lineWidth = 8;
  c.strokeRect(8, 8, S - 16, S - 16);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Dark architectural grid texture for the ceiling slab so Floor vs Ceiling is instantly recognizable. */
function makeCeilingTexture(w, h) {
  const s = 32, cv = document.createElement('canvas');
  cv.width = w * s;
  cv.height = h * s;
  const c = cv.getContext('2d');
  c.fillStyle = '#171b30';
  c.fillRect(0, 0, cv.width, cv.height);
  c.strokeStyle = 'rgba(255, 77, 166, 0.24)';
  c.lineWidth = 2;
  for (let x = 0; x <= w; x++) { c.beginPath(); c.moveTo(x * s, 0); c.lineTo(x * s, cv.height); c.stroke(); }
  for (let y = 0; y <= h; y++) { c.beginPath(); c.moveTo(0, y * s); c.lineTo(cv.width, y * s); c.stroke(); }
  // Small glowing magenta nodes at intersections
  c.fillStyle = 'rgba(255, 110, 190, 0.45)';
  for (let y = 1; y < h; y += 2) for (let x = 1; x < w; x += 2) c.fillRect(x * s - 2, y * s - 2, 4, 4);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function wallGeometry(h = CFG.WALL_H) {
  const g = new THREE.BoxGeometry(T, h, T);
  g.translate(0, h / 2, 0);
  const pos = g.attributes.position, nor = g.attributes.normal;
  const col = new Float32Array(pos.count * 3);
  const top = new THREE.Color(0xffffff), side = new THREE.Color(PAL.wallSide);
  for (let i = 0; i < pos.count; i++) {
    const ny = nor.getY(i);
    const c = ny > 0.5 ? top : side;
    const k = ny > 0.5 ? 1 : ny < -0.5 ? 0.4 : 0.72 + 0.28 * (pos.getY(i) / h);
    col.set([c.r * k, c.g * k, c.b * k], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function glassBoxGeometry() {
  const g = new THREE.BoxGeometry(T * 0.985, CFG.WALL_H, T * 0.985);
  g.translate(0, CFG.WALL_H / 2, 0);
  return g;
}

function buildWeapon(id) {
  const g = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.45, metalness: 0.4 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xc9ced6, roughness: 0.3, metalness: 0.5 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x8a5a34, roughness: 0.8 });
  const red = new THREE.MeshBasicMaterial({ color: PAL.red });
  const add = (geo, mat, x, y, z, rx = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.x = rx;
    g.add(m);
    return m;
  };
  const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
  const tube = (r, l) => new THREE.CylinderGeometry(r, r, l, 12);
  if (id === 'gun') {
    add(box(0.05, 0.062, 0.28), dark, 0, 0, 0);
    add(tube(0.011, 0.09), dark, 0, 0.01, -0.175, Math.PI / 2);
    add(box(0.044, 0.11, 0.058), dark, 0, -0.072, 0.085, 0.28);
    add(box(0.012, 0.014, 0.012), red, 0, 0.037, -0.12);
  } else if (id === 'shotgun') {
    add(tube(0.018, 0.5), dark, -0.019, 0.012, -0.24, Math.PI / 2);
    add(tube(0.018, 0.5), dark, 0.019, 0.012, -0.24, Math.PI / 2);
    add(box(0.05, 0.045, 0.2), wood, 0, -0.022, -0.16);
    add(box(0.062, 0.075, 0.16), dark, 0, 0, 0.07);
    add(box(0.05, 0.085, 0.22), wood, 0, -0.045, 0.23, 0.25);
    add(box(0.012, 0.014, 0.012), red, 0, 0.038, -0.47);
  } else if (id === 'knife') {
    const s = new THREE.Shape([[0, -0.022], [0.2, -0.022], [0.3, 0.02], [0, 0.026]].map(([x, y]) => new THREE.Vector2(x, y)));
    const blade = add(new THREE.ExtrudeGeometry(s, { depth: 0.008, bevelEnabled: false }), steel, -0.004, 0, -0.03);
    blade.rotation.y = Math.PI / 2;
    add(box(0.03, 0.085, 0.018), dark, 0, 0, -0.022);
    add(box(0.028, 0.038, 0.13), wood, 0, 0, 0.05);
    add(box(0.032, 0.042, 0.016), red, 0, 0, 0.12);
  } else {
    add(tube(0.016, 0.46), wood, 0, 0, 0);
    const s = new THREE.Shape([[-0.03, -0.035], [0.06, -0.045], [0.15, -0.1], [0.17, 0], [0.15, 0.09], [0.06, 0.045], [-0.03, 0.035]].map(([x, y]) => new THREE.Vector2(x, y)));
    const head = add(new THREE.ExtrudeGeometry(s, { depth: 0.024, bevelEnabled: false }), steel, -0.012, 0.18, 0);
    head.rotation.y = Math.PI / 2;
    add(tube(0.019, 0.05), red, 0, -0.2, 0);
  }
  return g;
}

function buildIcon(kind) {
  const mat = new THREE.MeshStandardMaterial({ color: SKILLS[kind].color, emissive: SKILLS[kind].color, emissiveIntensity: 0.45, roughness: 0.4 });
  const g = new THREE.Group();
  const add = (geo, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
  if (kind === 'dash') {
    for (const x of [-0.2, 0.16]) add(new THREE.ConeGeometry(0.24, 0.3, 20), x).rotation.z = -Math.PI / 2;
  } else if (kind === 'smoke') {
    add(new THREE.SphereGeometry(0.22, 14, 10)); add(new THREE.SphereGeometry(0.17, 14, 10), 0.22, -0.06); add(new THREE.SphereGeometry(0.17, 14, 10), -0.22, -0.06);
  } else if (kind === 'trap') {
    add(new THREE.OctahedronGeometry(0.34)); add(new THREE.OctahedronGeometry(0.34)).rotation.set(0.8, 0.8, 0);
  } else add(new THREE.TorusGeometry(0.24, 0.08, 10, 24));
  return g;
}

const HOLD = {
  gun: { pos: [0.2, -0.16, -0.44], rot: [0, 0, 0], scale: 0.85, kick: 0.06, tilt: 0.3, decay: 7 },
  shotgun: { pos: [0.19, -0.18, -0.42], rot: [0, 0.03, 0], scale: 0.8, kick: 0.13, tilt: 0.35, decay: 3 },
  knife: { pos: [0.24, -0.17, -0.42], rot: [0.35, 0.25, 0], scale: 0.85, decay: 3.6 },
  axe: { pos: [0.27, -0.14, -0.5], rot: [-0.1, 0.2, 0], scale: 0.95, decay: 5 },
};

export class World {
  constructor(canvas) {
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true }));
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.autoClear = false;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(PAL.sky);
    this.scene.fog = new THREE.Fog(PAL.sky, 1e4, 2e4);
    this.camera = new THREE.PerspectiveCamera(12, 1, 0.1, 3000);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x8a8f96, 2.1);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.hemi, this.sun, this.sun.target);

    this.sky = buildSky(PAL.dusk, PAL.zenith);
    this.scene.add(this.sky);
    this.hunterLight = new THREE.PointLight(PAL.red, 0, 16, 1.3);
    this.flash = new THREE.PointLight(0xffd59a, 0, 16, 1.4);
    this.scene.add(this.hunterLight, this.flash);

    this.maze = new THREE.Group();
    this.fx = new THREE.Group();
    this.scene.add(this.maze, this.fx);

    this.wallGeo = wallGeometry(CFG.WALL_H);
    this.outerGeo = wallGeometry(CFG.ROOM_H);
    this.glassGeo = glassBoxGeometry();
    const g = new THREE.Color(PAL.wallSide);
    this.mixK = { value: 0 };
    this.wallMap2 = { value: null };
    this.floorMap2 = { value: null };
    const side = blendMap(new THREE.MeshLambertMaterial({ vertexColors: true, map: wallTexture() }), { map2: this.wallMap2, mixK: this.mixK, gain: { value: new THREE.Vector3(1 / g.r, 1 / g.g, 1 / g.b) } });
    const top = (this.topMat = new THREE.MeshLambertMaterial({ vertexColors: true, color: PAL.wallTop }));
    this.wallMat = [side, side, top, side, side, side];

    // Translucent tempered glass materials: Cyan for Floor, Magenta for Ceiling (extra crisp visibility!).
    this.floorGlassMat = new THREE.MeshBasicMaterial({
      map: makeGlassTexture('rgba(38, 217, 245, 0.30)', '#3ef2ff', 'rgba(150, 248, 255, 0.55)'),
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.ceilGlassMat = new THREE.MeshBasicMaterial({
      map: makeGlassTexture('rgba(255, 69, 163, 0.36)', '#ff5cb8', 'rgba(255, 165, 220, 0.60)'),
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    // Opposite-layer neon footprint guides projected on floor (magenta = ceiling glass above) & ceiling (cyan = floor glass below).
    this.guideGeo = new THREE.PlaneGeometry(T * 0.94, T * 0.94);
    this.guideGeo.rotateX(-Math.PI / 2);
    this.floorGuideMat = new THREE.MeshBasicMaterial({
      map: makeGuideTexture('#ff4da6', 'rgba(255, 69, 163, 0.16)'),
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.ceilGuideMat = new THREE.MeshBasicMaterial({
      map: makeGuideTexture('#32ecff', 'rgba(38, 217, 245, 0.16)'),
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.ringGeo = new THREE.RingGeometry(0.75, 1, 40);
    this.ringGeo.rotateX(-Math.PI / 2);
    this.rings = [];

    this.theme = THEMES.ruins;
    this.scenery = new Scenery();
    this.scene.add(this.scenery.group);

    this.dust = new Particles(700, 3.0, true);
    this.sparks = new Particles(900, 0.16, false);
    this.scene.add(this.dust.points, this.sparks.points);
    this.muzzleFx = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    this.muzzleFx.visible = false;
    this.scene.add(this.muzzleFx);

    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.shakeK = 0;
    this.bob = 0;
    this.bobK = 0;
    this.flipK = 0; // 0 = floor camera, 1 = ceiling camera (180 deg roll)
    this.tracerGeo = new THREE.BoxGeometry(0.038, 0.038, 1);
    this.pv = [];
    this.tracers = [];
    this.chunks = [];
    this.time = 0;
    this.recoilT = 0;
    this.hunterId = -1;
    this.dashK = 0;
    this.camMode = 'overhead';
    this.cam = { x: 0, y: 300, z: 0, pitch: -Math.PI / 2, yaw: 0, roll: 0, fov: 12 };
    this.box = { W: 1, H: 1, hw: 1, hh: 1 };
    this.initCone();
    this.initItem();
    this.initHint();
    this.initDebris();
    this.pvColor = 0xff7a00;
    this.initGun();
    this.initAxe();
    this.objs = new Map();
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  resize() {
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = this.gunCam.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.gunCam.updateProjectionMatrix();
  }

  /* ---------- building ---------- */

  buildMaze(g) {
    for (const o of [...this.maze.children]) {
      this.maze.remove(o);
      if (o.isInstancedMesh) o.dispose();
      else {
        o.geometry?.dispose();
        o.material?.map?.dispose();
        o.material?.aoMap?.dispose();
        if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
        else o.material?.dispose();
      }
    }
    this.gw = g.w;
    this.gh = g.h;
    const W = g.w * T, H = g.h * T;
    const edge = tracedEdge(g), line = outline(g, edge);
    const path = (pts) => pts.map(([x, y]) => new THREE.Vector2(x * T, -y * T));
    const shape = new THREE.Shape(path(line));
    const half = (k) => Math.max(...line.map((p) => Math.abs(p[k] * T - W / 2)));
    this.box = { W, H, hw: half(0), hh: half(1) };

    // Floor slab
    const floorGeo = new THREE.ShapeGeometry(shape), fp = floorGeo.attributes.position, uv = floorGeo.attributes.uv;
    for (let i = 0; i < fp.count; i++) uv.setXY(i, fp.getX(i) / W, 1 + fp.getY(i) / H);
    const floor = new THREE.Mesh(floorGeo, blendMap(new THREE.MeshLambertMaterial({ map: floorTexture(g.w, g.h), aoMap: floorShade(g) }), { map2: this.floorMap2, mixK: this.mixK, gain: { value: new THREE.Vector3(1, 1, 1) } }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.floor = floor;

    // Ceiling slab (dark indigo grid, visible in 3D phase)
    const ceilGeo = floorGeo.clone();
    const ceilMat = new THREE.MeshBasicMaterial({ map: makeCeilingTexture(g.w, g.h), transparent: true, opacity: 0, side: THREE.BackSide });
    const ceiling = new THREE.Mesh(ceilGeo, ceilMat);
    ceiling.rotation.x = -Math.PI / 2;
    ceiling.position.y = CFG.ROOM_H;
    ceiling.visible = false;
    this.ceiling = ceiling;

    // Outer solid rim (grows from WALL_H to ROOM_H during 3D transition)
    const ringShape = shape.clone();
    ringShape.holes.push(new THREE.Path(path(edge)));
    const rim = new THREE.Mesh(new THREE.ExtrudeGeometry(ringShape, { depth: CFG.WALL_H, bevelEnabled: false }), new THREE.MeshLambertMaterial({ color: PAL.wallTop }));
    this.rim = rim;
    this.rimMat = rim.material;
    this.scenery.clear();
    this.atmosK = -1;
    this.reach = Math.max(half(0), half(1));
    rim.rotation.x = -Math.PI / 2;
    rim.castShadow = true;

    // Separate opaque outer walls vs inner walls (inner walls become transparent glass in Phase 2!).
    let outerCount = 0, innerCount = 0;
    for (let i = 0; i < g.t.length; i++) {
      if (!g.t[i] || g.void[i]) continue;
      if (g.inner[i]) innerCount++;
      else outerCount++;
    }

    const outerWalls = new THREE.InstancedMesh(this.wallGeo, this.wallMat, Math.max(1, outerCount));
    outerWalls.count = outerCount;
    outerWalls.castShadow = outerWalls.receiveShadow = true;
    outerWalls.frustumCulled = false;

    const innerSolid = new THREE.InstancedMesh(this.wallGeo, this.wallMat, Math.max(1, innerCount));
    innerSolid.count = innerCount;
    innerSolid.castShadow = innerSolid.receiveShadow = true;
    innerSolid.frustumCulled = false;

    // Translucent glass instances for Phase 2 (floor = cyan, ceiling = magenta).
    // IMPORTANT: frustumCulled = false so dynamically lifted ceiling instances are NEVER culled!
    const floorGlass = new THREE.InstancedMesh(this.glassGeo, this.floorGlassMat, Math.max(1, innerCount));
    const ceilGlass = new THREE.InstancedMesh(this.glassGeo, this.ceilGlassMat, Math.max(1, innerCount));
    const floorGuides = new THREE.InstancedMesh(this.guideGeo, this.floorGuideMat, Math.max(1, innerCount));
    const ceilGuides = new THREE.InstancedMesh(this.guideGeo, this.ceilGuideMat, Math.max(1, innerCount));
    for (const mesh of [floorGlass, ceilGlass, floorGuides, ceilGuides]) {
      mesh.count = innerCount;
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
    }

    this.innerIdx = new Int32Array(g.w * g.h).fill(-1);
    const m = new THREE.Matrix4(), mGuideCeil = new THREE.Matrix4(), zero = new THREE.Matrix4().makeScale(0, 0, 0), tint = new THREE.Color();
    let ok = 0, ik = 0;
    for (let y = 0; y < g.h; y++) {
      for (let x = 0; x < g.w; x++) {
        const idx = y * g.w + x;
        if (!g.isWall(x, y) || g.void[idx]) continue;
        m.makeTranslation((x + 0.5) * T, 0, (y + 0.5) * T);
        if (g.inner[idx]) {
          innerSolid.setMatrixAt(ik, m);
          innerSolid.setColorAt(ik, tint.setScalar(0.9 + 0.1 * Math.random()));
          floorGlass.setMatrixAt(ik, m);
          ceilGlass.setMatrixAt(ik, zero);
          floorGuides.setMatrixAt(ik, zero);
          ceilGuides.setMatrixAt(ik, mGuideCeil.makeTranslation((x + 0.5) * T, CFG.ROOM_H - 0.04, (y + 0.5) * T));
          this.innerIdx[idx] = ik++;
        } else {
          outerWalls.setMatrixAt(ok, m);
          outerWalls.setColorAt(ok, tint.setScalar(0.88 + 0.1 * Math.random()));
          ok++;
        }
      }
    }
    for (const mesh of [outerWalls, innerSolid, floorGlass, ceilGlass, floorGuides, ceilGuides]) {
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.outerWalls = outerWalls;
    this.innerSolid = innerSolid;
    this.floorGlass = floorGlass;
    this.ceilGlass = ceilGlass;
    this.floorGuides = floorGuides;
    this.ceilGuides = ceilGuides;
    this.maze.add(floor, ceiling, outerWalls, innerSolid, floorGlass, ceilGlass, floorGuides, ceilGuides, rim);

    const R = Math.max(...line.map(([x, y]) => Math.hypot(x * T - W / 2, y * T - H / 2))) + 6;
    this.sun.position.set(W / 2 - 28 * K, 75 * K, H / 2 + 40 * K);
    this.sun.target.position.set(W / 2, 0, H / 2);
    Object.assign(this.sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 240 * K });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.lift = null;
    this.chunks = [];
    this.debris.count = 0;
  }

  createPlayers(players) {
    for (const v of this.pv) this.scene.remove(v.root);
    const mine = players.find((p) => p.human);
    if (mine) this.gunScene.traverse((m) => { if (m.name === 'sleeve') m.material.color.set(mine.color); });
    for (const p of players) {
      const root = new THREE.Group(), pivot = new THREE.Group();
      root.add(pivot);
      const fig = buildFigure(p.color);
      const hand = new THREE.Group();
      hand.position.set(0.33, 1.24, -0.6);
      hand.scale.setScalar(1.8);
      const arms = {};
      for (const id of WEAPON_IDS) {
        arms[id] = buildWeapon(id);
        arms[id].visible = false;
        hand.add(arms[id]);
      }
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.06, 8, 28), new THREE.MeshBasicMaterial({ color: PAL.red }));
      halo.rotation.x = Math.PI / 2;
      halo.position.y = 2.12;
      halo.visible = false;
      const bubble = new THREE.Mesh(new THREE.SphereGeometry(1.15, 24, 16), new THREE.MeshBasicMaterial({ color: SKILLS.shield.color, transparent: true, opacity: 0.32, depthWrite: false }));
      bubble.position.y = 0.95;
      bubble.visible = false;
      pivot.add(fig.group, hand, halo, bubble);

      const marker = new THREE.Group();
      const flat = (geo, color) => {
        const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false }));
        mesh.rotation.x = -Math.PI / 2;
        marker.add(mesh);
        return mesh;
      };
      flat(new THREE.CircleGeometry(0.95 * K, 32), p.color);
      flat(new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(0, 1.9 * K), new THREE.Vector2(0.62 * K, 0.98 * K), new THREE.Vector2(-0.62 * K, 0.98 * K)])), p.color);
      if (p.human) flat(new THREE.RingGeometry(1.0 * K, 1.25 * K, 40), 0x15171b);
      const hring = flat(new THREE.RingGeometry(1.32 * K, 1.62 * K, 40), PAL.red);
      hring.visible = false;
      marker.position.y = 0.05;
      root.add(marker);
      this.scene.add(root);
      this.pv[p.id] = {
        root, pivot, fig, mats: [fig.suit, fig.deep].map((m) => ({ m, base: m.color.clone() })), color: p.color, x: null, z: 0, walk: 0, walkK: 0, flipK: 0, hand, arms, swing: 0, bubble, halo, marker, hring,
        markerMats: marker.children.map((c) => c.material), fall: 0, dead: false,
      };
    }
  }

  initCone() {
    const n = CONE_RAYS, geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((n + 1) * 3), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array((n + 1) * 4), 4));
    const idx = [];
    for (let i = 1; i < n; i++) idx.push(0, i, i + 1);
    geo.setIndex(idx);
    this.cone = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.cone.frustumCulled = false;
    this.cone.visible = false;
    this.scene.add(this.cone);
  }

  initItem() {
    const g = new THREE.Group();
    this.gem = new THREE.Group();
    this.itemModels = {};
    for (const id of WEAPON_IDS) {
      const m = (this.itemModels[id] = buildWeapon(id));
      m.scale.setScalar((2.5 * K) / { gun: 0.38, shotgun: 0.84, knife: 0.42, axe: 0.46 }[id]);
      m.rotation.z = Math.PI / 2;
      this.gem.add(m);
    }
    this.gem.position.y = 1.2 * K;
    const disc = (geo, color, opacity, y) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
      m.rotation.x = -Math.PI / 2;
      m.position.y = y;
      return m;
    };
    this.itemRing = disc(new THREE.RingGeometry(1.42 * K, 1.68 * K, 48), PAL.red, 1, 0.09);
    g.add(this.gem, disc(new THREE.CircleGeometry(1.42 * K, 48), 0xffffff, 0.92, 0.08), this.itemRing);
    g.visible = false;
    this.item = g;
    this.scene.add(g);
  }

  initHint() {
    const g = new THREE.Group();
    const mat = (o) => new THREE.MeshBasicMaterial({ color: PAL.hint, transparent: true, opacity: o, depthWrite: false, side: THREE.DoubleSide });
    this.hintRing = new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 72), mat(0.9));
    const fill = new THREE.Mesh(new THREE.CircleGeometry(0.94, 72), mat(0.1));
    for (const m of [this.hintRing, fill]) {
      m.rotation.x = -Math.PI / 2;
      g.add(m);
    }
    g.visible = false;
    this.hint = g;
    this.scene.add(g);
  }

  initDebris() {
    this.debrisMax = 2400;
    this.debris = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.78 }),
      this.debrisMax,
    );
    this.debris.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.debris.frustumCulled = false;
    this.debris.setColorAt(0, new THREE.Color(1, 1, 1));
    this.debris.count = 0;
    this.scene.add(this.debris);
  }

  initGun() {
    this.gunScene = new THREE.Scene();
    this.gunCam = new THREE.PerspectiveCamera(70, 1, 0.01, 10);
    const key = new THREE.DirectionalLight(0xffffff, 1.8);
    key.position.set(1, 2, 1.5);
    this.gunScene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f96, 2.0), key);
    this.gun = new THREE.Group();
    this.gun.visible = false;
    this.views = {};
    for (const id of WEAPON_IDS) {
      this.views[id] = buildWeapon(id);
      this.views[id].scale.setScalar(HOLD[id].scale);
      const grips = { gun: [[0, -0.085, 0.09, 1]], shotgun: [[0, -0.05, 0.13, 1], [0, -0.05, -0.17, -1]], knife: [[0, 0, 0.055, 1]], axe: [[0, -0.12, 0, 1]] }[id];
      for (const [x, y, z, side] of grips) this.views[id].add(buildHand(this.pvColor, x, y, z, side));
      this.gun.add(this.views[id]);
    }
    this.held = new THREE.Group();
    this.heldIcons = {};
    for (const id of SKILL_IDS) {
      const m = (this.heldIcons[id] = buildIcon(id));
      m.scale.setScalar(0.13);
      m.position.y = 0.1;
      this.held.add(m);
    }
    this.held.add(buildHand(this.pvColor, 0, 0, 0));
    this.held.visible = false;
    this.heldK = 0;
    this.gunScene.add(this.held);
    this.gunScene.add(this.gun);
    this.weaponId = 'gun';
  }

  initAxe() {
    this.axe = new THREE.Group();
    this.axeModel = buildWeapon('axe');
    this.axeModel.scale.setScalar(2);
    this.axeBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.12, CFG.ROOM_H, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: PAL.red, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide, fog: false }),
    );
    this.axeBeam.position.y = CFG.ROOM_H / 2;
    this.axe.add(this.axeModel, this.axeBeam);
    this.axe.visible = false;
    this.scene.add(this.axe);
  }

  /* ---------- 2-layer skill orbs, portals, smoke, traps ---------- */

  buildObject(type, o) {
    const node = new THREE.Group();
    const glow = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
    const disc = (geo, mat, y) => { const m = new THREE.Mesh(geo, mat); m.rotation.x = -Math.PI / 2; m.position.y = y; node.add(m); return m; };
    let update = () => {};
    if (type === 'orbs') {
      const color = SKILLS[o.kind].color, icon = buildIcon(o.kind);
      const shell = new THREE.Mesh(new THREE.SphereGeometry(0.62, 20, 14), glow(color, 0.22));
      const body = new THREE.Group();
      body.add(icon, shell);
      node.add(body);
      disc(new THREE.RingGeometry(0.75, 0.95, 36), glow(color, 0.8), 0.05);
      update = (dt) => { icon.rotation.y += dt * 2; body.position.y = 1.15 + Math.sin(this.time * 2.5 + o.x) * 0.1; };
    } else if (type === 'portals') {
      const pColor = o.grav === -1 ? PAL.ceilGlass : OBJ.PORTAL_COLOR;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.12, 12, 40), new THREE.MeshBasicMaterial({ color: pColor }));
      const film = new THREE.Mesh(new THREE.CircleGeometry(1.1, 36), glow(pColor, 0.35));
      const gate = new THREE.Group();
      gate.add(ring, film);
      gate.position.y = 1.35;
      node.add(gate);
      disc(new THREE.CircleGeometry(1.3, 36), glow(pColor, 0.35), 0.05);
      update = (dt) => {
        const shut = this.portalsShut;
        ring.material.color.set(shut ? 0x8a8d93 : pColor);
        film.visible = !shut;
        if (!shut) gate.rotation.y += dt * 1.1;
        film.material.opacity = 0.3 + 0.12 * Math.sin(this.time * 4);
      };
    } else if (type === 'smoke') {
      const puffs = [], R = o.r * T;
      for (let i = 0; i < 16; i++) {
        const a = i * 2.4, d = R * 0.72 * Math.sqrt(i / 16), s = R * (0.34 + 0.12 * ((i * 7) % 5) / 5);
        const m = new THREE.Mesh(new THREE.SphereGeometry(s, 14, 10), new THREE.MeshLambertMaterial({ color: i % 2 ? 0xb9bcc0 : 0xa9adb2, transparent: true, side: THREE.DoubleSide }));
        m.position.set(Math.cos(a) * d, 0.7 + ((i * 5) % 7) * 0.3, Math.sin(a) * d);
        node.add(m);
        puffs.push(m);
      }
      update = (dt) => {
        node.scale.setScalar(Math.min(1, 0.3 + (SKILLS.smoke.time - o.t) * 3));
        if (o.grav === -1) node.scale.y *= -1;
        for (const m of puffs) m.material.opacity = 0.96 * Math.min(1, o.t);
        node.rotation.y += dt * 0.15;
      };
    } else {
      const R = o.r;
      disc(new THREE.RingGeometry(R * 0.8, R, 36), glow(SKILLS.trap.color, 0.7), 0.05);
      const spike = new THREE.ConeGeometry(0.09, 0.4, 6), mat = new THREE.MeshStandardMaterial({ color: SKILLS.trap.color, roughness: 0.4 });
      for (let i = 0; i < 9; i++) {
        const m = new THREE.Mesh(spike, mat), a = (i * Math.PI * 2) / 8, r = i === 8 ? 0 : R * 0.45;
        m.position.set(Math.cos(a) * r, 0.2, Math.sin(a) * r);
        node.add(m);
      }
    }
    const isCeil = o.grav === -1;
    node.position.set(o.x * T, isCeil ? CFG.ROOM_H : 0, o.y * T);
    if (isCeil && type !== 'smoke') node.rotation.z = Math.PI;
    this.scene.add(node);
    return { node, update };
  }

  dropObject(key) {
    const v = this.objs.get(key);
    this.scene.remove(v.node);
    v.node.traverse((m) => { m.geometry?.dispose(); m.material?.dispose(); });
    this.objs.delete(key);
  }

  drawObjects(objects, dt) {
    const live = new Set();
    const show = (type, list) => {
      for (const o of list) {
        live.add(o);
        if (!this.objs.has(o)) this.objs.set(o, this.buildObject(type, o));
        this.objs.get(o).update(dt);
      }
    };
    this.portalsShut = objects.portalCD > 0;
    show('orbs', objects.orbs);
    show('portals', objects.portals);
    show('smoke', objects.smokes);
    show('traps', objects.traps);
    for (const key of [...this.objs.keys()]) if (!live.has(key)) this.dropObject(key);
  }

  drawAxe(axe, dt) {
    this.axe.visible = !!axe && axe.state !== 'hand';
    if (!this.axe.visible) return;
    const fly = axe.state === 'fly';
    this.axe.position.set(axe.x * T, 0, axe.y * T);
    this.axeBeam.visible = !fly;
    this.axeModel.position.y = fly ? axe.h : (axe.grav === -1 ? CFG.ROOM_H - 0.42 : 0.42);
    this.axeModel.rotation.order = 'YXZ';
    this.axeModel.rotation.y = yawFromTheta(axe.theta);
    if (fly) this.axeModel.rotation.x -= dt * 22;
    else this.axeModel.rotation.x = axe.grav === -1 ? 0.54 : -2.6;
  }

  /* ---------- round state ---------- */

  resetRound() {
    for (const v of this.pv) {
      v.dead = false;
      v.fall = 0;
      v.flipK = 0;
      v.pivot.rotation.set(0, 0, 0);
      v.pivot.visible = true;
      for (const { m, base } of v.mats) m.color.copy(base);
      v.x = null;
      v.halo.visible = v.hring.visible = false;
      v.swing = 0;
      for (const a of Object.values(v.arms)) a.visible = false;
    }
    for (const t of this.tracers) {
      this.fx.remove(t.mesh);
      t.mesh.material.dispose();
    }
    this.tracers = [];
    for (const r of this.rings) {
      this.fx.remove(r.mesh);
      r.mesh.material.dispose();
    }
    this.rings = [];
    this.dust.clear();
    this.sparks.clear();
    this.hx = this.hy = undefined;
    this.hunterId = -1;
    this.flipK = 0;
    this.axe.visible = false;
    this.item.visible = this.cone.visible = this.hint.visible = false;
    this.camMode = 'overhead';
    this.atmosK = -1;
    this.markerA = -1;
  }

  placeItem(x, y, weaponId) {
    this.item.position.set((x + 0.5) * T, 0, (y + 0.5) * T);
    for (const id of WEAPON_IDS) this.itemModels[id].visible = id === weaponId;
  }
  setItemVisible(on) { this.item.visible = on; }
  hideCone() { this.cone.visible = false; }
  hideHint() { this.hint.visible = false; }

  showHint(x, y, r) {
    this.hint.position.set(x * T, CFG.WALL_H + 0.06, y * T);
    this.hint.scale.set(r * T, 1, r * T);
    this.hint.visible = true;
  }

  setHunter(id, weaponId) {
    this.hunterId = id;
    this.weaponId = weaponId;
    for (const k of WEAPON_IDS) this.views[k].visible = k === weaponId;
    this.recoilT = 0;
    const v = this.pv[id];
    v.arms[weaponId].visible = v.halo.visible = v.hring.visible = true;
  }

  killPlayer(id, grav = 1) {
    const v = this.pv[id];
    v.dead = true;
    for (const { m, base } of v.mats) m.color.copy(base).multiplyScalar(0.35);
    const { x, z } = v.root.position;
    const y = grav === -1 ? CFG.ROOM_H - 1.2 : 1.2;
    this.burst(x, y, z, 34, v.color, 7);
    this.burst(x, y, z, 10, 0xffffff, 5);
  }

  updateCone(px, py, pts, range) {
    const pa = this.cone.geometry.attributes.position, ca = this.cone.geometry.attributes.color;
    const P = pa.array, C = ca.array, [r, g, b] = PAL.cone;
    P[0] = px * T; P[1] = 0.07; P[2] = py * T;
    C.set([r, g, b, 0.62], 0);
    for (let i = 0; i < CONE_RAYS; i++) {
      const x = pts[i * 2], y = pts[i * 2 + 1], j = i + 1;
      P[j * 3] = x * T; P[j * 3 + 1] = 0.07; P[j * 3 + 2] = y * T;
      const f = 1 - Math.min(1, Math.hypot(x - px, y - py) / range);
      C.set([r, g, b, 0.16 + 0.34 * f], j * 4);
    }
    pa.needsUpdate = ca.needsUpdate = true;
    this.cone.visible = true;
  }

  setMarkerAlpha(a) {
    if (this.markerA === a) return;
    this.markerA = a;
    for (const v of this.pv) {
      v.marker.visible = a > 0.01;
      for (const m of v.markerMats) m.opacity = a;
    }
  }

  /** k = 0: crisp 2D plan view; k = 1: 3D dual-layer translucent glass arena. */
  setAtmos(k) {
    if (this.atmosK === k) return;
    this.atmosK = k;
    const f = this.scene.fog;
    if (k <= 0) { f.near = 1e4; f.far = 2e4; } else { f.near = lerp(300, 12, k); f.far = lerp(500, 95, k); }
    const th = this.theme, mix = (c, a, b) => c.set(a).lerp((this._c1 ??= new THREE.Color()).set(b), k);
    mix(f.color, PAL.sky, th.dusk);
    if (k > 0) f.far = lerp(500, th.fog, k);
    this.mixK.value = k;
    mix(this.topMat.color, PAL.wallTop, th.top);
    if (this.rimMat) mix(this.rimMat.color, PAL.wallTop, th.top);
    // Stretch outer boundary walls & rim to full ROOM_H as we enter 3D!
    const wallScaleY = lerp(1, CFG.ROOM_H / CFG.WALL_H, k);
    if (this.outerWalls) this.outerWalls.scale.y = wallScaleY;
    if (this.rim) this.rim.scale.z = wallScaleY;
    // Fade opaque inner walls out and bring in cyan/magenta tempered glass + guides + dark ceiling slab!
    const inGlass = k > 0.2;
    if (this.innerSolid) this.innerSolid.visible = !inGlass;
    if (this.floorGlass) {
      this.floorGlass.visible = inGlass;
      this.floorGlassMat.opacity = clamp((k - 0.15) * 1.25, 0, 0.96);
    }
    if (this.ceilGlass) {
      this.ceilGlass.visible = inGlass;
      this.ceilGlassMat.opacity = clamp((k - 0.15) * 1.25, 0, 0.96);
    }
    if (this.floorGuides) {
      this.floorGuides.visible = inGlass;
      this.floorGuideMat.opacity = clamp((k - 0.25) * 1.2, 0, 0.85);
    }
    if (this.ceilGuides) {
      this.ceilGuides.visible = inGlass;
      this.ceilGuideMat.opacity = clamp((k - 0.25) * 1.2, 0, 0.85);
    }
    if (this.ceiling) {
      this.ceiling.visible = k > 0.3;
      this.ceiling.material.opacity = clamp((k - 0.3) * 1.6, 0, 0.96);
    }
    this.scenery.show(k);
    this.scene.background.copy(f.color);
    this.sky.visible = k > 0.02;
    this.sky.material.opacity = k;
    mix(this.hemi.color, 0xffffff, th.hemi[0]);
    mix(this.hemi.groundColor, 0x8a8f96, th.hemi[1]);
    mix(this.sun.color, 0xffffff, th.sun[0]);
    this.hemi.intensity = lerp(2.1, th.hemi[2] * 1.1, k);
    this.sun.intensity = lerp(2.3, th.sun[1], k);
    this.setMarkerAlpha(clamp(1 - k * 1.6, 0, 1));
  }

  /* ---------- camera ---------- */

  overheadState() {
    const { W, H, hw, hh } = this.box, fov = 12;
    const half = Math.max(hh + 2.6 * T, (hw + 1.25 * T) / this.camera.aspect) * 1.04;
    return { x: W / 2, y: half / Math.tan((fov / 2) * D2R), z: H / 2 - T, pitch: -Math.PI / 2, yaw: 0, roll: 0, fov };
  }

  menuState() {
    const { W, H } = this.box, a = 0.5 + this.time * 0.045, R = 88, Y = 92;
    return { x: W / 2 + Math.sin(a) * R, y: Y, z: H / 2 + Math.cos(a) * R, pitch: -Math.atan2(Y, R), yaw: a, roll: 0, fov: 42 };
  }

  shake(k) { if (!this.calm) this.shakeK = Math.min(1, Math.max(this.shakeK, k)); }

  applyCamera() {
    const c = this.cam, cam = this.camera;
    cam.position.set(c.x, c.y, c.z);
    const sh = this.shakeK ** 2 * 0.05, t = this.time * 47;
    cam.rotation.set(c.pitch + sh * Math.sin(t), c.yaw + sh * Math.sin(t * 1.31 + 2), (c.roll || 0) + sh * 0.8 * Math.sin(t * 0.83 + 4));
    const menu = this.camMode === 'menu', off = menu && innerWidth > 900 ? Math.min(600, innerWidth * 0.5) / 2 : 0;
    if (off !== this.viewOff || (off && this.viewW !== innerWidth + innerHeight * 1e-4)) {
      this.viewOff = off;
      this.viewW = innerWidth + innerHeight * 1e-4;
      if (off) cam.setViewOffset(innerWidth, innerHeight, -off, 0, innerWidth, innerHeight);
      else cam.clearViewOffset();
    }
    const near = this.camMode === 'fps' || this.camMode === 'spec' ? 0.08 : Math.max(0.05, (c.y - CFG.ROOM_H - 2) * (menu ? 0.4 : 0.8));
    const far = Math.max(300, c.y * 1.7 + 150);
    if (cam.fov !== c.fov || cam.near !== near || cam.far !== far) {
      cam.fov = c.fov;
      cam.near = near;
      cam.far = far;
      cam.updateProjectionMatrix();
    }
  }

  startSwoop(px, py, theta) {
    this.swoop = { from: { ...this.cam }, px: px * T, pz: py * T, yaw: yawFromTheta(theta) };
    this.camMode = 'swoop';
  }

  updateSwoop(u) {
    const { from: a, px, pz, yaw } = this.swoop, SPLIT = 0.42, H1 = 28, F1 = 58;
    if (u < SPLIT) {
      const s = ease(u / SPLIT);
      const h = Math.exp(lerp(Math.log(a.y), Math.log(H1), s));
      const S0 = a.y * Math.tan((a.fov / 2) * D2R), S1 = H1 * Math.tan((F1 / 2) * D2R);
      const S = Math.exp(lerp(Math.log(S0), Math.log(S1), s));
      this.cam = { x: lerp(a.x, px, s), y: h, z: lerp(a.z, pz, s), pitch: -Math.PI / 2, yaw: angLerp(a.yaw, yaw, s), roll: 0, fov: (2 * Math.atan(S / h)) / D2R };
      this.setAtmos(0);
    } else {
      const s = ease((u - SPLIT) / (1 - SPLIT));
      const back = Math.sin(Math.PI * s) * 5;
      this.cam = {
        x: px + Math.sin(yaw) * back, y: lerp(H1, CFG.EYE_H, s), z: pz + Math.cos(yaw) * back,
        pitch: lerp(-Math.PI / 2, 0, s ** 1.3), yaw, roll: 0, fov: lerp(F1, 75, s),
      };
      this.setAtmos(s);
    }
  }

  tweenTo(target, dur, kFrom, kTo, after) {
    this.tween = { from: { ...this.cam }, to: target, t: 0, dur, kFrom, kTo, after };
    this.camMode = 'tween';
  }

  /* ---------- effects: ceiling lift & live glass shatter ---------- */

  /** Lifts `list` inner walls from floor up to ceiling (magenta glass), leaving remaining inner walls on floor (cyan glass). */
  startCollapse(list, cx, cy, gridFloor, themeId, rng, plan) {
    this.theme = THEMES[themeId];
    const tex = themeTextures(themeId);
    this.wallMap2.value = tex.wall;
    this.floorMap2.value = tex.floor;
    tintSky(this.sky, this.theme);
    this.scenery.clear(); // clean glass arena without opaque floating props on shatterable walls
    this.atmosK = -1;
    this.debrisGridFloor = gridFloor;
    this.shake(0.85);
    this.floor.material.aoMap.dispose();
    this.floor.material.aoMap = floorShade(gridFloor);

    const zero = new THREE.Matrix4().makeScale(0, 0, 0), gm = new THREE.Matrix4();
    const liftedSet = new Set(list.map((w) => w.y * this.gw + w.x));
    for (const w of list) {
      const ik = this.innerIdx[w.y * this.gw + w.x];
      if (ik < 0) continue;
      this.floorGlass.setMatrixAt(ik, zero);
      this.ceilGuides.setMatrixAt(ik, zero); // no floor glass here -> no cyan guide on ceiling
      this.floorGuides.setMatrixAt(ik, gm.makeTranslation((w.x + 0.5) * T, 0.04, (w.y + 0.5) * T)); // magenta guide on floor!
    }
    this.floorGlass.instanceMatrix.needsUpdate = true;
    this.ceilGuides.instanceMatrix.needsUpdate = true;
    this.floorGuides.instanceMatrix.needsUpdate = true;

    this.lift = {
      t: 0,
      items: list.map((w) => ({
        x: w.x, y: w.y,
        ik: this.innerIdx[w.y * this.gw + w.x],
        at: 0.04 + w.d * 0.022,
        done: false,
      })),
    };
  }

  /** Immediately snap all lifting ceiling glass walls to their final height when Phase 2 begins. */
  finishLift() {
    if (!this.lift) return;
    const m = new THREE.Matrix4(), zero = new THREE.Matrix4().makeScale(0, 0, 0);
    const targetY = CFG.ROOM_H - CFG.WALL_H;
    for (const w of this.lift.items) {
      if (w.ik < 0) continue;
      this.ceilGlass.setMatrixAt(w.ik, m.makeTranslation((w.x + 0.5) * T, targetY, (w.y + 0.5) * T));
      this.innerSolid.setMatrixAt(w.ik, zero);
      w.done = true;
    }
    this.ceilGlass.instanceMatrix.needsUpdate = true;
    this.innerSolid.instanceMatrix.needsUpdate = true;
    this.lift = null;
  }

  updateLift(dt) {
    const l = this.lift;
    if (!l) return;
    l.t += dt;
    const m = new THREE.Matrix4(), zero = new THREE.Matrix4().makeScale(0, 0, 0);
    const targetY = CFG.ROOM_H - CFG.WALL_H;
    let changedCeil = false, changedSolid = false, left = 0;
    for (const w of l.items) {
      if (w.done || w.ik < 0) continue;
      if (l.t < w.at) { left++; continue; }
      const u = clamp((l.t - w.at) / 0.45, 0, 1);
      const y = ease(u) * targetY;
      this.ceilGlass.setMatrixAt(w.ik, m.makeTranslation((w.x + 0.5) * T, y, (w.y + 0.5) * T));
      changedCeil = true;
      if (u >= 0.1) {
        this.innerSolid.setMatrixAt(w.ik, zero);
        changedSolid = true;
      }
      if (u >= 1) w.done = true;
      else left++;
    }
    if (changedCeil) this.ceilGlass.instanceMatrix.needsUpdate = true;
    if (changedSolid) this.innerSolid.instanceMatrix.needsUpdate = true;
    if (!left) this.lift = null;
  }

  /** Shatter a single inner glass tile on layer (1 = floor cyan, -1 = ceiling magenta) + clear its guide! */
  shatterWall(layer, tx, ty) {
    const ik = this.innerIdx[ty * this.gw + tx];
    if (ik < 0) return;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    const mesh = layer === -1 ? this.ceilGlass : this.floorGlass;
    const guide = layer === -1 ? this.floorGuides : this.ceilGuides;
    mesh.setMatrixAt(ik, zero);
    mesh.instanceMatrix.needsUpdate = true;
    if (guide) {
      guide.setMatrixAt(ik, zero);
      guide.instanceMatrix.needsUpdate = true;
    }

    const cx = (tx + 0.5) * T, cz = (ty + 0.5) * T;
    const baseY = layer === -1 ? CFG.ROOM_H - CFG.WALL_H : 0;
    const colHex = layer === -1 ? PAL.ceilGlass : PAL.floorGlass;
    const col = new THREE.Color(colHex);
    const white = new THREE.Color(0xffffff);

    // Burst glittering glass sparks
    this.burst(cx, baseY + CFG.WALL_H * 0.5, cz, 26, colHex, 8.5);
    this.burst(cx, baseY + CFG.WALL_H * 0.5, cz, 12, 0xffffff, 7);

    // Spawn 18 tumbling thin glass shard plates pulled by layer gravity!
    const shardCol = new THREE.Color();
    for (let i = 0; i < 18; i++) {
      if (this.chunks.length >= this.debrisMax) {
        this.chunks.shift();
      }
      const s = new THREE.Vector3(0.22 + Math.random() * 0.55, 0.22 + Math.random() * 0.55, 0.05 + Math.random() * 0.08);
      const p = new THREE.Vector3(cx + (Math.random() - 0.5) * T * 0.85, baseY + (0.1 + Math.random() * 0.8) * CFG.WALL_H, cz + (Math.random() - 0.5) * T * 0.85);
      const ang = Math.random() * Math.PI * 2, spd = 2.5 + Math.random() * 6.5;
      const v = new THREE.Vector3(Math.cos(ang) * spd, (1.5 + Math.random() * 3.5) * layer, Math.sin(ang) * spd);
      const r = new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      const av = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(14);
      shardCol.copy(col).lerp(white, 0.2 + Math.random() * 0.45);
      const idx = this.chunks.length;
      this.debris.setColorAt(idx, shardCol);
      this.chunks.push({ p, v, r, av, s, grav: layer, rest: false });
    }
    this.debris.count = this.chunks.length;
    if (this.debris.instanceColor) this.debris.instanceColor.needsUpdate = true;
  }

  burst(x, y, z, n, color, speed) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, u = Math.random() * 1.6 - 0.5, k = speed * (0.3 + Math.random() * 0.7);
      this.sparks.add(x, y, z, Math.cos(a) * k, u * k, Math.sin(a) * k, color, 1, 0.35 + Math.random() * 0.6);
    }
  }

  puff(x, y, z, n, spread, alpha, life, color = 0xb3a895) {
    const r = () => (Math.random() - 0.5) * spread;
    for (let i = 0; i < n; i++) this.dust.add(x + r(), Math.max(0.3, y + r() * 0.6), z + r(), r() * 1.6, 0.3 + Math.random(), r() * 1.6, color, alpha, life * (0.6 + Math.random() * 0.6));
  }

  shotFx(a, ends, size) {
    this.muzzleFx.position.copy(a);
    this.muzzleFx.material.rotation = Math.random() * 6.3;
    this.muzzleFx.scale.setScalar(size);
    this.muzzleT = 0.06;
    for (const e of ends) {
      const d = Math.hypot(e.x * T - a.x, e.y * T - a.z) || 1, bx = (a.x - e.x * T) / d, bz = (a.z - e.y * T) / d;
      this.burst(e.x * T + bx * 0.1, e.h, e.y * T + bz * 0.1, ends.length > 1 ? 3 : 9, 0xffb45a, 4);
    }
  }

  updateDebris(dt) {
    if (!this.chunks.length) return;
    const m = (this._m ??= new THREE.Matrix4()), q = (this._q ??= new THREE.Quaternion());
    let moved = false;
    for (let i = 0; i < this.chunks.length; i++) {
      const c = this.chunks[i];
      if (c.rest) continue;
      moved = true;
      c.v.y -= 24 * (c.grav || 1) * dt;
      c.p.addScaledVector(c.v, dt);
      c.r.x += c.av.x * dt;
      c.r.y += c.av.y * dt;
      c.r.z += c.av.z * dt;
      const lo = T + 0.2, hiX = (this.gw - 1) * T - 0.2, hiZ = (this.gh - 1) * T - 0.2;
      if (c.p.x < lo || c.p.x > hiX) { c.p.x = clamp(c.p.x, lo, hiX); c.v.x *= -0.3; }
      if (c.p.z < lo || c.p.z > hiZ) { c.p.z = clamp(c.p.z, lo, hiZ); c.v.z *= -0.3; }
      if (c.grav === -1) {
        const ceilY = CFG.ROOM_H - 0.06;
        if (c.p.y > ceilY) {
          c.p.y = ceilY;
          c.v.y *= -0.25;
          c.v.x *= 0.5; c.v.z *= 0.5; c.av.multiplyScalar(0.5);
          if (Math.abs(c.v.y) < 1.2 && Math.hypot(c.v.x, c.v.z) < 0.7) c.rest = true;
        }
      } else {
        const floorY = 0.06;
        if (c.p.y < floorY) {
          c.p.y = floorY;
          c.v.y *= -0.25;
          c.v.x *= 0.5; c.v.z *= 0.5; c.av.multiplyScalar(0.5);
          if (Math.abs(c.v.y) < 1.2 && Math.hypot(c.v.x, c.v.z) < 0.7) c.rest = true;
        }
      }
      q.setFromEuler(c.r);
      this.debris.setMatrixAt(i, m.compose(c.p, q, c.s));
    }
    if (moved) this.debris.instanceMatrix.needsUpdate = true;
  }

  tracer(a, b, color) {
    const len = a.distanceTo(b);
    if (len < 0.05) return;
    const mesh = new THREE.Mesh(this.tracerGeo, new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false }));
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    this.fx.add(mesh);
    mesh.lookAt(b);
    mesh.scale.set(1, 1, len);
    this.tracers.push({ mesh, t: 0 });
  }

  shotLogic(from, ends, color) {
    const a = new THREE.Vector3(from.x * T, from.h, from.y * T);
    for (const to of ends) this.tracer(a, new THREE.Vector3(to.x * T, to.h, to.y * T), color);
    this.flash.position.copy(a);
    this.flash.intensity = 45;
    this.shotFx(a, ends, 1.3);
  }

  humanShot(ends) {
    this.camera.updateMatrixWorld();
    const a = this.camera.localToWorld(new THREE.Vector3(0.2, -0.12, this.weaponId === 'shotgun' ? -0.9 : -0.62));
    for (const to of ends) this.tracer(a, new THREE.Vector3(to.x * T, to.h, to.y * T), 0xff5a00);
    this.flash.position.copy(a);
    this.flash.intensity = 24;
    this.recoilT = 1;
    this.shotFx(a, ends, this.weaponId === 'shotgun' ? 0.75 : 0.45);
    this.shake(this.weaponId === 'shotgun' ? 0.75 : 0.45);
  }

  swing(id) {
    this.recoilT = 1;
    this.pv[id].swing = 1;
  }

  poseWeapon(dt, game) {
    const H = HOLD[this.weaponId], g = this.gun;
    this.recoilT = Math.max(0, this.recoilT - dt * H.decay);
    const k = this.recoilT;
    g.position.set(...H.pos);
    g.rotation.set(...H.rot);
    if (this.weaponId === 'knife') {
      const s = Math.sin(Math.PI * Math.min(1, (1 - k) * 1.6)) * (k > 0 ? 1 : 0);
      g.position.x -= 0.34 * s;
      g.position.z -= 0.12 * s;
      g.rotation.y += 1.0 * s;
      g.rotation.z += 0.9 * s;
    } else if (this.weaponId === 'axe') {
      g.position.y -= 0.35 * k;
    } else {
      g.position.z += H.kick * k;
      g.rotation.x += H.tilt * k;
    }
    this.sway(g, game, dt);
    const me = game.human, skill = this.camMode === 'fps' && me.role === 'runner' && me.alive ? me.skill : null;
    this.heldK = lerp(this.heldK, skill ? 1 : 0, Math.min(1, dt * 12));
    if (skill) for (const id of SKILL_IDS) this.heldIcons[id].visible = id === skill;
    this.held.visible = this.camMode === 'fps' && this.heldK > 0.02;
    this.held.position.set(0.3, -0.21 - 0.35 * (1 - this.heldK), -0.55);
    this.held.rotation.set(0, 0, 0);
    for (const m of Object.values(this.heldIcons)) m.rotation.y = this.time * 1.5;
    this.sway(this.held, game, 0);
  }

  sway(g, game, dt) {
    const h = game.human;
    if (dt > 0) {
      const d = Math.atan2(Math.sin(h.yaw - (this.lastYaw ?? h.yaw)), Math.cos(h.yaw - (this.lastYaw ?? h.yaw)));
      this.lastYaw = h.yaw;
      this.swayX = lerp(this.swayX || 0, clamp(d / dt, -6, 6) * 0.009, Math.min(1, dt * 10));
    }
    const k = this.calm ? 0 : this.bobK;
    g.position.x += (this.swayX || 0) + Math.cos(this.bob) * 0.014 * k;
    g.position.y += -Math.abs(Math.sin(this.bob)) * 0.016 * k + Math.sin(this.time * 1.7) * 0.003;
    g.rotation.z += (this.swayX || 0) * 1.5;
  }

  /** Expanding 3D shockwave ring on floor or ceiling for Flip-Smash & Flip-Stomp! */
  shockRing(x, grav, z, color, maxR = 6) {
    const mesh = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide }));
    mesh.position.set(x * T, grav === -1 ? CFG.ROOM_H - 0.1 : 0.1, z * T);
    this.fx.add(mesh);
    this.rings.push({ mesh, t: 0, dur: 0.42, maxR });
  }

  updateRings(dt) {
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.t += dt;
      const u = clamp(r.t / r.dur, 0, 1);
      r.mesh.scale.setScalar(0.5 + ease(u) * r.maxR);
      r.mesh.material.opacity = (1 - u) * 0.9;
      if (u >= 1) {
        this.fx.remove(r.mesh);
        r.mesh.material.dispose();
        this.rings.splice(i, 1);
      }
    }
  }

  updateTracers(dt) {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.t += dt;
      t.mesh.material.opacity = Math.max(0, 1 - t.t / 0.3);
      if (t.t >= 0.3) {
        this.fx.remove(t.mesh);
        t.mesh.material.dispose();
        this.tracers.splice(i, 1);
      }
    }
  }

  poseFigure(v, p, dt, game) {
    const { x, z } = v.root.position, d = v.x === null ? 0 : Math.hypot(x - v.x, z - v.z);
    v.x = x;
    v.z = z;
    if (d < 2) v.walk += d * 1.5;
    if (dt > 0) v.walkK = lerp(v.walkK, p.alive && d < 2 ? Math.min(1, d / dt / 5) : 0, Math.min(1, dt * 12));
    const s = Math.sin(v.walk) * v.walkK, { legs, arms, torso } = v.fig;
    legs[0].rotation.x = s * 0.85;
    legs[1].rotation.x = -s * 0.85;
    arms[0].rotation.x = -s * 0.9 + 0.12;
    torso.rotation.x = -0.12 * v.walkK;
    v.pivot.position.y = Math.abs(Math.cos(v.walk)) * 0.05 * v.walkK * (p.grav === -1 ? -1 : 1);
    const cut = Math.sin(Math.PI * v.swing), armed = p.id === this.hunterId && (!game.axe || game.axe.state === 'hand');
    arms[1].rotation.set(armed ? 1.4 : s * 0.9 + 0.12, armed ? cut * 1.1 : 0, 0);
    v.hand.rotation.y = cut * 1.3;
    if (this.camMode === 'overhead' && game.state === 'ready' && p.human) v.marker.scale.setScalar(1.25 + 0.3 * Math.sin(this.time * 9));
    else v.marker.scale.setScalar(1);
  }

  /* ---------- frame ---------- */

  render(dt, game) {
    this.time += dt;
    if (this.camMode === 'menu') {
      this.cam = this.menuState();
      this.setAtmos(0);
    } else if (this.camMode === 'overhead') {
      this.cam = this.overheadState();
      this.setAtmos(0);
    } else if (this.camMode === 'tween') {
      const tw = this.tween;
      tw.t = Math.min(1, tw.t + dt / tw.dur);
      const s = ease(tw.t), a = tw.from, b = tw.to;
      this.cam = {
        x: lerp(a.x, b.x, s), y: Math.exp(lerp(Math.log(Math.max(0.5, a.y)), Math.log(Math.max(0.5, b.y)), s)), z: lerp(a.z, b.z, s),
        pitch: lerp(a.pitch, b.pitch, s), yaw: angLerp(a.yaw, b.yaw, s), roll: lerp(a.roll || 0, b.roll || 0, s), fov: lerp(a.fov, b.fov, s),
      };
      this.setAtmos(lerp(tw.kFrom, tw.kTo, s));
      if (tw.t >= 1) this.camMode = tw.after;
    } else if (this.camMode === 'fps') {
      const h = game.human;
      this.dashK = lerp(this.dashK, h.dashT > 0 || h.boostT > 0 || h.smashT > 0 ? 1 : 0, Math.min(1, dt * 11));
      const targetFlip = h.grav === -1 ? 1 : 0;
      const step = dt / CFG.FLIP_DUR;
      if (this.flipK < targetFlip) this.flipK = Math.min(targetFlip, this.flipK + step);
      else if (this.flipK > targetFlip) this.flipK = Math.max(targetFlip, this.flipK - step);
      const fk = ease(this.flipK);

      const moved = Math.hypot(h.x - (this.hx ?? h.x), h.y - (this.hy ?? h.y)) * T;
      this.hx = h.x;
      this.hy = h.y;
      if (moved < 2.5) this.bob += moved * 1.25;
      if (dt > 0) this.bobK = lerp(this.bobK, Math.min(1, moved / dt / 7), Math.min(1, dt * 10));
      const up = this.calm ? 0 : (Math.abs(Math.sin(this.bob)) - 0.6) * 0.065 * this.bobK;
      const eyeY = lerp(CFG.EYE_H + up, CFG.ROOM_H - CFG.EYE_H - up, fk);
      const flipPunch = Math.sin(Math.PI * fk) * 11;
      const ceilFov = h.grav === -1 ? 4 : 0;
      this.cam = {
        x: h.x * T, y: eyeY, z: h.y * T,
        pitch: h.pitch, yaw: h.yaw, roll: fk * Math.PI,
        fov: 82 + ceilFov + 12 * this.dashK + flipPunch,
      };
      this.setAtmos(1);
    } else if (this.camMode === 'spec' && game.spec?.cam) {
      this.cam = { ...game.spec.cam, fov: 72 };
      this.setAtmos(1);
    }
    this.applyCamera();

    const cp = this.camera.position;
    for (const p of game.players) {
      const v = this.pv[p.id];
      const targetFk = p.grav === -1 ? 1 : 0;
      const fstep = dt / CFG.FLIP_DUR;
      if (v.flipK < targetFk) v.flipK = Math.min(targetFk, v.flipK + fstep);
      else if (v.flipK > targetFk) v.flipK = Math.max(targetFk, v.flipK - fstep);
      const fk = ease(v.flipK);
      v.root.position.set(p.x * T, lerp(0, CFG.ROOM_H, fk), p.y * T);
      v.root.rotation.y = yawFromTheta(p.theta);
      v.pivot.rotation.z = fk * Math.PI;
      v.root.visible = !p.hidden;
      this.poseFigure(v, p, dt, game);
      if (v.dead && v.fall < 1) {
        v.fall = Math.min(1, v.fall + dt * 2.4);
        v.pivot.rotation.x = ease(v.fall) * 1.45;
      }
      v.swing = Math.max(0, v.swing - dt * 3);
      v.bubble.visible = p.alive && p.shieldT > 0;
      if (p.id === this.hunterId && game.axe) v.arms.axe.visible = game.axe.state === 'hand';
      if (p.human) {
        const myBodyY = p.grav === -1 ? CFG.ROOM_H - 1.4 : 1.4;
        v.pivot.visible = Math.hypot(cp.x - p.x * T, cp.y - myBodyY, cp.z - p.y * T) > 2.4;
      }
    }
    const hunter = this.hunterId >= 0 ? game.players[this.hunterId] : null;
    this.hunterLight.intensity = hunter && hunter.alive && !hunter.hidden && !hunter.human && game.state !== 'phase1' ? 24 : 0;
    if (hunter) this.hunterLight.position.set(hunter.x * T, hunter.grav === -1 ? CFG.ROOM_H - 2.2 : 2.2, hunter.y * T);

    const me = game.human;
    const armed = !game.axe || game.axe.state === 'hand';
    if (!armed) this.recoilT = 1;
    this.gun.visible = this.camMode === 'fps' && me.role === 'hunter' && me.alive && armed;
    this.poseWeapon(dt, game);
    this.drawAxe(game.axe, dt);
    this.drawObjects(game.objects, dt);
    this.flash.intensity *= Math.pow(0.0004, dt);
    this.gem.rotation.y += dt * 1.6;
    this.itemRing.scale.setScalar(1 + 0.08 * Math.sin(this.time * 6));
    if (this.hint.visible) this.hintRing.material.opacity = 0.55 + 0.35 * Math.sin(this.time * 5);
    this.updateLift(dt);
    this.updateDebris(dt);
    this.updateTracers(dt);
    this.updateRings(dt);
    const lens = 1 / Math.tan((this.camera.fov / 2) * D2R);
    this.dust.points.material.size = 2.6 * lens;
    this.sparks.points.material.size = 0.12 * lens;
    this.dust.update(dt);
    this.sparks.update(dt);
    this.shakeK = Math.max(0, this.shakeK - dt * (this.lift ? 0.3 : 2.4));
    this.muzzleT = (this.muzzleT || 0) - dt;
    this.muzzleFx.visible = this.muzzleT > 0;
    this.sky.position.copy(cp);
    const r = this.renderer;
    r.clear();
    r.render(this.scene, this.camera);
    if (this.gun.visible || this.held.visible) {
      r.clearDepth();
      r.render(this.gunScene, this.gunCam);
    }
  }
}
