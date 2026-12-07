import * as THREE from 'three';
import { Route, MapRoute, DESERT } from './route.js';
import { buildDesert } from './desert.js';
import { loadMapScene, buildMap, carveLane } from './map.js';
import { buildUnderDesert } from './realms/underdesert.js';
import { buildDesertReal } from './realms/desert_real.js';
import { buildRiverReal } from './realms/river_real.js';
import { buildCity } from './realms/city.js';
import { Rider, RaceInput } from './actors.js';
import { SpeedFX } from './fx.js';
import { BikeAudio } from './audio.js';
import { loadBike } from '../bike.js';
import { PaintSystem } from '../paint.js';
import { createDecalAtlas } from '../decals.js';
import { LiveryStore } from '../state.js';
import { HandTracker } from '../hands.js';
import { createStudio, castContact } from '../studio.js';
import { createCombat } from './combat.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const $ = (s) => document.querySelector(s);
const MODE = new URLSearchParams(location.search).get('map') === 'desert' ? 'desert' : 'full';

if (location.protocol === 'file:') { $('#load-note').textContent = '请运行 start.bat，通过 localhost 地址打开。'; throw new Error('file://'); }
await Promise.all(['italic 800 64px "Barlow Condensed"', 'italic 700 20px "Barlow Condensed"'].map((f) => document.fonts.load(f).catch(() => {})));

