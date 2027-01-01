import json
import math
import struct

import numpy as np

F = np.float64


def roty(deg):
    a = math.radians(deg)
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])


def rotx(deg):
    a = math.radians(deg)
    c, s = math.cos(a), math.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])


def rotz(deg):
    a = math.radians(deg)
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])


def aim(d):
    y = np.asarray(d, F) / np.linalg.norm(d)
    u = np.array([0, 0, 1.0]) if abs(y[1]) > 0.9 else np.array([0, 1.0, 0])
    x = np.cross(y, u)
    x /= np.linalg.norm(x)
    return np.stack([x, y, np.cross(x, y)], 1)


class Part:
    def __init__(self, p, n, uv, l, f, density=1.0):
        self.p, self.n, self.uv, self.l = (np.asarray(a, F) for a in (p, n, uv, l))
        self.f = np.asarray(f, np.int64).reshape(-1, 3)
        self.density = density
        a, b, c = (self.p[self.f[:, i]] for i in range(3))
        g = np.cross(b - a, c - a)
        keep = np.linalg.norm(g, axis=1) > 1e-12
        self.f, g = self.f[keep], g[keep]
        flip = (g * self.n[self.f].sum(1)).sum(1) < 0
        self.f[flip] = self.f[flip][:, ::-1]


def sheet(o, du, dv, nu=1, nv=1):
    o, du, dv = (np.asarray(a, F) for a in (o, du, dv))
    lu, lv = np.linalg.norm(du), np.linalg.norm(dv)
    n = np.cross(du, dv) / (lu * lv)
    a, b = np.meshgrid(np.linspace(0, 1, nu + 1), np.linspace(0, 1, nv + 1))
    a, b = a.ravel(), b.ravel()
    l = np.stack([a * lu, b * lv], 1)
    w = nu + 1
    i, j = np.meshgrid(np.arange(nu), np.arange(nv))
    k = (j * w + i).ravel()
    f = np.concatenate([np.stack([k, k + 1, k + w + 1], 1), np.stack([k, k + w + 1, k + w], 1)])
    return Part(o + a[:, None] * du + b[:, None] * dv, np.tile(n, (len(a), 1)), l.copy(), l, f)


def planar_uv(part, offset=(0, 0)):
    n = part.n[0]
    ax = int(np.argmax(np.abs(n)))
    s = 1 if n[ax] > 0 else -1
    p = part.p
    if ax == 0:
        uv = np.stack([-s * p[:, 2], p[:, 1]], 1)
    elif ax == 1:
        uv = np.stack([p[:, 0], -s * p[:, 2]], 1)
    else:
        uv = np.stack([s * p[:, 0], p[:, 1]], 1)
    part.uv = uv + np.asarray(offset)
    return part


def box(lo, hi, skip='', bevel=0.0):
    lo, hi = np.minimum(lo, hi).astype(F), np.maximum(lo, hi).astype(F)
    size = hi - lo
    parts = []
    b = min(bevel, size.min() * 0.3)
    for ax in range(3):
        for s in (-1, 1):
            key = 'xyz'[ax] if s < 0 else 'XYZ'[ax]
            if key in skip:
                continue
            ua, va = [(2, 1), (0, 2), (0, 1)][ax]
            o = lo.copy()
            o[ax] = hi[ax] if s > 0 else lo[ax]
            du, dv = np.zeros(3), np.zeros(3)
            du[ua], dv[va] = size[ua], size[va]
            if np.cross(du, dv)[ax] * s < 0:
                o = o + du
                du = -du
            if b <= 1e-5:
                parts.append(sheet(o, du, dv))
                continue
            lu, lv = np.linalg.norm(du), np.linalg.norm(dv)
            eu, ev = du / lu, dv / lv
            n = np.cross(eu, ev)
            us, vs = [0, b, lu - b, lu], [0, b, lv - b, lv]
            P, N, L = [], [], []
            for j, v in enumerate(vs):
                for i, u in enumerate(us):
                    iu, iv = (-1 if i == 0 else 1 if i == 3 else 0), (-1 if j == 0 else 1 if j == 3 else 0)
                    q = o + eu * u + ev * v
                    nn = n.copy()
                    if iu or iv:
                        q = q - (n + eu * iu + ev * iv) * b * 0.4
                        nn = n + eu * iu + ev * iv
                        nn = nn / np.linalg.norm(nn)
                    P.append(q)
                    N.append(nn)
                    L.append((u, v))
            f = []
            for j in range(3):
                for i in range(3):
                    k = j * 4 + i
                    f += [(k, k + 1, k + 5), (k, k + 5, k + 4)]
            parts.append(Part(P, N, L, L, f))
    return parts


