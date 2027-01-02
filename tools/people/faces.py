import json
import os
import sys
from multiprocessing import Pool

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image
from scipy import ndimage
from scipy.spatial import cKDTree
import shipped
import tex
from tex import lum, noise3, sat, sstep

SIZE = 1024
BOXES = {'eye': (0.2, 0.0, 0.33, 0.14), 'upper': (0.065, 0.1, 0.145, 0.28), 'lower': (-0.01, 0.1, 0.063, 0.28),
         'bag': (0.125, 0.0, 0.2, 0.18), 'cheeks': (0.025, -0.01, 0.12, 0.12), 'cheeks2': (0.025, 0.26, 0.12, 0.38),
         'tongue': (0.035, 0.15, 0.11, 0.23)}
IVORY = (0.065, 0.255, 0.078, 0.295)
MOUTH_Y = {'nurse': 0.0295, 'lady': 0.0265, 'hoodie': 0.0285, 'worker': 0.0285, 'stalker': 0.0275}


def rgb(*v):
    return np.array(v, np.float32)


def over(c, color, k):
    k = np.clip(k, 0, 1)[..., None]
    return c * (1 - k) + np.asarray(color, np.float32) * k


class Canvas:
    def __init__(self, cid):
        s = shipped.Shipped(cid)
        h = s.part('head')
        info = json.load(open(shipped.META))[cid]
        joint = s.joint('Head')
        tuv = h['uv'][h['I']]
        lab = shipped.islands(h['uv'], h['I'])
        kinds = np.zeros((len(lab), 8))
        names = ['face', 'extra', 'eye', 'upper', 'lower', 'bag', 'cheeks', 'tongue']
        face = np.bincount(lab).argmax()
        for i in np.unique(lab):
            sel = lab == i
            lo, hi = tuv[sel].reshape(-1, 2).min(0), tuv[sel].reshape(-1, 2).max(0)
            kind = 'face' if i == face else 'extra'
            for name, (x0, y0, x1, y1) in BOXES.items():
                if i != face and lo[0] >= x0 and lo[1] >= y0 and hi[0] <= x1 and hi[1] <= y1:
                    kind = name.rstrip('2')
            kinds[sel, names.index(kind)] = 1
        attrs = np.concatenate([h['P'][h['I']] - joint, h['N'][h['I']], np.repeat(kinds[:, None], 3, 1)], -1)
        img, mask = tex.raster(tuv, attrs, SIZE)
        img = tex.pad(img, mask)
        self.id = cid
        self.P = img[..., :3]
        self.N = img[..., 3:6]
        self.on = {n: img[..., 6 + i] for i, n in enumerate(names)}
        self.c = tex.resize(s.picture('head_color'), SIZE)
        self.mask = mask
        self.eyes = [np.array(e) for e in info['eyes']]
        x, y, z = self.P[..., 0], self.P[..., 1], self.P[..., 2]
        self.x, self.y, self.z = x, y, z
        self.s = np.arctan2(x, np.maximum(z, -0.05) + 0.0) * 0.1
        self.front = sstep(0.02, 0.07, z)
        self.my = MOUTH_Y.get(cid, 0.027)
        self.half = 0.027
        self.glow = np.zeros((SIZE, SIZE), np.float32)
        ref = np.median(self.c[(self.on['face'] > 0.5) & (self.front > 0.9) & (np.abs(x) < 0.05) & (y > 0.0) & (y < 0.13)], 0)
        self.ref = ref
        rel = lum(self.c) / max(float(lum(ref)), 0.05)
        self.rel = np.clip(rel, 0, 1.5)
        chroma = self.c / (self.c.sum(-1, keepdims=True) + 1e-3)
        rc = ref / (ref.sum() + 1e-3)
        near = sstep(0.14, 0.06, np.linalg.norm(chroma - rc, axis=-1)) * sstep(0.35, 0.6, rel)
        core = self.front * sstep(0.17, 0.14, y) * sstep(0.085, 0.07, np.abs(x))
        self.skin = np.clip(ndimage.gaussian_filter(np.maximum(near, core), 2), 0, 1) * self.on['face']

    def noise(self, scale, seed, octaves=3, stretch=(1, 1, 1)):
        return noise3(self.P * np.array(stretch), scale, seed, octaves)

    def blob(self, at, r):
        q = (self.P - np.asarray(at)) / np.asarray(r)
        return np.exp(-(q ** 2).sum(-1))

    def socket(self, which, wide=0.021, tall=0.016, low=0.0):
        e = self.eyes[which]
        q = ((self.P - (e + [0, low, 0])) / [wide, tall, 0.06]) ** 2
        return sstep(1.5, 0.6, q.sum(-1)) * self.front

    def cells(self, size, seed):
        rng = np.random.default_rng(seed)
        lo, hi = self.P.reshape(-1, 3).min(0), self.P.reshape(-1, 3).max(0)
        n = int(np.prod((hi - lo) / size))
        tree = cKDTree(rng.uniform(lo, hi, (n, 3)))
        d, i = tree.query(self.P.reshape(-1, 3).astype(np.float32), 2)
        return (d[:, 1] - d[:, 0]).reshape(SIZE, SIZE), i[:, 0].reshape(SIZE, SIZE)

    def lines(self, paths, width, seed=0, wander=0.0012):
        out = np.full((SIZE, SIZE), 1e3, np.float32)
        side = np.zeros((SIZE, SIZE), np.float32)
        wob = self.noise(0.02, seed + 50, 2) * wander
        for path in paths:
            pts = np.array(path, float)
            n = 48
            at = np.linspace(0, len(pts) - 1, n)
            line = np.stack([np.interp(at, np.arange(len(pts)), pts[:, k]) for k in range(2)], 1)
            t = np.linspace(0, 1, n)
            q = np.stack([self.s, self.y], -1).reshape(-1, 2)
            d, i = cKDTree(line).query(q)
            w = width * np.sin(np.pi * np.clip(t[i], 0.02, 0.98)) ** 0.6
            v = (d.reshape(SIZE, SIZE) + wob) / w.reshape(SIZE, SIZE)
            out = np.minimum(out, v)
        return np.where(self.front > 0.02, out, 1e3), side

    def runs(self, sources, seed, length=0.06, width=0.0022, n=6, spread=0.012):
        rng = np.random.default_rng(seed)
        out = np.zeros((SIZE, SIZE), np.float32)
        bend = self.noise(0.03, seed, 2, (1, 0.5, 1)) * 0.0016
        for sx, sy in sources:
            for _ in range(n):
                x0 = sx + rng.normal(0, spread)
                long = length * rng.uniform(0.35, 1.2)
                wide = width * rng.uniform(0.5, 1.5)
                down = sy - self.y
                t = np.clip(down / long, 0, 1)
                w = wide * (1 - 0.55 * t) + 0.0012 * np.exp(-((t - 0.97) / 0.03) ** 2)
                k = np.exp(-((self.s + bend - x0) / w) ** 4) * sstep(-0.004, 0.002, down) * (down < long)
                out = np.maximum(out, k)
        return out * self.front * (self.on['face'] > 0.5)

    def hide(self, tone, seed, keep=0.9, mottle=0.16, dirt=rgb(0.05, 0.05, 0.05)):
        nz, nz2 = self.noise(0.035, seed, 4), self.noise(0.009, seed + 7, 3)
        base = np.asarray(tone, np.float32) * (0.25 + 0.75 * self.rel[..., None] ** 1.35)
        base = base * (1 + 0.09 * nz[..., None] + 0.05 * nz2[..., None])
        base = over(base, dirt, mottle * sstep(0.2, 2.2, nz2 * 0.6 + nz))
        rest = sat(self.c, 0.5) * 0.72
        k = (self.skin * keep)[..., None]
        return rest * (1 - k) + base * k

    def meat(self, seed, stretch=(1, 0.16, 1), scale=0.0065):
        fibre = self.noise(scale, seed, 3, stretch)
        big = self.noise(0.022, seed + 1, 3)
        c = rgb(0.3, 0.018, 0.016) * (1 + 0.45 * fibre[..., None]).clip(0.25, 2)
        c = over(c, rgb(0.56, 0.075, 0.055), sstep(0.2, 1.6, fibre + 0.4 * big))
        c = over(c, rgb(0.66, 0.42, 0.3), sstep(1.1, 2.1, fibre * 0.7 + self.noise(0.005, seed + 3, 2) * 0.7))
        return over(c, rgb(0.05, 0.004, 0.006), sstep(0.5, 2.0, -fibre - 0.5 * big))

    def bone(self, seed):
        nz, fine = self.noise(0.03, seed, 4), self.noise(0.006, seed + 1, 3)
        c = rgb(0.5, 0.42, 0.27) * (1 + 0.1 * nz[..., None] + 0.07 * fine[..., None])
        c = over(c, rgb(0.24, 0.14, 0.07), 0.75 * sstep(0.1, 1.9, nz + 0.5 * fine))
        gap, _ = self.cells(0.03, seed)
        return over(c, rgb(0.06, 0.035, 0.02), sstep(0.0012, 0.0003, gap) * 0.8)

    def wound(self, c, d, inside, rim=0.35, seed=0):
        ragged = d + 0.16 * self.noise(0.006, seed + 21, 3) + 0.1 * self.noise(0.016, seed + 22, 2)
        bruise = sstep(2.6, 1.0, ragged)
        c = over(c, rgb(0.14, 0.035, 0.045), 0.6 * bruise)
        c = over(c, rgb(0.42, 0.05, 0.04), sstep(1.0 + rim, 1.0 + rim * 0.4, ragged) * 0.9)
        k = sstep(1.05, 0.95, ragged)[..., None]
        deep = np.asarray(inside) * (0.35 + 0.65 * sstep(1.0, 0.45, ragged)[..., None])
        return c * (1 - k) + deep * k

    def teeth(self, c, k, line, tall=0.0085, pitch=0.0062, tone=rgb(0.8, 0.72, 0.52), seed=0, gap=0.0006):
        rng = np.random.default_rng(seed)
        at = self.s / pitch
        i = np.floor(at).astype(int)
        u = np.abs(at - i - 0.5) * 2
        size = rng.uniform(0.7, 1.1, 64)[i % 64]
        for up in (1, -1):
            v = (self.y - line) * up
            own = tall * size * (1.0 if up > 0 else 0.85)
            inside = sstep(0.97, 0.8, u + 0.25 * sstep(0.5, 0.0, v / own)) * sstep(gap * 0.5, gap * 2, v) * sstep(own, own * 0.82, v)
            shade = 0.5 + 0.5 * sstep(1.0, 0.35, v / own) * (1 - 0.35 * u ** 2)
            tooth = tone * shade[..., None]
            tooth = over(tooth, rgb(0.34, 0.06, 0.03), 0.75 * sstep(0.5, 1.0, v / own + 0.15 * self.noise(0.004, seed + up, 2)))
            m = (inside * k)[..., None]
            c = c * (1 - m) + tooth * m
        return c

    def mouth(self, c, gum=rgb(0.3, 0.03, 0.03), ivory=rgb(0.8, 0.72, 0.52), blood=0.6, throat=rgb(0.16, 0.012, 0.012), ember=0.0):
        on = self.on
        fine = self.noise(0.006, 77, 3)[..., None]
        lit = sstep(0.05, 0.11, self.z)[..., None]
        for name, tone in (('upper', gum), ('lower', gum), ('cheeks', gum * 0.8), ('tongue', gum * 1.5), ('bag', throat)):
            k = on[name][..., None]
            c = c * (1 - k) + k * tone * (1 + 0.3 * fine) * (0.25 + 0.75 * lit)
        x0, y0, x1, y1 = IVORY
        xs = (np.arange(SIZE) + 0.5) / SIZE
        v = np.clip((xs - y0) / (y1 - y0), 0, 1)
        strip = ivory * (0.45 + 0.6 * v)[:, None]
        strip = over(strip, rgb(0.3, 0.015, 0.012), blood * sstep(0.75, 0.1, v))
        r0, r1 = int((1 - y1) * SIZE) - 4, int((1 - y0) * SIZE) + 4
        q0, q1 = int(x0 * SIZE) - 3, int(x1 * SIZE) + 3
        c[r0:r1, q0:q1] = strip[::-1][r0:r1, None]
        if ember:
            self.glow = np.maximum(self.glow, ember * (on['bag'] + on['tongue'] * 0.5))
        self.glow[r0:r1, q0:q1] = 0
        return c

    def eyeball(self, c, white, iris, pupil=0.0032, ring=0.0062, glow=0.0, veins=0.0, seed=5):
        k = self.on['eye']
        e = np.where(self.x[..., None] > 0, self.eyes[0], self.eyes[1])
        r = np.hypot(self.x - e[..., 0], self.y - e[..., 1])
        ball = np.asarray(white) * np.ones_like(c)
        if veins:
            ball = over(ball, rgb(0.5, 0.02, 0.02), veins * sstep(0.35, 0.0, np.abs(self.noise(0.005, seed, 3))) * sstep(0.004, 0.012, r))
        ball = over(ball, rgb(0.06, 0.01, 0.01), 0.7 * sstep(0.0085, 0.013, r))
        ball = over(ball, iris, sstep(ring, ring * 0.85, r))
        ball = over(ball, np.asarray(iris) * 0.2, sstep(ring * 0.75, ring, r) * sstep(ring * 1.12, ring, r))
        ball = over(ball, rgb(0.004, 0.004, 0.004), sstep(pupil, pupil * 0.75, r))
        self.glow = np.maximum(self.glow, k * glow * sstep(ring * 1.1, ring * 0.9, r) * sstep(pupil * 0.8, pupil, r))
        k = k[..., None]
        return c * (1 - k) + ball * k

    def lips(self, c, color, k=0.9, tall=0.009, wide=1.05):
        q = np.exp(-((np.abs(self.x) / (self.half * wide)) ** 4 + ((self.y - self.my) / tall) ** 2)) * sstep(0.09, 0.105, self.z)
        return over(c, color, np.clip(q * 1.5, 0, 1) * k * self.on['face'])

    def dark(self, c, k, color=rgb(0.02, 0.012, 0.014)):
        return over(c, color, k * (self.on['face'] > 0.5))


