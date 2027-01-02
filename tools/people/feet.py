import numpy as np
from kin import X, Y, Z, FPS, T, apply, unit, rot, heading, part, mix, smooth, blur, mean_rot, ramp, between
from rig import INDEX, SIDES, SIGN, leg_ik

REACH = 0.985
CALM = 4
CARRY = 4
KNEE = 2.0
WALK_PACE = 2.0
WALK_LIFT = 0.03


def travel(clip, i):
    return np.asarray(i) * clip.speed / FPS


def world(clip, p):
    q = p.copy()
    q[..., 2] += travel(clip, np.arange(len(clip))).reshape((-1,) + (1,) * (p.ndim - 2))
    return q


def ground(body, clip, q=5):
    low = np.minimum(body.sole(clip, 'Left')[..., 1].min(1), body.sole(clip, 'Right')[..., 1].min(1))
    clip.P[:, 1] -= np.percentile(low, q)
    return clip


def detect(body, clip, s, cycles=1):
    n = len(clip)
    S = body.sole(clip, s)
    low = S[..., 1].min(1)
    Sw = world(clip, S)
    nxt = np.roll(Sw, -1, 0)
    nxt[-1, :, 2] += travel(clip, n)
    vel = np.linalg.norm((nxt - Sw)[..., [0, 2]], axis=-1) * FPS
    k = np.argsort(S[..., 1], axis=1)[:, :4]
    v = np.take_along_axis(vel, k, 1).mean(1)
    v = 0.5 * (v + np.roll(v, 1))
    v = blur(v, 0.8)
    rel = blur(clip.j(s + 'Foot')[:, 2] - clip.P[:, 2], 1.0)
    out = []
    per = n / cycles
    start = int(np.argmax(rel[:int(round(per))])) if cycles > 1 else int(np.argmax(rel))
    for c in range(cycles):
        base = start + int(round(c * per))
        win = (base + np.arange(int(round(per)))) % n
        seg = rel[win]
        end_i = int(np.argmin(seg))
        thr = max(0.35, 0.4 * clip.speed)
        hthr = WALK_LIFT if clip.speed < WALK_PACE else 0.05
        on = (v[win] < thr) & (low[win] < low.min() + hthr)
        idx = np.flatnonzero(on[:max(end_i + 3, 4)])
        if len(idx) >= 2:
            a, b = idx[0], idx[-1]
        else:
            a, b = 0, max(2, end_i)
        pre = 0
        while pre < 3 and a == 0:
            j = (base - pre - 1) % n
            if v[j] < thr and low[j] < low.min() + hthr:
                pre += 1
            else:
                break
        a -= pre
        for _ in range(4):
            j = (base + b + 1) % n
            if v[j] < thr * 1.5 and low[j] < low.min() + 0.012:
                b += 1
            else:
                break
        for _ in range(3):
            j = (base + a - 1) % n
            if v[j] < thr * 1.5 and low[j] < low.min() + 0.012:
                a -= 1
            else:
                break
        b = min(b, int(per * 0.8) + a)
        if b - a < 3:
            b = a + 3
        out.append(((base + a) % n, b - a))
    return out


