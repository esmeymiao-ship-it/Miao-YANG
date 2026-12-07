// 01 DARK RIVER — realistic version (A: Blender-built basalt cavern, scanned PBR,
// Cycles-baked lightmaps). The parts that have to move or shine are real time:
//   · planar-reflection water with flowing ripples (clip-plane reflection, works with the log depth buffer)
//   · a glow-worm vault (thousands of points with silk threads), luminous reeds and mushrooms
//   · sodium lanterns that flicker, waterfalls with mist, moonlight shafts, drifting spores and river mist
// Blender coords (x, y, z) are three (x, z, -y).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const BASE = './assets/river/';
const S_END = 330;                       // realm visible until the rider is this far along
const B = (x, y, z) => new THREE.Vector3(x, z, -y);
const LD = { pv: '#include <common>\n#include <logdepthbuf_pars_vertex>\n', v: '\n#include <logdepthbuf_vertex>\n', pf: '#include <common>\n#include <logdepthbuf_pars_fragment>\n', f: '\n#include <logdepthbuf_fragment>\n' };

const texLoader = new THREE.TextureLoader();
const texCache = new Map();
function tex(name, srgb) {
  const key = name + srgb;
  if (!texCache.has(key)) {
    const t = texLoader.load(BASE + 'tex/' + name + '.webp');
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    texCache.set(key, t);
  }
  return texCache.get(key);
}