def nurse(v):
    c = v.hide(rgb(0.5, 0.45, 0.4), 3)
    for i in (0, 1):
        c = v.dark(c, 0.85 * v.socket(i, 0.024, 0.018, -0.004), rgb(0.1, 0.03, 0.045))
    tears = v.runs([(e[0] * 0.72, e[1] - 0.008) for e in v.eyes], 4, 0.055, 0.0022, 5, 0.006)
    c = over(c, rgb(0.03, 0.02, 0.025), tears * 0.85)
    m = v.my
    cuts = [[(g * 0.014, m), (g * 0.026, m + 0.001), (g * 0.042, m + 0.007), (g * 0.06, m + 0.02), (g * 0.077, m + 0.04)] for g in (1, -1)]
    d, _ = v.lines(cuts, 0.0135, 3)
    line = m + 0.004 + 9.5 * np.maximum(np.abs(v.s) - 0.02, 0) ** 1.65
    inside = v.teeth(v.meat(11, (0.3, 1, 1)) * 0.7, np.ones_like(d), line, 0.0085, 0.0068, seed=3)
    smear = sstep(4.2, 1.0, d + 0.5 * v.noise(0.012, 15, 3))
    c = over(c, rgb(0.3, 0.012, 0.012), 0.75 * smear * v.skin)
    c = v.wound(c, d, inside, 0.4, 2)
    chin = v.runs([(x, m - 0.006) for x in (-0.05, -0.03, -0.012, 0.012, 0.03, 0.05)], 8, 0.1, 0.0034, 5, 0.007)
    c = over(c, rgb(0.24, 0.004, 0.005), chin * 0.95)
    c = v.lips(c, rgb(0.35, 0.012, 0.015), 0.95, 0.011)
    c = v.eyeball(c, rgb(0.42, 0.13, 0.1), rgb(0.75, 0.05, 0.02), 0.0017, 0.0052, 0.5, 0.9)
    return v.mouth(c, blood=0.75)


