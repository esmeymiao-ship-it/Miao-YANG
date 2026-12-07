// STRATA flying enemies: cave bats (river + desert) and city drones (web race/combat.js droneFactory).
// Authored in UE-local metres (X forward = towards the rider, Y right, Z up), written to glTF as three (x, y=Z, z=Y).
//   Enemy_BatBody, Enemy_BatWingIn (shoulder at origin, reaches +Y), Enemy_BatWingOut (elbow at origin), Enemy_BatEyes
//   Enemy_DroneBody, Enemy_DroneRotor (spins about Z, centred), Enemy_DroneSpikes
import { Document, NodeIO } from '@gltf-transform/core';
const io = new NodeIO();
const doc = new Document(); const buf = doc.createBuffer(); const scene = doc.createScene();
const M = (name, rgb, emissive = null, metal = 0, rough = 0.6) => {
  const m = doc.createMaterial(name).setBaseColorFactor([...rgb, 1]).setMetallicFactor(metal).setRoughnessFactor(rough).setDoubleSided(true);
  if (emissive) m.setEmissiveFactor(emissive); return m;
};
const mats = {
  fur: M('Enemy_Fur', [1, 1, 1]), wing: M('Enemy_Wing', [1, 1, 1]), glow: M('Enemy_Glow', [0.2, 1, 1], [0.2, 1, 1]),
  hull: M('Enemy_Hull', [0.16, 0.17, 0.2], null, 0.8, 0.35), plate: M('Enemy_Plate', [0.6, 0.61, 0.65], null, 0.5, 0.5),
  rim: M('Enemy_Rim', [0.1, 0.9, 1], [0.1, 0.9, 1]), eye: M('Enemy_Eye', [1, 0.1, 0.15], [1, 0.1, 0.15]), dark: M('Enemy_Dark', [0.03, 0.03, 0.035], null, 0.3, 0.5),
};
class Mesh {
  constructor(name) { this.name = name; this.parts = new Map(); }
  part(mat) { if (!this.parts.has(mat)) this.parts.set(mat, { P: [], N: [], U: [], C: [], I: [] }); return this.parts.get(mat); }
  vert(mat, v, n, uv = [0, 0], col = [1, 1, 1]) { const p = this.part(mat); p.P.push(v[0], v[2], v[1]); p.N.push(n[0], n[2], n[1]); p.U.push(...uv); p.C.push(...col, 1); return p.P.length / 3 - 1; }
  // triangles are written with flipped winding because the axis swap mirrors them (all materials are two-sided anyway)
  tri(mat, a, b, c) { this.part(mat).I.push(a, c, b); }
  flat(mat, pts, col) {      // convex polygon, one normal
    const a = pts[0], b = pts[1], c = pts[2];
    const e1 = b.map((v, i) => v - a[i]), e2 = c.map((v, i) => v - a[i]);
    let n = [e1[1]*e2[2]-e1[2]*e2[1], e1[2]*e2[0]-e1[0]*e2[2], e1[0]*e2[1]-e1[1]*e2[0]]; const l = Math.hypot(...n) || 1; n = n.map((v) => v / l);
    const ids = pts.map((p, i) => this.vert(mat, p, n, [0, 0], Array.isArray(col[0]) ? col[i] : col));
    for (let i = 1; i < ids.length - 1; i++) this.tri(mat, ids[0], ids[i], ids[i + 1]);
  }
  ellipsoid(mat, c, r, seg = 16, ring = 10, shade = null) {
    const base = [];
    for (let j = 0; j <= ring; j++) { const th = j / ring * Math.PI;
      for (let i = 0; i <= seg; i++) { const ph = i / seg * Math.PI * 2;
        const n = [Math.cos(th), Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph)];
        const v = [c[0] + n[0] * r[0], c[1] + n[1] * r[1], c[2] + n[2] * r[2]];
        const nn = [n[0] / r[0], n[1] / r[1], n[2] / r[2]], l = Math.hypot(...nn);
        base.push(this.vert(mat, v, nn.map((q) => q / l), [i / seg, j / ring], shade ? shade(n) : [1, 1, 1])); } }
    for (let j = 0; j < ring; j++) for (let i = 0; i < seg; i++) { const a = j * (seg + 1) + i, b = a + seg + 1;
      this.tri(mat, base[a], base[b], base[a + 1]); this.tri(mat, base[a + 1], base[b], base[b + 1]); }
  }
  tube(mat, path, r, sides = 6, col = [1, 1, 1]) {
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i], b = path[i + 1]; let t = b.map((v, k) => v - a[k]); const l = Math.hypot(...t); t = t.map((v) => v / l);
      let u = Math.abs(t[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
      let v = [t[1]*u[2]-t[2]*u[1], t[2]*u[0]-t[0]*u[2], t[0]*u[1]-t[1]*u[0]]; const lv = Math.hypot(...v); v = v.map((q) => q / lv);
      u = [v[1]*t[2]-v[2]*t[1], v[2]*t[0]-v[0]*t[2], v[0]*t[1]-v[1]*t[0]];
      const rr = Array.isArray(r) ? [r[i], r[i + 1]] : [r, r];
      const ids = [];
      for (const [c, R] of [[a, rr[0]], [b, rr[1]]]) for (let k = 0; k <= sides; k++) { const g = k / sides * Math.PI * 2;
        const n = [0, 1, 2].map((j) => u[j] * Math.cos(g) + v[j] * Math.sin(g)); ids.push(this.vert(mat, c.map((q, j) => q + n[j] * R), n, [k / sides, 0], col)); }
      for (let k = 0; k < sides; k++) { const p = ids[k], q = ids[k + 1], s = ids[sides + 1 + k], w = ids[sides + 2 + k]; this.tri(mat, p, s, q); this.tri(mat, q, s, w); }
    }
  }
  box(mat, c, s, rotX = 0) {
    const h = s.map((v) => v / 2), cr = Math.cos(rotX), sr = Math.sin(rotX);
    const R = (p) => [p[0], p[1] * cr - p[2] * sr, p[1] * sr + p[2] * cr];
    const P = (x, y, z) => { const q = R([x * h[0], y * h[1], z * h[2]]); return [c[0] + q[0], c[1] + q[1], c[2] + q[2]]; };
    const F = [[[1,-1,-1],[1,1,-1],[1,1,1],[1,-1,1]],[[-1,1,-1],[-1,-1,-1],[-1,-1,1],[-1,1,1]],[[-1,1,-1],[1,1,-1],[1,1,1],[-1,1,1]].reverse(),
      [[-1,-1,-1],[1,-1,-1],[1,-1,1],[-1,-1,1]],[[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]],[[-1,1,-1],[1,1,-1],[1,-1,-1],[-1,-1,-1]]];
    for (const f of F) this.flat(mat, f.map(([x, y, z]) => P(x, y, z)), [1, 1, 1]);
  }
  torus(mat, c, R, r, seg = 28, sides = 8) {
    const P = []; for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2; P.push([c[0] + Math.cos(a) * R, c[1] + Math.sin(a) * R, c[2]]); }
    this.tube(mat, P, r, sides);
  }
  cone(mat, base, tip, r, sides = 8) { this.tube(mat, [base, tip], [r, 0.001], sides); }
  emit() {
    // make every triangle's winding agree with its vertex normals (two-sided materials flip the normal on back faces)
    for (const p of this.parts.values()) for (let t = 0; t < p.I.length; t += 3) {
      const [a, b, c] = [p.I[t], p.I[t + 1], p.I[t + 2]];
      const A = [p.P[a * 3], p.P[a * 3 + 1], p.P[a * 3 + 2]], B = [p.P[b * 3], p.P[b * 3 + 1], p.P[b * 3 + 2]], C = [p.P[c * 3], p.P[c * 3 + 1], p.P[c * 3 + 2]];
      const e1 = B.map((q, i) => q - A[i]), e2 = C.map((q, i) => q - A[i]);
      const f = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const n = [0, 1, 2].map((i) => p.N[a * 3 + i] + p.N[b * 3 + i] + p.N[c * 3 + i]);
      if (f[0] * n[0] + f[1] * n[1] + f[2] * n[2] < 0) { p.I[t + 1] = c; p.I[t + 2] = b; }
    }
    const mesh = doc.createMesh(this.name);
    const A = (t, a) => doc.createAccessor().setType(t).setArray(a).setBuffer(buf);
    for (const [mat, p] of this.parts) mesh.addPrimitive(doc.createPrimitive().setMaterial(mat).setIndices(A('SCALAR', new Uint32Array(p.I)))
      .setAttribute('POSITION', A('VEC3', new Float32Array(p.P))).setAttribute('NORMAL', A('VEC3', new Float32Array(p.N)))
      .setAttribute('TEXCOORD_0', A('VEC2', new Float32Array(p.U))).setAttribute('COLOR_0', A('VEC4', new Float32Array(p.C))));
    scene.addChild(doc.createNode(this.name).setMesh(mesh));
  }
}