const canvas = $('#stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', logarithmicDepthBuffer: MODE === 'full' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
const INTRO = !new URLSearchParams(location.search).has('nointro');   // open in the white studio, START dissolves it into the world
const bar0 = $('#load-bar'), progress = (a, b) => (p) => {
  const v = `${Math.round((a + (b - a) * p) * 100)}%`; bar0.style.width = v; $('#intro-bar').style.width = v; $('#intro-pct').textContent = v;
};
const note = (t) => { $('#load-note').textContent = t; $('#intro-note').textContent = t; };

// ------------------------------------------------------------------ the bike first: it is what the studio shows while the world loads
note('正在载入 V01');
const bike = await loadBike('./assets/v01_web.glb', progress(0, 0.06));
const paint = new PaintSystem(renderer, { paintMeshes: bike.paintMeshes, maskMeshes: bike.shellMeshes, root: bike.root, atlas: createDecalAtlas() });
bike.setOverlay(paint.texture);
const livery = new LiveryStore().current;
bike.applyLivery(livery); paint.rebuildPaint(livery.strokes); paint.rebuildDecals(livery.decals); paint.update();
const wheels = ['FrontWheelPivot', 'RearWheelPivot'].map((n) => bike.root.getObjectByName(n)).filter(Boolean);
const rider = new Rider(bike.root);
castContact(bike.root);

const studio = INTRO ? createStudio(renderer) : null;
const STUDIO_LIFT = 0.07;          // the river surface at the start sits just above the route line
const SV = { yaw: -2.3, pitch: 0.16, dist: 7.6, ty: 0.55 };      // the garage's full view, so the hand-over from the garage is continuous
const _sp = new THREE.Vector3(), _st = new THREE.Vector3(), _chase = new THREE.Vector3(), _look = new THREE.Vector3(), _tgt = new THREE.Vector3();
function studioPose(t, group) {
  const yaw = SV.yaw + Math.sin(t * 0.13) * 0.25, pitch = SV.pitch + Math.sin(t * 0.09) * 0.03, cp = Math.cos(pitch), d = SV.dist - Math.min(1, t * 0.05) * 0.6;
  _st.set(0, SV.ty, 0); _sp.set(d * Math.sin(yaw) * cp, SV.ty + d * Math.sin(pitch), d * Math.cos(yaw) * cp);
  if (group) { group.updateMatrixWorld(); _st.applyMatrix4(group.matrixWorld); _sp.applyMatrix4(group.matrixWorld); }
  return [_sp, _st];
}
let introLoop = false, introT = 0, studioEnv = null;
const introRim = new THREE.DirectionalLight('#cfe9ee', 1.1); introRim.position.set(-3.5, 2.4, 5);
if (INTRO) {
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.setSize(innerWidth, innerHeight, false);
  const ss = new THREE.Scene(); ss.background = new THREE.Color('#f1f1ee');
  studioEnv = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  ss.environment = studioEnv; ss.environmentIntensity = 0.9;
  studio.setStudioFill(1.15); studio.group.add(introRim);
  ss.add(studio.group, bike.root); rider.attachScarf(ss);
  const sc = new THREE.PerspectiveCamera(28, innerWidth / innerHeight, 0.05, 200), vel0 = new THREE.Vector3(0, 0, -1.6), tm = new THREE.Timer();
  $('#loading').hidden = true; $('#intro').hidden = false; document.body.classList.add('studio-phase');
  addEventListener('resize', () => { if (introLoop) renderer.setSize(innerWidth, innerHeight, false); });
  introLoop = true;
  renderer.setAnimationLoop(() => {
    tm.update(); const dt = Math.min(tm.getDelta(), 0.05); introT += dt;
    const [p, q] = studioPose(introT, null); sc.position.copy(p); sc.lookAt(q);
    if (sc.aspect !== innerWidth / innerHeight) { sc.aspect = innerWidth / innerHeight; sc.updateProjectionMatrix(); }
    bike.syncRoot(); rider.update(dt, vel0); studio.update(dt, ss);
    renderer.render(ss, sc);
  });
}

// ------------------------------------------------------------------ level
// A level is the route plus the things placed along it, in metres of progress.
let route, env, L; const realms = []; let desert = null;
if (MODE === 'full') {
  note('正在载入四境全程地图');
  const data = await (await fetch('./assets/strata_route.json')).json();
  route = new MapRoute(data);
  const mapRoot = await loadMapScene('./assets/strata_map.glb', progress(0.06, 0.8));
  env = buildMap(renderer, route, mapRoot);
  note('正在载入写实沙漠（烘焙光照与扫描资产）');
  desert = await buildDesertReal(env.scene, route, renderer, progress(0.8, 0.97));
  realms.push(desert);
  note('正在载入暗河（玄武岩洞穴与烘焙光照）');
  const river = await buildRiverReal(env.scene, route, renderer, progress(0.97, 0.99));
  realms.push(river);
  const city = buildCity(env.scene, route, renderer);
  realms.push(city);
  river.hideInReflection([desert.group, city.group]);
  const ev = data.events, at = (k) => ev.filter((e) => e.kind === k);
  L = {
    key: 'strata.best.full', start: 22,
    finish: at('finish')[0].s, stop: at('stop')[0].s,
    checkpoints: at('checkpoint').map((e) => e.s).filter((s) => s > 10),
    beams: [...at('practice_beam').map((e) => ({ s: e.s, practice: true })), ...at('leap_beam').map((e) => ({ s: e.s }))].sort((a, b) => a.s - b.s),
    tips: at('tutorial').map((e) => ({ s: e.s, text: e.label })),
    jump: route.jump, boost: route.boost, assist: route.assist,
    sections: data.sections.filter((x) => !/BREACH/.test(x.name)),
    target: (s) => route.sectionAt(s).target_speed,
    title: 'STRATA / 四境全程',
  };
} else {
  route = new Route(DESERT);
  env = buildDesert(renderer, route);
  L = {
    key: 'strata.best.desert', start: 30, finish: DESERT.finish, stop: DESERT.finish + 25,
    checkpoints: DESERT.checkpoints, beams: [{ s: DESERT.beam }], tips: [],
    sections: [{ name: '02 沙漠 DESERT', s: 0, s_end: DESERT.finish }], target: () => 27, title: '02 / UNDER DESERT / 地下沙漠',
  };
}
const { scene, camera } = env;
const fx = new SpeedFX(scene, camera, env.composer);
const sfx = new BikeAudio();
for (const ev of ['keydown', 'pointerdown']) addEventListener(ev, () => sfx.unlock());

// --- the player's own bike (loaded above) moves into the world
scene.add(bike.root); bike.root.updateMatrixWorld(true);
rider.attachScarf(scene); rider.started = false;

const tracker = new HandTracker({ video: $('#cam-video'), onStatus: (s) => { $('#in-dot').dataset.s = s; } });
const input = new RaceInput(tracker);

// --- progress bar marks
const bar = $('#bar2'), span = L.finish - L.start, pct = (s) => `${(THREE.MathUtils.clamp((s - L.start) / span, 0, 1)) * 100}%`;
const narrow = [];
{ let a = null; for (let s = L.start; s <= L.finish; s += 2) { const f = route.edgeAt(s) === 'fall'; if (f && a == null) a = s; if (!f && a != null) { narrow.push([a, s]); a = null; } } if (a != null) narrow.push([a, L.finish]); }
narrow.forEach(([a, b]) => bar.insertAdjacentHTML('beforeend', `<em class="spine" style="left:${pct(a)};width:calc(${pct(b)} - ${pct(a)})"></em>`));
L.checkpoints.forEach((c) => bar.insertAdjacentHTML('beforeend', `<em style="left:${pct(c)}"></em>`));
L.beams.forEach((b) => bar.insertAdjacentHTML('beforeend', `<em class="beam${b.practice ? ' practice' : ''}" style="left:${pct(b.s)}"></em>`));
$('#r-sub').textContent = L.title;

// --- state
const S = {};
let combat = null;
function reset() {
  Object.assign(S, { state: 'count', count: 3.2, s: L.start, lat: 0, alt: 0, vy: 0, speed: 0, grounded: true, time: 0, penalty: 0,
    cp: -1, cpS: L.start, hits: 0, falls: 0, leaps: 0, leapTotal: 0, beamDone: new Set(), lastLeap: -99, lean: 0, drift: 0,
    tipDone: new Set(), sec: null, crash: null, jumping: false, assistUsed: false, assistT: 0, scrape: 0,
    hp: 100, kills: 0, dodges: 0, shotDown: 0, dmgTaken: 0, wrecks: 0, shieldT: 0, overT: 0 });
  combat?.reset();
  rider.leapT = -1;
  $('#result').hidden = true; $('#pause').hidden = true;
}
reset();
if (INTRO) { S.state = 'studio'; S.alt = STUDIO_LIFT; }

const toastEl = $('#toast'); let toastT = 0;
function toast(m, ms = 1600) { toastEl.textContent = m; toastEl.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('on'), ms); }
const fb = $('#feedback'); let fbT = 0;
function feedback(big, small, color = '#fff') {
  fb.innerHTML = `${big}<small>${small}</small>`; fb.style.color = color; fb.classList.add('on');
  clearTimeout(fbT); fbT = setTimeout(() => fb.classList.remove('on'), 1300);
}
function flash(color) { const f = $('#fade'); f.style.background = color; f.style.opacity = '.35'; setTimeout(() => { f.style.opacity = ''; }, 120); }
combat = createCombat({ scene, camera, renderer, route, S, L, fx, sfx, rider, bike, feedback, toast, flash, onWreck: () => wreck() });
const fmt = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;