def clerk(v):
    c = v.hide(rgb(0.47, 0.43, 0.31), 5, mottle=0.3, dirt=rgb(0.2, 0.17, 0.09))
    c = v.dark(c, 0.5 * sstep(0.3, 1.0, v.blob([0.05, 0.05, 0.08], [0.02, 0.03, 0.05]) + v.blob([-0.05, 0.05, 0.08], [0.02, 0.03, 0.05])), rgb(0.1, 0.07, 0.05))
    sheet = np.zeros_like(v.x)
    for i, e in enumerate(v.eyes):
        width = 0.011 + 0.006 * sstep(0.0, 0.06, e[1] - v.y)
        fall = np.exp(-((v.x - e[0] + 0.002 * v.noise(0.02, 31 + i, 2)) / width) ** 4) * sstep(0.002, -0.006, v.y - e[1])
        sheet = np.maximum(sheet, fall * sstep(0.09, 0.05, e[1] - v.y) * (0.75 + 0.25 * v.noise(0.006, 33, 3, (1, 0.08, 1))))
    sheet = np.maximum(sheet, v.runs([(e[0] * 0.75, e[1] - 0.02) for e in v.eyes], 9, 0.13, 0.003, 8, 0.011))
    c = over(c, rgb(0.21, 0.003, 0.004), np.clip(sheet, 0, 1) * 0.97 * v.front)
    for i in (0, 1):
        hole = v.socket(i, 0.021, 0.0165, -0.001)
        ring = v.socket(i, 0.027, 0.0225, -0.001)
        c = over(c, v.meat(12) * 1.1, ring * 0.95)
        c = v.dark(c, hole, rgb(0.006, 0.002, 0.002))
    c = v.lips(c, rgb(0.1, 0.03, 0.03), 0.9, 0.012)
    c = v.eyeball(c, rgb(0.012, 0.002, 0.002), rgb(0.006, 0.001, 0.001))
    return v.mouth(c, gum=rgb(0.2, 0.05, 0.04), ivory=rgb(0.7, 0.62, 0.4), blood=0.4)


