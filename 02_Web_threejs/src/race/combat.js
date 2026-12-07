// Combat layer for the run: flying drones that pace the bike and shoot,
// the player's blaster (mouse click / hold, or F to auto-aim), hull points,
// and pick-ups on the road (repair, shield, overcharge).
//
// Drones and their shots live in route space (metres ahead of the rider,
// lateral offset, height), so they keep pace at any speed and every shot is
// dodgeable by steering out of its lane or leaping off the bike.
import * as THREE from 'three';

const ITEM = {
  repair: { name: 'REPAIR', cn: '修复 +35', color: '#3dff8a' },
  shield: { name: 'SHIELD', cn: '护盾 8 秒', color: '#3fd2ff' },
  over:   { name: 'OVERCHARGE', cn: '超载 8 秒：射速翻倍、伤害翻倍', color: '#ff3df0' },
};
const SHOT_DMG = 18, HIT_LANE = 1.05, SHIELD_T = 8, OVER_T = 8;

// ---------------------------------------------------------------- shared meshes
function droneFactory() {
  const hull = new THREE.MeshStandardMaterial({ color: '#2a2d36', roughness: 0.35, metalness: 0.8 });
  const plate = new THREE.MeshStandardMaterial({ color: '#c9ccd4', roughness: 0.5, metalness: 0.5 });
  const body = new THREE.SphereGeometry(0.55, 20, 12).scale(1, 0.55, 1.1);
  const fin = new THREE.BoxGeometry(1.5, 0.06, 0.42);
  const ring = new THREE.TorusGeometry(0.32, 0.045, 6, 24).rotateX(Math.PI / 2);
  const eye = new THREE.SphereGeometry(0.16, 16, 10);
  const spike = new THREE.ConeGeometry(0.09, 0.5, 6).rotateX(-Math.PI / 2);
  return (heavy) => {
    const g = new THREE.Group(), s = heavy ? 2.3 : 1.6;
    const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff2a3a').multiplyScalar(2.2), toneMapped: false });
    const rim = new THREE.MeshBasicMaterial({ color: new THREE.Color(heavy ? '#ff8a1f' : '#19e3f5').multiplyScalar(1.8), toneMapped: false });
    const hullM = hull.clone();
    g.add(new THREE.Mesh(body, hullM));
    for (const sx of [-1, 1]) {
      const f = new THREE.Mesh(fin, plate); f.position.set(sx * 0.7, 0.02, 0.05); f.rotation.z = sx * 0.18; g.add(f);
      const r = new THREE.Mesh(ring, rim); r.position.set(sx * 1.25, 0.1, 0.05); g.add(r);
    }
    const e = new THREE.Mesh(eye, glow); e.position.set(0, -0.02, -0.56); g.add(e);       // faces local -z (towards the rider)
    if (heavy) for (const sx of [-1, 1]) { const k = new THREE.Mesh(spike, plate); k.position.set(sx * 0.32, -0.08, -0.55); g.add(k); }
    g.scale.setScalar(s);
    return { group: g, glow, hullM, eye: e };
  };
}

function itemMesh(kind) {
  const c = new THREE.Color(ITEM[kind].color);
  const g = new THREE.Group();
  const core = new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(2.0), toneMapped: false });
  const ghost = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending });
  let shape;
  if (kind === 'repair') { shape = new THREE.Group(); shape.add(new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.2, 0.2), core), new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.62, 0.2), core)); }
  else if (kind === 'shield') shape = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.16, 6).rotateX(Math.PI / 2), core);
  else shape = new THREE.Mesh(new THREE.OctahedronGeometry(0.36), core);
  shape.position.y = 1.25; g.add(shape);
  const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(0.62, 1), ghost); shell.position.y = 1.25; g.add(shell);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.03, 6, 40).rotateX(Math.PI / 2), core); ring.position.y = 0.05; g.add(ring);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.4, 1.2, 12, 1, true), ghost); beam.position.y = 0.6; g.add(beam);
  return { group: g, shape, shell };
}

