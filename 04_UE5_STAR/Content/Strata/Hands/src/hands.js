// Hand input built on MediaPipe Gesture Recognizer: one model gives 21 hand
// landmarks (for the cursor and pinch) and a gesture class (for the fist grab).
//   point  — cursor follows the thumb–index midpoint
//   pinch  — press / spray / drag
//   fist   — grab and rotate the bike
//   two pinching hands — zoom, or scale + rotate the selected decal
import { FilesetResolver, GestureRecognizer } from '../vendor/mediapipe/vision_bundle.mjs';

const WASM_PATH = new URL('../vendor/mediapipe/wasm', import.meta.url).href;
const LOCAL_MODEL = new URL('../vendor/mediapipe/gesture_recognizer.task', import.meta.url).href;
const REMOTE_MODEL = 'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task';
const LOST_AFTER = 0.25;

export const SENSITIVITY = { low: 0.74, mid: 0.6, high: 0.46 };
export const GESTURE_CN = {
  None: '无', Closed_Fist: '握拳', Open_Palm: '张开手掌', Pointing_Up: '食指向上',
  Thumb_Down: '拇指向下', Thumb_Up: '拇指向上', Victory: '剪刀手', ILoveYou: '我爱你',
};

class OneEuro {
  constructor(minCutoff = 1.4, beta = 0.012) { this.minCutoff = minCutoff; this.beta = beta; this.x = null; this.dx = 0; }
  static a(c, dt) { const t = 1 / (2 * Math.PI * c); return 1 / (1 + t / dt); }
  filter(x, dt) {
    if (this.x === null) { this.x = x; return x; }
    this.dx += OneEuro.a(1, dt) * ((x - this.x) / dt - this.dx);
    this.x += OneEuro.a(this.minCutoff + this.beta * Math.abs(this.dx), dt) * (x - this.x);
    return this.x;
  }
  reset() { this.x = null; this.dx = 0; }
}

class Hand {
  constructor() { this.f = [new OneEuro(), new OneEuro(), new OneEuro(), new OneEuro()]; this.reset(); }
  reset() {
    Object.assign(this, { present: false, pinch: false, fist: false, x: 0, y: 0, gx: 0, gy: 0, ratio: 1, gesture: 'None', score: 0, on: 0, off: 0, fOn: 0, fOff: 0, lastSeen: -1 });
    this.f.forEach((f) => f.reset());
  }
  update(h, dt, t, th) {
    this.present = true; this.lastSeen = t;
    this.x = this.f[0].filter(h.pt.x, dt); this.y = this.f[1].filter(h.pt.y, dt);
    this.gx = this.f[2].filter(h.palm.x, dt); this.gy = this.f[3].filter(h.palm.y, dt);
    this.ratio = h.ratio; this.gesture = h.gesture; this.score = h.score;
    // fist: needs three frames in a row, releases after three frames without
    const isFist = h.gesture === 'Closed_Fist' && h.score > 0.55;
    if (!this.fist) { this.fOn = isFist ? this.fOn + 1 : 0; if (this.fOn >= 3) { this.fist = true; this.fOff = 0; } }
    else { this.fOff = isFist ? 0 : this.fOff + 1; if (this.fOff >= 3) { this.fist = false; this.fOn = 0; } }
    // pinch: thumb–index distance / palm length, with hysteresis; never while fisted
    if (this.fist) { this.pinch = false; this.on = 0; return; }
    if (!this.pinch) { this.on = h.ratio < th.on ? this.on + 1 : 0; if (this.on >= 2) { this.pinch = true; this.off = 0; } }
    else { this.off = h.ratio > th.off ? this.off + 1 : 0; if (this.off >= 2) { this.pinch = false; this.on = 0; } }
  }
}

const BONES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];

export class HandTracker {
  constructor({ video, onStatus }) {
    this.video = video; this.onStatus = onStatus;
    this.status = 'off'; this.detail = '';
    this.recognizer = null; this.stream = null; this.deviceId = '';
    this.lastVideoTime = -1; this.lastTick = performance.now();
    this.sensitivity = SENSITIVITY.mid;
    this.threshold = { on: 0.3, off: 0.42 };
    this.primary = new Hand(); this.secondary = new Hand();
    this.raw = []; this.primaryIndex = -1;
    this.fps = 0; this.inferMs = 0; this._frames = 0; this._fpsT = performance.now();
  }

