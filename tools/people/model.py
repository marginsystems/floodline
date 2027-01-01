import numpy as np
from PIL import Image, ImageDraw, ImageFont
from kin import unit
import tex
from tex import noise, sstep
from rig import NB, INDEX

ATLAS = 1024


class Atlas:
    def __init__(self, size=ATLAS):
        self.size = size
        self.color = np.full((size, size, 3), 0.5, np.float32)
        self.height = np.zeros((size, size), np.float32)
        self.rough = np.full((size, size), 0.6, np.float32)
        self.metal = np.zeros((size, size), np.float32)
        self.ao = np.ones((size, size), np.float32)
        self.tiles = {}
        self.x = self.y = self.row = 0

    def tile(self, name, w, h, color, height=0.0, rough=0.6, metal=0.0, ao=1.0):
        pad = 4
        if self.x + w + 2 * pad > self.size:
            self.x, self.y, self.row = 0, self.y + self.row, 0
        assert self.y + h + 2 * pad <= self.size, name
        x0, y0 = self.x + pad, self.y + pad
        for arr, val in ((self.color, color), (self.height, height), (self.rough, rough), (self.metal, metal), (self.ao, ao)):
            v = np.broadcast_to(np.asarray(val, np.float32), (h, w) + arr.shape[2:])
            widths = ((pad, pad), (pad, pad)) + ((0, 0),) * (arr.ndim - 2)
            arr[y0 - pad:y0 + h + pad, x0 - pad:x0 + w + pad] = np.pad(v, widths, mode='edge')
        self.tiles[name] = (x0, y0, w, h)
        self.x += w + 2 * pad
        self.row = max(self.row, h + 2 * pad)
        return name

    def uv(self, name, uv):
        x0, y0, w, h = self.tiles[name]
        uv = np.clip(uv, 0, 1)
        return np.stack([(x0 + 1 + uv[..., 0] * (w - 2)) / self.size, 1 - (y0 + 1 + (1 - uv[..., 1]) * (h - 2)) / self.size], -1)

    def maps(self, strength=1.0):
        return dict(color=np.clip(self.color, 0, 1), normal=tex.height_to_normal(self.height, strength),
                    rough=np.clip(self.rough, 0.05, 1), metal=np.clip(self.metal, 0, 1), ao=np.clip(self.ao, 0, 1))