def lathe(profile, seg=16, arc=1.0):
    q = np.asarray(profile, F)
    d = np.diff(q, axis=0)
    ln = np.linalg.norm(d, axis=1) + 1e-9
    nr = np.stack([d[:, 1], -d[:, 0]], 1) / ln[:, None]
    along = np.concatenate([[0], np.cumsum(ln)])
    rm = max(q[:, 0].max(), 0.01)
    hard = [True] + [nr[i - 1] @ nr[i] < 0.75 for i in range(1, len(d))] + [True]
    an = np.linspace(0, 2 * math.pi * arc, seg + 1)
    cs, sn = np.cos(an), np.sin(an)
    parts = []
    start = 0
    for end in range(1, len(q)):
        if not hard[end]:
            continue
        P, N, L = [], [], []
        for i in range(start, end + 1):
            nn = nr[i] if i == start else nr[i - 1] if i == end else nr[i - 1] + nr[i]
            nn = nn / np.linalg.norm(nn)
            r, y = q[i]
            P.append(np.stack([r * cs, np.full_like(cs, y), r * sn], 1))
            N.append(np.stack([nn[0] * cs, np.full_like(cs, nn[1]), nn[0] * sn], 1))
            L.append(np.stack([an * rm, np.full_like(cs, along[i] - along[start])], 1))
        w = seg + 1
        f = []
        for i in range(end - start):
            for j in range(seg):
                k = i * w + j
                f += [(k, k + w, k + w + 1), (k, k + w + 1, k + 1)]
        L = np.concatenate(L)
        parts.append(Part(np.concatenate(P), np.concatenate(N), L.copy(), L, f))
        start = end
    return parts


def rod(a, b, r, seg=12, caps=True, r2=None):
    a, b = np.asarray(a, F), np.asarray(b, F)
    h = np.linalg.norm(b - a)
    r2 = r if r2 is None else r2
    prof = [(r, 0), (r2, h)]
    if caps:
        prof = [(0, 0)] + prof + [(0, h)]
    return move(lathe(prof, seg), a, aim(b - a))


def tube(path, r, seg=10):
    q = np.asarray(path, F)
    t = np.gradient(q, axis=0)
    t /= np.linalg.norm(t, axis=1, keepdims=True)
    x = np.cross(t[0], [0, 1, 0])
    if np.linalg.norm(x) < 0.1:
        x = np.cross(t[0], [1, 0, 0])
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))])
    an = np.linspace(0, 2 * math.pi, seg + 1)
    P, N, L = [], [], []
    for i in range(len(q)):
        x = x - t[i] * (x @ t[i])
        x /= np.linalg.norm(x)
        y = np.cross(t[i], x)
        d = np.cos(an)[:, None] * x + np.sin(an)[:, None] * y
        P.append(q[i] + d * r)
        N.append(d)
        L.append(np.stack([an * r, np.full_like(an, s[i])], 1))
    w = seg + 1
    f = [(i * w + j, i * w + j + 1, (i + 1) * w + j + 1) for i in range(len(q) - 1) for j in range(seg)]
    f += [(i * w + j, (i + 1) * w + j + 1, (i + 1) * w + j) for i in range(len(q) - 1) for j in range(seg)]
    L = np.concatenate(L)
    return [Part(np.concatenate(P), np.concatenate(N), L.copy(), L, f)]


def bend(path, radius=0.1, steps=5):
    q = [np.asarray(p, F) for p in path]
    out = [q[0]]
    for i in range(1, len(q) - 1):
        a, b, c = q[i - 1], q[i], q[i + 1]
        u, v = a - b, c - b
        lu, lv = np.linalg.norm(u), np.linalg.norm(v)
        t = min(radius, lu * 0.45, lv * 0.45)
        u, v = u / lu, v / lv
        for s in np.linspace(0, 1, steps + 1):
            out.append((1 - s) ** 2 * (b + u * t) + 2 * s * (1 - s) * b + s * s * (b + v * t))
    return np.array(out + [q[-1]])