def elder(v):
    c = v.hide(rgb(0.33, 0.35, 0.19), 7, mottle=0.5, dirt=rgb(0.13, 0.17, 0.07))
    c = over(c, rgb(0.2, 0.1, 0.06), 0.5 * sstep(0.6, 1.8, v.noise(0.02, 18, 3)) * v.skin)
    c = v.dark(c, 0.8 * v.socket(1, 0.025, 0.019, -0.003), rgb(0.09, 0.05, 0.04))
    edge = v.x - 0.002 + 0.008 * v.noise(0.022, 8, 3) + 0.012 * sstep(0.1, 0.16, v.y)
    region = sstep(-0.006, 0.01, edge) * sstep(0.175, 0.15, v.y + 0.01 * v.noise(0.03, 9, 2)) * sstep(-0.07, -0.045, v.y) * sstep(0.0, 0.03, v.z)
    d = 2.2 - 2.2 * region
    bone = v.bone(14)
    bone = over(bone, rgb(0.02, 0.01, 0.008), sstep(0.3, 0.9, v.blob([0.008, 0.062, 0.135], [0.009, 0.014, 0.03])) * 1.0)
    bone = over(bone, rgb(0.05, 0.02, 0.012), 0.9 * sstep(0.35, 0.9, v.blob([0.05, 0.045, 0.09], [0.014, 0.018, 0.04])))
    bone = v.teeth(bone, sstep(0.016, 0.011, np.abs(v.y - v.my)) * sstep(0.072, 0.06, v.s), v.my + 0.001, 0.011, 0.0078, rgb(0.72, 0.6, 0.34), 4)
    hole = v.socket(0, 0.024, 0.021, 0.001)
    bone = over(bone, rgb(0.01, 0.004, 0.003), hole)
    c = v.wound(c, d, bone, 0.9, 6)
    strands = sstep(0.55, 1.5, v.noise(0.008, 41, 3, (0.25, 1, 1))) * sstep(1.0, 0.2, np.abs(edge - 0.008) / 0.02) * region
    c = over(c, v.meat(16), strands * 0.9)
    c = v.eyeball(c, rgb(0.62, 0.55, 0.3), rgb(0.55, 0.3, 0.06), 0.002, 0.0055, 0.6, 0.5)
    return v.mouth(c, gum=rgb(0.2, 0.08, 0.05), ivory=rgb(0.62, 0.48, 0.22), blood=0.35)


