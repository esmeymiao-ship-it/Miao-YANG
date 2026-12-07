// Speed feel: ground particles per surface, wind streaks around the camera,
// a speed-dependent radial blur, camera shake. Independent of the level art.
import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// ------------------------------------------------------------- particles
// One pool, per-particle colour / alpha / size / growth / drag / gravity.
class Pool {
  constructor(scene, n, additive) {
    this.n = n; this.head = 0;
    const g = this.geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(n * 3); this.vel = new Float32Array(n * 3); this.col = new Float32Array(n * 3);
    this.alpha = new Float32Array(n); this.size = new Float32Array(n);
    this.life = new Float32Array(n); this.max = new Float32Array(n); this.grow = new Float32Array(n);
    this.a0 = new Float32Array(n); this.grav = new Float32Array(n); this.drag = new Float32Array(n);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uScale: { value: 600 }, uSoft: { value: additive ? 0.15 : 0.55 } },
      vertexShader: `attribute float alpha; attribute float size; varying float vA; varying vec3 vC; uniform float uScale;
        void main(){ vA = alpha; vC = color; vec4 mv = modelViewMatrix * vec4(position, 1.); gl_PointSize = size * uScale / max(0.5, -mv.z); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying float vA; varying vec3 vC; uniform float uSoft;
        void main(){ float d = length(gl_PointCoord - .5) * 2.; float a = vA * (1. - smoothstep(1. - uSoft - .05, 1., d)); if (a < .01) discard; gl_FragColor = vec4(vC, a); }`,
      vertexColors: true,
    });
    this.points = new THREE.Points(g, mat); this.points.frustumCulled = false; scene.add(this.points);
    this.pos.fill(-1e5);
  }
  emit(p, v, { color, size = 0.3, life = 0.8, alpha = 0.6, grow = 0, gravity = 0, drag = 0 }) {
    const j = this.head++ % this.n, k = j * 3;
    this.pos[k] = p.x; this.pos[k + 1] = p.y; this.pos[k + 2] = p.z;
    this.vel[k] = v.x; this.vel[k + 1] = v.y; this.vel[k + 2] = v.z;
    this.col[k] = color.r; this.col[k + 1] = color.g; this.col[k + 2] = color.b;
    this.size[j] = size; this.life[j] = this.max[j] = life; this.a0[j] = alpha; this.alpha[j] = alpha;
    this.grow[j] = grow; this.grav[j] = gravity; this.drag[j] = drag;
  }
  update(dt) {
    for (let j = 0; j < this.n; j++) {
      if (this.life[j] <= 0) { this.alpha[j] = 0; continue; }
      this.life[j] -= dt; const k = j * 3, dr = Math.max(0, 1 - this.drag[j] * dt);
      this.vel[k] *= dr; this.vel[k + 1] = this.vel[k + 1] * dr - this.grav[j] * dt; this.vel[k + 2] *= dr;
      this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
      this.size[j] += this.grow[j] * dt;
      const t = this.life[j] / this.max[j]; this.alpha[j] = this.a0[j] * Math.min(1, t * 2.5) * Math.min(1, (1 - t) * 12 + 0.2);
    }
    for (const a of ['position', 'color', 'alpha', 'size']) this.geo.attributes[a].needsUpdate = true;
  }
}

const SURF = {
  water: { dust: '#cfe6ee', grain: '#e8f6ff' },
  sand: { dust: '#cdb39a', grain: '#b9977a' },
  bone: { dust: '#e6dccb', grain: '#d8ccb8' },
  pipe: { dust: '#8a5a48', grain: '#c0643a' },
  road: { dust: '#9c8f9a', grain: '#6d6470' },
};

