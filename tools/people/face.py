import numpy as np
from kin import X, deg, unit


def shape(body, *names):
    for n in names:
        if n in body.shapes and np.abs(body.shapes[n]).max() > 1e-4:
            return body.shapes[n]
    return np.zeros_like(body.V)


def both(body, a, b):
    return shape(body, a) + shape(body, b)


def scaled(d, metres):
    m = np.linalg.norm(d, axis=1).max()
    return d * (metres / m) if m > 1e-6 else d


def jaw_weights(body):
    d = shape(body, 'AK_25_JawOpen', 'SR_21_Jaw_Open', 'AA_VI_10_aa')
    pivot = body.marks['MJaw']
    rel = body.V - pivot
    mag = np.linalg.norm(d, axis=1)
    k = mag.argmax()
    r = np.linalg.norm(rel[k, 1:])
    ang = mag[k] / max(r, 1e-3)
    full = rel @ deg(X, ang).T - rel
    w = (d * full).sum(1) / np.maximum((full * full).sum(1), 1e-10)
    w = np.clip(w, 0, 1)
    w[mag < 1e-5] = 0
    return w, ang, d


def open_jaw(body, degrees, drop=0.0, w=None):
    if w is None:
        w = jaw_weights(body)[0]
    pivot = body.marks['MJaw'] + [0, 0.005, -0.01]
    rel = body.V - pivot
    a = np.radians(degrees) * w
    c, s = np.cos(a), np.sin(a)
    out = np.c_[rel[:, 0], rel[:, 1] * c - rel[:, 2] * s, rel[:, 1] * s + rel[:, 2] * c] - rel
    out[:, 1] -= drop * w
    return out


def mouth_centre(body):
    return (body.marks['MUpperLip'] + body.marks['MBottomLip']) / 2


def gape(body, degrees, drop, wide):
    w = jaw_weights(body)[0]
    m = mouth_centre(body)
    half = abs(body.marks['LMouthCorner'][0])
    rel = body.V - m
    u = np.abs(rel[:, 0]) / half
    own = np.clip(body.weight('Head', 'Jaw') * 1.5 - 0.3, 0, 1)
    front = np.clip((rel[:, 2] + 0.09) / 0.06, 0, 1) * own
    d = open_jaw(body, degrees, drop, w)
    side = np.exp(-((u - 1.1) / 0.9) ** 2 - (rel[:, 1] / 0.035) ** 2) * front * np.clip(u, 0, 1)
    d[:, 0] += np.sign(rel[:, 0]) * wide * side
    d[:, 2] -= wide * 0.5 * side
    zone = np.exp(-((u - 1.15) / 0.5) ** 2 - (rel[:, 1] / 0.025) ** 2) * front
    zone = np.clip(zone * 1.3, 0, 1) * np.clip((u - 0.7) / 0.3, 0, 1)
    cheek = np.clip((u - 1.2) / 0.6, 0, 1) * np.clip((0.04 - rel[:, 1]) / 0.03, 0, 1) * np.clip((rel[:, 1] + 0.14) / 0.04, 0, 1)
    return relax(body, d, 14, 0.6, mask=np.maximum(zone, 0.8 * cheek))


def relax(body, d, n=2, k=0.5, keep=None, mask=None):
    key = np.unique(np.round(body.V * 2e4).astype(np.int64), axis=0, return_inverse=True)[1].ravel()
    e = key[body.tv]
    a = np.r_[e[:, 0], e[:, 1], e[:, 2], e[:, 1], e[:, 2], e[:, 0]]
    b = np.r_[e[:, 1], e[:, 2], e[:, 0], e[:, 0], e[:, 1], e[:, 2]]
    N = key.max() + 1
    cnt = np.maximum(np.bincount(key, minlength=N), 1)[:, None]
    D = np.stack([np.bincount(key, d[:, i], N) for i in range(3)], 1) / cnt
    deg_ = np.maximum(np.bincount(a, minlength=N), 1)[:, None]
    kk = np.full(N, k)
    if keep is not None:
        kk[key[keep]] = 0
    if mask is not None:
        kk[key] = k * mask
    for _ in range(n):
        avg = np.stack([np.bincount(a, D[b, i], N) for i in range(3)], 1) / deg_
        D = D + (avg - D) * kk[:, None]
    return D[key]


