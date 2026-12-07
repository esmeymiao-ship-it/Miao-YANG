// Stage: a horizonless white studio by default, plus one backdrop per route
// section. Every scene is a light rig + fog + a few big quiet volumes.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createStudio } from './studio.js';

export const SCENES = [
  { id: 'studio', name: 'STUDIO', cn: '白色影棚', no: '00' },
  { id: 'river', name: 'DARK RIVER', cn: '暗河洞穴', no: '01' },
  { id: 'desert', name: 'UNDER DESERT', cn: '地下沙漠', no: '02' },
  { id: 'pipe', name: 'GIANT PIPE', cn: '巨型管道', no: '03' },
  { id: 'breach', name: 'THE BREACH', cn: '建筑破口', no: '04' },
  { id: 'city', name: 'DEAD CITY', cn: '废弃城市', no: '05' },
  { id: 'beacon', name: 'BEACON', cn: '信标终点', no: '06' },
];

const RIGS = {
  studio: { sky: ['#f6f6f4', '#ecece9'], fog: ['#eeeeeb', 14, 40], floor: ['#efefec', 0.92, 0], hemi: ['#ffffff', '#d9d9d4', 1.15], key: ['#ffffff', 0.0, [3, 9, 4]], rim: ['#cfe9ee', 1.1], fill: ['#ffffff', 0.55], exposure: 1.0, bloom: [0, 0.4, 1], marks: '#1a1a1d', markA: 0.5, env: 0.9 },
  river: { sky: ['#1a1830', '#0b0d14'], fog: ['#14162a', 6, 26], floor: ['#0e1519', 0.12, 0.3], hemi: ['#5b5b9a', '#0a1414', 0.7], key: ['#b9c7ff', 1.6, [-2, 8, 3]], rim: ['#36e0cc', 2.2], fill: ['#7a5ad0', 0.8], exposure: 1.1, bloom: [0.7, 0.5, 0.82], marks: '#36e0cc', markA: 0.35, env: 0.35 },
  desert: { sky: ['#9a8aa8', '#d9b48c'], fog: ['#c9a58a', 8, 34], floor: ['#c9a072', 1, 0], hemi: ['#f3e1cc', '#8a6a4a', 1.2], key: ['#ffe2bc', 3.2, [1, 10, 2]], rim: ['#b9a6e8', 0.8], fill: ['#ffd9b0', 0.5], exposure: 1.0, bloom: [0.35, 0.5, 0.88], marks: '#5a4128', markA: 0.4, env: 0.6 },
  pipe: { sky: ['#2b2338', '#16121e'], fog: ['#231c2e', 7, 30], floor: ['#2a2530', 0.55, 0.6], hemi: ['#7a6c9c', '#2b1a14', 0.8], key: ['#ffcf9e', 2.4, [4, 9, 1]], rim: ['#ff6a2b', 1.6], fill: ['#9a86c8', 0.7], exposure: 1.05, bloom: [0.5, 0.5, 0.86], marks: '#ff6a2b', markA: 0.35, env: 0.45 },
  breach: { sky: ['#9fb6d6', '#5c6478'], fog: ['#7f8aa0', 10, 38], floor: ['#5d5f66', 0.85, 0], hemi: ['#dfe9ff', '#3a3a40', 1.2], key: ['#fff4e6', 2.8, [-4, 7, -6]], rim: ['#bfe6ff', 1.4], fill: ['#c8b8e8', 0.6], exposure: 1.0, bloom: [0.45, 0.5, 0.9], marks: '#e9eef8', markA: 0.4, env: 0.6 },
  city: { sky: ['#2c3656', '#e3a77f'], fog: ['#8a7486', 12, 46], floor: ['#25252b', 0.4, 0.2], hemi: ['#a9b6e0', '#2a2224', 0.9], key: ['#ffc59a', 2.2, [-6, 4, -8]], rim: ['#ff2e63', 1.4], fill: ['#7fa6ff', 0.7], exposure: 1.05, bloom: [0.6, 0.5, 0.84], marks: '#ffffff', markA: 0.3, env: 0.5 },
  beacon: { sky: ['#0c1022', '#1f2648'], fog: ['#111833', 10, 40], floor: ['#121521', 0.3, 0.3], hemi: ['#5a6cc0', '#0a0c14', 0.7], key: ['#d6e4ff', 1.6, [2, 9, 3]], rim: ['#12c2d6', 2.4], fill: ['#3a4cff', 0.5], exposure: 1.1, bloom: [0.9, 0.6, 0.78], marks: '#12c2d6', markA: 0.5, env: 0.3 },
};

