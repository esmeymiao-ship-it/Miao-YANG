// city detail props, round 2: railings, guardrail, jersey barrier, cables / string lights, wall clutter, ivy, grass, cones
// Authored in UE-local metres (X forward, Y right/out, Z up) and written to glTF as three.js (x, y=Z, z=Y);
// the importer maps three (x, y, z) -> UE (x, z, y) like every other STRATA asset.
import { Document, NodeIO } from '@gltf-transform/core';
const io = new NodeIO();
const doc = new Document(); const buf = doc.createBuffer(); const scene = doc.createScene();
const M = (name, rgb, emissive = null, metal = 0, rough = 0.6) => {
  const m = doc.createMaterial(name).setBaseColorFactor([...rgb, 1]).setMetallicFactor(metal).setRoughnessFactor(rough).setDoubleSided(true);
  if (emissive) m.setEmissiveFactor(emissive); return m;
};
const mats = {
  rail: M('Prop_Rail', [0.35, 0.35, 0.36], null, 0.6, 0.5),
  guard: M('Prop_Guard', [0.5, 0.5, 0.52], null, 0.6, 0.4),
  barrier: M('Prop_Barrier', [0.6, 0.58, 0.55]),
  cable: M('Prop_Cable', [0.02, 0.02, 0.02], null, 0, 0.5),
  bulb: M('Prop_Bulb', [1, 0.8, 0.5], [1, 0.62, 0.32]),
  ac: M('Prop_AC', [0.55, 0.55, 0.52], null, 0.3, 0.6),
  dark: M('Prop_Dark', [0.03, 0.03, 0.035]),
  neon: M('Prop_Neon', [1, 0.2, 0.6], [1, 0.2, 0.6]),
  ivy: M('Prop_Ivy', [1, 1, 1], null, 0, 0.75),
  cone: M('Prop_Cone', [1, 1, 1], null, 0, 0.6),
};
const rnd = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();