class Model:
    def __init__(self, atlas):
        self.atlas = atlas
        self.P, self.N, self.UV, self.I = [], [], [], []
        self.n = 0
        self.xf = (np.eye(3), np.zeros(3))

    def add(self, P, N, uv, I, tile):
        P, N = np.asarray(P, float), np.asarray(N, float)
        R, t = self.xf
        self.P.append(P @ R.T + t)
        self.N.append(unit(N @ R.T))
        self.UV.append(self.atlas.uv(tile, np.asarray(uv, float)))
        self.I.append(np.asarray(I, int).reshape(-1, 3) + self.n)
        self.n += len(P)

    def grid(self, P, uv, tile, N=None, closed=False, flip=False):
        r, c = P.shape[:2]
        if N is None:
            du = np.gradient(P, axis=1)
            dv = np.gradient(P, axis=0)
            if closed:
                du[:, 0] = du[:, -1] = P[:, 1] - P[:, -2]
            N = np.cross(du, dv)
            bad = np.linalg.norm(N, axis=-1) < 1e-12
            if bad.any():
                N[bad] = dv[bad] if not np.all(np.linalg.norm(dv[bad], axis=-1) == 0) else [0, 1, 0]
            N = unit(N)
            if flip:
                N = -N
        i, j = np.meshgrid(np.arange(r - 1), np.arange(c - 1), indexing='ij')
        a = (i * c + j).ravel()
        I = np.concatenate([np.c_[a, a + 1, a + c + 1], np.c_[a, a + c + 1, a + c]])
        if flip:
            I = I[:, ::-1]
        self.add(P.reshape(-1, 3), N.reshape(-1, 3), uv.reshape(-1, 2), I, tile)

    def box(self, centre, size, tile, bevel=0.005, seg=2, faces=None, R=None, div=1, warp=None):
        h = np.asarray(size, float) / 2
        b = min(bevel, h.min() * 0.95)
        R = np.eye(3) if R is None else R
        centre = np.asarray(centre, float)
        spec = {'+x': (0, 1, 2, -1), '-x': (0, -1, 2, 1), '+y': (1, 1, 0, 1), '-y': (1, -1, 0, 1),
                '+z': (2, 1, 0, 1), '-z': (2, -1, 0, -1)}
        for key, (ax, sg, ua, us) in spec.items():
            n = np.zeros(3); n[ax] = sg
            u = np.zeros(3); u[ua] = us
            v = np.cross(n, u)
            va = int(np.abs(v).argmax())

            def coords(half):
                inner = half - b
                ang = np.linspace(0, np.pi / 4, seg + 1)
                edge = inner + b * np.tan(ang)
                mid = np.linspace(-inner, inner, div + 1)
                return np.unique(np.round(np.r_[-edge[::-1], mid, edge], 7))
            cu, cv = coords(h[ua]), coords(h[va])
            U, V = np.meshgrid(cu, cv)
            Q = n * h[ax] + U[..., None] * u + V[..., None] * v
            core = np.clip(Q, -(h - b), h - b)
            N = unit(Q - core)
            P = core + N * b
            if warp is not None:
                e = 1e-3
                J = np.stack([(warp(P + d * e) - warp(P - d * e)) / (2 * e) for d in np.eye(3)], -1)
                N = unit(np.einsum('...ji,...j->...i', np.linalg.inv(J), N))
                P = warp(P)
            uv = np.stack([(U / h[ua] + 1) / 2, (V / h[va] + 1) / 2], -1)
            t = (faces or {}).get(key, tile)
            self.grid(P @ R.T + centre, uv, t, N @ R.T)

    def tube(self, path, radius, tile, sides=12, caps=True, aspect=1.0, up=None):
        path = np.asarray(path, float)
        m = len(path)
        rad = np.broadcast_to(np.asarray(radius, float), (m,))
        d = unit(np.gradient(path, axis=0))
        ref = np.array(up if up is not None else ([1, 0, 0] if abs(d[0, 0]) < 0.9 else [0, 1, 0]), float)
        nrm = unit(ref - d[0] * (ref @ d[0]))
        rings, nors = [], []
        ang = np.linspace(0, 2 * np.pi, sides + 1)
        for i in range(m):
            nrm = unit(nrm - d[i] * (nrm @ d[i]))
            bi = np.cross(d[i], nrm)
            o = np.cos(ang)[:, None] * nrm + np.sin(ang)[:, None] * bi * aspect
            rings.append(path[i] + o * rad[i])
            nors.append(unit(np.cos(ang)[:, None] * nrm * aspect + np.sin(ang)[:, None] * bi))
        P, N = np.array(rings), np.array(nors)
        L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]
        uv = np.stack(np.meshgrid(np.linspace(0, 1, sides + 1), L / max(L[-1], 1e-9)), -1)
        self.grid(P, uv, tile, N)
        if caps:
            for i, s in ((0, -1), (m - 1, 1)):
                if rad[i] < 1e-5:
                    continue
                ring = P[i, :-1]
                C = np.vstack([path[i], ring])
                cuv = np.vstack([[0.5, 0.5], 0.5 + 0.5 * np.c_[np.cos(ang[:-1]), np.sin(ang[:-1])]])
                k = np.arange(sides)
                I = np.c_[np.zeros(sides, int), 1 + k, 1 + (k + 1) % sides]
                if s < 0:
                    I = I[:, ::-1]
                self.add(C, np.repeat(d[i][None] * s, sides + 1, 0), cuv, I, tile)

    def lathe(self, profile, tile, sides=16, R=None, at=(0, 0, 0), caps=True):
        pr = np.asarray(profile, float)
        R = np.eye(3) if R is None else R
        path = np.c_[np.zeros(len(pr)), pr[:, 1], np.zeros(len(pr))] @ R.T + at
        self.tube(path, pr[:, 0], tile, sides, caps)

    def arrays(self):
        return np.concatenate(self.P), np.concatenate(self.N), np.concatenate(self.UV), np.concatenate(self.I)

    def skinned(self, bone, R, t):
        P, N, UV, I = self.arrays()
        W = np.zeros((len(P), NB))
        W[:, INDEX[bone]] = 1
        return dict(P=P @ R.T + t, N=unit(N @ R.T), uv=UV, I=I, W=W)


