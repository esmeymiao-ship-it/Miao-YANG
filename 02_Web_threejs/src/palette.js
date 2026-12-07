// Automatic colour schemes.
//   extractPalette(): dominant colours of an image (k-means in Lab space)
//   schemesFromPalette(): three liveries built from an image's palette
//   schemesFromColor(): three liveries built around one colour (a held object)
// A livery here is the five garage surfaces: [fairing L, fairing R, spine, rims, trim].

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const toLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

export function rgbToLab([r, g, b]) {
  const R = toLin(r / 255), G = toLin(g / 255), B = toLin(b / 255);
  let x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047, y = R * 0.2126 + G * 0.7152 + B * 0.0722, z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  x = f(x); y = f(y); z = f(z);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
export function labToRgb([L, a, b]) {
  let y = (L + 16) / 116, x = a / 500 + y, z = y - b / 200;
  const f = (t) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);
  x = f(x) * 0.95047; y = f(y); z = f(z) * 1.08883;
  const R = x * 3.2406 + y * -1.5372 + z * -0.4986, G = x * -0.9689 + y * 1.8758 + z * 0.0415, B = x * 0.0557 + y * -0.204 + z * 1.057;
  return [R, G, B].map((c) => Math.round(clamp(toSrgb(clamp(c))) * 255));
}
export function rgbToHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}
export function hslToRgb([h, s, l]) {
  h = ((h % 1) + 1) % 1; s = clamp(s); l = clamp(l);
  const k = (n) => (n + h * 12) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)].map((v) => Math.round(v * 255));
}
export const hex = (rgb) => '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('');
export const fromHex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const chroma = (lab) => Math.hypot(lab[1], lab[2]);