def pillow(size, seed=0, nu=16, nv=10, power=0.55):
    rng = np.random.default_rng(seed)
    ph = rng.random(4) * 6
    th = np.linspace(0, 2 * math.pi, nu + 1)
    fi = np.linspace(-math.pi / 2, math.pi / 2, nv + 1)
    T, Fi = np.meshgrid(th, fi)
    sp = lambda x, e: np.sign(x) * np.abs(x) ** e
    x = sp(np.cos(Fi), power) * sp(np.cos(T), power)
    z = sp(np.cos(Fi), power) * sp(np.sin(T), power)
    y = sp(np.sin(Fi), 0.8)
    wob = 1 + 0.05 * np.sin(3 * T + ph[0]) * np.cos(Fi) + 0.04 * np.sin(5 * T + ph[1] + 2 * Fi) * np.cos(Fi)
    h = np.asarray(size, F) / 2
    P = np.stack([x * h[0] * wob, y * h[1] * (1 + 0.1 * np.sin(2 * T + ph[2]) * np.cos(Fi)), z * h[2] * wob], -1)
    P[P[..., 1] < -0.6 * h[1], 1] = -0.6 * h[1] + (P[P[..., 1] < -0.6 * h[1], 1] + 0.6 * h[1]) * 0.4
    du = np.roll(P, -1, 1) - np.roll(P, 1, 1)
    du[:, 0] = du[:, -1] = P[:, 1] - P[:, -2]
    dv = np.gradient(P, axis=0)
    N = np.cross(dv, du)
    N /= np.linalg.norm(N, axis=-1, keepdims=True) + 1e-12
    N *= np.sign((N * P).sum(-1, keepdims=True) + 1e-12)
    N[0], N[-1] = (0, -1, 0), (0, 1, 0)
    circ = 2 * (size[0] + size[2]) * 0.9
    L = np.stack([T / (2 * math.pi) * circ, (Fi / math.pi + 0.5) * (size[1] + min(size[0], size[2]))], -1)
    w = nu + 1
    f = []
    for i in range(nv):
        for j in range(nu):
            k = i * w + j
            f += [(k, k + 1, k + w + 1), (k, k + w + 1, k + w)]
    L = L.reshape(-1, 2)
    return [Part(P.reshape(-1, 3), N.reshape(-1, 3), L + rng.random(2), L, f)]


def move(parts, at=(0, 0, 0), R=None):
    for p in parts:
        if R is not None:
            p.p = p.p @ R.T
            p.n = p.n @ R.T
        p.p = p.p + np.asarray(at, F)
    return parts


class World:
    def __init__(self):
        self.parts = {}
        self.solids = []
        self.lights = []
        self.rng = np.random.default_rng(3)
        self.frame = (np.zeros(3), np.eye(3))

    def add(self, mat, parts, density=1.0, world_uv=False, jitter=True):
        if isinstance(parts, Part):
            parts = [parts]
        at, R = self.frame
        off = self.rng.random(2) * 3 if jitter else (0, 0)
        for p in parts:
            if not len(p.f):
                continue
            if world_uv == 'local':
                planar_uv(p, off)
            move([p], at, R)
            if world_uv is True:
                planar_uv(p)
            elif world_uv is False:
                p.uv = p.uv + off
            p.density = density
            self.parts.setdefault(mat, []).append(p)
        return parts

    def solid(self, lo, hi):
        at, R = self.frame
        c = np.array([[x, y, z] for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])]) @ R.T + at
        self.solids.append((c.min(0), c.max(0)))

    def light(self, group, kind, at, color, watts, size=0.1, look=None, rect=None, spread=180):
        self.lights.append(dict(group=group, kind=kind, at=at, color=color, watts=watts, size=size, look=look, rect=rect, spread=spread))


def pack(world, tiles, size=2048, pad=4, least=4):
    charts = [p for m, ps in world.parts.items() if not m.startswith('lamp_') for p in ps]
    ext = []
    for p in charts:
        p.l = p.l - p.l.min(0)
        ext.append(p.l.max(0))
    ext = np.array(ext)
    dens = np.array([p.density for p in charts])

    def attempt(scale):
        dims = np.maximum(least, np.ceil(ext * (dens * scale)[:, None])).astype(int)
        swap = dims[:, 1] > dims[:, 0]
        w = np.where(swap, dims[:, 1], dims[:, 0]) + 2 * pad
        h = np.where(swap, dims[:, 0], dims[:, 1]) + 2 * pad
        if w.max() > size or (w * h).sum() > size * size:
            return None
        pos = np.zeros((len(w), 2), int)
        shelves = []
        top = 0
        for i in np.lexsort((-w, -h)):
            for sh in shelves:
                if sh[0] + w[i] <= size and h[i] <= sh[2] and (h[i] * 2 >= sh[2] or sh[2] < 24):
                    pos[i] = (sh[0], sh[1])
                    sh[0] += w[i]
                    break
            else:
                if top + h[i] > size:
                    return None
                pos[i] = (0, top)
                shelves.append([w[i], top, h[i]])
                top += h[i]
        return dims, swap, pos

    lo, hi = 10.0, 400.0
    best = None
    for _ in range(14):
        mid = (lo + hi) / 2
        r = attempt(mid)
        if r is None:
            hi = mid
        else:
            lo, best = mid, r
    dims, swap, pos = best
    rects = []
    for i, p in enumerate(charts):
        t = p.l / np.maximum(ext[i], 1e-6) * (dims[i] - 1)
        d = dims[i]
        if swap[i]:
            t, d = t[:, ::-1], d[::-1]
        x, y = pos[i] + pad
        p.l = (np.array([x, y]) + 0.5 + t) / size
        rects.append((int(x), int(y), int(d[0]), int(d[1])))
    meshes = {}
    for m, ps in world.parts.items():
        tile = np.array(tiles.get(m, (1, 1)))
        off, fs = 0, []
        for p in ps:
            fs.append(p.f + off)
            off += len(p.p)
        uv = np.concatenate([p.uv for p in ps]) / tile
        meshes[m] = dict(p=np.concatenate([p.p for p in ps]), n=np.concatenate([p.n for p in ps]),
                         uv=np.stack([uv[:, 0], 1 - uv[:, 1]], 1),
                         l=np.concatenate([p.l for p in ps]) if not m.startswith('lamp_') else np.zeros((off, 2)),
                         f=np.concatenate(fs))
    return meshes, rects, lo


