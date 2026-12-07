import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import fs from 'fs';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read('/mnt/user-data/outputs/ue/map/map_ue.glb');
const R = JSON.parse(fs.readFileSync('strata_route.json'));
const pts = R.points; // every 5 m
const verts = {};
for (const n of doc.getRoot().listNodes()) { const m = n.getMesh(); if (!m) continue; const W = n.getWorldMatrix();
  for (const p of m.listPrimitives()) { const mat = p.getMaterial()?.getName() || '?'; const a = p.getAttribute('POSITION'); const v=[0,0,0];
    for (let i = 0; i < a.getCount(); i++) { a.getElement(i, v); const x=W[0]*v[0]+W[4]*v[1]+W[8]*v[2]+W[12], y=W[1]*v[0]+W[5]*v[1]+W[9]*v[2]+W[13], z=W[2]*v[0]+W[6]*v[1]+W[10]*v[2]+W[14]; (verts[mat] ||= []).push(x,y,z); } } }
for (const s of [1900, 2040, 2390, 2550, 2900]) {
  const i = Math.round(s / 5), P = pts[i], Q = pts[i + 1]; let tx = Q[0]-P[0], tz = Q[2]-P[2]; const L = Math.hypot(tx,tz); tx/=L; tz/=L;
  const out = {};
  for (const [mat, V] of Object.entries(verts)) for (let k = 0; k < V.length; k += 3) {
    const dx = V[k]-P[0], dz = V[k+2]-P[2], along = dx*tx+dz*tz; if (Math.abs(along) > 3) continue;
    const lat = -dx*tz+dz*tx; if (Math.abs(lat) > 12) continue; const h = V[k+1]-P[1];
    if (h < -3 || h > 4) continue;
    (out[mat] ||= new Set()).add(`${lat.toFixed(1)}:${h.toFixed(2)}`);
  }
  console.log('s', s);
  for (const [m, S] of Object.entries(out)) console.log('  ', m, [...S].sort((a,b)=>parseFloat(a)-parseFloat(b)).slice(0,40).join(' '));
}
