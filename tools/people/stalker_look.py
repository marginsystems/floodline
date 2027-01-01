import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from scipy.spatial import cKDTree
import tex
import look
import face
import tailor
from tex import sstep, lum, noise, noise3
from rig import INDEX, NB, SIDES, SIGN
from kin import unit

S = look.SIZE
ASH = np.array([0.44, 0.45, 0.45], np.float32)


def up(a):
    return tex.resize(np.asarray(a, np.float32), S)


def skin(rel, nz, nz2, vein):
    c = ASH * (0.55 + 0.45 * rel[..., None]) * (1 + 0.08 * nz[..., None])
    bruise = sstep(0.2, 2.2, nz2)[..., None]
    c = c * (1 - 0.22 * bruise) + bruise * np.array([0.02, 0.01, 0.03])
    v = vein[..., None]
    return c * (1 - 0.45 * v) + v * np.array([0.07, 0.08, 0.11])


def ridged(P, scale, seed):
    n = noise3(P, scale, seed, 3)
    return sstep(0.08, 0.0, np.abs(n))


def head(body, files):
    reg = look.head_regions(body)
    c, n, s = look.read_set(files, 'head')
    P = reg['P']
    E = face.eyes(body)
    m = reg['mouth']
    _, ref = look.skin_mask(c, reg, body)
    rel = np.clip(lum(c) / float(lum(ref)), 0.35, 1.4)
    front = sstep(-0.02, 0.05, P[..., 2] - body.marks['Head'][2])
    nz, nz2 = noise3(P, 0.04, 5, 4), noise3(P, 0.015, 6, 3)
    vein = ridged(P, 0.05, 7) * sstep(-0.3, 1.0, noise3(P, 0.06, 8, 2))
    sock = np.zeros(P.shape[:2], np.float32)
    deep = np.zeros_like(sock)
    hollow = np.zeros_like(sock)
    for i, e in enumerate(E):
        g = 1 if i == 0 else -1
        sock = np.maximum(sock, look.gauss(P, e + [0, -0.004, 0.01], [0.028, 0.024, 0.05]))
        deep = np.maximum(deep, look.gauss(P, e + [0, -0.002, 0.012], [0.02, 0.016, 0.04]))
        hollow = np.maximum(hollow, look.gauss(P, m + [0.045 * g, 0.01, -0.03], [0.02, 0.03, 0.04]))
        hollow = np.maximum(hollow, 0.8 * look.gauss(P, e + [0.035 * g, 0.03, -0.035], [0.02, 0.03, 0.03]))
    half = abs(body.marks['LMouthCorner'][0])
    lips = np.exp(-((P[..., 0] / (half * 1.1)) ** 4 + ((P[..., 1] - m[1]) / 0.012) ** 2 + ((P[..., 2] - m[2]) / 0.035) ** 2))
    around = look.gauss(P, m, [half * 1.7, 0.03, 0.05])
    streak = noise3(P * [1, 0.12, 1], 0.006, 9, 2)
    below = E[0][1] - P[..., 1]
    tear = np.zeros_like(sock)
    for e in E:
        tear = np.maximum(tear, np.exp(-((P[..., 0] - e[0]) / 0.012) ** 2) * sstep(0.0, 0.01, below) * sstep(0.09, 0.02, below))
    tear *= sstep(-0.2, 1.2, streak) * front
    fine = noise3(P * [1, 0.1, 0.3], 0.004, 12, 2)
    line = E[0][1] + 0.072 - 0.9 * np.maximum(np.abs(P[..., 0]) - 0.025, 0) - 0.5 * np.maximum(E[0][2] - 0.03 - P[..., 2], 0)
    scalp = sstep(-0.015, 0.012, P[..., 1] - line + 0.0015 * fine + 0.003 * nz)
    scalp = np.maximum(scalp, sstep(0.0, -0.04, P[..., 2] - body.marks['Head'][2]) * sstep(m[1] - 0.05, m[1], P[..., 1]))
    scalp = scalp * (0.8 + 0.2 * sstep(-1.5, 1, fine))
    F = {k: up(v) for k, v in dict(nz=nz, nz2=nz2, vein=vein, sock=sock, deep=deep, hollow=hollow, lips=lips, around=around,
                                   tear=tear, front=front, scalp=scalp, streak=fine, eye=reg['eye'], inner=reg['inner']).items()}
    out = skin(rel, F['nz'], F['nz2'], F['vein'] * 0.8)
    fr = F['front'][..., None]
    out *= 1 - 0.45 * F['hollow'][..., None]
    sh = np.clip(F['sock'] * 1.3 * (1 + 0.2 * F['nz']), 0, 0.95)[..., None] * fr
    out = out * (1 - sh) + sh * np.array([0.03, 0.025, 0.03])
    out *= 1 - 0.8 * F['deep'][..., None] * fr
    out *= 1 - 0.6 * F['tear'][..., None]
    out *= 1 - 0.4 * F['around'][..., None] * fr
    lm = (np.clip(F['lips'] * 1.5, 0, 0.95)[..., None]) * fr
    out = out * (1 - lm) + lm * np.array([0.05, 0.035, 0.04])
    hairc = np.array([0.035, 0.034, 0.033]) * (1 + 0.4 * F['streak'][..., None]).clip(0.4, 1.8)
    sc = F['scalp'][..., None]
    out = out * (1 - sc) + hairc * sc
    depth = up(sstep(m[2] - 0.008, m[2] - 0.03, P[..., 2]))
    teeth = sstep(0.45, 0.7, lum(c))[..., None]
    inside = (c * 0.2 * np.array([1, 0.5, 0.5])) * (1 - teeth) + teeth * lum(c)[..., None] * np.array([0.5, 0.45, 0.36])
    inside *= (1 - 0.93 * depth)[..., None]
    out = out * (1 - F['inner'][..., None]) + inside * F['inner'][..., None]
    out = out * (1 - F['eye'][..., None]) + F['eye'][..., None] * np.array([0.012, 0.01, 0.012])
    drops = sstep(1.6, 2.4, noise((S, S), 6, 11, 2))
    rough = 0.46 + 0.07 * F['nz'] - 0.14 * drops
    rough = rough * (1 - F['scalp']) + 0.6 * F['scalp']
    rough = rough * (1 - 0.9 * F['deep']) + 0.95 * 0.9 * F['deep']
    rough = rough * (1 - F['inner']) + 0.95 * F['inner']
    ao = 1 - 0.8 * F['inner'] - 0.9 * F['eye'] - 0.5 * F['deep'] * (1 - F['eye'])
    ao = np.clip(ao, 0.05, 1)
    rough = rough * (1 - F['eye']) + 1.0 * F['eye']
    n = n * (1 - F['eye'][..., None]) + F['eye'][..., None] * np.array([0, 0, 1.0])
    hgt = ndimage.gaussian_filter(F['vein'], 1.5) * 1.2 + drops * 0.5
    return dict(color=np.clip(out, 0, 1), normal=tex.add_normal(n, hgt, 1.5), rough=np.clip(rough, 0.15, 1.0),
                metal=np.zeros_like(rough), ao=ao)


