// Site assets share the view's disposal lists. Creature forward is local -Z.
import * as THREE from 'three';

const PI = Math.PI;
export const glow = n => n === 1 ? 0xff4d3d : n === 2 ? 0xffae2b : 0xa4b4bd;

function place(parent, o, x, y, z) {
  parent.add(o);
  o.position.set(x, y, z);
  return o;
}
const group = (p, x = 0, y = 0, z = 0) => place(p, new THREE.Group(), x, y, z);
function part(p, geometry, material, x, y, z, a = 1, b = a, c = a) {
  const o = place(p, new THREE.Mesh(geometry, material), x, y, z);
  o.scale.set(a, b, c);
  return o;
}

// A bone's long axis is +Y. The narrow end tracks the next joint.
const up = new THREE.Vector3(0, 1, 0), axis = new THREE.Vector3();
function span(o, a, b) {
  o.position.addVectors(a, b).multiplyScalar(0.5);
  o.scale.y = axis.subVectors(b, a).length();
  o.quaternion.setFromUnitVectors(up, axis.normalize());
}

export function siteAssets(v) {
  const steel = (color, roughness = 0.42, metalness = 0.48, rim = 0x070b10) =>
    v.mat(new THREE.MeshStandardMaterial({ color, metalness, roughness, emissive: rim }));
  const lit = color => v.mat(new THREE.MeshBasicMaterial({ color }));
  const bloom = (color, opacity) => v.mat(new THREE.MeshBasicMaterial({
    color, opacity, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  const box = v.geo(new THREE.BoxGeometry());
  const ellipsoid = v.geo(new THREE.SphereGeometry(1, 12, 8));
  const tube = v.geo(new THREE.CylinderGeometry(1, 1, 1, 10));
  const bone = v.geo(new THREE.CylinderGeometry(0.52, 1, 1, 9));
  const spike = v.geo(new THREE.ConeGeometry(1, 1, 6));
  const arc = v.geo(new THREE.TorusGeometry(1, 0.085, 6, 16, PI));
  const loop = v.geo(new THREE.TorusGeometry(1, 0.08, 6, 20));
  const ink = steel(0x10151a), alloy = steel(0x708491), iron = steel(0x34414b);
  const hide = steel(0x0c0f13, 0.3, 0.15, 0x040608);
  const shell = steel(0x171c22, 0.26, 0.3, 0x06090c);
  const sinew = steel(0x2a1416, 0.28, 0.08);
  const tooth = steel(0x87958b, 0.34, 0.11, 0x242a26);
  const black = lit(0x03050a), white = lit(0xdeffff), blue = lit(0x52ceff);
  const alarm = lit(0xff3121), amber = lit(0xffbe57), mint = lit(0xafffe0);
  const haze = bloom(0x329eff, 0.19), beam = bloom(0xffbf61, 0.13);
  const spill = bloom(0x8affe1, 0.28), redSpill = bloom(0xff2c1a, 0.14);
  const insulator = steel(0xab6526);

  function predator(root, n) {
    const body = group(root), torso = group(body), neck = group(torso, 0, 1.33, -0.53);
    const veins = new THREE.MeshBasicMaterial({ color: glow(n), toneMapped: false });
    const jaws = [], legs = [], sparks = group(root), grate = group(root);
    // Armoured thorax, narrow abdomen and overlapping dorsal plates.
    part(torso, ellipsoid, hide, 0, 1.45, 0.14, 0.63, 0.64, 1.03).rotation.x = 0.18;
    part(torso, ellipsoid, sinew, 0, 1.08, 0.78, 0.39, 0.42, 0.81).rotation.x = 0.36;
    for (let j = 0; j < 7; j++) {
      const y = 1.99 - 0.042 * (j - 1) ** 2, z = -0.33 + j * 0.285;
      const a = part(torso, ellipsoid, shell, 0, y, z, 0.57 - j * 0.047, 0.235, 0.39);
      a.rotation.x = j * 0.13 - 0.22;
      a.castShadow = true;
      part(torso, spike, hide, 0, y + 0.19, z + 0.11, 0.105, 0.51 - j * 0.035).rotation.x = 0.81;
    }
    // Deep split skull. The pharynx remains visible between moving maxillae.
    part(neck, ellipsoid, hide, 0, 0.08, -0.27, 0.57, 0.67, 0.72);
    part(neck, ellipsoid, black, 0, -0.06, -0.76, 0.485, 0.68, 0.35);
    for (let i = 0; i < 3; i++) {
      part(neck, loop, i === 1 ? sinew : veins, 0, -0.11, -1.065 - i * 0.036, 0.24 - i * 0.048, 0.385 - i * 0.071, 0.32);
    }
    part(neck, ellipsoid, veins, 0, -0.11, -1.16, 0.072, 0.175, 0.045);
    for (const s of [-1, 1]) {
      for (let i = 0; i < 5; i++) {
        const rib = part(torso, arc, i === 2 ? veins : shell, s * (0.47 - i * 0.029), 1.32, i * 0.24, 0.61 - i * 0.044, 0.165, 0.58);
        rib.rotation.set(0, s * 0.26, -s * 1.22);
      }
      const jaw = group(neck, 0.19 * s, 0, -0.31);
      jaws.push({ jaw, s });
      part(jaw, ellipsoid, shell, s * 0.116, 0.26, -0.47, 0.259, 0.528, 0.65).rotation.x = -0.32;
      part(jaw, ellipsoid, hide, s * 0.123, -0.37, -0.566, 0.17, 0.49, 0.41).rotation.x = 0.3;
      part(jaw, ellipsoid, sinew, s * 0.066, -0.128, -0.878, 0.15, 0.68, 0.17);
      part(jaw, ellipsoid, shell, s * 0.179, 0.553, -0.736, 0.189, 0.136, 0.416).rotation.z = s * 0.39;
      part(jaw, spike, shell, 0.24 * s, -0.586, -0.78, 0.105, 0.736).rotation.x = PI + 0.45;
      for (let j = 0; j < 12; j++) {
        const t = j / 11, a = Math.sin(PI * t);
        const fang = part(jaw, spike, tooth, s * (-0.119 + 0.083 * a), 0.433 - t * 1.09, -0.879 - 0.127 * a,
          0.039 + (j % 3 === 0 ? 0.012 : 0), 0.194 + 0.145 * (j % 2) + 0.068 * a);
        fang.rotation.set(0, -s * 0.15, s * (2.35 - t * 1.41 + 0.122 * Math.sin(j * 11)));
      }
      for (let j = 0; j < 3; j++) {
        const x = s * (0.162 + j * 0.055), y = 0.41 + j * 0.073;
        part(jaw, ellipsoid, veins, x, y, -0.995 + j * 0.089, 0.085, 0.025, 0.051).rotation.z = s * 0.34;
      }
      part(jaw, ellipsoid, white, s * 0.158, 0.418, -1.029, 0.029, 0.019, 0.021);
      part(jaw, spike, shell, s * 0.28, 0.603, -0.365, 0.17, 1.19).rotation.x = 1.14;
      // Four diagonal footfalls. Each toe has a separate contact point.
      for (const fore of [true, false]) {
        const width = fore ? 0.205 : 0.171;
        const upper = part(body, bone, hide, 0, 0, 0, width, 1);
        const lower = part(body, bone, shell, 0, 0, 0, width * 0.72, 1);
        part(upper, ellipsoid, shell, 0, -0.097, 0, 1.17, 0.465, 1.39);
        part(lower, spike, hide, -s * 0.61, -0.29, 0, 0.77, 0.64).rotation.z = s * 0.23;
        const elbow = part(body, ellipsoid, shell, 0, 0, 0, width, width * 1.38, width * 1.35);
        const tendon = part(body, tube, veins, 0, 0, 0, 0.022, 1);
        const foot = group(body);
        part(foot, ellipsoid, hide, 0, 0, 0, width, 0.092, 0.214);
        for (let j = -1; j <= 1; j++) {
          const claw = part(foot, spike, alloy, j * 0.112, -0.027, -0.208, 0.05, 0.346);
          claw.rotation.set(-1.77, -j * 0.29, 0);
        }
        legs.push({ s, fore, upper, lower, elbow, tendon, foot, anchor: new THREE.Vector3() });
      }
    }
    for (let i = 0; i < 12; i++) {
      part(sparks, box, i % 3 ? blue : white, 0, 0, 0, 0.028, 0.18, 0.028);
      part(grate, box, iron, (i - 5.5) * 0.205, 0.048, 0, 0.1, 0.039, 2.4);
    }
    part(grate, box, black, 0, 0.022, 0, 2.48, 0.032, 2.48);
    return { body, torso, neck, veins, jaws, legs, sparks, grate, stride: 0, beat: n * 2.7 };
  }

  function gate(tile, slabMat) {
    const frame = new THREE.Group(), slab = group(frame), beacon = group(frame);
    if (tile.x % 2 === 0) frame.rotation.y = PI / 2;
    part(slab, box, slabMat, 0, 1.55, 0, 3.83, 3.1, 3.75).castShadow = true;
    for (const s of [-1, 1]) {
      const face = group(slab, 0, 0, s * 1.88);
      if (s < 0) face.rotation.y = PI;
      part(face, box, iron, 0, 3.045, 0, 3.91, 0.09, 0.15);
      for (const x of [-1.48, 1.48]) {
        part(face, box, ink, x, 1.57, 0.008, 0.31, 2.67, 0.11);
        part(face, tube, alloy, x, 1.61, 0.076, 0.064, 1.97);
        for (const y of [0.67, 2.46]) {
          part(face, tube, iron, x, y, 0.074, 0.136, 0.56);
          part(face, box, insulator, x, y, 0.087, 0.36, 0.129, 0.22);
        }
      }
      const lintel = group(frame, 0, 3.218, s * 1.875);
      part(lintel, box, iron, 0, 0, 0, 3.97, 0.26, 0.22);
      part(lintel, box, ink, 0, 0, s * 0.119, 0.76, 0.206, 0.06);
      part(beacon, box, alarm, 0, 3.214, s * 2.044, 0.52, 0.089, 0.04);
    }
    const rotor = group(beacon, 0, 3.123, 0);
    part(rotor, box, alarm, 0, 0, 0, 0.118, 0.074, 3.91);
    for (const s of [-1, 1]) {
      part(rotor, box, redSpill, 0, -3.06, s * 1.14, 0.28, 0.015, 2.1);
    }
    return { frame, slab, beacon, rotor };
  }

  function airlock(arch) {
    const doors = [], lamps = [], light = group(arch);
    part(arch, box, iron, 0, 3.07, 0, 3.91, 0.53, 0.66);
    part(arch, box, ink, 0, 3.07, 0.35, 2.29, 0.43, 0.076);
    part(arch, box, v.exitSign, 0, 3.07, 0.4, 2.15, 0.4, 0.028);
    part(light, box, mint, 0, 1.401, -0.36, 2.85, 2.802, 0.078);
    part(light, box, white, 0, 1.345, -0.28, 2.44, 2.69, 0.07);
    for (let i = 0; i < 4; i++) {
      part(light, box, spill, 0, 0.037 + i * 0.003, 0.59 * (i + 1), 2.61 + i * 0.1, 0.003, 1.18 * (i + 1));
    }
    for (const s of [-1, 1]) {
      part(arch, box, ink, 1.646 * s, 1.41, 0, 0.54, 2.82, 0.68);
      part(arch, box, alloy, 1.79 * s, 1.41, 0.34, 0.13, 2.82, 0.12);
      lamps.push(part(arch, box, alarm, 1.549 * s, 1.45, 0.358, 0.092, 2.59, 0.04));
      lamps.push(part(arch, box, alarm, 1.514 * s, 3.066, 0.33, 0.492, 0.135, 0.035));
      const door = group(arch, 0.703 * s, 0, -0.051);
      doors.push({ door, s });
      part(door, box, iron, 0, 1.4, 0, 1.392, 2.8, 0.31);
      for (const y of [0.58, 2.22]) {
        part(door, box, ink, 0, y, 0.141, 1.146, 0.83, 0.073);
        part(door, box, alloy, 0, y, 0.177, 1.025, 0.72, 0.046);
      }
      part(door, box, ink, -s * 0.436, 1.4, 0.181, 0.41, 0.632, 0.175);
      for (const y of [1.31, 1.49]) lamps.push(part(door, box, alarm, -s * 0.44, y, 0.276, 0.268, 0.046, 0.036));
    }
    return { arch, doors, lamps, light };
  }

  function card(node) {
    const stand = group(node);
    part(stand, box, iron, 0, 0.07, 0, 0.78, 0.13, 0.61);
    part(stand, box, ink, 0, 0.52, 0, 0.4, 0.84, 0.32);
    part(stand, box, alloy, 0, 0.96, 0, 0.78, 0.12, 0.52);
    part(stand, box, amber, 0, 1.03, 0, 0.68, 0.04, 0.38);
    part(stand, box, beam, 0, 1.63, 0, 0.59, 1.22, 0.22);
    const badge = group(stand, 0, 1.52, 0);
    part(badge, box, v.cardFace, 0, 0, 0, 0.97, 0.603, 0.048);
    part(badge, box, amber, -0.451, 0, 0, 0.084, 0.6, 0.052);
    return { stand, badge };
  }

  function core(orb) {
    part(orb, tube, blue, 0, 0, 0, 0.294, 1.04);
    part(orb, tube, haze, 0, 0, 0, 0.538, 1.16);
    for (let i = 0; i < 6; i++) {
      const a = PI * i / 3;
      part(orb, box, iron, Math.sin(a) * 0.47, 0, Math.cos(a) * 0.47, 0.102, 1.18, 0.116).rotation.y = a;
      part(orb, box, white, Math.sin(a) * 0.3, 0, Math.cos(a) * 0.3, 0.1, 0.84, 0.05).rotation.y = a;
    }
    for (const s of [-1, 1]) {
      part(orb, tube, ink, 0, s * 0.588, 0, 0.588, 0.18);
      part(orb, tube, blue, 0, s * 0.68, 0, 0.509, 0.034);
      part(orb, tube, alloy, 0, s * 0.746, 0, 0.481, 0.11);
      part(orb, tube, iron, 0, s * 0.844, 0, 0.309, 0.092);
    }
  }
  return { predator, gate, airlock, card, core, alarm, mint };
}

// Distance, not frame time, advances the gait. Stance covers half a stride
// at ground speed, then the claw lifts and recovers over the other half.
export function pose(e, m, dt, time, birth, fear, calm) {
  const asleep = m.asleep && !m.birthT, down = m.stunT > 0 && !asleep;
  const roar = m.charge?.w > 0, rush = !!m.charge && !roar;
  const moving = !asleep && !down && !m.birthT && !calm && !roar;
  const travelled = Math.hypot(m.x - (e.x ?? m.x), m.y - (e.y ?? m.y)) * 4;
  e.x = m.x;
  e.y = m.y;
  if (moving) e.stride = (e.stride + travelled / 3.42) % 1;
  e.beat += dt * (fear ? 14 : 9.5);
  const breath = Math.sin(time * 1.78 + m.n);
  const twitch = fear && moving ? Math.sin(time * 43 + m.n) : 0;
  const crouch = asleep ? 0.49 + breath * 0.027 : down ? 0.39 : 0.96 + Math.sin(e.stride * PI * 4) * 0.03;
  const height = crouch * (0.13 + 0.87 * birth) * (roar ? 0.61 : rush ? 0.77 : 1);
  e.body.scale.set(asleep ? 0.78 : roar ? 1.09 : rush ? 0.83 : 1, height, asleep ? 0.68 : rush ? 1.18 : 1);
  e.torso.rotation.y = asleep ? 0.44 : twitch * 0.096;
  e.neck.rotation.z = down ? 0.56 : asleep ? -0.28 : twitch * 0.057;
  e.neck.rotation.y = asleep ? 0.65 : 0;
  e.neck.position.y = asleep ? 1.26 : roar ? 1.67 : 1.34 + 0.052 * Math.sin(e.beat);
  e.neck.rotation.x = roar ? 0.27 : rush ? -0.16 : 0;
  const gape = roar ? 0.48 : rush ? 0.37 : asleep || fear ? 0.024 : down ? 0.08 : (0.225 + 0.108 * Math.sin(e.beat)) * birth;
  for (const { jaw, s } of e.jaws) jaw.rotation.y = -s * gape;
  for (const { s, fore, upper, lower, elbow, foot, tendon, anchor } of e.legs) {
    const u = (e.stride + ((s > 0) === fore ? 0 : 0.5)) % 1;
    const plant = u < 0.5;
    const reach = (plant ? u : 1 - u) - 0.25;
    const stride = (moving ? 3.42 : 0) * (fear ? -1 : 1);
    const lift = plant || !moving ? 0 : -Math.sin(u * 2 * PI) * 0.49;
    const z = (fore ? -0.56 : 0.81) + reach * stride;
    anchor.set(s * (fore ? 0.47 : 0.34), fore ? 1.69 : 1.02, fore ? -0.16 : 0.83);
    elbow.position.set(s * (fore ? 1.41 : 0.83), (fore ? 1.91 : 0.96) + lift * 0.46,
      (fore ? -0.34 : 1.27) + reach * stride * 0.44);
    foot.position.set(s * (fore ? 1.13 : 0.63), 0.107 + lift, z);
    span(upper, anchor, elbow.position);
    span(lower, elbow.position, foot.position);
    span(tendon, elbow.position, foot.position);
    tendon.position.x += s * 0.093;
  }
  e.grate.visible = m.birthT > 0;
  e.veins.color.set(fear || down ? 0x419bff : glow(m.unit ?? m.n)).multiplyScalar(asleep ? 0.39 + 0.22 * breath : roar ? 5 : rush ? 2.5 : 1);
  e.sparks.visible = !m.birthT && !asleep && (down || fear);
  if (e.sparks.visible) e.sparks.children.forEach((p, i) => {
    const t = (time * 2.8 + i * 0.371) % 1, a = 2.4 * i;
    p.position.set(Math.sin(a) * (0.8 + t), 1.85 * height + t * (2.24 - 2.4 * t), Math.cos(a) * (1 + 0.73 * t));
    p.rotation.z = Math.sin(a) * (1.12 + 1.2 * t);
    p.scale.y = 0.28 * (1 - t);
  });
}