def eyes(body):
    out = []
    for s, k in (('L', 1), ('R', -1)):
        m = (body.eye > 0.5) & (body.V[:, 0] * k > 0)
        if m.sum() > 8:
            q = body.V[m]
            A = np.c_[2 * q, np.ones(len(q))]
            sol = np.linalg.lstsq(A, (q ** 2).sum(1), rcond=None)[0]
            c = sol[:3]
            r = np.sqrt(max(sol[3] + c @ c, 0))
            if not (0.008 < r < 0.02) or np.linalg.norm(c - body.marks[s + 'Eye']) > 0.02:
                c = body.marks[s + 'Eye']
        else:
            c = body.marks[s + 'Eye']
        out.append(np.array(c))
    return out


def widen(body, amount):
    d = both(body, 'SR_11_Eye_Left_Wide', 'SR_18_Eye_Right_Wide')
    if np.abs(d).max() < 1e-4:
        d = both(body, 'AK_21_EyeWideLeft', 'AK_22_EyeWideRight')
    if np.abs(d).max() < 1e-4:
        d = shape(body, 'AU_05_UpperLidRaiser')
    d = scaled(d, amount)
    d[body.eye > 0.5] = 0
    return d


def facing(V, T):
    A, B, C = V[T[:, 0]], V[T[:, 1]], V[T[:, 2]]
    return 0.5 * ((B[:, 0] - A[:, 0]) * (C[:, 1] - A[:, 1]) - (C[:, 0] - A[:, 0]) * (B[:, 1] - A[:, 1]))


def depth(V, T, pts):
    if not len(T):
        return np.full(len(pts), -9.0), np.zeros(len(pts), int), np.zeros((len(pts), 3))
    A, B, C = V[T[:, 0]], V[T[:, 1]], V[T[:, 2]]
    den = (B[:, 1] - C[:, 1]) * (A[:, 0] - C[:, 0]) + (C[:, 0] - B[:, 0]) * (A[:, 1] - C[:, 1])
    den = np.where(np.abs(den) < 1e-12, 1e-12, den)
    x, y = pts[:, :1], pts[:, 1:]
    w0 = ((B[:, 1] - C[:, 1]) * (x - C[:, 0]) + (C[:, 0] - B[:, 0]) * (y - C[:, 1])) / den
    w1 = ((C[:, 1] - A[:, 1]) * (x - C[:, 0]) + (A[:, 0] - C[:, 0]) * (y - C[:, 1])) / den
    w2 = 1 - w0 - w1
    z = np.where((w0 >= 0) & (w1 >= 0) & (w2 >= 0), w0 * A[:, 2] + w1 * B[:, 2] + w2 * C[:, 2], -9)
    k = z.argmax(1)
    r = np.arange(len(pts))
    return z[r, k], k, np.c_[w0[r, k], w1[r, k], w2[r, k]]


def exposed(V, lid, ball, pts):
    lid = lid[facing(V, lid) > 0]
    return float((depth(V, ball, pts)[0] > depth(V, lid, pts)[0] + 1e-4).mean())


def spread(body, o, e, skin, reach=0.013):
    rel = body.V - e
    drop = -o[:, 1]
    most = drop[skin].max()
    if most < 1e-3:
        return o
    rim = np.flatnonzero(skin & (drop > 0.35 * most))
    ids = np.flatnonzero(skin & (np.abs(rel[:, 0]) < 0.025))
    gap = rel[ids, 0][:, None] - rel[rim, 0][None]
    w = np.exp(-(gap / 0.003) ** 2) * (drop[rim] / most) ** 4
    tot = w.sum(1) + 1e-9
    top = (w * drop[rim]).sum(1) / tot
    y0 = (w * rel[rim, 1]).sum(1) / tot
    fade = np.clip(tot / 0.3, 0, 1)
    h = rel[ids, 1] - y0
    f = np.clip(1 - h / reach, 0, 1) ** 1.5 * (h > -0.001)
    want = top * f * fade
    out = o.copy()
    out[ids, 1] = -np.maximum(drop[ids], want)
    return out


