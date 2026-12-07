// STRATA rider, racing style: one-piece leathers (white, black side panels, orange accents), full-face helmet with a
// dark mirrored visor and orange crown stripe, aero hump, knee sliders, gloves, boots. Rigid parts assembled by
// ARiverRider::BuildRider from joint positions (two-bone IK for arms and legs), real-world size (~1.75 m person).
// UE-local metres written to glTF as three (x, y=Z, z=Y). Limbs run along +Z from the joint at the origin, outer side +Y.
import { Document, NodeIO } from '@gltf-transform/core';
const io = new NodeIO();
const doc = new Document(); const buf = doc.createBuffer(); const scene = doc.createScene();
const M = (name, rgb, metal = 0, rough = 0.5) => doc.createMaterial(name).setBaseColorFactor([...rgb, 1]).setMetallicFactor(metal).setRoughnessFactor(rough).setDoubleSided(true);
const mats = { suit: M('Rider_Suit', [1, 1, 1]), helmet: M('Rider_Helmet', [1, 1, 1], 0, 0.15), visor: M('Rider_Visor', [0.02, 0.02, 0.03], 0.8, 0.05), dark: M('Rider_Dark', [0.03, 0.03, 0.035]) };
const W = [0.94, 0.93, 0.9], K = [0.05, 0.05, 0.055], O = [1.0, 0.33, 0.1], G = [0.45, 0.46, 0.5];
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
// lofted body along +Z: rings [z, rx, ry, cx]; col(angle, z, rx, ry) -> rgb. angle 0 = +X (front), PI/2 = +Y
Mesh.prototype.loft = function (mat, rings, col, seg = 20) {
  const ids = [];
  rings.forEach(([z, rx, ry, cx = 0], j) => {
    const row = [];
    for (let i = 0; i <= seg; i++) {
      const a = i / seg * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      const p = [cx + c * rx, s * ry, z];
      let n = [c / rx, s / ry, 0]; const l = Math.hypot(...n); n = n.map((q) => q / l);
      row.push(this.vert(mat, p, n, [i / seg, j / rings.length], col(a, z, rx, ry)));
    }
    ids.push(row);
  });
  for (let j = 0; j < ids.length - 1; j++) for (let i = 0; i < seg; i++) {
    const a = ids[j][i], b = ids[j][i + 1], c = ids[j + 1][i], d = ids[j + 1][i + 1];
    this.tri(mat, a, c, b); this.tri(mat, b, c, d);
  }
  for (const [j, sgn] of [[0, -1], [rings.length - 1, 1]]) {      // caps
    const [z, , , cx = 0] = rings[j]; const ctr = this.vert(mat, [cx, 0, z], [0, 0, sgn], [0.5, 0.5], col(0, z, 1, 1));
    for (let i = 0; i < seg; i++) sgn > 0 ? this.tri(mat, ctr, ids[j][i], ids[j][i + 1]) : this.tri(mat, ctr, ids[j][i + 1], ids[j][i]);
  }
};
// part of an ellipsoid surface: azimuth (around Z, 0 = +X) and elevation ranges in radians
Mesh.prototype.patch = function (mat, c, r, az0, az1, el0, el1, n1 = 16, n2 = 8, colf = () => [1, 1, 1]) {
  const ids = [];
  for (let j = 0; j <= n2; j++) { const el = el0 + (el1 - el0) * j / n2; const row = [];
    for (let i = 0; i <= n1; i++) { const az = az0 + (az1 - az0) * i / n1;
      const n = [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)];
      const nn = [n[0] / r[0], n[1] / r[1], n[2] / r[2]], l = Math.hypot(...nn);
      row.push(this.vert(mat, [c[0] + n[0] * r[0], c[1] + n[1] * r[1], c[2] + n[2] * r[2]], nn.map((q) => q / l), [i / n1, j / n2], colf(n))); }
    ids.push(row); }
  for (let j = 0; j < n2; j++) for (let i = 0; i < n1; i++) { const a = ids[j][i], b = ids[j][i + 1], cc = ids[j + 1][i], d = ids[j + 1][i + 1]; this.tri(mat, a, b, cc); this.tri(mat, b, d, cc); }
};

// ---------------------------------------------------------------- helmet (centre at origin, looking +X)
{ const m = new Mesh('Rider_Helmet');
  const R = [0.155, 0.128, 0.14];
  m.ellipsoid(mats.helmet, [0, 0, 0], R, 28, 18, (n) => {
    if (n[2] < -0.55) return K;                                                  // lower rim
    if (Math.abs(n[1]) < 0.11 && n[0] < 0.75 && n[2] > -0.2) return O;          // crown stripe front to back
    if (Math.abs(n[1]) > 0.11 && Math.abs(n[1]) < 0.16 && n[0] < 0.7 && n[2] > -0.1) return K;   // pin lines
    if (n[0] < -0.2 && n[2] < 0.1 && n[2] > -0.35) return O;                    // rear band
    return W; });
  m.patch(mats.visor, [0.006, 0, 0.004], [0.158, 0.124, 0.138], -1.05, 1.05, -0.32, 0.34, 20, 8);      // visor
  m.patch(mats.dark, [0.004, 0, 0.004], [0.16, 0.126, 0.14], -1.12, 1.12, 0.33, 0.4, 20, 1);           // visor top seal
  m.patch(mats.dark, [0.004, 0, 0.004], [0.16, 0.126, 0.14], -1.12, 1.12, -0.39, -0.32, 20, 1);        // visor bottom seal
  m.ellipsoid(mats.helmet, [0.12, 0, -0.085], [0.05, 0.075, 0.04], 14, 8, () => W);                   // chin bar
  m.box(mats.helmet, [-0.14, 0, 0.075], [0.07, 0.13, 0.022], 0);                                       // rear spoiler
  for (const s of [-1, 1]) m.ellipsoid(mats.dark, [0.03, s * 0.122, -0.01], [0.03, 0.012, 0.03], 10, 6); // visor pivots
  m.ellipsoid(mats.dark, [-0.03, 0, -0.15], [0.07, 0.07, 0.05], 12, 6);                                // collar / neck
  m.emit(); }

