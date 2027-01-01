import numpy as np
from kin import Z, unit, deg
from tex import noise, sstep
from model import Atlas, Model, arc, canvas, edge_dist, col, leather, metal, wood, plain, font, draw_layer


def briefcase():
    A = Atlas()
    base = (0.20, 0.105, 0.06)
    A.tile('face', 500, 370, *leather(500, 370, base, 1))
    A.tile('side', 120, 370, *leather(120, 370, base, 2, stitch=False))
    A.tile('top', 500, 120, *leather(500, 120, base, 3, stitch=False))
    A.tile('trim', 240, 120, *leather(240, 120, (0.13, 0.07, 0.04), 4, 0.4, False))
    A.tile('brass', 120, 120, *metal(120, 120, (0.75, 0.62, 0.38), 5))
    A.tile('dark', 60, 60, *plain(60, 60, (0.04, 0.03, 0.03), 6))
    M = Model(A)
    L, H, D, r = 0.42, 0.31, 0.095, 0.012
    top = -0.045
    c = np.array([0, top - H / 2, 0])
    bulge = lambda P: P * [1, 1, 1] + np.stack([np.sign(P[..., 0]) * 0.006 * np.clip(1 - (P[..., 1] / (H / 2)) ** 2, 0, 1) *
                                                 np.clip(1 - (P[..., 2] / (L / 2)) ** 2, 0, 1) * np.clip((np.abs(P[..., 0]) - (D / 2 - 0.01)) / 0.01, 0, 1),
                                                 0 * P[..., 0], 0 * P[..., 0]], -1)
    M.box(c, (D, H, L), 'top', 0.016, 3, {'+x': 'face', '-x': 'face', '+z': 'side', '-z': 'side'}, div=6, warp=bulge)
    M.box(c, (0.008, H + 0.004, L + 0.004), 'dark', 0.003, 1)
    for s in (-1, 1):
        M.box(c + [s * 0.012, 0, 0], (0.006, H + 0.006, L + 0.006), 'trim', 0.002, 1)
        M.box((0.0, top + 0.004, s * 0.075), (0.03, 0.012, 0.03), 'trim', 0.004, 2)
        M.tube([(0, top + 0.008, s * 0.075), (0, top + 0.02, s * 0.075)], 0.008, 'brass', 10)
        M.box((0, top + 0.003, s * 0.15), (0.04, 0.01, 0.035), 'brass', 0.003, 2)
        M.box((-D / 2 - 0.002, top - 0.03, s * 0.15), (0.008, 0.045, 0.03), 'brass', 0.003, 2)
        M.box((-D / 2 - 0.006, top - 0.035, s * 0.15), (0.004, 0.012, 0.012), 'dark', 0.001, 1)
        for sx in (-1, 1):
            M.box((sx * 0.025, top - H - 0.003, s * 0.16), (0.015, 0.008, 0.02), 'brass', 0.003, 1)
    path = arc([(0, top + 0.015, -0.075), (0, -0.012, -0.068), (0, 0, -0.045), (0, 0.001, 0), (0, 0, 0.045),
                (0, -0.012, 0.068), (0, top + 0.015, 0.075)], 6)
    rad = r * (0.75 + 0.25 * sstep(0.08, 0.05, np.abs(path[:, 2])))
    M.tube(path, rad, 'trim', 12)
    return dict(model=M, radius=r, name='briefcase', bounds=(c - [D / 2, H / 2, L / 2], c + [D / 2, H / 2, L / 2]))


