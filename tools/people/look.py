import numpy as np
from scipy import ndimage
import tex
import face
from tex import sstep, lum, sat, noise3
from rig import NAMES

SIZE = 1024
MAP = 512


def tris_of(body, mat):
    return body.tm == body.mats.index(mat)


def surface_map(body, mat, extra=None, size=MAP):
    sel = tris_of(body, mat)
    tv = body.tv[sel]
    attrs = [body.V[tv], body.tnor[sel]]
    if extra is not None:
        attrs.append(extra[tv])
    img, mask = tex.raster(body.tuv[sel], np.concatenate(attrs, -1), size)
    return tex.pad(img, mask), mask


def grade(c, k=0.78, gain=0.94):
    c = sat(c, k) * gain
    c = np.where(c > 0.6, 0.6 + (c - 0.6) * 0.6, c)
    c = c * np.array([0.985, 1.0, 1.01], np.float32)
    return np.clip(c, 0, 1)


def read_set(files, part):
    c = tex.load(files[part + '_color'], SIZE)
    n = tex.load(files[part + '_normal'], SIZE)
    s = tex.load(files[part + '_specular'], SIZE)[..., 1]
    v = tex.unpack(n)
    if tex.is_directx(n):
        v[..., 1] *= -1
    return c, v, s


def bone_share(body, keys):
    ids = [i for i, n in enumerate(NAMES) if any(k in n for k in keys)]
    return body.W[:, ids].sum(1)


def body_maps(body, files, seed=1, wet=1.0, k=0.78):
    c, n, s = read_set(files, 'body')
    hand = bone_share(body, ['Hand'])
    foot = bone_share(body, ['Foot', 'ToeBase'])
    sm, mask = surface_map(body, 'body', np.c_[hand, foot])
    P = sm[..., :3]
    big = noise3(P, 0.25, seed, 3)
    fine = noise3(P * [1, 0.35, 1], 0.08, seed + 1, 3)
    low = sstep(0.75, 0.05, P[..., 1] + 0.12 * big)
    damp = np.clip(0.35 + 0.25 * big + 0.15 * fine + 0.6 * low, 0, 1) * wet
    up = lambda a: tex.resize(a.astype(np.float32), SIZE)
    damp, hand, foot = up(damp), up(sm[..., 6]), up(sm[..., 7])
    skin = hand
    ref = max(0.3, float(np.percentile(s, 98)))
    gloss = np.clip(s / ref, 0, 1)
    detail = lum(c) - ndimage.gaussian_filter(lum(c), 6)
    rough = 0.86 - 0.3 * gloss - 0.2 * damp * (1 - skin) + detail * 0.5
    rough = rough * (1 - foot) + np.minimum(rough, 0.5 - 0.15 * gloss) * foot
    rough = rough * (1 - skin) + (0.55 - 0.08 * damp) * skin
    rough = np.clip(rough, 0.35, 0.95)
    col = grade(c, k)
    col = col * (1 - 0.16 * damp * (1 - skin))[..., None]
    grime = up(low * sstep(-1.0, 2.0, fine))
    col = col * (1 - 0.18 * grime[..., None]) + grime[..., None] * np.array([0.02, 0.017, 0.013])
    return dict(color=np.clip(col, 0, 1), normal=n, rough=rough, metal=np.zeros_like(rough))


def extra_maps(files, part, k=0.78):
    c, n, s = read_set(files, part)
    gloss = np.clip(s / 0.5, 0, 1)
    rough = np.clip(0.6 - 0.25 * gloss, 0.35, 0.8)
    return dict(color=grade(c, k), normal=n, rough=rough, metal=np.zeros_like(rough))