// ---------------------------------------------------------------- bat (body ~0.4 m long; wingspan ~1.6 m)
{ const m = new Mesh('Enemy_BatBody');
  const belly = (n) => { const k = 0.55 + 0.45 * Math.max(0, n[2]); return [k, k * 0.95, k * 0.9]; };   // lighter back, darker belly
  m.ellipsoid(mats.fur, [-0.02, 0, 0], [0.17, 0.085, 0.08], 16, 10, belly);
  m.ellipsoid(mats.fur, [0.16, 0, 0.035], [0.075, 0.068, 0.062], 14, 8, belly);           // head
  m.ellipsoid(mats.fur, [0.225, 0, 0.02], [0.035, 0.03, 0.025], 10, 6, () => [0.45, 0.4, 0.4]);   // snout
  for (const s of [-1, 1]) {
    m.flat(mats.wing, [[0.14, s * 0.03, 0.08], [0.18, s * 0.05, 0.08], [0.13, s * 0.085, 0.22]], [[0.5, 0.45, 0.45], [0.5, 0.45, 0.45], [0.9, 0.8, 0.8]]);   // ears
    m.tube(mats.fur, [[-0.12, s * 0.04, -0.05], [-0.2, s * 0.06, -0.1], [-0.24, s * 0.06, -0.09]], 0.01, 4, [0.3, 0.3, 0.3]);    // legs
    m.tube(mats.fur, [[0.21, s * 0.012, -0.005], [0.205, s * 0.016, -0.035]], [0.006, 0.001], 4, [0.95, 0.92, 0.85]);              // fangs
  }
  m.flat(mats.wing, [[-0.17, 0, 0], [-0.3, 0.07, -0.03], [-0.34, 0, -0.04], [-0.3, -0.07, -0.03]], [0.7, 0.6, 0.6]);   // tail membrane
  m.emit(); }
{ const m = new Mesh('Enemy_BatEyes');
  for (const s of [-1, 1]) m.ellipsoid(mats.glow, [0.215, s * 0.032, 0.055], [0.014, 0.016, 0.014], 8, 6);
  m.emit(); }
