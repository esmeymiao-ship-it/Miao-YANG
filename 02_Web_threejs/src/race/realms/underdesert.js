// 02 UNDER DESERT — "relic meadow" detail layer, generated in code on top of
// the exported map, rendered as a gaussian-splat / scan capture.
// Reference: overcast blue-grey air; cobalt monoliths glowing like water;
// white porous bone-coral growing around them; chains with beads and liquid
// chrome hanging from above; ruined stone pillars; grass and yellow flowers
// creeping over the sand; floating capture annotations.
// (The earlier neon pass is kept in underdesert_neon.js.)
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { patch } from '../map.js';
import { SplatBuilder, splatMaterial } from '../splat.js';
import { buildDust } from './dust.js';

const S0 = 288, S1 = 1174;
const CEIL = 78.4;
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

// colour of each surface in the capture (base colours, light is baked on top)
const SURF = {
  Sand: '#a99f90', PackedSand: '#8f877b', 'ECO Windblown dune': '#b1a796', Bone: '#e6e2d8', BoneShadowed: '#c9c3b6', 'ECO Weathered bone': '#e3ded2',
  CaveWall: '#6c6a6c', Concrete: '#8d8b88', 'S2 Boardformed Concrete.001': '#8f8c88', CeilingDark: '#4a4b52', Rust: '#7c4a36',
  'ECO Mural rock': '#77716b', 'ECO Mutant bark': '#4c4640', 'ECO Creature shell': '#6d665f', 'ECO Mineral crust': '#cfcabd', 'S2 Wet Basalt': '#44464b',
  'ECO Fossil cavities': '#2a2826', 'ECO Deep teal stems': '#3f5a4c', 'ECO Ancient ochre pigment': '#a0704a', 'S2 Oxidized Pipe': '#7a4a38',
  ud_stone: '#8b8986', ud_bone: '#ece9e1', ud_dark: '#55565a',
};
const SKIP = /Lamp|Amber|Beacon|Guide|Hazard|Cyan|bioluminescence|Acid|leaves|Sun|Monorail|Windows|Checkpoint|Finish|Glow/i;

function stoneMat(color = '#5d5d5f') { const m = new THREE.MeshStandardMaterial({ color, roughness: 0.95 }); m.userData.splat = 'ud_stone'; return m; }
// cobalt monolith: deep blue glass with a rippling, cloth-like light inside
function cobaltMat(u) {
  const m = new THREE.MeshStandardMaterial({ color: '#0a1240', roughness: 0.25, metalness: 0.1, emissive: '#ffffff' });
  patch(m, 'ud-cobalt', /* glsl */`
    vec3 n = normalize(vWN);
    vec3 tng = abs(n.y) > .5 ? vec3(1., 0., 0.) : normalize(vec3(n.z, 0., -n.x));
    float hx = dot(vWP, tng), hy = vWP.y;
    float w = sin(hy * 7.0 + sin(hx * 1.7 + uTime * .7) * 2.2 + uTime * 1.1) * .5 + .5;
    float w2 = sin(hx * 5.0 - hy * 2.0 + sin(hy * .9 - uTime * .5) * 3.0) * .5 + .5;
    float fine = sin(hy * 60.0 + w * 6.0) * .5 + .5;
    float c = fbm3(vec3(hx * .35, hy * .35, uTime * .15));
    float k = .45 + .55 * (w * .55 + w2 * .3 + c * .4) * (.75 + .25 * fine);
    vec3 V = normalize(cameraPosition - vWP);
    float edge = pow(1.0 - abs(dot(n, V)), 3.0);
    diffuseColor.rgb = vec3(.02, .03, .1);
    totalEmissiveRadiance = mix(vec3(.05, .16, 1.0), vec3(.35, .55, 1.0), w * c) * k * 3.0 + vec3(.2, .35, 1.) * edge * 1.5;
  `, u);
  return m;
}

