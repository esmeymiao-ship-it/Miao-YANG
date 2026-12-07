// Projection painting in UV space.
// Every paintable mesh is rasterised into its own texture layout (gl_Position = uv),
// and each texel knows its 3D position on the bike. Brushes and decals are
// tested in 3D, so a stroke or a decal flows across UV seams and never bleeds
// onto unrelated UV islands.
import * as THREE from 'three';
import { decalCell } from './decals.js';
import { ZONE_GLSL } from './bike.js';

const SIZE = 2048;
const MAXSEG = 16;

const UV_VERT = /* glsl */`
varying vec3 vPos;
varying vec3 vNrm;
void main() {
  vec4 p = modelMatrix * vec4(position, 1.0);
  vPos = p.xyz;
  vNrm = normalize(normalMatrix * normal);
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}`;

const QUAD_VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const MASK_FRAG = /* glsl */`void main() { gl_FragColor = vec4(1.0); }`;

const BRUSH_FRAG = /* glsl */`
#define MAXSEG ${MAXSEG}
uniform vec3 uA[MAXSEG];
uniform vec3 uB[MAXSEG];
uniform vec3 uN[MAXSEG];
uniform int uCount;
uniform float uRadius;
uniform float uHard;
uniform float uSpray;
uniform float uZone;
varying vec3 vPos;
varying vec3 vNrm;
${ZONE_GLSL}
float hash3(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
void main() {
  vec3 n0 = normalize(vNrm);
  float zoneW = 1.0;
  if (uZone > -0.5) { vec3 zw = strataZoneWeights(vPos, vNrm); zoneW = uZone < 0.5 ? zw.x : (uZone < 1.5 ? zw.y : zw.z); zoneW = smoothstep(0.35, 0.65, zoneW); }
  if (zoneW <= 0.0) discard;
  float grain = hash3(floor(vPos * 1400.0));
  float cov = 0.0;
  for (int i = 0; i < MAXSEG; i++) {
    if (i >= uCount) break;
    vec3 a = uA[i]; vec3 ab = uB[i] - a;
    float t = clamp(dot(vPos - a, ab) / max(dot(ab, ab), 1e-10), 0.0, 1.0);
    float d = length(vPos - (a + ab * t));
    float tt = d / uRadius;
    float f;
    if (uSpray > 0.5) {
      // aerosol: dense core, speckled overspray that thins out towards the edge
      float core = 1.0 - smoothstep(0.25, 0.55, tt);
      float fall = 1.0 - smoothstep(0.2, 1.25, tt);
      f = max(core, step(grain, fall * fall * 1.05) * 0.95);
    } else {
      f = 1.0 - smoothstep(0.9, 1.0, tt);
    }
    f *= smoothstep(0.05, 0.35, dot(n0, uN[i]));
    cov = max(cov, f);
  }
  cov *= zoneW;
  if (cov <= 0.0) discard;
  gl_FragColor = vec4(cov);
}`;

const COMMIT_FRAG = /* glsl */`
uniform sampler2D uStroke;
uniform vec3 uColor;
uniform float uOpacity;
uniform float uErase;
varying vec2 vUv;
void main() {
  float a = texture2D(uStroke, vUv).r * uOpacity;
  gl_FragColor = uErase > 0.5 ? vec4(0.0, 0.0, 0.0, a) : vec4(uColor * a, a);
}`;

const DECAL_FRAG = /* glsl */`
uniform vec3 uC;
uniform vec3 uU;
uniform vec3 uV;
uniform vec3 uNf;
uniform vec3 uNraw;
uniform float uDepth;
uniform vec4 uCell;
uniform vec3 uColor;
uniform sampler2D uAtlas;
varying vec3 vPos;
varying vec3 vNrm;
void main() {
  vec3 d = vPos - uC;
  float du = dot(d, uU), dv = dot(d, uV);
  if (abs(du) > 1.0 || abs(dv) > 1.0) discard;
  if (abs(dot(d, uNf)) > uDepth) discard;
  float f = smoothstep(0.1, 0.4, dot(normalize(vNrm), uNraw));
  if (f <= 0.0) discard;
  vec2 st = vec2(du, dv) * 0.5 + 0.5;
  float a = texture2D(uAtlas, uCell.xy + st * uCell.zw).a * f;
  gl_FragColor = vec4(uColor * a, a);
}`;