def head_regions(body):
    sm, mask = surface_map(body, 'head', np.c_[(body.eye > 0.5).astype(float), body.weight('Jaw')])
    P = sm[..., :3]
    m = body.marks
    mouth = (m['MUpperLip'] + m['MBottomLip']) / 2
    sel = tris_of(body, 'head')
    tv = body.tv[sel]
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    tuv = body.tuv[sel]
    key = np.unique(np.round(tuv.reshape(-1, 2) * 4096).astype(np.int64), axis=0, return_inverse=True)[1].ravel()
    e = key.reshape(-1, 3)
    nv = key.max() + 1
    g = coo_matrix((np.ones(e.size), (e.ravel(), np.roll(e, 1, 1).ravel())), shape=(nv, nv))
    _, lab = connected_components(g, directed=False)
    tl = lab[e[:, 0]]
    cen = body.V[tv].mean(1)
    front = np.argmin(np.linalg.norm(cen - m['MNose'], axis=1))
    near = (np.abs(cen[:, 0]) < 0.045) & (np.abs(cen[:, 1] - mouth[1]) < 0.05) & (cen[:, 2] > m['Head'][2] - 0.02)
    inner = ((tl != tl[front]) & near & (body.eye[tv].mean(1) < 0.5)).astype(float)
    sm2, _ = tex.raster(tuv, np.repeat(inner[:, None, None], 3, 1), MAP)
    sm2 = tex.pad(sm2, mask)
    return dict(P=P, N=sm[..., 3:6], eye=sm[..., 6], jaw=sm[..., 7], inner=sm2[..., 0], mask=mask, mouth=mouth)


def sample(c, uv):
    S = c.shape[0]
    x = np.clip(uv[..., 0] * S - 0.5, 0, S - 1)
    y = np.clip((1 - uv[..., 1]) * S - 0.5, 0, S - 1)
    return np.stack([ndimage.map_coordinates(c[..., i], [y, x], order=1) for i in range(c.shape[-1])], -1)


def lids(body, c, n):
    d = body.morphs.get('blink')
    if d is None:
        return c, n
    sel = tris_of(body, 'head')
    T, UV = body.tv[sel], body.tuv[sel]
    V0, V1 = body.V, body.V + d
    ball = body.eye[T].mean(1) > 0.5
    S = c.shape[0]
    out, nout = c.copy(), n.copy()
    N, half = 96, 0.024
    gx, gy = np.meshgrid(np.linspace(-half, half, N), np.linspace(half, -half, N))
    grid = np.c_[gx.ravel(), gy.ravel()]
    for e in face.eyes(body):
        near = (np.abs(V0[T].mean(1) - e) < [0.035, 0.035, 0.05]).all(1)
        L, LU, B = T[near & ~ball], UV[near & ~ball], T[near & ball]
        pts = grid + e[:2]
        z0, k0, w0 = face.depth(V0, L, pts)
        zb = face.depth(V0, B, pts)[0]
        hole = (zb > z0 + 1e-4).reshape(N, N)
        if hole.sum() < 10:
            continue
        view = sample(c, (LU[k0] * w0[..., None]).sum(1)).reshape(N, N, 3)
        cols = np.flatnonzero(hole.any(0))
        top = np.interp(np.arange(N), cols, hole[:, cols].argmax(0))
        bot = np.interp(np.arange(N), cols, N - 1 - hole[::-1, cols].argmax(0))
        top, bot = ndimage.gaussian_filter1d(top, 3), ndimage.gaussian_filter1d(bot, 3)
        step = N / (2 * half)
        band = np.stack([view[np.clip((top - off * step).astype(int), 0, N - 1), np.arange(N)] for off in (0.003, 0.0045, 0.006)])
        tone = np.median(band, 0)
        tone = ndimage.gaussian_filter1d(tone, 6, axis=0)
        mid = np.median(tone[cols], 0)
        tone = 0.5 * tone + 0.5 * mid
        moved = -d[L][..., 1].mean(1) > 0.002
        if not moved.any():
            continue
        img, mask = tex.raster(LU[moved], np.concatenate([V1[L[moved]], V0[L[moved]]], -1), S)
        ys, xs = np.nonzero(mask)
        q, q0 = img[ys, xs, :3] - e, img[ys, xs, 3:] - e
        fx, fy = (q[:, 0] + half) * step, (half - q[:, 1]) * step
        ci = np.clip(fx.astype(int), 0, N - 1)
        ri = np.clip(fy.astype(int), 0, N - 1)
        z1 = face.depth(V1, L, pts)[0].reshape(N, N)
        seen = np.abs(z1[ri, ci] - (q[:, 2] + e[2])) < 0.0015
        low = seen & (q[:, 1] - q0[:, 1] < -0.003)
        edge = np.full(N, -1.0)
        np.maximum.at(edge, ci[low], fy[low])
        mc = np.flatnonzero(edge >= 0)
        if not len(mc):
            continue
        edge = ndimage.gaussian_filter1d(np.minimum(np.interp(np.arange(N), mc, edge[mc]), bot + 0.001 * step), 4)
        above = (edge[ci] - fy) / step
        fy0 = (half - q0[:, 1]) * step
        hidden = sstep(-0.0025, 0.0005, (fy0 - top[ci]) / step)
        inside = sstep(-0.002, 0.002, (fy - top[ci]) / step) * sstep(0.0, 0.005, np.minimum(fx - cols[0], cols[-1] - fx) / step)
        inside *= sstep(-0.001, 0.0005, above) * sstep(0.002, 0.005, q0[:, 1] - q[:, 1])
        cur = c[ys, xs]
        want = tone[ci] * 0.95
        lash = sstep(0.0018, 0.0004, above)[:, None]
        want = want * (1 - 0.55 * lash)
        off = np.clip(np.linalg.norm(cur - want, axis=1) / 0.15, 0, 1)
        k = (0.75 * inside * np.maximum(hidden, 0.35) * off)[:, None]
        out[ys, xs] = cur * (1 - k) + want * k
        nout[ys, xs] = n[ys, xs] * (1 - 0.7 * k) + np.array([0, 0, 1.0]) * 0.7 * k
    return out, nout