def handbag():
    A = Atlas()
    base = (0.24, 0.10, 0.08)
    A.tile('face', 440, 330, *leather(440, 330, base, 11, 0.4, wear=0.6))
    A.tile('side', 160, 330, *leather(160, 330, (0.2, 0.085, 0.07), 12, 0.42, False, 0.6))
    A.tile('flap', 440, 200, *leather(440, 200, (0.22, 0.09, 0.075), 13, 0.38, wear=0.5))
    A.tile('trim', 200, 100, *leather(200, 100, (0.16, 0.07, 0.055), 14, 0.4, False))
    A.tile('gold', 100, 100, *metal(100, 100, (0.85, 0.7, 0.42), 15, 0.28))
    M = Model(A)
    L, H, D = 0.28, 0.2, 0.1
    top = -0.11
    c = np.array([0, top - H / 2, 0])

    def shape(P):
        t = (P[..., 1] / (H / 2) + 1) / 2
        Q = P.copy()
        Q[..., 0] *= 1.15 - 0.45 * t + 0.12 * np.sin(np.pi * t)
        Q[..., 2] *= 1.0 - 0.16 * t
        return Q
    M.box(c, (D, H, L), 'side', 0.03, 4, {'+x': 'face', '-x': 'face'}, div=6, warp=shape)
    M.box((0, top - 0.004, 0), (D * 0.74, 0.02, L * 0.86), 'flap', 0.009, 2)
    M.box((D * 0.43, top - 0.05, 0), (0.012, 0.1, L * 0.8), 'flap', 0.006, 2, R=deg(Z, 7))
    M.box((D * 0.5, top - 0.1, 0), (0.012, 0.03, 0.04), 'gold', 0.004, 2, R=deg(Z, 7))
    for sx in (-1, 1):
        x = sx * 0.03
        path = arc([(x, top, -0.075), (x * 0.9, top + 0.05, -0.07), (sx * 0.008, -0.03, -0.05), (sx * 0.006, 0, -0.02),
                    (sx * 0.006, 0.002, 0), (sx * 0.006, 0, 0.02), (sx * 0.008, -0.03, 0.05), (x * 0.9, top + 0.05, 0.07),
                    (x, top, 0.075)], 5)
        M.tube(path, 0.0065, 'trim', 10)
        for s in (-1, 1):
            ang = np.linspace(0, 2 * np.pi, 13)
            ring = np.c_[np.full(13, x), top + 0.008 + 0.011 * np.cos(ang), s * 0.075 + 0.011 * np.sin(ang)]
            M.tube(ring, 0.0028, 'gold', 6, caps=False)
    return dict(model=M, radius=0.011, name='handbag', bounds=(c - [D * 0.6, H / 2, L / 2], c + [D * 0.6, H / 2, L / 2]))


def cane(length=0.86):
    A = Atlas()
    A.tile('wood', 128, 1000, *wood(128, 1000, (0.30, 0.15, 0.07), 21))
    A.tile('grip', 128, 400, *wood(128, 400, (0.22, 0.11, 0.05), 22, 0.3))
    A.tile('brass', 100, 100, *metal(100, 100, (0.7, 0.6, 0.4), 23))
    A.tile('rubber', 100, 100, *plain(100, 100, (0.05, 0.05, 0.05), 24, 0.8))
    M = Model(A)
    r = 0.014
    z0 = 0.07
    bend = arc([(0, -0.09, z0), (0, -0.045, z0), (0, -0.01, z0 - 0.012), (0, 0, z0 - 0.04), (0, 0, 0),
                (0, -0.002, -0.05), (0, -0.012, -0.07), (0, -0.018, -0.074)], 6)
    rad = np.interp(np.arange(len(bend)), [0, 8, len(bend) - 8, len(bend) - 1], [0.0125, r, r, r * 0.6])
    M.tube(bend, rad, 'grip', 14)
    ys = np.linspace(-0.085, -length + 0.03, 12)
    M.tube(np.c_[0 * ys, ys, 0 * ys + z0], np.linspace(0.0125, 0.0105, 12), 'wood', 14)
    M.lathe([(0.0135, -0.12), (0.0145, -0.117), (0.0145, -0.098), (0.0135, -0.095)], 'brass', 14, at=(0, 0, z0))
    M.lathe([(0.012, -length), (0.015, -length + 0.004), (0.014, -length + 0.03), (0.0115, -length + 0.04)], 'rubber', 14, at=(0, 0, z0))
    return dict(model=M, radius=r, name='cane', tip=np.array([0, -length, z0]), length=length,
                bounds=(np.array([-0.015, -length, -0.08]), np.array([0.015, 0.015, z0 + 0.015])))


