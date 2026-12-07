// Underground desert, built from the concept panel: lilac haze over warm sand,
// a fallen skeleton whose spine is the bridge, a skull, brutalist columns
// rising into a dark ceiling, and one shaft of light from a square opening.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// ---------- small procedural helpers ----------
function hash(x, y) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < 4; i++) { s += a * vnoise(x * f, y * f); f *= 2.03; a *= 0.5; } return s; }

function sandTextures(size = 512) {
  const col = document.createElement('canvas'), nor = document.createElement('canvas');
  col.width = col.height = nor.width = nor.height = size;
  const cg = col.getContext('2d'), ng = nor.getContext('2d');
  const ci = cg.createImageData(size, size), ni = ng.createImageData(size, size);
  const H = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    // wind ripples: wavy stripes with noise distortion, tileable via sin
    const warp = Math.sin(u * Math.PI * 2 * 3 + Math.sin(v * Math.PI * 2 * 2) * 1.5) * 0.6;
    H[y * size + x] = Math.sin((v * 22 + warp) * Math.PI * 2) * 0.5 + 0.5;
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, h = H[i];
    const hx = H[y * size + ((x + 1) % size)] - H[y * size + ((x - 1 + size) % size)];
    const hy = H[((y + 1) % size) * size + x] - H[((y - 1 + size) % size) * size + x];
    const n = new THREE.Vector3(-hx * 1.6, -hy * 1.6, 1).normalize();
    ni.data.set([(n.x * 0.5 + 0.5) * 255, (n.y * 0.5 + 0.5) * 255, (n.z * 0.5 + 0.5) * 255, 255], i * 4);
    const g = hash(x, y) * 0.08 + h * 0.06;
    ci.data.set([(0.8 + g) * 255, (0.68 + g * 0.9) * 255, (0.56 + g * 0.8) * 255, 255], i * 4);
  }
  cg.putImageData(ci, 0, 0); ng.putImageData(ni, 0, 0);
  const map = new THREE.CanvasTexture(col), normal = new THREE.CanvasTexture(nor);
  map.colorSpace = THREE.SRGBColorSpace;
  for (const t of [map, normal]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; }
  return { map, normal };
}