function respawn(kind = 'fall') {
  S.s = S.cpS; S.lat = 0; S.alt = 0; S.vy = 0; S.grounded = true; S.speed = 12; S.penalty += 3; S.jumping = false; S.assistT = 0;
  if (kind === 'fall') { S.falls++; combat?.damage(10, 'fall'); }
  combat?.clearThreats(2.5);
  if (L.assist && S.cpS < L.assist.s_end) S.assistUsed = false;
  for (const b of L.beams) if (b.s > S.cpS) S.beamDone.delete(b.s);
  rider.leapT = -1; rider.crashT = 0; rider.duck = 0; S.crash = null; camInit = false;
  if (kind === 'fall') feedback('RECOVER', '回到检查点，罚时 3 秒');
}
// hull at zero: back to the last checkpoint with a heavier penalty and a patched-up bike
function wreck() {
  S.wrecks++; S.penalty += 2; respawn('wreck'); S.hp = 70;
  feedback('WRECKED', '车体损毁：回到检查点，罚时 5 秒，修复到 70', '#ff2e63'); sfx.fall();
}

function finish() {
  S.state = 'outro';
  toast('FINISH / 信标终点', 2200);
}
function showResult() {
  S.state = 'done';
  const total = S.time + S.penalty, best = +localStorage.getItem(L.key) || 0;
  if (!best || total < best) localStorage.setItem(L.key, String(total));
  $('#r-time').textContent = fmt(total);
  $('#r-leap').textContent = `${S.leaps} / ${S.leapTotal}`;
  $('#r-hit').textContent = S.hits; $('#r-fall').textContent = S.falls; $('#r-pen').textContent = `+${S.penalty}s`;
  $('#r-kill').textContent = `${S.kills}  /  击落子弹 ${S.shotDown}`; $('#r-hull').textContent = `${Math.round(S.hp)}  /  受到伤害 ${S.dmgTaken}  /  躲避 ${S.dodges}`;
  $('#r-best').textContent = fmt(Math.min(total, best || total));
  $('#result').hidden = false;
}

const inRange = (s, r) => r && s >= r.s && s < r.s_end;
const BEAM_FACE = 0.5, BEAM_TOP = 2.3;   // beam front face before its centre line; top of the beam above the road

