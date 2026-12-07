import * as THREE from 'three';

// ------------------------------------------------------------------ rider
// Grey-box rider in the concept's look: white suit, round helmet, orange scarf.
// Parented to the bike so it leans with it; leap() lifts it over a beam.
export class Rider {
  constructor(bikeRoot) {
    this.group = new THREE.Group();
    this.group.scale.setScalar(1.18);   // seated helmet top ~1.68 m: a seated rider hits the 1.55 m beam, the bike passes under
    bikeRoot.add(this.group);
    const suit = new THREE.MeshStandardMaterial({ color: '#ece8e0', roughness: 0.7 });
    const dark = new THREE.MeshStandardMaterial({ color: '#2a2a30', roughness: 0.4, metalness: 0.3 });
    const limb = (a, b, r, mat = suit) => {
      const d = new THREE.Vector3().subVectors(b, a);
      const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.01, d.length() - r * 2), 4, 10), mat);
      m.position.copy(a).addScaledVector(d, 0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
      m.castShadow = true; this.group.add(m); return m;
    };
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    this.body = new THREE.Group(); this.group.add(this.body);
    const add = (m) => { this.group.remove(m); this.body.add(m); return m; };
    add(limb(V(0, 0.82, 0.34), V(0, 1.12, 0.02), 0.17));                       // torso, leaning forward
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.15, 24, 16), suit); helmet.position.set(0, 1.27, -0.1); helmet.castShadow = true; this.body.add(helmet);
    const visor = new THREE.Mesh(new THREE.SphereGeometry(0.152, 24, 12, Math.PI * 0.6, Math.PI * 0.8, Math.PI * 0.35, Math.PI * 0.3), dark); visor.position.copy(helmet.position); this.body.add(visor);
    for (const sx of [-1, 1]) {
      add(limb(V(sx * 0.19, 1.08, 0.04), V(sx * 0.27, 0.9, -0.36), 0.065));    // upper arm
      add(limb(V(sx * 0.27, 0.9, -0.36), V(sx * 0.3, 0.9, -0.62), 0.058));    // forearm to bar
      add(limb(V(sx * 0.13, 0.8, 0.34), V(sx * 0.2, 0.7, -0.02), 0.085));     // thigh
      add(limb(V(sx * 0.2, 0.7, -0.02), V(sx * 0.19, 0.38, 0.14), 0.07));     // shin
    }
    // scarf: a short chain of points simulated in world space, drawn as a ribbon
    this.N = 11;
    this.pts = Array.from({ length: this.N }, () => new THREE.Vector3());
    this.prev = Array.from({ length: this.N }, () => new THREE.Vector3());
    this.scarfGeo = new THREE.BufferGeometry();
    this.scarfGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.N * 2 * 3), 3));
    const idx = []; for (let i = 0; i < this.N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    this.scarfGeo.setIndex(idx);
    this.scarf = new THREE.Mesh(this.scarfGeo, new THREE.MeshStandardMaterial({ color: '#ff5a1f', roughness: 0.8, side: THREE.DoubleSide, emissive: '#3a0d00' }));
    this.scarf.frustumCulled = false;
    this.neck = new THREE.Object3D(); this.neck.position.set(0, 1.16, 0.0); this.body.add(this.neck);
    this.started = false;
    this.leapT = -1; this.leapDur = 0.86; this.crashT = 0; this.duck = 0;
  }
  attachScarf(scene) { scene.add(this.scarf); }
  get airborne() { return this.leapT >= 0; }
  // height of the rider above the seat during a leap (0..1 phase)
  get leapHeight() { if (this.leapT < 0) return 0; const p = this.leapT / this.leapDur; return 4 * p * (1 - p) * 2.6; }
  // lowest point of the rider (shins) above the road during a leap, in metres
  get clearance() { return 0.45 + this.leapHeight; }
  leap() { if (this.leapT >= 0) return false; this.leapT = 0; return true; }
  update(dt, velocity) {
    if (this.leapT >= 0) { this.leapT += dt; if (this.leapT >= this.leapDur) this.leapT = -1; }
    const p = this.leapT >= 0 ? this.leapT / this.leapDur : 0;
    const sc = this.group.scale.y;
    this.body.position.y = this.leapHeight / sc;
    this.body.rotation.x = this.leapT >= 0 ? -Math.sin(p * Math.PI) * 0.5 : 0;
    this.body.position.z = this.leapT >= 0 ? -Math.sin(p * Math.PI) * 0.3 : 0;
    if (this.crashT > 0) {          // knocked back by the beam: thrown back on the seat, then recovering
      this.crashT = Math.max(0, this.crashT - dt);
      const k = Math.sin(Math.min(1, this.crashT / 1.1) * Math.PI);
      this.body.rotation.x += 0.95 * k; this.body.position.z += 0.32 * k; this.body.position.y += 0.08 * k;
    }
    // ducking under a beam after a crash
    this.body.position.y -= 0.42 * this.duck; this.body.rotation.x -= 0.55 * this.duck; this.body.position.z -= 0.12 * this.duck;

    // scarf verlet
    this.neck.updateMatrixWorld(true);
    const anchor = new THREE.Vector3().setFromMatrixPosition(this.neck.matrixWorld);
    if (!this.started) { this.pts.forEach((q, i) => { q.copy(anchor).addScaledVector(velocity.clone().normalize(), -i * 0.12); this.prev[i].copy(q); }); this.started = true; }
    const wind = velocity.clone().multiplyScalar(-0.9).add(new THREE.Vector3(Math.sin(performance.now() * 0.013) * 1.2, 0.5, 0));
    this.pts[0].copy(anchor);
    for (let i = 1; i < this.N; i++) {
      const q = this.pts[i], v = q.clone().sub(this.prev[i]);
      this.prev[i].copy(q);
      q.add(v.multiplyScalar(0.86)).addScaledVector(wind.clone().sub(velocity), dt * dt * 1.0).add(new THREE.Vector3(0, -2 * dt * dt, 0));
    }
    for (let it = 0; it < 3; it++) for (let i = 1; i < this.N; i++) {
      const a = this.pts[i - 1], b = this.pts[i], d = b.clone().sub(a), L = d.length() || 1e-4;
      b.copy(a).addScaledVector(d, 0.13 / L);
    }
    const pos = this.scarfGeo.attributes.position;
    for (let i = 0; i < this.N; i++) {
      const w = 0.09 * (1 - i / this.N * 0.4);
      const q = this.pts[i];
      pos.setXYZ(i * 2, q.x, q.y + w, q.z); pos.setXYZ(i * 2 + 1, q.x, q.y - w, q.z);
    }
    pos.needsUpdate = true; this.scarfGeo.computeVertexNormals();
  }
}

