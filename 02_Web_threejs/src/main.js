import * as THREE from 'three';
import { createStage, SCENES } from './stage.js';
import { loadBike, ZONES } from './bike.js';
import { PaintSystem } from './paint.js';
import { createDecalAtlas, DECALS, decalPreviewURL } from './decals.js';
import { LiveryStore } from './state.js';
import { HandTracker, SENSITIVITY, GESTURE_CN } from './hands.js';
import { PointerHub } from './pointer.js';
import { castContact } from './studio.js';
import { extractPalette, schemesFromPalette, schemesFromColor, colorName, hex as toHex } from './palette.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const SWATCHES = [[null, 'FACTORY'], ['#ece6da', 'IVORY'], ['#ff2e63', 'MAGENTA'], ['#12c2d6', 'CYAN'], ['#b8f000', 'LIME'],
  ['#b9bcc2', 'SILVER'], ['#2b2b30', 'GRAPHITE'], ['#c9a072', 'DUNE'], ['#ff6a2b', 'SCARF']];
const INKS = [['#ff2e63', 'MAGENTA'], ['#12c2d6', 'CYAN'], ['#b8f000', 'LIME'], ['#ece6da', 'IVORY'], ['#1c1c20', 'NIGHT'], ['#ff6a2b', 'SCARF'], [null, 'SOLVENT']];
const PRESETS = [
  { name: 'FACTORY RESET', cn: '恢复原厂（清除喷涂贴花）', z: [[null], [null], [null], [null], [null]] },
  { name: 'IVORY / MAGENTA', cn: '象牙洋红', z: [['#ece6da', 'satin'], ['#ece6da', 'satin'], ['#1c1c20', 'metal'], ['#ff2e63', 'satin'], ['#ff2e63']] },
  { name: 'STEALTH', cn: '暗夜', z: [['#2b2b30', 'matte'], ['#2b2b30', 'matte'], ['#1c1c20', 'matte'], ['#3a3a40', 'metal'], ['#12c2d6']] },
  { name: 'DUNE', cn: '沙丘', z: [['#c9a072', 'matte'], ['#c9a072', 'matte'], ['#6b4a2e', 'satin'], ['#2b2b30', 'satin'], ['#2b2b30']] },
  { name: 'DARK RIVER', cn: '暗河', z: [['#1f4a52', 'satin'], ['#1f4a52', 'satin'], ['#12c2d6', 'metal'], ['#12c2d6', 'metal'], ['#f2c14e']] },
  { name: 'BEACON', cn: '信标', z: [['#f2c14e', 'metal'], ['#f2c14e', 'metal'], ['#1c1c20', 'satin'], ['#ece6da', 'satin'], ['#1c1c20']] },
];
const SCENE_SWATCH = {
  studio: 'linear-gradient(160deg,#ffffff,#e6e6e2)', river: 'linear-gradient(160deg,#2b2850,#0b0d14 70%,#1d6f69)',
  desert: 'linear-gradient(160deg,#9a8aa8,#d9b48c 60%,#c9a072)', pipe: 'linear-gradient(160deg,#2b2338,#9a4426)',
  breach: 'linear-gradient(160deg,#dfe9ff,#7f8aa0 60%,#5d5f66)', city: 'linear-gradient(160deg,#2c3656,#e3a77f)',
  beacon: 'linear-gradient(160deg,#0c1022,#1f2648 60%,#12c2d6)',
};
const VIEW_OF_ZONE = ['left', 'right', 'top', 'rims', 'trim'];
const HINTS = {
  select: ['Pinch a surface to select / Fist to rotate', '捏合车身选择部件，握拳拖动旋转'],
  paint: ['Pinch to spray / Release to stop', '捏合喷漆，松开停止；握拳拖动旋转'],
  decal: ['Pinch to place / Drag a decal to move / Two hands to scale', '捏合放置贴花，捏住拖动；双手捏合缩放旋转'],
  finish: ['Pinch a preset to repaint the whole bike', '捏合方案卡片，一键换整车配色'],
  loadout: ['Pinch a route to change the stage', '选择路线，切换场景背景'],
  lab: ['Load an image or hold an object up to the camera', '上传图片或举起物品，自动生成配色方案'],
};
const MAX_DECALS = 16;
const nameOf = (hex, list) => (list.find(([h]) => h === hex) || [hex, hex ? 'CUSTOM' : 'FACTORY'])[1];

// ------------------------------------------------------------ boot
const canvas = $('#stage');
const loadBar = $('#load-bar'), loadNote = $('#load-note');
if (location.protocol === 'file:') {
  loadNote.textContent = '请不要直接双击 index.html。运行 start.bat，然后在浏览器里打开它给出的 localhost 地址。';
  throw new Error('served from file://');
}
await Promise.all(['italic 800 64px "Barlow Condensed"', 'italic 700 20px "Barlow Condensed"', '600 14px "Barlow Condensed"'].map((f) => document.fonts.load(f).catch(() => {})));

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
const stage = createStage(renderer);
const { scene, camera, orbit } = stage;