def level_feet(body, clip, spans, amount=1.0, yaw_fix=0.0, flat=0.0):
    n = len(clip)
    for s in SIDES:
        ids = np.concatenate([(a + np.arange(L + 1)) % n for a, L in spans[s]])
        mid = np.concatenate([(a + np.arange(L // 4, max(L // 4 + 1, L // 2 + 1))) % n for a, L in spans[s]])
        M = mean_rot(clip.w(s + 'Foot')[mid])
        pitch = np.arcsin(np.clip(M[1, 2], -1, 1))
        side = M[:, 0]
        roll = np.arcsin(np.clip(side[1], -1, 1))
        yaw = heading(clip.w(s + 'Foot'))
        corr = rot(Y, yaw) @ rot(X, pitch * amount) @ rot(Z, -roll * amount) @ rot(Y, -yaw)
        clip.turn(s + 'Foot', corr)
        if yaw_fix:
            cur = heading(mean_rot(clip.w(s + 'Foot')[ids]))
            clip.turn(s + 'Foot', rot(Y, -cur * yaw_fix))
        if flat:
            for a, L in spans[s]:
                ii = (a + np.arange(L + 1)) % n
                t = np.arange(L + 1) / max(L, 1)
                w = flat * smooth(t / 0.2) * (1 - smooth((t - 0.55) / 0.45))
                Wf = clip.w(s + 'Foot')[ii]
                target = rot(Y, heading(Wf))
                R = part(target @ T(Wf), w)
                clip.W[ii, INDEX[s + 'Foot']] = R @ Wf
                clip.W[ii, INDEX[s + 'ToeBase']] = R @ clip.W[ii, INDEX[s + 'ToeBase']]


def flatten_toes(body, clip):
    for s in SIDES:
        f, t = INDEX[s + 'Foot'], INDEX[s + 'ToeBase']
        d = body.soles[s]
        ball = clip.j(s + 'ToeBase')
        fwd = apply(clip.W[:, f], d['fwd'])
        flat_dir = unit(fwd * [1, 0, 1])
        axis = unit(np.cross(flat_dir, Y))
        down = -np.arcsin(np.clip(fwd[:, 1], -1, 1))
        near = 1 - ramp(ball[:, 1], 0.03, 0.12)
        bend = np.clip(down, 0, np.radians(55)) * near
        clip.W[:, t] = rot(axis, bend) @ clip.W[:, f]


def leaving(t, m):
    return np.where(t < m, t * (1 - t / m) ** 2, 0.0)


def spread_offsets(off, mask):
    n = len(off)
    out = off.copy()
    fixed = np.flatnonzero(mask)
    if not len(fixed):
        return out
    for q in range(len(fixed)):
        a, b = fixed[q], fixed[(q + 1) % len(fixed)]
        gap = (b - a) % n or n
        if gap > 1:
            k = np.arange(1, gap)
            t = smooth(k / gap)[:, None]
            m = min(CARRY, gap / 2)
            start = off[a] - off[a - 1] if mask[a - 1] else np.zeros(3)
            end = off[(b + 1) % n] - off[b] if mask[(b + 1) % n] else np.zeros(3)
            out[(a + k) % n] = (off[a] * (1 - t) + off[b] * t + start * leaving(k, m)[:, None]
                                - end * leaving(gap - k, m)[:, None])
    return out


def reach_drop(clip, goals, limit=0.985):
    rig = clip.rig
    L = rig.leg * limit
    drop = np.zeros(len(clip))
    for s in SIDES:
        h = clip.j(s + 'UpLeg')
        d = h - goals[s]
        hor = np.hypot(d[:, 0], d[:, 2])
        maxy = np.sqrt(np.maximum(L * L - hor * hor, 0.01))
        drop = np.maximum(drop, d[:, 1] - maxy)
    return drop


def envelope(x, r, loop=True):
    from scipy.ndimage import convolve1d, maximum_filter1d
    mode = 'wrap' if loop else 'nearest'
    w = np.hanning(2 * r + 3)[1:-1]
    return convolve1d(maximum_filter1d(x, 2 * r + 1, mode=mode), w / w.sum(), mode=mode)


def knee_side(clip, s, goal):
    h, k, e = (clip.j(s + b) for b in ('UpLeg', 'Leg', 'Foot'))
    line = unit(e - h)
    out = k - h + apply(clip.w(s + 'UpLeg'), Z) * 0.01
    out = blur(out - line * (out * line).sum(-1, keepdims=True), KNEE, clip.loop)
    return apply(between(e - h, goal - h), out)


def settle(clip, goals, limit=REACH, sigma=2.0, even=False):
    from scipy.ndimage import maximum_filter1d
    drop = reach_drop(clip, goals, limit)
    if drop.max() > 0:
        if even:
            sm = envelope(drop, CALM, clip.loop)
        else:
            mode = 'wrap' if clip.loop else 'nearest'
            wide = maximum_filter1d(drop, int(sigma * 3) | 1, mode=mode)
            sm = np.maximum(blur(wide, sigma, clip.loop), drop)
        clip.P[:, 1] -= sm
    for s in SIDES:
        leg_ik(clip, s, goals[s], knee_side(clip, s, goals[s]) if even else None)
    return float(drop.max())


def plant(body, clip, cycles=1, spans=None, clearance=0.012, lock=1.0, limit=REACH):
    n = len(clip)
    ground(body, clip, 10)
    spans = spans or {s: detect(body, clip, s, cycles) for s in SIDES}
    flatten_toes(body, clip)
    goals = {}
    for s in SIDES:
        S = body.sole(clip, s)
        ank = clip.j(s + 'Foot')
        off = np.zeros((n, 3))
        mask = np.zeros(n, bool)
        for a, L in spans[s]:
            ii = (a + np.arange(L + 1)) % n
            tr = travel(clip, np.arange(L + 1))
            Sw = S[ii].copy()
            Sw[..., 2] += tr[:, None]
            acc = np.zeros((L + 1, 3))
            for q in range(1, L + 1):
                h = np.maximum(S[ii[q - 1], :, 1], S[ii[q], :, 1])
                k = np.argsort(h)[:3]
                mv = (Sw[q, k] - Sw[q - 1, k]).mean(0)
                acc[q] = acc[q - 1] - mv * [1, 0, 1]
            acc -= acc.mean(0)
            acc *= lock
            acc[:, 1] = -S[ii][..., 1].min(1)
            off[ii] = acc
            mask[ii] = True
        off = spread_offsets(off, mask)
        low = S[..., 1].min(1) + off[:, 1]
        lift = np.where(mask, 0, np.maximum(0, clearance - low))
        if lift.any():
            from scipy.ndimage import maximum_filter1d
            lift = np.maximum(lift, blur(maximum_filter1d(lift, 3, mode='wrap'), 1.0))
            dist = np.array([min(np.minimum((i - np.flatnonzero(mask)) % n, (np.flatnonzero(mask) - i) % n))
                             for i in range(n)]) if mask.any() else np.full(n, 9)
            off[:, 1] += np.where(mask, 0, np.maximum(lift * np.minimum(1, 0.5 + dist / 4), -low))
        goals[s] = ank + off
    drop = settle(clip, goals, limit, even=True)
    clip.meta['spans'] = spans
    clip.meta['drop'] = drop
    return clip


def stand(body, clip, lock=True, limit=0.995):
    ground(body, clip, 50)
    flatten_toes(body, clip)
    goals = {}
    for s in SIDES:
        ank = clip.j(s + 'Foot')
        if lock:
            f, t = INDEX[s + 'Foot'], INDEX[s + 'ToeBase']
            M = mean_rot(clip.W[:, f])
            flat = mix(M, rot(Y, heading(M)), 0.7)
            clip.W[:, f] = flat
            clip.W[:, t] = flat
            S = body.sole(clip, s)
            g = ank.mean(0)
            g[1] = ank[0, 1] - S[0, :, 1].min()
            goals[s] = np.repeat(g[None], len(clip), 0)
        else:
            S = body.sole(clip, s)
            g = ank.copy()
            g[:, 1] -= np.minimum(S[..., 1].min(1), 0.03)
            goals[s] = g
    clip.meta['drop'] = settle(clip, goals, limit, 4.0)
    clip.meta['spans'] = {s: [(0, len(clip) - 1)] for s in SIDES}
    return clip


def to_contact(clip):
    a = clip.meta['spans']['Left'][0][0]
    n = len(clip)
    c = clip.rolled(a)
    c.meta['spans'] = {s: [((b - a) % n, L) for b, L in v] for s, v in clip.meta['spans'].items()}
    return c


def steps(clip):
    n = len(clip)
    return sorted(round(a / n, 3) for s in SIDES for a, _ in clip.meta['spans'][s])


def measure(body, clip):
    n = len(clip)
    drift, sink, hover = 0.0, 0.0, 0.0
    for s in SIDES:
        S = body.sole(clip, s)
        sink = max(sink, -S[..., 1].min())
        for a, L in clip.meta.get('spans', {}).get(s, []):
            ii = (a + np.arange(L + 1)) % n
            Sw = S[ii].copy()
            Sw[..., 2] += travel(clip, np.arange(L + 1))[:, None]
            hover = max(hover, S[ii][..., 1].min(1).max())
            path = np.zeros(2)
            for q in range(1, L + 1):
                h = np.maximum(S[ii[q - 1], :, 1], S[ii[q], :, 1])
                k = np.argsort(h)[:3]
                path = path + (Sw[q, k] - Sw[q - 1, k]).mean(0)[[0, 2]]
                drift = max(drift, np.linalg.norm(path))
    return dict(drift=round(float(drift), 4), sink=round(float(sink), 4), hover=round(float(hover), 4))


def stride(body, clip, scale=1.0, width=0.0, lift=1.0):
    goals = {}
    for s in SIDES:
        a = clip.j(s + 'Foot').copy()
        cz = clip.P[:, 2]
        mid = (a[:, 2] - cz).mean()
        a[:, 2] = cz + mid + (a[:, 2] - cz - mid) * scale
        a[:, 0] += width * SIGN[s]
        base = a[:, 1].min()
        a[:, 1] = base + (a[:, 1] - base) * lift
        goals[s] = a
    clip.speed *= scale
    settle(clip, goals, 0.995, even=True)
    return clip