def limb_t(body, P):
    rig = body.rig
    t_arm = np.full(P.shape[:-1], -1.0, np.float32)
    for s in SIDES:
        a, b = rig.at(s + 'ForeArm'), rig.at(s + 'Hand')
        ax = b - a
        t = ((P - a) @ ax) / (ax @ ax)
        t_arm = np.where(P[..., 0] * SIGN[s] > 0, t, t_arm)
    return t_arm


def torso(body, files):
    c, n, s = look.read_set(files, 'body')
    hand = look.bone_share(body, ['Hand'])
    arm = look.bone_share(body, ['ForeArm']) + hand
    foot = look.bone_share(body, ['Foot', 'ToeBase'])
    sm, mask = look.surface_map(body, 'body', np.c_[hand, arm, foot])
    P = sm[..., :3]
    rig = body.rig
    nz, nz2, nz3 = noise3(P, 0.15, 21, 4), noise3(P, 0.03, 22, 3), noise3(P * [1, 0.2, 1], 0.02, 23, 3)
    t = limb_t(body, P)
    bare_arm = sstep(0.45, 0.5, t + 0.15 * nz3 + 0.08 * nz2) * (sm[..., 7] > 0.3)
    bare_arm = np.maximum(bare_arm, sm[..., 6])
    knee = rig.at('LeftLeg')[1]
    ank = rig.at('LeftFoot')[1]
    cut = ank + (knee - ank) * np.where(P[..., 0] > 0, 0.55, 0.3)
    bare_leg = sstep(0.0, 0.01, cut - P[..., 1] + 0.06 * nz3 + 0.02 * nz2)
    holes = sstep(1.9, 2.05, noise3(P * [1, 0.6, 1], 0.07, 24, 4)) * (P[..., 1] > rig.at('Hips')[1] - 0.3)
    bare = np.clip(np.maximum.reduce([bare_arm, bare_leg, holes]), 0, 1)
    edge = np.clip(ndimage.gaussian_filter(bare, 3) * 2, 0, 1) * (1 - bare)
    vein = ridged(P, 0.06, 25)
    chest = rig.at('Spine2')[1]
    ribs = (np.sin((P[..., 1] - chest) * 260 + np.abs(P[..., 0]) * 25) * 0.5 + 0.5) * sstep(0.2, 0.05, np.abs(P[..., 1] - chest + 0.08))
    B, Ed, N1, N2, N3, Vn, Rb = map(up, (bare, edge, nz, nz2, nz3, vein, ribs))
    l = lum(c)
    detail = l / (ndimage.gaussian_filter(l, 25) + 0.03)
    detail = np.clip(detail, 0.4, 1.8)
    weave = noise((S, S), 3, 26, 2)
    cloth = np.array([0.13, 0.13, 0.125], np.float32) * (detail ** 1.5)[..., None] * (1 + 0.25 * N1 + 0.12 * weave)[..., None]
    grime = sstep(0.3, 1.8, N3)[..., None]
    cloth = cloth * (1 - 0.4 * grime) + grime * np.array([0.02, 0.018, 0.012])
    cloth = cloth + Ed[..., None] * np.array([0.05, 0.048, 0.045]) * (0.6 + 0.4 * weave[..., None])
    rel = np.clip(0.6 + 0.4 * detail, 0.5, 1.4)
    sk = skin(rel, N1, N2, Vn * 0.6) * 0.8
    sk *= (1 - 0.25 * Rb * up(holes))[..., None]
    low = up(sstep(0.4, 0.0, P[..., 1] + 0.05 * nz3))
    sk *= (1 - 0.75 * low)[..., None]
    sk *= (1 - 0.6 * up(sm[..., 8]))[..., None]
    out = cloth * (1 - B[..., None]) + sk * B[..., None]
    wet = sstep(-1, 1, N1 + 0.5 * N3)
    rough = (0.88 - 0.25 * wet) * (1 - B) + (0.52 + 0.06 * N2) * B
    hgt = (1 - B) * 3.0 + weave * 0.4 * (1 - B) + Vn * B * 1.5 + Rb * B * 2
    hgt = ndimage.gaussian_filter(hgt, 1.0)
    nn = n * (1 - 0.6 * B[..., None]) + np.array([0, 0, 0.6]) * B[..., None]
    return dict(color=np.clip(out, 0, 1), normal=tex.add_normal(unit(nn), hgt, 1.2), rough=np.clip(rough, 0.2, 0.9),
                metal=np.zeros_like(rough))