// inner wing: shoulder (0,0,0) -> elbow E; membrane back to the flank
const E = [-0.04, 0.34, 0.02];
{ const m = new Mesh('Enemy_BatWingIn');
  m.tube(mats.fur, [[0, 0, 0], [-0.01, 0.17, 0.02], E], [0.02, 0.016, 0.013], 5, [0.35, 0.33, 0.33]);
  m.tube(mats.glow, [[0.0, 0.02, 0.012], [-0.01, 0.17, 0.032], [E[0], E[1], E[2] + 0.012]], 0.004, 3);
  const back = [[-0.21, 0.32, 0], [-0.25, 0.2, -0.01], [-0.23, 0.08, -0.02], [-0.17, 0.0, -0.02]];
  const pts = [[0.02, 0, 0], E, ...back];
  const col = [[0.55, 0.5, 0.5], [0.55, 0.5, 0.5], [0.9, 0.8, 0.8], [1, 0.9, 0.9], [0.95, 0.85, 0.85], [0.7, 0.6, 0.6]];
  m.flat(mats.wing, pts, col);
  m.emit(); }
// outer wing: elbow at origin, four fingers, scalloped trailing edge
{ const m = new Mesh('Enemy_BatWingOut');
  const tips = [[0.06, 0.46, 0.01], [-0.1, 0.5, 0], [-0.27, 0.36, -0.01], [-0.3, 0.12, -0.01]];
  const join = [-0.17, 0.0, -0.02];       // inner wing's trailing corner, seen from the elbow
  for (const t of tips) {
    const mid = [t[0] * 0.45, t[1] * 0.45, t[2] * 0.45 + 0.01];
    m.tube(mats.fur, [[0, 0, 0], mid, t], [0.011, 0.007, 0.003], 4, [0.35, 0.33, 0.33]);
    m.tube(mats.glow, [[0, 0, 0.008], [mid[0], mid[1], mid[2] + 0.008], [t[0], t[1], t[2] + 0.004]], [0.0035, 0.003, 0.001], 3);
  }
  const ring = [...tips, join];
  for (let i = 0; i < ring.length - 1; i++) {
    const a = ring[i], b = ring[i + 1];
    const sc = [(a[0] + b[0]) / 2 * 0.72, (a[1] + b[1]) / 2 * 0.72, (a[2] + b[2]) / 2];     // scallop pulled in towards the elbow
    m.flat(mats.wing, [[0, 0, 0], a, sc], [[0.6, 0.5, 0.5], [0.6, 0.5, 0.5], [1, 0.9, 0.9]]);
    m.flat(mats.wing, [[0, 0, 0], sc, b], [[0.6, 0.5, 0.5], [1, 0.9, 0.9], [0.6, 0.5, 0.5]]);
  }
  m.flat(mats.fur, [[0.0, 0.0, 0.0], [0.08, 0.04, 0.01], [0.04, 0.0, 0.0]], [0.4, 0.38, 0.38]);   // thumb claw
  m.emit(); }