function step(dt, cmd) {
  const prev = S.s, w = route.widthAt(S.s), edge = route.edgeAt(S.s);
  const outro = S.state === 'outro';
  let target = outro ? 0 : L.target(S.s);
  if (S.crash) {
    S.crash.t -= dt;
    const under = S.s < S.crash.beam + 2.5;
    rider.duck += ((S.crash.t < 0.25 && under ? 1 : 0) - rider.duck) * Math.min(1, dt * 8);
    if (S.crash.t > 0) target = 0; else if (under) target = Math.min(target, 7); else if (rider.duck < 0.05) S.crash = null;
  }
  if (cmd.brake && !outro) target = Math.min(target, Math.max(8, target * 0.5));
  else if (cmd.throttle && !outro) target *= 1.18;
  if (edge === 'soft' && Math.abs(S.lat) > w / 2) target = Math.min(target, 13);
  if (cmd.handsLost > 0.3 && cmd.source === 'hands') target = Math.min(target, 10);
  if (inRange(S.s, L.boost)) target = 34;
  const up = inRange(S.s, L.boost) ? 16 : 9;
  S.speed += THREE.MathUtils.clamp(target - S.speed, -(outro ? 9 : 16) * dt, up * dt);
  if (S.scrape > 0) S.speed *= 1 - 0.9 * dt;

  S.drift = S.grounded && !S.jumping ? THREE.MathUtils.clamp(route.curvatureAt(S.s) * S.speed * S.speed * 0.22 * (edge === 'fall' ? 0.55 : 1), -2.8, 2.8) : 0;
  if (S.assistT > 0) { S.assistT -= dt; S.lat *= 1 - Math.min(1, dt * 2.5); }
  else S.lat += (cmd.steer * 6.2 + S.drift) * dt;
  S.s += S.speed * dt;

  // edges
  S.scrape = 0;
  if (edge === 'soft') S.lat = THREE.MathUtils.clamp(S.lat, -(w / 2 + 7), w / 2 + 7);
  if (edge === 'wall') {
    const lim = w / 2 - 0.8;
    if (Math.abs(S.lat) > lim) { S.lat = Math.sign(S.lat) * lim; S.scrape = 1; }
  }
  if (edge === 'fall' && S.grounded && Math.abs(S.lat) > w / 2 - 0.3) {
    if (L.assist && inRange(S.s, L.assist) && !S.assistUsed) {
      S.assistUsed = true; S.assistT = 1.1; S.lat = Math.sign(S.lat) * (w / 2 - 1.0);
      feedback('EDGE', '边缘辅助回正：再出界就会掉落', '#ffb36b');
    } else { S.grounded = false; S.vy = 0; sfx.fall(); feedback('FALL', edge === 'fall' && S.s > 1100 ? '从管道顶部滑落' : '从脊椎边缘掉落', '#ff2e63'); }
  }

  // breach jump: preset arc over the gap, landing assist pulls to the lane centre
  if (L.jump && !S.jumping && S.grounded && prev < L.jump.s && S.s >= L.jump.s) {
    if (S.speed >= 18) { S.jumping = true; sfx.whoosh(); feedback('JUMP', '冲出破口', '#ffffff'); }
    else { S.grounded = false; S.vy = 0; feedback('SHORT', '速度不足，没能飞过断口', '#ff2e63'); }
  }
  if (S.jumping) {
    const u = THREE.MathUtils.clamp((S.s - L.jump.s) / (L.jump.s_end - L.jump.s), 0, 1);
    S.alt = 4 * 3.2 * u * (1 - u); S.lat *= 1 - Math.min(1, dt * 3);
    if (u >= 1) { S.jumping = false; S.alt = 0; flash('#ffffff'); sfx.land(1.4); { const lp = route.worldAt(S.s, S.lat); fx.burst(lp, 'road', 40, 1.2); fx.burst(lp, 'spark', 50, 1.2); } feedback('LANDED', '落地，进入城市', '#ffffff'); }
  }

  if (!S.grounded) { S.vy -= 18 * dt; S.alt += S.vy * dt; if (S.alt < -9) respawn(); }

  if (cmd.leap && S.grounded && !S.jumping && rider.leap()) { S.lastLeap = S.time; sfx.leap(); }

  L.checkpoints.forEach((c, i) => {
    if (i > S.cp && prev < c && S.s >= c) { S.cp = i; S.cpS = c; sfx.checkpoint(); toast(`CHECKPOINT ${i + 1} / ${L.checkpoints.length}`); }
  });
  for (const t of L.tips) if (!S.tipDone.has(t.s) && prev < t.s && S.s >= t.s) { S.tipDone.add(t.s); toast(t.text, 3200); }
  // beams are judged where the rider's head meets the beam's front face (0.5 m before its centre line)
  for (const b of L.beams) {
    const face = b.s - BEAM_FACE;
    if (S.beamDone.has(b.s) || !(prev < face && S.s >= face)) continue;
    S.beamDone.add(b.s);
    if (!b.practice) S.leapTotal++;
    if (rider.airborne && rider.clearance > BEAM_TOP) { if (!b.practice) S.leaps++; feedback('CLEAR', b.practice ? '练习成功：就是这个时机' : '离车越障成功', '#ffffff'); continue; }
    const since = S.time - S.lastLeap;
    const why = rider.airborne ? ['LATE', '离车太晚'] : since < rider.leapDur + 1.5 ? ['EARLY', '离车太早，已经落回座位'] : ['MISSED', S.lastLeap < 0 && input.hand.active ? '没有识别到离车动作' : '没有离车'];
    // the beam is solid: the bike stops with the rider against it, rider is thrown back, then ducks under
    S.s = face; S.speed = 0; S.crash = { t: 1.0, beam: b.s }; rider.leapT = -1; rider.crashT = 1.1;
    fx.burst(route.worldAt(face, S.lat, 1.7), 'spark', b.practice ? 30 : 70, 1.5); fx.burst(route.worldAt(face, S.lat, 1.7), 'road', 20, 1);
    sfx.hit(); flash(b.practice ? '#3fd2ff' : '#ff2e63');
    if (b.practice) { feedback(why[0], `${why[1]}。练习梁不扣分，下一道是真的`, '#7fe3ff'); continue; }
    S.hits++;
    feedback(why[0], `${why[1]}，撞上低梁`, '#ff2e63');
    combat?.damage(12, 'beam');
  }
  const sec = L.sections.find((x) => S.s >= x.s && S.s < x.s_end);
  if (sec && sec !== S.sec) { S.sec = sec; $('#sec-name').innerHTML = sec.name.replace(/^(\d+)\s*(\S+)\s*(.*)$/, '<span>$1</span> / $3 <em class="cn">$2</em>'); if (S.time > 1) toast(sec.name, 2000); }
  if (!outro && S.s >= L.finish) finish();
  if (outro && (S.speed < 0.6 || S.s >= L.stop - 1)) { S.speed = 0; showResult(); }
}