export function buildUnderDesert(scene, route, renderer, mapRoot) {
  const group = new THREE.Group(); group.name = 'realm:underdesert'; scene.add(group);
  const R = rng(20261124), rr = (a, b) => a + (b - a) * R();
  const clocks = [];
  const pmrem = new THREE.PMREMGenerator(renderer), env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const samples = [];
  for (let s = S0 - 60; s <= S1 + 120; s += 3) { const p = route.pointAt(s); samples.push({ s, x: p.x, y: p.y, z: p.z, half: route.widthAt(s) / 2 }); }
  const near = (x, z) => { let b = null, bd = 1e9; for (const q of samples) { const d = (q.x - x) ** 2 + (q.z - z) ** 2; if (d < bd) { bd = d; b = q; } } return { q: b, d: Math.sqrt(bd) }; };
  const clear = (x, z, r, margin = 4) => { const { q, d } = near(x, z); return d - q.half - r > margin; };
  const frame = (s) => route.frameAt(s);
  const busy = [[-63, -526, 22], [57, -701, 22], [90, -650, 45], [3, -309, 14]];
  const free = (x, z, r) => busy.every(([bx, bz, br]) => Math.hypot(x - bx, z - bz) > br + r);
  const zTop = route.pointAt(S0 - 40).z, zBot = route.pointAt(S1 + 60).z;
  const inRegion = (p) => p.z < zTop + 30 && p.z > zBot - 30 && Math.abs(p.x) < 380 && p.y < CEIL + 3;

  // ground heightfield (1 m cells) rasterised from the exported sand meshes, so things sit on the dunes
  const HF = (() => {
    const x0 = -380, z0 = zBot - 40, W = 760, D = Math.ceil(zTop + 40 - z0), h = new Float32Array(W * D).fill(-1e9);
    const GROUND = new Set(['Sand', 'PackedSand', 'ECO Windblown dune', 'ECO Mineral crust']);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    mapRoot.traverse((o) => {
      if (!o.isMesh || !GROUND.has(o.material.name)) return;
      o.updateMatrixWorld(true);
      const P = o.geometry.attributes.position, I = o.geometry.index, n = I ? I.count / 3 : P.count / 3;
      for (let t = 0; t < n; t++) {
        a.fromBufferAttribute(P, I ? I.getX(t * 3) : t * 3).applyMatrix4(o.matrixWorld);
        b.fromBufferAttribute(P, I ? I.getX(t * 3 + 1) : t * 3 + 1).applyMatrix4(o.matrixWorld);
        c.fromBufferAttribute(P, I ? I.getX(t * 3 + 2) : t * 3 + 2).applyMatrix4(o.matrixWorld);
        const minX = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x) - x0)), maxX = Math.min(W - 1, Math.ceil(Math.max(a.x, b.x, c.x) - x0));
        const minZ = Math.max(0, Math.floor(Math.min(a.z, b.z, c.z) - z0)), maxZ = Math.min(D - 1, Math.ceil(Math.max(a.z, b.z, c.z) - z0));
        if (minX > maxX || minZ > maxZ) continue;
        const det = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z); if (Math.abs(det) < 1e-9) continue;
        for (let iz = minZ; iz <= maxZ; iz++) for (let ix = minX; ix <= maxX; ix++) {
          const px = ix + x0, pz = iz + z0;
          const l1 = ((b.z - c.z) * (px - c.x) + (c.x - b.x) * (pz - c.z)) / det, l2 = ((c.z - a.z) * (px - c.x) + (a.x - c.x) * (pz - c.z)) / det, l3 = 1 - l1 - l2;
          if (l1 < -0.01 || l2 < -0.01 || l3 < -0.01) continue;
          const y = l1 * a.y + l2 * b.y + l3 * c.y, k = iz * W + ix; if (y > h[k] && y < 40) h[k] = y;
        }
      }
    });
    return (x, z) => {
      const fx = x - x0, fz = z - z0, ix = Math.floor(fx), iz = Math.floor(fz);
      if (ix < 0 || iz < 0 || ix >= W - 1 || iz >= D - 1) return 0;
      const g = (i, j) => { const v = h[j * W + i]; return v < -1e8 ? 0 : v; }, tx = fx - ix, tz = fz - iz;
      return (g(ix, iz) * (1 - tx) + g(ix + 1, iz) * tx) * (1 - tz) + (g(ix, iz + 1) * (1 - tx) + g(ix + 1, iz + 1) * tx) * tz;
    };
  })();
  const sb = new SplatBuilder({ seed: 99 });
  const C = new THREE.Color();
  const anchors = [];

  const MAT = { stone: stoneMat(), dark: stoneMat('#5b5c61'), chain: new THREE.MeshStandardMaterial({ color: '#b8bcc4', metalness: 1, roughness: 0.25, envMap: env }),
    chrome: new THREE.MeshStandardMaterial({ color: '#d9dde4', metalness: 1, roughness: 0.04, envMap: env, envMapIntensity: 1.3 }) };
  MAT.dark.userData.splat = 'ud_dark';
  const uCob = { uTime: { value: 0 } }; clocks.push(uCob.uTime);
  const cobalt = cobaltMat(uCob);

  // ---------------- 1. ruined stone pillars and toppled blocks
  const ruins = [];
  for (let s = S0; s < S1; s += 34) {
    const f = frame(s);
    for (const side of [-1, 1]) {
      if (R() < 0.35) continue;
      const off = side * rr(30, 160), x = f.p.x + f.right.x * off, z = f.p.z + f.right.z * off, w = rr(3.5, 8);
      if (!clear(x, z, w, 6) || !free(x, z, w)) continue;
      const h = R() < 0.2 ? rr(40, 70) : rr(6, 26);
      ruins.push({ x, z, w, d: w * rr(0.7, 1.3), h, tilt: [rr(-0.08, 0.08), rr(0, 3.14), rr(-0.08, 0.08)] });
      if (R() < 0.4) ruins.push({ x: x + rr(-6, 6), z: z + rr(-6, 6), w: w * 0.7, d: w * 0.5, h: rr(1.2, 3), tilt: [rr(-0.6, 0.6), rr(0, 3.14), rr(1.2, 1.5)] });
    }
  }
  {
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), MAT.stone, ruins.length);
    ruins.forEach((r, i) => { const o = new THREE.Object3D(); o.position.set(r.x, HF(r.x, r.z) + r.h / 2 - 1.5, r.z); o.rotation.set(...r.tilt); o.scale.set(r.w, r.h, r.d); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
    im.castShadow = im.receiveShadow = true; im.computeBoundingSphere(); group.add(im);
  }

  // ---------------- 2. cobalt monolith groups (tall / mid / small), each a landmark
  const groups = [], glows = [];
  for (const [s, off] of [[340, -26], [455, 24], [560, -30], [660, 30], [800, -34], [905, 28], [1010, -30], [1110, 32]]) {
    const f = frame(s); let x = f.p.x + f.right.x * off, z = f.p.z + f.right.z * off;
    for (let tries = 0; tries < 6 && !(clear(x, z, 10, 4) && free(x, z, 10)); tries++) { x += f.right.x * Math.sign(off) * 8; z += f.right.z * Math.sign(off) * 8; }
    const yaw = Math.atan2(f.t.x, f.t.z) + rr(-0.5, 0.5);
    const g = { x, z, yaw, s, members: [] };
    for (const [w, h, d, ox, oz] of [[4.2, 17, 1.3, 0, 0], [3.2, 10.5, 1.2, -6.2, 2.2], [2.4, 7.2, 1.1, 5.6, -1.4]]) {
      const c = new THREE.Vector3(ox, h / 2 - 0.6, oz).applyAxisAngle(v3(0, 1, 0), yaw).add(v3(x, 0, z)); c.y += HF(c.x, c.z);
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), cobalt); m.position.copy(c); m.rotation.y = yaw + rr(-0.15, 0.15); group.add(m);
      const fr = new THREE.Mesh(new THREE.BoxGeometry(w + 0.25, h + 0.2, d * 0.6), MAT.dark); fr.position.copy(c); fr.rotation.copy(m.rotation); group.add(fr);
      g.members.push({ c, w, h, d });
    }
    { const glow = new THREE.Mesh(new THREE.CircleGeometry(16, 40), new THREE.MeshBasicMaterial({ color: '#2f55ff', transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false })); glow.rotation.x = -Math.PI / 2; glow.position.set(x, HF(x, z) + 0.15, z); glow.userData.ground = true; group.add(glow); glows.push(glow); }
    groups.push(g);
    anchors.push({ pos: v3(x, 18, z), label: `MONOLITH-${String(groups.length).padStart(2, '0')}`, sub: `x ${x.toFixed(0)}  y ${(-z).toFixed(0)}` });
  }

  // ---------------- 3. bone-coral lattice (points): branching stems with porous webs
  const boneC = new THREE.Color(SURF.ud_bone);
  const hash = (a, b, c, k1, k2, k3) => { const h = Math.sin(a * k1 + b * k2 + c * k3) * 43758.5453; return h - Math.floor(h); };
  const cell = (p) => {
    const s = 0.9, ix = Math.floor(p.x / s), iy = Math.floor(p.y / s), iz = Math.floor(p.z / s); let best = 9;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      const f = hash(ix + a, iy + b, iz + c, 127.1, 311.7, 74.7), f2 = hash(ix + a, iy + b, iz + c, 269.5, 183.3, 246.1);
      best = Math.min(best, Math.hypot(p.x - (ix + a + f) * s, p.y - (iy + b + f2) * s, p.z - (iz + c + (f + f2) / 2) * s));
    }
    return best / s;
  };
  const coralTubes = [], coralWebs = [];
  const coral = (root, height, spread, density = 60) => {
    const stems = [];
    const grow = (p, dir, len, r, depth) => {
      const pts = [p.clone()]; let q = p.clone(); const d = dir.clone();
      for (let i = 0, n = Math.ceil(len / 0.5); i < n; i++) {
        d.add(v3(rr(-0.25, 0.25), rr(-0.05, 0.12), rr(-0.25, 0.25))).normalize();
        q = q.clone().addScaledVector(d, 0.5); pts.push(q);
        if (depth < 3 && R() < 0.09) grow(q, d.clone().add(v3(rr(-1, 1), rr(0.2, 0.8), rr(-1, 1))).normalize(), len * rr(0.35, 0.6), r * 0.65, depth + 1);
      }
      stems.push({ pts, r });
    };
    for (let i = 0, n = 3 + Math.floor(R() * 4); i < n; i++) {
      const a = R() * 6.283, p = root.clone().add(v3(Math.cos(a) * spread * R(), 0, Math.sin(a) * spread * R()));
      grow(p, v3(Math.cos(a) * 0.4, 1, Math.sin(a) * 0.4).normalize(), height * rr(0.5, 1), rr(0.18, 0.4), 0);
    }
    for (const st of stems) if (st.pts.length > 2) {
      const curve = new THREE.CatmullRomCurve3(st.pts);
      const tube = new THREE.TubeGeometry(curve, Math.max(4, st.pts.length * 2), st.r * 0.75, 6, false);
      const P = tube.attributes.position, nSeg = Math.max(4, st.pts.length * 2);   // taper towards the tip
      for (let i = 0; i < P.count; i++) { const seg = Math.floor(i / 7) / nSeg, c = curve.getPointAt(Math.min(1, seg)); const k = 1 - seg * 0.8; P.setXYZ(i, c.x + (P.getX(i) - c.x) * k, c.y + (P.getY(i) - c.y) * k, c.z + (P.getZ(i) - c.z) * k); }
      tube.computeVertexNormals(); coralTubes.push(tube.toNonIndexed());
    }
    for (const st of stems) st.pts.forEach((p, i) => {
      const r = st.r * (1 - i / st.pts.length * 0.75), ring = Math.max(3, Math.round(r * density * 0.6));
      for (let k = 0; k < ring; k++) { const a = k / ring * 6.283 + R(); sb.push(p.clone().add(v3(Math.cos(a) * r, rr(-0.25, 0.25), Math.sin(a) * r)), C.copy(boneC).multiplyScalar(0.85 + R() * 0.25), 0.2, 0); }
    });
    for (let i = 0; i < stems.length; i++) for (let j = i + 1; j < stems.length; j++) {
      const A = stems[i].pts, B = stems[j].pts, L = Math.min(A.length, B.length);
      for (let k = 0; k < L - 1; k++) {
        if (A[k].distanceTo(B[k]) > 3.2) continue;
        { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...A[k].toArray(), ...B[k].toArray(), ...B[k + 1].toArray(), ...A[k].toArray(), ...B[k + 1].toArray(), ...A[k + 1].toArray()], 3)); g.computeVertexNormals(); coralWebs.push(g); }
        for (let m = 0; m < density * 0.9; m++) {
          const t = R(), u = R(), p = A[k].clone().lerp(B[k], t).lerp(A[k + 1].clone().lerp(B[k + 1], t), u);
          const w = cell(p); if (w < 0.42) continue;
          sb.push(p, C.copy(boneC).multiplyScalar(0.8 + 0.25 * Math.min(1, (w - 0.42) * 3)), 0.17, 0);
        }
      }
    }
    for (const st of stems) { const tip = st.pts[st.pts.length - 1]; for (let k = 0; k < 10; k++) sb.push(tip.clone().add(v3(0, k * 0.08, 0)), boneC, 0.1, 0); }
  };
  for (const g of groups) for (const m of g.members) {
    coral(m.c.clone().setY(HF(m.c.x, m.c.z) - 0.2), m.h * rr(0.55, 0.9), Math.max(m.w, 2.5) * 0.9);
    { const p = m.c.clone().add(v3(rr(-5, 5), 0, rr(-5, 5))); p.y = HF(p.x, p.z) - 0.2; coral(p, rr(2, 5), 2.5); }
  }

  // ---------------- 4. chains with beads, hanging from the ceiling into the fog
  const rods = [], beads = [];
  const chain = (x, z, bottom) => {
    const len = CEIL - 0.5 - bottom;
    rods.push(new THREE.Matrix4().compose(v3(x, bottom + len / 2, z), new THREE.Quaternion(), v3(1, len, 1)));
    for (let y = bottom; y < CEIL - 4; y += rr(4, 7)) beads.push(new THREE.Matrix4().compose(v3(x, y, z), new THREE.Quaternion(), v3(1, 1, 1).multiplyScalar(y === bottom ? 1.3 : rr(0.5, 1))));
  };
  for (const g of groups) for (let i = 0; i < 6; i++) { const a = R() * 6.28, r = rr(4, 14); chain(g.x + Math.cos(a) * r, g.z + Math.sin(a) * r, rr(9, 30)); }
  for (let i = 0; i < 40; i++) {
    const s = rr(S0, S1), f = frame(s), off = rr(-30, 30), x = f.p.x + f.right.x * off, z = f.p.z + f.right.z * off;
    const { q, d } = near(x, z); chain(x, z, d < q.half + 4 ? q.y + rr(12, 22) : rr(6, 30));
  }
  {
    const rodG = new THREE.CylinderGeometry(0.045, 0.045, 1, 5, 1, true);
    const rodMat = MAT.chain.clone();
    // fake chain links: alternating bright/dark bands along the rod
    patch(rodMat, 'ud-chainrod', 'diffuseColor.rgb *= .55 + .45 * step(.5, fract(vWP.y / .29));');
    for (const [geo, list, mat] of [[rodG, rods, rodMat], [new THREE.SphereGeometry(0.28, 12, 8), beads, MAT.chain]]) {
      const im = new THREE.InstancedMesh(geo, mat, list.length); list.forEach((m, i) => im.setMatrixAt(i, m)); im.computeBoundingSphere(); group.add(im);
    }
  }

  // ---------------- 5. liquid chrome dripping from the ceiling
  const dripGeos = [];
  const drip = (x, z, len, r) => {
    const prof = [];
    for (let i = 0; i <= 28; i++) { const t = i / 28; prof.push(new THREE.Vector2(Math.max(0.02, r * (1 - t) ** 1.6 + r * 0.72 * Math.exp(-((t - 0.95) ** 2) / 0.002)), -t * len)); }
    prof.push(new THREE.Vector2(0.001, -len - 0.15));
    const g = new THREE.LatheGeometry(prof, 18); g.translate(x, CEIL - 0.2, z); dripGeos.push(g.toNonIndexed());
  };
  const blob = (x, z, r) => {
    const g = new THREE.SphereGeometry(r, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2 + 0.6); g.scale(1, 0.45, 1); g.rotateX(Math.PI); g.translate(x, CEIL + r * 0.2, z);
    const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const n = Math.sin(p.getX(i) * 0.7) * Math.cos(p.getZ(i) * 0.6); p.setY(i, p.getY(i) - Math.abs(n) * r * 0.25); }
    g.computeVertexNormals(); dripGeos.push(g.toNonIndexed());
  };
  for (const g of groups) {
    const cx = g.x + rr(-6, 6), cz = g.z + rr(-6, 6), r = rr(7, 12); blob(cx, cz, r);
    for (let i = 0; i < 9; i++) { const a = R() * 6.28, rad = R() * r * 0.8; drip(cx + Math.cos(a) * rad, cz + Math.sin(a) * rad, rr(4, 26) * (i === 0 ? 1.6 : 1), rr(0.6, 1.8)); }
  }
  group.add(new THREE.Mesh(mergeGeometries(dripGeos), MAT.chrome));

  // ---------------- 6. relics: guardian head and stone hand
  {
    const f = frame(545), base = f.p.clone().addScaledVector(f.right, -42); base.y = HF(base.x, base.z) - 8;
    const yaw = Math.atan2(f.right.x, f.right.z) + 0.9, q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.12, yaw, -0.08));
    const head = new THREE.Group(); head.position.copy(base); head.quaternion.copy(q); head.scale.setScalar(1.35); group.add(head);
    const part = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = m.receiveShadow = true; head.add(m); return m; };
    const helm = new THREE.SphereGeometry(1, 40, 24); helm.scale(12, 14, 12.5);
    part(helm, MAT.stone, 0, 14, -1);
    part(new THREE.BoxGeometry(19, 13, 6), MAT.stone, 0, 10, 8.2, -0.08);
    part(new THREE.BoxGeometry(16.5, 2.6, 2), MAT.dark, 0, 14.2, 11.2);
    part(new THREE.BoxGeometry(15.4, 1.1, 0.6), cobalt, 0, 14.2, 12.3);
    part(new THREE.BoxGeometry(2.2, 9, 24), MAT.stone, 0, 26, -1, 0.1);
    for (const sx of [-1, 1]) { part(new THREE.CylinderGeometry(4.2, 4.2, 2.4, 32), MAT.dark, sx * 12, 13, 0, 0, 0, Math.PI / 2); part(new THREE.BoxGeometry(2, 8, 9), MAT.stone, sx * 9.5, 4.5, 7, 0, sx * 0.25); }
    anchors.push({ pos: base.clone().add(v3(0, 36, 0)), label: 'RELIC / GUARDIAN', sub: 'scan 0.62' });
    coral(base.clone().add(v3(12, 6, 8)), 8, 6);
  }
  {
    const f = frame(1095), base = f.p.clone().addScaledVector(f.right, 46); base.y = HF(base.x, base.z) - 2;
    const yaw = Math.atan2(f.t.x, f.t.z) + 2.4, q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.35, yaw, 0.1));
    const P = (x, y, z) => base.clone().add(v3(x, y, z).applyQuaternion(q));
    const segs = [];
    const limb = (a, b, r) => { const d = b.clone().sub(a), g = new THREE.CapsuleGeometry(r, Math.max(0.1, d.length() - r * 2), 4, 10); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(v3(0, 1, 0), d.normalize())); g.translate(...a.clone().lerp(b, 0.5).toArray()); segs.push(g.toNonIndexed()); };
    limb(P(0, -4, 0), P(0, 10, 0), 5.2);
    const palm = new THREE.BoxGeometry(13, 12, 5.5); palm.applyQuaternion(q); palm.translate(...P(0, 15, 0).toArray()); segs.push(palm.toNonIndexed());
    [-4.8, -1.6, 1.6, 4.8].forEach((x, i) => {
      const len = [8, 9.5, 9, 7][i], curl = [0.5, 0.25, 0.35, 0.6][i]; let a = P(x, 21, 0); const dir = v3(0, 1, 0);
      for (let k = 0; k < 3; k++) { dir.applyAxisAngle(v3(1, 0, 0), curl); const b = a.clone().add(dir.clone().multiplyScalar(len / 3 * (1 - k * 0.12)).applyQuaternion(q)); limb(a, b, 1.25 - k * 0.2); a = b; }
    });
    group.add(Object.assign(new THREE.Mesh(mergeGeometries(segs), MAT.stone), { castShadow: true, receiveShadow: true }));
    anchors.push({ pos: P(0, 30, 0), label: 'RELIC / HAND', sub: `x ${base.x.toFixed(0)}  y ${(-base.z).toFixed(0)}` });
    coral(P(0, 6, 3), 9, 5);
  }

  // ---------------- 7. grass, yellow flowers, mossy rocks over the sand (points)
  const grassC = [new THREE.Color('#5f8a3e'), new THREE.Color('#82a84f'), new THREE.Color('#4b7033'), new THREE.Color('#9cbc62')];
  const flowerC = new THREE.Color('#ecc94a'), whiteF = new THREE.Color('#f2efe4');
  const blades = [], flowers = [];
  const meadow = (cx, cz, radius, count) => {
    const tufts = Math.round(Math.PI * radius * radius * 2.6);
    for (let i = 0; i < tufts; i++) {
      const a = R() * 6.283, r = radius * Math.pow(R(), 0.65), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      const { q, d } = near(x, z); if (d < q.half + 0.8) continue;
      const h = rr(0.5, 1.25) * (1.15 - r / radius * 0.7);
      const gy = HF(x, z);
      blades.push([x, z, h, R() * 6.28, R(), gy]);
      if (R() < 0.35) flowers.push([x + rr(-0.2, 0.2), gy + h * rr(0.4, 0.75), z + rr(-0.2, 0.2), R() < 0.85]);
    }
    for (let i = 0; i < count * 0.35; i++) {
      const a = R() * 6.283, r = radius * Math.sqrt(R()), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      const { q, d } = near(x, z); if (d < q.half + 0.6) continue;
      const h = rr(0.25, 0.9) * (1 - r / radius * 0.5), col = grassC[Math.floor(R() * grassC.length)];
      const gy = HF(x, z);
      for (let k = 0; k < 4; k++) sb.push(v3(x + rr(-0.05, 0.05), gy + h * k / 4, z + rr(-0.05, 0.05)), C.copy(col).multiplyScalar(0.55 + k * 0.1), 0.06, 0);
      if (R() < 0.07) sb.push(v3(x, gy + h + 0.05, z), R() < 0.8 ? flowerC : whiteF, 0.08, R() < 0.15 ? 1 : 0);
    }
  };
  for (const g of groups) meadow(g.x, g.z, 14, 6400);
  for (let i = 0; i < 26; i++) { const s = rr(S0, S1), f = frame(s), off = (R() < 0.5 ? -1 : 1) * rr(16, 80), x = f.p.x + f.right.x * off, z = f.p.z + f.right.z * off; if (clear(x, z, 8, 2) && free(x, z, 8)) meadow(x, z, rr(5, 10), 2600); }
  for (let s = S0 + 20; s < S1 - 20; s += 45) {
    const f = frame(s); if (f.p.y > 1.2) continue;
    for (const side of [-1, 1]) if (R() < 0.6) { const off = side * (route.widthAt(s) / 2 + rr(2, 9)); meadow(f.p.x + f.right.x * off, f.p.z + f.right.z * off, rr(3, 6), 1400); }
  }
  {
    const rocks = [], rg = new THREE.IcosahedronGeometry(1, 1), P = rg.attributes.position;
    for (let i = 0; i < P.count; i++) { const n = 1 + Math.sin(P.getX(i) * 3.1) * 0.12 + Math.cos(P.getZ(i) * 2.7) * 0.1; P.setXYZ(i, P.getX(i) * n, P.getY(i) * n * 0.6, P.getZ(i) * n); }
    rg.computeVertexNormals();
    for (const g of groups) for (let i = 0; i < 14; i++) {
      const a = R() * 6.28, r = rr(5, 22), x = g.x + Math.cos(a) * r, z = g.z + Math.sin(a) * r, sz = rr(0.6, 2.2);
      if (!clear(x, z, sz, 1)) continue;
      const gy = HF(x, z); const o = new THREE.Object3D(); o.position.set(x, gy + sz * 0.15, z); o.rotation.set(0, R() * 6, 0); o.scale.set(sz * rr(1, 1.8), sz, sz); o.updateMatrix(); rocks.push(o.matrix.clone());
      for (let k = 0; k < 60 * sz; k++) { const t = R() * 6.28, rad = sz * Math.sqrt(R()) * 0.9; sb.push(v3(x + Math.cos(t) * rad * 1.3, gy + sz * 0.55 + rr(0, 0.15), z + Math.sin(t) * rad), C.set(R() < 0.5 ? '#4f6b3c' : '#7c946a'), 0.12, 0); }
    }
    const im = new THREE.InstancedMesh(rg, MAT.dark, rocks.length); rocks.forEach((m, i) => im.setMatrixAt(i, m)); im.computeBoundingSphere(); group.add(im);
  }

  {
    // a tuft = 12 thin tapered blades leaning outwards; colour darkens at the root
    const bg = new THREE.BufferGeometry(); const pos = [], col = [];
    for (let b = 0; b < 8; b++) {
      const a = b / 8 * 6.283 + Math.random() * 0.4, lean = 0.12 + Math.random() * 0.35, hgt = 0.55 + Math.random() * 0.45, w = 0.025 + Math.random() * 0.02;
      const ox = Math.cos(a) * 0.08, oz = Math.sin(a) * 0.08, px = -Math.sin(a) * w, pz = Math.cos(a) * w;
      pos.push(ox - px, 0, oz - pz, ox + px, 0, oz + pz, ox + Math.cos(a) * lean, hgt, oz + Math.sin(a) * lean);
      col.push(0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 1, 1, 1);
    }
    bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); bg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); bg.computeVertexNormals();
    const gm = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), uW = { value: 0 }; clocks.push(uW);
    gm.onBeforeCompile = (sh) => { sh.uniforms.uTime = uW; sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      `#include <begin_vertex>
       vec4 ip = instanceMatrix * vec4(0., 0., 0., 1.);
       float sway = sin(uTime * 1.6 + ip.x * .35 + ip.z * .27) * .18 + sin(uTime * 3.1 + ip.x) * .05;
       transformed.x += sway * position.y; transformed.z += sway * .6 * position.y;`); };
    gm.customProgramCacheKey = () => 'ud-grass';
    const gim = new THREE.InstancedMesh(bg, gm, blades.length), o = new THREE.Object3D(), gc = new THREE.Color();
    blades.forEach(([x, z, h, rot, c, gy], i) => {
      o.position.set(x, gy - 0.05, z); o.rotation.set(rr(-0.15, 0.15), rot, rr(-0.15, 0.15)); o.scale.set(h * 1.2, h, h * 1.2); o.updateMatrix(); gim.setMatrixAt(i, o.matrix);
      gim.setColorAt(i, gc.copy(grassC[Math.floor(c * grassC.length)]).multiplyScalar(1.1));
    });
    gim.instanceColor.needsUpdate = true; gim.computeBoundingSphere(); gim.userData.noSplat = true; group.add(gim);
    const fim = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.06, 0), new THREE.MeshStandardMaterial({ color: '#f1cf4f', emissive: '#6b5410', roughness: 0.6 }), flowers.length);
    flowers.forEach(([x, y, z, yel], i) => { fim.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, y, z)); if (!yel) fim.setColorAt(i, gc.set('#f4f1ea')); });
    if (fim.instanceColor) fim.instanceColor.needsUpdate = true; fim.computeBoundingSphere(); fim.userData.noSplat = true; group.add(fim);
    console.info(`[underdesert] ${blades.length} grass blades, ${flowers.length} flowers`);
  }

  // ---------------- 8. half-buried rib arches
  {
    const arc = new THREE.TorusGeometry(1, 0.06, 8, 28, Math.PI * 0.82), list = [];
    for (let i = 0; i < 40; i++) {
      const s = rr(S0, S1), f = frame(s), side = R() < 0.5 ? -1 : 1, off = side * rr(40, 190), sz = rr(10, 30);
      const x = f.p.x + f.right.x * off, z = f.p.z + f.right.z * off;
      if (!clear(x, z, sz, 8) || !free(x, z, sz)) continue;
      const o = new THREE.Object3D(); o.position.set(x, -sz * 0.18, z); o.rotation.set(rr(-0.2, 0.2), rr(0, Math.PI), rr(-0.25, 0.25)); o.scale.set(sz, sz * rr(0.9, 1.3), sz * rr(0.8, 1.4)); o.updateMatrix(); list.push(o.matrix.clone());
    }
    const m = stoneMat('#9d9a92'); m.userData.splat = 'ud_bone';
    const im = new THREE.InstancedMesh(arc, m, list.length); list.forEach((x, i) => im.setMatrixAt(i, x)); im.computeBoundingSphere(); group.add(im);
  }

  // ---------------- 9. lane beacons: cool white chase lights
  const beaconPos = [];
  for (let s = S0 + 6; s < S1 - 4; s += 14) { const f = frame(s); if (f.p.y > 1.2) continue; const half = route.widthAt(s) / 2 + 1.6; for (const side of [-1, 1]) beaconPos.push({ p: f.p.clone().addScaledVector(f.right, side * half), s }); }
  {
    const postG = new THREE.CylinderGeometry(0.06, 0.12, 1.4, 4); postG.translate(0, 0.7, 0);
    const capG = new THREE.SphereGeometry(0.14, 10, 8); capG.translate(0, 1.5, 0);
    const posts = new THREE.InstancedMesh(postG, MAT.dark, beaconPos.length);
    const capMat = new THREE.MeshStandardMaterial({ color: '#111', emissive: '#ffffff' }), uT = { value: 0 }; clocks.push(uT);
    const caps = new THREE.InstancedMesh(capG, capMat, beaconPos.length), aS = new Float32Array(beaconPos.length);
    beaconPos.forEach((b, i) => { const m = new THREE.Matrix4().makeTranslation(b.p.x, b.p.y, b.p.z); posts.setMatrixAt(i, m); caps.setMatrixAt(i, m); aS[i] = b.s; });
    caps.geometry.setAttribute('aS', new THREE.InstancedBufferAttribute(aS, 1));
    capMat.customProgramCacheKey = () => 'ud-beacon2';
    capMat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = uT;
      sh.vertexShader = 'attribute float aS; varying float vS;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvS = aS;');
      sh.fragmentShader = 'uniform float uTime; varying float vS;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\nfloat wave = pow(fract(vS / 84.0 - uTime * 0.9), 10.0);\ntotalEmissiveRadiance = vec3(.75, .85, 1.) * (0.3 + 3.0 * wave);');
    };
    posts.userData.noSplat = true; group.add(posts, caps);
  }

  // ---------------- 10. white motes and a few yellow fireflies
  const N = 1600, sp = new Float32Array(N * 3), seed = new Float32Array(N);
  for (let i = 0; i < N; i++) { const s = rr(S0, S1), f = frame(s), off = rr(-50, 50); sp.set([f.p.x + f.right.x * off, rr(0.3, 14), f.p.z + f.right.z * off], i * 3); seed[i] = R() * 100; }
  const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); mg.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const moteMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: { value: 0 } },
    vertexShader: `#include <common>
      #include <logdepthbuf_pars_vertex>
      attribute float seed; uniform float uTime; varying float vA; varying vec3 vC;
      void main(){ vec3 p = position; float t = uTime * .3 + seed;
        p += vec3(sin(t * 1.3) * 1.5, sin(t * .7) * 1.0, cos(t * 1.1) * 1.5);
        vec4 mv = modelViewMatrix * vec4(p, 1.); gl_PointSize = (1.5 + fract(seed) * 2.5) * 50.0 / max(1., -mv.z) + 1.0;
        vA = pow(.5 + .5 * sin(uTime * (1.5 + fract(seed * 7.) * 3.) + seed * 9.0), 3.0) * smoothstep(80., 15., -mv.z);
        vC = fract(seed * 3.7) < .3 ? vec3(1., .85, .45) : vec3(.9, .95, 1.); gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `#include <common>
      #include <logdepthbuf_pars_fragment>
      varying float vA; varying vec3 vC; void main(){
        #include <logdepthbuf_fragment>
        float d = length(gl_PointCoord - .5) * 2.; if (d > 1.) discard; gl_FragColor = vec4(vC * vA * (1. - d) * 1.6, 1.); }`,
  });
  const motes = new THREE.Points(mg, moteMat); motes.frustumCulled = false; group.add(motes);

  {
    const boneMat = new THREE.MeshStandardMaterial({ color: '#efebe3', roughness: 0.7, emissive: '#3a3833', side: THREE.DoubleSide });
    patch(boneMat, 'ud-coral', /* glsl */`
      // porous bone: worley cells punched out of the web
      vec3 pp = vWP * 1.25; vec3 ip = floor(pp), fp = fract(pp); float md = 9.0;
      for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
        vec3 o = vec3(x, y, z); vec3 r = o + vec3(h31(ip + o), h31(ip + o + 17.0), h31(ip + o + 31.0)) - fp; md = min(md, dot(r, r)); }
      if (sqrt(md) > 0.56 && uHoles > 0.5) discard;
      diffuseColor.rgb *= .85 + .2 * smoothstep(.3, .56, sqrt(md));
    `, { uHoles: { value: 1 } });
    const tubeMat = new THREE.MeshStandardMaterial({ color: '#efebe3', roughness: 0.7, emissive: '#3a3833' });
    if (coralTubes.length) { const cm = new THREE.Mesh(mergeGeometries(coralTubes), tubeMat); cm.castShadow = true; cm.userData.noSplat = true; group.add(cm); }
    if (coralWebs.length) { const wm = new THREE.Mesh(mergeGeometries(coralWebs), boneMat); wm.castShadow = true; wm.userData.noSplat = true; group.add(wm); }
  }

  // ---------------- 11. points: coral webs, grass and moss only (crisp meshes everywhere else)
  const t0 = performance.now();
  // wind-blown sand, dust clouds and a few dust devils off the lane
  const devils = [];
  for (const s of [380, 610, 860, 1060]) {
    const f = frame(s), off = (s % 3 ? 1 : -1) * rr(34, 70), x = f.p.x + f.right.x * off, z = f.p.z + f.right.z * off;
    devils.push({ x, y: HF(x, z), z, h: rr(20, 34) });
  }
  const dust = buildDust(group, { devils });
  const splatMat = splatMaterial();
  group.add(sb.flush(splatMat));
  const count = sb.size.length;
  console.info(`[underdesert] ${count} splats in ${(performance.now() - t0).toFixed(0)} ms`);

  let t = 0;
  return {
    group, anchors, count, splatMat,
    update(dt, s, camera, fog) {
      group.visible = s > S0 - 220 && s < S1 + 280;
      if (!group.visible) return;
      t += dt;
      for (const c of clocks) c.value = t;
      moteMat.uniforms.uTime.value = t; splatMat.uniforms.uTime.value = t;
      if (camera) { const fp = camera.position.clone(); fp.y = Math.max(HF(fp.x, fp.z), route.pointAt(s).y); dust.update(dt, fp, camera, fog); }
      if (fog) { splatMat.uniforms.uFog.value.copy(fog.color); splatMat.uniforms.uFogNear.value = fog.near; splatMat.uniforms.uFogFar.value = fog.far; }
      if (camera) splatMat.uniforms.uScale.value = innerHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    },
  };
}