let bike;
try { bike = await loadBike('./assets/v01_web.glb', (p) => { loadBar.style.width = `${Math.round(p * 100)}%`; }); }
catch (e) { console.error(e); loadNote.textContent = '模型载入失败：请确认 assets/v01_web.glb 存在，并通过 start.bat 启动。'; throw e; }
bike.root.position.y = 0.0;
scene.add(bike.root);
bike.root.updateMatrixWorld(true);
castContact(bike.root);

const paint = new PaintSystem(renderer, { paintMeshes: bike.paintMeshes, maskMeshes: bike.shellMeshes, root: bike.root, atlas: createDecalAtlas() });
bike.setOverlay(paint.texture);
const store = new LiveryStore();

const selLine = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([0, 1, 2, 3].map(() => new THREE.Vector3())),
  new THREE.LineBasicMaterial({ color: '#12c2d6', depthTest: false, transparent: true }));
selLine.renderOrder = 10; selLine.visible = false; bike.root.add(selLine);

// ------------------------------------------------------------ state
const ui = {
  tab: 'paint', tool: 'paint', zone: 0,
  ink: '#ff2e63', erase: false, size: 0.09, nozzle: 'spray', lock: true,
  decalKind: 6, decalSize: 0.22, decalAngle: 0, decal: -1,
  drag: null, two: null, decalsDirty: false, grab: null,
};

const toastEl = $('#toast'); let toastT = 0;
function toast(m) { toastEl.textContent = m; toastEl.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('on'), 1800); }

function applyAll(kind) {
  const L = store.current;
  if (kind === 'all' || kind === 'base') bike.applyLivery(L);
  if (kind === 'all' || kind === 'strokes') paint.rebuildPaint(L.strokes);
  if (kind === 'all' || kind === 'decals') paint.rebuildDecals(L.decals);
  if (ui.decal >= L.decals.length) ui.decal = -1;
  updateDecalFrame(); sync();
}
store.on((k) => applyAll(k));

function updateDecalFrame() {
  const d = store.current.decals[ui.decal];
  if (!d || ui.tool !== 'decal' || ui.tab !== 'paint') { selLine.visible = false; return; }
  const f = PaintSystem.decalFrame(d), h = d.size / 2;
  const c = new THREE.Vector3().fromArray(d.p).addScaledVector(f.n, 0.006);
  selLine.geometry.setFromPoints([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => c.clone().addScaledVector(f.u, a * h).addScaledVector(f.v, b * h)));
  selLine.visible = true;
}

// ------------------------------------------------------------ picking
const ndc = new THREE.Vector2();
function pickAt(x, y) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
  return bike.pick(camera, ndc);
}
function decalAt(p) {
  let best = -1, bd = Infinity;
  store.current.decals.forEach((d, i) => {
    const diff = p.clone().sub(new THREE.Vector3().fromArray(d.p)), n = new THREE.Vector3().fromArray(d.n);
    const along = diff.dot(n), planar = diff.addScaledVector(n, -along).length();
    if (Math.abs(along) < 0.08 && planar < d.size * 0.55 && planar < bd) { best = i; bd = planar; }
  });
  return best;
}
const ring = $('#brush-ring');
function showRing(hit) {
  if (!hit || !hit.paintable || ui.tool !== 'paint' || ui.tab !== 'paint') { ring.classList.remove('on'); return; }
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  const a = hit.worldPoint.clone().project(camera), b = hit.worldPoint.clone().addScaledVector(right, (ui.erase ? ui.size * 1.35 : ui.size) / 2).project(camera);
  const r = canvas.getBoundingClientRect();
  const sx = (a.x + 1) / 2 * r.width, sy = (1 - a.y) / 2 * r.height, rad = Math.max(5, Math.abs(b.x - a.x) / 2 * r.width);
  ring.style.width = ring.style.height = `${rad * 2}px`;
  ring.style.transform = `translate(${sx - rad}px, ${sy - rad}px)`;
  ring.classList.toggle('erase', ui.erase); ring.classList.add('on');
}

// ------------------------------------------------------------ surfaces
let flashT = -1;
function selectZone(i, focus = true) {
  ui.zone = i;
  bike.setHover(-1); bike.setSelected(i); flashT = performance.now();
  if (focus) orbit.setView(VIEW_OF_ZONE[i]);
  sync();
}