function floorMarks() {
  // turntable markings: rings, ticks, crosshair and bay label
  const S = 1024, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), m = S / 2;
  g.strokeStyle = '#fff'; g.fillStyle = '#fff';
  g.lineWidth = 3; g.beginPath(); g.arc(m, m, 470, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 1.5; g.beginPath(); g.arc(m, m, 430, 0, Math.PI * 2); g.stroke();
  for (let i = 0; i < 120; i++) {
    const a = (i / 120) * Math.PI * 2, l = i % 10 === 0 ? 34 : 14;
    g.lineWidth = i % 10 === 0 ? 3 : 1.5;
    g.beginPath(); g.moveTo(m + Math.cos(a) * 470, m + Math.sin(a) * 470); g.lineTo(m + Math.cos(a) * (470 - l), m + Math.sin(a) * (470 - l)); g.stroke();
  }
  g.lineWidth = 1.5; g.setLineDash([10, 10]);
  g.beginPath(); g.moveTo(m, 40); g.lineTo(m, S - 40); g.moveTo(40, m); g.lineTo(S - 40, m); g.stroke();
  g.setLineDash([]);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; return t;
}

function mat(color, rough = 0.9, metal = 0, emissive = null) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
  if (emissive) { m.emissive = new THREE.Color(emissive); m.emissiveIntensity = 2.2; }
  return m;
}
const box = (g, w, h, d, x, y, z, m) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.receiveShadow = true; g.add(o); return o; };

function shaft(top, bottom, h, color, alpha) {
  const geo = new THREE.CylinderGeometry(top, bottom, h, 24, 1, true);
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: { uC: { value: new THREE.Color(color) }, uA: { value: alpha } },
    vertexShader: 'varying vec2 vUv; varying float vF; void main(){ vUv=uv; vec4 mv=modelViewMatrix*vec4(position,1.); vec3 n=normalize(normalMatrix*normal); vF=abs(dot(n,normalize(-mv.xyz))); gl_Position=projectionMatrix*mv; }',
    fragmentShader: 'uniform vec3 uC; uniform float uA; varying vec2 vUv; varying float vF; void main(){ gl_FragColor=vec4(uC*uA*pow(vF,1.5)*(0.25+0.75*vUv.y),1.); }',
  });
  const o = new THREE.Mesh(geo, m); o.position.y = h / 2; return o;
}