class Mesh {
  constructor(name) { this.name = name; this.parts = new Map(); }
  part(mat) { if (!this.parts.has(mat)) this.parts.set(mat, { P: [], N: [], U: [], C: [], I: [] }); return this.parts.get(mat); }
  quad(mat, a, b, c, d, col = [1, 1, 1]) {     // UE-local corners, counter-clockwise
    const p = this.part(mat), base = p.P.length / 3;
    const e1 = [b[0]-a[0], b[1]-a[1], b[2]-a[2]], e2 = [d[0]-a[0], d[1]-a[1], d[2]-a[2]];
    let n = [e1[1]*e2[2]-e1[2]*e2[1], e1[2]*e2[0]-e1[0]*e2[2], e1[0]*e2[1]-e1[1]*e2[0]]; const l = Math.hypot(...n) || 1; n = n.map((v) => v / l);
    [[a, 0, 0], [b, 1, 0], [c, 1, 1], [d, 0, 1]].forEach(([v, u, w]) => { p.P.push(v[0], v[2], v[1]); p.N.push(n[0], n[2], n[1]); p.U.push(u, w); p.C.push(...col, 1); });
    p.I.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  tri(mat, a, b, c, col) { this.quad(mat, a, b, c, c, col); }
  box(mat, cx, cy, cz, sx, sy, sz, col) {
    const x0 = cx - sx/2, x1 = cx + sx/2, y0 = cy - sy/2, y1 = cy + sy/2, z0 = cz - sz/2, z1 = cz + sz/2;
    const q = (a, b, c, d) => this.quad(mat, a, b, c, d, col);
    q([x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1]); q([x1,y1,z0],[x0,y1,z0],[x0,y1,z1],[x1,y1,z1]);
    q([x0,y1,z0],[x0,y0,z0],[x0,y0,z1],[x0,y1,z1]); q([x1,y0,z0],[x1,y1,z0],[x1,y1,z1],[x1,y0,z1]);
    q([x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]); q([x0,y1,z0],[x1,y1,z0],[x1,y0,z0],[x0,y0,z0]);
  }
  tube(mat, path, r, sides = 6, col) {     // path: [[x,y,z]...]
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i], b = path[i + 1]; let t = [b[0]-a[0], b[1]-a[1], b[2]-a[2]]; const l = Math.hypot(...t); t = t.map((v) => v / l);
      let u = Math.abs(t[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
      let v = [t[1]*u[2]-t[2]*u[1], t[2]*u[0]-t[0]*u[2], t[0]*u[1]-t[1]*u[0]]; const lv = Math.hypot(...v); v = v.map((q) => q / lv);
      u = [v[1]*t[2]-v[2]*t[1], v[2]*t[0]-v[0]*t[2], v[0]*t[1]-v[1]*t[0]];
      const ring = (c, k) => { const ang = (k / sides) * Math.PI * 2; return [0, 1, 2].map((j) => c[j] + (u[j] * Math.cos(ang) + v[j] * Math.sin(ang)) * r); };
      for (let k = 0; k < sides; k++) this.quad(mat, ring(a, k), ring(a, k + 1), ring(b, k + 1), ring(b, k), col);
    }
  }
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

// 1. pipe railing, 4 m, sits on a parapet top (z = 0)
{ const m = new Mesh('Prop_Rail4');
  for (const x of [0.05, 2.0]) m.box(mats.rail, x, 0, 0.5, 0.06, 0.06, 1.0);
  m.tube(mats.rail, [[0, 0, 1.0], [4, 0, 1.0]], 0.035, 6); m.tube(mats.rail, [[0, 0, 0.52], [4, 0, 0.52]], 0.022, 6); m.emit(); }
// 2. W-beam guardrail, 4 m, beam on the -Y side (towards the road)
{ const m = new Mesh('Prop_Guard4');
  for (const x of [0.3, 2.3]) m.box(mats.guard, x, 0, 0.38, 0.1, 0.12, 0.76);
  for (const [z, d] of [[0.52, -0.16], [0.6, -0.2], [0.68, -0.16]]) m.box(mats.guard, 2.0, d, z, 4.0, 0.03, 0.1);
  m.emit(); }
// 3. jersey barrier, 3 m
{ const m = new Mesh('Prop_Jersey3');
  const prof = [[-0.3, 0], [0.3, 0], [0.3, 0.08], [0.12, 0.33], [0.08, 0.81], [-0.08, 0.81], [-0.12, 0.33], [-0.3, 0.08]];
  for (let i = 0; i < prof.length; i++) { const a = prof[i], b = prof[(i + 1) % prof.length];
    m.quad(mats.barrier, [0, a[0], a[1]], [3, a[0], a[1]], [3, b[0], b[1]], [0, b[0], b[1]]); }
  for (const x of [0, 3]) for (let i = 1; i < prof.length - 1; i++) m.tri(mats.barrier, [x, ...prof[0]], [x, ...prof[i]], [x, ...prof[i + 1]]);
  m.emit(); }
// 4. cable, 10 m chord along +X, 1 m sag (scale X = span / 10, Z = sag)
{ const m = new Mesh('Prop_Cable10'); const P = [];
  for (let i = 0; i <= 40; i++) { const s = i / 40; P.push([s * 10, 0, -4 * s * (1 - s)]); }
  m.tube(mats.cable, P, 0.022, 5); m.emit(); }
// 5. string lights, 30 m chord, 1 m sag, a bulb every metre
{ const m = new Mesh('Prop_String30'); const P = [];
  for (let i = 0; i <= 90; i++) { const s = i / 90; P.push([s * 30, 0, -4 * s * (1 - s)]); }
  m.tube(mats.cable, P, 0.015, 4);
  for (let i = 1; i < 30; i++) { const s = i / 30, z = -4 * s * (1 - s); m.box(mats.cable, s * 30, 0, z - 0.04, 0.012, 0.012, 0.08); m.box(mats.bulb, s * 30, 0, z - 0.12, 0.07, 0.07, 0.1); }
  m.emit(); }
// 6. AC unit, back on the wall (y = 0), front towards +Y
{ const m = new Mesh('Prop_AC');
  m.box(mats.ac, 0, 0.2, 0, 0.9, 0.36, 0.62); m.box(mats.dark, -0.12, 0.385, 0, 0.5, 0.02, 0.5);
  m.box(mats.dark, 0.32, 0.385, -0.1, 0.12, 0.02, 0.3);
  m.tube(mats.rail, [[0.36, 0.1, -0.31], [0.36, 0.1, -0.7], [0.36, 0.3, -0.9]], 0.012, 4);
  for (const x of [-0.35, 0.35]) m.box(mats.rail, x, 0.2, -0.34, 0.04, 0.4, 0.04);
  m.emit(); }
// 7. neon tube, 6 m tall on two brackets, centred on z = 0
{ const m = new Mesh('Prop_Neon6');
  m.box(mats.neon, 0, 0.22, 0, 0.09, 0.09, 6.0);
  for (const z of [-2.6, 2.6]) m.box(mats.dark, 0, 0.11, z, 0.05, 0.22, 0.05);
  m.emit(); }
// 8. drainpipe, 12 m, hanging down from z = 0
{ const m = new Mesh('Prop_Drain12');
  m.tube(mats.rail, [[0, 0.12, 0], [0, 0.12, -11.6], [0, 0.35, -12.0]], 0.07, 6);
  for (let z = -0.5; z > -12; z -= 2) m.box(mats.rail, 0, 0.06, z, 0.18, 0.12, 0.04);
  m.emit(); }
// 9. ivy curtain: 3 m wide, hangs from z = 0 down to about -4 m, leaves on the +Y side
{ const m = new Mesh('Prop_Ivy');
  const strands = 9;
  for (let k = 0; k < strands; k++) {
    const x0 = (k + rnd() * 0.6) / strands * 3, len = 1.2 + rnd() * 2.8; let x = x0;
    const P = [];
    for (let z = 0; z > -len; z -= 0.25) { x += (rnd() - 0.5) * 0.12; P.push([x, 0.03 + rnd() * 0.03, z]); }
    m.tube(mats.ivy, P, 0.008, 3, [0.18, 0.12, 0.06]);
    for (const p of P) for (let j = 0; j < 4; j++) {
      const g = 0.35 + rnd() * 0.6, col = [0.05 + rnd() * 0.08 * g, 0.12 + 0.18 * g, 0.03 + rnd() * 0.05];
      const s = 0.07 + rnd() * 0.08, cx = p[0] + (rnd() - 0.5) * 0.3, cz = p[2] + (rnd() - 0.5) * 0.25, cy = 0.04 + rnd() * 0.12, a = rnd() * 6.28;
      const ux = Math.cos(a) * s, uz = Math.sin(a) * s;
      m.quad(mats.ivy, [cx - ux, cy, cz - uz], [cx + uz, cy + s * 0.4, cz - ux], [cx + ux, cy, cz + uz], [cx - uz, cy - s * 0.2, cz + ux], col);
    }
  }
  // thicker mat along the top edge
  for (let i = 0; i < 160; i++) { const s = 0.08 + rnd() * 0.08, cx = rnd() * 3, cz = -rnd() * 0.45, cy = 0.04 + rnd() * 0.12, a = rnd() * 6.28, g = rnd();
    const ux = Math.cos(a) * s, uz = Math.sin(a) * s;
    m.quad(mats.ivy, [cx - ux, cy, cz - uz], [cx + uz, cy + s * 0.4, cz - ux], [cx + ux, cy, cz + uz], [cx - uz, cy - s * 0.2, cz + ux], [0.06 + 0.06 * g, 0.16 + 0.16 * g, 0.04]); }
  m.emit(); }
// 10. grass tuft, ~0.5 m
{ const m = new Mesh('Prop_Grass');
  for (let i = 0; i < 26; i++) {
    const a = rnd() * 6.28, h = 0.2 + rnd() * 0.45, w = 0.025 + rnd() * 0.02, lean = 0.1 + rnd() * 0.25;
    const bx = Math.cos(a) * rnd() * 0.12, by = Math.sin(a) * rnd() * 0.12, px = -Math.sin(a) * w, py = Math.cos(a) * w;
    const g = rnd(), base = [0.12 + 0.1 * g, 0.16 + 0.12 * g, 0.06], tip = [0.45 + 0.25 * g, 0.42 + 0.2 * g, 0.18];
    const top = [bx + Math.cos(a) * lean, by + Math.sin(a) * lean, h];
    m.quad(mats.ivy, [bx - px, by - py, 0], [bx + px, by + py, 0], [top[0] + px * 0.2, top[1] + py * 0.2, top[2]], [top[0] - px * 0.2, top[1] - py * 0.2, top[2]], g > 0.5 ? tip : base);
  }
  m.emit(); }
// 11. traffic cone
{ const m = new Mesh('Prop_Cone');
  m.box(mats.dark, 0, 0, 0.02, 0.4, 0.4, 0.04);
  const n = 10;
  for (let k = 0; k < n; k++) { const a0 = k / n * 6.28, a1 = (k + 1) / n * 6.28;
    for (const [z0, z1, r0, r1, white] of [[0.04, 0.3, 0.15, 0.1, 0], [0.3, 0.4, 0.1, 0.08, 1], [0.4, 0.7, 0.08, 0.025, 0]]) {
      const col = white ? [0.85, 0.85, 0.85] : [1, 0.28, 0.04];
      m.quad(mats.cone, [Math.cos(a0) * r0, Math.sin(a0) * r0, z0], [Math.cos(a1) * r0, Math.sin(a1) * r0, z0], [Math.cos(a1) * r1, Math.sin(a1) * r1, z1], [Math.cos(a0) * r1, Math.sin(a0) * r1, z1], col);
    } }
  m.emit(); }

await io.write('/mnt/user-data/outputs/ue/map/props2_ue.glb', doc);
console.log('props2_ue.glb', doc.getRoot().listMeshes().map((m) => m.getName()).join(' '));
