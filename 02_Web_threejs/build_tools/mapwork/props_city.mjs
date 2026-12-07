// roadside props for the city: lamp post (post, arm, head, glowing lens) and billboard (two legs, frame, panel)
import { Document, NodeIO } from '@gltf-transform/core';
const io = new NodeIO();
function boxes(doc, buf, name, parts) {   // parts: [{ mat, boxes: [[cx,cy,cz, sx,sy,sz]] , uv: bool }]
  const mesh = doc.createMesh(name);
  for (const p of parts) {
    const P = [], N = [], U = [], I = [];
    for (const [cx, cy, cz, sx, sy, sz] of p.boxes) {
      const faces = [[[1,0,0],[0,1,0],[0,0,1]],[[-1,0,0],[0,1,0],[0,0,-1]],[[0,1,0],[0,0,1],[1,0,0]],[[0,-1,0],[0,0,-1],[1,0,0]],[[0,0,1],[1,0,0],[0,1,0]],[[0,0,-1],[-1,0,0],[0,1,0]]];
      for (const [n, a, b] of faces) {
        const base = P.length / 3;
        const h = [sx / 2, sy / 2, sz / 2];
        const c = [cx + n[0] * h[0], cy + n[1] * h[1], cz + n[2] * h[2]];
        const ea = a.map((v, i) => v * h[i]), eb = b.map((v, i) => v * h[i]);
        for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          P.push(c[0] + ea[0] * u + eb[0] * v, c[1] + ea[1] * u + eb[1] * v, c[2] + ea[2] * u + eb[2] * v);
          N.push(...n); U.push((u + 1) / 2, 1 - (v + 1) / 2);
        }
        I.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    }
    const A = (t, a) => doc.createAccessor().setType(t).setArray(a).setBuffer(buf);
    mesh.addPrimitive(doc.createPrimitive().setMaterial(p.mat).setIndices(A('SCALAR', new Uint32Array(I)))
      .setAttribute('POSITION', A('VEC3', new Float32Array(P))).setAttribute('NORMAL', A('VEC3', new Float32Array(N))).setAttribute('TEXCOORD_0', A('VEC2', new Float32Array(U))));
  }
  return mesh;
}
for (const [file, build] of [
  ['lamp_ue.glb', (doc, buf) => {
    const steel = doc.createMaterial('Prop_Steel').setBaseColorFactor([0.06, 0.06, 0.07, 1]).setMetallicFactor(0.7).setRoughnessFactor(0.45).setDoubleSided(true);
    const lens = doc.createMaterial('Prop_Lamp').setBaseColorFactor([1, 0.8, 0.6, 1]).setEmissiveFactor([1, 0.62, 0.32]).setDoubleSided(true);
    // three.js frame: y up, arm reaches towards -x (over the road when the post stands on the right edge)
    return boxes(doc, buf, 'CityLamp', [
      { mat: steel, boxes: [[0, 2.0, 0, 0.22, 10.0, 0.22], [-1.2, 7.05, 0, 2.6, 0.14, 0.14], [-2.4, 6.9, 0, 0.9, 0.22, 0.42], [0, 7.0, 0, 0.34, 0.3, 0.34]] },
      { mat: lens, boxes: [[-2.4, 6.77, 0, 0.78, 0.04, 0.32]] },
    ]);
  }],
  ['sign_ue.glb', (doc, buf) => {
    const steel = doc.createMaterial('Prop_Steel').setBaseColorFactor([0.05, 0.05, 0.06, 1]).setMetallicFactor(0.6).setRoughnessFactor(0.5).setDoubleSided(true);
    const panel = doc.createMaterial('Prop_SignPanel').setBaseColorFactor([1, 1, 1, 1]).setDoubleSided(true);
    // 10 x 2.5 m panel on two legs; the panel's front faces +z, UV 0..1 across it
    return boxes(doc, buf, 'CitySign', [
      { mat: steel, boxes: [[-3.5, -3.0, -0.3, 0.3, 14, 0.3], [3.5, -3.0, -0.3, 0.3, 14, 0.3], [0, 4.0, -0.18, 10.4, 2.9, 0.2]] },
      { mat: panel, boxes: [[0, 4.0, 0.0, 10.0, 2.5, 0.06]] },
    ]);
  }],
]) {
  const doc = new Document(); const buf = doc.createBuffer();
  const mesh = build(doc, buf);
  doc.createScene().addChild(doc.createNode(mesh.getName()).setMesh(mesh));
  await io.write('/home/claude/mapue/' + file, doc);
  console.log(file);
}