def head_maps(body, files, reg, seed=2, k=0.8):
    c, n, s = read_set(files, 'head')
    c, n = lids(body, c, n)
    up = lambda a: tex.resize(a.astype(np.float32), SIZE)
    eye, inner = up(reg['eye']), up(reg['inner'])
    gloss = np.clip(s / 0.25, 0, 1)
    wetn = up(noise3(reg['P'], 0.05, seed, 3))
    skin, _ = skin_mask(c, reg, body)
    rough = 0.62 - 0.14 * gloss - 0.04 * wetn
    rough = rough * skin + (0.72 - 0.1 * gloss) * (1 - skin)
    rough = rough * (1 - inner) + 0.95 * inner
    n = n * (1 - inner[..., None]) + inner[..., None] * np.array([0, 0, 1.0], np.float32)
    rough = rough * (1 - eye) + 0.15 * eye
    col = grade(c, k, 0.95)
    depth = up(sstep(reg['mouth'][2] - 0.008, reg['mouth'][2] - 0.03, reg['P'][..., 2]))
    shade = 1 - inner * (0.25 + 0.65 * depth)
    col = col * shade[..., None]
    col = col * (1 - inner[..., None] * 0.5) + inner[..., None] * 0.5 * col * np.array([1.0, 0.75, 0.7])
    ao = 1 - inner * (0.45 + 0.45 * depth)
    return dict(color=col, normal=n, rough=np.clip(rough, 0.1, 0.95), metal=np.zeros_like(rough), raw=c, ao=ao)


def hair_maps(files, k=0.8):
    a = tex.load(files['opacity_color'], SIZE, 'RGBA')
    c, al = a[..., :3], a[..., 3]
    al = np.clip(ndimage.gaussian_filter(al, 0.7) * 1.25, 0, 1)
    solid = al > 0.3
    c = tex.pad(c, solid) if solid.any() else c
    c = grade(c, k)
    l = lum(c)
    h = ndimage.gaussian_filter(l, 1.0)
    n = tex.height_to_normal(h, 6.0)
    rough = np.clip(0.68 + (0.5 - l) * 0.1, 0.6, 0.8)
    return dict(color=np.dstack([c, al]), normal=n, rough=rough, metal=np.zeros_like(rough))


def to_px(reg, point, size=SIZE):
    P, mask = reg['P'], reg['mask'] & (reg['eye'] < 0.5) & (reg['inner'] < 0.5)
    d = np.linalg.norm(P - point, axis=-1)
    d[~mask] = 9
    y, x = np.unravel_index(d.argmin(), d.shape)
    f = size / P.shape[0]
    return x * f, y * f


def gauss(P, c, r):
    q = (P - c) / np.asarray(r)
    return np.exp(-(q ** 2).sum(-1))


