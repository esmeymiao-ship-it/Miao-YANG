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

// the desert (route ~288-1174 m) is replaced by the baked realistic desert: drop its art, keep gameplay markers
if (process.env.DROP_DESERT) {
  const KEEP = /LEAP|^CP\d|FINISH|Beacon|rust pipe|Pipe crown|Checkpoint/i;
  let dropped = 0;
  for (const n of [...main.listChildren()]) {
    const mesh = n.getMesh(); if (!mesh || KEEP.test(n.getName())) continue;
    const m = n.getWorldMatrix(); let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const p of mesh.listPrimitives()) {
      const a = p.getAttribute('POSITION'); const mn = a.getMinNormalized ? a.getMin([]) : a.getMin([]), mx = a.getMax([]);
      for (const c of [[mn[0], mn[1], mn[2]], [mx[0], mx[1], mx[2]], [mn[0], mx[1], mn[2]], [mx[0], mn[1], mx[2]]]) {
        const w = [m[0] * c[0] + m[4] * c[1] + m[8] * c[2] + m[12], m[1] * c[0] + m[5] * c[1] + m[9] * c[2] + m[13], m[2] * c[0] + m[6] * c[1] + m[10] * c[2] + m[14]];
        for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], w[k]); hi[k] = Math.max(hi[k], w[k]); }
      }
    }
    const cx = (lo[0] + hi[0]) / 2, cy = (lo[1] + hi[1]) / 2, cz = (lo[2] + hi[2]) / 2;
    if (cz < 48 && cz > -935 && Math.abs(cx) < 430 && cy < 86) { n.dispose(); dropped++; }
  }
  console.log('desert nodes dropped', dropped);
}

// the dark river (route 0-288 m) is replaced by the baked basalt cavern: drop its art, keep checkpoints and the ramp up to the sand
if (process.env.DROP_RIVER) {
  const KEEP = /LEAP|^CP\d|FINISH|Beacon|Checkpoint/i;
  let dropped = 0;
  const all = []; const walk = (n) => { all.push(n); n.listChildren().forEach(walk); }; main.listChildren().forEach(walk);
  for (const n of all) {
    const mesh = n.getMesh(); if (!mesh || KEEP.test(n.getName())) continue;
    const m = n.getWorldMatrix(); let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const p of mesh.listPrimitives()) {
      const a = p.getAttribute('POSITION'); const mn = a.getMin([]), mx = a.getMax([]);
      for (const c of [[mn[0], mn[1], mn[2]], [mx[0], mx[1], mx[2]]]) {
        const w = [0, 1, 2].map((k) => m[k] * c[0] + m[4 + k] * c[1] + m[8 + k] * c[2] + m[12 + k]);
        for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], w[k]); hi[k] = Math.max(hi[k], w[k]); }
      }
    }
    const cx = (lo[0] + hi[0]) / 2, cy = (lo[1] + hi[1]) / 2, cz = (lo[2] + hi[2]) / 2;
    if (cz > 36 && cz < 372 && Math.abs(cx) < 120 && cy < 60) { n.dispose(); dropped++; }
  }
  console.log('river nodes dropped', dropped);
}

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
