import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { getBounds } from '@gltf-transform/core';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(process.argv[2]);
const sc = doc.getRoot().listScenes()[0];
for (const n of sc.listChildren()) {
  const b = getBounds(n); const mats = new Set();
  n.traverse((c) => { const m = c.getMesh(); if (m) m.listPrimitives().forEach((p) => mats.add(p.getMaterial()?.getName())); });
  console.log(n.getName(), b.min.map(v=>v.toFixed(0)).join(','), '|', b.max.map(v=>v.toFixed(0)).join(','), [...mats].join(';'));
}