const PROPS = {
  studio() { return new THREE.Group(); },
  river() {
    const g = new THREE.Group(), rock = mat('#2c2840', 0.95), conc = mat('#3a3548', 0.95);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + 0.3, r = 9 + (i % 3) * 3, s = 1.5 + (i % 4) * 0.9;
      const o = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 0), rock);
      o.position.set(Math.cos(a) * r, s * 0.4, Math.sin(a) * r - 2); o.rotation.set(i, i * 2, i * 3); g.add(o);
    }
    box(g, 1.6, 9, 1.6, -5.5, 4.5, -6, conc); box(g, 1.6, 9, 1.6, 5.5, 4.5, -6, conc); box(g, 13, 1.3, 1.8, 0, 6, -6, conc);
    const glow = mat('#0a2a28', 0.6, 0, '#36e0cc');
    for (let i = 0; i < 26; i++) {
      const o = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.5 + (i % 3) * 0.3, 4), glow);
      const a = i * 2.39, r = 4 + (i % 5) * 1.4; o.position.set(Math.cos(a) * r, 0.3, Math.sin(a) * r - 3); o.rotation.z = Math.sin(i) * 0.4; g.add(o);
    }
    return g;
  },
  desert() {
    const g = new THREE.Group(), sand = mat('#c69c6e', 1), bone = mat('#e6dccb', 0.8);
    for (let i = 0; i < 7; i++) {
      const o = new THREE.Mesh(new THREE.SphereGeometry(6 + i, 24, 12), sand);
      o.scale.y = 0.18; o.position.set((i - 3) * 7, -0.4, -14 - (i % 2) * 6); g.add(o);
    }
    for (let i = 0; i < 8; i++) {
      const arc = new THREE.Mesh(new THREE.TorusGeometry(2.6 - i * 0.12, 0.18, 8, 24, Math.PI), bone);
      arc.position.set(-6, 0, -3 - i * 1.4); arc.rotation.y = Math.PI / 2; g.add(arc);
    }
    box(g, 0.6, 0.35, 12, -6, 2.7, -8, bone);
    g.add(shaft(1.2, 2.4, 11, '#ffe2bc', 0.18));
    return g;
  },
  pipe() {
    const g = new THREE.Group(), rust = mat('#9a4426', 0.7, 0.45), conc = mat('#3d3646', 0.95);
    const big = new THREE.Mesh(new THREE.TorusGeometry(10, 1.7, 16, 64, Math.PI * 1.2), rust);
    big.position.set(3, -2, -12); big.rotation.z = -0.3; g.add(big);
    const up = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 30, 24), rust);
    up.position.set(-8, 8, -9); up.rotation.z = 0.35; g.add(up);
    box(g, 30, 16, 1, 0, 8, -20, conc);
    return g;
  },
  breach() {
    const g = new THREE.Group(), conc = mat('#7d7f88', 0.95);
    const z = -9, W = 26, H = 16, hw = 3.4, hy = 4.2;
    box(g, (W / 2 - hw), H, 1.4, -(hw + (W / 2 - hw) / 2), H / 2, z, conc);
    box(g, (W / 2 - hw), H, 1.4, (hw + (W / 2 - hw) / 2), H / 2, z, conc);
    box(g, hw * 2, H - hy - hw, 1.4, 0, hy + hw + (H - hy - hw) / 2, z, conc);
    box(g, hw * 2, hy - hw + 0.6, 1.4, 0, (hy - hw + 0.6) / 2, z, conc);
    for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2; box(g, 0.6 + (i % 3) * 0.4, 0.5, 1.6, Math.cos(a) * hw, hy + Math.sin(a) * hw, z, conc).rotation.z = a; }
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.MeshBasicMaterial({ color: '#f4f8ff', fog: false }));
    sky.position.set(0, hy, z - 4); g.add(sky);
    box(g, 4, 0.5, 30, 7, 2.2, -14, conc);
    return g;
  },
  city() {
    const g = new THREE.Group(), conc = mat('#4d5266', 0.9);
    const neonA = mat('#200814', 0.6, 0, '#ff2e63'), neonB = mat('#04161a', 0.6, 0, '#12c2d6');
    for (let i = 0; i < 26; i++) {
      const a = -Math.PI * 0.95 + (i / 26) * Math.PI * 0.9, r = 18 + (i * 7) % 20, h = 8 + (i * 13) % 26, w = 3 + (i % 4) * 1.5;
      const x = Math.cos(a) * r, zz = Math.sin(a) * r;
      box(g, w, h, w, x, h / 2, zz, conc);
      if (i % 3 === 0) box(g, w + 0.05, 0.15, w + 0.05, x, h * 0.7, zz, i % 2 ? neonA : neonB);
    }
    const dash = mat('#d9d9d9', 0.6);
    for (let i = 0; i < 10; i++) box(g, 0.15, 0.01, 1.2, 0, 0.005, 3 - i * 3, dash);
    return g;
  },
  beacon() {
    const g = new THREE.Group(), conc = mat('#2a2f44', 0.9), ring = mat('#03161a', 0.5, 0, '#12c2d6');
    box(g, 2.4, 6, 2.4, 0, 3, -12, conc);
    { const b = shaft(0.6, 0.6, 60, '#7ff6ff', 0.5); b.position.set(0, 30, -12); g.add(b); }
    for (let i = 1; i <= 4; i++) {
      const o = new THREE.Mesh(new THREE.TorusGeometry(i * 2.6, 0.03, 6, 96), ring);
      o.rotation.x = Math.PI / 2; o.position.set(0, 0.02, -12); g.add(o);
    }
    return g;
  },
};

