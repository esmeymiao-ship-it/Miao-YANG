// Full four-realm map: the Blender scene (assets/strata_map.glb) plus the
// things glTF cannot carry: lit-window shader for the brutalist blocks,
// surface grime for flat-coloured materials, the dusk sky, and lighting/fog
// that change as the rider moves from the river to the city.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export const NOISE = /* glsl */`
float h31(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vn3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
  return mix(mix(mix(h31(i), h31(i+vec3(1,0,0)), f.x), mix(h31(i+vec3(0,1,0)), h31(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i+vec3(0,0,1)), h31(i+vec3(1,0,1)), f.x), mix(h31(i+vec3(0,1,1)), h31(i+vec3(1,1,1)), f.x), f.y), f.z); }
float fbm3(vec3 p){ return vn3(p)*.55 + vn3(p*2.07)*.28 + vn3(p*4.3)*.17; }
`;

// world position + world normal varyings for patched standard materials
export function patch(mat, key, fragment, uniforms = {}) {
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = 'varying vec3 vWP; varying vec3 vWN;\n' + sh.vertexShader.replace('#include <worldpos_vertex>',
      `#include <worldpos_vertex>
#ifdef USE_INSTANCING
vWP = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
#else
vWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal);
#endif`);
    sh.fragmentShader = 'varying vec3 vWP; varying vec3 vWN;\n' + Object.keys(uniforms).map((u) => `uniform ${typeof uniforms[u].value === 'number' ? 'float' : 'vec3'} ${u};\n`).join('') + NOISE +
      sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + fragment);
  };
}

// brutalist block: board-formed concrete with a window grid, about a quarter lit warm
function litWindows(mat) {
  mat.color.set('#ffffff'); mat.roughness = 0.9; mat.metalness = 0; mat.emissive.set('#000000'); mat.emissiveIntensity = 1;
  patch(mat, 'strata-windows', /* glsl */`
    vec3 n = normalize(vWN);
    float vert = 1.0 - step(0.3, abs(n.y));
    vec3 tng = vec3(n.z, 0.0, -n.x); float tl = length(tng); tng = tl > 1e-3 ? tng / tl : vec3(1, 0, 0);
    float hx = dot(vWP, tng);
    float fu = fract(hx / 3.0), fv = fract(vWP.y / 3.6);
    float win = step(fu, 0.58) * step(0.28, fv) * step(fv, 0.78) * vert;
    vec2 cell = vec2(floor(hx / 3.0), floor(vWP.y / 3.6));
    float r = h31(vec3(cell, floor(dot(vWP.xz, vec2(.013, .017)) * 3.0)));
    float lit = win * step(r, 0.26);
    float g = fbm3(vWP * vec3(.08, .03, .08));
    vec3 conc = vec3(.30, .26, .29) * (0.75 + 0.5 * g);
    diffuseColor.rgb = mix(conc, vec3(.035, .03, .045), win);
    totalEmissiveRadiance += vec3(1.0, .52, .2) * lit * (1.6 + 1.4 * h31(vec3(cell, 7.0)));
  `);
}

// grime: low-frequency world noise multiplied into a flat colour, plus optional board lines
function grime(mat, amount = 0.35, scale = 0.12, boards = 0) {
  patch(mat, `strata-grime-${amount}-${scale}-${boards}`, /* glsl */`
    float g = fbm3(vWP * scale_);
    float streak = vn3(vec3(vWP.x * .7, vWP.y * .05, vWP.z * .7));
    float k = mix(1.0, 0.62 + 0.55 * g, ${amount.toFixed(3)}) * mix(1.0, 0.85 + 0.15 * streak, ${amount.toFixed(3)});
    ${boards ? 'k *= 1.0 - boards_ * step(.93, fract(vWP.y / .6));' : ''}
    diffuseColor.rgb *= k;
  `, { scale_: { value: scale }, ...(boards ? { boards_: { value: boards } } : {}) });
}