def skin_mask(c, reg, body):
    m = body.marks
    x, y = to_px(reg, m['LCheek'] + [0.005, -0.01, 0], c.shape[0])
    x2, y2 = to_px(reg, m['MMiddleEyebrow'] + [0, 0.03, 0], c.shape[0])
    ref = np.concatenate([c[int(y) - 8:int(y) + 8, int(x) - 8:int(x) + 8].reshape(-1, 3),
                          c[int(y2) - 8:int(y2) + 8, int(x2) - 8:int(x2) + 8].reshape(-1, 3)])
    ref = np.median(ref, 0)
    chroma = c / (c.sum(-1, keepdims=True) + 1e-3)
    rc = ref / (ref.sum() + 1e-3)
    dc = np.linalg.norm(chroma - rc, axis=-1)
    dl = lum(c) / (lum(ref) + 1e-3)
    warm = (chroma[..., 0] - chroma[..., 2]) / max(rc[0] - rc[2], 0.03)
    reddish = sstep(0.0, 0.03, chroma[..., 0] - chroma[..., 1])
    k = np.maximum(sstep(0.16, 0.07, dc), sstep(0.4, 0.7, warm) * sstep(0.3, 0.2, dc) * reddish) * sstep(0.22, 0.5, dl)
    k = ndimage.gaussian_filter(k, 3)
    return k, ref


