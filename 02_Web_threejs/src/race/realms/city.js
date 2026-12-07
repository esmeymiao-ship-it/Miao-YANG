// 05 CITY + 06 BEACON — detail layer generated in code on top of the exported map.
// References: an exploded marble tower with broken spiral stairs floating over
// the core; scanned rocks with ribbed chrome serpents and capture boxes; glitch
// confetti swarming around the towers; bio-tank towers with glowing tubes and
// vines; a chrome arch + neon installation; a red-haze finale with an ornate
// glowing portal, floating cubes and orbiting rings.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { patch } from '../map.js';

const S0 = 1836, S1 = 3235, FLOOR = 23;
const CORE = new THREE.Vector3(56, 0, -2000);
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const logdepth = { pv: '#include <common>\n#include <logdepthbuf_pars_vertex>\n', v: '\n#include <logdepthbuf_vertex>\n', pf: '#include <common>\n#include <logdepthbuf_pars_fragment>\n', f: '\n#include <logdepthbuf_fragment>\n' };

// cheap 3D value noise in JS for rock displacement
function hash3(x, y, z) { const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return h - Math.floor(h); }
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const L = (a, b, t) => a + (b - a) * t;
  return L(L(L(hash3(xi, yi, zi), hash3(xi + 1, yi, zi), u), L(hash3(xi, yi + 1, zi), hash3(xi + 1, yi + 1, zi), u), v),
           L(L(hash3(xi, yi, zi + 1), hash3(xi + 1, yi, zi + 1), u), L(hash3(xi, yi + 1, zi + 1), hash3(xi + 1, yi + 1, zi + 1), u), v), w);
}