// --------------------------------------------------------------- k-means
function kmeans(pts, wts, k, iters = 12) {
  // k-means++ seeding, deterministic (largest-distance pick) so the same image gives the same palette
  const cent = [pts[0].slice()];
  while (cent.length < k) {
    let best = -1, bd = -1;
    for (let i = 0; i < pts.length; i += 3) { let d = Infinity; for (const c of cent) d = Math.min(d, dist(pts[i], c)); d *= wts[i]; if (d > bd) { bd = d; best = i; } }
    if (best < 0) break; cent.push(pts[best].slice());
  }
  const asg = new Int16Array(pts.length);
  for (let it = 0; it < iters; it++) {
    const sum = cent.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < pts.length; i++) {
      let bi = 0, bd = Infinity;
      for (let c = 0; c < cent.length; c++) { const d = dist(pts[i], cent[c]); if (d < bd) { bd = d; bi = c; } }
      asg[i] = bi; const s = sum[bi], w = wts[i]; s[0] += pts[i][0] * w; s[1] += pts[i][1] * w; s[2] += pts[i][2] * w; s[3] += w;
    }
    sum.forEach((s, c) => { if (s[3] > 0) cent[c] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
  }
  const weight = cent.map(() => 0); for (let i = 0; i < pts.length; i++) weight[asg[i]] += wts[i];
  const tot = weight.reduce((a, b) => a + b, 0) || 1;
  return cent.map((lab, i) => ({ lab, w: weight[i] / tot }));
}

// Dominant colours of RGBA pixels. `weightAt(x, y)` can favour a region (e.g. the centre of a camera frame).
export function extractPalette(data, w, h, { k = 6, weightAt = null, step = 0 } = {}) {
  const stride = step || Math.max(1, Math.floor(Math.sqrt((w * h) / 5000)));
  const pts = [], wts = [];
  for (let y = 0; y < h; y += stride) for (let x = 0; x < w; x += stride) {
    const i = (y * w + x) * 4; if (data[i + 3] < 128) continue;
    const wt = weightAt ? weightAt(x, y) : 1; if (wt <= 0) continue;
    const lab = rgbToLab([data[i], data[i + 1], data[i + 2]]);
    pts.push(lab); wts.push(wt * (1 + chroma(lab) / 60));     // a little extra pull for colourful pixels
  }
  if (!pts.length) return [];
  let cl = kmeans(pts, wts, Math.min(k, pts.length));
  // merge near-identical clusters
  cl.sort((a, b) => b.w - a.w);
  const out = [];
  for (const c of cl) { const m = out.find((o) => dist(o.lab, c.lab) < 9); if (m) m.w += c.w; else out.push({ ...c }); }
  return out.filter((c) => c.w > 0.015).map((c) => ({ hex: hex(labToRgb(c.lab)), rgb: labToRgb(c.lab), lab: c.lab, w: c.w }));
}

// --------------------------------------------------------------- liveries
const finishFor = (rgb, pref = 'satin') => {
  const [, s, l] = rgbToHsl(rgb);
  if (s < 0.14 && l > 0.5 && l < 0.86) return 'metal';         // silver / grey reads best as metal
  if (l < 0.13) return pref === 'metal' ? 'satin' : 'matte';
  return pref;
};
// keep paint inside a range the livery shader reproduces well
const tame = (rgb, { minL = 0.1, maxL = 0.88 } = {}) => { const [h, s, l] = rgbToHsl(rgb); return hslToRgb([h, s, clamp(l, minL, maxL)]); };
const shade = (rgb, k) => { const [h, s, l] = rgbToHsl(rgb); return hslToRgb([h, clamp(s * (k < 1 ? 0.9 : 0.8)), clamp(l * k, 0.06, 0.92)]); };
const rotate = (rgb, deg, { s = null, l = null } = {}) => { const [h, S, L] = rgbToHsl(rgb); return hslToRgb([h + deg / 360, s ?? Math.max(S, 0.55), l ?? clamp(L, 0.42, 0.6)]); };
const vivid = (c) => { const [, s, l] = rgbToHsl(c.rgb); return s * (1 - Math.abs(l - 0.55) * 1.4); };
const zones = (fair, spine, rims, trim, f = ['satin', 'satin', 'satin']) => [
  { color: hex(tame(fair)), finish: finishFor(fair, f[0]) }, { color: hex(tame(fair)), finish: finishFor(fair, f[0]) },
  { color: hex(tame(spine, { minL: 0.06 })), finish: finishFor(spine, f[1]) }, { color: hex(tame(rims, { minL: 0.2 })), finish: finishFor(rims, f[2]) },
  { color: hex(tame(trim, { minL: 0.15, maxL: 0.92 })), finish: 'satin' }];

export function schemesFromPalette(pal) {
  if (!pal.length) return [];
  const byW = [...pal].sort((a, b) => b.w - a.w), byV = [...pal].sort((a, b) => vivid(b) - vivid(a));
  const dom = byW[0], v1 = byV[0], v2 = byV.find((c) => c !== v1 && dist(c.lab, v1.lab) > 18) || byV[1] || v1;
  const neutral = [...pal].sort((a, b) => chroma(a.lab) - chroma(b.lab))[0];
  const other = (c, d = 20) => byW.find((x) => x !== c && dist(x.lab, c.lab) > d) || byW[1] || c;
  const comp = (rgb) => rotate(rgb, 180);
  // 1. the image's main colour on the body, its strongest accent on the wheels
  const leadBody = chroma(dom.lab) < 12 && vivid(v1) > 0.3 && v1.w > 0.06 ? v1 : dom;
  const lead = zones(leadBody.rgb, other(leadBody).rgb, (leadBody === v1 ? v2 : v1).rgb, (leadBody === v1 ? other(v1, 30) : v2).rgb, ['satin', 'matte', 'metal']);
  // 2. loudest colour on the body, quiet neutral spine, second accent on the wheels
  const accent = zones(v1.rgb, neutral.rgb, v2 === v1 ? comp(v1.rgb) : v2.rgb, comp(v1.rgb), ['satin', 'satin', 'metal']);
  // 3. one hue family: body, deep shade on the spine, light tint on the wheels, accent trim
  const tonal = zones(dom.rgb, shade(dom.rgb, 0.4), shade(dom.rgb, 1.45), (v1 === dom ? v2 : v1).rgb, ['matte', 'satin', 'metal']);
  return [
    { name: 'LEAD', cn: '主色', z: lead },
    { name: 'ACCENT', cn: '撞色', z: accent },
    { name: 'TONAL', cn: '同色系', z: tonal },
  ];
}

export function schemesFromColor(rgb) {
  const [, s, l] = rgbToHsl(rgb);
  const grey = s < 0.12;
  const accent = grey ? [255, 46, 99] : rotate(rgb, 180, { s: 0.85, l: 0.55 });
  return [
    { name: 'MATCH', cn: '同色', z: zones(rgb, shade(rgb, 0.42), accent, rotate(rgb, 30, { l: clamp(l, 0.45, 0.65) }), ['satin', 'matte', 'metal']) },
    { name: 'CONTRAST', cn: '撞色', z: zones(grey ? [28, 28, 32] : rotate(rgb, 180, { s: clamp(s, 0.4, 0.8), l: clamp(l, 0.3, 0.6) }), [24, 24, 28], rgb, shade(rgb, 1.3), ['satin', 'matte', 'metal']) },
    { name: 'TRIAD', cn: '三色', z: zones(rgb, rotate(rgb, 120, { s: 0.5, l: 0.22 }), rotate(rgb, 240, { s: 0.8, l: 0.55 }), [236, 230, 218], ['metal', 'satin', 'satin']) },
  ];
}

// short readable name for a colour
export function colorName(rgb) {
  const [h, s, l] = rgbToHsl(rgb);
  if (l < 0.12) return 'BLACK'; if (l > 0.9 && s < 0.3) return 'WHITE'; if (s < 0.12) return l > 0.6 ? 'SILVER' : 'GREY';
  const names = ['RED', 'ORANGE', 'YELLOW', 'LIME', 'GREEN', 'TEAL', 'CYAN', 'BLUE', 'VIOLET', 'MAGENTA', 'PINK', 'RED'];
  const cut = [0.03, 0.09, 0.16, 0.22, 0.38, 0.46, 0.53, 0.68, 0.78, 0.87, 0.95, 1.01];
  const name = names[cut.findIndex((c) => h < c)];
  return (l < 0.3 ? 'DEEP ' : l > 0.72 ? 'PALE ' : '') + name;
}