def cards_atlas(seed=31):
    rng = np.random.default_rng(seed)
    col = np.zeros((S, S, 3), np.float32)
    al = np.zeros((S, S), np.float32)
    hgt = np.zeros((S, S), np.float32)
    rough = np.full((S, S), 0.6, np.float32)
    for k in range(4):
        w, h = 256, 512
        im = Image.new('L', (w * 2, h * 2), 0)
        sh = Image.new('L', (w * 2, h * 2), 0)
        d, e = ImageDraw.Draw(im), ImageDraw.Draw(sh)
        clumps = np.linspace(0.2, 0.8, 3 + k % 2) + rng.normal(0, 0.04, 3 + k % 2)
        ends = rng.uniform(0.75, 1.0, len(clumps))
        sway = rng.uniform(0, 6, len(clumps))
        for _ in range(200 if k < 2 else 120):
            j = rng.integers(len(clumps))
            cx = clumps[j] + rng.normal(0, 0.016)
            L = ends[j] * rng.uniform(0.7, 1.0)
            x0 = np.clip(cx + rng.normal(0, 0.07), 0.04, 0.96)
            ph, amp = rng.uniform(0, 6), rng.uniform(0.004, 0.015)
            val = int(rng.uniform(60, 255))
            wd = int(rng.integers(5, 10))
            pts = []
            for q in range(25):
                v = q / 24 * L
                pull = min(1, v * 1.6) * 0.85
                x = x0 + (cx - x0) * pull + 0.03 * np.sin(v * 5 + sway[j]) * v + amp * np.sin(v * 9 + ph) * v
                pts.append((x * w * 2, v * h * 2))
            for q in range(24):
                ww = max(2, int(wd * (1 - q / 28)))
                d.line([pts[q], pts[q + 1]], fill=255, width=ww)
                e.line([pts[q], pts[q + 1]], fill=val, width=ww)
        a = np.asarray(im.resize((w, h), Image.LANCZOS), np.float32) / 255
        g = np.asarray(sh.resize((w, h), Image.LANCZOS), np.float32) / 255
        sl = (slice(0, h), slice(k * w, k * w + w))
        al[sl] = a
        col[sl] = (0.01 + 0.035 * g)[..., None] * np.array([1, 0.97, 0.95])
        hgt[sl] = g * 0.8
        rough[sl] = 0.6 + 0.12 * g
    for k in range(4):
        w, h = 256, 512
        y, x = np.mgrid[0:h, 0:w] / np.array([h, w], np.float32)[:, None, None]
        n1 = noise((h, w), 60, seed + k, 4)
        n2 = noise((h, w), 12, seed + 10 + k, 3, aniso=(4, 1))
        fib = noise((h, w), 3, seed + 20 + k, 2)
        halfw = 0.46 * (1 - 0.75 * y ** (1.2 + 0.4 * k)) + 0.05 * n2
        mid = 0.5 + 0.06 * np.sin(y * 5 + k)
        a = (np.abs(x - mid) < halfw).astype(np.float32)
        a *= ~((n1 > 1.3 - 0.8 * y) & (y > 0.25))
        a *= y < 0.97 - 0.1 * np.abs(n2)
        a = ndimage.gaussian_filter(a, 0.8)
        folds = np.sin(x * 30 + n1 * 2) * 0.5
        base = 0.115 * (1 + 0.3 * n1 + 0.25 * folds + 0.15 * fib)
        rim = ndimage.gaussian_filter(a, 4)
        base = base + 0.03 * (1 - rim) * a
        sl = (slice(512, 1024), slice(k * w, k * w + w))
        al[sl] = a
        col[sl] = base[..., None] * np.array([1.0, 1.0, 0.94])
        hgt[sl] = folds * 3 + fib * 0.5 + n2
        rough[sl] = 0.85 - 0.2 * sstep(-1, 1, n1)
    col = tex.pad(col, al > 0.3)
    return dict(color=np.dstack([np.clip(col, 0, 1), al]), normal=tex.height_to_normal(ndimage.gaussian_filter(hgt, 0.7), 1.0),
                rough=rough, metal=np.zeros_like(rough), cutoff=0.35)