def guard(v):
    gap, _ = v.cells(0.019, 4)
    small, _ = v.cells(0.0062, 5)
    gap = gap + 0.0006 * v.noise(0.005, 9, 2)
    nz = v.noise(0.03, 3, 3)
    char = rgb(0.075, 0.06, 0.054) * (1 + 0.5 * v.noise(0.007, 6, 3)[..., None]).clip(0.3, 2.2)
    char = over(char, rgb(0.3, 0.27, 0.25), 0.55 * sstep(0.6, 2.0, v.noise(0.011, 7, 3)))
    char = char * (0.45 + 0.75 * v.rel[..., None])
    raw = sstep(0.25, 0.85, nz)
    char = over(char, v.meat(13, (1, 1, 1), 0.008) * 0.8, raw * 0.92)
    char = over(char, rgb(0.01, 0.005, 0.004), sstep(0.0011, 0.0002, small) * 0.75)
    heat = sstep(0.1, 1.3, v.noise(0.045, 8, 2))
    width = 0.0007 + 0.0011 * heat
    crack = sstep(width, width * 0.3, gap)
    char = over(char, rgb(0.012, 0.004, 0.003), sstep(width * 3.5, width * 1.2, gap))
    char = over(char, rgb(0.34, 0.03, 0.012) * (1 - heat[..., None]) + rgb(1.0, 0.27, 0.03) * heat[..., None], crack)
    k = v.skin[..., None]
    c = sat(v.c, 0.3) * 0.45 * (1 - k) + char * k
    v.glow = np.maximum(v.glow, crack * v.skin * heat * 0.8)
    for i in (0, 1):
        c = v.dark(c, v.socket(i, 0.022, 0.017, -0.001), rgb(0.012, 0.006, 0.005))
    gone = sstep(1.5, 0.8, (v.x / 0.034) ** 2 + ((v.y - v.my) / 0.0165) ** 2 + 0.3 * v.noise(0.008, 21, 2)) * sstep(0.085, 0.1, v.z) * v.on['face']
    grin = v.teeth(v.meat(17) * 0.35, np.ones_like(v.x), np.full_like(v.x, v.my), 0.012, 0.0072, rgb(0.72, 0.64, 0.47), 6)
    c = c * (1 - gone[..., None]) + grin * gone[..., None]
    c = v.eyeball(c, rgb(0.3, 0.06, 0.02), rgb(1.0, 0.36, 0.05), 0.0019, 0.0055, 0.7, 0.8)
    return v.mouth(c, gum=rgb(0.16, 0.03, 0.02), ivory=rgb(0.6, 0.5, 0.34), blood=0.5, throat=rgb(0.5, 0.09, 0.015), ember=0.3)