export function buildCity(scene, route, renderer) {
  const group = new THREE.Group(); group.name = 'realm:city'; scene.add(group);
  const R = rng(5150), rr = (a, b) => a + (b - a) * R();
  const pmrem = new THREE.PMREMGenerator(renderer), env = pmrem.fromScene(new RoomEnvironment(), 0.02).texture;
  const clocks = [], anims = [], anchors = [];
  const frame = (s) => route.frameAt(s);

  // 3D clearance from the road (the road is elevated, so height matters)
  const samples = [];
  for (let s = S0 - 30; s <= S1 + 10; s += 3) samples.push(route.pointAt(s));
  const roadDist = (p) => { let b = 1e9; for (const q of samples) { const dx = q.x - p.x, dz = q.z - p.z, dy = Math.max(0, Math.abs(q.y + 3 - p.y) - 6); const d = dx * dx + dz * dz + dy * dy * 4; if (d < b) b = d; } return Math.sqrt(b); };

  // ---------------- materials
  const M = {
    chrome: new THREE.MeshStandardMaterial({ color: '#e6e9ee', metalness: 1, roughness: 0.06, envMap: env, envMapIntensity: 1.4 }),
    steel: new THREE.MeshStandardMaterial({ color: '#2a2c31', metalness: 0.8, roughness: 0.35, envMap: env }),
    concrete: new THREE.MeshStandardMaterial({ color: '#c9c6c0', roughness: 0.9 }),
    concDark: new THREE.MeshStandardMaterial({ color: '#4a4a4f', roughness: 0.85 }),
    marble: new THREE.MeshStandardMaterial({ color: '#2b2b2f', roughness: 0.35, metalness: 0.1, envMap: env, envMapIntensity: 0.5 }),
    glass: new THREE.MeshStandardMaterial({ color: '#9fb4c8', metalness: 0.9, roughness: 0.05, envMap: env, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }),
    rock: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, flatShading: true }),
    neon: new THREE.MeshStandardMaterial({ color: '#2a0a00', emissive: '#ff5a24', emissiveIntensity: 4 }),
    leaf: new THREE.MeshLambertMaterial({ color: '#4f7a3a', side: THREE.DoubleSide }),
    orange: new THREE.MeshStandardMaterial({ color: '#e5672a', roughness: 0.6 }),
  };
  patch(M.marble, 'city-marble', /* glsl */`
    float v = abs(fbm3(vWP * .35) - .5); float vein = 1.0 - smoothstep(.0, .035, v);
    float v2 = abs(fbm3(vWP * 1.1 + 7.0) - .5); vein = max(vein, (1.0 - smoothstep(.0, .02, v2)) * .6);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.82, .82, .84), vein * .8);
  `);
  patch(M.concrete, 'city-conc', /* glsl */`
    float g = fbm3(vWP * .25); float stain = smoothstep(.55, .8, fbm3(vec3(vWP.x * .1, vWP.y * .6, vWP.z * .1)));
    diffuseColor.rgb *= (.82 + .3 * g) * (1.0 - stain * .25);
  `);

  // ================= 1. exploded marble tower over the spiral core =================
  {
    const T = new THREE.Group(); T.position.set(CORE.x, -270 * 0.6, CORE.z); T.scale.setScalar(1.6); group.add(T);
    const pieces = [];
    const add = (mesh, spin = 0.02) => { T.add(mesh); pieces.push({ m: mesh, p0: mesh.position.clone(), r0: mesh.rotation.clone(), ph: R() * 6.28, spin: rr(-spin, spin) }); return mesh; };
    // broken spiral staircase: three flights, each displaced as if blown apart
    const stepG = new THREE.BoxGeometry(3.4, 0.32, 1.15); stepG.translate(1.9, 0, 0);
    for (let f = 0; f < 3; f++) {
      const steps = [], y0 = 286 + f * 26, rot0 = f * 2.1, offs = v3(rr(-6, 6), 0, rr(-6, 6)), tilt = rr(-0.18, 0.18);
      for (let k = 0; k < 46; k++) { const m4 = new THREE.Matrix4().makeRotationY(rot0 + k * 0.24).setPosition(0, k * 0.33, 0); steps.push(m4); }
      const im = new THREE.InstancedMesh(stepG, M.marble, steps.length); steps.forEach((m, i) => im.setMatrixAt(i, m)); im.computeBoundingSphere();
      const fl = new THREE.Group(); fl.add(im);
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 46 * 0.33 + 1, 10), M.concDark); rail.position.y = 46 * 0.33 / 2; fl.add(rail);
      fl.position.set(offs.x, y0, offs.z); fl.rotation.set(tilt, 0, -tilt * 0.6); add(fl, 0.01);
    }
    // floor slabs, beams, glass panes, wall shards
    for (let i = 0; i < 9; i++) {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(rr(10, 18), rr(0.8, 1.4), rr(8, 14)), M.marble);
      slab.position.set(rr(-16, 16), 280 + i * 11 + rr(-3, 3), rr(-16, 16)); slab.rotation.set(rr(-0.35, 0.35), rr(0, 6), rr(-0.35, 0.35)); slab.castShadow = true; add(slab);
      if (R() < 0.7) { const under = new THREE.Mesh(new THREE.BoxGeometry(slab.geometry.parameters.width * 0.9, 2.2, 0.7), M.concDark); under.position.copy(slab.position).add(v3(0, -1.4, 0)); under.rotation.copy(slab.rotation); add(under); }
    }
    for (let i = 0; i < 16; i++) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(rr(0.8, 1.4), rr(14, 30), rr(0.8, 1.4)), R() < 0.5 ? M.concDark : M.marble);
      beam.position.set(rr(-20, 20), rr(280, 380), rr(-20, 20)); beam.rotation.set(rr(-0.7, 0.7), rr(0, 6), rr(-0.7, 0.7)); add(beam, 0.03);
    }
    for (let i = 0; i < 12; i++) {
      const w = rr(4, 9), h = rr(6, 14), pane = new THREE.Group();
      pane.add(new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.08), M.glass));
      for (const [x, y, sx, sy] of [[0, h / 2, w, 0.25], [0, -h / 2, w, 0.25], [w / 2, 0, 0.25, h], [-w / 2, 0, 0.25, h]]) { const e = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, 0.25), M.steel); e.position.set(x, y, 0); pane.add(e); }
      pane.position.set(rr(-22, 22), rr(282, 370), rr(-22, 22)); pane.rotation.set(rr(-0.4, 0.4), rr(0, 6), rr(-0.4, 0.4)); add(pane, 0.03);
    }
    // rubble cloud (instanced chunks) and the cables that hold it all
    const chunks = [], chunkG = new THREE.DodecahedronGeometry(1, 0);
    for (let i = 0; i < 320; i++) { const a = R() * 6.28, r = rr(4, 30), y = rr(270, 390); const o = new THREE.Object3D(); o.position.set(Math.cos(a) * r, y, Math.sin(a) * r); o.rotation.set(R() * 6, R() * 6, R() * 6); o.scale.setScalar(rr(0.15, 1.1) ** 1.5 * 1.6); o.updateMatrix(); chunks.push(o.matrix.clone()); }
    const rub = new THREE.InstancedMesh(chunkG, M.marble, chunks.length); chunks.forEach((m, i) => rub.setMatrixAt(i, m)); rub.computeBoundingSphere(); T.add(rub);
    const cab = [];
    for (let i = 0; i < 26; i++) { const x = rr(-20, 20), z = rr(-20, 20), y = rr(285, 360); const g = new THREE.CylinderGeometry(0.06, 0.06, 900 - y, 4, 1, true); g.translate(x, y + (900 - y) / 2, z); cab.push(g); }
    T.add(new THREE.Mesh(mergeGeometries(cab), M.steel));
    anims.push((t) => { for (const p of pieces) { p.m.position.y = p.p0.y + Math.sin(t * 0.35 + p.ph) * 0.8; p.m.rotation.y = p.r0.y + Math.sin(t * 0.12 + p.ph) * 0.06 + t * p.spin * 0.2; } rub.rotation.y = t * 0.01; });
    anchors.push({ pos: v3(CORE.x, 380, CORE.z), label: 'STRUCTURE / FRACTURED', sub: 'Δ 0.84  elev 330' });
  }

  // ================= 2. floating scanned rocks + ribbed chrome serpents =================
  const rocks = [];
  const rockGeo = (seed, size) => {
    const g = new THREE.IcosahedronGeometry(1, 4), P = g.attributes.position, col = [];
    const sx = rr(0.8, 1.3), sy = rr(1.0, 1.7), sz = rr(0.8, 1.2);
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
      let n = vnoise(x * 1.6 + seed, y * 1.6, z * 1.6) * 0.5 + vnoise(x * 3.7, y * 3.7 + seed, z * 3.7) * 0.25 + vnoise(x * 9, y * 9, z * 9 + seed) * 0.12;
      const ridge = 1 - Math.abs(vnoise(x * 2.3 + seed * 2, y * 5.5, z * 2.3) * 2 - 1);          // vertical strata cracks
      n += ridge * 0.18 - (Math.abs(y) > 0.8 ? 0.15 : 0);
      const k = 0.65 + n;
      P.setXYZ(i, x * k * sx * size, y * k * sy * size, z * k * sz * size);
      const c = 0.28 + n * 0.55 + ridge * 0.12; col.push(c * 1.02, c * 0.97, c * 0.9);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals(); return g;
  };
  const rockSpots = [[1900, 1, 12, 8], [1990, -1, 16, 12], [2080, 1, 10, 6], [2180, -1, 20, 14], [2280, 1, 14, 10], [2440, -1, 18, 11], [3040, 1, 16, 9], [3120, -1, 14, 12]];
  for (const [s, side, off, size] of rockSpots) {
    const f = frame(s), p = f.p.clone().addScaledVector(f.right, side * (off + size)).add(v3(0, rr(4, 14), 0));
    if (roadDist(p) < size + 6) p.addScaledVector(f.right, side * 10);
    const m = new THREE.Mesh(rockGeo(R() * 100, size * 0.6), M.rock); m.position.copy(p); m.rotation.set(rr(-0.4, 0.4), R() * 6, rr(-0.4, 0.4)); m.castShadow = true; group.add(m);
    rocks.push({ m, p0: p.clone(), ph: R() * 6.28, size });
    // satellite shards
    for (let k = 0; k < 6; k++) { const sm = new THREE.Mesh(rockGeo(R() * 100, rr(0.6, 2.2)), M.rock); sm.position.copy(p).add(v3(rr(-1, 1), rr(-0.6, 1), rr(-1, 1)).multiplyScalar(size * 1.3)); if (roadDist(sm.position) < 8) continue; group.add(sm); rocks.push({ m: sm, p0: sm.position.clone(), ph: R() * 6.28, size: 1 }); }
    anchors.push({ pos: p.clone(), box: true, r: size * 0.75, label: `x: ${Math.round(p.x * 7 + 600)}  y: ${Math.round(-p.z * 0.6)}` });
  }
  // ribbed chrome serpents winding through the big rocks
  {
    const big = rocks.filter((r) => r.size > 2);
    const tubes = [];
    for (let i = 0; i < big.length; i++) {
      const a = big[i].p0, pts = [];
      for (let k = 0; k < 7; k++) { const t = k / 6, ang = t * 7 + i; pts.push(a.clone().add(v3(Math.cos(ang) * big[i].size * (0.9 + t), (t - 0.5) * big[i].size * 2.4, Math.sin(ang) * big[i].size * (0.9 + t)))); }
      if (pts.some((p) => roadDist(p) < 5)) continue;
      const curve = new THREE.CatmullRomCurve3(pts), seg = 220, rad = big[i].size * 0.09;
      const g = new THREE.TubeGeometry(curve, seg, rad, 12, false), P = g.attributes.position;
      for (let v = 0; v <= seg; v++) {                    // ribs: radius pulses along the length
        const c = curve.getPointAt(v / seg), k = 1 + 0.22 * Math.pow(Math.abs(Math.sin(v * 1.4)), 6) - 0.08;
        for (let j = 0; j <= 12; j++) { const idx = v * 13 + j; P.setXYZ(idx, c.x + (P.getX(idx) - c.x) * k, c.y + (P.getY(idx) - c.y) * k, c.z + (P.getZ(idx) - c.z) * k); }
      }
      g.computeVertexNormals(); tubes.push(g);
    }
    if (tubes.length) group.add(new THREE.Mesh(mergeGeometries(tubes), M.chrome));
  }
  anims.push((t) => { for (const r of rocks) { r.m.position.y = r.p0.y + Math.sin(t * 0.4 + r.ph) * (r.size > 2 ? 0.6 : 1.4); r.m.rotation.y += 0.0006 * (r.size > 2 ? 1 : 3); } });

  // ================= 3. glitch confetti swarms around the towers =================
  {
    const N = 9000, pal = ['#e63b2e', '#f5c518', '#2f6bff', '#22b07d', '#ffffff', '#ff6fa8', '#7a4cff', '#00c2ff', '#ff8a00'].map((c) => new THREE.Color(c));
    const qg = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry(); g.index = qg.index; g.attributes.position = qg.attributes.position; g.attributes.normal = qg.attributes.normal;
    const cen = new Float32Array(N * 4), col = new Float32Array(N * 3), shp = new Float32Array(N * 4);
    const swarms = [];
    for (let i = 0; i < 16; i++) {       // ribbons hugging the route on both sides, at road height ± 40 m
      const s = rr(S0 + 40, S1 - 120), f = frame(s), side = R() < 0.5 ? -1 : 1, off = side * rr(30, 120);
      swarms.push({ c: f.p.clone().addScaledVector(f.right, off).add(v3(0, rr(-20, 60), 0)), axis: f.t.clone().applyAxisAngle(v3(0, 1, 0), rr(-0.8, 0.8)), len: rr(40, 110) });
    }
    for (let i = 0; i < N; i++) {
      const sw = swarms[i % swarms.length], t = rr(-0.5, 0.5);
      const p = sw.c.clone().addScaledVector(sw.axis, t * sw.len).add(v3(rr(-1, 1) * 6 * (1 - Math.abs(t)), Math.sin(t * 9) * 6 + rr(-3, 3), rr(-1, 1) * 6));
      cen.set([p.x, p.y, p.z, R() * 6.28], i * 4);
      const c = pal[Math.floor(R() * pal.length)]; col.set([c.r, c.g, c.b], i * 3);
      shp.set([rr(0.3, 2.2), rr(0.2, 1.4), R(), R() < 0.15 ? 1 : 0], i * 4);    // w, h, spin, is-strip
    }
    g.setAttribute('aC', new THREE.InstancedBufferAttribute(cen, 4)); g.setAttribute('aCol', new THREE.InstancedBufferAttribute(col, 3)); g.setAttribute('aS', new THREE.InstancedBufferAttribute(shp, 4)); g.instanceCount = N;
    const m = new THREE.ShaderMaterial({
      side: THREE.DoubleSide, uniforms: { uTime: { value: 0 }, fogColor: { value: new THREE.Color() }, fogNear: { value: 1 }, fogFar: { value: 1000 } }, fog: true,
      vertexShader: logdepth.pv + /* glsl */`
        #include <fog_pars_vertex>
        attribute vec4 aC; attribute vec3 aCol; attribute vec4 aS; uniform float uTime; varying vec3 vCol;
        void main(){
          float t = uTime * (.2 + aS.z * .4) + aC.w;
          vec3 c = aC.xyz + vec3(sin(t * .7) * 1.5, sin(t * .5) * 1.2, cos(t * .6) * 1.5);
          vec2 sz = aS.w > .5 ? vec2(aS.x * 4.0, .12) : aS.xy;
          float a = t * (aS.z - .5) * 2.0;
          mat3 r = mat3(cos(a), sin(a), 0., -sin(a), cos(a), 0., 0., 0., 1.) * mat3(1., 0., 0., 0., cos(a * .7), sin(a * .7), 0., -sin(a * .7), cos(a * .7));
          vec3 p = c + r * vec3(position.xy * sz, 0.);
          vCol = aCol;
          vec4 mvPosition = viewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * mvPosition;
          ${logdepth.v}
          #include <fog_vertex>
        }`,
      fragmentShader: logdepth.pf + '#include <fog_pars_fragment>\nvarying vec3 vCol; void main(){ ' + logdepth.f + ' gl_FragColor = vec4(vCol, 1.);\n#include <fog_fragment>\n}',
    });
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; group.add(mesh);
    clocks.push(m.uniforms.uTime);
  }

  // ================= 4. bio-tank towers with glowing tubes and vines =================
  const liquid = new THREE.MeshStandardMaterial({ color: '#0b1a40', emissive: '#ffffff', roughness: 0.2, transparent: true, opacity: 0.92 }), uL = { uTime: { value: 0 } };
  clocks.push(uL.uTime);
  patch(liquid, 'city-liquid', /* glsl */`
    vec3 n = normalize(vWN); float ang = atan(n.z, n.x);
    vec2 cell = vec2(floor(ang * 6.0), floor((vWP.y - uTime * 3.0) / 1.2));
    vec2 f = vec2(fract(ang * 6.0), fract((vWP.y - uTime * 3.0) / 1.2));
    float rnd = h31(vec3(cell, 3.0));
    float bub = 1.0 - smoothstep(.12, .2, length(f - vec2(.5 + .3 * (rnd - .5), .5)) * (1.0 + rnd * 2.0));
    float plant = smoothstep(.55, .75, fbm3(vec3(vWP.x * .4, vWP.y * .15, vWP.z * .4)));
    vec3 blue = vec3(.18, .35, 1.0), green = vec3(.2, .9, .45);
    totalEmissiveRadiance = mix(blue, green, plant * .6) * (.6 + .5 * sin(vWP.y * .2 - uTime)) * 1.6 + vec3(.8, .9, 1.) * bub * 2.0;
  `, uL);
  const bioTank = (pos, height) => {
    const G = new THREE.Group(); G.position.copy(pos); group.add(G);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(15, 18, 14, 8), M.concrete); base.position.y = 7; G.add(base);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(13, 13, 4, 8), M.concDark); ring.position.y = 16; G.add(ring);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(16, 13, 12, 8), M.concrete); cap.position.y = height - 6; G.add(cap);
    const cap2 = new THREE.Mesh(new THREE.CylinderGeometry(14, 16, 5, 8), M.concDark); cap2.position.y = height - 13.5; G.add(cap2);
    for (let i = 0; i < 6; i++) { const p = new THREE.Mesh(new THREE.BoxGeometry(5, 3, 0.4), M.orange); const a = i / 6 * 6.28; p.position.set(Math.cos(a) * 15.6, height - 4, Math.sin(a) * 15.6); p.lookAt(0, height - 4, 0); G.add(p); }
    const tubeH = height - 32;
    for (let i = 0; i < 4; i++) {
      const a = i / 4 * 6.28 + 0.4, r = i === 0 ? 0 : 8, x = Math.cos(a) * r, z = Math.sin(a) * r, rad = i === 0 ? 4.2 : 3.2;
      const glass = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, tubeH, 24, 1, true), M.glass); glass.position.set(x, 18 + tubeH / 2, z); G.add(glass);
      const liq = new THREE.Mesh(new THREE.CylinderGeometry(rad * 0.86, rad * 0.86, tubeH - 1, 20), liquid); liq.position.copy(glass.position); G.add(liq);
      for (const yy of [18, 18 + tubeH]) { const band = new THREE.Mesh(new THREE.TorusGeometry(rad + 0.3, 0.45, 8, 24), M.steel); band.rotation.x = Math.PI / 2; band.position.set(x, yy, z); G.add(band); }
    }
    // vines: hanging leaf strands from the cap and base
    const leafG = new THREE.PlaneGeometry(0.9, 0.6), leaves = [];
    for (let v = 0; v < 70; v++) {
      const a = R() * 6.28, top = R() < 0.6, r0 = top ? 15.8 : 17.5, y0 = top ? height - 12 : 13, len = rr(4, top ? 30 : 10);
      for (let y = 0; y < len; y += 0.5) { const o = new THREE.Object3D(); o.position.set(Math.cos(a) * (r0 + Math.sin(y) * 0.3), y0 - y, Math.sin(a) * (r0 + Math.cos(y) * 0.3)); o.rotation.set(R() * 3, a + R(), R() * 3); o.scale.setScalar(rr(0.6, 1.3)); o.updateMatrix(); leaves.push(o.matrix.clone()); }
    }
    const lim = new THREE.InstancedMesh(leafG, M.leaf, leaves.length); leaves.forEach((m, i) => lim.setMatrixAt(i, m)); lim.computeBoundingSphere(); G.add(lim);
    anchors.push({ pos: pos.clone().add(v3(0, height + 4, 0)), label: 'BIO-TANK', sub: `cap ${(height).toFixed(0)} m  pH 6.8` });
  };
  for (const [s, side, off] of [[1960, 1, 52], [2300, -1, 46], [3060, -1, 44]]) {
    const f = frame(s), p = f.p.clone().addScaledVector(f.right, side * off); p.y = FLOOR;
    bioTank(p, f.p.y - FLOOR + 22);
  }

  // ================= 5. vines hanging from the road deck =================
  {
    const leafG = new THREE.PlaneGeometry(0.7, 0.5), leaves = [];
    for (let s = S0 + 20; s < 3180; s += rr(5, 14)) {
      if (s > 2590 && s < 2650) continue;                       // not inside the tunnel tower
      const f = frame(s), side = R() < 0.5 ? -1 : 1, base = f.p.clone().addScaledVector(f.right, side * 6.7).add(v3(0, -0.5, 0)), len = rr(2, 9);
      for (let y = 0; y < len; y += 0.35) { const o = new THREE.Object3D(); o.position.copy(base).add(v3(Math.sin(y * 2) * 0.2, -y, Math.cos(y * 2) * 0.2)); o.rotation.set(R() * 3, R() * 6, R() * 3); o.scale.setScalar(rr(0.5, 1.1) * (1 - y / len * 0.5)); o.updateMatrix(); leaves.push(o.matrix.clone()); }
    }
    const im = new THREE.InstancedMesh(leafG, M.leaf, leaves.length); leaves.forEach((m, i) => im.setMatrixAt(i, m)); im.computeBoundingSphere(); group.add(im);
  }

  // ================= 6. beacon platform: chrome arch + neon installation, red portal finale =================
  const plat = v3(350, 178, -2070);
  {
    // chrome segmented arch over sand with silver boulders and spiky plants, beside the white sail with neon
    const I = new THREE.Group(); I.position.set(plat.x - 4, plat.y, plat.z + 17); I.rotation.y = -0.6; group.add(I);
    const tile = new THREE.BoxGeometry(3.2, 1.6, 2.6), arch = [];
    for (let i = 0; i <= 14; i++) { const a = i / 14 * Math.PI * 0.62 + 0.25; const o = new THREE.Object3D(); o.position.set(Math.cos(a) * -9 + 6, Math.sin(a) * 9, 0); o.rotation.z = a - Math.PI / 2; o.updateMatrix(); arch.push(o.matrix.clone()); }
    const am = new THREE.InstancedMesh(tile, M.chrome, arch.length); arch.forEach((m, i) => am.setMatrixAt(i, m)); am.computeBoundingSphere(); I.add(am);
    const sail = new THREE.Mesh(new THREE.ConeGeometry(4, 16, 3), M.concrete); sail.position.set(4, 8, -2); sail.scale.z = 0.35; I.add(sail);
    for (const [x, h] of [[2.6, 9], [3.6, 11], [4.6, 8]]) { const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, h, 8), M.neon); tube.position.set(x, h / 2 + 1, -0.9); I.add(tube); }
    // neon "S"
    const sCurve = new THREE.CatmullRomCurve3([v3(1.2, 6.4, 0), v3(0, 7, 0), v3(-1.2, 6.4, 0), v3(-0.9, 5.4, 0), v3(0.9, 4.4, 0), v3(1.2, 3.4, 0), v3(0, 2.8, 0), v3(-1.2, 3.4, 0)]);
    const sm = new THREE.Mesh(new THREE.TubeGeometry(sCurve, 60, 0.1, 8), M.neon); sm.position.set(7, 0, -0.6); I.add(sm);
    const mound = new THREE.Mesh(new THREE.SphereGeometry(9, 32, 12, 0, 6.28, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#cfc7b8', roughness: 1 })); mound.scale.y = 0.22; I.add(mound);
    for (let i = 0; i < 9; i++) { const b = new THREE.Mesh(new THREE.DodecahedronGeometry(rr(0.8, 1.8), 1), M.chrome); b.position.set(rr(-6, 6), 1, rr(-5, 5)); b.scale.y = 0.6; I.add(b); }
    const blades = [];
    for (let i = 0; i < 7; i++) { const cx = rr(-4, 4), cz = rr(-4, 4); for (let k = 0; k < 14; k++) { const g = new THREE.ConeGeometry(0.08, rr(1.4, 2.6), 3); const a = k / 14 * 6.28; g.translate(0, g.parameters.height / 2, 0); g.rotateZ(rr(0.3, 0.9)); g.rotateY(a); g.translate(cx, 1.4, cz); blades.push(g.toNonIndexed()); } }
    I.add(new THREE.Mesh(mergeGeometries(blades), new THREE.MeshLambertMaterial({ color: '#3f6b2c' })));
    const glow = new THREE.Mesh(new THREE.CircleGeometry(9, 32), new THREE.MeshBasicMaterial({ color: '#ff5a24', transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false })); glow.rotation.x = -Math.PI / 2; glow.position.y = 0.3; I.add(glow);
  }
  // ornate portal: gothic frame, swirling light, floating cubes, rings, spheres, a cage
  const uP = { uTime: { value: 0 } }; clocks.push(uP.uTime);
  {
    const P = new THREE.Group(); P.position.set(plat.x + 9, plat.y, plat.z); P.rotation.y = -Math.PI / 2; group.add(P);
    const W = 7, H = 12;
    const swirl = new THREE.ShaderMaterial({
      uniforms: uP, side: THREE.DoubleSide,
      vertexShader: logdepth.pv + 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); ' + logdepth.v + ' }',
      fragmentShader: logdepth.pf + /* glsl */`uniform float uTime; varying vec2 vUv;
        void main(){ ${logdepth.f}
          vec2 q = (vUv - .5) * vec2(1., 1.7); float r = length(q), a = atan(q.y, q.x);
          float sw = sin(a * 3.0 + r * 18.0 - uTime * 2.2) * .5 + .5;
          vec3 c = mix(vec3(1., .55, .15), vec3(1., .95, .7), sw) * (1.6 - r * 1.2) + vec3(1.) * pow(1.0 - r, 6.0) * 2.0;
          gl_FragColor = vec4(c, 1.); }`,
    });
    const gate = new THREE.Mesh(new THREE.PlaneGeometry(W, H), swirl); gate.position.y = H / 2 + 0.4; P.add(gate);
    // frame: posts, pointed arch, finials, filigree rings
    const frameParts = [];
    const box = (x, y, z, w, h, d, rz = 0) => { const g = new THREE.BoxGeometry(w, h, d); g.rotateZ(rz); g.translate(x, y, z); frameParts.push(g.toNonIndexed()); };
    box(-W / 2 - 0.6, H / 2, 0, 1.2, H + 1, 1.2); box(W / 2 + 0.6, H / 2, 0, 1.2, H + 1, 1.2);
    for (let i = 0; i < 9; i++) { box(-W / 2 - 1.4, 1 + i * 1.4, 0, 0.6, 0.5, 1.6); box(W / 2 + 1.4, 1 + i * 1.4, 0, 0.6, 0.5, 1.6); }
    const archC = new THREE.CatmullRomCurve3([v3(-W / 2 - 0.6, H, 0), v3(-W / 4, H + 2.4, 0), v3(0, H + 4.2, 0), v3(W / 4, H + 2.4, 0), v3(W / 2 + 0.6, H, 0)]);
    frameParts.push(new THREE.TubeGeometry(archC, 40, 0.6, 8).toNonIndexed());
    for (let i = 0; i < 7; i++) { const ring = new THREE.TorusGeometry(0.9, 0.16, 6, 20); ring.translate(-W / 2 - 1.8 + (i % 2) * (W + 3.6), 2 + Math.floor(i / 2) * 3.2, 0); frameParts.push(ring.toNonIndexed()); }
    for (const x of [-W / 2 - 0.6, W / 2 + 0.6, 0]) { const fin = new THREE.ConeGeometry(0.5, 2.4, 6); fin.translate(x, x === 0 ? H + 5.4 : H + 1.8, 0); frameParts.push(fin.toNonIndexed()); }
    P.add(new THREE.Mesh(mergeGeometries(frameParts), new THREE.MeshStandardMaterial({ color: '#3a1418', metalness: 0.6, roughness: 0.4, envMap: env })));
    const pg = new THREE.Mesh(new THREE.CircleGeometry(14, 40), new THREE.MeshBasicMaterial({ color: '#ffb35a', transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false })); pg.rotation.x = -Math.PI / 2; pg.position.set(0, 0.25, 6); P.add(pg);
    anchors.push({ pos: plat.clone().add(v3(9, H + 6, 0)), label: 'GATE / BEACON', sub: 'exit 06' });
  }
  // floating cubes, spheres, rings and a cage around the platform
  {
    const N = 1800, cubes = [], cg = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < N; i++) { const a = R() * 6.28, r = rr(30, 170), y = plat.y + rr(-20, 120) * (0.4 + r / 170); const o = new THREE.Object3D(); o.position.set(plat.x + 40 + Math.cos(a) * r, y, plat.z + Math.sin(a) * r); o.rotation.set(R() * 6, R() * 6, R() * 6); o.scale.setScalar(rr(0.2, 1.8) ** 1.6); o.updateMatrix(); if (roadDist(o.position) > 16) cubes.push(o.matrix.clone()); }
    const cm = new THREE.MeshStandardMaterial({ color: '#f0a3a3', roughness: 0.6, emissive: '#5a1820', transparent: true, opacity: 0.85 });
    const im = new THREE.InstancedMesh(cg, cm, cubes.length); cubes.forEach((m, i) => im.setMatrixAt(i, m)); im.computeBoundingSphere(); group.add(im);
    const orbit = new THREE.Group(); orbit.position.copy(plat).add(v3(20, 40, 0)); group.add(orbit);
    for (let i = 0; i < 5; i++) { const ring = new THREE.Mesh(new THREE.TorusGeometry(rr(14, 34), rr(0.2, 0.6), 8, 96), M.steel); ring.rotation.set(rr(0, 3), rr(0, 3), 0); orbit.add(ring); anims.push((t) => { ring.rotation.x += 0.0015 * (i + 1); ring.rotation.y += 0.001; }); }
    for (let i = 0; i < 6; i++) { const sp = new THREE.Mesh(new THREE.SphereGeometry(rr(3, 8), 32, 20), new THREE.MeshStandardMaterial({ color: '#b8545e', roughness: 0.3, metalness: 0.3, envMap: env })); sp.position.set(rr(-60, 60), rr(-10, 60), rr(-60, 60)); orbit.add(sp); }
    const cage = new THREE.Mesh(new THREE.SphereGeometry(10, 18, 12), new THREE.MeshBasicMaterial({ color: '#3a1418', wireframe: true })); cage.position.set(-40, 20, 30); orbit.add(cage);
    anims.push((t) => { orbit.rotation.y = t * 0.02; im.rotation.y = Math.sin(t * 0.05) * 0.02; });
  }

  let t = 0;
  return {
    group, anchors,
    update(dt, s) {
      group.visible = s > S0 - 420;
      if (!group.visible) return;
      t += dt;
      for (const c of clocks) c.value = t;
      for (const a of anims) a(t);
    },
  };
}