  setStatus(s, d = '') { this.status = s; this.detail = d; this.onStatus?.(s, d); }

  async listCameras() {
    try { return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput'); } catch { return []; }
  }

  async openCamera(deviceId = this.deviceId) {
    this.stream?.getTracks().forEach((t) => t.stop());
    const video = deviceId ? { deviceId: { exact: deviceId }, width: 640, height: 480 } : { width: 640, height: 480, facingMode: 'user' };
    this.stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
    this.deviceId = this.stream.getVideoTracks()[0]?.getSettings().deviceId || deviceId;
    this.video.srcObject = this.stream;
    await this.video.play();
  }

  async start(deviceId) {
    if (this.status === 'loading') return;
    if (!navigator.mediaDevices?.getUserMedia) { this.setStatus('error', '浏览器不支持摄像头，请用 Chrome 或 Edge 打开'); return; }
    this.setStatus('loading', '正在打开摄像头');
    try { await this.openCamera(deviceId); }
    catch (e) {
      this.setStatus(e.name === 'NotAllowedError' ? 'denied' : 'error',
        e.name === 'NotAllowedError' ? '摄像头权限被拒绝，可在地址栏左侧重新允许' : '无法打开这个摄像头，换一个试试');
      return;
    }
    if (!this.recognizer) {
      this.setStatus('loading', '正在载入手势模型');
      try {
        const fileset = await FilesetResolver.forVisionTasks(WASM_PATH);
        const local = await fetch(LOCAL_MODEL).then((r) => r.ok).catch(() => false);   // GET: the game's little file server answers GET only
        const opts = (delegate) => ({
          baseOptions: { modelAssetPath: local ? LOCAL_MODEL : REMOTE_MODEL, delegate },
          runningMode: 'VIDEO', numHands: 2,
          minHandDetectionConfidence: 0.6, minHandPresenceConfidence: 0.6, minTrackingConfidence: 0.5,
        });
        try { this.recognizer = await GestureRecognizer.createFromOptions(fileset, opts('GPU')); }
        catch { this.recognizer = await GestureRecognizer.createFromOptions(fileset, opts('CPU')); }
      } catch (e) {
        console.error(e);
        this.setStatus('error', '手势模型载入失败：第一次使用需要联网下载手势模型（约 8 MB），联网后刷新本页');
        return;
      }
    }
    this.setStatus('searching', '把手举到摄像头前');
  }

  stop() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null; this.video.srcObject = null;
    this.primary.reset(); this.secondary.reset(); this.raw = [];
    this.setStatus('off', '手势已关闭');
  }

  tick(W, H) {
    const now = performance.now();
    if (!this.recognizer || !this.stream || this.video.readyState < 2 || this.video.currentTime === this.lastVideoTime) return false;
    const dt = Math.max(1 / 120, (now - this.lastTick) / 1000);
    this.lastTick = now; this.lastVideoTime = this.video.currentTime;
    let res;
    const t0 = performance.now();
    try { res = this.recognizer.recognizeForVideo(this.video, now); } catch (e) { console.warn(e); return false; }
    this.inferMs = performance.now() - t0;
    this._frames++; if (now - this._fpsT > 1000) { this.fps = this._frames * 1000 / (now - this._fpsT); this._frames = 0; this._fpsT = now; }

    const vw = this.video.videoWidth || 640, vh = this.video.videoHeight || 480;
    const rw = this.sensitivity, rh = rw * (vw / vh) * (H / W);
    const x0 = 0.5 - rw / 2, y0 = 0.46 - rh / 2;
    const map = (nx, ny) => ({ x: Math.min(Math.max(((1 - nx - x0) / rw) * W, -20), W + 20), y: Math.min(Math.max(((ny - y0) / rh) * H, -20), H + 20) });
    const hands = (res.landmarks || []).map((lm, k) => {
      const P = (i) => ({ x: lm[i].x * vw, y: lm[i].y * vh });
      const palmLen = Math.hypot(P(9).x - P(0).x, P(9).y - P(0).y) || 1;
      const g = res.gestures?.[k]?.[0];
      return {
        lm, ratio: Math.hypot(P(4).x - P(8).x, P(4).y - P(8).y) / palmLen,
        pt: map((lm[4].x + lm[8].x) / 2, (lm[4].y + lm[8].y) / 2),
        palm: map((lm[0].x + lm[9].x) / 2, (lm[0].y + lm[9].y) / 2),
        gesture: g?.categoryName || 'None', score: g?.score || 0,
        side: res.handedness?.[k]?.[0]?.categoryName || '',
      };
    });
    this.raw = hands;

    let pi = -1;
    if (hands.length) {
      if (this.primary.present) {
        let best = Infinity;
        hands.forEach((h, k) => { const d = Math.hypot(h.pt.x - this.primary.x, h.pt.y - this.primary.y); if (d < best) { best = d; pi = k; } });
      } else pi = hands.reduce((b, h, k) => (h.pt.x > hands[b].pt.x ? k : b), 0);
    }
    this.primaryIndex = pi;
    const t = now / 1000;
    if (pi >= 0) this.primary.update(hands[pi], dt, t, this.threshold);
    const si = hands.findIndex((_, k) => k !== pi);
    if (si >= 0) this.secondary.update(hands[si], dt, t, this.threshold);
    for (const [h, seen] of [[this.primary, pi >= 0], [this.secondary, si >= 0]]) if (!seen && h.present && t - h.lastSeen > LOST_AFTER) h.reset();
    if (this.status === 'searching' || this.status === 'tracking') {
      const s = this.primary.present ? 'tracking' : 'searching';
      if (s !== this.status) this.setStatus(s, s === 'tracking' ? '识别中' : '把手举到摄像头前');
    }
    return true;
  }

