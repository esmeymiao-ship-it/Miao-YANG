// V01 loader + livery shader.
// The shell is split into surfaces the player can select:
//   0 left fairing, 1 right fairing (side-facing panels), 2 tank & spine (top),
//   3 rims (teal rings on the wheels), 4 trim (the orange parts, on every material).
// Each surface has its own base colour and finish; the selected surface glows.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { computeBoundsTree, acceleratedRaycast } from '../vendor/three-mesh-bvh.module.js';

THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

export const ZONES = [
  { id: 'fairingL', name: 'SIDE FAIRING', sub: 'LEFT', cn: '左侧整流罩' },
  { id: 'fairingR', name: 'SIDE FAIRING', sub: 'RIGHT', cn: '右侧整流罩' },
  { id: 'spine', name: 'TANK SPINE', sub: 'TOP', cn: '油箱脊板' },
  { id: 'rims', name: 'RIM RINGS', sub: 'WHEELS', cn: '轮圈' },
  { id: 'trim', name: 'TRIM', sub: 'ORANGE PARTS', cn: '橙色辅件' },
];

export const FINISHES = {
  matte: { rough: 1.3, metal: -0.3, paintRough: 0.8 },
  satin: { rough: 1.0, metal: 0.0, paintRough: 0.48 },
  metal: { rough: 0.42, metal: 0.55, paintRough: 0.25 },
};

// measured from the factory textures (sRGB hue 0..1, linear luminance)
const TEAL = { hue: 0.496, lum: 0.197 };
const ORANGE = { hue: 0.064, lum: 0.16 };

// shared zone test, also used by the paint shaders
export const ZONE_GLSL = /* glsl */`
vec3 strataZoneWeights(vec3 p, vec3 n) {
  float side = smoothstep(0.42, 0.62, abs(normalize(n).x));
  float r = smoothstep(-0.008, 0.008, p.x);
  return vec3(side * (1.0 - r), side * r, 1.0 - side);
}`;

const VERT_HEAD = `varying vec3 vStrataPos;\nvarying vec3 vStrataNrm;\nuniform mat4 uRootInv;\n`;
const VERT_BODY = `
  vStrataPos = (uRootInv * modelMatrix * vec4(transformed, 1.0)).xyz;
  vStrataNrm = normalize(mat3(uRootInv * modelMatrix) * objectNormal);`;