const PALETTE = {
  Bone: { color: '#e4d8c4', rough: 0.78, grime: [0.3, 0.18], noMap: true },
  BoneShadowed: { color: '#bba98f', rough: 0.85, grime: [0.3, 0.18], noMap: true },
  'S2 Boardformed Concrete.001': { color: '#968c96', rough: 0.88, grime: [0.45, 0.07, 0.12] },
  'S2 Surface Road': { color: '#3b363d', rough: 0.82, grime: [0.3, 0.25] },
  'S2 Wet Basalt': { color: '#2d2c34', rough: 0.42, grime: [0.3, 0.2] },
  'S2 Oxidized Pipe': { color: '#93462a', rough: 0.55, metal: 0.35, grime: [0.6, 0.09] },
  'ECO Mural rock': { color: '#71625a', rough: 0.9, grime: [0.4, 0.15] },
  'ECO Weathered bone': { color: '#dccfb9', rough: 0.75, grime: [0.3, 0.3] },
  'ECO Mutant bark': { color: '#43332e', rough: 0.85, grime: [0.4, 0.4] },
  'ECO Deep teal stems': { color: '#225052', rough: 0.7 },
  'ECO Ancient ochre pigment': { color: '#b46a33', rough: 0.9 },
  'ECO Creature shell': { color: '#5f524b', rough: 0.55, grime: [0.3, 0.5] },
  'ECO Mineral crust': { color: '#d2cab8', rough: 0.9, grime: [0.35, 0.3] },
  'ECO Windblown dune': { color: '#cda581', rough: 1, grime: [0.25, 0.05] },
  CeilingDark: { color: '#5d4f66', rough: 0.95, grime: [0.5, 0.05] },
  'ECO Contaminated water': { color: '#4a5a1c', rough: 0.15, metal: 0.3 },
};
const EMISSIVE_CAP = { 'S3 Beacon Light': 6, 'S3 Amber Lamp': 2.0, 'S3 Guide Cyan': 3, 'S3 Sun Disc': 8, CheckpointLamp: 3, 'S3 Monorail Windows': 2.4 };

function dressMaterials(root) {
  const seen = new Set();
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    const m = o.material; if (seen.has(m)) return; seen.add(m);
    m.side = THREE.DoubleSide;   // several exported meshes (terrain, dunes) have flipped normals
    const name = m.name || '';
    if (name === 'S3 Brutalist Lit Windows') { litWindows(m); return; }
    if (name === 'S3 Sun Disc' || name === 'S3 Beacon Light') { m.fog = false; o.castShadow = false; }
    if (name in EMISSIVE_CAP) m.emissiveIntensity = Math.min(m.emissiveIntensity, EMISSIVE_CAP[name]);
    const p = PALETTE[name];
    if (p) {
      if (p.noMap) { m.map = null; m.roughnessMap = null; m.metalnessMap = null; m.needsUpdate = true; }
      m.color.set(p.color); m.roughness = p.rough; if (p.metal != null) m.metalness = p.metal;
      if (p.grime) grime(m, p.grime[0], p.grime[1], p.grime[2] || 0);
    }
  });
}

// The exported ceiling slab lost its boolean aperture: cut the rectangle out
// (Blender x -38..48, y 1100..1280 -> three x -38..48, z -1280..-1100) so the
// pipe rises through an opening into the city.
export function cutAperture(root, x0 = -38, x1 = 48, z0 = -1280, z1 = -1100, names = ['CeilingDark']) {
  const clip = (poly, axis, v, keepLess) => {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const ia = keepLess ? a[axis] <= v : a[axis] >= v, ib = keepLess ? b[axis] <= v : b[axis] >= v;
      if (ia) out.push(a);
      if (ia !== ib) { const t = (v - a[axis]) / (b[axis] - a[axis]); out.push(a.map((c, k) => c + (b[k] - c) * t)); }
    }
    return out;
  };
  root.traverse((o) => {
    if (!o.isMesh || !names.some((n) => (o.material.name || '').startsWith(n))) return;
    o.updateMatrixWorld(true);
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    const P = g.attributes.position, tris = [];
    for (let i = 0; i < P.count; i += 3) {
      const poly = [0, 1, 2].map((k) => [P.getX(i + k), P.getY(i + k), P.getZ(i + k)]);
      const xs = poly.map((q) => q[0]), zs = poly.map((q) => q[2]);
      if (Math.max(...xs) <= x0 || Math.min(...xs) >= x1 || Math.max(...zs) <= z0 || Math.min(...zs) >= z1) { tris.push(poly); continue; }
      const mid = clip(clip(poly, 0, x0, false), 0, x1, true);
      for (const part of [clip(poly, 0, x0, true), clip(poly, 0, x1, false), clip(mid, 2, z0, true), clip(mid, 2, z1, false)])
        for (let k = 1; k + 1 < part.length; k++) tris.push([part[0], part[k], part[k + 1]]);
    }
    const ng = new THREE.BufferGeometry();
    ng.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(2), 3));
    ng.computeVertexNormals();
    o.geometry = ng; o.position.set(0, 0, 0); o.quaternion.identity(); o.scale.set(1, 1, 1);
    if (o.parent) { o.parent.updateMatrixWorld(true); o.applyMatrix4(o.parent.matrixWorld.clone().invert()); }
  });
}