class Cards:
    def __init__(self, body):
        self.body = body
        self.P, self.N, self.UV, self.W, self.I = [], [], [], [], []
        self.n = 0
        self.tree = cKDTree(body.V)

    def strip(self, path, across, width, tile, row, weights=None, normal=None):
        path = np.asarray(path)
        r = len(path)
        v = np.linspace(0, 1, r)
        u = np.array([-0.5, 0, 0.5])
        across = np.broadcast_to(across, path.shape)
        wd = np.broadcast_to(width, (r,))
        G = path[:, None] + across[:, None] * (u[None, :, None] * wd[:, None, None])
        along = unit(np.gradient(path, axis=0))
        N = unit(np.cross(across, along))
        if normal is not None:
            N = np.where(((N * normal).sum(1) < 0)[:, None], -N, N)
            N = unit(N * 0.5 + normal * 0.5)
        G[:, 1] += N * wd[:, None] * 0.08
        P = G.reshape(-1, 3)
        x0 = tile * 0.25
        y0 = 0.5 if row == 0 else 0.0
        uv = np.stack(np.meshgrid(x0 + 0.01 + (u + 0.5) * 0.23, y0 + 0.495 - v * 0.49), -1).reshape(-1, 2)
        if weights is None:
            _, nb = self.tree.query(P, k=6)
            W = self.body.W[nb].mean(1)
        else:
            W = weights(P)
        self.P.append(P)
        self.N.append(np.repeat(N, 3, 0))
        self.UV.append(uv)
        self.W.append(W)
        T = tailor.grid_tris(r, 3)
        fn = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
        if (fn * N[T[:, 0] // 3]).sum() < 0:
            T = T[:, ::-1]
        self.I.append(T + self.n)
        self.n += len(P)

    def mesh(self):
        return dict(P=np.concatenate(self.P), N=np.concatenate(self.N), uv=np.concatenate(self.UV),
                    W=np.concatenate(self.W), I=np.concatenate(self.I))


def only(weights):
    def f(P):
        W = np.zeros((len(P), NB))
        for k, v in weights.items():
            W[:, INDEX[k]] = v(P) if callable(v) else v
        return W / W.sum(1, keepdims=True)
    return f


def hair(cards, rng):
    b = cards.body
    E = face.eyes(b)[0]
    hv = b.V[(b.weight('Head') > 0.8)]
    skull = hv[hv[:, 1] > E[1] + 0.01]
    c = np.array([0, E[1] + 0.02, (skull[:, 2].max() + skull[:, 2].min()) / 2])
    tree = cKDTree(unit(hv - c))
    dist = np.linalg.norm(hv - c, axis=1)

    def on(d, lift):
        _, nb = tree.query(unit(d), k=8)
        return c + unit(d) * (dist[nb].max() + lift)
    sh_y = b.rig.at('LeftArm')[1]
    y_split = E[1] - 0.04
    wts = only({'Head': lambda P: sstep(y_split - 0.2, y_split, P[:, 1]) + 0.3,
                'Spine2': lambda P: 1 - sstep(y_split - 0.2, y_split, P[:, 1])})
    count = 96
    for i in range(count):
        az = (i * 0.618034 + rng.uniform(-0.01, 0.01)) % 1.0 * 2 * np.pi - np.pi
        front = abs(az) < 0.8
        if front:
            if i % 4:
                continue
            az = (1 if i % 8 else -1) * rng.uniform(0.75, 1.0)
        d = np.array([np.sin(az), 0, np.cos(az)])
        across = unit(np.cross([0, 1, 0], d))
        layer = 0.002 + 0.0035 * (i % 4) + rng.uniform(0, 0.002)
        L = rng.uniform(0.2, 0.38) * (0.9 if front else 1.0)
        pts = []
        top = rng.uniform(1.15, 1.5)
        twist_ = rng.normal(0, 0.12)
        for q in range(7):
            el = top - (top - 0.0) * q / 6
            a2 = az + twist_ * q / 6
            dd = np.array([np.cos(el) * np.sin(a2), np.sin(el), np.cos(el) * np.cos(a2)])
            pts.append(on(dd, layer * (0.2 + 0.8 * q / 6)))
        p = pts[-1].copy()
        steps = 10
        drift = rng.uniform(-0.001, 0.004)
        side_w = rng.normal(0, 0.012)
        ph = rng.uniform(0, 6)
        for q in range(1, steps + 1):
            p = p + np.array([0, -L / steps, 0]) + d * drift + across * side_w * np.sin(q * 0.7 + ph) * 0.6
            if p[1] < sh_y + 0.14:
                out = np.array([p[0], 0, p[2] - c[2] + 0.02])
                need = 0.08 + (sh_y + 0.14 - p[1]) * 0.7
                rr = np.linalg.norm(out * [0.75, 0, 1.1])
                if rr < need:
                    p = p + unit(out) * (need - rr)
            pts.append(p.copy())
        pts = np.array(pts)
        nrm = unit(pts - c)
        nrm[7:] = d
        tilt = rng.normal(0, 0.25)
        acr = np.repeat(across[None], len(pts), 0)
        acr[7:] = unit(across + d * tilt)
        wd = rng.uniform(0.045, 0.075) * np.r_[np.linspace(0.4, 1, 7), np.linspace(1, 0.85, steps)]
        cards.strip(pts, acr, wd, (2 + i % 2) if front or i % 4 == 3 else i % 2, 0, wts, nrm)


def ring_point(b, ids, y, az, centre):
    pts = b.V[ids]
    sel = pts[np.abs(pts[:, 1] - y) < 0.03]
    d = np.array([np.sin(az), 0, np.cos(az)])
    rel = sel - centre
    rel[:, 1] = 0
    score = rel @ d - 2 * np.linalg.norm(rel - np.outer(rel @ d, d), axis=1)
    return sel[score.argmax()] if len(sel) else centre + d * 0.1


def rags(cards, rng):
    b = cards.body
    rig = b.rig
    hip = rig.at('Hips')
    ids = np.flatnonzero(b.weight('Hips', 'Spine', 'LeftUpLeg', 'RightUpLeg') > 0.5)
    y0 = hip[1] + 0.08
    for i in range(22):
        az = i / 22 * 2 * np.pi + rng.normal(0, 0.08)
        d = np.array([np.sin(az), 0, np.cos(az)])
        p0 = ring_point(b, ids, y0, az, np.array([0, y0, hip[2]])) - d * 0.01
        L = rng.uniform(0.2, 0.5)
        t = np.linspace(0, 1, 8)
        path = p0 + np.outer(t, [0, -L, 0]) + np.outer(0.03 * np.sqrt(t) + 0.01, d)
        path[:, 0] += 0.01 * np.sin(t * 6 + i)
        side = 'Left' if p0[0] > 0 else 'Right'
        share = min(1.0, abs(p0[0]) / 0.08)
        wts = only({'Hips': lambda P: 1 - 0.85 * sstep(y0, y0 - 0.2, P[:, 1]),
                    'LeftUpLeg': lambda P: 0.85 * sstep(y0, y0 - 0.2, P[:, 1]) * (0.5 + 0.5 * share * (1 if side == 'Left' else -1)) + 1e-4,
                    'RightUpLeg': lambda P: 0.85 * sstep(y0, y0 - 0.2, P[:, 1]) * (0.5 - 0.5 * share * (1 if side == 'Left' else -1)) + 1e-4})
        cards.strip(path, unit(np.cross([0, 1, 0], d)), rng.uniform(0.07, 0.13), i % 4, 1, wts, np.repeat(d[None], 8, 0))
    for s in SIDES:
        a, e, h = rig.at(s + 'Arm'), rig.at(s + 'ForeArm'), rig.at(s + 'Hand')
        for i in range(5):
            u = rng.uniform(0.5, 1.35)
            root = a + (e - a) * u if u < 1 else e + (h - e) * (u - 1)
            ax = unit(h - a)
            down = unit(np.array([0, -1, 0]) - ax * (-ax[1]))
            off = down * 0.028 + np.array([0, 0, rng.normal(0, 0.015)])
            L = rng.uniform(0.07, 0.13)
            t = np.linspace(0, 1, 6)
            hang = unit(down * 0.25 + ax * 1.0)
            path = root + off + np.outer(t * L, hang)
            bone = s + ('Arm' if u < 1 else 'ForeArm')
            cards.strip(path, unit(np.cross(hang, [0, 0, 1.0]) * 0.5 + [0, 0, 0.8]), rng.uniform(0.04, 0.07), i % 4, 1,
                        only({bone: 1.0}), np.repeat(np.array([[0, 0, 1.0]]), 6, 0))
        k, f = rig.at(s + 'Leg'), rig.at(s + 'Foot')
        cut = f[1] + (k[1] - f[1]) * (0.55 if s == 'Left' else 0.3)
        for i in range(8):
            az = i / 8 * 2 * np.pi
            d = np.array([np.sin(az), 0, np.cos(az)])
            cc = f + (k - f) * ((cut - f[1]) / (k[1] - f[1]))
            t = np.linspace(0, 1, 5)
            L = rng.uniform(0.06, 0.16)
            path = cc + d * 0.05 + [0, 0.04, 0] + np.outer(t, [0, -L, 0]) + np.outer(t * 0.015, d)
            cards.strip(path, unit(np.cross([0, 1, 0], d)), 0.06, i % 4, 1, only({s + 'Leg': 1.0}), np.repeat(d[None], 5, 0))


def cards(body):
    rng = np.random.default_rng(77)
    c = Cards(body)
    hair(c, rng)
    rags(c, rng)
    maps = cards_atlas()
    maps['mesh'] = c.mesh()
    return maps
