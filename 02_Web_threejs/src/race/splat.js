// Gaussian-splat / scan look: surfaces are re-sampled into soft, slightly
// vertically stretched points with baked colour and light, drawn over darkened
// meshes. Density follows the route (dense near the rider, sparse far away),
// points shimmer and a few sparkle, like a LiDAR / splat capture.
import * as THREE from 'three';

const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), tmpC = new THREE.Vector3(), tmpN = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();

function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// Collects points; flush() turns them into chunked THREE.Points (one per 120 m of z) for culling.
export class SplatBuilder {
  constructor({ seed = 7, light = new THREE.Vector3(0.35, 1, 0.25).normalize() } = {}) {
    this.R = rng(seed); this.L = light;
    this.pos = []; this.col = []; this.size = []; this.kind = [];   // kind: 0 surface, 1 sparkle, 2 glow
  }
  push(p, c, size, kind = 0) { this.pos.push(p.x, p.y, p.z); this.col.push(c.r, c.g, c.b); this.size.push(size); this.kind.push(kind); }

  // sample a mesh (or InstancedMesh) surface; density(p) -> points per m²; color(p, n) -> THREE.Color
  sampleMesh(mesh, density, color, { clip, maxPerTri = 400 } = {}) {
    mesh.updateMatrixWorld(true);
    const g = mesh.geometry, P = g.attributes.position, I = g.index;
    const mats = [];
    if (mesh.isInstancedMesh) { for (let i = 0; i < mesh.count; i++) { const m = new THREE.Matrix4(); mesh.getMatrixAt(i, m); mats.push(m.premultiply(mesh.matrixWorld)); } }
    else mats.push(mesh.matrixWorld);
    const triCount = I ? I.count / 3 : P.count / 3, R = this.R, c = new THREE.Color();
    for (const M of mats) {
      for (let t = 0; t < triCount; t++) {
        const ia = I ? I.getX(t * 3) : t * 3, ib = I ? I.getX(t * 3 + 1) : t * 3 + 1, ic = I ? I.getX(t * 3 + 2) : t * 3 + 2;
        tmpA.fromBufferAttribute(P, ia).applyMatrix4(M); tmpB.fromBufferAttribute(P, ib).applyMatrix4(M); tmpC.fromBufferAttribute(P, ic).applyMatrix4(M);
        if (clip && !clip(tmpA) && !clip(tmpB) && !clip(tmpC)) continue;
        e1.subVectors(tmpB, tmpA); e2.subVectors(tmpC, tmpA); tmpN.crossVectors(e1, e2);
        const area = tmpN.length() / 2; if (area < 1e-5) continue; tmpN.divideScalar(area * 2);
        const cx = (tmpA.x + tmpB.x + tmpC.x) / 3, cy = (tmpA.y + tmpB.y + tmpC.y) / 3, cz = (tmpA.z + tmpB.z + tmpC.z) / 3;
        const dens = density(cx, cy, cz); if (dens <= 0) continue;
        let n = area * dens; const whole = Math.floor(n); n = Math.min(maxPerTri, whole + (R() < n - whole ? 1 : 0));
        const sz = Math.min(1.2, 0.9 / Math.sqrt(dens));
        for (let k = 0; k < n; k++) {
          let u = R(), v = R(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
          const p = tmpA.clone().addScaledVector(e1, u).addScaledVector(e2, v).addScaledVector(tmpN, 0.03);
          if (clip && !clip(p)) continue;
          color(p, tmpN, c);
          const lit = 0.42 + 0.58 * Math.max(0, tmpN.dot(this.L)) + 0.12 * tmpN.y;
          const j = 0.88 + R() * 0.24;
          c.multiplyScalar(lit * j);
          this.push(p, c, sz * (0.7 + R() * 0.6), R() < 0.004 ? 1 : 0);
        }
      }
    }
  }

  flush(material, chunk = 120) {
    const groups = new Map(), n = this.size.length;
    for (let i = 0; i < n; i++) { const k = Math.floor(this.pos[i * 3 + 2] / chunk); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); }
    const out = new THREE.Group(); out.name = 'splats';
    for (const ids of groups.values()) {
      const p = new Float32Array(ids.length * 3), c = new Float32Array(ids.length * 3), s = new Float32Array(ids.length), kd = new Float32Array(ids.length), sd = new Float32Array(ids.length);
      ids.forEach((i, j) => { for (let k = 0; k < 3; k++) { p[j * 3 + k] = this.pos[i * 3 + k]; c[j * 3 + k] = this.col[i * 3 + k]; } s[j] = this.size[i]; kd[j] = this.kind[i]; sd[j] = this.R(); });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      g.setAttribute('size', new THREE.BufferAttribute(s, 1)); g.setAttribute('kind', new THREE.BufferAttribute(kd, 1)); g.setAttribute('seed', new THREE.BufferAttribute(sd, 1));
      g.computeBoundingSphere();
      const pts = new THREE.Points(g, material); out.add(pts);
    }
    return out;
  }
}

// Soft gaussian sprites, stretched vertically (scan lines), with fog, distance
// dissolve, shimmer and sparkles. Log-depth aware so it depth-tests against meshes.
export function splatMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: true, vertexColors: true,
    uniforms: {
      uTime: { value: 0 }, uScale: { value: 900 }, uFog: { value: new THREE.Color('#5b6270') }, uFogNear: { value: 30 }, uFogFar: { value: 260 },
      uFocus: { value: new THREE.Vector3() }, uAmount: { value: 1 },
    },
    vertexShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute float size; attribute float kind; attribute float seed;
      uniform float uTime, uScale, uFogNear, uFogFar, uAmount; uniform vec3 uFocus;
      varying vec3 vC; varying float vA; varying float vK; varying float vF;
      void main(){
        vec3 p = position;
        // faint drift so the capture never looks frozen
        p.y += sin(uTime * 1.3 + seed * 40.0) * 0.015 * (1.0 + kind * 8.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float d = -mv.z;
        float px = size * uScale / max(0.5, d);
        gl_PointSize = clamp(px, 1.0, 46.0);
        // tiny points fade instead of shrinking below a pixel
        vA = clamp(px * 0.6, 0.15, 1.0) * uAmount;
        // breakup at distance: a share of points drop out → scattered edges
        float keep = step(seed, 1.0 - smoothstep(uFogFar * 0.55, uFogFar, d) * 0.7);
        vA *= keep;
        vF = smoothstep(uFogNear, uFogFar, d);
        vK = kind;
        float tw = kind > 0.5 ? (0.5 + 0.5 * sin(uTime * (3.0 + seed * 5.0) + seed * 60.0)) : 1.0;
        vC = color * (kind > 0.5 ? 3.0 * tw : 1.0) * (0.92 + 0.08 * sin(uTime * 2.0 + seed * 30.0));
        gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform vec3 uFog; varying vec3 vC; varying float vA; varying float vK; varying float vF;
      void main(){
        #include <logdepthbuf_fragment>
        vec2 q = gl_PointCoord - 0.5;
        // vertically stretched gaussian = scan-line streak
        float g = exp(-(q.x * q.x) / 0.03 - (q.y * q.y) / 0.06);
        float a = g * vA * (vK > 0.5 ? 1.0 : 0.7);
        if (a < 0.02) discard;
        vec3 col = mix(vC, uFog, vF * (vK > 0.5 ? 0.4 : 0.92));
        gl_FragColor = vec4(col, a * (1.0 - vF * 0.55));
      }`,
  });
}