// Lower sand / dune vertices that rise over the lane (e.g. the dune burying the
// start of the pipe), blending back to the original surface 3-12 m out.
export function carveLane(root, route, s0, s1, pick = null) {
  const pts = [];
  for (let s = s0; s <= s1; s += 2) { const p = route.pointAt(s); pts.push([p.x, p.y, p.z, route.widthAt(s) / 2, s]); }
  const GROUND = new Set(['Sand', 'PackedSand', 'ECO Windblown dune', 'ECO Mineral crust']);
  const v = new THREE.Vector3(); let moved = 0;
  root.traverse((o) => {
    if (!o.isMesh || !(pick ? pick(o) : GROUND.has(o.material.name))) return;
    o.updateMatrixWorld(true);
    const inv = o.matrixWorld.clone().invert(), a = o.geometry.attributes.position;
    const f = new Float32Array(a.count * 3);
    for (let i = 0; i < a.count; i++) { f[i * 3] = a.getX(i); f[i * 3 + 1] = a.getY(i); f[i * 3 + 2] = a.getZ(i); }
    let touched = false;
    for (let i = 0; i < a.count; i++) {
      v.set(f[i * 3], f[i * 3 + 1], f[i * 3 + 2]).applyMatrix4(o.matrixWorld);
      let best = 1e9, q = null;
      for (const p of pts) { const dx = p[0] - v.x, dz = p[2] - v.z, d = dx * dx + dz * dz; if (d < best) { best = d; q = p; } }
      const d = Math.sqrt(best), half = q[3] + 3;
      if (d > half + 9 || v.y < q[1] - 0.2 || v.y > q[1] + 18) continue;
      const lim = q[1] - 0.25 + Math.max(0, d - half) * 0.9;
      if (v.y > lim) { v.y = lim; v.applyMatrix4(inv); f[i * 3] = v.x; f[i * 3 + 1] = v.y; f[i * 3 + 2] = v.z; touched = true; moved++; }
    }
    if (touched) { o.geometry.setAttribute('position', new THREE.BufferAttribute(f, 3)); o.geometry.computeVertexNormals(); o.geometry.computeBoundingSphere(); }
  });
  return moved;
}

export async function loadMapScene(url, onProgress) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(url, (e) => e.total && onProgress?.(e.loaded / e.total));
  const root = gltf.scene;
  dressMaterials(root);
  root.updateMatrixWorld(true);
  cutAperture(root);
  // a material-less box left in the export (the ceiling aperture's boolean cutter) sits over the pipe
  const junk = []; root.traverse((o) => { if (o.isMesh && !o.material.name) junk.push(o); });
  junk.forEach((o) => o.parent.remove(o));
  return root;
}

