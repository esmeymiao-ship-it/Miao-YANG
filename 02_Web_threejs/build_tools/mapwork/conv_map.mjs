// STRATA four-realm map -> UE-friendly glTF (no meshopt / quantization / webp), plus scatter instance lists
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize, textureCompress, prune, dedup } from '@gltf-transform/functions';
import { MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
import fs from 'fs';
import { mat4, vec3 } from 'gl-matrix';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const A = '/home/claude/strata-web/assets/', O = '/home/claude/mapue/';
const route = JSON.parse(fs.readFileSync(A + 'strata_route.json')).points;   // three coords, 5 m step

async function clean(doc, quality = 90) {
  await doc.transform(dequantize(), textureCompress({ encoder: sharp, targetFormat: 'png', resize: [2048, 2048] }));
  for (const e of doc.getRoot().listExtensionsUsed()) if (/meshopt|quantization|webp|gpu_instancing/.test(e.extensionName)) e.dispose();
}

// lower terrain over the lane (web map.js carveLane), s0..s1, for meshes whose node name matches
function carveLane(doc, s0, s1, pick) {
  const pts = [];
  for (let s = s0; s <= s1; s += 5) { const p = route[Math.min(route.length - 1, Math.round(s / 5))]; pts.push([p[0], p[1], p[2], 6.5]); }
  let moved = 0;
  for (const n of doc.getRoot().listNodes()) {
    if (!n.getMesh() || !pick(n.getName())) continue;
    const M = n.getWorldMatrix(), Mi = mat4.invert([], M), v = [0, 0, 0];
    for (const prim of n.getMesh().listPrimitives()) {
      const acc = prim.getAttribute('POSITION'); const a = acc.getArray().slice();
      for (let i = 0; i < a.length; i += 3) {
        vec3.transformMat4(v, [a[i], a[i + 1], a[i + 2]], M);
        let best = 1e9, q = null;
        for (const p of pts) { const dx = p[0] - v[0], dz = p[2] - v[2], d = dx * dx + dz * dz; if (d < best) { best = d; q = p; } }
        const d = Math.sqrt(best), half = q[3] + 3;
        if (d > half + 9 || v[1] < q[1] - 0.2 || v[1] > q[1] + 18) continue;
        const lim = q[1] - 0.25 + Math.max(0, d - half) * 0.9;
        if (v[1] > lim) { v[1] = lim; const w = vec3.transformMat4([], v, Mi); a[i] = w[0]; a[i + 1] = w[1]; a[i + 2] = w[2]; moved++; }
      }
      acc.setArray(a);
      prim.setAttribute('NORMAL', null);   // UE recomputes
    }
  }
  return moved;
}

// ---------- map (pipe, city, beacon, checkpoint lamps)
{
  const doc = await io.read(A + 'strata_map.glb');
  // drop the material-less boolean cutter
  for (const n of doc.getRoot().listNodes()) { const m = n.getMesh(); if (m && m.listPrimitives().every((p) => !p.getMaterial())) { n.setMesh(null); } }
  await clean(doc); await doc.transform(prune());
  await io.write(O + 'map_ue.glb', doc);
  console.log('map_ue.glb', fs.statSync(O + 'map_ue.glb').size);
}
// ---------- desert static + props
{
  const doc = await io.read(A + 'desert/desert_static.glb');
  await clean(doc);
  console.log('carved', carveLane(doc, 1150, 1300, (nm) => /G_Terrain|G_Dunes/.test(nm)));
  await io.write(O + 'desert_static_ue.glb', doc);
  const p = await io.read(A + 'desert/desert_props.glb'); await clean(p); await io.write(O + 'desert_props_ue.glb', p);
}
// ---------- desert scatter: one mesh per kind (at origin) + instance transforms
{
  const doc = await io.read(A + 'desert/desert_scatter.glb');
  const inst = []; let k = 0;
  for (const n of doc.getRoot().listNodes()) {
    const ext = n.getExtension('EXT_mesh_gpu_instancing'); if (!ext) continue;
    const nm = 'SCAT_' + String(k++).padStart(2, '0'); n.setName(nm); n.getMesh().setName(nm);
    const T = ext.getAttribute('TRANSLATION'), R = ext.getAttribute('ROTATION'), S = ext.getAttribute('SCALE');
    const cnt = (T || R || S).getCount(), list = [];
    const W = n.getWorldMatrix();
    for (let i = 0; i < cnt; i++) list.push([T ? T.getElement(i, []) : [0, 0, 0], R ? R.getElement(i, []) : [0, 0, 0, 1], S ? S.getElement(i, []) : [1, 1, 1]]);
    const isId = W.every((v, i) => Math.abs(v - [1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1][i]) < 1e-6);
    inst.push({ node: n.getName(), mesh: n.getMesh().listPrimitives().map((p) => p.getMaterial()?.getName()).join(';'), identity: isId, count: cnt, list });
    n.setExtension('EXT_mesh_gpu_instancing', null);
    n.setTranslation([0, 0, 0]); n.setRotation([0, 0, 0, 1]); n.setScale([1, 1, 1]);
  }
  await clean(doc);
  await io.write(O + 'desert_scatter_ue.glb', doc);
  fs.writeFileSync(O + 'desert_scatter.json', JSON.stringify(inst.map((x) => ({ ...x, list: x.list.map((t) => t.flat().map((v) => +v.toFixed(4))) }))));
  console.log('scatter kinds', inst.length, 'instances', inst.reduce((a, b) => a + b.count, 0), 'non-identity parents', inst.filter((x) => !x.identity).length);
}