def blink(body):
    opts = [both(body, 'AK_09_EyeBlinkLeft', 'AK_10_EyeBlinkRight'), shape(body, 'AU_45_Blink'),
            both(body, 'AU_43_L_EyeClosed', 'AU_43_R_EyeClosed')]
    out = np.zeros_like(body.V)
    T = body.tv[body.tm == body.mats.index('head')]
    is_eye = body.eye[T].mean(1) > 0.5
    gx, gy = np.meshgrid(np.linspace(-0.011, 0.011, 15), np.linspace(-0.008, 0.008, 13))
    grid = np.c_[gx.ravel(), gy.ravel()]
    grid = grid[(grid[:, 0] / 0.012) ** 2 + (grid[:, 1] / 0.009) ** 2 < 1]
    for e, g in zip(eyes(body), (1, -1)):
        side = body.V[:, 0] * g > 0
        rel = body.V - e
        near = (np.abs(body.V[T].mean(1) - e) < [0.03, 0.03, 0.05]).all(1)
        lid, ball = T[near & ~is_eye], T[near & is_eye]
        pts = grid + e[:2]
        eyeball = side & (body.eye > 0.5)
        skin = side & (body.eye < 0.3) & (np.linalg.norm(rel, axis=1) < 0.04)
        r0 = np.linalg.norm(rel[skin], axis=1)
        rb = np.percentile(np.linalg.norm(rel[eyeball], axis=1), 95) if eyeball.any() else 0.013

        def shaped(d, k):
            o = d * k * side[:, None]
            o[eyeball] = 0
            o = spread(body, o, e, skin)
            q = rel[skin] + o[skin]
            r1 = np.linalg.norm(q, axis=1)
            moved = np.linalg.norm(o[skin], axis=1) > 2e-4
            want = np.where(moved, np.maximum(r1, np.minimum(r0, rb + 0.001)), r1)
            o[skin] = q / r1[:, None] * want[:, None] - rel[skin]
            return o
        best = None
        for d in opts:
            if np.abs(d[side]).max() < 1e-4:
                continue
            for k in (0.8, 0.9, 1.0, 1.1, 1.2, 1.35, 1.5, 1.7):
                o = shaped(d, k)
                gap = exposed(body.V + o, lid, ball, pts)
                cost = gap + 2.0 * -o[skin, 1].min() + 4.0 * max(o[skin, 1].max(), 0)
                if best is None or cost < best[0]:
                    best = (cost, o)
                if gap < 0.01:
                    break
        if best is None:
            continue
        o = best[1]
        o[eyeball] = [0, 0, -0.004]
        out[side] = o[side]
    return out


def build(body, scream=28.0, drop=0.006, wide=0.006):
    brow = scaled(shape(body, 'AK_03_BrowInnerUp', 'AU_01_InnerBrowRaiser'), 0.007)
    outer = scaled(both(body, 'AK_04_BrowOuterUpLeft', 'AK_05_BrowOuterUpRight'), 0.004)
    stretch = scaled(both(body, 'AK_46_MouthStretchLeft', 'AK_47_MouthStretchRight'), 0.005)
    upper = scaled(both(body, 'AK_48_MouthUpperUpLeft', 'AK_49_MouthUpperUpRight'), 0.004)
    lower = scaled(both(body, 'AK_34_MouthLowerDownLeft', 'AK_35_MouthLowerDownRight'), 0.004)
    sneer = scaled(both(body, 'AK_50_NoseSneerLeft', 'AK_51_NoseSneerRight'), 0.004)
    down = scaled(both(body, 'AK_01_BrowDownLeft', 'AK_02_BrowDownRight'), 0.004)
    fear = brow * 1.15 + widen(body, 0.005) + open_jaw(body, 6.5) + stretch * 0.5 + lower * 0.4 + upper * 0.3
    fear += -outer * 0.3
    sc = gape(body, scream, drop, wide) + widen(body, 0.006) + brow * 1.1 + outer * 0.9 + down * 0.4
    sc += stretch * 0.6 + upper * 1.1 + lower * 0.8 + sneer * 0.7
    sc += scaled(shape(body, 'HB_11_TongueDown'), 0.012) + scaled(shape(body, 'HB_09_TongueIn'), 0.01)
    body.morphs = {'fear': fear, 'scream': sc, 'blink': blink(body)}
    guard(body)
    return body.morphs


def guard(body):
    head = body.weight('Head', 'Jaw', 'Neck')
    for k, d in body.morphs.items():
        d[head < 0.05] = 0


def vertex_normals(V, tv):
    f = np.cross(V[tv[:, 1]] - V[tv[:, 0]], V[tv[:, 2]] - V[tv[:, 0]])
    n = np.zeros_like(V)
    for j in range(3):
        np.add.at(n, tv[:, j], f)
    return unit(n)