const FRAG_HEAD = /* glsl */`
varying vec3 vStrataPos;
varying vec3 vStrataNrm;
uniform vec3 uZoneColor[4];
uniform float uZoneOn[4];
uniform vec2 uZoneFinish[4];
uniform vec3 uTrimColor;
uniform float uTrimOn;
uniform float uSel;
uniform float uHover;
uniform float uPulse;
uniform vec3 uHi;
uniform float uPaintRough;
uniform float uRust;
#ifdef STRATA_OVERLAY
uniform sampler2D uOverlay;
#endif
${ZONE_GLSL}
vec4 strataZ = vec4(0.0);
float strataTrim = 0.0;
float strataPaintA = 0.0;
float strataRust = 0.0;
float strataH3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float strataN3(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(strataH3(i), strataH3(i + vec3(1,0,0)), f.x), mix(strataH3(i + vec3(0,1,0)), strataH3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(strataH3(i + vec3(0,0,1)), strataH3(i + vec3(1,0,1)), f.x), mix(strataH3(i + vec3(0,1,1)), strataH3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
vec3 strataHsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-10)), d / (q.x + 1e-10), q.x);
}
float strataHueNear(float h, float c, float w) {
  float d = abs(fract(h - c + 0.5) - 0.5);
  return 1.0 - smoothstep(w * 0.55, w, d);
}
vec3 strataRecolor(vec3 lin) {
#if defined(STRATA_WHEEL)
  strataZ = vec4(0.0, 0.0, 0.0, 1.0);
#elif defined(STRATA_MECH)
  strataZ = vec4(0.0);
#else
  strataZ = vec4(strataZoneWeights(vStrataPos, vStrataNrm), 0.0);
#endif
  vec3 s = strataHsv(pow(max(lin, vec3(0.0)), vec3(1.0 / 2.2)));
  // ---- weathering: uRust 0 = rust removed, 0.35 = factory, 1 = heavy rust
  {
    float found = strataHueNear(s.x, 0.055, 0.075) * smoothstep(0.28, 0.45, s.y) * (1.0 - smoothstep(0.5, 0.68, s.z)) * smoothstep(0.06, 0.14, s.z);
    float removeAmt = 1.0 - smoothstep(0.0, 0.35, uRust);
#if defined(STRATA_MECH)
    vec3 clean = vec3(0.045, 0.047, 0.052) * (0.7 + 0.6 * s.z);
#else
    vec3 clean = vec3(0.153, 0.287, 0.279) * (0.8 + 0.5 * s.z);
#endif
    lin = mix(lin, clean, found * removeAmt);
    float addAmt = smoothstep(0.35, 1.0, uRust);
    vec3 q = vStrataPos * 8.0;
    float fb = strataN3(q) * 0.5 + strataN3(q * 2.7 + 7.1) * 0.3 + strataN3(q * 8.3 - 3.3) * 0.2;
    float pits = strataN3(q * 26.0);
    float th = mix(1.02, 0.5, addAmt);
    float added = smoothstep(th, th + 0.04, fb + (pits - 0.5) * 0.22) * step(0.001, addAmt);
    float halo = smoothstep(th - 0.09, th, fb + (pits - 0.5) * 0.22) * (1.0 - added) * step(0.001, addAmt);   // stained ring around each patch
    float tone = strataN3(q * 13.0);
    vec3 rustCol = mix(vec3(0.045, 0.016, 0.007), vec3(0.24, 0.07, 0.022), tone * tone) * (0.65 + 0.7 * pits);
    lin = mix(lin, lin * vec3(0.55, 0.42, 0.33), halo * 0.7);
    lin = mix(lin, rustCol, added);
    strataRust = max(found * (1.0 - removeAmt), added);
    s = strataHsv(pow(max(lin, vec3(0.0)), vec3(1.0 / 2.2)));
  }
  float lum = dot(lin, vec3(0.2126, 0.7152, 0.0722));
  float teal = strataHueNear(s.x, ${TEAL.hue.toFixed(3)}, 0.13) * smoothstep(0.03, 0.13, s.y);
  vec3 outc = lin;
  for (int i = 0; i < 4; i++) {
    if (uZoneOn[i] > 0.5) {
      vec3 t = min(uZoneColor[i] * mix(1.0, lum / ${TEAL.lum.toFixed(3)}, 0.65), vec3(1.1));
      outc = mix(outc, t, teal * strataZ[i] * (1.0 - strataRust));
    }
  }
  strataTrim = strataHueNear(s.x, ${ORANGE.hue.toFixed(3)}, 0.07) * smoothstep(0.5, 0.75, s.y) * smoothstep(0.3, 0.55, s.z);
  strataTrim *= 1.0 - strataRust;
  if (uTrimOn > 0.5) outc = mix(outc, min(uTrimColor * mix(1.0, lum / ${ORANGE.lum.toFixed(3)}, 0.65), vec3(1.1)), strataTrim);
  return outc;
}
float strataZoneW(float z) {
  if (z < -0.5) return 0.0;
  if (z > 3.5) return strataTrim;
  int i = int(z + 0.5);
  return strataZ[i];
}`;