def dread(body, maps, reg, seed=3):
    c = maps['raw']
    up = lambda a: tex.resize(np.asarray(a, np.float32), SIZE)
    P = reg['P']
    E = face.eyes(body)
    mouth = reg['mouth']
    skin, ref = skin_mask(c, reg, body)
    eye, inner = up(reg['eye']), up(reg['inner'])
    front = sstep(-0.01, 0.06, P[..., 2] - body.marks['Head'][2])
    nz = noise3(P, 0.035, seed, 4)
    nz2 = noise3(P, 0.01, seed + 7, 3)
    sock = np.zeros(P.shape[:2], np.float32)
    deep = np.zeros_like(sock)
    bag = np.zeros_like(sock)
    for e in E:
        sock = np.maximum(sock, gauss(P, e + [0, -0.005, 0.01], [0.027, 0.022, 0.05]))
        deep = np.maximum(deep, gauss(P, e + [0, -0.002, 0.012], [0.018, 0.012, 0.04]))
        bag = np.maximum(bag, gauss(P, e + [0, -0.02, 0.01], [0.02, 0.012, 0.04]))
    cheek = np.zeros_like(sock)
    temple = np.zeros_like(sock)
    for sg in (1, -1):
        cheek = np.maximum(cheek, gauss(P, mouth + [0.047 * sg, 0.015, -0.025], [0.018, 0.024, 0.04]))
        temple = np.maximum(temple, gauss(P, E[0] * [sg, 1, 1] + [0.035 * sg, 0.02, -0.03], [0.02, 0.025, 0.03]))
    half = abs(body.marks['LMouthCorner'][0])
    lips = np.exp(-((P[..., 0] / (half * 1.05)) ** 4 + ((P[..., 1] - mouth[1]) / 0.011) ** 2 + ((P[..., 2] - mouth[2]) / 0.03) ** 2))
    around = gauss(P, mouth + [0, -0.004, 0], [half * 1.5, 0.024, 0.04])
    below = mouth[1] - P[..., 1]
    rng = np.random.default_rng(seed)
    drip = np.zeros_like(sock)
    for _ in range(2):
        x0 = rng.uniform(-0.8, 0.8) * half
        L = rng.uniform(0.015, 0.04)
        wob = x0 + 0.003 * np.sin(below * 90 + x0 * 300)
        wd = 0.0035 * (1 - 0.6 * np.clip(below / L, 0, 1))
        drip = np.maximum(drip, np.exp(-((P[..., 0] - wob) / wd) ** 2) * sstep(-0.004, 0.004, below) * sstep(L, L * 0.6, below))
    drip *= front
    sock, deep, bag, cheek, temple, lips, around, drip, nz, nz2, front = map(
        up, (sock, deep, bag, cheek, temple, lips, around, drip, nz, nz2, front))
    sock = np.clip(sock * (1 + 0.3 * nz), 0, 1)

    l = lum(c)
    lref = float(lum(ref))
    rel = np.clip(l / lref, 0, 1.6)
    tone = np.clip(0.45 + 0.75 * lref, 0.62, 0.95)
    pallor = np.array([0.52, 0.57, 0.51], np.float32) * tone
    base = pallor * (0.92 * rel[..., None] ** 1.2)
    base = base * (1 + 0.07 * nz[..., None])
    mottle = sstep(-0.5, 2.5, nz2 * 0.6 + nz * 0.8)[..., None]
    base = base * (1 - 0.18 * mottle) + mottle * np.array([0.015, -0.005, 0.02])
    face_zone = np.clip(front * 1.2, 0, 1) * sstep(0.25, 0.5, rel)
    chroma = c / (c.sum(-1, keepdims=True) + 1e-3)
    flesh = sstep(0.02, 0.06, chroma[..., 0] - chroma[..., 1]) * sstep(0.04, 0.1, chroma[..., 0] - chroma[..., 2]) * sstep(0.45, 0.7, rel)
    keep = np.maximum.reduce([skin, flesh, face_zone * np.clip(sock * 2 + around * 2 + 0.0, 0, 1)])
    keep = ndimage.gaussian_filter(keep, 2)[..., None]
    other = sat(c, 0.45) * 0.72
    out = other * (1 - keep) + base * keep

    seeds = []
    for i, e in enumerate(E):
        sg = 1 if i == 0 else -1
        cx, cy = to_px(reg, e + [0, 0, 0.012])
        for ang in (-2.4, -1.7, -1.1, -0.4, 0.3, 1.0, 1.6):
            a = ang + rng.normal(0, 0.15)
            off = np.array([np.cos(a) * 0.02 * sg, np.sin(a) * 0.016, 0.012])
            x, y = to_px(reg, e + off)
            seeds.append((x, y, np.arctan2(y - cy, x - cx)))
        x, y = to_px(reg, e + [0.042 * sg, 0.025, -0.035])
        seeds += [(x, y, -np.pi / 2 - 0.6 * sg), (x, y + 10, np.pi / 2 + 0.3 * sg), (x, y, -np.pi / 2 + 0.4 * sg)]
        for q in range(3):
            x, y = to_px(reg, mouth + [(0.03 + 0.012 * q) * sg, -0.1, -0.05 - 0.01 * q])
            seeds.append((x, y, -np.pi / 2 + rng.normal(0, 0.35)))
        x, y = to_px(reg, mouth + [half * sg, -0.004, -0.01])
        seeds.append((x, y, 0.5 if sg > 0 else np.pi - 0.5))
    v = tex.veins(c.shape, seeds, seed, length=95, width=2.4, wander=0.5, branch=0.08)
    fine = tex.veins(c.shape, seeds[::2], seed + 9, length=60, width=1.3, count=2, wander=0.7, branch=0.1)
    v = np.maximum(v, fine * 0.6)
    halo = np.clip(ndimage.gaussian_filter(v, 5) * 3, 0, 1)
    vm = keep[..., 0]
    out = out * (1 - 0.35 * (halo * vm)[..., None]) + (halo * vm)[..., None] * np.array([0.0, 0.0, 0.02])
    vv = (v * vm * 0.8)[..., None]
    out = out * (1 - vv) + vv * np.array([0.03, 0.03, 0.045])

    dark = np.array([0.06, 0.045, 0.055], np.float32)
    sh = (np.clip(sock * 1.2, 0, 0.9) * front)[..., None]
    out = out * (1 - sh) + dark * sh * (0.5 + 0.7 * rel[..., None])
    out = out * (1 - 0.55 * (deep * front)[..., None])
    out = out * (1 - (0.3 * bag * front)[..., None])
    out = out * (1 - (0.32 * cheek + 0.28 * temple)[..., None] * keep)
    out = out * (1 - 0.35 * (around * front)[..., None])
    lipc = np.array([0.08, 0.045, 0.055], np.float32)
    lm = (np.clip(lips * 1.4, 0, 0.93) * front)[..., None]
    out = out * (1 - lm) + lipc * lm * (0.5 + rel[..., None])
    dm = (drip * 0.6)[..., None]
    out = out * (1 - dm) + np.array([0.07, 0.025, 0.025]) * dm
    out = out * (1 - inner[..., None]) + (maps['color'] * np.array([0.6, 0.45, 0.4])) * inner[..., None]
    el = lum(c)[..., None]
    white = sstep(0.35, 0.6, el)
    eyec = white * np.array([0.62, 0.58, 0.45]) * el + (1 - white) * c * np.array([0.55, 0.3, 0.25])
    out = out * (1 - eye[..., None]) + eyec * 0.8 * eye[..., None]
    return np.clip(out, 0, 1)
