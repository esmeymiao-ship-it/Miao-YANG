// dump the paintable shell triangles of V01 (material "Carena", not wheels) in UE bike space (cm)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { mat4, vec3 } from 'gl-matrix';
import fs from 'fs';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(process.argv[2]);
const pos = [], nrm = [], uv = [], names = [];
let mask = [];   // all Carena meshes incl. wheels -> island mask for seams
for (const node of doc.getRoot().listNodes()) {
  const mesh = node.getMesh(); if (!mesh) continue;
  const M = node.getWorldMatrix();
  const N = mat4.invert(mat4.create(), M); mat4.transpose(N, N);
  for (const prim of mesh.listPrimitives()) {
    const mat = prim.getMaterial(); if (!mat || mat.getName() !== 'Carena') continue;
    const wheel = /Wheel/.test(node.getName());
    const P = prim.getAttribute('POSITION'), Nn = prim.getAttribute('NORMAL'), T = prim.getAttribute('TEXCOORD_0');
    const I = prim.getIndices();
    const idx = I ? Array.from(I.getArray()) : [...Array(P.getCount()).keys()];
    const a = [], b = [], c = [];
    for (const i of idx) {
      const p = vec3.transformMat4(vec3.create(), P.getElement(i, []), M);
      const n = vec3.normalize(vec3.create(), vec3.transformMat4(vec3.create(), [...Nn.getElement(i, [])], mat4.fromValues(N[0],N[1],N[2],0,N[4],N[5],N[6],0,N[8],N[9],N[10],0,0,0,0,1)));
      const t = T.getElement(i, []);
      // glTF (x, y-up, z) metres -> UE bike root (x, z, y) cm
      a.push(p[0] * 100, p[2] * 100, p[1] * 100); b.push(n[0], n[2], n[1]); c.push(t[0], t[1]);
    }
    if (!wheel) { pos.push(...a); nrm.push(...b); uv.push(...c); names.push(node.getName()); }
    mask.push(...c);
  }
}
fs.writeFileSync('/home/claude/paintbake/tris.bin', Buffer.concat([
  Buffer.from(new Uint32Array([pos.length / 9, mask.length / 6]).buffer),
  Buffer.from(new Float32Array(pos).buffer), Buffer.from(new Float32Array(nrm).buffer), Buffer.from(new Float32Array(uv).buffer), Buffer.from(new Float32Array(mask).buffer)]));
console.log('paint tris', pos.length / 9, 'mask tris', mask.length / 6, 'nodes', names.length, names.slice(0, 8));
let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], pos[i + k]); hi[k] = Math.max(hi[k], pos[i + k]); }
console.log('bounds cm', lo.map(Math.round), hi.map(Math.round));