def paper(w, h, seed):
    rng = np.random.default_rng(seed)

    def ink(d):
        d.rectangle([20, 18, w - 20, 60], outline=255, width=3)
        d.text((32, 28), 'PATIENT CHART', fill=255, font=font(24))
        y = 80
        for i in range(4):
            d.line([(24, y + 16), (w - 24, y + 16)], fill=120, width=1)
            d.rectangle([24, y + 4, 70, y + 12], fill=160)
            y += 26
        for i in range(9):
            d.line([(24, y), (w - 24, y)], fill=110, width=1)
            y += 28
        for x in (24, 90, 170, 240, w - 24):
            d.line([(x, y - 28 * 9), (x, y - 28)], fill=110, width=1)
        for i in range(8):
            yy = 80 + 104 + i * 28 + 14
            for x0 in (30, 96, 176, 246):
                if rng.random() < 0.8:
                    pts = [(x0 + k * 5, yy + rng.integers(-5, 5)) for k in range(rng.integers(4, 10))]
                    d.line(pts, fill=230, width=2)
    return draw_layer(w, h, ink)


def clipboard():
    A = Atlas()
    A.tile('board', 300, 400, *plain(300, 400, (0.36, 0.25, 0.16), 31, 0.5, 0.08, 0.2, 4))
    w, h = 320, 440
    ink = paper(w, h, 3)
    n = noise((h, w), 60, 32, 3)
    pc = col((0.86, 0.85, 0.80)) * (1 + 0.03 * n)[..., None]
    pc = pc * (1 - 0.8 * ink[..., None]) + ink[..., None] * np.array([0.05, 0.07, 0.15])
    A.tile('paper', w, h, pc, n * 0.5, 0.75)
    A.tile('edge', 60, 60, *plain(60, 60, (0.8, 0.79, 0.75), 33, 0.8))
    A.tile('steel', 120, 120, *metal(120, 120, (0.75, 0.76, 0.78), 34, 0.3))
    A.tile('pen', 60, 60, *plain(60, 60, (0.1, 0.2, 0.5), 35, 0.3))
    M = Model(A)
    W, H, D = 0.23, 0.32, 0.006
    M.box((0, 0, 0), (W, H, D), 'board', 0.0025, 2)
    M.box((0, -0.012, D / 2 + 0.003), (0.21, 0.285, 0.006), 'edge', 0.001, 1, {'+z': 'paper'})
    M.box((0, H / 2 - 0.03, D / 2 + 0.01), (0.11, 0.035, 0.012), 'steel', 0.004, 2)
    M.tube([(-0.05, H / 2 - 0.018, D / 2 + 0.014), (0.05, H / 2 - 0.018, D / 2 + 0.014)], 0.007, 'steel', 10)
    M.tube(arc([(-0.03, H / 2 - 0.015, 0.012), (-0.02, H / 2 + 0.012, 0.01), (0.02, H / 2 + 0.012, 0.01), (0.03, H / 2 - 0.015, 0.012)], 5), 0.0025, 'steel', 6)
    M.tube([(0.07, 0.02, 0.014), (0.075, 0.15, 0.014)], [0.003, 0.005], 'pen', 8)
    return dict(model=M, name='clipboard', size=(W, H, D), bounds=(np.array([-W / 2, -H / 2, -D]), np.array([W / 2, H / 2, D])))


