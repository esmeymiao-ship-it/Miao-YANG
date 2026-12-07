// STRATA_Map.glb -> strata_map.glb for the web race.
// Keeps only the main scene, drops helper/volume meshes that WebGL replaces
// (sky dome, haze volumes, route polyline), groups everything into 300 m
// tiles and joins meshes per tile + material, then compresses.
import { NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, flatten, join, weld, quantize, meshopt, textureCompress, resample } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const [, , src, dst] = process.argv;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(src);
const root = doc.getRoot();

const scenes = root.listScenes();
const main = scenes.find((s) => s.getName().startsWith('STRATA')) || scenes[scenes.length - 1];
for (const s of scenes) if (s !== main) {
  const kill = (n) => { n.listChildren().forEach(kill); n.dispose(); };
  s.listChildren().forEach(kill); s.dispose();
}
root.setDefaultScene(main);

const DROP = [/^Haze/i, /haze volume/i, /sky dome/i, /^ROUTE/];
const walk = (n, f) => { f(n); n.listChildren().forEach((c) => walk(c, f)); };
const dead = [];
main.listChildren().forEach((c) => walk(c, (n) => { if (DROP.some((r) => r.test(n.getName()))) dead.push(n); }));
for (const n of dead) { const k = (x) => { x.listChildren().forEach(k); x.dispose(); }; k(n); }
for (const c of root.listCameras()) c.dispose();
console.log('dropped', dead.length);

await doc.transform(prune(), dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH, PropertyType.TEXTURE] }), flatten());

// world-space tiles so joined meshes still frustum-cull
const TILE = 300, tiles = new Map();
for (const n of [...main.listChildren()]) {
  if (!n.getMesh()) continue;
  const m = n.getWorldMatrix(); const x = m[12], z = m[14];
  const big = /sun disc|light column|City floor/i.test(n.getName());
  const key = big ? 'big' : `${Math.floor(x / TILE)}_${Math.floor(z / TILE)}`;
  let g = tiles.get(key);
  if (!g) { g = doc.createNode(`tile_${key}`); main.addChild(g); tiles.set(key, g); }
  main.removeChild(n); g.addChild(n);
}
console.log('tiles', tiles.size);

await doc.transform(
  join({ keepNamed: false }),
  weld(),
  prune(),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024], quality: 82 }),
  quantize(),
  meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
);
const meshes = root.listMeshes().length, prims = root.listMeshes().reduce((a, m) => a + m.listPrimitives().length, 0);
console.log('meshes', meshes, 'prims', prims);
await io.write(dst, doc);
