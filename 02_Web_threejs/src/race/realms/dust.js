// Wind-blown sand for the desert: low grains streaming across the ground,
// rolling dust clouds, and a few dust devils. All motion is computed in the
// vertex shader from time, so the CPU cost per frame is a handful of uniforms.
import * as THREE from 'three';

const WIND = new THREE.Vector3(1, 0, -0.28).normalize();     // crosswind, left → right of the route

const logdepth = { pv: '#include <common>\n#include <logdepthbuf_pars_vertex>\n', v: '\n#include <logdepthbuf_vertex>\n', pf: '#include <common>\n#include <logdepthbuf_pars_fragment>\n', f: '\n#include <logdepthbuf_fragment>\n' };

export function buildDust(group, { devils = [], groundY = 0 } = {}) {
  const U = { uTime: { value: 0 }, uFocus: { value: new THREE.Vector3() }, uWind: { value: WIND }, uGust: { value: 1 }, uFog: { value: new THREE.Color() }, uFogFar: { value: 250 }, uGround: { value: groundY } };

  // 1. grains: thin quads stretched along the wind, in a 140 m box that follows the rider
  {
    const N = 7000, box = 140;
    const base = new THREE.PlaneGeometry(1, 1); base.translate(0.5, 0, 0);
    const g = new THREE.InstancedBufferGeometry(); g.index = base.index; g.attributes.position = base.attributes.position; g.attributes.uv = base.attributes.uv;
    const off = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) { off[i * 4] = Math.random() * box; off[i * 4 + 1] = Math.pow(Math.random(), 2.5) * 2.2; off[i * 4 + 2] = Math.random() * box; off[i * 4 + 3] = Math.random(); }
    g.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 4)); g.instanceCount = N;
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { ...U, uBox: { value: box } },
      vertexShader: logdepth.pv + /* glsl */`
        attribute vec4 aOff; uniform float uTime, uBox, uGust, uGround; uniform vec3 uFocus, uWind; varying float vA; varying vec2 vUv; varying float vD;
        void main(){
          float sp = (10.0 + aOff.w * 14.0) * uGust;
          vec3 p = aOff.xyz; p.xz += uWind.xz * uTime * sp;
          p.xz = mod(p.xz - uFocus.xz + uBox * .5, uBox) - uBox * .5 + uFocus.xz;     // wrap around the rider
          p.y += uGround + sin(uTime * 3.0 + aOff.w * 40.0) * .08 * (1.0 + p.y);
          float len = (.6 + aOff.w * 1.6) * uGust;
          vec3 side = normalize(cross(uWind, normalize(cameraPosition - p))) * (.012 + aOff.w * .018);
          vec3 wp = p + uWind * position.x * len + side * position.y * 2.0;
          vec4 mv = viewMatrix * vec4(wp, 1.0);
          vD = -mv.z; vUv = uv;
          vA = (.35 + .45 * aOff.w) * smoothstep(70., 10., vD) * smoothstep(.0, 3.0, vD) * clamp(uGust, .2, 1.4);
          gl_Position = projectionMatrix * mv;
          ${logdepth.v}
        }`,
      fragmentShader: logdepth.pf + /* glsl */`
        varying float vA; varying vec2 vUv; varying float vD;
        void main(){ ${logdepth.f} float a = vA * smoothstep(0., .25, vUv.x) * smoothstep(1., .55, vUv.x) * (1. - abs(vUv.y - .5) * 2.);
          gl_FragColor = vec4(vec3(.86, .8, .7), a); }`,
    });
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; group.add(mesh);
  }

  // 2. rolling dust clouds: big soft sprites drifting low with the wind
  const cloudMat = (() => {
    const N = 340, box = 320, p = new Float32Array(N * 3), sd = new Float32Array(N);
    for (let i = 0; i < N; i++) { p.set([Math.random() * box, Math.random() * 6, Math.random() * box], i * 3); sd[i] = Math.random(); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('seed', new THREE.BufferAttribute(sd, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { ...U, uBox: { value: box }, uScale: { value: 800 } },
      vertexShader: logdepth.pv + /* glsl */`
        attribute float seed; uniform float uTime, uBox, uScale, uGust, uGround; uniform vec3 uFocus, uWind; varying float vA; varying float vS;
        void main(){
          vec3 p = position; p.xz += uWind.xz * uTime * (4.0 + seed * 5.0) * uGust;
          p.xz = mod(p.xz - uFocus.xz + uBox * .5, uBox) - uBox * .5 + uFocus.xz;
          p.y += uGround + 1.5 + sin(uTime * .3 + seed * 20.0) * 1.5;
          vec4 mv = viewMatrix * vec4(p, 1.0); float d = -mv.z;
          float size = 9.0 + seed * 16.0;
          gl_PointSize = min(size * uScale / max(1.0, d), 700.0);
          vA = (.022 + .03 * seed) * smoothstep(6., 30., d) * smoothstep(240., 120., d) * clamp(uGust, .3, 1.5);
          vS = seed;
          gl_Position = projectionMatrix * mv;
          ${logdepth.v}
        }`,
      fragmentShader: logdepth.pf + /* glsl */`
        varying float vA; varying float vS; uniform float uTime;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }
        float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        void main(){ ${logdepth.f}
          vec2 q = gl_PointCoord - .5; float r = length(q) * 2.0; if (r > 1.0) discard;
          float n = n2(q * 5.0 + vS * 13.0 + uTime * .15) * .6 + n2(q * 11.0 - uTime * .2) * .4;
          float a = vA * (1.0 - r * r) * (.5 + n);
          gl_FragColor = vec4(vec3(.62, .56, .5), a); }`,
    });
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; group.add(pts); return m;
  })();

  // 3. dust devils: particles spiralling up a leaning funnel
  const devilMats = [];
  for (const d of devils) {
    const N = 900, p = new Float32Array(N * 3), sd = new Float32Array(N);
    for (let i = 0; i < N; i++) { p.set([d.x, d.y, d.z], i * 3); sd[i] = Math.random(); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('seed', new THREE.BufferAttribute(sd, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uTime: U.uTime, uScale: { value: 800 }, uH: { value: d.h || 26 }, uPh: { value: Math.random() * 10 } },
      vertexShader: logdepth.pv + /* glsl */`
        attribute float seed; uniform float uTime, uScale, uH, uPh; varying float vA;
        void main(){
          float t = fract(seed + uTime * .12);                       // rise
          float y = t * uH;
          float r = (.6 + pow(t, 1.4) * uH * .32) * (.55 + .9 * fract(seed * 7.13));                      // funnel widens upward
          float a = fract(seed * 7919.31) * 6.2832 + uTime * (3.5 - t * 1.5) + uPh;
          vec3 p = position + vec3(cos(a) * r + sin(uTime * .4 + uPh) * t * 4.0, y, sin(a) * r);
          vec4 mv = viewMatrix * vec4(p, 1.0);
          gl_PointSize = (0.25 + t * 1.6) * uScale / max(1.0, -mv.z);
          vA = (1.0 - t) * smoothstep(0., .08, t) * .22;
          gl_Position = projectionMatrix * mv;
          ${logdepth.v}
        }`,
      fragmentShader: logdepth.pf + 'varying float vA; void main(){ ' + logdepth.f + ' float r = length(gl_PointCoord - .5) * 2.; if (r > 1.) discard; gl_FragColor = vec4(vec3(.84,.78,.7), vA * (1. - r)); }',
    });
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; group.add(pts); devilMats.push(m);
  }

  let t = 0;
  return {
    update(dt, focus, camera, fog) {
      t += dt; U.uTime.value = t; U.uFocus.value.copy(focus); U.uGround.value = focus.y - 0.2;
      // gusts: slow swell with occasional strong bursts
      U.uGust.value = 0.75 + 0.35 * Math.sin(t * 0.21) + 0.3 * Math.max(0, Math.sin(t * 0.53 + 1.3)) ** 6;
      const sc = innerHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
      cloudMat.uniforms.uScale.value = sc; for (const m of devilMats) m.uniforms.uScale.value = sc;
    },
  };
}