def cardboard(w, h, seed, label=False, tape=None, marks=False):
    n = noise((h, w), 3, seed, 2)
    big = noise((h, w), w / 3, seed + 1, 4)
    x, y = canvas(w, h)
    corr = np.sin(x * w / 2.2) * 0.5
    e = edge_dist(w, h)
    base = col((0.50, 0.39, 0.28))
    c = base * (1 + 0.04 * n + 0.07 * big + 0.015 * corr)[..., None]
    stain = sstep(0.9, 1.6, noise((h, w), w / 4, seed + 2, 4)) * sstep(0.3, 1.0, y)
    c = c * (1 - 0.25 * stain[..., None])
    wear = sstep(10, 0, e + n * 3)
    c = c + wear[..., None] * 0.06
    hgt = n * 0.2 + corr * 0.15 + big * 1.5
    r = 0.82 + 0.04 * n - 0.3 * stain
    ao = 0.8 + 0.2 * sstep(0, 14, e)
    if tape == 'v':
        t = (np.abs(x - 0.5) < 0.09).astype(np.float32)
        if marks == 'short':
            t *= (y < 0.3)
    elif tape == 'h':
        t = (np.abs(y - 0.5) < 0.1).astype(np.float32)
    else:
        t = np.zeros((h, w), np.float32)
    c = c * (1 - t[..., None] * 0.6) + t[..., None] * 0.6 * col((0.52, 0.43, 0.31))
    r = r * (1 - t) + 0.3 * t
    hgt = hgt * (1 - t) + t * 0.8
    if label:
        x0, y0, x1, y1 = int(w * 0.12), int(h * 0.4), int(w * 0.62), int(h * 0.85)
        lab = np.zeros((h, w), np.float32)
        lab[y0:y1, x0:x1] = 1
        rng = np.random.default_rng(seed)

        def ink(d):
            d.rectangle([x0 + 6, y0 + 6, x1 - 6, y1 - 6], outline=255, width=2)
            d.text((x0 + 14, y0 + 12), 'EXPRESS', fill=255, font=font(20))
            for i in range(4):
                d.rectangle([x0 + 14, y0 + 42 + i * 10, x0 + 14 + rng.integers(40, 100), y0 + 46 + i * 10], fill=200)
            xx = x0 + 14
            while xx < x1 - 16:
                bw = int(rng.integers(1, 5))
                d.rectangle([xx, y1 - 36, xx + bw, y1 - 14], fill=255)
                xx += bw + int(rng.integers(2, 5))
        k = draw_layer(w, h, ink)
        lc = col((0.75, 0.74, 0.7)) * (1 - 0.9 * k[..., None])
        c = c * (1 - lab[..., None]) + lc * lab[..., None]
        r = r * (1 - lab) + 0.55 * lab
        hgt = hgt * (1 - lab) + lab
    if marks is True:
        def ink(d):
            for i in range(2):
                cx, cy = w - 90 + i * 40, 70
                d.polygon([(cx, cy - 30), (cx - 14, cy - 10), (cx - 5, cy - 10), (cx - 5, cy + 15), (cx + 5, cy + 15), (cx + 5, cy - 10), (cx + 14, cy - 10)], fill=255)
            d.rectangle([w - 110, 92, w - 30, 98], fill=255)
            d.text((30, 40), 'FRAGILE', fill=255, font=font(30))
        k = draw_layer(w, h, ink) * (0.75 + 0.2 * n).clip(0, 1)
        c = c * (1 - 0.8 * k[..., None]) + k[..., None] * 0.8 * col((0.35, 0.08, 0.06))
    return c, hgt, r, 0.0, ao


def parcel():
    A = Atlas()
    A.tile('front', 400, 280, *cardboard(400, 280, 41, label=True, marks=True))
    A.tile('back', 400, 280, *cardboard(400, 280, 42, marks=True))
    A.tile('top', 400, 300, *cardboard(400, 300, 43, tape='h'))
    A.tile('side', 300, 280, *cardboard(300, 280, 44, tape='v', marks='short'))
    A.tile('bottom', 200, 150, *cardboard(200, 150, 45, tape='h'))
    M = Model(A)
    S = np.array([0.36, 0.25, 0.27])

    def dent(P):
        q = np.clip(P / (S / 2), -1, 1)
        f = 1 - q ** 2
        return P + 0.004 * q * (np.roll(f, 1, -1) * np.roll(f, 2, -1))
    M.box((0, 0, 0), S, 'side', 0.008, 2, {'+z': 'front', '-z': 'back', '+y': 'top', '-y': 'bottom'}, div=6, warp=dent)
    return dict(model=M, name='parcel', size=S, bounds=(-S / 2, S / 2))