// For every texel outside the UV islands, store the offset to the nearest
// texel inside one. Built once; it stops seams from showing as dark lines.
const OFFSET_FRAG = /* glsl */`
uniform sampler2D uMask;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  if (texture2D(uMask, vUv).r > 0.5) { gl_FragColor = vec4(128.0 / 255.0, 128.0 / 255.0, 1.0, 1.0); return; }
  float best = 1e9; vec2 bo = vec2(0.0);
  for (int y = -6; y <= 6; y++) for (int x = -6; x <= 6; x++) {
    vec2 o = vec2(float(x), float(y));
    float d = dot(o, o);
    if (d < best && texture2D(uMask, vUv + o * uTexel).r > 0.5) { best = d; bo = o; }
  }
  gl_FragColor = best > 1e8 ? vec4(0.0) : vec4((bo + 128.0) / 255.0, 1.0, 1.0);
}`;

const COMPOSITE_FRAG = /* glsl */`
uniform sampler2D uPaint;
uniform sampler2D uStroke;
uniform sampler2D uDecal;
uniform sampler2D uOffset;
uniform vec2 uTexel;
uniform vec3 uStrokeColor;
uniform float uStrokeOpacity;
uniform float uStrokeErase;
uniform float uStrokeOn;
varying vec2 vUv;
vec4 layer(vec2 uv) {
  vec4 p = texture2D(uPaint, uv);
  if (uStrokeOn > 0.5) {
    float s = texture2D(uStroke, uv).r * uStrokeOpacity;
    p = uStrokeErase > 0.5 ? p * (1.0 - s) : vec4(uStrokeColor * s, s) + p * (1.0 - s);
  }
  vec4 d = texture2D(uDecal, uv);
  return d + p * (1.0 - d.a);
}
void main() {
  vec4 o = texture2D(uOffset, vUv);
  if (o.b < 0.5) { gl_FragColor = vec4(0.0); return; }
  vec2 off = floor(o.rg * 255.0 + 0.5) - 128.0;
  gl_FragColor = layer(vUv + off * uTexel);
}`;

// eraser: dst *= (1 - a) for colour AND alpha, so paint really goes away
const ERASE_BLEND = {
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.ZeroFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
};

const PREMULT_OVER = {
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
};

function makeTarget(filter = THREE.NearestFilter) {
  const rt = new THREE.WebGLRenderTarget(SIZE, SIZE, {
    type: THREE.UnsignedByteType, format: THREE.RGBAFormat,
    minFilter: filter, magFilter: filter, depthBuffer: false, generateMipmaps: false,
  });
  rt.texture.colorSpace = THREE.NoColorSpace;
  return rt;
}

const linearColor = (hex) => new THREE.Color(hex);