def write_glb(path, meshes, tex, glow, strength):
    blob = bytearray()
    views, acc, gm, nodes, mats, images, textures = [], [], [], [], [], [], []

    def view(data, target=None):
        while len(blob) % 4:
            blob.append(0)
        v = dict(buffer=0, byteOffset=len(blob), byteLength=len(data))
        if target:
            v['target'] = target
        blob.extend(data)
        views.append(v)
        return len(views) - 1

    def accessor(a, kind):
        a = np.ascontiguousarray(a, np.float32)
        acc.append(dict(bufferView=view(a.tobytes(), 34962), componentType=5126, count=len(a), type=kind,
                        min=[float(x) for x in a.min(0)], max=[float(x) for x in a.max(0)]))
        return len(acc) - 1

    def image(file, name):
        images.append(dict(name=name, mimeType='image/jpeg', bufferView=view(open(file, 'rb').read())))
        textures.append(dict(source=len(images) - 1, sampler=0))
        return dict(index=len(textures) - 1)

    tris = 0
    for name, m in meshes.items():
        if name in glow:
            t = image(glow[name], name)
            mat = dict(name=name, pbrMetallicRoughness=dict(baseColorTexture=t, baseColorFactor=[0.2, 0.2, 0.2, 1], metallicFactor=0, roughnessFactor=0.4),
                       emissiveTexture=t, emissiveFactor=[1, 1, 1],
                       extensions={'KHR_materials_emissive_strength': {'emissiveStrength': strength[name]}})
        else:
            d = tex[name]
            mat = dict(name=name, pbrMetallicRoughness=dict(baseColorTexture=image(d['diff'], name + '_diff'),
                                                            metallicRoughnessTexture=image(d['arm'], name + '_arm'),
                                                            metallicFactor=1, roughnessFactor=1),
                       normalTexture=image(d['nor'], name + '_nor'))
        mats.append(mat)
        n = m['n'] / np.linalg.norm(m['n'], axis=1, keepdims=True)
        attrs = dict(POSITION=accessor(m['p'], 'VEC3'), NORMAL=accessor(n, 'VEC3'), TEXCOORD_0=accessor(m['uv'], 'VEC2'), TEXCOORD_1=accessor(m['l'], 'VEC2'))
        idx = np.ascontiguousarray(m['f'].ravel(), np.uint32)
        acc.append(dict(bufferView=view(idx.tobytes(), 34963), componentType=5125, count=len(idx), type='SCALAR'))
        gm.append(dict(name=name, primitives=[dict(attributes=attrs, indices=len(acc) - 1, material=len(mats) - 1)]))
        nodes.append(dict(name=name, mesh=len(gm) - 1))
        tris += len(m['f'])
    while len(blob) % 4:
        blob.append(0)
    g = dict(asset=dict(version='2.0', generator='floodline-lift tools/bake'), extensionsUsed=['KHR_materials_emissive_strength'],
             scene=0, scenes=[dict(nodes=list(range(len(nodes))))], nodes=nodes, meshes=gm, materials=mats, images=images,
             textures=textures, samplers=[dict(magFilter=9729, minFilter=9987, wrapS=10497, wrapT=10497)],
             accessors=acc, bufferViews=views, buffers=[dict(byteLength=len(blob))])
    j = json.dumps(g, separators=(',', ':')).encode()
    j += b' ' * (-len(j) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(j) + len(blob)))
        f.write(struct.pack('<I4s', len(j), b'JSON') + j)
        f.write(struct.pack('<I4s', len(blob), b'BIN\0') + bytes(blob))
    return tris
