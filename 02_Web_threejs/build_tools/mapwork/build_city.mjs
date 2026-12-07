// city.js detail layer (exported from the browser) -> city_ue.glb + confetti_ue.glb
import { Document, NodeIO } from '@gltf-transform/core';
import { KHRMaterialsEmissiveStrength, KHRMaterialsUnlit } from '@gltf-transform/extensions';
import fs from 'fs';
const d = JSON.parse(fs.readFileSync('/home/claude/mapue/city_dump.json'));
const io = new NodeIO().registerExtensions([KHRMaterialsEmissiveStrength, KHRMaterialsUnlit]);
const hx = (h) => { const v = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255); return v.map((x) => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4); };
const ROLE = { CityMat0: 'Marble', CityMat1: 'ConcDark', CityMat2: 'Glass', CityMat3: 'Steel', CityMat4: 'Rock', CityMat5: 'Chrome', CityMat6: 'Concrete', CityMat7: 'Orange',
  CityMat8: 'Liquid', CityMat9: 'Leaf', CityMat10: 'Neon', CityMat11: 'Mound', CityMat12: 'Blades', CityMat13: 'GlowOrange', PortalSwirl: 'PortalSwirl', CityMat14: 'PortalFrame',
  CityMat15: 'GlowGold', CityMat16: 'Cubes', CityMat17: 'Spheres', CityMat18: 'Spheres', CityMat19: 'Spheres', CityMat20: 'Spheres', CityMat21: 'Spheres', CityMat22: 'Spheres' };
{
  const doc = new Document(); const buf = doc.createBuffer(); const scene = doc.createScene();
  const merged = new Map();
  for (const b of d.buckets) { const r = ROLE[b.name]; if (!r) continue; if (!merged.has(r)) merged.set(r, { mat: b.mat, P: [], N: [], C: [], U: [] }); const m = merged.get(r); m.P = m.P.concat(b.P); m.N = m.N.concat(b.N); m.C = m.C.concat(b.C); m.U = m.U.concat(b.U); }
  for (const [role, b] of merged) {
    const mat = doc.createMaterial('City_' + role);
    const c = b.mat.color ? hx(b.mat.color) : [1, 1, 1];
    mat.setBaseColorFactor([...c, b.mat.transparent && role !== 'Cubes' ? b.mat.opacity : 1]);
    mat.setMetallicFactor(b.mat.metal); mat.setRoughnessFactor(b.mat.rough);
    if (b.mat.emissive && b.mat.emissive !== '#000000') { mat.setEmissiveFactor(hx(b.mat.emissive)); if (b.mat.emissiveIntensity !== 1) mat.setExtension('KHR_materials_emissive_strength', doc.createExtension(KHRMaterialsEmissiveStrength).createEmissiveStrength().setEmissiveStrength(b.mat.emissiveIntensity)); }
    if (b.mat.transparent && role !== 'Cubes') mat.setAlphaMode('BLEND');
    if (b.mat.type === 'MeshBasicMaterial' || role === 'PortalSwirl') mat.setExtension('KHR_materials_unlit', doc.createExtension(KHRMaterialsUnlit).createUnlit());
    mat.setDoubleSided(true);
    const prim = doc.createPrimitive().setMaterial(mat)
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(b.P)).setBuffer(buf))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(b.N.map((v, i, a) => v))).setBuffer(buf))
      .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(b.U)).setBuffer(buf));
    if (b.C.length) prim.setAttribute('COLOR_0', doc.createAccessor().setType('VEC3').setArray(new Float32Array(b.C)).setBuffer(buf));
    scene.addChild(doc.createNode('City_' + role).setMesh(doc.createMesh('City_' + role).addPrimitive(prim)));
    console.log(role, b.P.length / 9);
  }
  await io.write('/home/claude/mapue/city_ue.glb', doc);
}
{ // confetti: one quad per piece, animated by a world-position-offset material
  const c = d.special.confetti, N = c.aC.length / 4;
  const P = new Float32Array(N * 12), U0 = new Float32Array(N * 8), U1 = new Float32Array(N * 8), U2 = new Float32Array(N * 8), U3 = new Float32Array(N * 8), C = new Float32Array(N * 12), Nm = new Float32Array(N * 12), I = new Uint32Array(N * 6);
  const corners = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];
  for (let i = 0; i < N; i++) {
    for (let k = 0; k < 4; k++) {
      const v = i * 4 + k, [cx, cy] = corners[k];
      P.set([c.aC[i * 4] + cx * 0.01, c.aC[i * 4 + 1] + cy * 0.01, c.aC[i * 4 + 2]], v * 3);   // 1 cm footprint so the importer keeps the triangles
      Nm.set([0, 0, 1], v * 3);
      U0.set([cx, cy], v * 2); U1.set([c.aC[i * 4 + 3], c.aS[i * 4 + 2]], v * 2); U2.set([c.aS[i * 4], c.aS[i * 4 + 1]], v * 2); U3.set([c.aS[i * 4 + 3], 0], v * 2);
      C.set([c.aCol[i * 3], c.aCol[i * 3 + 1], c.aCol[i * 3 + 2]], v * 3);
    }
    I.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
  }
  const doc = new Document(); const buf = doc.createBuffer();
  const mat = doc.createMaterial('City_Confetti').setDoubleSided(true);
  const A = (t, a) => doc.createAccessor().setType(t).setArray(a).setBuffer(buf);
  const prim = doc.createPrimitive().setMaterial(mat).setIndices(A('SCALAR', I)).setAttribute('POSITION', A('VEC3', P)).setAttribute('NORMAL', A('VEC3', Nm))
    .setAttribute('TEXCOORD_0', A('VEC2', U0)).setAttribute('TEXCOORD_1', A('VEC2', U1)).setAttribute('TEXCOORD_2', A('VEC2', U2)).setAttribute('TEXCOORD_3', A('VEC2', U3)).setAttribute('COLOR_0', A('VEC3', C));
  doc.createScene().addChild(doc.createNode('City_Confetti').setMesh(doc.createMesh('City_Confetti').addPrimitive(prim)));
  await io.write('/home/claude/mapue/confetti_ue.glb', doc);
  console.log('confetti', N);
}