// --- pose, camera, HUD
const camPos = new THREE.Vector3(), look = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), Zax = new THREE.Vector3(0, 0, 1);
const prevPos = new THREE.Vector3(), vel = new THREE.Vector3(), _breeze = new THREE.Vector3();
let camInit = false; const cam = { lat: 0, h: 1.65 };
function surfaceAt(s) {
  if (!S.grounded || S.jumping) return null;
  if (MODE === 'desert') return route.onSpine(s) ? 'bone' : 'sand';
  if (s < 288) return 'water';
  if (s < 1174) return route.onSpine(s) ? 'bone' : 'sand';
  if (s < route.jump.s) return 'pipe';
  return 'road';
}
function pose(dt, cmd) {
  const f = route.frameAt(S.s);
  const pos = f.p.clone().addScaledVector(f.right, S.lat).addScaledVector(Y, S.alt);
  S.lean += ((-(cmd.steer * 0.32) - S.drift * 0.05) - S.lean) * Math.min(1, dt * 8);
  bike.root.position.copy(pos);
  bike.root.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f.right, f.up, f.t.clone().negate()))
    .multiply(new THREE.Quaternion().setFromAxisAngle(Zax, S.lean));
  if (!S.grounded) bike.root.rotateX(-Math.min(0.6, -S.vy * 0.04));
  if (S.jumping) { const u = (S.s - L.jump.s) / (L.jump.s_end - L.jump.s); bike.root.rotateX(0.22 * (1 - 2 * u)); }
  bike.syncRoot();
  for (const wl of wheels) wl.rotation.x -= S.speed * dt / 0.33;
  vel.subVectors(pos, prevPos).divideScalar(Math.max(dt, 1e-4)); prevPos.copy(pos);
  rider.update(dt, vel.lengthSq() < 1 ? _breeze.copy(f.t).multiplyScalar(1.6) : vel);
  const surface = surfaceAt(S.s);
  const wheelPos = wheels[1] ? wheels[1].getWorldPosition(new THREE.Vector3()) : pos;
  wheelPos.y = f.p.y + S.alt + 0.05;
  if (surface === 'sand' && S.speed > 6) env.emitSpray(wheelPos, f.t, S.speed, dt);
  fx.update(dt, { wheel: wheelPos, t: f.t, right: f.right, speed: S.speed, surface, scrape: S.scrape > 0, scrapeSide: Math.sign(S.lat) || 1, boost: inRange(S.s, L.boost) || (cmd.throttle && S.state === 'run') });
  sfx.update(dt, { speed: S.speed, throttle: S.state === 'run' ? (cmd.throttle ? 1 : cmd.brake ? 0 : 0.55) : 0, surface, scrape: S.scrape > 0, running: S.state === 'run' || S.state === 'outro' });

  // camera rides the route a fixed distance behind (no world-space lag at speed);
  // only its sideways offset and height are smoothed. It lifts over leap beams.
  const back = 4.1 + S.speed * 0.025, camS = Math.max(0, S.s - back);
  let bump = 0;
  for (const b of L.beams) bump = Math.max(bump, 1 - THREE.MathUtils.smoothstep(Math.abs(camS - b.s), 1.5, 8));
  const tgtLat = S.lat * 0.75, tgtH = 1.65 + Math.max(0, S.alt) * 0.55 + bump * 1.3 + (!S.grounded ? 1.2 : 0);
  if (!camInit) { cam.lat = tgtLat; cam.h = tgtH; camInit = true; }
  cam.lat += (tgtLat - cam.lat) * (1 - Math.exp(-dt * 6));
  cam.h += (tgtH - cam.h) * (1 - Math.exp(-dt * (bump > 0 ? 10 : 5)));
  const cf = route.frameAt(camS);
  camPos.copy(cf.p).addScaledVector(cf.right, cam.lat).addScaledVector(Y, cam.h);
  if (!S.grounded) camPos.y = Math.max(camPos.y, f.p.y + 2);
  camera.position.copy(camPos);
  look.copy(pos).addScaledVector(f.t, 7).addScaledVector(Y, 1.05);
  camera.lookAt(look);
  const sh = fx.shake(dt, S.state === 'run' ? S.speed : 0, surface === 'sand' || surface === 'water' ? 1.6 : surface ? 1 : 0.4);
  camera.translateX(sh.x); camera.translateY(sh.y);
  camera.fov += ((56 + THREE.MathUtils.clamp((S.speed - 8) * 0.62, 0, 20) + (cmd.throttle ? 3 : 0)) - camera.fov) * Math.min(1, dt * 3); camera.updateProjectionMatrix();
  env.update(dt, pos, S.s);
  for (const r of realms) r.update(dt, S.s, camera, scene.fog);
  annotate();
  fx.blur.uniforms.uScan.value = env.scan || 0;
  renderer.getDrawingBufferSize(fx.blur.uniforms.uRes.value);
  if (window.__camOverride) { camera.position.copy(window.__camOverride.pos); camera.lookAt(window.__camOverride.look); }
}