// ------------------------------------------------------------ stage controller (mouse + hand)
const stageCtl = {
  down(x, y, { orbitOnly } = {}) {
    const hit = orbitOnly || ui.tab !== 'paint' ? null : pickAt(x, y);
    if (hit && (ui.tool === 'select' || ui.tool === 'finish' || ui.tool === 'lab')) { selectZone(hit.zone); ui.drag = { kind: 'none' }; return; }
    if (hit?.paintable && ui.tool === 'paint') {
      const zone = ui.lock && ui.zone < 3 ? ui.zone : -1;
      if (zone >= 0 && hit.zone !== zone) { toast('笔刷锁定在当前部件：先在 SELECT 里换部件，或关闭 LOCK'); ui.drag = { kind: 'orbit', x, y }; return; }
      paint.beginStroke({ color: ui.erase ? '#000000' : ui.ink, size: ui.erase ? ui.size * 1.35 : ui.size, opacity: 1, hardness: ui.erase || ui.nozzle === 'marker' ? 1 : 0, erase: ui.erase, zone });
      paint.addPoint(hit.p, hit.n);
      ui.drag = { kind: 'stroke' }; showRing(hit); return;
    }
    if (hit?.paintable && ui.tool === 'decal') {
      const before = store.snapshot();
      let idx = decalAt(hit.p);
      if (idx < 0) {
        if (store.current.decals.length >= MAX_DECALS) { toast(`最多 ${MAX_DECALS} 个贴花`); ui.drag = { kind: 'orbit', x, y }; return; }
        store.current.decals.push({ kind: ui.decalKind, color: ui.ink, size: ui.decalSize, angle: ui.decalAngle,
          p: hit.p.toArray().map((v) => +v.toFixed(4)), n: hit.n.toArray().map((v) => +v.toFixed(3)), s: hit.facing });
        idx = store.current.decals.length - 1; ui.decalsDirty = true;
        ui.drag = { kind: 'decal', idx, before, moved: true };
      } else ui.drag = { kind: 'decal', idx, before, moved: false };
      ui.decal = idx; syncDecal(); updateDecalFrame(); return;
    }
    ui.drag = { kind: 'orbit', x, y };
  },
  move(x, y) {
    const d = ui.drag; if (!d) return;
    if (d.kind === 'orbit') { orbit.rotate(x - d.x, y - d.y); d.x = x; d.y = y; return; }
    if (d.kind === 'none') return;
    const hit = pickAt(x, y);
    if (d.kind === 'stroke') {
      if (hit?.paintable) paint.addPoint(hit.p, hit.n); else if (paint.stroke) paint.stroke.last = null;
      showRing(hit);
    } else if (d.kind === 'decal' && hit?.paintable) {
      const k = store.current.decals[d.idx];
      k.p = hit.p.toArray().map((v) => +v.toFixed(4)); k.n = hit.n.toArray().map((v) => +v.toFixed(3)); k.s = hit.facing;
      d.moved = true; ui.decalsDirty = true;
    }
  },
  up() {
    const d = ui.drag; ui.drag = null; if (!d) return;
    if (d.kind === 'stroke') { const st = paint.endStroke(); if (st) store.change('stroke-added', (L) => L.strokes.push(st)); }
    else if (d.kind === 'decal' && d.moved) { store.checkpoint(d.before); store.persist(); sync(); }
  },
  cancel() {
    const d = ui.drag; ui.drag = null;
    if (d?.kind === 'stroke') paint.cancelStroke();
    if (d?.kind === 'decal' && d.moved) { store.current = JSON.parse(d.before); applyAll('decals'); }
    ring.classList.remove('on');
  },
  hover(x, y) {
    const hit = ui.tab === 'paint' ? pickAt(x, y) : null;
    bike.setHover(hit && (ui.tool === 'select' || ui.tool === 'finish' || ui.tool === 'lab') ? hit.zone : -1);
    showRing(hit);
  },
  leave() { ring.classList.remove('on'); bike.setHover(-1); },
  zoom(f) { orbit.zoom(f); },
  grabStart(x, y) { if (ui.drag) stageCtl.cancel(); ui.grab = { x, y }; },
  grab(x, y) { if (!ui.grab) return; orbit.rotate((x - ui.grab.x) * 1.4, (y - ui.grab.y) * 1.4); ui.grab = { x, y }; },
  grabEnd() { ui.grab = null; },
  twoHandStart() {
    if (ui.drag?.kind === 'stroke') stageCtl.up();
    const sel = store.current.decals[ui.decal];
    ui.two = sel && ui.tool === 'decal' ? { before: ui.drag?.before ?? store.snapshot(), changed: false } : { zoom: true };
    if (ui.drag?.kind === 'decal') ui.drag.moved = false;
  },
  twoHand(scale, da) {
    const sel = store.current.decals[ui.decal];
    if (ui.two && !ui.two.zoom && sel) {
      sel.size = THREE.MathUtils.clamp(sel.size * scale, 0.06, 0.45);
      sel.angle = Math.atan2(Math.sin(sel.angle - da), Math.cos(sel.angle - da));
      ui.two.changed = true; ui.decalsDirty = true; syncDecal();
    } else orbit.zoom(1 / scale);
  },
  twoHandEnd() { if (ui.two?.changed) { store.checkpoint(ui.two.before); store.persist(); sync(); } ui.two = null; },
};