def hoodie(v):
    c = v.hide(rgb(0.31, 0.41, 0.48), 9, mottle=0.3, dirt=rgb(0.2, 0.3, 0.36))
    vein = sstep(0.11, 0.0, np.abs(v.noise(0.045, 21, 3))) * sstep(-0.6, 0.7, v.noise(0.06, 22, 2))
    thin = sstep(0.13, 0.0, np.abs(v.noise(0.02, 23, 3))) * sstep(0.0, 1.0, v.noise(0.05, 24, 2)) * 0.7
    vein = np.maximum(vein, thin)
    halo = ndimage.gaussian_filter(vein, 5)
    c = over(c, rgb(0.12, 0.2, 0.3), np.clip(halo * 1.1, 0, 0.6) * v.skin)
    c = over(c, rgb(0.015, 0.02, 0.05), vein * 0.9 * v.skin)
    for i in (0, 1):
        c = v.dark(c, 0.95 * v.socket(i, 0.025, 0.02, -0.002), rgb(0.05, 0.07, 0.12))
    ooze = v.runs([(x, v.my - 0.004) for x in (-0.024, -0.01, 0.006, 0.022)], 6, 0.085, 0.0036, 4, 0.005)
    ooze = np.maximum(ooze, v.runs([(-0.008, 0.055), (0.008, 0.055)], 7, 0.03, 0.002, 3, 0.002))
    c = over(c, rgb(0.006, 0.009, 0.008), ooze)
    c = v.lips(c, rgb(0.02, 0.025, 0.045), 1.0, 0.0125, 1.15)
    c = v.eyeball(c, rgb(0.6, 0.7, 0.74), rgb(0.42, 0.54, 0.6), 0.0008, 0.0058, 0.2)
    v.glow = np.maximum(v.glow, v.on['eye'] * 0.2)
    return v.mouth(c, gum=rgb(0.05, 0.06, 0.09), ivory=rgb(0.78, 0.82, 0.74), blood=0.15, throat=rgb(0.006, 0.01, 0.014))


def courier(v):
    c = v.hide(rgb(0.42, 0.34, 0.27), 12, mottle=0.35, dirt=rgb(0.16, 0.08, 0.07))
    c = v.dark(c, 0.85 * v.socket(1, 0.025, 0.019, -0.003), rgb(0.07, 0.025, 0.03))
    gashes = [[(0.0 + o, 0.148 - abs(o) * 0.3), (0.018 + o, 0.11), (0.034 + o, 0.075), (0.045 + o, 0.035), (0.05 + o, -0.012)] for o in (-0.021, 0.0, 0.022)]
    d, _ = v.lines(gashes, 0.0062, 4)
    c = over(c, rgb(0.3, 0.012, 0.012), 0.7 * sstep(5.5, 1.2, d + 0.8 * v.noise(0.014, 25, 3)) * v.skin)
    down = v.runs([(0.0, 0.07), (0.016, 0.055), (0.03, 0.04), (0.045, 0.03), (0.058, 0.02), (-0.012, 0.1)], 10, 0.11, 0.003, 6, 0.008)
    c = over(c, rgb(0.24, 0.004, 0.005), down * 0.95)
    hole = v.socket(0, 0.022, 0.018)
    c = over(c, v.meat(19), v.socket(0, 0.028, 0.024))
    c = v.wound(c, d, v.meat(18, (1, 0.3, 1)) * 0.8, 0.5, 5)
    c = over(c, rgb(0.02, 0.0, 0.0), sstep(0.5, 0.15, d))
    c = v.dark(c, hole, rgb(0.02, 0.002, 0.002))
    c = v.lips(c, rgb(0.2, 0.02, 0.02), 0.95, 0.01)
    c = v.eyeball(c, rgb(0.5, 0.3, 0.24), rgb(0.75, 0.05, 0.02), 0.0014, 0.0052, 0.8, 1.0)
    return v.mouth(c, ivory=rgb(0.8, 0.74, 0.58), blood=0.55)