// lighting keyframes along the route (s in metres)
const LOOKS = [
  { s: 0,    fog: '#0b141c', near: 30, far: 210,  sky: '#0b141c', hemiS: '#7fa6c8', hemiG: '#1b2026', hemi: 0.3, key: '#bcd6ff', keyI: 0.35, under: 1, exp: 1.35 },
  { s: 230,  fog: '#0b141c', near: 30, far: 210,  sky: '#0b141c', hemiS: '#7fa6c8', hemiG: '#1b2026', hemi: 0.3, key: '#bcd6ff', keyI: 0.35, under: 1, exp: 1.35 },
  { s: 300,  fog: '#2d2a27', near: 45, far: 240,  sky: '#1e1c1b', hemiS: '#9aa3b4', hemiG: '#4a3c30', hemi: 0.4, key: '#ffe0bc', keyI: 0.9, under: 1, exp: 1.55 },
  { s: 1150, fog: '#2d2a27', near: 45, far: 240,  sky: '#1e1c1b', hemiS: '#9aa3b4', hemiG: '#4a3c30', hemi: 0.4, key: '#ffe0bc', keyI: 0.9, under: 1, exp: 1.55 },
  { s: 1300, fog: '#6e5866', near: 14, far: 200,  sky: '#2a2030', hemiS: '#a891b8', hemiG: '#5a4038', hemi: 1.1, key: '#ffd2b0', keyI: 1.6, under: 1, exp: 1.05 },
  { s: 1470, fog: '#6e5866', near: 14, far: 200,  sky: '#2a2030', hemiS: '#a891b8', hemiG: '#5a4038', hemi: 1.1, key: '#ffd2b0', keyI: 1.6, under: 1, exp: 1.05 },
  { s: 1545, fog: '#c7a6b9', near: 90, far: 1900, sky: '#c39ab4', hemiS: '#dcc6ea', hemiG: '#5f4b5e', hemi: 1.15, key: '#ffc79a', keyI: 2.6, under: 0, exp: 1.0 },
  { s: 3040, fog: '#c7a6b9', near: 90, far: 1900, sky: '#c39ab4', hemiS: '#dcc6ea', hemiG: '#5f4b5e', hemi: 1.15, key: '#ffc79a', keyI: 2.6, under: 0, exp: 1.0 },
  { s: 3180, fog: '#b9575c', near: 40, far: 820,  sky: '#b9575c', hemiS: '#ffc0b0', hemiG: '#5a2224', hemi: 1.2,  key: '#ffb08a', keyI: 2.2, under: 0.55, exp: 1.0 },
  { s: 9999, fog: '#b9575c', near: 40, far: 820,  sky: '#b9575c', hemiS: '#ffc0b0', hemiG: '#5a2224', hemi: 1.2,  key: '#ffb08a', keyI: 2.2, under: 0.55, exp: 1.0 },
];
const SUN_DIR = new THREE.Vector3(834, 334, -1138).normalize();   // matches the sun disc in the Blender scene