// ---------------------------------------------------------------- torso (pelvis at origin, spine +Z to the shoulder line at 0.52, chest +X)
{ const m = new Mesh('Rider_Torso');
  const col = (a, z, rx, ry) => {
    const x = Math.cos(a), y = Math.sin(a);
    if (z < -0.03) return K;                                            // seat patch
    if (Math.abs(y) > 0.95 && z < 0.42) return K;                       // black side panels
    if (x < -0.97 && z > 0.05) return O;                                // orange spine stripe
    if (x > 0.6 && z > 0.18 && z < 0.24) return O;                      // chest band
    if (Math.abs(y) > 0.86 && Math.abs(y) < 0.95 && z > 0.05 && z < 0.42) return O;   // side pin stripe
    return W; };
  m.loft(mats.suit, [[-0.09, 0.08, 0.13], [-0.03, 0.11, 0.16], [0.06, 0.12, 0.17], [0.16, 0.105, 0.15], [0.28, 0.115, 0.17], [0.4, 0.125, 0.2], [0.49, 0.11, 0.205], [0.55, 0.07, 0.16], [0.585, 0.035, 0.07]], col, 64);
  m.ellipsoid(mats.suit, [-0.12, 0, 0.42], [0.07, 0.085, 0.13], 16, 10, (n) => (Math.abs(n[1]) < 0.25 ? O : W));   // aero hump
  for (const s of [-1, 1]) {
    m.ellipsoid(mats.suit, [0, s * 0.2, 0.5], [0.07, 0.06, 0.06], 12, 8, (n) => (n[2] > 0.5 ? K : W));          // shoulder armour
    m.ellipsoid(mats.dark, [0.02, s * 0.12, -0.04], [0.09, 0.07, 0.07], 10, 6);                                    // hips / seat contact
  }
  m.emit(); }

// ---------------------------------------------------------------- limbs (joint at origin, +Z to the next joint; outer side +Y)
function limb(name, L, r0, r1, extra) {
  const m = new Mesh(name);
  const col = (a, z) => { const y = Math.sin(a);
    if (y > 0.9) return K;                        // outer black panel
    if (y > 0.78) return O;                       // orange pin stripe next to it
    return W; };
  m.loft(mats.suit, [[-r0 * 0.6, r0 * 0.75, r0 * 0.75], [0, r0, r0], [L * 0.5, (r0 + r1) / 2, (r0 + r1) / 2], [L, r1, r1], [L + r1 * 0.6, r1 * 0.75, r1 * 0.75]], col, 40);
  extra?.(m, L);
  m.emit();
}
limb('Rider_UpperArm', 0.3, 0.052, 0.044, (m, L) => m.ellipsoid(mats.suit, [0, 0.01, L], [0.05, 0.05, 0.05], 10, 6, () => K));     // elbow armour
limb('Rider_Forearm', 0.25, 0.044, 0.036, (m, L) => {
  m.loft(mats.dark, [[L - 0.04, 0.045, 0.045], [L, 0.05, 0.05], [L + 0.02, 0.045, 0.045]], () => K, 12);                          // gauntlet cuff
  m.ellipsoid(mats.dark, [0.01, 0, L + 0.06], [0.04, 0.05, 0.065], 12, 8);                                                          // glove
  m.box(mats.dark, [0.0, 0.035, L + 0.07], [0.03, 0.02, 0.05], 0);                                                                  // knuckle guard
});
limb('Rider_Thigh', 0.43, 0.085, 0.06, (m, L) => {
  m.box(mats.dark, [0.0, 0.065, L - 0.01], [0.1, 0.03, 0.12], 0);                                                                    // knee slider
  m.box(mats.suit, [0.0, 0.081, L - 0.01], [0.03, 0.004, 0.04], 0);
});
limb('Rider_Shin', 0.42, 0.06, 0.045, (m, L) => {
  m.loft(mats.dark, [[0.14, 0.062, 0.062], [0.2, 0.065, 0.065], [L, 0.055, 0.055], [L + 0.02, 0.05, 0.05]], () => K, 14);           // boot shaft
  m.box(mats.dark, [0.0, 0.055, 0.32], [0.04, 0.02, 0.12], 0);                                                                       // ankle slider
});
// boot foot: ankle at origin, toe towards +X, sole at about -0.07
{ const m = new Mesh('Rider_Boot');
  m.ellipsoid(mats.dark, [0.07, 0, -0.035], [0.13, 0.05, 0.05], 14, 8);
  m.box(mats.dark, [0.06, 0, -0.075], [0.26, 0.09, 0.02], 0);
  m.box(mats.suit, [0.17, 0.045, -0.04], [0.06, 0.012, 0.03], 0);         // toe slider
  m.emit(); }

await io.write('/mnt/user-data/outputs/ue/map/rider_ue.glb', doc);
console.log('rider_ue.glb', doc.getRoot().listMeshes().map((x) => x.getName()).join(' '));