// ------------------------------------------------------------ build UI
const pressed = (sel, fn) => $$(sel).forEach((b) => b.setAttribute('aria-pressed', String(!!fn(b))));
function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
function canSVG(color) {
  if (!color) return `<svg viewBox="0 0 92 56"><rect x="14" y="18" width="60" height="22" rx="4" fill="#d9d9d6" stroke="#444" stroke-width="1"/><path d="M74 23h6v12h-6z" fill="#888"/><text x="44" y="33" font-size="10" text-anchor="middle" font-family="Barlow Condensed" font-weight="700" fill="#444">CLEAR</text></svg>`;
  return `<svg viewBox="0 0 92 56"><defs><linearGradient id="g${color.slice(1)}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".7"/><stop offset=".35" stop-color="${color}"/><stop offset="1" stop-color="#000" stop-opacity=".35"/></linearGradient></defs>
    <rect x="10" y="16" width="58" height="24" rx="5" fill="${color}"/><rect x="10" y="16" width="58" height="24" rx="5" fill="url(#g${color.slice(1)})"/>
    <rect x="66" y="18" width="8" height="20" rx="2" fill="#c8c8c8" stroke="#666" stroke-width=".8"/><rect x="74" y="23" width="6" height="10" fill="#555"/><rect x="80" y="26" width="3" height="4" fill="#222"/>
    <rect x="6" y="18" width="6" height="20" rx="2" fill="#bbb" stroke="#666" stroke-width=".8"/><rect x="18" y="20" width="40" height="3" rx="1.5" fill="#fff" opacity=".55"/></svg>`;
}

SWATCHES.forEach(([hex, name]) => {
  const b = el('button', 'swatch' + (hex ? '' : ' factory')); b.dataset.color = hex || ''; b.title = name; b.setAttribute('aria-label', name);
  if (hex) b.style.background = hex; $('#base-swatches').append(b);
});
INKS.forEach(([hex, name]) => {
  const b = el('button', 'can', canSVG(hex) + `<span>${name}</span>`); b.dataset.ink = hex || ''; b.setAttribute('aria-label', name); $('#cans').append(b);
});
ZONES.forEach((z, i) => {
  const b = el('button', 'zone-card', `<em>0${i + 1}</em><b>${z.name}</b><small>${z.sub} / ${z.cn}</small>`); b.dataset.zone = i; $('#kit-select').append(b);
});
$('#kit-select').append(Object.assign(el('button', 'zone-card', '<em>◱</em><b>FULL VIEW</b><small>整车视角</small>'), { id: 'full-view' }));
PRESETS.forEach((p, i) => {
  const chips = p.z.slice(0, 5).map(([c]) => `<i style="background:${c || 'linear-gradient(135deg,#6d9190 50%,#c1560e 50%)'}"></i>`).join('');
  const b = el('button', 'preset', `<span class="chips">${chips}</span><b>${p.name}</b><small>${p.cn}</small>`); b.dataset.preset = i; $('#kit-finish').append(b);
});
SCENES.forEach((s) => {
  const b = el('button', 'route', `<em>${s.no}</em><b>${s.name}</b><small>${s.cn}</small>`); b.dataset.scene = s.id; b.style.background = SCENE_SWATCH[s.id]; $('#kit-route').append(b);
});
DECALS.forEach((d, i) => {
  const b = el('button', 'decal-tile', `<img alt="" src="${decalPreviewURL(i)}"><span>${d.name}</span>`); b.dataset.kind = i; $('#decal-tiles').append(b);
});

function syncDecal() {
  const d = store.current.decals[ui.decal];
  const size = d ? d.size : ui.decalSize, angle = d ? d.angle : ui.decalAngle, kind = d ? d.kind : ui.decalKind;
  $('#decal-size').value = Math.round(size * 100); $('#decal-size-out').textContent = `${Math.round(size * 100)} cm`;
  const deg = Math.round(THREE.MathUtils.radToDeg(angle) / 5) * 5; $('#decal-angle').value = deg; $('#decal-angle-out').textContent = `${deg}°`;
  pressed('.decal-tile', (b) => +b.dataset.kind === kind);
  $('#decal-delete').disabled = !d;
  $('#decal-clear').disabled = !store.current.decals.length;
  $('#clear-spray').disabled = !store.current.strokes.length;
}

function sync() {
  const L = store.current, z = ZONES[ui.zone], zs = L.zones[ui.zone];
  $('#zone-name').textContent = z.name; $('#zone-sub').textContent = z.sub; $('#zone-cn').textContent = z.cn;
  $('#zone-no').textContent = `0${ui.zone + 1}`;
  $('#zone-state').textContent = ui.tool === 'paint' ? 'PAINTING' : ui.tool === 'decal' ? 'DECALS' : 'EDITING';
  const base = zs.color ? nameOf(zs.color, SWATCHES) : 'FACTORY';
  $('#color-name').textContent = ui.tool === 'paint' ? `${base} / ${ui.erase ? 'SOLVENT' : nameOf(ui.ink, INKS)}` : base;
  pressed('#base-swatches .swatch', (b) => (b.dataset.color || null) === zs.color);
  pressed('[data-finish]', (b) => b.dataset.finish === zs.finish);
  $$('[data-finish]').forEach((b) => { b.disabled = ui.zone === 4; });
  pressed('[data-tool]', (b) => b.dataset.tool === ui.tool);
  pressed('.zone-card[data-zone]', (b) => +b.dataset.zone === ui.zone);
  pressed('.can', (b) => (ui.erase ? b.dataset.ink === '' : b.dataset.ink === ui.ink));
  pressed('[data-size]', (b) => +b.dataset.size === ui.size);
  pressed('[data-nozzle]', (b) => b.dataset.nozzle === ui.nozzle);
  $('#lock').setAttribute('aria-pressed', String(ui.lock));
  pressed('.route', (b) => b.dataset.scene === stage.current);
  $('#undo').disabled = !store.undoStack.length; $('#redo').disabled = !store.redoStack.length;
  const kit = ui.tab === 'loadout' ? 'route' : ui.tool;
  $$('.kit').forEach((k) => k.classList.toggle('on', k.dataset.kit === kit));
  $('#kit-label').textContent = { select: 'SURFACES', paint: 'PAINT KIT', decal: 'DECAL KIT', finish: 'PRESETS', lab: 'COLOR LAB', route: 'ROUTE' }[kit];
  const h = HINTS[ui.tab === 'loadout' ? 'loadout' : ui.tool]; $('#hint').textContent = h[0]; $('#hint-cn').textContent = h[1];
  $('#stage-name').textContent = (SCENES.find((s) => s.id === stage.current) || SCENES[0]).name;
  const rust = typeof L.rust === 'number' ? L.rust : 0.35;
  if (!rustDragging) $('#rust').value = Math.round(rust * 100);
  pressed('[data-rust]', (b) => Math.abs(+b.dataset.rust - rust) < 0.02);
  syncDecal();
  if (store.saveError) toast('本机存储已满，涂装暂时无法保存');
}