// ---------------------------------------------------------------- drone (web droneFactory, unscaled; the game scales it 1.6 / heavy 2.3)
{ const m = new Mesh('Enemy_DroneBody');
  m.ellipsoid(mats.hull, [0, 0, 0], [0.605, 0.55, 0.3], 24, 14);
  m.ellipsoid(mats.plate, [-0.05, 0, 0.17], [0.38, 0.3, 0.16], 18, 10);                                     // dorsal plate
  m.ellipsoid(mats.dark, [0.44, 0, -0.02], [0.16, 0.2, 0.16], 12, 8);                                       // eye socket
  for (const s of [-1, 1]) {
    m.box(mats.plate, [-0.05, s * 0.5, 0.02], [0.42, 0.95, 0.06], s * 0.18);                                // fins
    m.torus(mats.rim, [-0.05, s * 1.25, 0.1], 0.32, 0.045, 32, 8);                                         // rotor rings
    m.tube(mats.dark, [[-0.05, s * 1.25, 0.1], [-0.05, s * 1.25, -0.02]], 0.05, 6);                       // rotor hub
    m.box(mats.dark, [-0.05, s * 1.25, 0.04], [0.06, 0.6, 0.03]);                                         // ring strut
  }
  m.box(mats.dark, [0.22, 0, -0.3], [0.36, 0.14, 0.12]);                                                     // gun pod
  m.tube(mats.dark, [[0.38, 0, -0.3], [0.62, 0, -0.32]], 0.03, 6);                                          // barrel
  m.tube(mats.dark, [[-0.4, 0.12, 0.25], [-0.55, 0.16, 0.6]], [0.012, 0.004], 4);                         // antennae
  m.tube(mats.dark, [[-0.4, -0.12, 0.25], [-0.52, -0.2, 0.5]], [0.012, 0.004], 4);
  m.box(mats.rim, [-0.6, 0, 0.0], [0.04, 0.3, 0.05]);                                                        // tail light bar
  m.emit(); }
{ const m = new Mesh('Enemy_DroneEye');
  m.ellipsoid(mats.eye, [0.56, 0, -0.02], [0.16, 0.16, 0.16], 14, 10);
  m.emit(); }
{ const m = new Mesh('Enemy_DroneRotor');
  for (const a of [0, Math.PI]) m.box(mats.dark, [Math.cos(a) * 0.14, Math.sin(a) * 0.14, 0], [0.28, 0.05, 0.012], 0.25);
  m.emit(); }
{ const m = new Mesh('Enemy_DroneSpikes');
  for (const s of [-1, 1]) m.cone(mats.plate, [0.5, s * 0.32, -0.08], [1.0, s * 0.32, -0.08], 0.09, 6);
  m.emit(); }

await io.write('/mnt/user-data/outputs/ue/map/enemies_ue.glb', doc);
console.log('enemies_ue.glb', doc.getRoot().listMeshes().map((m) => m.getName()).join(' '));