export class PaintSystem {
  constructor(renderer, { paintMeshes, maskMeshes, root, atlas }) {
    this.renderer = renderer;
    this.root = root;
    this.atlas = atlas;
    this.camera = new THREE.Camera();
    this.dirty = true;
    this.stroke = null;

    this.paintRT = makeTarget();
    this.strokeRT = makeTarget();
    this.decalRT = makeTarget();
    this.offsetRT = makeTarget();
    this.outRT = new THREE.WebGLRenderTarget(SIZE, SIZE, {
      type: THREE.UnsignedByteType, format: THREE.RGBAFormat, depthBuffer: false,
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true,
    });
    this.outRT.texture.colorSpace = THREE.NoColorSpace;
    this.outRT.texture.anisotropy = renderer.capabilities.getMaxAnisotropy();

    root.updateMatrixWorld(true);
    const rootInv = root.matrixWorld.clone().invert();
    const uvScene = (meshes) => {
      const scene = new THREE.Scene();
      scene.matrixWorldAutoUpdate = false;
      for (const m of meshes) {
        const copy = new THREE.Mesh(m.geometry);
        copy.matrixAutoUpdate = false;
        copy.matrix.multiplyMatrices(rootInv, m.matrixWorld);
        copy.matrixWorld.copy(copy.matrix);
        copy.frustumCulled = false;
        scene.add(copy);
      }
      return scene;
    };
    this.paintScene = uvScene(paintMeshes);
    this.maskScene = uvScene(maskMeshes);

    const uvMat = (frag, uniforms, extra = {}) => new THREE.ShaderMaterial({
      vertexShader: UV_VERT, fragmentShader: frag, uniforms,
      side: THREE.DoubleSide, depthTest: false, depthWrite: false, ...extra,
    });
    const quadMat = (frag, uniforms, extra = {}) => new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT, fragmentShader: frag, uniforms,
      depthTest: false, depthWrite: false, ...extra,
    });

    this.brushMat = uvMat(BRUSH_FRAG, {
      uA: { value: Array.from({ length: MAXSEG }, () => new THREE.Vector3()) },
      uB: { value: Array.from({ length: MAXSEG }, () => new THREE.Vector3()) },
      uN: { value: Array.from({ length: MAXSEG }, () => new THREE.Vector3()) },
      uCount: { value: 0 }, uRadius: { value: 0.05 }, uHard: { value: 0.8 }, uSpray: { value: 1 }, uZone: { value: -1 },
    }, { blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });

    this.decalMat = uvMat(DECAL_FRAG, {
      uC: { value: new THREE.Vector3() }, uU: { value: new THREE.Vector3() }, uV: { value: new THREE.Vector3() },
      uNf: { value: new THREE.Vector3() }, uNraw: { value: new THREE.Vector3() }, uDepth: { value: 0.05 },
      uCell: { value: new THREE.Vector4() }, uColor: { value: new THREE.Color() }, uAtlas: { value: atlas },
    }, PREMULT_OVER);

    this.commitMat = quadMat(COMMIT_FRAG, {
      uStroke: { value: this.strokeRT.texture }, uColor: { value: new THREE.Color() },
      uOpacity: { value: 1 }, uErase: { value: 0 },
    }, PREMULT_OVER);
    this.eraseMat = quadMat(COMMIT_FRAG, this.commitMat.uniforms, ERASE_BLEND);

    this.compositeMat = quadMat(COMPOSITE_FRAG, {
      uPaint: { value: this.paintRT.texture }, uStroke: { value: this.strokeRT.texture },
      uDecal: { value: this.decalRT.texture }, uOffset: { value: this.offsetRT.texture },
      uTexel: { value: new THREE.Vector2(1 / SIZE, 1 / SIZE) },
      uStrokeColor: { value: new THREE.Color() }, uStrokeOpacity: { value: 1 },
      uStrokeErase: { value: 0 }, uStrokeOn: { value: 0 },
    }, { blending: THREE.NoBlending });

    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.quadScene = new THREE.Scene();
    this.quadScene.add(this.quad);

    this._buildOffsets();
    for (const rt of [this.paintRT, this.strokeRT, this.decalRT]) this._clear(rt);
  }

  get texture() { return this.outRT.texture; }

  // --- low-level helpers -----------------------------------------------
  _withTarget(rt, fn) {
    const r = this.renderer;
    const prevTarget = r.getRenderTarget();
    const prevAuto = r.autoClear;
    const prevClear = r.getClearColor(new THREE.Color());
    const prevAlpha = r.getClearAlpha();
    r.autoClear = false;
    r.setRenderTarget(rt);
    fn(r);
    r.setRenderTarget(prevTarget);
    r.autoClear = prevAuto;
    r.setClearColor(prevClear, prevAlpha);
  }
  _clear(rt) { this._withTarget(rt, (r) => { r.setClearColor(0x000000, 0); r.clear(true, false, false); }); }
  _drawUV(rt, scene, mat) {
    this._withTarget(rt, (r) => { scene.overrideMaterial = mat; r.render(scene, this.camera); scene.overrideMaterial = null; });
  }
  _drawQuad(rt, mat) {
    this.quad.material = mat;
    this._withTarget(rt, (r) => r.render(this.quadScene, this.camera));
  }

  _buildOffsets() {
    const mask = makeTarget();
    this._clear(mask);
    this._drawUV(mask, this.maskScene, new THREE.ShaderMaterial({
      vertexShader: UV_VERT, fragmentShader: MASK_FRAG, side: THREE.DoubleSide, depthTest: false, depthWrite: false,
    }));
    const mat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT, fragmentShader: OFFSET_FRAG, depthTest: false, depthWrite: false,
      uniforms: { uMask: { value: mask.texture }, uTexel: { value: new THREE.Vector2(1 / SIZE, 1 / SIZE) } },
    });
    this._clear(this.offsetRT);
    this._drawQuad(this.offsetRT, mat);
    mask.dispose(); mat.dispose();
  }

  // --- strokes ----------------------------------------------------------
  _drawSegments(segs, style) {
    const u = this.brushMat.uniforms;
    u.uRadius.value = style.size / 2 * (style.hardness > 0.5 ? 1 : 1.25);
    u.uSpray.value = style.hardness > 0.5 ? 0 : 1;
    u.uZone.value = style.zone ?? -1;
    for (let i = 0; i < segs.length; i += MAXSEG) {
      const batch = segs.slice(i, i + MAXSEG);
      batch.forEach((s, k) => { u.uA.value[k].copy(s.a); u.uB.value[k].copy(s.b); u.uN.value[k].copy(s.n); });
      u.uCount.value = batch.length;
      this._drawUV(this.strokeRT, this.paintScene, this.brushMat);
    }
  }

  _commit(style) {
    const u = this.commitMat.uniforms;
    u.uColor.value.copy(linearColor(style.color));
    u.uOpacity.value = style.opacity;
    u.uErase.value = style.erase ? 1 : 0;
    this._drawQuad(this.paintRT, style.erase ? this.eraseMat : this.commitMat);
  }

  beginStroke(style) {
    this._clear(this.strokeRT);
    this.stroke = { style: { ...style }, pts: [], last: null };
    const u = this.compositeMat.uniforms;
    u.uStrokeOn.value = 1;
    u.uStrokeColor.value.copy(linearColor(style.color));
    u.uStrokeOpacity.value = style.opacity;
    u.uStrokeErase.value = style.erase ? 1 : 0;
  }

  // p, n in bike space. A large jump (surface change, cursor leaving the
  // shell) starts a new run instead of joining the two points.
  addPoint(p, n) {
    const s = this.stroke; if (!s) return;
    const r = s.style.size / 2;
    let brk = 1;
    if (s.last) {
      const dist = s.last.p.distanceTo(p);
      if (dist < r * 0.2) return;
      brk = (dist > Math.max(r * 6, 0.06) || s.last.n.dot(n) < 0.2) ? 1 : 0;
    }
    s.pts.push(+p.x.toFixed(4), +p.y.toFixed(4), +p.z.toFixed(4), +n.x.toFixed(3), +n.y.toFixed(3), +n.z.toFixed(3), brk);
    const a = brk || !s.last ? p : s.last.p;
    const nn = brk || !s.last ? n.clone() : s.last.n.clone().add(n).normalize();
    this._drawSegments([{ a, b: p, n: nn }], s.style);
    s.last = { p: p.clone(), n: n.clone() };
    this.dirty = true;
  }

  endStroke() {
    const s = this.stroke; this.stroke = null;
    this.compositeMat.uniforms.uStrokeOn.value = 0;
    if (!s || s.pts.length === 0) { this.dirty = true; return null; }
    this._commit(s.style);
    this._clear(this.strokeRT);
    this.dirty = true;
    return { ...s.style, pts: s.pts };
  }

  cancelStroke() {
    this.stroke = null;
    this.compositeMat.uniforms.uStrokeOn.value = 0;
    this._clear(this.strokeRT);
    this.dirty = true;
  }

  static segmentsOf(pts) {
    const segs = [];
    let prev = null;
    for (let i = 0; i < pts.length; i += 7) {
      const p = new THREE.Vector3(pts[i], pts[i + 1], pts[i + 2]);
      const n = new THREE.Vector3(pts[i + 3], pts[i + 4], pts[i + 5]);
      if (pts[i + 6] || !prev) segs.push({ a: p, b: p, n });
      else segs.push({ a: prev.p, b: p, n: prev.n.clone().add(n).normalize() });
      prev = { p, n };
    }
    return segs;
  }

  rebuildPaint(strokes) {
    this._clear(this.paintRT);
    for (const st of strokes) {
      this._clear(this.strokeRT);
      this._drawSegments(PaintSystem.segmentsOf(st.pts), st);
      this._commit(st);
    }
    this._clear(this.strokeRT);
    this.dirty = true;
  }

  // --- decals -----------------------------------------------------------
  static decalFrame(d) {
    const n = new THREE.Vector3().fromArray(d.n).multiplyScalar(d.s || 1).normalize();
    const up = Math.abs(n.y) > 0.85 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0);
    const u = new THREE.Vector3().crossVectors(up, n).normalize();
    const v = new THREE.Vector3().crossVectors(n, u).normalize();
    const c = Math.cos(d.angle), s = Math.sin(d.angle);
    const ur = u.clone().multiplyScalar(c).addScaledVector(v, s);
    const vr = v.clone().multiplyScalar(c).addScaledVector(u, -s);
    return { n, u: ur, v: vr };
  }

  rebuildDecals(decals) {
    this._clear(this.decalRT);
    const u = this.decalMat.uniforms;
    for (const d of decals) {
      const f = PaintSystem.decalFrame(d);
      const half = d.size / 2;
      u.uC.value.fromArray(d.p);
      u.uU.value.copy(f.u).divideScalar(half);
      u.uV.value.copy(f.v).divideScalar(half);
      u.uNf.value.copy(f.n);
      u.uNraw.value.fromArray(d.n);
      u.uDepth.value = THREE.MathUtils.clamp(d.size * 0.35, 0.02, 0.08);
      u.uCell.value.copy(decalCell(d.kind));
      u.uColor.value.copy(linearColor(d.color));
      this._drawUV(this.decalRT, this.paintScene, this.decalMat);
    }
    this.dirty = true;
  }

  update() {
    if (!this.dirty) return;
    this.dirty = false;
    this._drawQuad(this.outRT, this.compositeMat);
  }
}