function setTab(tab) {
  if (tab === 'test') {
    store.persist(); stopPick();
    const f = $('#fade'); f.style.transition = 'opacity .55s ease'; f.style.background = '#f4f4f1'; f.classList.add('on');
    orbit.setView('full');
    setTimeout(() => { location.href = './race.html'; }, 600);
    return;
  }
  ui.tab = tab;
  pressed('[data-tab]', () => false);
  $$('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
  $('.tools').hidden = tab !== 'paint'; $('#side-paint').hidden = tab !== 'paint'; $('#side-loadout').hidden = tab !== 'loadout';
  if (tab === 'loadout') orbit.setView('full');
  ring.classList.remove('on'); updateDecalFrame(); sync(); layout();
}
function setTool(tool) { ui.tool = tool; if (tool === 'finish' || tool === 'select' || tool === 'lab') bike.setHover(-1); updateDecalFrame(); sync(); }

let fading = false;
function setScene(id) {
  if (fading || id === stage.current) return;
  fading = true; const f = $('#fade');
  f.style.background = id === 'studio' ? '#fff' : '#0c0c10'; f.classList.add('on');
  setTimeout(() => { stage.setScene(id); sync(); f.classList.remove('on'); fading = false; }, 260);
}

// events
$$('[data-tab]').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
$$('[data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
$('#kit-select').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'full-view') { orbit.setView('full'); return; }
  selectZone(+b.dataset.zone);
});
$('#base-swatches').addEventListener('click', (e) => {
  const b = e.target.closest('.swatch'); if (!b) return;
  store.change('base', (L) => { L.zones[ui.zone].color = b.dataset.color || null; });
});
$$('[data-finish]').forEach((b) => b.addEventListener('click', () => store.change('base', (L) => { L.zones[ui.zone].finish = b.dataset.finish; })));
$('#apply-all').addEventListener('click', () => {
  const src = store.current.zones[Math.min(ui.zone, 3)];
  store.change('base', (L) => { for (let i = 0; i < 3; i++) L.zones[i] = { ...src }; });
  toast('已应用到整车车壳，可撤销');
});
$('#cans').addEventListener('click', (e) => {
  const b = e.target.closest('.can'); if (!b) return;
  ui.erase = b.dataset.ink === ''; if (!ui.erase) ui.ink = b.dataset.ink;
  const sel = store.current.decals[ui.decal];
  if (!ui.erase && ui.tool === 'decal' && sel) store.change('decals', () => { sel.color = ui.ink; });
  sync();
});
$$('[data-size]').forEach((b) => b.addEventListener('click', () => { ui.size = +b.dataset.size; sync(); }));
$$('[data-nozzle]').forEach((b) => b.addEventListener('click', () => { ui.nozzle = b.dataset.nozzle; sync(); }));
$('#lock').addEventListener('click', () => { ui.lock = !ui.lock; toast(ui.lock ? '笔刷只喷在当前选中的部件上' : '笔刷可以喷到整车'); sync(); });
$('#kit-finish').addEventListener('click', (e) => {
  const b = e.target.closest('.preset'); if (!b) return;
  const p = PRESETS[+b.dataset.preset];
  const wipe = +b.dataset.preset === 0;
  store.change(wipe ? 'all' : 'base', (L) => { p.z.forEach(([c, f], i) => { L.zones[i] = { color: c ?? null, finish: f || 'satin' }; }); if (wipe) { L.strokes = []; L.decals = []; L.rust = 0.35; } });
  if (wipe) { ui.decal = -1; toast('已恢复原厂：车漆、喷涂、贴花全部清除，可撤销'); return; }
  toast(`已换成 ${p.cn} 方案，可撤销`);
});
$('#kit-route').addEventListener('click', (e) => { const b = e.target.closest('.route'); if (b) setScene(b.dataset.scene); });
$('#decal-tiles').addEventListener('click', (e) => {
  const b = e.target.closest('.decal-tile'); if (!b) return;
  ui.decalKind = +b.dataset.kind;
  const sel = store.current.decals[ui.decal];
  if (sel) store.change('decals', () => { sel.kind = ui.decalKind; });
  syncDecal();
});
function liveRange(input, onInput) {
  let open = false;
  input.addEventListener('input', () => { if (!open) { open = true; if (ui.decal >= 0) store.checkpoint(); } onInput(+input.value); });
  input.addEventListener('change', () => { open = false; store.persist(); sync(); });
}
liveRange($('#decal-size'), (v) => { ui.decalSize = v / 100; const s = store.current.decals[ui.decal]; if (s) { s.size = v / 100; ui.decalsDirty = true; } $('#decal-size-out').textContent = `${v} cm`; });
liveRange($('#decal-angle'), (v) => { ui.decalAngle = THREE.MathUtils.degToRad(v); const s = store.current.decals[ui.decal]; if (s) { s.angle = ui.decalAngle; ui.decalsDirty = true; } $('#decal-angle-out').textContent = `${v}°`; });
function deleteDecal() { if (ui.decal < 0) return; const i = ui.decal; ui.decal = -1; store.change('decals', (L) => { L.decals.splice(i, 1); }); toast('贴花已删除，可撤销'); }
$('#decal-delete').addEventListener('click', deleteDecal);
$('#decal-clear').addEventListener('click', () => { if (!store.current.decals.length) return; ui.decal = -1; store.change('decals', (L) => { L.decals = []; }); toast('贴花已全部清空，可撤销'); });
$('#clear-spray').addEventListener('click', () => { if (!store.current.strokes.length) return; store.change('strokes', (L) => { L.strokes = []; }); toast('喷涂已全部清空，可撤销'); });
$('#undo').addEventListener('click', () => { if (store.undo()) toast('已撤销'); });
$('#redo').addEventListener('click', () => { if (store.redo()) toast('已重做'); });
$('#apply').addEventListener('click', () => {
  store.persist();
  const f = $('#fade'); f.style.background = '#ff2e63'; f.classList.add('on'); setTimeout(() => f.classList.remove('on'), 140);
  toast('涂装已应用并保存，进入路线时会使用这一套');
});
$('#test-back').addEventListener('click', () => { $('#test').hidden = true; });