export function buildMap(renderer, route, mapRoot) {
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  scene.add(mapRoot);
  // the bridge deck stops ~17 m short of the beacon platform: bridge the gap
  {
    const a = route.pointAt(3184), b = route.pointAt(3214), mid = a.clone().add(b).multiplyScalar(0.5), dir = b.clone().sub(a);
    let conc = null; mapRoot.traverse((o) => { if (!conc && o.isMesh && o.material.name === 'S2 Boardformed Concrete.001') conc = o.material; });
    const apron = new THREE.Mesh(new THREE.BoxGeometry(14.4, 2.6, dir.length()), conc || new THREE.MeshStandardMaterial({ color: '#968c96' }));
    apron.position.copy(mid).add(new THREE.Vector3(0, -1.3, 0)); apron.lookAt(b.x, mid.y - 1.3, b.z);
    apron.castShadow = apron.receiveShadow = true; scene.add(apron);
  }
  scene.fog = new THREE.Fog('#a48c9c', 18, 230);

  // sky: dusk gradient with a warm horizon band; collapses to fog colour underground
  const skyU = { uTop: { value: new THREE.Color('#2b1a4a') }, uMid: { value: new THREE.Color('#9b5d8f') }, uHor: { value: new THREE.Color('#f2a27a') },
    uFog: { value: new THREE.Color() }, uUnder: { value: 1 }, uSun: { value: SUN_DIR } };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false, uniforms: skyU,
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform vec3 uTop, uMid, uHor, uFog, uSun; uniform float uUnder; varying vec3 vD;
      void main(){ float y = vD.y;
        vec3 c = mix(uHor, uMid, smoothstep(-0.02, 0.16, y)); c = mix(c, uTop, smoothstep(0.16, 0.6, y));
        float sd = max(dot(vD, uSun), 0.0); c += vec3(1., .72, .5) * (pow(sd, 12.) * .35 + pow(sd, 3.) * .12);
        c = mix(c, uFog, smoothstep(0.0, -0.08, y) * .85);
        gl_FragColor = vec4(mix(c, uFog, uUnder), 1.); }`,
  }));
  sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);

  const hemi = new THREE.HemisphereLight('#c3b0dc', '#7c6250', 1.3); scene.add(hemi);
  const key = new THREE.DirectionalLight('#ffe6d2', 2.0);
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 260 });
  key.shadow.bias = -0.0006; key.shadow.normalBias = 0.05;
  scene.add(key, key.target);
  const fill = new THREE.DirectionalLight('#8f7ad0', 0.6); fill.position.set(-40, 20, 30); scene.add(fill);

  // drifting dust (underground) and sand spray
  const dotC = document.createElement('canvas'); dotC.width = dotC.height = 32;
  { const g = dotC.getContext('2d'), gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 32, 32); }
  const dot = new THREE.CanvasTexture(dotC);
  const N = 900, dp = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) dp.set([(Math.random() - 0.5) * 80, Math.random() * 18, (Math.random() - 0.5) * 80], i * 3);
  const dustGeo = new THREE.BufferGeometry(); dustGeo.setAttribute('position', new THREE.BufferAttribute(dp, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: '#fff0dc', size: 0.12, map: dot, transparent: true, opacity: 0.6, depthWrite: false }));
  dust.frustumCulled = false; scene.add(dust);
  const SP = 220, spPos = new Float32Array(SP * 3), spVel = new Float32Array(SP * 3), spLife = new Float32Array(SP);
  const sprayGeo = new THREE.BufferGeometry(); sprayGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3));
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

  const camera = new THREE.PerspectiveCamera(62, 1, 0.25, 3600);
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.4, 0.6, 0.86);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  // indoor stretches: pipe through the breach block and the tunnel tower
  const indoor = [[1672, 1768], [route.tunnel.s - 4, route.tunnel.s_end + 4]];
  const cA = new THREE.Color(), cB = new THREE.Color();
  const look = (s) => {
    let i = 0; while (i < LOOKS.length - 2 && s >= LOOKS[i + 1].s) i++;
    const a = LOOKS[i], b = LOOKS[i + 1], t = THREE.MathUtils.smoothstep(s, a.s, b.s);
    const mix = (k) => THREE.MathUtils.lerp(a[k] ?? 0, b[k] ?? 0, t);
    const col = (k, out) => out.copy(cA.set(a[k])).lerp(cB.set(b[k]), t);
    return { mix, col };
  };
  let indoorK = 0;
  function update(dt, focus, s) {
    const L = look(s);
    L.col('fog', scene.fog.color); scene.fog.near = L.mix('near'); scene.fog.far = L.mix('far');
    L.col('fog', skyU.uFog.value); skyU.uUnder.value = L.mix('under');
    L.col('hemiS', hemi.color); L.col('hemiG', hemi.groundColor); hemi.intensity = L.mix('hemi');
    L.col('key', key.color);
    const inside = indoor.some(([a, b]) => s > a && s < b) ? 1 : 0;
    indoorK += (inside - indoorK) * Math.min(1, dt * 4);
    key.intensity = L.mix('keyI') * (1 - indoorK * 0.8); hemi.intensity *= 1 - indoorK * 0.45;
    renderer.toneMappingExposure = L.mix('exp');
    out.scan = L.mix('scan');
    renderer.setClearColor(scene.fog.color);
    const under = skyU.uUnder.value;
    const dir = new THREE.Vector3(0.35, 1, 0.22).normalize().lerp(SUN_DIR, 1 - under).normalize();
    key.position.copy(focus).addScaledVector(dir, 120); key.target.position.copy(focus);
    sky.position.copy(camera.position);
    dust.visible = under > 0.3; dust.material.opacity = 0.6 * under;
    dust.position.set(Math.round(focus.x / 40) * 40, focus.y - 2, Math.round(focus.z / 40) * 40);
    for (let j = 0; j < SP; j++) {
      if (spLife[j] <= 0) { spPos[j * 3 + 1] = -9999; continue; }
      spLife[j] -= dt; spVel[j * 3 + 1] -= 9 * dt;
      spPos[j * 3] += spVel[j * 3] * dt; spPos[j * 3 + 1] += spVel[j * 3 + 1] * dt; spPos[j * 3 + 2] += spVel[j * 3 + 2] * dt;
    }
    sprayGeo.attributes.position.needsUpdate = true;
  }
  function resize(w, h) { renderer.setSize(w, h, false); composer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  const out = { scene, camera, composer, bloom, key, hemi, fill, update, resize, emitSpray, scan: 0, render: () => composer.render() };
  return out;
}
