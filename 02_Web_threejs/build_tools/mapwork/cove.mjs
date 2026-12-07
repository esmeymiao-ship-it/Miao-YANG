import { Document, NodeIO } from '@gltf-transform/core';
const R = 9, rc = 4, H = 18, SEG = 128;
const prof = [];
for (let i = 1; i <= 12; i++) prof.push([R * i / 12, 0]);
for (let i = 1; i <= 16; i++) { const a = (i / 16) * Math.PI / 2; prof.push([R + Math.sin(a) * rc, rc - Math.cos(a) * rc]); }
for (let i = 1; i <= 8; i++) prof.push([R + rc, rc + (H - rc) * i / 8]);
// profile normals (pointing inward/up), in (r, y)
const pn = prof.map(([r, y], j) => {
  const [r0, y0] = j ? prof[j - 1] : [0, 0], [r1, y1] = prof[Math.min(j + 1, prof.length - 1)];
  const tr = r1 - r0, ty = y1 - y0, l = Math.hypot(tr, ty) || 1;
  return [-ty / l, tr / l];   // rotate tangent +90: floor tangent (1,0) -> (0,1) up; wall tangent (0,1) -> (-1,0) inward
});
const pos = [0, 0, 0], nor = [0, 1, 0];
for (let k = 0; k < SEG; k++) {
  const t = 2 * Math.PI * k / SEG, c = Math.cos(t), s = Math.sin(t);
  prof.forEach(([r, y], j) => { pos.push(r * c, y, r * s); nor.push(pn[j][0] * c, pn[j][1], pn[j][0] * s); });
}
const P = prof.length, idx = [], v = (k, j) => 1 + (k % SEG) * P + j;
for (let k = 0; k < SEG; k++) {
  idx.push(0, v(k + 1, 0), v(k, 0));
  for (let j = 0; j < P - 1; j++) { idx.push(v(k, j), v(k + 1, j), v(k + 1, j + 1), v(k, j), v(k + 1, j + 1), v(k, j + 1)); }
}
// winding: check first floor tri faces +Y
const tri = idx.slice(0, 3).map(i => pos.slice(i * 3, i * 3 + 3));
const e1 = tri[1].map((x, i) => x - tri[0][i]), e2 = tri[2].map((x, i) => x - tri[0][i]);
const ny = e1[2] * e2[0] - e1[0] * e2[2];
if (ny < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
const doc = new Document(); const buf = doc.createBuffer();
const prim = doc.createPrimitive()
  .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buf))
  .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(nor)).setBuffer(buf))
  .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx)).setBuffer(buf))
  .setMaterial(doc.createMaterial('M_Cove').setDoubleSided(true));
const mesh = doc.createMesh('StudioCove').addPrimitive(prim);
const node = doc.createNode('StudioCove').setMesh(mesh);
doc.createScene('Scene').addChild(node);
await new NodeIO().write('/mnt/user-data/outputs/ue/garage_cove.glb', doc);
console.log('verts', pos.length / 3, 'tris', idx.length / 3, 'flipped', ny < 0);