export function createStage(renderer) {
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog('#eeeeeb', 14, 40);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uTop: { value: new THREE.Color() }, uBot: { value: new THREE.Color() } },
    vertexShader: 'varying float vY; void main(){ vY = normalize(position).y; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'uniform vec3 uTop; uniform vec3 uBot; varying float vY; void main(){ gl_FragColor = vec4(mix(uBot, uTop, smoothstep(-0.05, 0.6, vY)), 1.); }',
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(80, 32, 16), skyMat);
  sky.renderOrder = -1; scene.add(sky);

  const hemi = new THREE.HemisphereLight(); scene.add(hemi);
  const key = new THREE.DirectionalLight();
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -3.5, right: 3.5, top: 3.5, bottom: -3.5, near: 1, far: 25 });
  key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; key.shadow.radius = 4;
  const rim = new THREE.DirectionalLight(); rim.position.set(-3.5, 2.4, 5);
  const fill = new THREE.DirectionalLight(); fill.position.set(4, 1.6, -3);
  scene.add(key, key.target, rim, fill);

  const floorMat = new THREE.MeshStandardMaterial();
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), floorMat);
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const marksMat = new THREE.MeshBasicMaterial({ map: floorMarks(), transparent: true, depthWrite: false, opacity: 0.5 });
  const marks = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4), marksMat);
  marks.rotation.x = -Math.PI / 2; marks.position.y = 0.003; scene.add(marks);

  // photo studio: infinity cove, soft key shadow and contact shadow (studio scene only)
  const studio = createStudio(renderer);
  scene.add(studio.group);

  const props = {};
  for (const s of SCENES) { props[s.id] = PROPS[s.id](); props[s.id].visible = false; scene.add(props[s.id]); }

  const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 160);
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.2, 0.4, 0.9);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  let current = null;
  function setScene(id) {
    const r = RIGS[id]; if (!r) return;
    current = id;
    for (const k in props) props[k].visible = k === id;
    const st = id === 'studio';
    studio.cove.visible = studio.catcher.visible = studio.key.visible = st; floor.visible = !st; key.castShadow = !st;
    skyMat.uniforms.uTop.value.set(r.sky[0]); skyMat.uniforms.uBot.value.set(r.sky[1]);
    scene.fog.color.set(r.fog[0]); scene.fog.near = r.fog[1]; scene.fog.far = r.fog[2];
    floorMat.color.set(r.floor[0]); floorMat.roughness = r.floor[1]; floorMat.metalness = r.floor[2];
    hemi.color.set(r.hemi[0]); hemi.groundColor.set(r.hemi[1]); hemi.intensity = r.hemi[2];
    key.color.set(r.key[0]); key.intensity = r.key[1]; key.position.set(...r.key[2]);
    rim.color.set(r.rim[0]); rim.intensity = r.rim[1];
    fill.color.set(r.fill[0]); fill.intensity = r.fill[1];
    renderer.toneMappingExposure = r.exposure;
    [bloom.strength, bloom.radius, bloom.threshold] = r.bloom;
    bloom.enabled = r.bloom[0] > 0;
    marksMat.color.set(r.marks); marksMat.opacity = r.markA;
    scene.environmentIntensity = r.env;
    document.documentElement.dataset.scene = id;
  }
  setScene('studio');

  // damped orbit with a moveable focus point
  const VIEWS = {
    full: { yaw: -2.3, pitch: 0.16, dist: 7.6, target: [0, 0.48, 0] },
    left: { yaw: -Math.PI / 2, pitch: 0.08, dist: 3.6, target: [-0.1, 0.5, -0.05] },
    right: { yaw: Math.PI / 2, pitch: 0.08, dist: 3.6, target: [0.1, 0.5, -0.05] },
    top: { yaw: -2.0, pitch: 0.95, dist: 3.6, target: [0, 0.72, 0] },
    rims: { yaw: -1.25, pitch: 0.12, dist: 3.4, target: [-0.05, 0.4, -0.7] },
    trim: { yaw: -2.6, pitch: 0.2, dist: 4.6, target: [0, 0.5, 0] },
  };
  const orbit = {
    yaw: VIEWS.full.yaw, pitch: VIEWS.full.pitch, dist: VIEWS.full.dist,
    target: new THREE.Vector3(...VIEWS.full.target),
    goal: { ...VIEWS.full, target: new THREE.Vector3(...VIEWS.full.target) },
    rotate(dx, dy) {
      this.goal.yaw -= dx * 0.006;
      this.goal.pitch = THREE.MathUtils.clamp(this.goal.pitch + dy * 0.004, -0.05, 1.35);
    },
    zoom(f) { this.goal.dist = THREE.MathUtils.clamp(this.goal.dist * f, 1.8, 12); },
    setView(name) {
      const v = VIEWS[name]; if (!v) return;
      let yaw = v.yaw;
      while (yaw - this.goal.yaw > Math.PI) yaw -= 2 * Math.PI;
      while (yaw - this.goal.yaw < -Math.PI) yaw += 2 * Math.PI;
      Object.assign(this.goal, { yaw, pitch: v.pitch, dist: v.dist });
      this.goal.target.set(...v.target);
    },
  };

  function resize(w, h, free) {
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    bloom.resolution.set(w / 2, h / 2);
    camera.aspect = w / h;
    const cx = (free.left + (w - free.right)) / 2, cy = (free.top + (h - free.bottom)) / 2;
    camera.setViewOffset(w, h, w / 2 - cx, h / 2 - cy, w, h);
    camera.updateProjectionMatrix();
  }

  function update(dt) {
    const k = 1 - Math.exp(-dt * 6);
    orbit.yaw += (orbit.goal.yaw - orbit.yaw) * k;
    orbit.pitch += (orbit.goal.pitch - orbit.pitch) * k;
    orbit.dist += (orbit.goal.dist - orbit.dist) * k;
    orbit.target.lerp(orbit.goal.target, k);
    const cp = Math.cos(orbit.pitch);
    camera.position.set(
      orbit.target.x + orbit.dist * Math.sin(orbit.yaw) * cp,
      orbit.target.y + orbit.dist * Math.sin(orbit.pitch),
      orbit.target.z + orbit.dist * Math.cos(orbit.yaw) * cp,
    );
    camera.lookAt(orbit.target);
    key.target.position.set(0, 0, 0);
    studio.update(dt, scene);
  }

  return { scene, camera, orbit, resize, update, setScene, composer, studio, render: () => composer.render(), get current() { return current; } };
}