// seconds after take-off during which the rider's shins are above the beam top
function leapWindow() {
  const need = (BEAM_TOP - 0.45) / 2.6;           // leapHeight = 4p(1-p)*2.6
  const disc = Math.sqrt(Math.max(0, 1 - need));    // p = (1 ± sqrt(1-need)) / 2
  return [(1 - disc) / 2 * rider.leapDur, (1 + disc) / 2 * rider.leapDur];
}
// capture annotations (scan-style labels with dashed leaders) for realm landmarks
const annotSvg = document.getElementById('annot');
const annotPool = [];
const _pv = new THREE.Vector3();
function annotate() {
  if (!annotSvg) return;
  let n = 0;
  const W = innerWidth, H = innerHeight;
  for (const r of realms) {
    if (!r.group?.visible || !r.anchors) continue;
    for (const a of r.anchors) {
      const d = a.pos.distanceTo(camera.position); if (d > (a.box ? 140 : 170) || d < 6) continue;
      _pv.copy(a.pos).project(camera); if (_pv.z > 1 || Math.abs(_pv.x) > 1.1 || Math.abs(_pv.y) > 1.1) continue;
      const x = (_pv.x * 0.5 + 0.5) * W, y = (-_pv.y * 0.5 + 0.5) * H, side = _pv.x > 0 ? 1 : -1;
      const lx = x + side * 70, ly = y - 46, op = Math.min(1, (170 - d) / 50) * 0.85;
      let g = annotPool[n];
      if (!g) {
        g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        g.innerHTML = '<line stroke-dasharray="4 4"/><rect width="6" height="6"/><text class="t1"/><text class="t2"/>';
        annotSvg.appendChild(g); annotPool.push(g);
      }
      const [ln, rc, t1, t2] = g.children;
      g.style.display = ''; g.style.opacity = op;
      if (a.box) {     // capture box: rectangle sized to the object, crosshair, blue coordinates
        const f = H / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)), r = a.r * f / d;
        g.classList.add('box'); ln.setAttribute('x1', x - 5); ln.setAttribute('y1', y); ln.setAttribute('x2', x + 5); ln.setAttribute('y2', y);
        rc.setAttribute('x', x - r); rc.setAttribute('y', y - r * 1.2); rc.setAttribute('width', r * 2); rc.setAttribute('height', r * 2.4);
        t1.setAttribute('x', x + r + 4); t1.setAttribute('y', y - r * 1.2 + 10); t1.setAttribute('text-anchor', 'start'); t1.textContent = a.label;
        t2.setAttribute('x', x + 4); t2.setAttribute('y', y - 4); t2.setAttribute('text-anchor', 'start'); t2.textContent = '+';
        n++; continue;
      }
      g.classList.remove('box'); rc.setAttribute('width', 6); rc.setAttribute('height', 6);
      ln.setAttribute('x1', x); ln.setAttribute('y1', y); ln.setAttribute('x2', lx); ln.setAttribute('y2', ly);
      rc.setAttribute('x', x - 3); rc.setAttribute('y', y - 3);
      const ta = side > 0 ? 'start' : 'end';
      t1.setAttribute('x', lx + side * 4); t1.setAttribute('y', ly - 4); t1.setAttribute('text-anchor', ta); t1.textContent = a.label;
      t2.setAttribute('x', lx + side * 4); t2.setAttribute('y', ly + 10); t2.setAttribute('text-anchor', ta); t2.textContent = `${a.sub}  d ${d.toFixed(1)}`;
      n++;
    }
  }
  for (let i = n; i < annotPool.length; i++) annotPool[i].style.display = 'none';
}
function hud(cmd) {
  $('#time').textContent = fmt(S.time + S.penalty);
  $('#speed').textContent = Math.round(S.speed * 3.6);
  $('#cp').textContent = `CHECKPOINT ${S.cp + 1} / ${L.checkpoints.length}${S.penalty ? `  +${S.penalty}s` : ''}`;
  $('#dist').textContent = `${Math.max(0, Math.round(Math.min(S.s, L.finish) - L.start))} / ${Math.round(span)} M`;
  $('#prog').style.width = pct(Math.min(S.s, L.finish));
  $('#in-src').textContent = !tracker.stream ? 'KEYBOARD' : `左手转向 ${cmd.leftHand ? '●' : '○'}  右手射击 ${cmd.rightHand ? '●' : '○'}`;
  // leap prompt with timing window for the next beam
  const b = L.beams.find((x) => !S.beamDone.has(x.s) && x.s - BEAM_FACE > S.s), d = b ? b.s - BEAM_FACE - S.s : 99, pr = $('#prompt');
  if (b && d < 50 && S.state === 'run') {
    const [p0, p1] = leapWindow(), lo = S.speed * p0, hi = S.speed * p1, inWin = d >= lo && d <= hi;
    pr.classList.add('on'); pr.classList.toggle('practice', !!b.practice);
    $('#prompt-b').textContent = inWin ? 'LEAP NOW' : b.practice ? 'PRACTICE' : 'LEAP';
    $('#prompt-s').textContent = b.practice ? '练习梁：青色区域内按空格或双手上抬，失败不扣分' : '低梁将至：按空格或双手上抬离车';
    $('#prompt-b').classList.toggle('go', inWin);
    $('#timing-win').style.left = `${(1 - hi / 50) * 100}%`; $('#timing-win').style.width = `${((hi - lo) / 50) * 100}%`;
    $('#timing-cur').style.left = `${(1 - d / 50) * 100}%`;
  } else pr.classList.remove('on');
}

