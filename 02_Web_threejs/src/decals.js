// Decal library. Every motif is drawn procedurally as white-on-transparent
// into one atlas; the paint shader tints it with the chosen colour.
import * as THREE from 'three';

export const DECALS = [
  { id: 'rings',    name: '同心圆' },
  { id: 'antelope', name: '奔羚' },
  { id: 'figures',  name: '岩画人' },
  { id: 'stripes',  name: '速度线' },
  { id: 'chevron',  name: '箭羽' },
  { id: 'number',   name: '01' },
  { id: 'wordmark', name: '/// STRATA' },
  { id: 'glyph',    name: '层界' },
];

const CELL = 256, COLS = 4, ROWS = 2;
const FONT_LATIN = '"Barlow Condensed", "Bahnschrift", "Arial Narrow", sans-serif';
const FONT_CJK = '"Microsoft YaHei UI", "PingFang SC", "Noto Sans SC", sans-serif';

function draw(ctx, id) {
  ctx.fillStyle = '#fff'; ctx.strokeStyle = '#fff';
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  switch (id) {
    case 'rings': {
      ctx.lineWidth = 13;
      for (const r of [104, 72, 40]) { ctx.beginPath(); ctx.arc(128, 128, r, 0, Math.PI * 2); ctx.stroke(); }
      // broken outer ring, like the cave painting
      ctx.save(); ctx.globalCompositeOperation = 'destination-out'; ctx.lineWidth = 18;
      for (let a = 0; a < 6; a++) { ctx.beginPath(); ctx.arc(128, 128, 104, a * 1.047 + 0.2, a * 1.047 + 0.34); ctx.stroke(); }
      ctx.restore();
      ctx.beginPath(); ctx.arc(128, 128, 12, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'antelope': {
      ctx.save(); ctx.translate(128, 132); ctx.rotate(-0.12);
      ctx.beginPath(); ctx.ellipse(0, 0, 62, 21, 0, 0, Math.PI * 2); ctx.fill();          // body
      ctx.lineWidth = 15; ctx.beginPath(); ctx.moveTo(44, -6); ctx.lineTo(74, -40); ctx.stroke(); // neck
      ctx.beginPath(); ctx.ellipse(84, -46, 16, 9, -0.35, 0, Math.PI * 2); ctx.fill();    // head
      ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(76, -54); ctx.quadraticCurveTo(62, -96, 36, -100); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(84, -54); ctx.quadraticCurveTo(76, -92, 54, -104); ctx.stroke(); // horns
      ctx.lineWidth = 9;                                                                // legs, mid-gallop
      ctx.beginPath(); ctx.moveTo(42, 10); ctx.lineTo(80, 34); ctx.lineTo(108, 30); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(32, 14); ctx.lineTo(62, 48); ctx.lineTo(92, 56); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-40, 12); ctx.lineTo(-80, 30); ctx.lineTo(-112, 22); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-48, 8); ctx.lineTo(-72, 44); ctx.lineTo(-100, 58); ctx.stroke();
      ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(-60, -6); ctx.lineTo(-82, -20); ctx.stroke(); // tail
      ctx.restore();
      break;
    }
    case 'figures': {
      const fig = (x, y, s) => {
        ctx.lineWidth = 9 * s;
        ctx.beginPath(); ctx.arc(x, y - 52 * s, 11 * s, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.moveTo(x, y - 40 * s); ctx.lineTo(x, y + 8 * s); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x - 26 * s, y - 64 * s); ctx.lineTo(x, y - 30 * s); ctx.lineTo(x + 26 * s, y - 64 * s); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x - 16 * s, y + 46 * s); ctx.lineTo(x, y + 8 * s); ctx.lineTo(x + 16 * s, y + 46 * s); ctx.stroke();
      };
      fig(128, 118, 1.25); fig(54, 168, 0.7); fig(202, 168, 0.7); fig(90, 196, 0.5); fig(166, 196, 0.5);
      break;
    }
    case 'stripes': {
      for (let i = 0; i < 3; i++) {
        const y = 70 + i * 48, w = 200 - i * 40;
        ctx.beginPath(); ctx.moveTo(28 + 30, y); ctx.lineTo(28 + 30 + w, y); ctx.lineTo(28 + w, y + 30); ctx.lineTo(28, y + 30); ctx.closePath(); ctx.fill();
      }
      break;
    }
    case 'chevron': {
      ctx.lineWidth = 22; ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
      for (let i = 0; i < 3; i++) {
        const x = 52 + i * 58;
        ctx.globalAlpha = 1 - i * 0.22;
        ctx.beginPath(); ctx.moveTo(x, 56); ctx.lineTo(x + 52, 128); ctx.lineTo(x, 200); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      break;
    }
    case 'number': {
      ctx.font = `700 200px ${FONT_LATIN}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('01', 128, 140);
      break;
    }
    case 'wordmark': {
      // the game mark: three slashes + italic STRATA
      for (let i = 0; i < 3; i++) {
        const x = 18 + i * 20;
        ctx.beginPath(); ctx.moveTo(x + 14, 104); ctx.lineTo(x + 26, 104); ctx.lineTo(x + 12, 152); ctx.lineTo(x, 152); ctx.closePath(); ctx.fill();
      }
      ctx.font = `italic 800 56px ${FONT_LATIN}`; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.fillText('STRATA', 86, 150, 162);
      break;
    }
    case 'glyph': {
      ctx.font = `700 104px ${FONT_CJK}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('层界', 128, 132);
      break;
    }
  }
}

export function createDecalAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = CELL * COLS; canvas.height = CELL * ROWS;
  const ctx = canvas.getContext('2d');
  DECALS.forEach((d, i) => {
    ctx.save();
    ctx.translate((i % COLS) * CELL, Math.floor(i / COLS) * CELL);
    ctx.beginPath(); ctx.rect(2, 2, CELL - 4, CELL - 4); ctx.clip();
    draw(ctx, d.id);
    ctx.restore();
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// UV rectangle of one atlas cell (texture uses flipY, so v=1 is the canvas top).
export function decalCell(index) {
  const c = index % COLS, r = Math.floor(index / COLS);
  return new THREE.Vector4(c / COLS, 1 - (r + 1) / ROWS, 1 / COLS, 1 / ROWS);
}

// Small preview images for the UI tiles.
export function decalPreviewURL(index) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = CELL;
  const ctx = canvas.getContext('2d');
  draw(ctx, DECALS[index].id);
  return canvas.toDataURL();
}