function trackTexture() {
  // packed sand with two tyre ruts and soft edges (alpha)
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0, 'rgba(150,110,78,0)'); grad.addColorStop(0.18, 'rgba(150,110,78,.55)');
  grad.addColorStop(0.82, 'rgba(150,110,78,.55)'); grad.addColorStop(1, 'rgba(150,110,78,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 256, 256);
  g.fillStyle = 'rgba(110,78,55,.45)';
  for (const x of [88, 168]) { g.fillRect(x - 6, 0, 12, 256); }
  for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(90,64,44,${Math.random() * 0.15})`; g.fillRect(40 + Math.random() * 176, Math.random() * 256, 2, 2 + Math.random() * 6); }
  const t = new THREE.CanvasTexture(c); t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function concreteTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'); g.fillStyle = '#8a8090'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1600; i++) { const v = 110 + Math.random() * 40 | 0; g.fillStyle = `rgba(${v},${v - 8},${v + 4},.18)`; g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
  for (let y = 0; y < 256; y += 32) { g.fillStyle = 'rgba(50,40,60,.12)'; g.fillRect(0, y, 256, 2); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}

function ribbon(route, s0, s1, step, widthFn, lift, material, uvScale = 6) {
  const pos = [], uv = [], idx = [];
  let row = 0;
  for (let s = s0; s <= s1 + 1e-6; s += step) {
    const f = route.frameAt(s), w = widthFn(s) / 2;
    const l = f.p.clone().addScaledVector(f.right, -w), r = f.p.clone().addScaledVector(f.right, w);
    l.y += lift; r.y += lift;
    pos.push(l.x, l.y, l.z, r.x, r.y, r.z);
    uv.push(0, s / uvScale, 1, s / uvScale);
    if (row > 0) { const a = (row - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    row++;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, material); m.receiveShadow = true; return m;
}

function shaft(top, bottom, h, color, alpha) {
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: { uC: { value: new THREE.Color(color) }, uA: { value: alpha } },
    vertexShader: 'varying vec2 vUv; varying float vF; void main(){ vUv=uv; vec4 mv=modelViewMatrix*vec4(position,1.); vec3 n=normalize(normalMatrix*normal); vF=abs(dot(n,normalize(-mv.xyz))); gl_Position=projectionMatrix*mv; }',
    fragmentShader: 'uniform vec3 uC; uniform float uA; varying vec2 vUv; varying float vF; void main(){ gl_FragColor=vec4(uC*uA*pow(vF,1.4)*(0.35+0.65*vUv.y),1.); }',
  });
  const o = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, h, 4, 1, true), m);
  o.rotation.y = Math.PI / 4; return o;
}

export function buildDesert(renderer, route) {
  const def = route.def;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const FOG = new THREE.Color('#a48c9c');
  scene.fog = new THREE.Fog(FOG, 18, 210);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uTop: { value: new THREE.Color('#2a2236') }, uBot: { value: FOG } },
    vertexShader: 'varying float vY; void main(){ vY=normalize(position).y; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'uniform vec3 uTop; uniform vec3 uBot; varying float vY; void main(){ gl_FragColor=vec4(mix(uBot,uTop,smoothstep(0.0,0.35,vY)),1.); }',
  }));
  scene.add(sky);

  scene.add(new THREE.HemisphereLight('#c3b0dc', '#7c6250', 1.35));
  const key = new THREE.DirectionalLight('#ffe6d2', 2.0);
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 160 });
  key.shadow.bias = -0.0005; key.shadow.normalBias = 0.04;
  scene.add(key, key.target);
  const fill = new THREE.DirectionalLight('#8f7ad0', 0.8); fill.position.set(-40, 20, 30); scene.add(fill);

  // --- terrain: dunes everywhere, flattened to the track along the sand sections
  const sand = sandTextures();
  sand.map.repeat.set(60, 60); sand.normal.repeat.set(60, 60);
  const sandMat = new THREE.MeshStandardMaterial({ color: '#d8c6bc', map: sand.map, normalMap: sand.normal, normalScale: new THREE.Vector2(0.55, 0.55), roughness: 1 });
  const samples = route.samples(3);
  const W = 700, D = 1500, SX = 180, SZ = 420;
  const tg = new THREE.PlaneGeometry(W, D, SX, SZ); tg.rotateX(-Math.PI / 2);
  tg.translate(-5, 0, -420);
  const tp = tg.attributes.position;
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i), z = tp.getZ(i);
    let best = Infinity, by = 0, bs = 0;
    for (const sm of samples) { const dx = sm.p.x - x, dz = sm.p.z - z, d = dx * dx + dz * dz; if (d < best) { best = d; by = sm.p.y; bs = sm.s; } }
    const d = Math.sqrt(best);
    const dune = (fbm(x * 0.02, z * 0.02) - 0.42) * 18 + (fbm(x * 0.06 + 7, z * 0.06) - 0.5) * 3;
    const half = route.widthAt(bs) / 2;
    const amp = THREE.MathUtils.smoothstep(d, half + 3, half + 30);
    const base = route.onSpine(bs) ? Math.min(0, by) - 0.3 : by - 0.05;
    tp.setY(i, base + Math.max(dune, -1) * amp + amp * 1.2);
  }
  tg.computeVertexNormals();
  const terrain = new THREE.Mesh(tg, sandMat); terrain.receiveShadow = true; scene.add(terrain);

  // --- packed track on the sand sections
  const trackMat = new THREE.MeshStandardMaterial({ map: trackTexture(), transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 });
  const sp = route.spine;
  scene.add(ribbon(route, 0, sp.start + 4, 1.5, (s) => route.widthAt(s) + 3, 0.03, trackMat));
  scene.add(ribbon(route, sp.end - 4, route.length - 1, 1.5, (s) => route.widthAt(s) + 3, 0.03, trackMat));

  // --- the skeleton: vertebrae = bridge deck, ribs down into the sand, dorsal horns
  const bone = new THREE.MeshStandardMaterial({ color: '#e3d6c2', roughness: 0.78 });
  const boneDark = new THREE.MeshStandardMaterial({ color: '#b9a88f', roughness: 0.9 });
  const deck = [];
  let k = 0;
  for (let s = sp.start - 8; s <= sp.end + 8; s += 3.1, k++) {
    const f = route.frameAt(s);
    const w = def.spineWidth + 0.15;
    const v = new THREE.Mesh(new THREE.BoxGeometry(w, 1.1, 2.7), k % 2 ? bone : boneDark);
    v.position.copy(f.p).addScaledVector(f.up, -0.55);
    v.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f.right, f.up, f.t.clone().negate()));
    v.castShadow = true; v.receiveShadow = true; scene.add(v); deck.push(v);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(w * 0.55, 0.35, 2.0), bone);
    cap.position.copy(f.p).addScaledVector(f.up, -1.25); cap.quaternion.copy(v.quaternion); scene.add(cap);
    if (k % 2 === 0 && f.p.y > 1.6) {
      for (const side of [-1, 1]) {
        const a = f.p.clone().addScaledVector(f.right, side * (w / 2 - 0.2)).add(new THREE.Vector3(0, -0.7, 0));
        const c = f.p.clone().addScaledVector(f.right, side * (2.6 + f.p.y * 0.55)).add(new THREE.Vector3(0, 0.6, 0));
        const e = f.p.clone().addScaledVector(f.right, side * (3.8 + f.p.y * 1.0)); e.y = -0.8;
        const rib = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, c, e), 16, 0.32, 8, false), bone);
        rib.castShadow = true; scene.add(rib);
      }
    }
  }
  for (let i = 0; i < 3; i++) {                     // dorsal horns at the bridge entrance
    const s = sp.start + 10 + i * 7, f = route.frameAt(s);
    const a = f.p.clone().addScaledVector(f.right, (i % 2 ? 1 : -1) * 2.6).add(new THREE.Vector3(0, -0.4, 0));
    const c = a.clone().add(new THREE.Vector3(0, 4 + i, 0)).addScaledVector(f.t, -1.5);
    const e = a.clone().add(new THREE.Vector3(0, 6.5 + i * 1.2, 0)).addScaledVector(f.t, -5);
    const horn = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, c, e), 20, 0.55 - i * 0.05, 10, false), bone);
    horn.castShadow = true; scene.add(horn);
  }

  // --- fallen ribs arching over the sand track (first set of gates)
  for (const s of def.ribGates) {
    const f = route.frameAt(s), r = route.widthAt(s) / 2 + 2.5;
    const arch = new THREE.Mesh(new THREE.TorusGeometry(r, 0.42, 10, 40, Math.PI), bone);
    arch.position.copy(f.p).add(new THREE.Vector3(0, -0.6, 0));
    arch.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f.right, new THREE.Vector3(0, 1, 0), f.t.clone().negate()));
    arch.castShadow = true; scene.add(arch);
  }

  // --- the skull, half sunk beside the track
  {
    const f = route.frameAt(250), base = f.p.clone().addScaledVector(f.right, -24);
    const g = new THREE.Group(); g.position.copy(base); g.rotation.y = 0.9;
    const cr = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), bone); cr.scale.set(7, 5, 10); cr.position.y = 1.5; cr.castShadow = true; g.add(cr);
    const snout = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), bone); snout.scale.set(4.5, 3.2, 7); snout.position.set(0, 0.5, -9); g.add(snout);
    const holeMat = new THREE.MeshStandardMaterial({ color: '#3a2c2a', roughness: 1 });
    for (const [x, y, z, sx, sy, sz] of [[-4.3, 3, -3, 1.6, 2.4, 3.2], [4.3, 3, -3, 1.6, 2.4, 3.2], [-2.4, 1.2, -13.6, 0.9, 0.9, 1.2], [2.4, 1.2, -13.6, 0.9, 0.9, 1.2], [0, 4.6, 3, 2.2, 1.2, 3]]) {
      const h = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), holeMat); h.position.set(x, y, z); h.scale.set(sx, sy, sz); g.add(h);
    }
    scene.add(g);
  }

  // --- brutalist columns into the ceiling, ceiling slab, light shaft
  const conc = new THREE.MeshStandardMaterial({ color: '#8b8292', map: concreteTexture(), roughness: 0.95 });
  conc.map.repeat.set(2, 12);
  const colPos = [[-70, -90], [60, -40], [-95, -300], [55, -260], [80, -420], [-80, -520], [70, -620], [-60, -700], [40, -860], [-120, -160], [120, -560]];
  for (const [x, z] of colPos) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(9, 90, 9), conc); c.position.set(x, 40, z); scene.add(c);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(14, 4, 14), conc); cap.position.set(x, 55, z); scene.add(cap);
  }
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1600), new THREE.MeshStandardMaterial({ color: '#3b3046', roughness: 1, side: THREE.DoubleSide }));
  ceil.rotation.x = Math.PI / 2; ceil.position.set(0, 82, -400); scene.add(ceil);
  const mid = route.frameAt((sp.start + sp.end) / 2).p;
  const beam = shaft(4.5, 9, 82, '#ffe0b8', 0.2); beam.position.set(mid.x + 6, 41, mid.z); scene.add(beam);
  const sun = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.MeshBasicMaterial({ color: '#fff2dc', fog: false }));
  sun.rotation.x = Math.PI / 2; sun.position.set(mid.x + 6, 81.8, mid.z); scene.add(sun);

  // --- low beam (leap obstacle): concrete lintel on two short walls
  {
    const f = route.frameAt(def.beam), w = route.widthAt(def.beam) + 7;
    const g = new THREE.Group(); g.position.copy(f.p);
    g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f.right, new THREE.Vector3(0, 1, 0), f.t.clone().negate()));
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(w, 1.0, 1.6), conc); lintel.position.y = 1.85; lintel.castShadow = true; g.add(lintel);
    for (const side of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.4, 1.8), conc); p.position.set(side * (w / 2 - 0.8), 1.2, 0); p.castShadow = true; g.add(p); }
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(w - 3.2, 0.12, 1.62), new THREE.MeshStandardMaterial({ color: '#ff6a2b', emissive: '#ff6a2b', emissiveIntensity: 0.8 }));
    stripe.position.y = 1.4; g.add(stripe);
    scene.add(g);
  }

  // --- checkpoint posts and finish into the half-buried pipe
  const postMat = new THREE.MeshStandardMaterial({ color: '#2a2a30', roughness: 0.6 });
  const lampMat = new THREE.MeshStandardMaterial({ color: '#ffb36b', emissive: '#ff8a3d', emissiveIntensity: 2.4 });
  for (const s of def.checkpoints) {
    const f = route.frameAt(s), w = route.widthAt(s) / 2 + 0.9;
    for (const side of [-1, 1]) {
      const p = f.p.clone().addScaledVector(f.right, side * w);
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.4, 0.18), postMat); post.position.copy(p).add(new THREE.Vector3(0, 1.2, 0)); scene.add(post);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.5, 0.26), lampMat); lamp.position.copy(p).add(new THREE.Vector3(0, 2.5, 0)); scene.add(lamp);
    }
  }
  {
    const s = def.finish + 18, f = route.frameAt(s);
    const rust = new THREE.MeshStandardMaterial({ color: '#9a4426', roughness: 0.7, metalness: 0.45 });
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 5.2, 46, 40, 1, true), rust);
    pipe.material.side = THREE.DoubleSide;
    pipe.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), f.t.clone().setY(0).normalize());
    pipe.position.copy(f.p).addScaledVector(f.t, 23).add(new THREE.Vector3(0, 2.4, 0));
    pipe.castShadow = true; scene.add(pipe);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(5.2, 0.35, 10, 48), rust);
    rim.quaternion.copy(pipe.quaternion).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2));
    rim.position.copy(f.p).add(new THREE.Vector3(0, 2.4, 0)); scene.add(rim);
    const gate = new THREE.Mesh(new THREE.BoxGeometry(route.widthAt(def.finish) + 2, 0.22, 0.22), new THREE.MeshStandardMaterial({ color: '#12c2d6', emissive: '#12c2d6', emissiveIntensity: 2.5 }));
    const gf = route.frameAt(def.finish);
    gate.position.copy(gf.p).add(new THREE.Vector3(0, 4.2, 0));
    gate.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(gf.right, new THREE.Vector3(0, 1, 0), gf.t.clone().negate()));
    scene.add(gate);
  }

  // --- drifting dust around the rider
  const N = 900, dp = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) dp.set([(Math.random() - 0.5) * 80, Math.random() * 18, (Math.random() - 0.5) * 80], i * 3);
  const dustGeo = new THREE.BufferGeometry(); dustGeo.setAttribute('position', new THREE.BufferAttribute(dp, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: '#fff0dc', size: 0.12, transparent: true, opacity: 0.6, depthWrite: false }));
  scene.add(dust);

  // --- sand spray from the rear wheel
  const SP = 220, spPos = new Float32Array(SP * 3), spVel = new Float32Array(SP * 3), spLife = new Float32Array(SP);
  const sprayGeo = new THREE.BufferGeometry(); sprayGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3));
  const dotC = document.createElement('canvas'); dotC.width = dotC.height = 32;
  { const g = dotC.getContext('2d'), gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 32, 32); }
  const dot = new THREE.CanvasTexture(dotC);
  dust.material.map = dot; dust.material.needsUpdate = true;
  const spray = new THREE.Points(sprayGeo, new THREE.PointsMaterial({ color: '#d8c0a8', size: 0.22, map: dot, transparent: true, opacity: 0.55, depthWrite: false }));
  spray.frustumCulled = false; scene.add(spray);
  let spHead = 0;
  function emitSpray(at, dir, speed, dt) {
    const n = Math.min(12, Math.floor(speed * dt * 9));
    for (let i = 0; i < n; i++) {
      const j = spHead++ % SP;
      spPos.set([at.x + (Math.random() - 0.5) * 0.3, at.y + 0.05, at.z + (Math.random() - 0.5) * 0.3], j * 3);
      spVel.set([dir.x * speed * 0.15 + (Math.random() - 0.5) * 3, 1.5 + Math.random() * 2.5, dir.z * speed * 0.15 + (Math.random() - 0.5) * 3], j * 3);
      spLife[j] = 0.6 + Math.random() * 0.4;
    }
  }

  const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 900);
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(512, 512), 0.35, 0.6, 0.86));
  composer.addPass(new OutputPass());

  function update(dt, focus) {
    sky.position.copy(camera.position);
    key.position.copy(focus).add(new THREE.Vector3(30, 60, 18)); key.target.position.copy(focus);
    dust.position.set(Math.round(focus.x / 40) * 40, 0, Math.round(focus.z / 40) * 40);
    for (let j = 0; j < SP; j++) {
      if (spLife[j] <= 0) { spPos[j * 3 + 1] = -999; continue; }
      spLife[j] -= dt;
      spVel[j * 3 + 1] -= 9 * dt;
      spPos[j * 3] += spVel[j * 3] * dt; spPos[j * 3 + 1] += spVel[j * 3 + 1] * dt; spPos[j * 3 + 2] += spVel[j * 3 + 2] * dt;
    }
    sprayGeo.attributes.position.needsUpdate = true;
  }
  function resize(w, h) { renderer.setSize(w, h, false); composer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); }

  return { scene, camera, composer, update, resize, emitSpray, render: () => composer.render() };
}