// ------------------------------------------------------------ weathering (rust)
let rustDragging = false;
function setRust(v, record = true) { store.change('base', (L) => { L.rust = Math.round(v * 100) / 100; }, { record }); }
$$('[data-rust]').forEach((b) => b.addEventListener('click', () => {
  const v = +b.dataset.rust; setRust(v);
  toast(v < 0.1 ? '锈迹已去除，可撤销' : v > 0.5 ? '已添加锈迹，可用滑条调节程度' : '已恢复原厂锈迹');
}));
{
  const r = $('#rust');
  r.addEventListener('input', () => { if (!rustDragging) { rustDragging = true; store.checkpoint(); } store.current.rust = r.value / 100; bike.applyLivery(store.current); });
  r.addEventListener('change', () => { rustDragging = false; store.persist(); sync(); });
}

// ------------------------------------------------------------ colour lab: image + held object
const lab = { schemes: [], src: null };
function renderSchemes(list, host, source) {
  host.innerHTML = '';
  list.forEach((sc, i) => {
    const chips = sc.z.map((z) => `<i style="background:${z.color}"></i>`).join('');
    const b = el('button', 'preset', `<span class="chips">${chips}</span><b>${sc.name}</b><small>${sc.cn} / ${source}</small>`);
    b.addEventListener('click', () => applyScheme(sc, source));
    host.append(b);
  });
}
function applyScheme(sc, source) {
  store.change('base', (L) => { sc.z.forEach((z, i) => { L.zones[i] = { color: z.color, finish: z.finish }; }); });
  toast(`已应用 ${source}${sc.cn}方案，可撤销`);
}
function showPalette(pal) {
  $('#lab-chips').innerHTML = pal.slice(0, 6).map((c) => `<i style="background:${c.hex}" title="${c.hex}" data-w="${Math.round(c.w * 100)}"></i>`).join('') || '<span class="lab-empty">没有取到颜色</span>';
}
function fromImage(img) {
  const c = document.createElement('canvas'), k = Math.min(1, 220 / Math.max(img.width, img.height));
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, c.width, c.height);
  const pal = extractPalette(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { k: 7 });
  const th = $('#lab-thumb'), tg = th.getContext('2d'), s = Math.max(th.width / img.width, th.height / img.height);
  tg.clearRect(0, 0, th.width, th.height); tg.drawImage(img, (th.width - img.width * s) / 2, (th.height - img.height * s) / 2, img.width * s, img.height * s);
  showPalette(pal);
  lab.schemes = schemesFromPalette(pal); renderSchemes(lab.schemes, $('#lab-schemes'), '图片');
  if (ui.tool !== 'lab') setTool('lab');
  toast('已从图片提取配色，点方案卡片应用到车上');
}
function loadImageFile(file) {
  if (!file || !file.type.startsWith('image/')) { toast('请选择图片文件'); return; }
  const url = URL.createObjectURL(file), img = new Image();
  img.onload = () => { fromImage(img); URL.revokeObjectURL(url); };
  img.onerror = () => toast('图片无法读取');
  img.src = url;
}
$('#lab-image').addEventListener('click', () => $('#lab-file').click());
$('#lab-file').addEventListener('change', (e) => { loadImageFile(e.target.files[0]); e.target.value = ''; });
{ // drag an image anywhere onto the garage
  const dz = $('#dropzone'); let depth = 0;
  addEventListener('dragenter', (e) => { if ([...e.dataTransfer.types].includes('Files')) { depth++; dz.hidden = false; } });
  addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) dz.hidden = true; });
  addEventListener('dragover', (e) => e.preventDefault());
  addEventListener('drop', (e) => { e.preventDefault(); depth = 0; dz.hidden = true; loadImageFile(e.dataTransfer.files[0]); });
  addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/')); if (f) loadImageFile(f); });
}