  // Debug view for the camera window: mirrored video, skeletons, labels, mapped area.
  draw(canvas, accent = '#ff2e63', cyan = '#12c2d6') {
    const g = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
    g.save(); g.clearRect(0, 0, W, H);
    g.fillStyle = '#111'; g.fillRect(0, 0, W, H);
    if (this.stream && this.video.readyState >= 2) { g.translate(W, 0); g.scale(-1, 1); g.globalAlpha = 0.85; g.drawImage(this.video, 0, 0, W, H); g.globalAlpha = 1; g.setTransform(1, 0, 0, 1, 0, 0); }
    const rw = this.sensitivity, rh = rw * (4 / 3) * (innerHeight / innerWidth);
    g.strokeStyle = 'rgba(255,255,255,.55)'; g.setLineDash([6, 6]); g.lineWidth = 1;
    g.strokeRect((0.5 - rw / 2) * W, (0.46 - rh / 2) * H, rw * W, rh * H); g.setLineDash([]);
    this.raw.forEach((h, k) => {
      const isP = k === this.primaryIndex, st = isP ? this.primary : this.secondary;
      const col = st.fist ? '#b8f000' : st.pinch ? accent : isP ? cyan : 'rgba(255,255,255,.8)';
      const X = (p) => (1 - p.x) * W, Y = (p) => p.y * H;
      g.strokeStyle = col; g.lineWidth = 2.5; g.beginPath();
      for (const [a, b] of BONES) { g.moveTo(X(h.lm[a]), Y(h.lm[a])); g.lineTo(X(h.lm[b]), Y(h.lm[b])); }
      g.stroke();
      g.fillStyle = col; for (const p of h.lm) { g.beginPath(); g.arc(X(p), Y(p), 2.5, 0, 7); g.fill(); }
      const mx = (X(h.lm[4]) + X(h.lm[8])) / 2, my = (Y(h.lm[4]) + Y(h.lm[8])) / 2;
      g.beginPath(); g.arc(mx, my, 7, 0, 7); g.lineWidth = 2; g.stroke();
      const label = `${isP ? 'MAIN' : 'AUX'}  ${st.fist ? 'GRAB' : st.pinch ? 'PINCH' : 'POINT'}  ${GESTURE_CN[h.gesture] || h.gesture} ${(h.score * 100) | 0}%`;
      const lx = Math.min(X(h.lm[0]) - 60, W - 230), ly = Math.min(Y(h.lm[0]) + 24, H - 8);
      g.font = '600 13px "Barlow Condensed", sans-serif';
      g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(lx - 4, ly - 14, g.measureText(label).width + 8, 19);
      g.fillStyle = '#fff'; g.fillText(label, lx, ly);
    });
    g.restore();
  }
}