def arc(points, n=8):
    from scipy.interpolate import splprep, splev
    p = np.asarray(points, float)
    k = min(3, len(p) - 1)
    tck, _ = splprep(p.T, s=0, k=k)
    return np.array(splev(np.linspace(0, 1, n * (len(p) - 1)), tck)).T


def canvas(w, h):
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    return x / (w - 1), y / (h - 1)


def edge_dist(w, h):
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    return np.minimum(np.minimum(x, w - 1 - x), np.minimum(y, h - 1 - y))


def col(c):
    return np.array(c, np.float32)


def leather(w, h, base, seed=0, rough=0.45, stitch=True, wear=1.0):
    grain = noise((h, w), 5, seed, 2)
    cells = np.abs(noise((h, w), 9, seed + 1, 1))
    big = noise((h, w), w / 3, seed + 2, 4)
    e = edge_dist(w, h)
    worn = sstep(w * 0.08, 0, e + big * 6) * wear
    scuff = sstep(1.3, 2.2, noise((h, w), w / 6, seed + 3, 4)) * wear
    c = col(base) * (1 + 0.1 * big + 0.06 * grain)[..., None]
    c = c + (worn * 0.5 + scuff * 0.35)[..., None] * (col(base) * 0.8 + 0.04)
    hgt = grain * 0.12 - cells * 0.2 + big * 0.6
    r = rough + 0.06 * grain + 0.05 * big + 0.12 * scuff - 0.08 * worn
    ao = np.ones((h, w), np.float32)
    if stitch:
        y, x = np.mgrid[0:h, 0:w]
        inset = max(8, int(min(w, h) * 0.05))
        line = np.abs(e - inset) < 1.3
        dash = ((x + y) // 5) % 2 == 0
        st = (line & dash).astype(np.float32)
        groove = np.exp(-((e - inset) / 2.5) ** 2)
        c = c * (1 - st[..., None] * 0.6) + st[..., None] * 0.6 * (col(base) * 1.8 + 0.12)
        hgt = hgt - groove * 1.5 + st * 1.5
        ao = ao - groove * 0.3
    return c, hgt, r, 0.0, ao


def metal(w, h, base=(0.72, 0.6, 0.38), seed=0, rough=0.32):
    br = noise((h, w), 20, seed, 2, aniso=(0.08, 3))
    big = noise((h, w), w / 2, seed + 1, 3)
    c = col(base) * (1 + 0.06 * br + 0.1 * big)[..., None]
    return c, br * 0.15, rough + 0.05 * br + 0.08 * big, 1.0, 1.0


def wood(w, h, base=(0.32, 0.17, 0.08), seed=0, rough=0.38):
    g = noise((h, w), 30, seed, 4, aniso=(8, 0.25))
    rings = np.sin(g * 5) * 0.5
    c = col(base) * (1 + 0.18 * rings + 0.1 * g)[..., None]
    return c, rings * 0.3 + g * 0.2, rough + 0.05 * g, 0.0, 1.0


def plain(w, h, base, seed=0, rough=0.6, var=0.06, bump=0.3, scale=8):
    n = noise((h, w), scale, seed, 3)
    big = noise((h, w), max(w, h) / 3, seed + 5, 3)
    return col(base) * (1 + var * n + var * big)[..., None], n * bump, rough + 0.05 * n, 0.0, 1.0


def font(size):
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def draw_layer(w, h, fn):
    im = Image.new('L', (w, h), 0)
    fn(ImageDraw.Draw(im))
    return np.asarray(im).astype(np.float32) / 255