// held object: sample the circle in the middle of the camera frame
const pick = { on: false, own: null, locked: false, rgb: null, t: 0, schemes: [] };
const pickVideo = $('#pick-video'), pickCanvas = $('#pick-canvas'), pg = pickCanvas.getContext('2d', { willReadFrequently: true });
const sampler = document.createElement('canvas'); sampler.width = 96; sampler.height = 72;
const sg = sampler.getContext('2d', { willReadFrequently: true });
async function startPick() {
  $('#pickwin').hidden = false; $('#camwin').hidden = true; pick.on = true; pick.locked = false; $('#pick-lock').setAttribute('aria-pressed', 'false');
  pressed('#lab-camera', () => true);
  try {
    if (tracker.stream) pickVideo.srcObject = tracker.stream;
    else { pick.own = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false }); pickVideo.srcObject = pick.own; }
    await pickVideo.play();
    $('#pick-status').textContent = '把物品举到圆圈里，颜色会自动识别；满意后点 LOCK 锁定，再点方案应用。';
  } catch (e) { $('#pick-status').textContent = '无法打开摄像头：请在浏览器地址栏允许摄像头权限。'; }
}
function stopPick() {
  if (!pick.on) return;
  pick.on = false; $('#pickwin').hidden = true; pressed('#lab-camera', () => false);
  pick.own?.getTracks().forEach((t) => t.stop()); pick.own = null;
  if (pickVideo.srcObject && !tracker.stream) pickVideo.srcObject = null;
}
function tickPick(dt) {
  if (!pick.on || pickVideo.readyState < 2) return;
  const W = pickCanvas.width, H = pickCanvas.height, vw = pickVideo.videoWidth, vh = pickVideo.videoHeight;
  const s = Math.max(W / vw, H / vh);
  pg.save(); pg.translate(W, 0); pg.scale(-1, 1); pg.drawImage(pickVideo, (W - vw * s) / 2, (H - vh * s) / 2, vw * s, vh * s); pg.restore();
  pick.t += dt; if (pick.locked || pick.t < 0.2) return; pick.t = 0;
  sg.drawImage(pickCanvas, 0, 0, sampler.width, sampler.height);
  const cx = sampler.width / 2, cy = sampler.height / 2, R = sampler.height * 0.15;
  const pal = extractPalette(sg.getImageData(0, 0, sampler.width, sampler.height).data, sampler.width, sampler.height,
    { k: 3, step: 1, weightAt: (x, y) => { const d = Math.hypot(x - cx, y - cy) / R; return d > 1 ? 0 : 1 - d * d * 0.7; } });
  if (!pal.length) return;
  const top = pal[0].rgb;
  pick.rgb = pick.rgb ? pick.rgb.map((v, i) => Math.round(v + (top[i] - v) * 0.5)) : top;    // settle over a few samples
  const hx = toHex(pick.rgb);
  $('#pick-sw').style.background = hx; $('#pick-name').textContent = colorName(pick.rgb); $('#pick-hex').textContent = hx.toUpperCase();
  pick.schemes = schemesFromColor(pick.rgb); renderSchemes(pick.schemes, $('#pick-schemes'), '物品');
}
$('#lab-camera').addEventListener('click', () => { if (pick.on) stopPick(); else startPick(); });
$('#pick-close').addEventListener('click', stopPick);
$('#pick-lock').addEventListener('click', () => {
  pick.locked = !pick.locked; $('#pick-lock').setAttribute('aria-pressed', String(pick.locked));
  $('#pick-lock').textContent = pick.locked ? 'UNLOCK 解锁' : 'LOCK 锁定';
  if (pick.locked && pick.rgb) {      // copy the object colour into the lab bar too
    const c = { hex: toHex(pick.rgb), rgb: pick.rgb, w: 1 }; showPalette([c]);
    const th = $('#lab-thumb'); th.getContext('2d').drawImage(pickCanvas, pickCanvas.width * 0.3, pickCanvas.height * 0.2, pickCanvas.width * 0.4, pickCanvas.height * 0.6, 0, 0, th.width, th.height);
    renderSchemes(pick.schemes, $('#lab-schemes'), '物品');
  }
});
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? store.redo() : store.undo(); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); store.redo(); }
  else if (e.key === 'Escape') { ui.decal = -1; updateDecalFrame(); syncDecal(); $('#camwin').hidden = true; stopPick(); }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && ui.tool === 'decal') deleteDecal();
});