// ------------------------------------------------------------------ input
// One command frame from keyboard or hands: { steer -1..1, brake, throttle, leap (edge), fire, aim, source }.
// Hands (camera mirrored, as in a selfie view):
//   LEFT hand  = handlebar: tilt it left/right to steer, push towards the camera
//                for throttle, pull back to brake, jerk it upwards to leap
//   RIGHT hand = gun: the palm moves the crosshair, pinch thumb + index to fire (hold = auto fire)
// With two hands in view the one further left is the handlebar; with one hand
// in view, the half of the picture it is in decides.
export class RaceInput {
  constructor(tracker) {
    this.tracker = tracker;
    this.keys = new Set();
    this.leapQueued = false;
    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'Space') { this.leapQueued = true; e.preventDefault(); }
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    this.hand = { steer: 0, brake: false, throttle: false, palm0: 0, ang0: 0, hist: [], cooldown: 0, seen: 0, lost: 9, active: false };
    this.gun = { x: innerWidth / 2, y: innerHeight / 2, on: false, pinch: false, cOn: 0, cOff: 0, lost: 9, ratio: 1 };
  }

  // split the detected hands into handlebar (left) and gun (right)
  split(raw) {
    const mx = (h) => 1 - (h.lm[0].x + h.lm[9].x) / 2;      // mirrored x of the palm, 0 = left of the player
    if (raw.length >= 2) { const s = [...raw].sort((a, b) => mx(a) - mx(b)); return { left: s[0], right: s[s.length - 1] }; }
    if (raw.length === 1) return mx(raw[0]) < 0.5 ? { left: raw[0], right: null } : { left: null, right: raw[0] };
    return { left: null, right: null };
  }

  steerFrame(h, dt) {
    const H = this.hand;
    if (!h) { H.lost += dt; H.seen = 0; if (H.lost > 0.3) { H.steer *= 0.9; H.brake = H.throttle = false; } H.active = H.lost < 2; return false; }
    H.lost = 0; H.seen += dt; H.active = true;
    const w = h.lm[0], m = h.lm[9];
    // roll of the hand: wrist -> middle-finger knuckle against vertical (mirrored, 4:3 frame)
    const ang = Math.atan2(-(m.x - w.x) * 4 / 3, w.y - m.y);
    const size = Math.hypot((m.x - w.x) * 4 / 3, m.y - w.y), y = (w.y + m.y) / 2;
    if (H.seen < 1.2 || !H.palm0) { H.palm0 = H.palm0 ? H.palm0 * 0.9 + size * 0.1 : size; H.ang0 = H.ang0 * 0.9 + ang * 0.1; }   // calibrate the neutral grip
    let st = (ang - H.ang0) / 0.5;
    st = Math.abs(st) < 0.16 ? 0 : (st - Math.sign(st) * 0.16) / 0.84;
    H.brake = size < H.palm0 * 0.8;
    H.throttle = size > H.palm0 * 1.15;
    if (!H.brake && !H.throttle && H.seen > 1.2) H.palm0 = H.palm0 * 0.995 + size * 0.005;
    H.hist.push({ t: performance.now(), y }); while (H.hist.length && performance.now() - H.hist[0].t > 250) H.hist.shift();
    H.cooldown = Math.max(0, H.cooldown - dt);
    const rise = H.hist.length ? H.hist[0].y - y : 0;
    if (rise > 0.1 && H.cooldown <= 0) { H.cooldown = 1.0; H.hist.length = 0; return true; }
    H.steer = THREE.MathUtils.clamp(st, -1, 1);
    return false;
  }

  gunFrame(h, dt) {
    const G = this.gun;
    if (!h) { G.lost += dt; if (G.lost > 0.25) { G.on = false; G.pinch = false; G.cOn = G.cOff = 0; } return; }
    G.lost = 0; G.on = true;
    // the palm (not the fingertips) aims, so pinching doesn't knock the crosshair off target
    const px = 1 - (h.lm[0].x + h.lm[9].x) / 2, py = (h.lm[0].y + h.lm[9].y) / 2;
    const tx = THREE.MathUtils.clamp((px - 0.42) / 0.46, 0, 1) * innerWidth, ty = THREE.MathUtils.clamp((py - 0.14) / 0.56, 0, 1) * innerHeight;
    const d = Math.hypot(tx - G.x, ty - G.y), k = Math.min(1, dt * (d > 80 ? 22 : 9));    // fast for big moves, steady for small ones
    G.x += (tx - G.x) * k; G.y += (ty - G.y) * k;
    const P = (i) => ({ x: h.lm[i].x * 4 / 3, y: h.lm[i].y });
    const palm = Math.hypot(P(9).x - P(0).x, P(9).y - P(0).y) || 1;
    G.ratio = Math.hypot(P(4).x - P(8).x, P(4).y - P(8).y) / palm;
    if (!G.pinch) { G.cOn = G.ratio < 0.32 ? G.cOn + 1 : 0; if (G.cOn >= 2) { G.pinch = true; G.cOff = 0; } }
    else { G.cOff = G.ratio > 0.46 ? G.cOff + 1 : 0; if (G.cOff >= 2) { G.pinch = false; G.cOn = 0; } }
  }

  sample(dt) {
    const k = this.keys;
    let steer = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let brake = k.has('KeyS') || k.has('ArrowDown');
    let leap = this.leapQueued; this.leapQueued = false;
    let source = 'keys';
    let throttle = k.has('KeyW') || k.has('ArrowUp');
    let aim = null, fire = false;
    if (this.tracker.stream && this.tracker.status !== 'off') {
      const { left, right } = this.split(this.tracker.raw || []);
      const hl = this.steerFrame(left, dt);
      this.gunFrame(right, dt);
      if (left || this.hand.lost < 0.3) {
        source = 'hands';
        if (!steer) steer = this.hand.steer;
        brake = brake || this.hand.brake;
        throttle = throttle || this.hand.throttle;
        leap = leap || hl;
      }
      if (this.gun.on) { aim = { x: this.gun.x, y: this.gun.y }; fire = this.gun.pinch; }
    }
    return { steer: THREE.MathUtils.clamp(steer, -1, 1), brake, throttle: throttle && !brake, leap, source, aim, fire,
      handsLost: this.tracker.stream ? this.hand.lost : 0, leftHand: this.hand.lost < 0.3, rightHand: this.gun.on };
  }
}
