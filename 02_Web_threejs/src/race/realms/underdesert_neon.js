// 02 UNDER DESERT — detail layer, generated in code on top of the exported map.
// Direction: stylised brutalist megastructure (future) half-swallowed by a
// fossil desert where crystals grow out of bone (fantasy).
//   megastructure : clad colossal pillars, coffered ceiling with light wells,
//                   gantries crossing over the track, hanging cable bundles,
//                   far tiered walls
//   relics        : colossal guardian head, a reaching stone hand,
//                   floating glyph monoliths, half-buried rib arches
//   life          : crystal groves (cyan → violet), drifting spores
//   guidance      : chase-lit lane beacons, light shafts over key moments
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patch } from '../map.js';

const S0 = 288, S1 = 1174;                    // route span of the desert
const C = { cyan: new THREE.Color('#5ff3ff'), violet: new THREE.Color('#b277ff'), amber: new THREE.Color('#ffb35a'), magenta: new THREE.Color('#ff3fa4') };

function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// ------------------------------------------------------------------ materials
function concrete(tint = '#9b909e') {
  const m = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.9 });
  patch(m, 'ud-concrete', /* glsl */`
    vec3 n = abs(normalize(vWN));
    vec2 uv = n.y > .5 ? vWP.xz : (n.x > n.z ? vWP.zy : vWP.xy);
    // board-formed lines + panel grooves every 4 m, sand stain at the foot, soot near the top
    float board = smoothstep(.0, .05, abs(fract(uv.y / .45) - .5) - .44);
    vec2 pg = abs(fract(uv / 4.0) - .5);
    float groove = 1.0 - smoothstep(.47, .49, max(pg.x, pg.y)) * .55;
    float g = fbm3(vWP * .09);
    float foot = 1.0 - smoothstep(0.0, 9.0, vWP.y + 1.0);
    vec3 col = diffuseColor.rgb * (.78 + .38 * g) * groove * (1.0 - board * .07);
    col = mix(col, vec3(.78, .62, .48), foot * .55);
    col *= mix(1.0, .72, smoothstep(55.0, 80.0, vWP.y));
    diffuseColor.rgb = col;
  `);
  return m;
}
function bone() {
  const m = new THREE.MeshStandardMaterial({ color: '#e7dccb', roughness: 0.72 });
  patch(m, 'ud-bone', /* glsl */`
    float g = fbm3(vWP * vec3(.35, .12, .35));
    float pits = smoothstep(.62, .7, vn3(vWP * 1.7));
    diffuseColor.rgb *= (.82 + .3 * g) * (1.0 - pits * .25);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.8, .64, .5), (1.0 - smoothstep(0.0, 3.0, vWP.y)) * .5);
  `);
  return m;
}
function stone() {
  const m = new THREE.MeshStandardMaterial({ color: '#8d8190', roughness: 0.85 });
  patch(m, 'ud-stone', /* glsl */`
    float g = fbm3(vWP * .12), cr = smoothstep(.48, .5, vn3(vWP * .6 + 3.0)) * (1.0 - smoothstep(.5, .52, vn3(vWP * .6 + 3.0)));
    diffuseColor.rgb *= .75 + .4 * g;
    totalEmissiveRadiance += vec3(.35, .9, 1.0) * cr * .7 * (.6 + .4 * sin(uTime * 1.3 + vWP.y * .3));   // glowing veins
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.78, .62, .48), (1.0 - smoothstep(0.0, 6.0, vWP.y)) * .6);
  `, m.userData.u = { uTime: { value: 0 } });
  return m;
}
// crystals: emissive core from the instance colour, brighter at the tips and on grazing edges
function crystal() {
  const m = new THREE.MeshStandardMaterial({ color: '#2a2440', roughness: 0.15, metalness: 0.1, emissive: '#ffffff', emissiveIntensity: 1, transparent: false });
  patch(m, 'ud-crystal', /* glsl */`
    vec3 V = normalize(cameraPosition - vWP);
    float fr = pow(1.0 - abs(dot(normalize(vWN), V)), 2.2);
    float pulse = .75 + .25 * sin(uTime * 1.7 + vWP.x * .21 + vWP.z * .17);
    #if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
      vec3 tint = vColor.rgb;
    #else
      vec3 tint = vec3(.4, .9, 1.0);
    #endif
    diffuseColor.rgb = vec3(.06, .05, .1);
    totalEmissiveRadiance = tint * (0.35 + fr * 2.2) * pulse;
  `, m.userData.u = { uTime: { value: 0 } });
  return m;
}
const glowAdd = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: true, toneMapped: false });
const emissive = (color, k = 3) => new THREE.MeshStandardMaterial({ color: '#111', emissive: color, emissiveIntensity: k, roughness: 0.5 });

