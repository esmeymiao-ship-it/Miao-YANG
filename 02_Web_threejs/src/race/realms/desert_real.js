// 02 UNDER DESERT — realistic version (A + C):
//   A: Blender-built desert with scanned PBR materials (sampled tri-planar in
//      world space here) and Cycles-baked lightmaps (direct + bounce light);
//      scanned rocks / plants / dead trees as GPU instances.
//   C: Cycles panoramas of the far cave, used as the fog colour so distant
//      geometry dissolves into the offline-rendered depth (crossfaded by route).
// Light shafts under the ceiling wells are additive volumes; wind-blown sand
// comes from dust.js.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { buildDust } from './dust.js';
import { cutAperture, carveLane } from '../map.js';

const BASE = './assets/desert/';
const S0 = 288, S1 = 1174;
const LM_SCALE = 4 * Math.PI;     // lightmaps are stored as irradiance/4, gamma 2.2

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

// Tri-planar PBR in world space + lightmap from the bake
function realMaterial({ set, scale, tint }, lightMap) {
  const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(...tint), roughness: 1, metalness: 0, lightMap, lightMapIntensity: LM_SCALE });
  const U = { tDiff: { value: tex(set + '_diff', true) }, tNor: { value: tex(set + '_nor', false) }, tRough: { value: tex(set + '_rough', false) }, uScale: { value: scale } };
  m.customProgramCacheKey = () => 'real-triplanar';
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = 'varying vec3 vWP; varying vec3 vWN;\n' + sh.vertexShader.replace('#include <worldpos_vertex>',
      '#include <worldpos_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = /* glsl */`
      varying vec3 vWP; varying vec3 vWN; uniform sampler2D tDiff, tNor, tRough; uniform float uScale;
      vec3 triW(vec3 n){ vec3 w = pow(abs(n), vec3(4.0)); return w / (w.x + w.y + w.z); }
      vec4 tri(sampler2D t, vec3 p, vec3 w){ return texture2D(t, p.zy) * w.x + texture2D(t, p.xz) * w.y + texture2D(t, p.xy) * w.z; }
      // de-tile: blend two scales with a slow noise so repeats break up at distance
      float hsh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hsh(i), hsh(i+vec2(1,0)), f.x), mix(hsh(i+vec2(0,1)), hsh(i+vec2(1,1)), f.x), f.y); }
    ` + sh.fragmentShader
      .replace('#include <map_fragment>', /* glsl */`
        vec3 nW = normalize(vWN); vec3 tw = triW(nW); vec3 P = vWP * uScale;
        float big = vn(vWP.xz * .025) ;
        vec4 albA = tri(tDiff, P, tw), albB = tri(tDiff, P * .31 + 7.3, tw);
        vec4 alb = mix(albA, albB, smoothstep(.35, .65, big) * .55);
        diffuseColor.rgb *= alb.rgb * (.88 + .24 * vn(vWP.xz * .06));`)
      .replace('#include <roughnessmap_fragment>', /* glsl */`
        float roughnessFactor = roughness * clamp(tri(tRough, P, tw).g, .35, 1.0);`)
      .replace('#include <normal_fragment_maps>', /* glsl */`
        {
          vec3 tx = tri(tNor, P, vec3(1., 0., 0.)).xyz * 2. - 1., ty = texture2D(tNor, P.xz).xyz * 2. - 1., tz = texture2D(tNor, P.xy).xyz * 2. - 1.;
          tx = texture2D(tNor, P.zy).xyz * 2. - 1.;
          // whiteout blend of the three planar normal maps into world space
          vec3 nx = vec3(0., tx.y + nW.y, tx.x + nW.z), ny = vec3(ty.x + nW.x, 0., ty.y + nW.z), nz = vec3(tz.x + nW.x, tz.y + nW.y, 0.);
          nx = normalize(vec3(nW.x, nx.y, nx.z)); ny = normalize(vec3(ny.x, nW.y, ny.z)); nz = normalize(vec3(nz.x, nz.y, nW.z));
          vec3 nWorld = normalize(nx * tw.x + ny * tw.y + nz * tw.z);
          normal = normalize((viewMatrix * vec4(nWorld, 0.0)).xyz);
          // baked light is not directional: put the normal-map relief back against the dominant light (sun through the wells + sky above)
          vec3 Ld = normalize(vec3(0.05, 0.89, 0.46) + vec3(0., .6, 0.));
          float rel = (dot(nWorld, Ld) * .5 + .5) / max(dot(nW, Ld) * .5 + .5, .25);
          diffuseColor.rgb *= clamp(mix(1.0, rel, .85), .45, 1.6);
          // cavity darkening from the albedo luminance (grains / cracks read deeper)
          float lum = dot(alb.rgb, vec3(.3, .59, .11));
          diffuseColor.rgb *= mix(.75, 1.12, smoothstep(.05, .5, lum));
        }`);
  };
  return m;
}

export async function buildDesertReal(scene, route, renderer, onProgress) {
  const group = new THREE.Group(); group.name = 'realm:underdesert'; scene.add(group);
  const meta = await (await fetch(BASE + 'desert_meta.json')).json();
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [stat, scat, props, scatLo] = await Promise.all([
    loader.loadAsync(BASE + 'desert_static.glb', (e) => e.total && onProgress?.(0.5 * e.loaded / e.total)),
    loader.loadAsync(BASE + 'desert_scatter.glb', (e) => e.total && onProgress?.(0.5 + 0.5 * e.loaded / e.total)),
    loader.loadAsync(BASE + 'desert_props.glb'),
    loader.loadAsync(BASE + 'desert_scatter_lo.glb').catch(() => null),
  ]);
  props.scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  group.add(props.scene);

  // ---- baked static desert
  const lmCache = {};
  stat.scene.traverse((o) => {
    if (!o.isMesh) return;
    const gname = Object.keys(meta).find((k) => k.startsWith('G_') && (o.name.startsWith(k) || o.parent?.name?.startsWith(k)));
    const g = meta[gname]; if (!g) return;
    if (!lmCache[g.lightmap]) { const t = texLoader.load(BASE + g.lightmap.replace('.png', '.webp')); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.channel = 0; lmCache[g.lightmap] = t; }
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const out = mats.map((mm) => {
      const md = g.materials.find((x) => x.name === mm.name) || g.materials[0];
      const set = md.tex || 'concrete_layers_02';
      return realMaterial({ set, scale: md.scale || 0.2, tint: md.tint || [1, 1, 1] }, lmCache[g.lightmap]);
    });
    o.material = Array.isArray(o.material) ? out : out[0];
    o.receiveShadow = true; o.castShadow = gname !== 'G_Terrain' && gname !== 'G_Ceiling';
  });
  group.add(stat.scene);
  stat.scene.updateMatrixWorld(true);
  // (the pipe aperture is cut in Blender before baking, so the ceiling keeps its lightmap UVs)
  // the dunes bury the first metres of the pipe: lower terrain/dune vertices over the lane there
  carveLane(stat.scene, route, 1150, 1300, (o) => /G_Terrain|G_Dunes/.test(o.name));

  // ---- scanned rocks, plants, dead wood (instanced)
  scat.scene.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    const ms = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of ms) { m.envMapIntensity = 0.4; if (m.map) m.map.anisotropy = 8; if (m.transparent && m.alphaTest === 0) { m.alphaTest = 0.4; m.transparent = false; } }
  });
  // split each instanced mesh into 50 m chunks so frustum + distance culling can skip most of them
  const chunks = [];
  {
    const src = []; scat.scene.traverse((o) => { if (o.isInstancedMesh) src.push(o); });
    const lo = []; scatLo?.scene.traverse((o) => { if (o.isInstancedMesh) lo.push(o); });
    const useLo = lo.length === src.length && lo.every((o, i) => o.count === src[i].count);
    const m4 = new THREE.Matrix4(), p = new THREE.Vector3();
    for (const [si, im] of src.entries()) {
      const loGeo = useLo ? lo[si].geometry : null;
      im.updateMatrixWorld(true);
      const buckets = new Map();
      for (let i = 0; i < im.count; i++) {
        im.getMatrixAt(i, m4); m4.premultiply(im.matrixWorld); p.setFromMatrixPosition(m4);
        const k = Math.floor(p.z / 50) + ":" + Math.floor(p.x / 50);
        if (!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(m4.clone());
      }
      const r = im.geometry.boundingSphere || (im.geometry.computeBoundingSphere(), im.geometry.boundingSphere);
      const small = r.radius < 0.6;            // grass, flowers, pebbles: shorter draw distance
      for (const list of buckets.values()) {
        const c = new THREE.InstancedMesh(im.geometry, im.material, list.length);
        list.forEach((m, i) => c.setMatrixAt(i, m)); c.computeBoundingSphere();
        c.castShadow = !small; c.receiveShadow = true;
        c.userData.cull = small ? 85 : 260; group.add(c); chunks.push(c);
        if (loGeo) {   // far version: ~12% of the triangles, swapped in beyond ~22 m
          const l = new THREE.InstancedMesh(loGeo, im.material, list.length);
          list.forEach((m, i) => l.setMatrixAt(i, m)); l.computeBoundingSphere(); l.receiveShadow = true; l.visible = false;
          group.add(l); c.userData.lo = l;
        }
      }
    }
  }

  // ---- light shafts under the wells (sun direction from the bake)
  const sun = new THREE.Vector3(...meta.sun_dir).normalize();
  const shaftMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uA: { value: 0.16 } },
    vertexShader: '#include <common>\n#include <logdepthbuf_pars_vertex>\nvarying vec2 vUv; varying vec3 vW; varying float vF; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vec4 mv = viewMatrix * w; vec3 n = normalize(normalMatrix * normal); vF = abs(dot(n, normalize(-mv.xyz))); gl_Position = projectionMatrix * mv;\n#include <logdepthbuf_vertex>\n}',
    fragmentShader: `#include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float uTime, uA; varying vec2 vUv; varying vec3 vW; varying float vF;
      float h(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5); }
      void main(){
        #include <logdepthbuf_fragment>
        float motes = step(.9965, h(floor(vW * 2.2 + vec3(0., -uTime * .5, 0.))));
        float edge = pow(vF, 1.3);
        float fall = smoothstep(0.0, .25, vUv.y) * (.45 + .55 * vUv.y);
        gl_FragColor = vec4(vec3(1., .9, .76) * (uA * edge * fall + motes * .6 * edge), 1.); }`,
  });
  for (const w of meta.wells) {
    const top = new THREE.Vector3(...w.pos), len = (top.y + 1) / -sun.y, size = w.size * 0.95;
    const geo = new THREE.CylinderGeometry(size * 0.72, size * 0.8, len, 4, 1, true); geo.rotateY(Math.PI / 4); geo.translate(0, -len / 2, 0);
    const m = new THREE.Mesh(geo, shaftMat); m.position.copy(top);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), sun); m.frustumCulled = false; group.add(m);
  }

  // ---- panoramas of the far cave as fog colour (C)
  const panos = [0, 1, 2].map((i) => { const t = texLoader.load(BASE + `pano_${i}.jpg`); t.colorSpace = THREE.SRGBColorSpace; t.mapping = THREE.EquirectangularReflectionMapping; return t; });
  const PANO = { uPanoA: { value: panos[0] }, uPanoB: { value: panos[1] }, uPanoT: { value: 0 }, uPanoMix: { value: 0 }, uPanoGain: { value: 2.0 } };
  const panoS = [450, 760, 1050];
  const addPanoFog = (m) => {
    if (!m || m.isShaderMaterial || m.userData.panoFog) return;
    m.userData.panoFog = true;
    const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey?.bind(m);
    m.onBeforeCompile = (sh, r) => {
      prev?.call(m, sh, r);
      Object.assign(sh.uniforms, PANO);
      sh.vertexShader = sh.vertexShader.replace('#include <fog_pars_vertex>', '#include <fog_pars_vertex>\nvarying vec3 vFogDir;')
        .replace('#include <fog_vertex>', '#include <fog_vertex>\nvFogDir = transpose(mat3(viewMatrix)) * mvPosition.xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <fog_pars_fragment>', `#include <fog_pars_fragment>
        varying vec3 vFogDir; uniform sampler2D uPanoA, uPanoB; uniform float uPanoT, uPanoMix, uPanoGain;
        vec3 panoAt(vec3 d){ d = normalize(d); vec2 uv = vec2(atan(d.x, -d.z) / 6.2831853 + .5, asin(clamp(d.y, -1., 1.)) / 3.14159265 + .5);
          return mix(texture2D(uPanoA, uv).rgb, texture2D(uPanoB, uv).rgb, uPanoT) * uPanoGain; }`)
        .replace('#include <fog_fragment>', `#ifdef USE_FOG
          float fogDepth2 = length(vFogDir);
          float ff = smoothstep(fogNear, fogFar, fogDepth2);
          vec3 fc = mix(fogColor, panoAt(vFogDir), uPanoMix);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, fc, ff);
        #endif`);
    };
    m.customProgramCacheKey = () => (prevKey ? prevKey() : '') + '|panofog';
    m.needsUpdate = true;
  };
  scene.traverse((o) => { if (o.isMesh) (Array.isArray(o.material) ? o.material : [o.material]).forEach(addPanoFog); });

  // ---- wind-blown sand
  const devils = [];
  for (const s of [380, 610, 860, 1060]) { const f = route.frameAt(s), off = (s % 3 ? 1 : -1) * 55; devils.push({ x: f.p.x + f.right.x * off, y: 0, z: f.p.z + f.right.z * off, h: 28 }); }
  const dust = buildDust(group, { devils });

  let t = 0;
  return {
    group, anchors: [], addPanoFog,
    update(dt, s, camera, fog) {
      // keep the realm loaded through the pipe climb (its ceiling covers the lower pipe)
      group.visible = s > S0 - 240 && s < 1600;
      // pano crossfade along the route
      let i = 0; while (i < panoS.length - 2 && s > panoS[i + 1]) i++;
      PANO.uPanoA.value = panos[i]; PANO.uPanoB.value = panos[i + 1];
      PANO.uPanoT.value = THREE.MathUtils.clamp((s - panoS[i]) / (panoS[i + 1] - panoS[i]), 0, 1);
      PANO.uPanoMix.value = THREE.MathUtils.smoothstep(s, S0 - 60, S0) * (1 - THREE.MathUtils.smoothstep(s, S1 + 120, S1 + 260));
      if (!group.visible) return;
      t += dt; shaftMat.uniforms.uTime.value = t;
      if (camera) for (const c of chunks) {
        const d = c.boundingSphere.center.distanceTo(camera.position) - c.boundingSphere.radius, on = d < c.userData.cull, lo = c.userData.lo;
        // chunks are 100 m wide, so LOD per chunk is coarse: near chunk hi, others lo
        if (lo) { c.visible = on && d < 22; lo.visible = on && d >= 22; } else c.visible = on;
      }
      if (camera) { const fp = camera.position.clone(); fp.y = route.pointAt(s).y; dust.update(dt, fp, camera, fog); }
    },
  };
}
