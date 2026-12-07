// Route coordinates, carried over from the Godot prototype:
//   progress = metres along the centre line, lateral = metres right of it,
//   altitude = metres above the surface at that progress.
import * as THREE from 'three';

// Underground desert test: sand flats under fallen ribs, past the skull,
// up and along the spine bridge, down, under the low beam, into the pipe.
export const DESERT = {
  points: [
    [0, 0, 40], [0, 0, 0], [2, 0, -60], [16, 0, -125], [12, 0, -190], [-6, 0, -245],
    [-20, 0.4, -290], [-27, 3.2, -335], [-28, 6.5, -385], [-22, 7.2, -440], [-8, 6.6, -490],
    [6, 3.6, -530], [12, 0.4, -568], [12, 0, -610], [4, 0, -660], [-8, 0, -715], [-14, 0, -770], [-14, 0, -830],
  ],
  sandWidth: 13,
  spineWidth: 3.8,
  checkpoints: [150, 300, 520, 640],
  ribGates: [175, 192, 209, 226],          // fallen skeleton arches over the sand track
  beam: 640,                                // low beam: leap over it
  finish: 790,
};

export class Route {
  constructor(def) {
    this.def = def;
    this.curve = new THREE.CatmullRomCurve3(def.points.map((p) => new THREE.Vector3(...p)), false, 'centripetal', 0.5);
    this.curve.arcLengthDivisions = 4000;
    this.length = this.curve.getLength();
    // spine section = where the centre line leaves the sand
    const ys = [];
    for (let s = 0; s <= this.length; s += 1) ys.push(this.pointAt(s).y);
    let a = ys.findIndex((y) => y > 0.9), b = ys.length - 1 - [...ys].reverse().findIndex((y) => y > 0.9);
    this.spine = { start: a, end: b };
    this._f = new THREE.Vector3(); this._p = new THREE.Vector3();
  }
  u(s) { return THREE.MathUtils.clamp(s / this.length, 0, 1); }
  pointAt(s, target = new THREE.Vector3()) { return this.curve.getPointAt(this.u(s), target); }
  frameAt(s) {
    const p = this.pointAt(s);
    const t = this.curve.getTangentAt(this.u(s)).normalize();
    const right = new THREE.Vector3().crossVectors(t, new THREE.Vector3(0, 1, 0)).normalize();
    const up = new THREE.Vector3().crossVectors(right, t).normalize();
    return { p, t, right, up };
  }
  worldAt(s, lateral = 0, height = 0) {
    const f = this.frameAt(s);
    return f.p.addScaledVector(f.right, lateral).addScaledVector(new THREE.Vector3(0, 1, 0), height);
  }
  onSpine(s) { return s >= this.spine.start && s <= this.spine.end; }
  edgeAt(s) { return this.onSpine(s) ? 'fall' : 'soft'; }
  zoneAt(s) { return { edge: this.edgeAt(s) }; }
  widthAt(s) {
    const { start, end } = this.spine, blend = 12;
    const k = THREE.MathUtils.smoothstep(s, start - blend, start) * (1 - THREE.MathUtils.smoothstep(s, end, end + blend));
    return THREE.MathUtils.lerp(this.def.sandWidth, this.def.spineWidth, k);
  }
  // signed yaw change per metre (left turn positive)
  curvatureAt(s) {
    const a = this.curve.getTangentAt(this.u(s - 3)), b = this.curve.getTangentAt(this.u(s + 3));
    const ang = Math.atan2(a.x * b.z - a.z * b.x, a.x * b.x + a.z * b.z);
    return -ang / 6;
  }
  // nearest progress to a world point (coarse search + refine), used for terrain shaping
  samples(step = 2) {
    const out = [];
    for (let s = 0; s <= this.length; s += step) out.push({ s, p: this.pointAt(s) });
    return out;
  }
}

// ---------------------------------------------------------------- full map
// The four-realm route exported from Blender (strata_route.json): a centre
// line sampled every 5 m in three.js coordinates, plus sections and events.
// Edge behaviour per stretch:
//   soft = sand / river bank, you can run wide but lose speed
//   wall = city parapets, you scrape along them
//   fall = spine bridge and pipe crown, past the edge you drop
//   air  = the breach jump, scripted arc
export class MapRoute extends Route {
  constructor(data) {
    super({ points: data.points, sandWidth: 13, spineWidth: data.width.spine });
    this.data = data;
    const ev = data.events, W = data.width;
    const one = (k) => ev.find((e) => e.kind === k);
    this.assist = one('assist_zone');
    this.jump = one('jump');
    this.boost = one('boost_zone');
    this.tunnel = one('tunnel');
    this.pipe = data.sections.find((x) => /PIPE/.test(x.name));
    this.zones = [
      { s: 0, e: 288, w: W.river, edge: 'soft' },
      { s: 288, e: 1174, w: W.desert_sand, edge: 'soft' },
      { s: this.assist.s, e: this.assist.s_end, w: W.spine, edge: 'fall', assist: true },
      { s: 1174, e: this.jump.s, w: W.pipe_crown, edge: 'fall' },
      { s: this.jump.s, e: this.jump.s_end, w: W.city_road, edge: 'air' },
      { s: this.jump.s_end, e: this.length + 50, w: W.city_road, edge: 'wall' },
    ];
    this.spine = { start: this.assist.s, end: this.assist.s_end };
  }
  zoneAt(s) { let z = this.zones[0]; for (const q of this.zones) if (s >= q.s && s < q.e) z = q; return z; }
  edgeAt(s) { return this.zoneAt(s).edge; }
  onSpine(s) { return this.edgeAt(s) === 'fall'; }
  widthAt(s) {
    // blend the width over 10 m at zone boundaries so the lane does not snap
    const z = this.zoneAt(s), prev = this.zoneAt(z.s - 0.01), k = THREE.MathUtils.smoothstep(s, z.s, z.s + 10);
    return z.s > 0 ? THREE.MathUtils.lerp(prev.w, z.w, k) : z.w;
  }
  sectionAt(s) { let out = this.data.sections[0]; for (const x of this.data.sections) if (s >= x.s && s < x.s_end) out = x; return out; }
}
