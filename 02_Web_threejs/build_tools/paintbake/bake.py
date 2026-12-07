import numpy as np, OpenEXR, Imath, sys
from PIL import Image
S = 2048
raw = open('tris.bin', 'rb').read()
nt, nm = np.frombuffer(raw[:8], np.uint32)
o = 8
P = np.frombuffer(raw[o:o + nt * 9 * 4], np.float32).reshape(nt, 3, 3); o += nt * 36
N = np.frombuffer(raw[o:o + nt * 9 * 4], np.float32).reshape(nt, 3, 3); o += nt * 36
T = np.frombuffer(raw[o:o + nt * 6 * 4], np.float32).reshape(nt, 3, 2); o += nt * 24
TM = np.frombuffer(raw[o:o + nm * 6 * 4], np.float32).reshape(nm, 3, 2)
pos = np.zeros((S, S, 3), np.float32); nrm = np.zeros((S, S, 3), np.float32); filled = np.zeros((S, S), bool)
def raster(t, cb):
    xy = t * S - 0.5          # texel centres
    x0, y0 = np.floor(xy.min(0)).astype(int); x1, y1 = np.ceil(xy.max(0)).astype(int)
    x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, S - 1), min(y1, S - 1)
    if x1 < x0 or y1 < y0: return
    gx, gy = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
    a, b, c = xy
    d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
    if abs(d) < 1e-12: return
    w0 = ((b[1] - c[1]) * (gx - c[0]) + (c[0] - b[0]) * (gy - c[1])) / d
    w1 = ((c[1] - a[1]) * (gx - c[0]) + (a[0] - c[0]) * (gy - c[1])) / d
    w2 = 1 - w0 - w1
    e = -1e-4
    m = (w0 >= e) & (w1 >= e) & (w2 >= e)
    if m.any(): cb(gx[m], gy[m], w0[m], w1[m], w2[m])
for i in range(nt):
    def put(xs, ys, w0, w1, w2, i=i):
        pos[ys, xs] = w0[:, None] * P[i, 0] + w1[:, None] * P[i, 1] + w2[:, None] * P[i, 2]
        n = w0[:, None] * N[i, 0] + w1[:, None] * N[i, 1] + w2[:, None] * N[i, 2]
        nrm[ys, xs] = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-6)
        filled[ys, xs] = True
    raster(T[i], put)
print('filled texels', filled.sum(), f'{filled.mean()*100:.1f}%')
# seam dilation: grow islands 8 texels so bilinear sampling never reads empty texels
inside = filled.copy()
for it in range(8):
    nf = filled.copy()
    acc_p = np.zeros_like(pos); acc_n = np.zeros_like(nrm); cnt = np.zeros((S, S), np.float32)
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        sf = np.roll(filled, (dy, dx), (0, 1))
        sp = np.roll(pos, (dy, dx), (0, 1)); sn = np.roll(nrm, (dy, dx), (0, 1))
        add = sf & ~filled
        acc_p[add] += sp[add]; acc_n[add] += sn[add]; cnt[add] += 1
    grow = cnt > 0
    pos[grow] = acc_p[grow] / cnt[grow][:, None]
    n = acc_n[grow]; nrm[grow] = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-6)
    filled |= grow
mask = np.where(inside, 1.0, np.where(filled, 0.5, 0.0)).astype(np.float32)
# EXR: RGB = position (cm, UE bike space), A = mask
hdr = OpenEXR.Header(S, S)
hdr['channels'] = {c: Imath.Channel(Imath.PixelType(Imath.PixelType.HALF)) for c in 'RGBA'}
f = OpenEXR.OutputFile('V01_PosMap.exr', hdr)
f.writePixels({'R': pos[..., 0].astype(np.float16).tobytes(), 'G': pos[..., 1].astype(np.float16).tobytes(),
               'B': pos[..., 2].astype(np.float16).tobytes(), 'A': mask.astype(np.float16).tobytes()})
f.close()
nimg = np.concatenate([(nrm * 0.5 + 0.5).clip(0, 1), mask[..., None]], 2)
Image.fromarray((nimg * 255 + 0.5).astype(np.uint8), 'RGBA').save('V01_NrmMap.png')
prev = Image.fromarray(((nrm * 0.5 + 0.5) * 255 * mask[..., None].clip(0, 1)).astype(np.uint8)).resize((512, 512)); prev.save('nrm_preview.png')
print('ok')