// ---------------------------------------------------------------- module
export function createCombat({ scene, camera, renderer, route, S, L, fx, sfx, rider, bike, feedback, toast, flash, onWreck }) {
  const $ = (s) => document.querySelector(s);
  const makeDrone = droneFactory();
  const enemies = [], shots = [], items = [], tracers = [], blasts = [];
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const blocked = [...L.beams.map((b) => [b.s - 70, b.s + 50]), ...(L.jump ? [[L.jump.s - 90, L.jump.s_end + 30]] : [])];
  const free = (a, b) => !blocked.some(([x, y]) => a < y && b > x);

  // ---- waves: one every ~360 m, ~200 m long, never over a leap beam or the breach jump
  const waves = [];
  for (let s = L.start + 100, n = 0; s < L.finish - 160; s += 40) {
    const e = s + 200; if (!free(s, e)) continue;
    waves.push({ s, e, n: 2 + (n % 3 === 2 ? 2 : n % 2), heavy: n >= 2 && n % 2 === 0, done: false }); n++; s += 320;
  }

  // ---- road pick-ups every ~170 m (repair / shield / overcharge), plus drops from drones
  const ORDER = ['repair', 'shield', 'over', 'repair', 'over', 'shield'];
  function addItem(kind, s, lat) {
    const m = itemMesh(kind); scene.add(m.group);
    const it = { kind, s, lat, ...m, taken: false, t: Math.random() * 6 };
    placeItem(it); items.push(it); return it;
  }
  function placeItem(it) { it.group.position.copy(route.worldAt(it.s, it.lat, 0)); }
  function roadLat(s, want) { const w = route.widthAt(s), edge = route.edgeAt(s); const lim = edge === 'fall' ? Math.max(0, w / 2 - 1.1) : w / 2 - 1.2; return THREE.MathUtils.clamp(want, -lim, lim); }
  const fixedItems = [];
  for (let s = L.start + 70, i = 0; s < L.finish - 40; s += 170) {
    if (!free(s - 20, s + 20)) { s -= 120; continue; }
    fixedItems.push([ORDER[i % ORDER.length], s, roadLat(s, (i % 2 ? 1 : -1) * route.widthAt(s) * 0.25)]); i++;
  }
  fixedItems.forEach(([k, s, lat]) => addItem(k, s, lat));

  // ---- shield bubble around the rider
  const shieldMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uA: { value: 0 }, uHit: { value: 0 }, uT: { value: 0 } },
    vertexShader: 'varying vec3 vN; varying vec3 vV; varying vec3 vP;\n#include <common>\n#include <logdepthbuf_pars_vertex>\nvoid main(){ vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv;\n#include <logdepthbuf_vertex>\n}',
    fragmentShader: `uniform float uA, uHit, uT; varying vec3 vN; varying vec3 vV; varying vec3 vP;
      #include <common>
      #include <logdepthbuf_pars_fragment>
      void main(){
        #include <logdepthbuf_fragment>
        float f = pow(1.0 - abs(dot(vN, vV)), 2.5);
        float hex = step(0.92, fract(vP.y * 6.0 + uT * 0.6)) * 0.35;
        gl_FragColor = vec4(vec3(0.25, 0.85, 1.0) * (f * 1.6 + hex * f + uHit * 0.9) * uA, 1.0); }`,
  });
  const bubble = new THREE.Mesh(new THREE.SphereGeometry(1.55, 32, 20).scale(0.85, 1, 1.35), shieldMat);
  bubble.position.set(0, 0.85, -0.1); bubble.visible = false; bike.root.add(bubble);

  // ---- shared fx meshes
  const shotGeo = new THREE.SphereGeometry(0.2, 14, 10), haloGeo = new THREE.SphereGeometry(0.5, 14, 10);
  const shotCore = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff5a2a').multiplyScalar(3), toneMapped: false });
  const shotHalo = new THREE.MeshBasicMaterial({ color: '#ff3a1a', transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending });
  const blastGeo = new THREE.SphereGeometry(1, 20, 12);
  for (let i = 0; i < 14; i++) {
    const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]);
    const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: '#7ff6ff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    l.frustumCulled = false; l.visible = false; scene.add(l); tracers.push({ line: l, t: 0 });
  }
  const aimLines = [];
  function aimLine() {
    const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    const l = new THREE.Line(g, new THREE.LineDashedMaterial({ color: '#ff2a3a', dashSize: 0.5, gapSize: 0.35, transparent: true, depthWrite: false }));
    l.frustumCulled = false; scene.add(l); return l;
  }

  // ---- HUD
  const hpFill = $('#hp-fill'), hpGhost = $('#hp-ghost'), hpNum = $('#hp-num'), killsEl = $('#kills');
  const buffShield = $('#buff-shield'), buffOver = $('#buff-over'), reticle = $('#reticle'), overlay = $('#combat');
  let ghostHp = 100;

  // ---------------------------------------------------------------- enemies
  function spawn(wave, i) {
    const heavy = wave.heavy && i === 0;
    const d = makeDrone(heavy); scene.add(d.group);
    const e = {
      ...d, heavy, hp: heavy ? 6 : 3, max: heavy ? 6 : 3, wave,
      rel: 75 + i * 8, lat: (i % 2 ? 1 : -1) * (4 + i * 2), h: 15,
      home: { rel: 13 + (i % 3) * 5 + Math.random() * 3, lat: (i - (wave.n - 1) / 2) * 3.4, h: 3.6 + (i % 2) * 2.2 + (heavy ? 1 : 0) },
      ph: Math.random() * 6.28, t: 0, fireT: 1.6 + i * 0.9 + Math.random(), charge: -1, aimLat: 0, flashT: 0, leaving: false, dead: false,
      line: aimLine(),
    };
    e.line.visible = false; enemies.push(e);
  }
  function kill(e, byPlayer) {
    e.dead = true; scene.remove(e.group); scene.remove(e.line);
    const p = e.group.position;
    if (byPlayer) {
      fx.burst(p, 'spark', e.heavy ? 140 : 80, 2); sfx.blast?.(e.heavy);
      const b = new THREE.Mesh(blastGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffb15a').multiplyScalar(2.5), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      b.position.copy(p); scene.add(b); blasts.push({ m: b, t: 0, r: e.heavy ? 4.5 : 3 });
      S.kills++; feedback(e.heavy ? 'HEAVY DOWN' : 'DOWN', e.heavy ? '重型无人机已击毁' : '无人机已击毁', '#7ff6ff');
      if (Math.random() < (e.heavy ? 0.9 : 0.35)) {           // drop a pick-up onto the road ahead
        const s = S.s + Math.max(28, e.rel + 10), kinds = S.hp < 55 ? ['repair', 'repair', 'shield'] : ['shield', 'over', 'repair'];
        addItem(kinds[(Math.random() * kinds.length) | 0], s, roadLat(s, e.lat * 0.5)).drop = true;
      }
    }
  }

  // ---------------------------------------------------------------- shots
  function enemyFire(e) {
    const m = new THREE.Mesh(shotGeo, shotCore), h = new THREE.Mesh(haloGeo, shotHalo); m.add(h); scene.add(m);
    const T = THREE.MathUtils.clamp(e.rel / 15, 1.1, 2.2);
    shots.push({ m, rel: e.rel, lat: e.lat, h: e.h, lat0: e.lat, h0: e.h, rel0: e.rel, aimLat: e.aimLat, T, t: 0, hp: 1, done: false });
    sfx.tone?.(340, 110, 0.35, 0.18, 'sawtooth');
  }
  function resolveShot(sh) {
    sh.done = true;
    const leapt = rider.airborne && rider.clearance > 1.25;
    if (Math.abs(S.lat - sh.lat) < HIT_LANE && !leapt) damage(SHOT_DMG, 'shot', sh.m.position);
    else { S.dodges++; if (Math.abs(S.lat - sh.lat) < 3.2 || leapt) feedback('DODGE', leapt ? '离车躲过' : '转向躲过', '#b8f000'); }
    scene.remove(sh.m);
  }

  // ---------------------------------------------------------------- player
  let cooldown = 0, firing = false, mouse = { x: innerWidth / 2, y: innerHeight / 2 }, hitT = 0;
  let handAim = null, handFire = false;   // right-hand gun from the camera
  const muzzle = new THREE.Vector3(0, 0.95, -1.05);
  function tracer(from, to, over) {
    const tr = tracers.find((x) => !x.line.visible) || tracers[0];
    tr.line.geometry.setFromPoints([from, to]); tr.line.material.color.set(over ? '#ff6af5' : '#7ff6ff'); tr.line.material.opacity = 1;
    tr.line.visible = true; tr.t = 0.1;
  }
  function targets() {
    const list = [];
    for (const e of enemies) if (!e.dead && e.t > 0.6 && !e.leaving) list.push({ obj: e, p: e.group.position, r: 1.4 * (e.heavy ? 1.45 : 1), kind: 'drone' });
    for (const sh of shots) if (!sh.done) list.push({ obj: sh, p: sh.m.position, r: 0.55, kind: 'shot' });
    return list;
  }
  function hitTarget(tg, over) {
    const dmg = over ? 2 : 1;
    if (tg.kind === 'shot') { tg.obj.done = true; scene.remove(tg.obj.m); fx.burst(tg.p, 'spark', 25, 0.8); S.shotDown++; return; }
    const e = tg.obj; e.hp -= dmg; e.flashT = 0.12; sfx.tone?.(1500, 900, 0.06, 0.12, 'square');
    if (e.hp <= 0) kill(e, true); else fx.burst(tg.p, 'spark', 14, 0.6);
  }
  function shoot(origin, dir) {
    const over = S.overT > 0;
    let best = null, bt = Infinity;
    for (const tg of targets()) {
      tmp.subVectors(tg.p, origin); const t = tmp.dot(dir); if (t < 2 || t > 140) continue;
      const perp = tmp.addScaledVector(dir, -t).length();
      if (perp < tg.r + 0.45 + t * 0.012 && t < bt) { bt = t; best = tg; }     // a little aim assist that grows with distance
    }
    const from = bike.root.localToWorld(muzzle.clone());
    const to = best ? best.p.clone() : origin.clone().addScaledVector(dir, 90);
    tracer(from, to, over);
    sfx.tone?.(over ? 1400 : 1000, over ? 500 : 320, 0.09, 0.14, 'square');
    if (best) { hitTarget(best, over); hitT = 0.12; reticle?.classList.add('hit'); }
    cooldown = over ? 0.09 : 0.18;
  }
  function fireAtScreen(x, y) {
    if (S.state !== 'run' || cooldown > 0) return;
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    shoot(ray.ray.origin, ray.ray.direction);
  }
  function fireAuto() {                 // F: aim at the most urgent threat (an incoming shot, else the nearest drone)
    if (S.state !== 'run' || cooldown > 0) return;
    const ts = targets(); if (!ts.length) { cooldown = 0.18; return; }
    ts.sort((a, b) => (a.kind === 'shot' ? -1000 + a.obj.rel : a.obj.rel) - (b.kind === 'shot' ? -1000 + b.obj.rel : b.obj.rel));
    const o = camera.position.clone(); shoot(o, ts[0].p.clone().sub(o).normalize());
  }
  const cv = renderer.domElement;
  cv.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; mouse.x = e.clientX; mouse.y = e.clientY; firing = true; fireAtScreen(e.clientX, e.clientY); });
  addEventListener('pointerup', () => { firing = false; });
  addEventListener('pointermove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; if (reticle) reticle.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`; });
  let autoHeld = false;
  addEventListener('keydown', (e) => { if (e.code === 'KeyF') { autoHeld = true; fireAuto(); } });
  addEventListener('keyup', (e) => { if (e.code === 'KeyF') autoHeld = false; });

  function damage(n, why, at) {
    if (S.state !== 'run') return;
    if (S.shieldT > 0) { shieldMat.uniforms.uHit.value = 1; flash('#3fd2ff'); sfx.tone?.(700, 1400, 0.2, 0.2, 'triangle'); feedback('SHIELD', '护盾挡下了攻击', '#7fe3ff'); return; }
    S.hp = Math.max(0, S.hp - n); S.dmgTaken += n;
    flash('#ff2e63'); fx.kick = Math.max(fx.kick || 0, 0.6);
    if (why === 'shot') { sfx.hit(); feedback('HIT', `被击中 -${n}`, '#ff2e63'); if (at) fx.burst(at, 'spark', 40, 1.2); }
    document.body.classList.add('hurt'); setTimeout(() => document.body.classList.remove('hurt'), 260);
    if (S.hp <= 0) { onWreck(); }
  }
  function pickup(it) {
    it.taken = true; scene.remove(it.group); sfx.tone?.(660, 1320, 0.25, 0.2, 'triangle'); sfx.tone?.(990, 1980, 0.25, 0.14, 'triangle', 0.08);
    if (it.kind === 'repair') S.hp = Math.min(100, S.hp + 35);
    if (it.kind === 'shield') S.shieldT = SHIELD_T;
    if (it.kind === 'over') S.overT = OVER_T;
    fx.burst(it.group.position.clone().setY(it.group.position.y + 1.2), 'spark', 30, 0.8);
    toast(`${ITEM[it.kind].name} / ${ITEM[it.kind].cn}`, 1600);
  }

  // ---------------------------------------------------------------- overlay (target brackets, hp pips, incoming markers)
  const pool = [];
  function drawOverlay() {
    if (!overlay) return;
    const W = innerWidth, H = innerHeight; let n = 0;
    const put = (x, y, size, cls, hpTxt, label) => {
      let g = pool[n]; if (!g) { g = document.createElementNS('http://www.w3.org/2000/svg', 'g'); g.innerHTML = '<path/><text class="l"/><g class="pips"></g>'; overlay.appendChild(g); pool.push(g); }
      const [path, text, pips] = g.children, k = size * 0.28;
      g.setAttribute('class', cls); g.style.display = '';
      path.setAttribute('d', `M${x - size},${y - size + k}V${y - size}H${x - size + k} M${x + size - k},${y - size}H${x + size}V${y - size + k} M${x + size},${y + size - k}V${y + size}H${x + size - k} M${x - size + k},${y + size}H${x - size}V${y + size - k}`);
      text.setAttribute('x', x + size + 4); text.setAttribute('y', y - size + 9); text.textContent = label || '';
      if (pips.dataset.v !== hpTxt) { pips.dataset.v = hpTxt; pips.innerHTML = ''; if (hpTxt) { const [h, m] = hpTxt.split('/').map(Number); for (let i = 0; i < m; i++) pips.insertAdjacentHTML('beforeend', `<rect width="7" height="3" x="${i * 9}" class="${i < h ? 'on' : ''}"/>`); } }
      pips.setAttribute('transform', `translate(${x - size},${y + size + 5})`);
      n++;
    };
    const f = H / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    for (const e of enemies) {
      if (e.dead || e.t < 0.3) continue;
      tmp.copy(e.group.position).project(camera); if (tmp.z > 1 || Math.abs(tmp.x) > 1.05 || Math.abs(tmp.y) > 1.05) continue;
      const d = e.group.position.distanceTo(camera.position), size = Math.max(16, 1.9 * (e.heavy ? 1.45 : 1) * f / d);
      put((tmp.x + 1) / 2 * W, (1 - tmp.y) / 2 * H, size, e.charge >= 0 ? 'tgt charge' : 'tgt', `${Math.max(0, e.hp)}/${e.max}`, e.charge >= 0 ? '! LOCK' : (e.heavy ? 'HEAVY' : 'DRONE'));
    }
    for (const sh of shots) {
      if (sh.done) continue;
      tmp.copy(sh.m.position).project(camera); if (tmp.z > 1) continue;
      put((tmp.x + 1) / 2 * W, (1 - tmp.y) / 2 * H, 12, 'tgt shot', '', '');
    }
    for (let i = n; i < pool.length; i++) pool[i].style.display = 'none';
  }

  // ---------------------------------------------------------------- per frame
  let clock = 0;
  function update(dt, running) {
    clock += dt;
    // pick-ups spin; collected when the bike passes through their lane
    for (const it of items) {
      if (it.taken) continue;
      const near = Math.abs(it.s - S.s) < 160; it.group.visible = near; if (!near) continue;
      it.t += dt; it.shape.rotation.y = it.t * 2.2; it.shell.rotation.y = -it.t; it.shape.position.y = 1.25 + Math.sin(it.t * 2.5) * 0.12;
      if (running && S.s >= it.s - 0.6 && S.s <= it.s + 1.2 && Math.abs(S.lat - it.lat) < 1.5 && S.grounded) pickup(it);
      if (S.s > it.s + 40 && it.drop) { it.taken = true; scene.remove(it.group); }
    }
    // buffs
    if (running) { S.shieldT = Math.max(0, S.shieldT - dt); S.overT = Math.max(0, S.overT - dt); }
    bubble.visible = S.shieldT > 0;
    shieldMat.uniforms.uA.value = S.shieldT > 2 ? 1 : (0.4 + 0.6 * (Math.sin(clock * 20) > 0 ? 1 : 0)) * Math.min(1, S.shieldT * 2);
    shieldMat.uniforms.uHit.value = Math.max(0, shieldMat.uniforms.uHit.value - dt * 3); shieldMat.uniforms.uT.value = clock;

    if (running) {
      for (const w of waves) {
        if (!w.done && S.s >= w.s && S.s < w.e) { w.done = true; for (let i = 0; i < w.n; i++) spawn(w, i); toast(w.heavy ? 'WARNING / 重型无人机来袭：点击射击，或转向躲避' : 'DRONES / 无人机来袭：鼠标点击射击，转向躲避火力', 2600); sfx.tone?.(520, 520, 0.18, 0.2, 'square'); sfx.tone?.(520, 520, 0.18, 0.2, 'square', 0.28); }
      }
    }
    // drones
    for (const e of enemies) {
      if (e.dead) continue;
      e.t += dt;
      const w = route.widthAt(S.s + e.home.rel), lim = w / 2 + 5;
      if (!e.leaving && running && S.s > e.wave.e) { e.leaving = true; e.charge = -1; e.line.visible = false; }
      const tgt = e.leaving
        ? { rel: e.rel + dt * 30, lat: e.lat, h: e.h + dt * 9 }
        : { rel: e.home.rel + Math.sin(e.t * 0.7 + e.ph) * 3, lat: THREE.MathUtils.clamp(e.home.lat + Math.sin(e.t * 0.45 + e.ph) * 3.2, -lim, lim), h: e.home.h + Math.sin(e.t * 1.6 + e.ph) * 0.35 };
      const k = e.leaving ? 1 : 1 - Math.exp(-dt * (e.t < 2 ? 1.6 : 2.2));
      e.rel += (tgt.rel - e.rel) * k; e.lat += (tgt.lat - e.lat) * k; e.h += (tgt.h - e.h) * k;
      e.group.position.copy(route.worldAt(S.s + e.rel, e.lat, e.h));
      // face the rider, bank into the sideways drift
      tmp2.copy(camera.position); tmp2.y = e.group.position.y - 1.2; e.group.lookAt(tmp2); e.group.rotateY(Math.PI);
      e.group.rotateZ((tgt.lat - e.lat) * 0.15);
      if (e.leaving && (e.rel > 140 || e.h > 40)) { kill(e, false); continue; }
      // firing: lock (red aim line + glowing eye), then shoot down the locked lane
      if (running && !e.leaving && e.t > 2) {
        if (e.charge < 0) { e.fireT -= dt; if (e.fireT <= 0) { e.charge = 0; e.aimLat = S.lat; sfx.tone?.(880, 1760, 0.6, 0.06, 'sine'); } }
        else {
          e.charge += dt;
          e.aimLat += (S.lat - e.aimLat) * Math.min(1, dt * 2.5);            // tracks you while locking, then commits
          if (e.charge >= 0.8) { enemyFire(e); e.charge = -1; e.fireT = (e.heavy ? 1.8 : 2.6) + Math.random() * 1.6; }
        }
      }
      const ch = e.charge >= 0 ? e.charge / 0.8 : 0;
      e.glow.color.setRGB(2.2 + ch * 3, 0.25 + ch * 0.6, 0.3); e.eye.scale.setScalar(1 + ch * 0.6);
      e.flashT = Math.max(0, e.flashT - dt); e.hullM.emissive.setScalar(e.flashT > 0 ? 1.5 : 0);
      e.line.visible = e.charge >= 0;
      if (e.line.visible) {
        const end = route.worldAt(S.s + 0.5, e.aimLat, 1.0);
        e.line.geometry.setFromPoints([e.group.position, end]); e.line.computeLineDistances();
        e.line.material.opacity = 0.35 + 0.65 * Math.abs(Math.sin(clock * 18));
      }
    }
    for (let i = enemies.length - 1; i >= 0; i--) if (enemies[i].dead) enemies.splice(i, 1);
    // enemy shots fly down their lane towards the bike
    for (const sh of shots) {
      if (sh.done) continue;
      sh.t += dt; const u = Math.min(1, sh.t / sh.T);
      sh.rel = sh.rel0 * (1 - u); sh.lat = THREE.MathUtils.lerp(sh.lat0, sh.aimLat, Math.min(1, u * 1.15)); sh.h = THREE.MathUtils.lerp(sh.h0, 1.05, u * u * (3 - 2 * u));
      sh.m.position.copy(route.worldAt(S.s + sh.rel, sh.lat, sh.h));
      sh.m.scale.setScalar(1 + Math.sin(clock * 30) * 0.12);
      if (u >= 1) resolveShot(sh);
    }
    for (let i = shots.length - 1; i >= 0; i--) if (shots[i].done) shots.splice(i, 1);
    // player gun
    cooldown = Math.max(0, cooldown - dt);
    if (handAim) {
      // hand aim is coarse: the crosshair is pulled onto the nearest target within reach
      let best = null, bd = 130;
      for (const tg of targets()) {
        tmp.copy(tg.p).project(camera); if (tmp.z > 1) continue;
        const sx = (tmp.x + 1) / 2 * innerWidth, sy = (1 - tmp.y) / 2 * innerHeight, d = Math.hypot(sx - handAim.x, sy - handAim.y);
        if (d < bd) { bd = d; best = [sx, sy]; }
      }
      const pull = best ? 0.7 * (1 - bd / 130) + 0.25 : 0;
      mouse.x = best ? handAim.x + (best[0] - handAim.x) * pull : handAim.x; mouse.y = best ? handAim.y + (best[1] - handAim.y) * pull : handAim.y;
      if (reticle) { reticle.style.transform = `translate(${mouse.x}px, ${mouse.y}px)`; reticle.classList.toggle('lock', !!best && pull > 0.6); }
      if (handFire && cooldown <= 0 && running) fireAtScreen(mouse.x, mouse.y);
    }
    reticle?.classList.toggle('hand', !!handAim);
    if (firing && cooldown <= 0) fireAtScreen(mouse.x, mouse.y);
    if (autoHeld && cooldown <= 0) fireAuto();
    for (const tr of tracers) if (tr.line.visible) { tr.t -= dt; tr.line.material.opacity = Math.max(0, tr.t / 0.1); if (tr.t <= 0) tr.line.visible = false; }
    for (let i = blasts.length - 1; i >= 0; i--) { const b = blasts[i]; b.t += dt; const u = b.t / 0.45; b.m.scale.setScalar(0.3 + u * b.r); b.m.material.opacity = Math.max(0, 1 - u); if (u >= 1) { scene.remove(b.m); blasts.splice(i, 1); } }
    hitT = Math.max(0, hitT - dt); if (hitT <= 0) reticle?.classList.remove('hit');

    // HUD
    ghostHp += (S.hp - ghostHp) * Math.min(1, dt * (S.hp < ghostHp ? 2.5 : 20));
    if (hpFill) { hpFill.style.width = `${S.hp}%`; hpGhost.style.width = `${ghostHp}%`; hpNum.textContent = Math.round(S.hp); hpFill.classList.toggle('low', S.hp <= 30); killsEl.textContent = S.kills; }
    if (buffShield) { buffShield.hidden = !(S.shieldT > 0); buffShield.textContent = `SHIELD ${S.shieldT.toFixed(1)}s`; buffOver.hidden = !(S.overT > 0); buffOver.textContent = `OVERCHARGE ${S.overT.toFixed(1)}s`; }
    document.body.classList.toggle('armed', running);
    drawOverlay();
  }

  function clearThreats(grace = 2) {
    for (const sh of shots) { sh.done = true; scene.remove(sh.m); }
    shots.length = 0;
    for (const e of enemies) { e.charge = -1; e.line.visible = false; e.fireT = Math.max(e.fireT, grace); }
  }
  function reset() {
    clearThreats();
    for (const e of enemies) { scene.remove(e.group); scene.remove(e.line); } enemies.length = 0;
    for (const w of waves) w.done = false;
    for (const it of items) { scene.remove(it.group); }
    items.length = 0; fixedItems.forEach(([k, s, lat]) => addItem(k, s, lat));
    ghostHp = 100;
  }

  return { setHand(aim, fire) { handAim = aim; handFire = fire; }, update, reset, damage, clearThreats, fireAtScreen, fireAuto, enemies, shots, items, waves,
    // test hook: shoot straight at a target object
    shootAt(obj) { const o = camera.position.clone(); cooldown = 0; shoot(o, obj.clone().sub(o).normalize()); } };
}