// ------------------------------------------------------------------ helpers
class Boxes {              // all the boxes of one material in one InstancedMesh
  constructor() { this.m = []; }
  add(pos, size, rot = [0, 0, 0]) {
    const o = new THREE.Object3D(); o.position.copy(pos); o.rotation.set(...rot); o.scale.set(...size); o.updateMatrix(); this.m.push(o.matrix.clone()); return this;
  }
  build(mat, geo = new THREE.BoxGeometry(1, 1, 1)) {
    const im = new THREE.InstancedMesh(geo, mat, this.m.length);
    this.m.forEach((m, i) => im.setMatrixAt(i, m)); im.instanceMatrix.needsUpdate = true;
    im.castShadow = im.receiveShadow = true; im.computeBoundingSphere(); return im;
  }
}
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

export function buildUnderDesert(scene, route) {
  const group = new THREE.Group(); group.name = 'realm:underdesert'; scene.add(group);
  const R = rng(20261124);
  const rr = (a, b) => a + (b - a) * R();

  // route corridor samples for placement checks
  const samples = [];
  for (let s = S0 - 60; s <= S1 + 120; s += 3) { const p = route.pointAt(s); samples.push({ s, x: p.x, y: p.y, z: p.z, half: route.widthAt(s) / 2 }); }
  const near = (x, z) => { let b = null, bd = 1e9; for (const q of samples) { const d = (q.x - x) ** 2 + (q.z - z) ** 2; if (d < bd) { bd = d; b = q; } } return { q: b, d: Math.sqrt(bd) }; };
  const clear = (x, z, r, margin = 4) => { const { q, d } = near(x, z); return d - q.half - r > margin; };
  const frame = (s) => route.frameAt(s);
  // spots kept free for things already in the exported scene (skulls, grazers, the eco cluster)
  const busy = [[-63, -526, 22], [57, -701, 22], [90, -650, 45], [3, -309, 14]];
  const free = (x, z, r) => busy.every(([bx, bz, br]) => Math.hypot(x - bx, z - bz) > br + r);

  let hand = null;
  const MAT = { conc: concrete(), concDark: concrete('#6f6474'), bone: bone(), stone: stone(), crystal: crystal(),
    slitC: emissive(C.cyan, 2.6), slitA: emissive(C.amber, 2.2), panel: emissive('#ffe4c4', 1.4), steel: new THREE.MeshStandardMaterial({ color: '#1b1a20', roughness: 0.45, metalness: 0.8 }) };
  const clocks = [MAT.stone.userData.u.uTime, MAT.crystal.userData.u.uTime];
  const conc = new Boxes(), concDark = new Boxes(), slitC = new Boxes(), slitA = new Boxes(), panel = new Boxes(), steel = new Boxes();

  // ---------------- 1. megastructure pillars (clads the exported columns, adds new ones)
  const pillars = [[-70, -90], [60, -40], [-95, -300], [55, -260], [80, -420], [-80, -520], [70, -620], [-60, -700], [40, -860], [-120, -160], [120, -560], [-40, -410], [110, -330]];
  for (let s = S0; s < S1; s += 62) {                                   // second, wider colonnade
    const f = frame(s);
    for (const side of [-1, 1]) {
      const off = side * rr(95, 130), x = f.p.x + f.right.x * off, z = f.p.z + f.right.z * off;
      if (clear(x, z, 12, 30) && free(x, z, 12) && pillars.every(([px, pz]) => Math.hypot(px - x, pz - z) > 40)) pillars.push([x, z]);
    }
  }
  for (const [x, z] of pillars) {
    const w = 11, yaw = 0;
    conc.add(v3(x, 40, z), [w, 92, w]);                                  // core
    conc.add(v3(x, 1.5, z), [w + 5, 7, w + 5]);                          // plinth
    conc.add(v3(x, 5.5, z), [w + 2.5, 1.2, w + 2.5]);
    for (let k = 0; k < 4; k++) conc.add(v3(x, 58 + k * 4.2, z), [w + 2 + k * 2.6, 4.2, w + 2 + k * 2.6]);   // stepped capital
    for (let y = 14; y < 56; y += 10.5) concDark.add(v3(x, y, z), [w + 0.7, 0.9, w + 0.7]);           // banding
    for (const [dx, dz, rx] of [[0, w / 2 + 0.05, 0], [0, -w / 2 - 0.05, 0], [w / 2 + 0.05, 0, 1], [-w / 2 - 0.05, 0, 1]]) {   // light slits
      const sz = rx ? [0.12, 34, 0.45] : [0.45, 34, 0.12];
      slitC.add(v3(x + dx, 32, z + dz), sz);
      if (R() < 0.5) slitA.add(v3(x + dx, 7.5, z + dz), rx ? [0.12, 0.35, 6] : [6, 0.35, 0.12]);
    }
  }

  // ---------------- 2. coffered ceiling with light wells
  const zMin = route.pointAt(S1 + 80).z, zMax = route.pointAt(S0 - 40).z, CEIL = 78.4, G = 36;
  for (let z = Math.ceil(zMin / G) * G; z <= zMax; z += G) concDark.add(v3(0, CEIL - 2.2, z), [700, 4.4, 2.6]);
  for (let x = -324; x <= 324; x += G) concDark.add(v3(x, CEIL - 2.2, (zMin + zMax) / 2), [2.6, 4.4, zMax - zMin]);
  for (let z = Math.ceil(zMin / G) * G; z < zMax; z += G) for (let x = -324; x < 324; x += G) {
    const { d } = near(x + G / 2, z + G / 2);
    if (d < 140 && R() < 0.33) panel.add(v3(x + G / 2, CEIL - 0.3, z + G / 2), [G * 0.55, 0.2, G * 0.55]);
  }

  // ---------------- 3. gantries over the track (truss bridges between pillars)
  const gantryS = [380, 560, 1010, 1120];
  for (const s of gantryS) {
    const f = frame(s), y = f.p.y + rr(24, 34), half = 70, yaw = Math.atan2(f.right.x, f.right.z);
    const c = v3(f.p.x, y, f.p.z), ax = f.right.clone();
    const put = (b, along, dy, dz, size, rot) => b.add(c.clone().addScaledVector(ax, along).add(v3(0, dy, 0)).addScaledVector(f.t, dz), size, rot || [0, yaw, 0]);
    for (const dz of [-1.6, 1.6]) for (const dy of [0, 3.2]) put(steel, 0, dy, dz, [0.5, 0.5, half * 2]);
    for (let a = -half; a <= half; a += 4) {
      for (const dz of [-1.6, 1.6]) put(steel, a, 1.6, dz, [0.3, 3.2, 0.3]);
      put(steel, a + 2, 1.6, -1.6, [0.22, 4.4, 0.22], [0, yaw, 0.82]);
      put(steel, a + 2, 1.6, 1.6, [0.22, 4.4, 0.22], [0, yaw, -0.82]);
      put(steel, a, 0, 0, [0.3, 0.3, 3.4]);
      if (Math.abs(a) < 14 && (a / 4) % 2 === 0) put(slitA, a, -0.4, 0, [1.6, 0.15, 2.4]);
    }
    for (const side of [-1, 1]) {   // hangers up to the ceiling
      const hp = c.clone().addScaledVector(ax, side * (half - 3));
      steel.add(v3(hp.x, (y + CEIL) / 2, hp.z), [0.6, CEIL - y, 0.6]);
    }
  }

  // ---------------- 4. hanging cable bundles between pillar capitals (catenaries)
  const cables = [];
  const cabMat = MAT.steel;
  const sorted = [...pillars].sort((a, b) => a[1] - b[1]);
  for (let i = 0; i < sorted.length; i++) for (let j = i + 1; j < sorted.length; j++) {
    const [ax, az] = sorted[i], [bx, bz] = sorted[j], d = Math.hypot(ax - bx, az - bz);
    if (d < 60 || d > 175 || R() > 0.35) continue;
    for (let k = 0; k < 3; k++) {
      const a = v3(ax + rr(-3, 3), 66 - k * 1.2, az + rr(-3, 3)), b = v3(bx + rr(-3, 3), 66 - k * 1.2, bz + rr(-3, 3));
      const sag = d * rr(0.12, 0.22), pts = [];
      for (let t = 0; t <= 1.0001; t += 1 / 24) { const p = a.clone().lerp(b, t); p.y -= sag * 4 * t * (1 - t); pts.push(p); }
      // cables must stay well above the track
      if (pts.every((p) => { const n = near(p.x, p.z); return n.d > n.q.half + 6 || p.y > n.q.y + 14; })) cables.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, rr(0.12, 0.3), 5));
    }
  }
  if (cables.length) { const m = new THREE.Mesh(mergeGeometries(cables), cabMat); group.add(m); }

  // ---------------- 5. far tiered walls (depth silhouette)
  for (const side of [-1, 1]) for (let z = zMax; z > zMin; z -= 90) {
    const x = side * rr(260, 300), h = rr(55, 78);
    conc.add(v3(x, h / 2, z), [rr(30, 50), h, rr(60, 85)]);
    conc.add(v3(x - side * 18, h * 0.35, z), [14, h * 0.7, rr(40, 70)]);
    for (let y = 10; y < h - 6; y += 7) if (R() < 0.6) slitA.add(v3(x - side * (12 + 0.1), y, z + rr(-20, 20)), [0.12, 0.6, rr(4, 14)]);
  }

  // ---------------- 6. relics: guardian head, reaching hand, rib arches
  const relic = new Boxes(), relicGlowM = new Boxes();
  {
    // colossal guardian head, buried to the jaw, looking across the track (left, near the practice beam)
    const f = frame(545), base = f.p.clone().addScaledVector(f.right, -42); base.y = -8;
    const yaw = Math.atan2(f.right.x, f.right.z) + 0.9, q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.12, yaw, -0.08));
    const K = 1.35;
    const at = (x, y, z) => base.clone().add(v3(x * K, y * K, z * K).applyQuaternion(q));
    const rot = new THREE.Euler().setFromQuaternion(q);
    const addR = (b, x, y, z, s, extra = [0, 0, 0]) => b.add(at(x, y, z), s.map((v) => v * K), [rot.x + extra[0], rot.y + extra[1], rot.z + extra[2]]);
    // helmeted guardian: ellipsoid helm, angular faceplate, glowing visor, crest, ear rings
    const head = new THREE.Group(); head.position.copy(base); head.quaternion.copy(q); head.scale.setScalar(K); group.add(head);
    const part = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = m.receiveShadow = true; head.add(m); return m; };
    const helm = new THREE.SphereGeometry(1, 40, 24); helm.scale(12, 14, 12.5);
    part(helm, MAT.stone, 0, 14, -1);
    part(new THREE.BoxGeometry(19, 13, 6), MAT.stone, 0, 10, 8.2, -0.08);              // faceplate
    part(new THREE.BoxGeometry(16.5, 2.6, 2), MAT.concDark, 0, 14.2, 11.2);            // visor slot
    part(new THREE.BoxGeometry(15.4, 1.1, 0.6), emissive(C.magenta, 3.4), 0, 14.2, 12.3);
    part(new THREE.BoxGeometry(2.2, 9, 24), MAT.stone, 0, 26, -1, 0.1);                // crest
    part(new THREE.BoxGeometry(0.5, 7, 20), emissive(C.cyan, 2.2), 0, 26.5, -1, 0.1);
    for (const sx of [-1, 1]) {
      part(new THREE.CylinderGeometry(4.2, 4.2, 2.4, 32), MAT.concDark, sx * 12, 13, 0, 0, 0, Math.PI / 2);   // ear discs
      part(new THREE.TorusGeometry(3.4, 0.25, 8, 40), emissive(C.cyan, 2.6), sx * 13.3, 13, 0, 0, Math.PI / 2, 0);
      part(new THREE.BoxGeometry(2, 8, 9), MAT.stone, sx * 9.5, 4.5, 7, 0, sx * 0.25);  // cheek guards
    }
    for (let i = -2; i <= 2; i++) part(new THREE.BoxGeometry(0.6, 2.4, 0.5), emissive(C.amber, 2), i * 2.6, 6.2, 11.4);   // breathing vents
  }
  {
    // stone hand reaching out of the dune on the right (before the pipe)
    const f = frame(1095), base = f.p.clone().addScaledVector(f.right, 46); base.y = -2;
    const yaw = Math.atan2(f.t.x, f.t.z) + 2.4;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.35, yaw, 0.1));
    const P = (x, y, z) => base.clone().add(v3(x, y, z).applyQuaternion(q));
    const segs = [];
    const limb = (a, b, r) => { const d = b.clone().sub(a), g = new THREE.CapsuleGeometry(r, Math.max(0.1, d.length() - r * 2), 4, 8); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(v3(0, 1, 0), d.normalize())); g.translate(...a.clone().lerp(b, 0.5).toArray()); segs.push(g); };
    limb(P(0, -4, 0), P(0, 10, 0), 5.2);                                      // wrist
    const palm = new THREE.BoxGeometry(13, 12, 5.5, 2, 2, 1); palm.applyQuaternion(q); palm.translate(...P(0, 15, 0).toArray()); segs.push(palm);
    [-4.8, -1.6, 1.6, 4.8].forEach((x, i) => {
      const len = [8, 9.5, 9, 7][i], curl = [0.5, 0.25, 0.35, 0.6][i];
      let a = P(x, 21, 0), dir = v3(0, 1, 0);
      for (let k = 0; k < 3; k++) { dir.applyAxisAngle(v3(1, 0, 0), curl); const b = a.clone().add(dir.clone().multiplyScalar(len / 3 * (1 - k * 0.12)).applyQuaternion(q)); limb(a, b, 1.25 - k * 0.15); a = b; }
    });
    { let a = P(-6.8, 13, 1), dir = v3(-0.8, 0.6, 0.6).normalize(); for (let k = 0; k < 2; k++) { const b = a.clone().add(dir.clone().multiplyScalar(4.5).applyQuaternion(q)); limb(a, b, 1.5); a = b; dir.applyAxisAngle(v3(0, 0, 1), -0.4); } }
    group.add(Object.assign(new THREE.Mesh(mergeGeometries(segs.map((g) => g.toNonIndexed())), MAT.stone), { castShadow: true, receiveShadow: true }));
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(6.2, 0.55, 10, 48), emissive(C.cyan, 2.4)); cuff.position.copy(P(0, 4, 0)); cuff.quaternion.copy(q).multiply(new THREE.Quaternion().setFromAxisAngle(v3(1, 0, 0), Math.PI / 2)); group.add(cuff);
    const cuff2 = cuff.clone(); cuff2.scale.setScalar(0.92); cuff2.position.copy(P(0, 7, 0)); cuff2.material = MAT.concDark; group.add(cuff2);
    // crystals growing on the knuckles
    hand = P(0, 24, 2);
  }
  {
    // half-buried rib arches in the distance, both sides
    const arc = new THREE.TorusGeometry(1, 0.06, 8, 28, Math.PI * 0.82);
    const ribs = [];
    for (let i = 0; i < 46; i++) {
      const s = rr(S0, S1), f = frame(s), side = R() < 0.5 ? -1 : 1, off = side * rr(40, 190), sz = rr(10, 32);
      const x = f.p.x + f.right.x * off, z = f.p.z + f.right.z * off;
      if (!clear(x, z, sz, 8) || !free(x, z, sz)) continue;
      const o = new THREE.Object3D(); o.position.set(x, -sz * 0.18, z); o.rotation.set(rr(-0.2, 0.2), rr(0, Math.PI), rr(-0.25, 0.25)); o.scale.set(sz, sz * rr(0.9, 1.3), sz * rr(0.8, 1.4)); o.updateMatrix(); ribs.push(o.matrix.clone());
      if (R() < 0.6) { o.position.addScaledVector(f.t, rr(5, 9)); o.scale.multiplyScalar(0.92); o.updateMatrix(); ribs.push(o.matrix.clone()); }
    }
    const im = new THREE.InstancedMesh(arc, MAT.bone, ribs.length); ribs.forEach((m, i) => im.setMatrixAt(i, m)); im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); group.add(im);
  }

  // ---------------- 7. crystal groves
  const shardGeo = (() => { const a = new THREE.CylinderGeometry(0.82, 1, 0.72, 6, 1); a.translate(0, 0.36, 0); const b = new THREE.ConeGeometry(0.82, 0.28, 6, 1); b.translate(0, 0.86, 0); return mergeGeometries([a.toNonIndexed(), b.toNonIndexed()]); })();
  const shards = [], shardCol = [];
  const grove = (x, y, z, scale, n, hue) => {
    for (let i = 0; i < n; i++) {
      const o = new THREE.Object3D(), r = scale * rr(0.15, 0.4), h = scale * rr(0.8, 2.6) * (i === 0 ? 1.5 : 1);
      o.position.set(x + rr(-1, 1) * scale * 0.7, y - 0.2, z + rr(-1, 1) * scale * 0.7);
      o.rotation.set(rr(-0.55, 0.55), rr(0, 6.28), rr(-0.55, 0.55)); o.scale.set(r, h, r); o.updateMatrix(); shards.push(o.matrix.clone());
      shardCol.push(C.cyan.clone().lerp(C.violet, THREE.MathUtils.clamp(hue + rr(-0.25, 0.25), 0, 1)));
    }
  };
  for (let i = 0; i < 90; i++) {                                       // along the lane, 6-60 m out
    const s = rr(S0 + 10, S1 - 20), f = frame(s), side = R() < 0.5 ? -1 : 1, off = side * (f.p.y > 2 ? rr(10, 40) : rr(route.widthAt(s) / 2 + 5, 60));
    const x = f.p.x + f.right.x * off, z = f.p.z + f.right.z * off, sc = rr(1.2, 3.6);
    if (!clear(x, z, sc, 3) || !free(x, z, sc)) continue;
    grove(x, 0, z, sc, 4 + Math.floor(R() * 6), (s - S0) / (S1 - S0));
  }
  for (const [x, z] of pillars) if (R() < 0.7) grove(x + rr(-9, 9), 0, z + rr(-9, 9), rr(3, 6), 7, R());   // big ones at pillar feet
  if (hand) for (let i = 0; i < 3; i++) grove(hand.x + rr(-4, 4), hand.y + rr(-2, 2), hand.z + rr(-3, 3), 1.6, 4, 0.9);
  {
    const im = new THREE.InstancedMesh(shardGeo, MAT.crystal, shards.length);
    shards.forEach((m, i) => { im.setMatrixAt(i, m); im.setColorAt(i, shardCol[i]); });
    im.instanceColor.needsUpdate = true; im.computeBoundingSphere(); group.add(im);
  }

  // ---------------- 8. floating glyph monoliths
  const monoliths = [];
  for (const s of [430, 610, 700, 820, 980, 1060]) {
    const f = frame(s), side = s % 2 ? 1 : -1, off = side * rr(28, 48);
    const x = f.p.x + f.right.x * off, z = f.p.z + f.right.z * off;
    if (!clear(x, z, 5, 6) || !free(x, z, 6)) continue;
    const g = new THREE.Group(); g.position.set(x, rr(9, 14), z); g.rotation.y = rr(0, 6.28);
    const body = new THREE.Mesh(new THREE.BoxGeometry(3.4, 16, 2.2), MAT.stone); body.castShadow = true; g.add(body);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(2.4, 3, 4), MAT.stone); cap.position.y = 9.5; cap.rotation.y = Math.PI / 4; g.add(cap);
    for (let k = 0; k < 5; k++) { const band = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.18, 2.3), emissive(k % 2 ? C.cyan : C.violet, 2.4)); band.position.y = -5 + k * 2.6; g.add(band); }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.07, 6, 64), glowAdd(C.cyan, 0.85)); ring.rotation.x = Math.PI / 2; ring.position.y = -2; g.add(ring);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(5.6, 0.05, 6, 64), glowAdd(C.violet, 0.7)); ring2.rotation.x = Math.PI / 2 + 0.3; ring2.position.y = 2; g.add(ring2);
    // sand trickling from the underside
    group.add(g); monoliths.push({ g, y0: g.position.y, ph: rr(0, 6.28), ring, ring2 });
    grove(x, 0, z, 2.2, 5, 0.7);
  }

  // ---------------- 9. chase-lit lane beacons (lead the eye, sell the speed)
  const beaconPos = [];
  for (let s = S0 + 6; s < S1 - 4; s += 14) {
    const f = frame(s); if (f.p.y > 1.2) continue;                     // not on the spine bridge
    const half = route.widthAt(s) / 2 + 1.6;
    for (const side of [-1, 1]) beaconPos.push({ p: f.p.clone().addScaledVector(f.right, side * half), s });
  }
  {
    const postG = new THREE.CylinderGeometry(0.12, 0.28, 1.6, 4); postG.translate(0, 0.8, 0);
    const capG = new THREE.OctahedronGeometry(0.26, 0); capG.translate(0, 1.85, 0);
    const posts = new THREE.InstancedMesh(postG, MAT.concDark, beaconPos.length);
    const caps = new THREE.InstancedMesh(capG, new THREE.MeshStandardMaterial({ color: '#111', emissive: '#ffffff', roughness: 0.4 }), beaconPos.length);
    const aS = new Float32Array(beaconPos.length);
    beaconPos.forEach((b, i) => { const m = new THREE.Matrix4().makeTranslation(b.p.x, b.p.y, b.p.z); posts.setMatrixAt(i, m); caps.setMatrixAt(i, m); aS[i] = b.s; });
    caps.geometry.setAttribute('aS', new THREE.InstancedBufferAttribute(aS, 1));
    const capMat = caps.material, uT = { value: 0 };
    capMat.customProgramCacheKey = () => 'ud-beacon';
    capMat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = uT;
      sh.vertexShader = 'attribute float aS; varying float vS;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvS = aS;');
      sh.fragmentShader = 'uniform float uTime; varying float vS;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         float wave = pow(fract(vS / 84.0 - uTime * 0.9), 10.0);
         totalEmissiveRadiance = mix(vec3(.25,.9,1.), vec3(1.,.55,.2), step(.5, fract(vS / 168.0))) * (0.35 + 3.2 * wave);`);
    };
    posts.castShadow = true; group.add(posts, caps);
    clocks.push(uT);
  }

  // ---------------- 10. light wells: shafts from the ceiling over key moments
  const shafts = [];
  const shaftMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: { uC: { value: new THREE.Color('#ffe2c0') }, uA: { value: 0.22 }, uTime: { value: 0 } },
    vertexShader: 'varying vec2 vUv; varying float vF; varying vec3 vW; void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vec4 mv=viewMatrix*w; vec3 n=normalize(normalMatrix*normal); vF=abs(dot(n,normalize(-mv.xyz))); gl_Position=projectionMatrix*mv; }',
    fragmentShader: `uniform vec3 uC; uniform float uA, uTime; varying vec2 vUv; varying float vF; varying vec3 vW;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }
      void main(){ float motes = step(.996, h(floor(vW.xz * 2.0 + vec2(0., uTime * .6)) + floor(vW.y * 1.5)));
        gl_FragColor = vec4(uC * (uA * pow(vF, 1.6) * (0.25 + 0.75 * vUv.y) + motes * .5 * vF), 1.); }`,
  });
  for (const s of [410, 768, 1040]) {
    const f = frame(s), x = f.p.x + f.right.x * (s === 768 ? 8 : 0), z = f.p.z + f.right.z * (s === 768 ? 8 : 0);
    const o = new THREE.Mesh(new THREE.CylinderGeometry(6, 13, CEIL, 4, 1, true), shaftMat); o.position.set(x, CEIL / 2, z); o.rotation.y = Math.PI / 4; group.add(o); shafts.push(o);
    const well = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.MeshBasicMaterial({ color: '#fff6e6', fog: false, toneMapped: false })); well.rotation.x = Math.PI / 2; well.position.set(x, CEIL - 0.1, z); group.add(well);
    for (const k of [-1, 1]) for (const kk of [-1, 1]) concDark.add(v3(x + k * 7.5, CEIL - 3, z + kk * 7.5), [3, 6, 3]);   // well frame
    const pool = new THREE.Mesh(new THREE.CircleGeometry(12, 40), glowAdd('#ffd9b0', 0.18)); pool.rotation.x = -Math.PI / 2; pool.position.set(x, f.p.y + 0.06, z); group.add(pool);
  }

  // ---------------- 11. spores drifting near crystals and in the shafts
  const N = 1400, sp = new Float32Array(N * 3), seed = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const s = rr(S0, S1), f = frame(s), off = rr(-70, 70);
    sp.set([f.p.x + f.right.x * off, rr(0.5, 22), f.p.z + f.right.z * off], i * 3); seed[i] = R() * 100;
  }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); sg.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const sporeMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `attribute float seed; uniform float uTime; varying float vA; varying vec3 vC;
      void main(){ vec3 p = position; float t = uTime * .35 + seed;
        p += vec3(sin(t * 1.3) * 2.5, sin(t * .7) * 1.6 + mod(uTime * .4 + seed, 6.0) - 3.0, cos(t * 1.1) * 2.5);
        vec4 mv = modelViewMatrix * vec4(p, 1.); gl_PointSize = (2.2 + fract(seed) * 3.0) * 60.0 / max(1., -mv.z);
        vA = (.5 + .5 * sin(uTime * 2.0 + seed * 7.0)) * smoothstep(90., 20., -mv.z);
        vC = mix(vec3(.4,.95,1.), vec3(.75,.5,1.), fract(seed * 3.7)); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: 'varying float vA; varying vec3 vC; void main(){ float d = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vC * vA * (1. - d) * 1.4, 1.); }',
  });
  const spores = new THREE.Points(sg, sporeMat); spores.frustumCulled = false; group.add(spores);

  // ---------------- assemble the instanced box sets
  group.add(conc.build(MAT.conc), concDark.build(MAT.concDark));
  if (relic.m.length) group.add(relic.build(MAT.stone));
  if (relicGlowM.m.length) group.add(relicGlowM.build(emissive(C.magenta, 3.2)));
  for (const [b, m] of [[slitC, MAT.slitC], [slitA, MAT.slitA], [panel, MAT.panel], [steel, MAT.steel]]) if (b.m.length) { const im = b.build(m); if (m !== MAT.steel) im.castShadow = false; group.add(im); }

  // a few coloured light pools (real lights, cheap count)
  for (const [s, off, col] of [[455, -18, C.cyan], [610, 22, C.violet], [1000, -24, C.cyan], [1095, 30, C.violet]]) {
    const f = frame(s), l = new THREE.PointLight(col, 260, 70, 2); l.position.copy(f.p).addScaledVector(f.right, off).add(v3(0, 6, 0)); group.add(l);
  }

  let t = 0;
  return {
    group,
    update(dt, s) {
      group.visible = s > S0 - 200 && s < S1 + 260;
      if (!group.visible) return;
      t += dt;
      for (const c of clocks) c.value = t;
      sporeMat.uniforms.uTime.value = t; shaftMat.uniforms.uTime.value = t;
      for (const M of monoliths) {
        M.g.position.y = M.y0 + Math.sin(t * 0.6 + M.ph) * 0.9; M.g.rotation.y += dt * 0.05;
        M.ring.rotation.z += dt * 0.4; M.ring2.rotation.z -= dt * 0.25;
      }
    },
  };
}