def lady(v):
    c = v.hide(rgb(0.68, 0.67, 0.64), 14, mottle=0.06, dirt=rgb(0.5, 0.48, 0.42))
    k = (v.skin * 0.55)[..., None]
    c = c * (1 - k) + rgb(0.64, 0.63, 0.6) * k
    wide, _ = v.cells(0.036, 9)
    fine, _ = v.cells(0.012, 10)
    wob = 0.00035 * v.noise(0.006, 31, 2)
    near = sstep(0.15, 0.6, v.blob([0.04, 0.125, 0.1], [0.045, 0.045, 0.07]) + 0.9 * v.blob([-0.045, 0.03, 0.09], [0.03, 0.03, 0.06]))
    web = sstep(0.0008, 0.0002, wide + wob) * sstep(-0.9, 0.2, v.noise(0.07, 32, 2) + 1.6 * near)
    web = np.maximum(web, sstep(0.00055, 0.0001, fine + wob) * near * 0.9)
    c = over(c, rgb(0.45, 0.42, 0.38), 0.5 * ndimage.gaussian_filter(web, 2.5) * v.skin)
    c = v.dark(c, web * v.skin, rgb(0.03, 0.02, 0.025))
    for at, size in (([0.043, 0.135], [0.017, 0.013]), ([-0.05, 0.022], [0.011, 0.014])):
        d = ((v.x - at[0]) / size[0]) ** 2 + ((v.y - at[1]) / size[1]) ** 2 + 0.3 * v.noise(0.011, 33, 1)
        shard = sstep(1.05, 0.97, d) * v.front
        c = over(c, rgb(0.55, 0.52, 0.47), sstep(1.45, 1.3, d) * v.front * v.skin)
        c = v.dark(c, shard, rgb(0.008, 0.002, 0.003))
        c = over(c, v.meat(36) * 0.35, shard * sstep(0.2, 0.9, d))
    for i in (0, 1):
        c = v.dark(c, v.socket(i, 0.021, 0.0155, 0.0), rgb(0.008, 0.006, 0.008))
    tears = v.runs([(e[0] * 0.74, e[1] - 0.01) for e in v.eyes], 15, 0.115, 0.0028, 5, 0.006)
    c = over(c, rgb(0.008, 0.006, 0.009), tears)
    arc = v.my + 4.2 * np.abs(v.s) ** 1.75
    taper = np.sqrt(np.clip(1 - (v.s / 0.05) ** 2, 0, 1)) + 1e-5
    grin = sstep(1.0, 0.75, np.abs(v.y - arc + 0.001 * v.noise(0.01, 34, 2)) / (0.0085 * taper)) * v.front
    smear = sstep(1.0, 0.0, np.abs(v.y - arc + 0.006) / 0.02) * sstep(0.07, 0.04, np.abs(v.s)) * sstep(-0.3, 1.1, v.noise(0.006, 35, 3, (0.2, 1, 1)))
    own = v.on['face'] > 0.5
    c = over(c, rgb(0.38, 0.01, 0.015), 0.6 * smear * v.front * own)
    c = over(c, rgb(0.36, 0.004, 0.01), grin * own)
    c = v.eyeball(c, rgb(0.01, 0.008, 0.01), rgb(0.01, 0.008, 0.01), 0.0004, 0.005)
    return v.mouth(c, gum=rgb(0.3, 0.03, 0.04), ivory=rgb(0.93, 0.91, 0.84), blood=0.12, throat=rgb(0.05, 0.0, 0.004))


