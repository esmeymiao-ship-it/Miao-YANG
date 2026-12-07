// The livery is plain data so it can be saved, undone and later handed to
// the race scene. Strokes store their 3D path, decals their surface pose.
const KEY = 'strata.livery.v2';
const OLD_KEY = 'strata.livery.v1';
const MAX_HISTORY = 40;

const zone = (color = null, finish = 'satin') => ({ color, finish });
export function defaultLivery() {
  return { version: 2, zones: [zone(), zone(), zone(), zone(), zone()], strokes: [], decals: [], rust: 0.35 };
}
// livery files from the first prototype had one primary/accent colour
function migrate(d) {
  if (d && d.version === 1) {
    const f = d.finish === 'gloss' ? 'metal' : d.finish;
    return { version: 2, zones: [zone(d.primary, f), zone(d.primary, f), zone(d.primary, f), zone(d.primary, f), zone(d.accent, f)], strokes: d.strokes || [], decals: d.decals || [] };
  }
  return d;
}

function valid(d) {
  if (!d || typeof d !== 'object' || d.version !== 2) return false;
  const hex = (v) => v === null || (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v));
  if (!Array.isArray(d.zones) || d.zones.length !== 5) return false;
  for (const z of d.zones) if (!z || !hex(z.color) || !['matte', 'satin', 'metal'].includes(z.finish)) return false;
  if (!Array.isArray(d.strokes) || !Array.isArray(d.decals) || d.decals.length > 24) return false;
  if (d.rust !== undefined && !(typeof d.rust === 'number' && d.rust >= 0 && d.rust <= 1)) return false;
  for (const s of d.strokes) {
    if (!s || !Array.isArray(s.pts) || s.pts.length % 7 !== 0 || !hex(s.color)) return false;
    if (!(s.size > 0 && s.size < 1) || !(s.opacity > 0 && s.opacity <= 1)) return false;
  }
  for (const k of d.decals) {
    if (!k || !Array.isArray(k.p) || k.p.length !== 3 || !Array.isArray(k.n) || k.n.length !== 3) return false;
    if (!Number.isInteger(k.kind) || !(k.size > 0) || !hex(k.color)) return false;
  }
  return true;
}

export class LiveryStore {
  constructor() {
    this.current = defaultLivery();
    this.undoStack = [];
    this.redoStack = [];
    this.listeners = new Set();
    this.saveError = null;
    try {
      const raw = localStorage.getItem(KEY) || localStorage.getItem(OLD_KEY);
      if (raw) {
        const data = migrate(JSON.parse(raw));
        if (valid(data)) this.current = data;
      }
    } catch { /* first run or blocked storage: start from factory */ }
  }

  on(fn) { this.listeners.add(fn); }
  emit(kind) { for (const fn of this.listeners) fn(kind, this.current); }

  snapshot() { return JSON.stringify(this.current); }

  // Record the state before a change so it can be undone.
  checkpoint(before = this.snapshot()) {
    this.undoStack.push(before);
    if (this.undoStack.length > MAX_HISTORY) this.undoStack.shift();
    this.redoStack.length = 0;
  }

  change(kind, mutate, { record = true } = {}) {
    if (record) this.checkpoint();
    mutate(this.current);
    this.persist();
    this.emit(kind);
  }

  undo() {
    if (!this.undoStack.length) return false;
    this.redoStack.push(this.snapshot());
    this.current = JSON.parse(this.undoStack.pop());
    this.persist(); this.emit('all');
    return true;
  }

  redo() {
    if (!this.redoStack.length) return false;
    this.undoStack.push(this.snapshot());
    this.current = JSON.parse(this.redoStack.pop());
    this.persist(); this.emit('all');
    return true;
  }

  reset() {
    this.checkpoint();
    this.current = defaultLivery();
    this.persist(); this.emit('all');
  }

  persist() {
    try { localStorage.setItem(KEY, JSON.stringify(this.current)); this.saveError = null; }
    catch (e) { this.saveError = e; }
  }
}
