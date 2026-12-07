// One pointer model for mouse and hand. Mouse uses native UI events; the hand
// cursor synthesises them: pinch = press, release = click, pinch-drag on a
// slider = slide, fist = grab-rotate the bike, two pinching hands = scale.
const INTERACTIVE = 'button, input[type="range"], select, [data-press]';

export class PointerHub {
  constructor({ canvas, cursor, stage }) {
    this.canvas = canvas; this.cursor = cursor; this.stage = stage;
    this.hand = { present: false, x: 0, y: 0, pinch: false, capture: null, hover: null, grab: false };
    this.two = null; this.mouseDown = false;
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
      canvas.setPointerCapture(e.pointerId); this.mouseDown = true;
      this.stage.down(e.clientX, e.clientY, { orbitOnly: e.button === 2 });
    });
    canvas.addEventListener('pointermove', (e) => {
      if (this.mouseDown) this.stage.move(e.clientX, e.clientY); else this.stage.hover(e.clientX, e.clientY);
    });
    const up = (e) => { if (!this.mouseDown) return; this.mouseDown = false; this.stage.up(e.clientX, e.clientY); };
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerleave', () => { if (!this.mouseDown) this.stage.leave(); });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.stage.zoom(Math.exp(e.deltaY * 0.0012)); }, { passive: false });
  }

  uiAt(x, y) {
    const el = document.elementFromPoint(x, y);
    if (!el || el === this.canvas) return null;
    const hit = el.closest(INTERACTIVE);
    if (hit && !hit.disabled && hit.getAttribute('aria-disabled') !== 'true') return hit;
    return el.closest('.ui-block') ? 'block' : null;
  }

  setHover(el) {
    const h = this.hand; if (h.hover === el) return;
    h.hover?.classList?.remove('is-hand-hover'); h.hover = el; el?.classList?.add('is-hand-hover');
  }

  slide(input, x, phase) {
    const r = input.getBoundingClientRect();
    const t = Math.min(1, Math.max(0, (x - r.left) / r.width));
    const min = +input.min || 0, max = +input.max || 100, step = +input.step || 1;
    const v = Math.round((min + t * (max - min)) / step) * step;
    if (+input.value !== v) { input.value = v; input.dispatchEvent(new Event('input', { bubbles: true })); }
    if (phase === 'end') input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  updateHand(p, s) {
    const h = this.hand, cur = this.cursor;
    if (!p.present) {
      if (h.present) this.release(true);
      if (h.grab) { h.grab = false; this.stage.grabEnd(); }
      h.present = false; cur.className = 'is-lost'; this.setHover(null);
      return;
    }
    h.present = true;
    cur.classList.remove('is-lost');

    // fist: grab-rotate, cursor sits on the palm
    if (p.fist) {
      if (!h.grab) { this.release(true); h.grab = true; this.stage.grabStart(p.gx, p.gy); }
      else this.stage.grab(p.gx, p.gy);
      h.pinch = false; this.setHover(null);
      cur.className = 'is-grab'; cur.style.transform = `translate(${p.gx}px, ${p.gy}px)`;
      return;
    }
    if (h.grab) { h.grab = false; this.stage.grabEnd(); }

    const was = h.pinch;
    h.x = p.x; h.y = p.y; h.pinch = p.pinch;
    cur.style.transform = `translate(${h.x}px, ${h.y}px)`;
    cur.classList.remove('is-grab');
    cur.classList.toggle('is-pinch', h.pinch);

    if (h.pinch && s.present && s.pinch && h.capture?.kind === 'stage') {
      const dx = s.x - h.x, dy = s.y - h.y, dist = Math.hypot(dx, dy), ang = Math.atan2(dy, dx);
      if (this.two) {
        let da = ang - this.two.ang; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
        this.stage.twoHand(dist / this.two.dist, da);
      } else this.stage.twoHandStart();
      this.two = { dist: Math.max(dist, 1), ang }; cur.classList.add('is-two');
      return;
    }
    if (this.two) { this.two = null; cur.classList.remove('is-two'); this.stage.twoHandEnd(); }

    const target = h.capture ? null : this.uiAt(h.x, h.y);
    if (!h.capture) { this.setHover(target instanceof Element ? target : null); cur.classList.toggle('is-over-ui', !!target); }

    if (h.pinch && !was) {
      if (target instanceof Element) {
        h.capture = { kind: target.matches('input[type="range"]') ? 'slider' : 'ui', el: target };
        target.classList.add('is-hand-press');
        if (h.capture.kind === 'slider') this.slide(target, h.x, 'start');
      } else if (target === 'block') h.capture = { kind: 'none' };
      else { h.capture = { kind: 'stage' }; this.stage.down(h.x, h.y, {}); }
    } else if (h.pinch && h.capture) {
      if (h.capture.kind === 'slider') this.slide(h.capture.el, h.x, 'move');
      else if (h.capture.kind === 'stage') this.stage.move(h.x, h.y);
      else if (h.capture.kind === 'ui') h.capture.el.classList.toggle('is-hand-press', this.uiAt(h.x, h.y) === h.capture.el);
    } else if (!h.pinch && was) this.release(false);
    else if (!h.capture && !target) this.stage.hover(h.x, h.y);
    else if (target) this.stage.leave();
  }

  release(lost) {
    const h = this.hand, c = h.capture; h.capture = null;
    if (!c) return;
    if (c.kind === 'ui') { c.el.classList.remove('is-hand-press'); if (!lost && this.uiAt(h.x, h.y) === c.el) c.el.click(); }
    else if (c.kind === 'slider') { this.slide(c.el, h.x, 'end'); c.el.classList.remove('is-hand-press'); }
    else if (c.kind === 'stage') { if (lost) this.stage.cancel(); else this.stage.up(h.x, h.y); }
    if (this.two) { this.two = null; this.cursor.classList.remove('is-two'); this.stage.twoHandEnd(); }
  }
}