// --- controls
function setPause(on) { if (S.state !== 'run' && S.state !== 'pause') return; S.state = on ? 'pause' : 'run'; $('#pause').hidden = !on; }
addEventListener('keydown', (e) => {
  if (e.code === 'Escape') setPause(S.state === 'run');
  if (e.code === 'KeyR' && S.state === 'run') respawn();
  if (e.code === 'KeyM') { sfx.setMuted(!sfx.muted); toast(sfx.muted ? '声音已关闭' : '声音已打开'); }
  if (e.code === 'KeyH') {
    if (tracker.stream) { tracker.stop(); toast('手势已关闭，改用键盘'); }
    else { tracker.start(); toast('正在打开摄像头：左手握把倾斜转向，右手手掌瞄准、拇指食指捏合射击', 4000); }
  }
});
$('#resume').addEventListener('click', () => setPause(false));
$('#p-restart').addEventListener('click', () => { reset(); camInit = false; });
$('#retry').addEventListener('click', () => { reset(); camInit = false; });
for (const id of ['#garage', '#p-garage']) $(id).addEventListener('click', () => { location.href = './index.html'; });

addEventListener('resize', () => env.resize(innerWidth, innerHeight));
env.resize(innerWidth, innerHeight);
pose(0.016, { steer: 0 });
if (INTRO) {
  // hand the studio over to the world: same framing, now standing on the start line
  renderer.setAnimationLoop(null); introLoop = false;
  const f0 = route.frameAt(L.start);
  studio.group.position.copy(f0.p).addScaledVector(f0.up, STUDIO_LIFT);      // the river surface sits ~0.2 m above the route line here
  studio.group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f0.right, f0.up, f0.t.clone().negate()));
  scene.add(studio.group); studio.setStudioFill(1.15); studio.setTransition(0);
  scene.environment = studioEnv; scene.environmentIntensity = 0.9;      // same reflections as the studio; fades out with it
  introCamera(0);
}
if (desert) env.scene.traverse((o) => { if (o.isMesh) (Array.isArray(o.material) ? o.material : [o.material]).forEach(desert.addPanoFog); });
// compile every shader up front (all realm layers visible once) so nothing stalls mid-ride
{ note('正在预编译着色器');
  const vis = realms.map((r) => r.group.visible); realms.forEach((r) => { r.group.visible = true; });
  try { await renderer.compileAsync(scene, camera); } catch (e) { renderer.compile(scene, camera); }
  env.render(); realms.forEach((r, i) => { r.group.visible = vis[i]; }); }
if (INTRO) introCamera(0);
env.render();
$('#loading').hidden = true;
if (INTRO) {
  $('#intro-lbl').textContent = 'READY'; progress(0, 1)(1); note('全程地图已就绪');
  $('#intro-go').hidden = false; $('#intro-hint').hidden = false;
} else toast('按任意键或点击画面开启引擎声，M 静音', 3500);