// tri-planar PBR + baked light, with a wet band and moving caustics just above the waterline
function rockMaterial({ tex: set, scale, tint }, lightMap, lmScale, W, U) {
  const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(...tint), roughness: 1, metalness: 0, lightMap, lightMapIntensity: lmScale });
  const L = { tDiff: { value: tex(set + '_diff', true) }, tNor: { value: tex(set + '_nor', false) }, tRough: { value: tex(set + '_rough', false) }, uScale: { value: 1 / scale }, uW: { value: W }, uTime: U.uTime };
  m.customProgramCacheKey = () => 'river-triplanar';
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, L);
    sh.vertexShader = 'varying vec3 vWP; varying vec3 vWN;\n' + sh.vertexShader.replace('#include <worldpos_vertex>',
      '#include <worldpos_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = /* glsl */`
      varying vec3 vWP; varying vec3 vWN; uniform sampler2D tDiff, tNor, tRough; uniform float uScale, uW, uTime;
      vec3 triW(vec3 n){ vec3 w = pow(abs(n), vec3(4.0)); return w / (w.x + w.y + w.z); }
      vec4 tri(sampler2D t, vec3 p, vec3 w){ return texture2D(t, p.zy) * w.x + texture2D(t, p.xz) * w.y + texture2D(t, p.xy) * w.z; }
      float hsh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hsh(i), hsh(i+vec2(1,0)), f.x), mix(hsh(i+vec2(0,1)), hsh(i+vec2(1,1)), f.x), f.y); }
      float caust(vec2 p){ float c = 0.; for (int i = 0; i < 3; i++){ p = p * 1.7 + vec2(uTime * .35, -uTime * .25) + float(i) * 3.1; c += abs(sin(p.x + sin(p.y * 1.3)) * cos(p.y * .9 + sin(p.x * .8))); } return pow(clamp(c / 3., 0., 1.), 4.); }
    ` + sh.fragmentShader
      .replace('#include <map_fragment>', /* glsl */`
        vec3 nW = normalize(vWN); vec3 tw = triW(nW); vec3 P = vWP * uScale;
        vec4 albA = tri(tDiff, P, tw), albB = tri(tDiff, P * .29 + 5.1, tw);
        vec4 alb = mix(albA, albB, smoothstep(.35, .65, vn(vWP.xz * .03)) * .5);
        diffuseColor.rgb *= alb.rgb * (.85 + .3 * vn(vWP.xz * .07 + vWP.y * .05));
        // sand drifts in from the desert hall over the upward-facing floor near the mouth (three z < ~105)
        float sandK = smoothstep(108., 70., vWP.z) * smoothstep(.55, .85, nW.y) * smoothstep(-.2, .4, vWP.y - uW);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.5, .42, .33) * (.8 + .4 * vn(vWP.xz * 1.3)) * (.85 + .3 * vn(vWP.xz * .2)), sandK);
                float wetH = vWP.y - uW;
        float wet = 1. - smoothstep(0.05, 0.9, wetH);
        diffuseColor.rgb *= mix(1., .45, wet);`)
      .replace('#include <roughnessmap_fragment>', /* glsl */`
        float roughnessFactor = mix(roughness * clamp(tri(tRough, P, tw).g, .35, 1.0), .18, wet);`)
      .replace('#include <normal_fragment_maps>', /* glsl */`
        {
          vec3 tx = texture2D(tNor, P.zy).xyz * 2. - 1., ty = texture2D(tNor, P.xz).xyz * 2. - 1., tz = texture2D(tNor, P.xy).xyz * 2. - 1.;
          vec3 nx = normalize(vec3(nW.x, tx.y + nW.y, tx.x + nW.z)), ny = normalize(vec3(ty.x + nW.x, nW.y, ty.y + nW.z)), nz = normalize(vec3(tz.x + nW.x, tz.y + nW.y, nW.z));
          vec3 nWorld = normalize(nx * tw.x + ny * tw.y + nz * tw.z);
          normal = normalize((viewMatrix * vec4(nWorld, 0.0)).xyz);
          vec3 Ld = normalize(vec3(0.1, 1.0, 0.15));      // glow-worm vault overhead
          float rel = (dot(nWorld, Ld) * .5 + .5) / max(dot(nW, Ld) * .5 + .5, .25);
          diffuseColor.rgb *= clamp(mix(1.0, rel, .8), .5, 1.5);
          float lum = dot(alb.rgb, vec3(.3, .59, .11));
          diffuseColor.rgb *= mix(.7, 1.12, smoothstep(.05, .5, lum));
        }`)
      .replace('#include <emissivemap_fragment>', /* glsl */`
        #include <emissivemap_fragment>
        float cband = smoothstep(-0.1, 0.25, wetH) * (1. - smoothstep(0.6, 3.2, wetH));
        totalEmissiveRadiance += vec3(.25, .75, .9) * caust(vWP.xz * .9 + vWP.y * .4) * cband * .09;`);
  };
  return m;
}

// ---------------------------------------------------------------- water with planar reflection
function buildWater(scene, renderer, W, U, area) {
  const rt = new THREE.WebGLRenderTarget(512, 512, { type: THREE.HalfFloatType });
  const reflCam = new THREE.PerspectiveCamera();
  const texMat = new THREE.Matrix4();
  const mat = new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      tRefl: { value: null }, uTexMat: { value: new THREE.Matrix4() }, uTime: { value: 0 },
      uDeep: { value: new THREE.Color('#02060a') }, uTint: { value: new THREE.Color('#6a9fb0') }, uFlow: { value: new THREE.Vector2(0, -1) },
    }]),
    vertexShader: LD.pv + `#include <fog_pars_vertex>
      varying vec3 vWP;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vWP = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition; ${LD.v}
        #include <fog_vertex>
      }`,
    fragmentShader: LD.pf + `#include <fog_pars_fragment>
      uniform sampler2D tRefl; uniform mat4 uTexMat; uniform float uTime; uniform vec3 uDeep, uTint; uniform vec2 uFlow;
      varying vec3 vWP;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }
      float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      float hgt(vec2 p){
        vec2 q = p + uFlow * uTime * 1.4;
        return n2(q * .35) * .55 + n2(q * 1.1 + 3.1) * .3 + n2((p - uFlow * uTime * .6) * 2.7) * .15;
      }
      void main(){ ${LD.f}
        vec2 e = vec2(.08, 0.);
        float c = hgt(vWP.xz);
        vec2 g = vec2(hgt(vWP.xz + e.xy) - c, hgt(vWP.xz + e.yx) - c) / e.x;
        vec3 N = normalize(vec3(-g.x * .35, 1., -g.y * .35));
        vec3 V = normalize(cameraPosition - vWP);
        float fres = .03 + .97 * pow(1. - max(dot(V, N), 0.), 5.);
        vec4 pc = uTexMat * vec4(vWP + vec3(N.x, 0., N.z) * 1.6, 1.0);
        vec3 refl = texture2DProj(tRefl, pc).rgb;
        float d = length(cameraPosition - vWP);
        vec3 col = uDeep + refl * mix(.3, .95, fres) * uTint;
        col += vec3(.6, .9, 1.) * pow(max(dot(reflect(-V, N), normalize(vec3(.1, 1., .25))), 0.), 220.) * .25;   // glints from the vault
        gl_FragColor = vec4(col, 1.);
        #include <fog_fragment>
      }`,
  });
  const geo = new THREE.PlaneGeometry(area.w, area.l, 1, 1).rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(area.cx, W, area.cz); mesh.renderOrder = 1; scene.add(mesh);
  const clip = [new THREE.Plane(new THREE.Vector3(0, 1, 0), -W + 0.02)];
  const _p = new THREE.Vector3(), _t = new THREE.Vector3(), _d = new THREE.Vector3(), size = new THREE.Vector2();
  function render(camera, hide) {
    renderer.getDrawingBufferSize(size);
    const w = Math.max(256, Math.round(size.x * 0.5)), hgt = Math.max(256, Math.round(size.y * 0.5));
    if (rt.width !== w || rt.height !== hgt) rt.setSize(w, hgt);
    // mirror the camera in the plane y = W
    _p.copy(camera.position); _p.y = 2 * W - _p.y;
    camera.getWorldDirection(_d); _d.y = -_d.y; _t.copy(_p).add(_d);
    reflCam.position.copy(_p); reflCam.up.set(0, 1, 0); reflCam.lookAt(_t);
    reflCam.projectionMatrix.copy(camera.projectionMatrix); reflCam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    reflCam.far = camera.far; reflCam.near = camera.near; reflCam.updateMatrixWorld();
    texMat.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(reflCam.projectionMatrix).multiply(reflCam.matrixWorldInverse);
    mat.uniforms.uTexMat.value.copy(texMat);
    // projective lookup: any orientation of the mirrored camera works, the texture matrix maps world points into its image
    mesh.visible = false; const vis = hide.map((o) => o.visible); hide.forEach((o) => { o.visible = false; });
    const prevClip = renderer.clippingPlanes, prevRT = renderer.getRenderTarget();
    renderer.clippingPlanes = clip;      // (shadow maps must keep updating here: freezing them unbinds the shadow samplers)
    renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, reflCam);
    renderer.setRenderTarget(prevRT); renderer.clippingPlanes = prevClip;
    mesh.visible = true; hide.forEach((o, i) => { o.visible = vis[i]; });
    mat.uniforms.tRefl.value = rt.texture;
  }
  return { mesh, mat, render };
}

// ---------------------------------------------------------------- glow-worm vault
function buildGlowworms(group, caveMesh, W, U, count = 6000) {
  const pos = caveMesh.geometry.attributes.position, nor = caveMesh.geometry.attributes.normal;
  caveMesh.updateMatrixWorld(true);
  const nm = new THREE.Matrix3().getNormalMatrix(caveMesh.matrixWorld);
  const cand = [], p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).applyMatrix4(caveMesh.matrixWorld);
    n.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
    if (p.y > W + 9 && n.y < -0.35) cand.push(i);
  }
  const pts = new Float32Array(count * 3), seed = new Float32Array(count), lines = new Float32Array(count * 6);
  for (let k = 0; k < count && cand.length; k++) {
    const i = cand[(Math.random() * cand.length) | 0], j = cand[(Math.random() * cand.length) | 0];
    p.fromBufferAttribute(pos, i).applyMatrix4(caveMesh.matrixWorld);
    const q = new THREE.Vector3().fromBufferAttribute(pos, j).applyMatrix4(caveMesh.matrixWorld);
    if (p.distanceTo(q) < 4) p.lerp(q, Math.random());           // fill between vertices
    const drop = 0.08 + Math.random() ** 3 * 0.7;
    pts.set([p.x, p.y - drop, p.z], k * 3); seed[k] = Math.random();
    lines.set([p.x, p.y, p.z, p.x, p.y - drop, p.z], k * 6);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pts, 3)); g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uTime: U.uTime, uScale: U.uScale },
    vertexShader: LD.pv + 'attribute float seed; uniform float uTime, uScale; varying float vA;\nvoid main(){ vec4 mv = modelViewMatrix * vec4(position, 1.); float d = -mv.z;\n' +
      'vA = (.55 + .45 * sin(uTime * (0.6 + seed * 1.7) + seed * 40.)) * (.5 + seed * .5) * smoothstep(260., 40., d);\n' +
      'gl_PointSize = clamp((0.09 + seed * 0.09) * uScale / max(d, 1.), 1.6, 9.); gl_Position = projectionMatrix * mv;' + LD.v + '}',
    fragmentShader: LD.pf + 'varying float vA; void main(){' + LD.f + ' float r = length(gl_PointCoord - .5) * 2.; if (r > 1.) discard; gl_FragColor = vec4(vec3(.35, .95, 1.) * 2.2, 1.) * vA * (1. - r * r); }',
  });
  const P = new THREE.Points(g, m); P.frustumCulled = false; group.add(P);
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(lines, 3));
  const L = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: '#4fb9c8', transparent: true, opacity: 0.045, blending: THREE.AdditiveBlending, depthWrite: false, fog: true }));
  L.frustumCulled = false; group.add(L);
}

// ---------------------------------------------------------------- luminous reeds & mushrooms (instanced, sway in the vertex shader)
function bladeCluster() {
  const parts = [];
  for (let k = 0; k < 9; k++) {
    const h = 0.45 + Math.random() * 0.9, b = new THREE.PlaneGeometry(0.035, h, 1, 5);
    const p = b.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i) + h / 2; p.setY(i, y); p.setZ(i, p.getZ(i) + y * y * 0.35); }   // curve outward
    b.rotateY(Math.random() * Math.PI * 2); b.translate((Math.random() - 0.5) * 0.25, 0, (Math.random() - 0.5) * 0.25);
    const t = new Float32Array(p.count); for (let i = 0; i < p.count; i++) t[i] = p.getY(i) / h; b.setAttribute('tip', new THREE.BufferAttribute(t, 1));
    parts.push(b);
  }
  return mergeGeos(parts);
}
function mushroomCluster() {
  const parts = [];
  for (let k = 0; k < 4; k++) {
    const r = 0.06 + Math.random() * 0.13, sh = 0.08 + Math.random() * 0.22;
    const stem = new THREE.CylinderGeometry(r * 0.22, r * 0.3, sh, 6).translate(0, sh / 2, 0);
    const cap = new THREE.SphereGeometry(r, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(1, 0.55, 1).translate(0, sh, 0);
    const ox = (Math.random() - 0.5) * 0.4, oz = (Math.random() - 0.5) * 0.4;
    for (const [g, tip] of [[stem, 0.15], [cap, 1]]) {
      g.translate(ox, 0, oz); const t = new Float32Array(g.attributes.position.count).fill(tip); g.setAttribute('tip', new THREE.BufferAttribute(t, 1)); parts.push(g);
    }
  }
  return mergeGeos(parts);
}
function mergeGeos(list) {
  let n = 0, ni = 0; for (const g of list) { n += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(n * 3), tip = new Float32Array(n), idx = new Uint32Array(ni); let o = 0, oi = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array, o * 3); tip.set(g.attributes.tip.array, o);
    const ix = g.index ? g.index.array : [...Array(g.attributes.position.count).keys()];
    for (let i = 0; i < ix.length; i++) idx[oi + i] = ix[i] + o;
    o += g.attributes.position.count; oi += ix.length;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('tip', new THREE.BufferAttribute(tip, 1)); g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}
function glowFlora(group, spots, U, kind) {
  const geo = kind === 'reed' ? bladeCluster() : mushroomCluster();
  const base = kind === 'reed' ? new THREE.Color('#0a2a2a') : new THREE.Color('#1a2630');
  const glow = kind === 'reed' ? new THREE.Color('#3dffd0') : new THREE.Color('#4fc8ff');
  const m = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uBase: { value: base }, uGlow: { value: glow } }]),
    vertexShader: LD.pv + `#include <fog_pars_vertex>
      attribute float tip; uniform float uTime; varying float vT; varying float vPh;
      void main(){ vec3 p = position; vec4 iw = instanceMatrix * vec4(0., 0., 0., 1.);
        float ph = iw.x * .37 + iw.z * .23; vPh = fract(ph);
        p.x += sin(uTime * 1.3 + ph) * .06 * tip * tip; p.z += cos(uTime * 1.1 + ph * 1.3) * .05 * tip * tip;
        vT = tip; vec4 mvPosition = viewMatrix * modelMatrix * instanceMatrix * vec4(p, 1.); gl_Position = projectionMatrix * mvPosition; ${LD.v}
        #include <fog_vertex>
      }`,
    fragmentShader: LD.pf + `#include <fog_pars_fragment>
      uniform vec3 uBase, uGlow; uniform float uTime; varying float vT; varying float vPh;
      void main(){ ${LD.f}
        float pulse = .75 + .25 * sin(uTime * 1.7 + vPh * 30.);
        vec3 c = mix(uBase, uGlow * 2.6 * pulse, smoothstep(.25, 1., vT));
        gl_FragColor = vec4(c, 1.);
        #include <fog_fragment>
      }`,
  });
  m.uniforms.uTime = U.uTime;
  const im = new THREE.InstancedMesh(geo, m, spots.length), M = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  spots.forEach((p, i) => { const k = 0.7 + Math.random() * 0.9; s.set(k, k * (0.8 + Math.random() * 0.5), k); q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 6.28); M.compose(p, q, s); im.setMatrixAt(i, M); });
  im.computeBoundingSphere(); group.add(im); return im;
}

// ---------------------------------------------------------------- lanterns, falls, shafts, mist, spores
function sprite(color, size, opacity = 1) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  s.scale.setScalar(size); return s;
}
function buildLanterns(group, list) {
  const frame = new THREE.MeshStandardMaterial({ color: '#1b1714', roughness: 0.6, metalness: 0.6 });
  const core = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffb066').multiplyScalar(3), toneMapped: false });
  const boxG = new THREE.BoxGeometry(0.34, 0.5, 0.34), coreG = new THREE.BoxGeometry(0.22, 0.32, 0.22);
  const out = [];
  for (const [x, y, z] of list) {
    const p = B(x, y, z), l = new THREE.Group(); l.position.copy(p);
    const cage = new THREE.Mesh(boxG, frame); cage.scale.set(1, 1, 1); l.add(cage);
    const c = new THREE.Mesh(coreG, core); l.add(c);
    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.6, 4), frame); chain.position.y = 1.05; l.add(chain);
    const halo = sprite('#ffa24a', 3.2, 0.55), wide = sprite('#ff8a2a', 9, 0.12); l.add(halo, wide);
    group.add(l); out.push({ halo, wide, ph: Math.random() * 10 });
  }
  return out;
}
function buildFall(group, [x, y, ztop, zbot, width], U, curtain) {
  const top = B(x, y, ztop), h = ztop - zbot;
  const geo = curtain ? new THREE.CylinderGeometry(width * 0.8, width * 0.95, h, 24, 30, true, -Math.PI * 0.35, Math.PI * 0.7) : new THREE.CylinderGeometry(width * 0.22, width * 0.42, h, 16, 30, true);
  geo.translate(0, -h / 2, 0);
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uH: { value: h } }]),
    vertexShader: LD.pv + `#include <fog_pars_vertex>
      varying vec2 vUv; varying float vF; void main(){ vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(position, 1.); vec3 n = normalize(normalMatrix * normal); vF = abs(dot(n, normalize(-mvPosition.xyz)));
        gl_Position = projectionMatrix * mvPosition; ${LD.v}
        #include <fog_vertex>
      }`,
    fragmentShader: LD.pf + `#include <fog_pars_fragment>
      uniform float uTime, uH; varying vec2 vUv; varying float vF;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }
      float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      void main(){ ${LD.f}
        float y = vUv.y * uH * .25;
        float s = n2(vec2(vUv.x * 46., y + uTime * 3.2)) * .6 + n2(vec2(vUv.x * 110., y * 2.2 + uTime * 5.)) * .4;
        float a = smoothstep(.45, .98, s) * (.25 + .75 * vF) * smoothstep(0., .05, vUv.y) * smoothstep(1., .9, vUv.y);
        a = max(a, .05 * smoothstep(.0, .3, 1. - vUv.y));
        gl_FragColor = vec4(vec3(.72, .86, .96) * (.85 + s * .5), a * .6);
        #include <fog_fragment>
      }`,
  });
  m.uniforms.uTime = U.uTime;
  const mesh = new THREE.Mesh(geo, m); mesh.position.copy(top);
  if (curtain) mesh.rotation.y = Math.PI;     // the back fall faces down the river
  group.add(mesh);
  // mist cloud and churn at the foot
  const foot = B(x, y, zbot + 0.6);
  const N = curtain ? 70 : 28, mp = new Float32Array(N * 3), sd = new Float32Array(N);
  for (let i = 0; i < N; i++) { mp.set([foot.x + (Math.random() - 0.5) * width * 1.6, foot.y, foot.z + (Math.random() - 0.5) * width * 1.2], i * 3); sd[i] = Math.random(); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(mp, 3)); g.setAttribute('seed', new THREE.BufferAttribute(sd, 1));
  const mm = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, uniforms: { uTime: U.uTime, uScale: U.uScale, uW: { value: width } },
    vertexShader: LD.pv + 'attribute float seed; uniform float uTime, uScale, uW; varying float vA;\nvoid main(){ float t = fract(seed + uTime * .18); vec3 p = position + vec3(sin(seed * 31.) , t * 4.5, cos(seed * 17.)) * vec3(t * 2., 1., t * 2.);\n vec4 mv = modelViewMatrix * vec4(p, 1.); gl_PointSize = min((2. + t * 6.) * uW * .3 * uScale / max(1., -mv.z), 600.); vA = (1. - t) * smoothstep(0., .1, t) * .16; gl_Position = projectionMatrix * mv;' + LD.v + '}',
    fragmentShader: LD.pf + 'varying float vA; void main(){' + LD.f + ' float r = length(gl_PointCoord - .5) * 2.; if (r > 1.) discard; gl_FragColor = vec4(vec3(.8, .9, 1.), vA * (1. - r * r)); }',
  });
  const pts = new THREE.Points(g, mm); pts.frustumCulled = false; group.add(pts);
}
function buildShaft(group, [x, y, z, w, l], W) {
  const top = B(x, y, z), h = z - W;
  const geo = new THREE.BoxGeometry(w * 1.4, h, l * 1.05, 1, 12, 1).translate(0, -h / 2, 0);
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: { uH: { value: h } },
    vertexShader: LD.pv + 'varying float vY; varying float vF; void main(){ vY = -position.y; vec4 mv = modelViewMatrix * vec4(position, 1.); vec3 n = normalize(normalMatrix * normal); vF = abs(dot(n, normalize(-mv.xyz))); gl_Position = projectionMatrix * mv;' + LD.v + '}',
    fragmentShader: LD.pf + 'uniform float uH; varying float vY; varying float vF; void main(){' + LD.f + ' float t = clamp(vY / uH, 0., 1.); float a = (1. - t * .75) * pow(vF, 1.6) * .07; gl_FragColor = vec4(vec3(.62, .8, 1.) * a, 1.); }',
  });
  const mesh = new THREE.Mesh(geo, m); mesh.position.copy(top); group.add(mesh);
}
function buildDrift(group, U, W) {
  // spores: slow glowing motes around the rider; mist: low banks of cold vapour over the water
  const N = 900, box = 70, off = new Float32Array(N * 3), sd = new Float32Array(N);
  for (let i = 0; i < N; i++) { off.set([Math.random() * box, Math.random() * 14, Math.random() * box], i * 3); sd[i] = Math.random(); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(off, 3)); g.setAttribute('seed', new THREE.BufferAttribute(sd, 1));
  const spores = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uTime: U.uTime, uScale: U.uScale, uFocus: U.uFocus, uBox: { value: box }, uW: { value: W } },
    vertexShader: LD.pv + 'attribute float seed; uniform float uTime, uScale, uBox, uW; uniform vec3 uFocus; varying float vA; varying float vS;\nvoid main(){ vec3 p = position; p.y += uTime * (.15 + seed * .25); p.x += sin(uTime * .3 + seed * 20.) * 1.5; p.y = mod(p.y, 14.) + uW + .3;\n p.xz = mod(p.xz - uFocus.xz + uBox * .5, uBox) - uBox * .5 + uFocus.xz;\n vec4 mv = viewMatrix * vec4(p, 1.); float d = -mv.z; gl_PointSize = clamp(.07 * uScale / max(d, 1.), 1.2, 6.); vA = (.4 + .6 * sin(uTime * (1. + seed * 2.) + seed * 50.)) * smoothstep(45., 8., d) * smoothstep(.5, 2., d); vS = seed; gl_Position = projectionMatrix * mv;' + LD.v + '}',
    fragmentShader: LD.pf + 'varying float vA; varying float vS; void main(){' + LD.f + ' float r = length(gl_PointCoord - .5) * 2.; if (r > 1.) discard; vec3 c = mix(vec3(.3, 1., .85), vec3(.45, .8, 1.), vS); gl_FragColor = vec4(c * 2. * max(vA, 0.) * (1. - r), 1.); }',
  });
  const sp = new THREE.Points(g, spores); sp.frustumCulled = false; group.add(sp);
  const M = 160, mp = new Float32Array(M * 3), ms = new Float32Array(M), mbox = 220;
  for (let i = 0; i < M; i++) { mp.set([Math.random() * mbox, Math.random() * 1.8, Math.random() * mbox], i * 3); ms[i] = Math.random(); }
  const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.BufferAttribute(mp, 3)); mg.setAttribute('seed', new THREE.BufferAttribute(ms, 1));
  const mist = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: { uTime: U.uTime, uScale: U.uScale, uFocus: U.uFocus, uBox: { value: mbox }, uW: { value: W } },
    vertexShader: LD.pv + 'attribute float seed; uniform float uTime, uScale, uBox, uW; uniform vec3 uFocus; varying float vA; varying float vS;\nvoid main(){ vec3 p = position; p.z -= uTime * (.6 + seed * .8); p.y += uW + .4;\n p.xz = mod(p.xz - uFocus.xz + uBox * .5, uBox) - uBox * .5 + uFocus.xz;\n vec4 mv = viewMatrix * vec4(p, 1.); float d = -mv.z; gl_PointSize = min((10. + seed * 14.) * uScale / max(1., d), 900.); vA = (.05 + .05 * seed) * smoothstep(5., 25., d) * smoothstep(160., 70., d); vS = seed; gl_Position = projectionMatrix * mv;' + LD.v + '}',
    fragmentShader: LD.pf + 'uniform float uTime; varying float vA; varying float vS; void main(){' + LD.f + ' vec2 q = gl_PointCoord - .5; float r = length(q) * 2.; if (r > 1.) discard; float a = vA * (1. - r * r) * (.6 + .4 * sin(q.x * 9. + vS * 20. + uTime * .3)); gl_FragColor = vec4(vec3(.55, .66, .74), a); }',
  });
  const mi = new THREE.Points(mg, mist); mi.frustumCulled = false; group.add(mi);
}

// ---------------------------------------------------------------- realm
export async function buildRiverReal(scene, route, renderer, onProgress) {
  const group = new THREE.Group(); group.name = 'realm:darkriver'; scene.add(group);
  const meta = await (await fetch(BASE + 'river_meta.json')).json();
  const lay = meta.layout, W = lay.W, LM = (meta.lm_div || 2) * Math.PI * 1.5;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [stat, rocks] = await Promise.all([
    loader.loadAsync(BASE + 'river_static.glb', (e) => e.total && onProgress?.(0.8 * e.loaded / e.total)),
    loader.loadAsync(BASE + 'river_rocks.glb').catch(() => null),
  ]);
  const U = { uTime: { value: 0 }, uScale: { value: 800 }, uFocus: { value: new THREE.Vector3() } };
  const lmTex = (name) => { const t = texLoader.load(BASE + name.replace('.png', '.webp')); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.channel = 0; return t; };

  let cave = null;
  stat.scene.traverse((o) => {
    if (!o.isMesh) return;
    const gname = Object.keys(meta.groups).find((k) => o.name.startsWith(k) || o.parent?.name?.startsWith(k));
    const info = meta.groups[gname]; if (!info) return;
    const lm = lmTex(info.lightmap);
    const mi = info.materials.find((x) => x.name === o.material.name) || info.materials[0];
    o.material = rockMaterial(mi, lm, LM, W, U);
    o.receiveShadow = true; o.castShadow = false;      // light is baked; only the bike casts live shadows here
    if (gname === 'G_RCave') cave = o;
  });
  group.add(stat.scene);
  if (rocks) {
    const info = meta.groups.G_RRocks, lm = texLoader.load(BASE + info.lightmap.replace('.png', '.webp'));
    lm.flipY = false; lm.colorSpace = THREE.SRGBColorSpace; lm.channel = 1;
    rocks.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.material = o.material.clone(); o.material.lightMap = lm; o.material.lightMapIntensity = LM; o.material.envMapIntensity = 0.2;
      o.castShadow = false; o.receiveShadow = true;
    });
    group.add(rocks.scene);
  }

  // water over the whole cavern; the bed climbs out of it near the mouth
  const water = buildWater(scene, renderer, W, U, { cx: -6, cz: 210, w: 140, l: 320 });
  group.add(water.mesh);
  if (cave) buildGlowworms(group, cave, W, U);
  // flora: reeds near the water, mushrooms higher on the basalt
  const low = [], high = [];
  for (const [x, y, z] of lay.basalt_tops) { const p = B(x, y, z); (z < W + 1.6 ? low : high).push(p); }
  glowFlora(group, low.filter(() => Math.random() < 0.8), U, 'reed');
  glowFlora(group, high.filter(() => Math.random() < 0.45), U, 'mush');
  const lanterns = buildLanterns(group, lay.lanterns);
  lay.falls.forEach((f, i) => buildFall(group, f, U, i === 0));
  lay.shafts.forEach((s) => buildShaft(group, s, W));
  buildDrift(group, U, W);

  const others = [];          // big things the reflection does not need (filled in by main after all realms exist)
  let t = 0;
  return {
    group, W, water, meta,
    hideInReflection(list) { others.push(...list); },
    update(dt, s, camera) {
      group.visible = s < S_END;
      if (!group.visible) return;
      t += dt; U.uTime.value = t; water.mat.uniforms.uTime.value = t;
      U.uScale.value = innerHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
      U.uFocus.value.copy(camera.position);
      for (const l of lanterns) { const f = 0.85 + 0.1 * Math.sin(t * 11 + l.ph) + 0.06 * Math.sin(t * 23.7 + l.ph * 3); l.halo.material.opacity = 0.55 * f; l.wide.material.opacity = 0.12 * f; }
      if (camera.position.y > W && !window.__noRefl) water.render(camera, others);
    },
  };
}