export class SpeedFX {
  constructor(scene, camera, composer) {
    this.camera = camera;
    this.soft = new Pool(scene, 700, false);
    this.hot = new Pool(scene, 400, true);
    this.c = new THREE.Color(); this.v = new THREE.Vector3(); this.p = new THREE.Vector3();
    this.acc = 0; this.shakeT = 0; this.kick = 0;

    // wind streaks in camera space: thin lines rushing past
    const N = 140, pos = new Float32Array(N * 6);
    this.streak = { N, pos, z: new Float32Array(N), xy: new Float32Array(N * 2) };
    for (let i = 0; i < N; i++) this.respawnStreak(i, true);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#fff4ea', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    this.lines.frustumCulled = false; camera.add(this.lines);
    if (!camera.parent) scene.add(camera);

    // radial blur + vignette, strength driven by speed
    this.blur = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, uAmt: { value: 0 }, uVig: { value: 0.25 }, uGrain: { value: 0 }, uT: { value: 0 },
        uScan: { value: 0 }, uRes: { value: new THREE.Vector2(1280, 720) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform sampler2D tDiffuse; uniform float uAmt, uVig, uGrain, uT, uScan; uniform vec2 uRes; varying vec2 vUv;
        float h1(float x){ return fract(sin(x * 91.7) * 43758.5453); }
        void main(){ vec2 d = vUv - vec2(.5, .52); float r = length(d);
          float k = uAmt * smoothstep(.12, .7, r); vec4 c = vec4(0.);
          for (int i = 0; i < 8; i++) { float t = float(i) / 7.; c += texture2D(tDiffuse, vUv - d * k * t * .09); }
          c /= 8.;
          if (uScan > 0.001) {
            // capture look: soft gaussian bloom of the image, vertical light streaks, column striation
            vec2 px = 1.0 / uRes;
            vec3 soft = vec3(0.); float wsum = 0.;
            for (int x = -2; x <= 2; x++) for (int y = -2; y <= 2; y++) { float w = exp(-float(x * x + y * y) / 3.0); soft += texture2D(tDiffuse, vUv + vec2(x, y) * px * 1.6).rgb * w; wsum += w; }
            soft /= wsum;
            vec3 streak = vec3(0.);
            for (int i = 1; i <= 10; i++) { float fi = float(i); vec3 s = texture2D(tDiffuse, vUv + vec2(0., fi * px.y * 4.0)).rgb; streak += max(s - .55, 0.) * exp(-fi * .28); }
            float col = floor(vUv.x * uRes.x / 2.0);
            float line = .5 + .5 * sin(vUv.x * uRes.x * 1.5708);
            float colN = h1(col + floor(uT * .5)) ;
            vec3 base = mix(c.rgb, soft, .45);
            base *= 1.0 - .16 * line * (.5 + colN);
            base += streak * .55;
            float lum = dot(base, vec3(.299, .587, .114));
            base = mix(vec3(lum), base, .85);
            c.rgb = mix(c.rgb, base, uScan);
          }
          c.rgb *= 1. - uVig * smoothstep(.35, .95, r) - uAmt * .18 * smoothstep(.3, .9, r);
          float gr = fract(sin(dot(vUv * 1000.0 + uT, vec2(12.9898, 78.233))) * 43758.5453) - .5;
          c.rgb += gr * (uGrain + uScan * .03);
          gl_FragColor = c; }`,
    });
    if (composer) composer.insertPass(new ShaderPass(this.blur), composer.passes.length - 1);
  }
  respawnStreak(i, init) {
    const S = this.streak, a = Math.random() * Math.PI * 2, r = 2.2 + Math.random() * 9;
    S.xy[i * 2] = Math.cos(a) * r * 1.4; S.xy[i * 2 + 1] = Math.sin(a) * r * 0.8 + 0.6;
    S.z[i] = init ? -Math.random() * 70 : -60 - Math.random() * 15;
  }
  // world-space burst helpers
  burst(at, kind, n = 30, power = 1) {
    const hot = kind === 'spark';
    for (let i = 0; i < n; i++) {
      this.v.set((Math.random() - 0.5) * 9, Math.random() * 6 * power, (Math.random() - 0.5) * 9);
      if (hot) this.hot.emit(at, this.v, { color: this.c.set(Math.random() < 0.6 ? '#ffb15a' : '#ffe2a8'), size: 0.08 + Math.random() * 0.06, life: 0.4 + Math.random() * 0.4, alpha: 1, gravity: 14, drag: 0.6 });
      else this.soft.emit(at, this.v.multiplyScalar(0.5), { color: this.c.set(SURF[kind]?.dust || '#cdb39a'), size: 0.6 + Math.random() * 0.8, life: 0.9 + Math.random() * 0.6, alpha: 0.45, grow: 2.2, gravity: -0.3, drag: 2.2 });
    }
    this.kick = Math.max(this.kick, 0.5 * power);
  }
  // per frame: wheel = rear contact point, t = forward tangent, surface = key of SURF or null (airborne)
  update(dt, { wheel, t, right, speed, surface, scrape, scrapeSide, boost }) {
    const sp = speed, k = THREE.MathUtils.smoothstep(sp, 8, 34);
    if (surface && sp > 4) {
      const S = SURF[surface];
      this.acc += dt * (surface === 'road' ? 18 : 55) * k;
      while (this.acc > 1) {
        this.acc -= 1;
        this.p.copy(wheel).addScaledVector(right, (Math.random() - 0.5) * 0.5);
        const back = -sp * (0.08 + Math.random() * 0.12);
        this.v.copy(t).multiplyScalar(back).addScaledVector(right, (Math.random() - 0.5) * 2.5); this.v.y = 0.4 + Math.random() * (surface === 'water' ? 3.2 : 1.4);
        this.soft.emit(this.p, this.v, { color: this.c.set(S.dust), size: 0.35 + Math.random() * 0.4, life: 0.7 + Math.random() * 0.7, alpha: surface === 'road' ? 0.18 : 0.42, grow: surface === 'water' ? 0.8 : 2.4, gravity: surface === 'water' ? 6 : -0.2, drag: 1.6 });
        if (surface !== 'road' && Math.random() < 0.6) {
          this.v.copy(t).multiplyScalar(-sp * 0.25).addScaledVector(right, (Math.random() - 0.5) * 3); this.v.y = 1.5 + Math.random() * 3;
          this.soft.emit(this.p, this.v, { color: this.c.set(S.grain), size: 0.05 + Math.random() * 0.05, life: 0.5, alpha: 0.8, gravity: 11, drag: 0.3 });
        }
        if (surface === 'pipe' && Math.random() < 0.18) {
          this.v.copy(t).multiplyScalar(-sp * 0.3).addScaledVector(right, (Math.random() - 0.5) * 4); this.v.y = 2 + Math.random() * 3;
          this.hot.emit(this.p, this.v, { color: this.c.set('#ff9a4a'), size: 0.06, life: 0.35, alpha: 1, gravity: 12, drag: 0.4 });
        }
      }
    }
    if (scrape) {   // wall scrape: sparks from the parapet side
      for (let i = 0; i < 6; i++) {
        this.p.copy(wheel).addScaledVector(right, scrapeSide * 0.5).add(this.v.set(0, 0.6, 0));
        this.v.copy(t).multiplyScalar(-sp * (0.2 + Math.random() * 0.3)).addScaledVector(right, -scrapeSide * Math.random() * 3); this.v.y = Math.random() * 4;
        this.hot.emit(this.p, this.v, { color: this.c.set(Math.random() < 0.5 ? '#ffc070' : '#ff8030'), size: 0.07, life: 0.4, alpha: 1, gravity: 12, drag: 0.5 });
      }
    }
    this.soft.update(dt); this.hot.update(dt);

    // streaks
    const S = this.streak, len = 0.4 + sp * 0.09, vz = sp * 1.6 + 8;
    for (let i = 0; i < S.N; i++) {
      S.z[i] += vz * dt; if (S.z[i] > 1) this.respawnStreak(i, false);
      const x = S.xy[i * 2], y = S.xy[i * 2 + 1], z = S.z[i];
      S.pos.set([x, y, z, x, y, z - len], i * 6);
    }
    this.lines.geometry.attributes.position.needsUpdate = true;
    const ko = THREE.MathUtils.smoothstep(sp, 16, 34);
    this.lines.material.opacity = ko * 0.22 + (boost ? 0.12 : 0);
    this.blur.uniforms.uAmt.value += ((ko * 0.55 + (boost ? 0.35 : 0) + this.kick * 0.6) - this.blur.uniforms.uAmt.value) * Math.min(1, dt * 4);
    this.kick = Math.max(0, this.kick - dt * 1.8);
    this.blur.uniforms.uT.value = (this.blur.uniforms.uT.value + dt * 7.3) % 100;
  }
  // camera shake offset (call after positioning the camera)
  shake(dt, speed, rough) {
    this.shakeT += dt * (18 + speed * 0.6);
    const a = (0.006 + speed * 0.0011) * rough + this.kick * 0.12;
    const t = this.shakeT;
    return new THREE.Vector3(Math.sin(t * 1.3) * Math.sin(t * 0.71) * a, Math.sin(t * 1.9 + 1.7) * Math.sin(t * 0.53) * a * 1.2, 0);
  }
}
