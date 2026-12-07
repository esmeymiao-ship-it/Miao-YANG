// per-2 m road-edge profile of the city stretch from map_ue.glb (three.js frame): parapet or curb, inner lateral, top height
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import fs from 'fs';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read('/mnt/user-data/outputs/ue/map/map_ue.glb');
const R = JSON.parse(fs.readFileSync('strata_route.json')); const pts = R.points;
const S0 = 1836, S1 = 3230;
// dense centre line every 1 m
const C = []; for (let s = S0 - 5; s <= S1; s += 1) { const f = s / 5, i = Math.floor(f), u = f - i, a = pts[Math.min(i, pts.length - 1)], b = pts[Math.min(i + 1, pts.length - 1)]; C.push([s, a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u]); }
const cell = 10, grid = new Map(); const key = (x, z) => `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
C.forEach((c, i) => { const k = key(c[1], c[3]); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); });
const bins = new Map(); // s(2 m) -> {L:[], R:[]}
for (const n of doc.getRoot().listNodes()) { const m = n.getMesh(); if (!m) continue; const W = n.getWorldMatrix();
  for (const p of m.listPrimitives()) { const mat = p.getMaterial()?.getName() || ''; if (!/Boardformed/.test(mat)) continue; const a = p.getAttribute('POSITION'); const v = [0, 0, 0];
    for (let i = 0; i < a.getCount(); i++) { a.getElement(i, v); const x = W[0]*v[0]+W[4]*v[1]+W[8]*v[2]+W[12], y = W[1]*v[0]+W[5]*v[1]+W[9]*v[2]+W[13], z = W[2]*v[0]+W[6]*v[1]+W[10]*v[2]+W[14];
      let best = -1, bd = 1e9; const gx = Math.floor(x / cell), gz = Math.floor(z / cell);
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const j of grid.get(`${gx+dx},${gz+dz}`) || []) { const c = C[j]; const d = (c[1]-x)**2 + (c[3]-z)**2; if (d < bd) { bd = d; best = j; } }
      if (best < 1 || best >= C.length - 1 || bd > 144) continue;
      const c = C[best], n2 = C[best + 1]; let tx = n2[1]-c[1], tz = n2[3]-c[3]; const L = Math.hypot(tx, tz); tx /= L; tz /= L;
      const dx = x - c[1], dz = z - c[3]; const lat = -dx*tz + dz*tx, h = y - c[2];
      if (h < -0.5 || h > 2.0 || Math.abs(lat) < 4) continue;
      const sb = Math.round(c[0] / 2) * 2; if (!bins.has(sb)) bins.set(sb, { '-1': [], '1': [] }); bins.get(sb)[lat < 0 ? '-1' : '1'].push([Math.abs(lat), h]); } } }
const out = [];
for (const [s, B] of [...bins.entries()].sort((a, b) => a[0] - b[0])) {
  const row = { s };
  for (const sd of ['-1', '1']) { const V = B[sd]; if (!V.length) continue;
    const par = V.filter(([l, h]) => h > 0.7 && l < 8); const curb = V.filter(([l, h]) => h > 0.22 && h < 0.6 && l < 9.5);
    if (par.length >= 2) row[sd] = { k: 'p', lat: Math.min(...par.map(q => q[0])), out: Math.max(...par.map(q => q[0])), top: Math.max(...par.map(q => q[1])) };
    else if (curb.length >= 2) row[sd] = { k: 'c', lat: Math.min(...curb.map(q => q[0])), out: Math.max(...curb.map(q => q[0])), top: Math.max(...curb.map(q => q[1])) };
  }
  out.push(row);
}
fs.writeFileSync('/mnt/user-data/outputs/ue/map/city_edges.json', JSON.stringify(out));
const cnt = {}; for (const r of out) for (const sd of ['-1','1']) { const k = r[sd]?.k || '-'; cnt[k] = (cnt[k] || 0) + 1; }
console.log(out.length, cnt);
for (const r of out.filter((r) => r.s % 50 === 0)) console.log(r.s, JSON.stringify(r['-1']), JSON.stringify(r['1']));