// --- studio intro: idle in the studio, then the hologram transition into the world
const WARP = +new URLSearchParams(location.search).get('warp') || 4.6;
let warpT = 0, gripT = 0, warpE = 0;
function introCamera(e, chaseFov = 56) {
  const [sp, st] = studioPose(introT, studio.group);
  _chase.copy(camera.position); _look.copy(look);
  camera.position.lerpVectors(sp, _chase, e);
  camera.lookAt(_tgt.lerpVectors(st, _look, e));
  camera.fov = THREE.MathUtils.lerp(28, chaseFov, e); camera.updateProjectionMatrix();
}
function beginWarp() {
  if (S.state !== 'studio') return;
  S.state = 'warp'; warpT = 0; sfx.unlock(); sfx.whoosh();
  $('#intro').classList.add('out');
}
function introStep(dt, cmd) {
  introT += dt;
  S.alt = STUDIO_LIFT * (1 - warpE);            // the bike stands on the studio floor, then settles onto the water
  pose(dt, { steer: 0 });                 // bike on the start line, chase camera, world lighting for this spot
  const envExp = renderer.toneMappingExposure, chaseFov = camera.fov;
  let e = 0, p = 0;
  if (S.state === 'warp') {
    warpT += dt; p = Math.min(1, warpT / WARP);
    studio.setTransition(p);
    const u = THREE.MathUtils.clamp((p - 0.2) / 0.78, 0, 1); e = u * u * u * (u * (u * 6 - 15) + 10);
    warpE = THREE.MathUtils.smoothstep(p, 0.55, 0.95);
    if (p > 0.8) document.body.classList.remove('studio-phase');
    if (p >= 1) {
      S.state = 'count'; S.alt = 0; env.key.castShadow = true; env.fill.intensity = 0.6; scene.environmentIntensity = 0; S.count = 3.2; scene.remove(studio.group); studio.group.visible = false;
      $('#intro').hidden = true; env.bloom.strength = 0.4; env.bloom.threshold = 0.86;
      toast('按任意键或点击画面开启引擎声，M 静音', 3000);
    }
  } else {
    gripT = cmd.leftHand && cmd.rightHand ? gripT + dt : 0;   // both hands in view for a second starts the run
    if (gripT > 1) beginWarp();
  }
  introCamera(e, chaseFov);
  renderer.toneMappingExposure = THREE.MathUtils.lerp(1.0, envExp, e);
  // keep the world's fog and its sun shadow off the studio until the walls are gone
  scene.fog.near = THREE.MathUtils.lerp(400, scene.fog.near, e); scene.fog.far = THREE.MathUtils.lerp(900, scene.fog.far, e);
  env.key.castShadow = e > 0.6;
  // the world's own lights come up as the studio lights go down
  const wl = THREE.MathUtils.smoothstep(warpT / WARP, 0.25, 0.85);
  env.hemi.intensity *= wl; env.key.intensity *= wl; env.fill.intensity = 0.6 * wl;
  introRim.intensity = 1.1 * (1 - wl); scene.environmentIntensity = 0.9 * (1 - wl);
  const holo = Math.sin(THREE.MathUtils.clamp((p - 0.3) / 0.55, 0, 1) * Math.PI);
  // bloom only above the white of the cove: the neon grid and the seams glow, the studio stays crisp
  env.bloom.threshold = THREE.MathUtils.lerp(1.3, 0.86, e); env.bloom.strength = 0.4 + holo * 0.35;
  fx.blur.uniforms.uScan.value = Math.max(fx.blur.uniforms.uScan.value * e, holo * 0.22);
  studio.update(dt, scene);
}
$('#intro-go').addEventListener('click', beginWarp);
addEventListener('keydown', (e) => { if (S.state === 'studio' && (e.code === 'Enter' || e.code === 'Space') && !$('#intro-go').hidden) beginWarp(); });

const timer = new THREE.Timer();
renderer.setAnimationLoop(() => {
  timer.update();
  const dt = Math.min(timer.getDelta(), 0.05);
  tracker.tick(innerWidth, innerHeight);
  const cmd = input.sample(dt);
  if (S.state === 'studio' || S.state === 'warp') { introStep(dt, cmd); hud(cmd); env.render(); return; }
  if (S.state === 'count') {
    combat.update(dt, false);
    S.count -= dt;
    const c = $('#count'), txt = S.count > 0.2 ? String(Math.ceil(S.count - 0.2)) : 'GO';
    if (c.textContent !== txt) { sfx.beep(txt === 'GO'); c.textContent = txt; }
    if (S.count <= 0.2) S.state = 'run';
  } else if (S.state === 'run' || S.state === 'outro') {
    if (S.state === 'run') S.time += dt;
    $('#help').classList.toggle('mini', S.time > 12);
    step(dt, S.state === 'run' ? cmd : { steer: 0 });
    combat.setHand(cmd.aim, cmd.fire);
    combat.update(dt, S.state === 'run');
    if (S.count > -0.6) { S.count -= dt; if (S.count <= -0.6) $('#count').textContent = ''; }
  }
  pose(dt, S.state === 'run' ? cmd : { steer: 0 });
  hud(cmd);
  env.render();
});

window.__race = { combat, beginWarp, studio, fx, sfx, S, L, route, rider, bike, camera, step, input, tracker, env, renderer, snap: () => { camInit = false; } };