// ------------------------------------------------------------ hand input + camera window
const camwin = $('#camwin'), camCanvas = $('#cam-canvas'), camStatus = $('#cam-status'), camToggle = $('#cam-toggle'), devSel = $('#cam-device');
const tracker = new HandTracker({
  video: $('#cam-video'),
  async onStatus(s, d) {
    $('#hand-dot').dataset.s = s;
    $('#hand-state').textContent = { off: 'OFF', loading: '...', searching: 'NO HAND', tracking: 'ON', denied: 'BLOCKED', error: 'ERROR' }[s] || s;
    camStatus.textContent = d || '';
    camToggle.textContent = ['off', 'denied', 'error'].includes(s) ? 'START' : 'STOP';
    if (s === 'searching') {
      const cams = await tracker.listCameras();
      devSel.innerHTML = cams.map((c, i) => `<option value="${c.deviceId}">${c.label || `摄像头 ${i + 1}`}</option>`).join('') || '<option value="">默认摄像头</option>';
      devSel.value = tracker.deviceId;
    }
  },
});
tracker.onStatus('off', '手势未开启。点 START 打开摄像头。');
$('#hand-btn').addEventListener('click', () => { camwin.hidden = !camwin.hidden; });
$('#camwin-close').addEventListener('click', () => { camwin.hidden = true; });
camToggle.addEventListener('click', () => { if (['off', 'denied', 'error'].includes(tracker.status)) tracker.start(devSel.value || undefined); else tracker.stop(); });
devSel.addEventListener('change', () => tracker.start(devSel.value));
$$('[data-sens]').forEach((b) => b.addEventListener('click', () => { tracker.sensitivity = SENSITIVITY[b.dataset.sens]; pressed('[data-sens]', (x) => x === b); }));
pressed('[data-sens]', (b) => b.dataset.sens === 'mid');
$('#pinch-th').addEventListener('input', (e) => { tracker.threshold.on = e.target.value / 100; tracker.threshold.off = tracker.threshold.on + 0.12; });

function updateReadout() {
  const p = tracker.primary, raw = tracker.raw[tracker.primaryIndex];
  $('#r-gesture').textContent = raw ? `${GESTURE_CN[raw.gesture] || raw.gesture} ${(raw.score * 100) | 0}%` : '—';
  $('#r-state').textContent = !p.present ? '—' : p.fist ? 'GRAB 旋转' : p.pinch ? 'PINCH 捏合' : 'POINT 指向';
  const scale = 0.8;
  $('#r-pinch').style.width = p.present ? `${Math.min(1, p.ratio / scale) * 100}%` : '0%';
  $('#r-on').style.left = `${(tracker.threshold.on / scale) * 100}%`; $('#r-off').style.left = `${(tracker.threshold.off / scale) * 100}%`;
  $('#r-fps').textContent = tracker.stream ? `${tracker.fps.toFixed(0)} FPS / ${tracker.inferMs.toFixed(0)} ms` : '—';
}

const hub = new PointerHub({ canvas, cursor: $('#hand-cursor'), stage: stageCtl });

// ------------------------------------------------------------ layout + loop
function layout() {
  const w = innerWidth, h = innerHeight;
  const tools = $('.tools'), side = ui.tab === 'paint' ? $('#side-paint') : $('#side-loadout');
  stage.resize(w, h, {
    left: tools.hidden ? 0 : tools.getBoundingClientRect().right,
    right: w - side.getBoundingClientRect().left,
    top: $('.topbar').getBoundingClientRect().bottom,
    bottom: h - $('.kitbar').getBoundingClientRect().top,
  });
}
addEventListener('resize', layout);

setTab('paint'); setTool('paint'); applyAll('all'); layout();
$('#loading').hidden = true;

const timer = new THREE.Timer();
renderer.setAnimationLoop(() => {
  timer.update();
  const dt = Math.min(timer.getDelta(), 0.1), t = timer.getElapsed();
  if (tracker.tick(innerWidth, innerHeight)) { hub.updateHand(tracker.primary, tracker.secondary); }
  if (!camwin.hidden) { tracker.draw(camCanvas); updateReadout(); }
  tickPick(dt);
  if (ui.decalsDirty) { ui.decalsDirty = false; paint.rebuildDecals(store.current.decals); updateDecalFrame(); }
  if (flashT >= 0) {                       // three blinks over ~1.25 s, fading out
    const ft = (performance.now() - flashT) / 1000, FL = 1.25;
    bike.uniforms.uPulse.value = Math.abs(Math.sin(ft * Math.PI / 0.4)) * Math.max(0, 1 - ft / FL);
    if (ft >= FL) { flashT = -1; bike.setSelected(-1); }
  }
  stage.update(dt); paint.update(); stage.render();
});

window.__strata = { fromImage, lab, pick, store, paint, bike, stageCtl, ui, setTool, setTab, setScene, selectZone, camera, orbit, renderer, hub, stage, tracker };