def worker(v):
    c = v.hide(rgb(0.45, 0.31, 0.21), 16, mottle=0.45, dirt=rgb(0.1, 0.07, 0.05))
    line = 0.066 - 7.0 * np.maximum(np.abs(v.s) - 0.02, 0) ** 1.9 + 0.005 * v.noise(0.016, 41, 3)
    d = 1 + (v.y - line) / 0.007
    low = sstep(-0.085, -0.06, v.y + 0.012 * v.noise(0.02, 42, 2))
    d = np.where(v.z > -0.02, np.maximum(d, 3 * (1 - low)), 3)
    radial = v.meat(20, (0.35, 1, 1), 0.0075)
    side = sstep(0.03, 0.05, np.abs(v.s))[..., None]
    inside = radial * (1 - side) + v.meat(22, (1, 0.14, 1), 0.007) * side
    inside = over(inside, rgb(0.72, 0.6, 0.5), 0.7 * v.blob([0, -0.03, 0.12], [0.016, 0.01, 0.03]))
    k = sstep(1.35, 0.85, (v.x / 0.039) ** 2 + ((v.y - v.my) / 0.021) ** 2)
    gums = over(inside, rgb(0.42, 0.06, 0.06), k)
    inside = v.teeth(gums, k, np.full_like(v.x, v.my), 0.0135, 0.0076, rgb(0.84, 0.76, 0.56), 8)
    inside = over(inside, rgb(0.02, 0.0, 0.0), sstep(0.4, 0.9, v.blob([0.008, 0.06, 0.135], [0.006, 0.008, 0.03]) + v.blob([-0.008, 0.06, 0.135], [0.006, 0.008, 0.03])))
    c = over(c, rgb(0.3, 0.014, 0.014), 0.55 * sstep(5, 1.2, d + 0.9 * v.noise(0.012, 43, 3)) * v.skin)
    c = v.wound(c, d, inside, 0.45, 7)
    for i in (0, 1):
        c = over(c, v.meat(23, (1, 1, 1)) * 0.9, v.socket(i, 0.0255, 0.0205))
        c = v.dark(c, 0.75 * v.socket(i, 0.0195, 0.0145), rgb(0.03, 0.004, 0.004))
    c = v.eyeball(c, rgb(0.62, 0.55, 0.45), rgb(0.2, 0.24, 0.2), 0.0016, 0.0044, 0.0, 0.9)
    return v.mouth(c, gum=rgb(0.4, 0.05, 0.05), ivory=rgb(0.84, 0.76, 0.56), blood=0.5)


def stalker(v):
    c = v.c * 1.0
    for i in (0, 1):
        c = v.dark(c, v.socket(i, 0.023, 0.019, -0.001), rgb(0.008, 0.006, 0.007))
    red = v.runs([(x, v.my - 0.004) for x in (-0.03, -0.015, 0.0, 0.015, 0.03)], 21, 0.1, 0.0034, 5, 0.006)
    c = over(c, rgb(0.16, 0.008, 0.01), red * 0.9)
    smear = sstep(1.3, 0.3, (v.x / 0.05) ** 2 + ((v.y - v.my) / 0.022) ** 2 + 0.35 * v.noise(0.01, 22, 3)) * sstep(0.07, 0.1, v.z)
    c = over(c, rgb(0.13, 0.008, 0.01), smear * 0.85 * v.on['face'])
    c = v.eyeball(c, rgb(0.008, 0.008, 0.01), rgb(0.01, 0.01, 0.012))
    return v.mouth(c, gum=rgb(0.16, 0.03, 0.03), ivory=rgb(0.7, 0.66, 0.52), blood=0.5)


RECIPES = {f.__name__: f for f in (nurse, clerk, elder, guard, hoodie, courier, lady, worker, stalker)}


def paint(cid):
    v = Canvas(cid)
    c = np.clip(RECIPES[cid](v), 0, 1)
    seam = np.clip(v.mask, 0, 1)
    c = tex.pad(c, seam > 0) if not seam.all() else c
    alpha = 1 - 0.5 * np.clip(v.glow, 0, 1)
    img = (np.dstack([c, alpha]) * 255 + 0.5).astype(np.uint8)
    path = os.path.join(shipped.OUT, f'{cid}_dread.webp')
    Image.fromarray(img, 'RGBA').save(path, 'WEBP', quality=86, method=5, alpha_quality=90, exact=True)
    return f'{cid}: {os.path.getsize(path) / 1e3:.0f} kB'


if __name__ == '__main__':
    with Pool(8) as pool:
        for line in pool.imap(paint, sys.argv[1:] or list(RECIPES)):
            print(line)