function patch(material, uniforms, defines) {
  material.defines = { ...(material.defines || {}), ...defines };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_HEAD)
      .replace('#include <project_vertex>', '#include <project_vertex>' + VERT_BODY);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_HEAD)
      .replace('#include <map_fragment>', `#include <map_fragment>
        diffuseColor.rgb = strataRecolor(diffuseColor.rgb);
        #ifdef STRATA_OVERLAY
          vec4 strataOv = texture2D(uOverlay, vMapUv);
          strataPaintA = strataOv.a;
          diffuseColor.rgb = diffuseColor.rgb * (1.0 - strataOv.a) + strataOv.rgb;
        #endif
        {
          float hiW = clamp(strataZoneW(uSel) * uPulse * 0.7 + strataZoneW(uHover) * 0.38, 0.0, 0.85);
          diffuseColor.rgb = mix(diffuseColor.rgb, uHi, hiW);
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        {
          float zs = strataZ.x + strataZ.y + strataZ.z + strataZ.w;
          float rm = dot(strataZ, vec4(uZoneFinish[0].x, uZoneFinish[1].x, uZoneFinish[2].x, uZoneFinish[3].x)) + (1.0 - zs);
          roughnessFactor = clamp(mix(mix(roughnessFactor * rm, 0.95, strataRust), uPaintRough, strataPaintA), 0.04, 1.0);
        }`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = mix(mix(clamp(metalnessFactor + dot(strataZ, vec4(uZoneFinish[0].y, uZoneFinish[1].y, uZoneFinish[2].y, uZoneFinish[3].y)), 0.0, 1.0), 0.05, strataRust), 0.15, strataPaintA);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          float fres = 1.0 - abs(dot(normal, normalize(vViewPosition)));
          float rim = pow(fres, 2.2) * 1.6 + 0.05;
          totalEmissiveRadiance += uHi * rim * (strataZoneW(uSel) * uPulse * 0.8 + strataZoneW(uHover) * 0.35);
        }`);
  };
  material.customProgramCacheKey = () => 'strata3-' + Object.keys(defines).join('-');
  material.needsUpdate = true;
}

export async function loadBike(url, onProgress) {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(url, (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); });
  const root = gltf.scene;

  const U = {
    uZoneColor: { value: [0, 1, 2, 3].map(() => new THREE.Color()) },
    uZoneOn: { value: [0, 0, 0, 0] },
    uZoneFinish: { value: [0, 1, 2, 3].map(() => new THREE.Vector2(1, 0)) },
    uTrimColor: { value: new THREE.Color() }, uTrimOn: { value: 0 },
    uSel: { value: -1 }, uHover: { value: -1 }, uPulse: { value: 1 },
    uHi: { value: new THREE.Color('#19e3f5') },
    uPaintRough: { value: 0.48 },
    uRust: { value: 0.35 },
    uOverlay: { value: null },
    uRootInv: { value: new THREE.Matrix4() },
  };

  const shellMeshes = [], paintMeshes = [], allMeshes = [], wheelMeshes = [];
  let shellMat = null, mechMat = null;
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    allMeshes.push(o);
    o.geometry.computeBoundsTree();
    if (o.material.name === 'Carena') {
      shellMat = o.material; shellMeshes.push(o);
      if (/Wheel/.test(o.name)) wheelMeshes.push(o); else paintMeshes.push(o);
    } else mechMat = o.material;
  });
  if (!shellMat || !mechMat) throw new Error('V01 materials not found in model');
  const wheelMat = shellMat.clone();
  wheelMeshes.forEach((m) => { m.material = wheelMat; });
  patch(shellMat, U, { STRATA_OVERLAY: '' });
  patch(wheelMat, U, { STRATA_OVERLAY: '', STRATA_WHEEL: '' });
  patch(mechMat, U, { STRATA_MECH: '' });

  const paintable = new Set(paintMeshes), wheels = new Set(wheelMeshes);
  const raycaster = new THREE.Raycaster(); raycaster.firstHitOnly = true;
  const _inv = new THREE.Matrix4(), _tri = new THREE.Triangle(), _nm = new THREE.Matrix3();
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _bary = new THREE.Vector3(), _local = new THREE.Vector3();

  function zoneOf(mesh, p, n) {
    if (wheels.has(mesh)) return 3;
    if (mesh.material === mechMat) return 4;
    if (Math.abs(n.x) > 0.52) return p.x < 0 ? 0 : 1;
    return 2;
  }

  function pick(camera, ndc) {
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(allMeshes, false);
    if (!hits.length) return null;
    const hit = hits[0], mesh = hit.object, g = mesh.geometry;
    const pos = g.attributes.position, nor = g.attributes.normal;
    _local.copy(hit.point); mesh.worldToLocal(_local);
    _a.fromBufferAttribute(pos, hit.face.a); _b.fromBufferAttribute(pos, hit.face.b); _c.fromBufferAttribute(pos, hit.face.c);
    _tri.set(_a, _b, _c).getBarycoord(_local, _bary);
    const n = new THREE.Vector3();
    for (const [idx, w] of [[hit.face.a, _bary.x], [hit.face.b, _bary.y], [hit.face.c, _bary.z]]) {
      n.x += nor.getX(idx) * w; n.y += nor.getY(idx) * w; n.z += nor.getZ(idx) * w;
    }
    _inv.copy(root.matrixWorld).invert();
    const toBike = new THREE.Matrix4().multiplyMatrices(_inv, mesh.matrixWorld);
    n.applyMatrix3(_nm.getNormalMatrix(toBike)).normalize();
    const p = hit.point.clone().applyMatrix4(_inv);
    const viewDir = raycaster.ray.direction.clone().transformDirection(_inv);
    return { mesh, paintable: paintable.has(mesh), zone: zoneOf(mesh, p, n), p, n, facing: n.dot(viewDir) < 0 ? 1 : -1, worldPoint: hit.point.clone() };
  }

  function applyLivery(L) {
    U.uRust.value = typeof L.rust === 'number' ? Math.min(1, Math.max(0, L.rust)) : 0.35;
    L.zones.forEach((z, i) => {
      const f = FINISHES[z.finish] || FINISHES.satin;
      if (i < 4) {
        U.uZoneOn.value[i] = z.color ? 1 : 0;
        if (z.color) U.uZoneColor.value[i].set(z.color);
        U.uZoneFinish.value[i].set(f.rough, f.metal);
      } else {
        U.uTrimOn.value = z.color ? 1 : 0;
        if (z.color) U.uTrimColor.value.set(z.color);
      }
    });
  }

  return {
    root, shellMeshes, paintMeshes, allMeshes, pick, applyLivery, uniforms: U,
    setOverlay(tex) { U.uOverlay.value = tex; },
    // zones are defined in bike space; call after moving the bike
    syncRoot() { root.updateMatrixWorld(true); U.uRootInv.value.copy(root.matrixWorld).invert(); },
    setSelected(i) { U.uSel.value = i; },
    setHover(i) { U.uHover.value = i; },
  };
}
