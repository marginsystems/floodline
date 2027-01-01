import numpy as np
import source
from kin import (X, Y, Z, FPS, T, apply, unit, rot, between, align, heading, wrap, to_vec, from_vec, mix,
                 smooth, blur, sample, lerp_at)
from rig import Clip, INDEX, PARENT, NB, BODY, SIDES, SIGN

STYLE = {'Hips': 'Hips', 'Spine': 'Chest', 'Spine1': 'Chest2', 'Spine2': 'Chest4', 'Neck': 'Neck', 'Head': 'Head'}
for s in SIDES:
    STYLE.update({s + 'Shoulder': s + 'Collar', s + 'Arm': s + 'Shoulder', s + 'ForeArm': s + 'Elbow',
                  s + 'Hand': s + 'Wrist', s + 'UpLeg': s + 'Hip', s + 'Leg': s + 'Knee',
                  s + 'Foot': s + 'Ankle', s + 'ToeBase': s + 'Toe'})


def fill(W):
    for i in range(1, NB):
        if NAMES_FREE[i]:
            W[:, i] = W[:, PARENT[i]]
    return W


NAMES_FREE = [i >= BODY or i == INDEX['Jaw'] for i in range(NB)]


def from_rocketbox(body, name):
    d = source.anim(name)
    rig = body.rig
    W = d['R'].astype(float) @ T(body.axes)[None]
    P = d['P'].astype(float)
    W[:, INDEX['Jaw']] = W[:, INDEX['Head']]
    src_leg = np.linalg.norm(P[0, INDEX['LeftUpLeg']] - P[0, INDEX['LeftLeg']]) + \
        np.linalg.norm(P[0, INDEX['LeftLeg']] - P[0, INDEX['LeftFoot']])
    k = rig.leg / src_leg
    hips = P[:, 0].copy()
    hips[:, [0, 2]] *= k
    src_ankle = 0.105
    hips[:, 1] = rig.at('LeftFoot')[1] + (hips[:, 1] - src_ankle) * k
    clip = Clip(rig, W, hips, loop=False)
    clip.meta['src_feet'] = {s: P[:, INDEX[s + 'Foot']] for s in SIDES}
    return clip


def style_align(rig, d):
    idx = {n: i for i, n in enumerate(d['names'])}
    r = lambda n: d['rest'][idx[STYLE[n]]]
    A = np.broadcast_to(np.eye(3), (NB, 3, 3)).copy()
    for s in SIDES:
        sg = SIGN[s]
        u0 = rig.at(s + 'ForeArm') - rig.at(s + 'Arm')
        v0 = rig.at(s + 'Hand') - rig.at(s + 'ForeArm')
        u1 = r(s + 'ForeArm') - r(s + 'Arm')
        v1 = r(s + 'Hand') - r(s + 'ForeArm')
        h0 = unit(np.cross(u0, Z))
        h1 = unit(np.cross(u1, Z))
        A[INDEX[s + 'Arm']] = align(u0, h0, u1, h1)
        A[INDEX[s + 'ForeArm']] = align(v0, h0, v1, h1)
        A[INDEX[s + 'Hand']] = rig.hand_rot(s, v1, -Y)
        A[INDEX[s + 'UpLeg']] = between(rig.at(s + 'Leg') - rig.at(s + 'UpLeg'), r(s + 'Leg') - r(s + 'UpLeg'))
        A[INDEX[s + 'Leg']] = between(rig.at(s + 'Foot') - rig.at(s + 'Leg'), r(s + 'Foot') - r(s + 'Leg'))
    A[INDEX['Neck']] = rot(X, np.radians(-6))
    A[INDEX['Head']] = rot(X, np.radians(-14))
    return A


def from_style(body, d, a=0, b=None, wrist=0.35):
    rig = body.rig
    idx = {n: i for i, n in enumerate(d['names'])}
    R = d['R'][a:b].astype(float)
    P = d['P'][a:b].astype(float)
    A = style_align(rig, d)
    W = np.zeros((len(R), NB, 3, 3))
    for n, m in STYLE.items():
        W[:, INDEX[n]] = R[:, idx[m]] @ A[INDEX[n]]
    for s in SIDES:
        sh = INDEX[s + 'Shoulder']
        W[:, sh] = mix(W[:, INDEX['Spine2']], W[:, sh], 0.5)
        fa, ha = INDEX[s + 'ForeArm'], INDEX[s + 'Hand']
        W[:, ha] = mix(W[:, fa], W[:, ha], wrist)
    fill(W)
    src_leg = np.linalg.norm(d['rest'][idx['LeftHip']] - d['rest'][idx['LeftKnee']]) + \
        np.linalg.norm(d['rest'][idx['LeftKnee']] - d['rest'][idx['LeftAnkle']])
    k = rig.leg / src_leg
    floor = np.percentile(np.minimum(P[:, idx['LeftAnkle'], 1], P[:, idx['RightAnkle'], 1]), 10)
    hips = P[:, 0].copy()
    hips[:, [0, 2]] *= k
    hips[:, 1] = rig.at('LeftFoot')[1] + (hips[:, 1] - floor) * k
    clip = Clip(rig, W, hips, loop=False)
    clip.meta['k'] = k
    return clip


def yaw_all(clip, ang):
    R = rot(Y, ang)
    clip.W = (R[:, None] if R.ndim == 3 else R) @ clip.W
    clip.P = apply(R, clip.P)
    return clip


def close(clip, spread=1.0):
    n = len(clip) - 1
    err = to_vec(clip.W[0] @ T(clip.W[n]))
    t = np.arange(n) / n
    w = smooth((t - (1 - spread)) / spread) if spread < 1 else t
    W = from_vec(err[None] * w[:, None, None]) @ clip.W[:n]
    return W, w


def make_loop(clip, travel=True, spread=1.0):
    n = len(clip) - 1
    c = clip.copy()
    if travel:
        dy = wrap(heading(c.W[n, 0]) - heading(c.W[0, 0]))
        t = np.arange(n + 1) / n
        c.W = rot(Y, -dy * t)[:, None] @ c.W
        delta = c.P[n] - c.P[0]
        yaw_all(c, -np.arctan2(delta[0], delta[2]))
        c.P = c.P - c.P[0] * [1, 0, 1]
    W, w = close(c, spread)
    P = c.P[:n].copy()
    diff = c.P[0] - c.P[n]
    dist = 0.0
    if travel:
        dist = -diff[2]
        P[:, 2] -= dist * np.arange(n) / n
        P[:, 1] += diff[1] * w
    else:
        P += diff * w[:, None]
    out = Clip(c.rig, W, P, dist / (n / FPS), True)
    out.meta = dict(clip.meta)
    return out


def retime(clip, n):
    m = len(clip)
    if clip.loop:
        W = np.concatenate([clip.W, clip.W[:1]])
        P = np.concatenate([clip.P, clip.P[:1]])
        t = np.arange(n) * m / n
        speed = clip.speed * m / n
    else:
        W, P = clip.W, clip.P
        t = np.linspace(0, m - 1, n)
        speed = clip.speed
    out = Clip(clip.rig, sample(W, t), lerp_at(P, t), speed, clip.loop)
    out.meta = dict(clip.meta)
    return out


def centre(clip):
    clip.P[:, 0] -= clip.P[:, 0].mean()
    clip.P[:, 2] -= clip.P[:, 2].mean()
    return clip


def find_cycle(d, cycles=1, lo=0.5, hi=2.6, want=None, pick=0, prefer=None):
    idx = {n: i for i, n in enumerate(d['names'])}
    P = d['P'].astype(float)
    R = d['R'].astype(float)
    root = P[:, 0]
    n = len(P)
    vel = blur(np.gradient(root, axis=0) * FPS, 12, False)
    yaw = np.unwrap(np.arctan2(vel[:, 0], vel[:, 2]))
    sp = np.hypot(vel[:, 0], vel[:, 2])
    inv = rot(Y, -yaw)
    ids = [idx[k] for k in ('Head', 'LeftWrist', 'RightWrist', 'LeftKnee', 'RightKnee', 'LeftAnkle', 'RightAnkle',
                            'LeftElbow', 'RightElbow', 'Neck')]
    F = np.einsum('nij,nkj->nki', inv, P[:, ids] - root[:, None] * [1, 0, 1])
    V = np.gradient(F, axis=0)
    lead = blur(F[:, 5, 2] - F[:, 6, 2], 1.5, False)
    from scipy.signal import find_peaks
    peaks, _ = find_peaks(lead, distance=int(lo * FPS * 0.8), prominence=0.08)
    body_yaw = np.unwrap(heading(R[:, 0]))
    good = sp > max(0.25, 0.6 * np.median(sp[sp > 0.2])) if (sp > 0.2).any() else sp > 0
    cands = []
    for q in range(len(peaks) - cycles):
        a, b0 = peaks[q], peaks[q + cycles]
        best = None
        for b in range(b0 - 3, b0 + 4):
            if b >= n - 2 or a < 2:
                continue
            L = (b - a) / FPS
            if not lo <= L <= hi or not good[a:b].all():
                continue
            ch = root[b] - root[a]
            dist = np.hypot(ch[0], ch[2])
            dirv = ch[[0, 2]] / max(dist, 1e-6)
            rel = root[a:b + 1][:, [0, 2]] - root[a, [0, 2]]
            bow = np.abs(rel[:, 0] * dirv[1] - rel[:, 1] * dirv[0]).max()
            turn = abs(body_yaw[b] - body_yaw[a])
            if bow > 0.12 + 0.04 * dist or turn > 0.35:
                continue
            score = np.linalg.norm(F[a] - F[b], axis=1).sum() + 2 * np.linalg.norm(V[a] - V[b], axis=1).sum()
            score += turn * 1.5 + bow * 2
            v = dist / L
            if want:
                score += 1.5 * abs(np.log(v / want))
            if prefer:
                score += prefer(F[a:b], R[a:b], idx)
            if best is None or score < best[0]:
                best = (score, a, b, v)
        if best:
            cands.append(best)
    if not cands:
        raise RuntimeError('no cycle found')
    cands.sort()
    med = np.median([(c[2] - c[1]) for c in cands])
    cands = [c for c in cands if abs((c[2] - c[1]) - med) < 0.3 * med] or cands
    return cands[min(pick, len(cands) - 1)]


def find_still(clip, lo, hi, a=0, b=None, step=3, energy=0.0, feet=3.0):
    F = clip.joints()[:, [INDEX[n] for n in ('Hips', 'Head', 'LeftHand', 'RightHand', 'LeftFoot', 'RightFoot',
                                              'LeftForeArm', 'RightForeArm')]]
    b = len(F) - 2 if b is None else min(b, len(F) - 2)
    V = np.gradient(F, axis=0)
    wts = np.array([1, 1, 1, 1, feet, feet, 0.7, 0.7])
    move = np.r_[0, np.cumsum(np.linalg.norm(V[:, 1:4], axis=2).sum(1))]
    foot = np.r_[0, np.cumsum(np.linalg.norm(V[:, 4:6], axis=2).sum(1))]
    yaw = np.unwrap(heading(clip.w('Spine2')))
    best = (1e9, a, a + int(lo * FPS))
    for i in range(max(a, 1), b - int(lo * FPS), step):
        js = np.arange(i + int(lo * FPS), min(b, i + int(hi * FPS)))
        if not len(js):
            break
        s = (np.linalg.norm(F[js] - F[i], axis=2) * wts).sum(1) + 3 * np.linalg.norm(V[js] - V[i], axis=2).sum(1)
        s += 2 * (foot[js] - foot[i])
        s -= energy * (move[js] - move[i]) / (js - i) * FPS
        seg = yaw[i:js[-1] + 1]
        swing = np.maximum.accumulate(seg) - np.minimum.accumulate(seg)
        s += 3 * np.maximum(swing[js - i] - 0.3, 0)
        reach = np.linalg.norm(F[i:js[-1] + 1, 2:4] - F[i, 2:4], axis=2).max(1)
        s += 2 * np.maximum(np.maximum.accumulate(reach)[js - i] - 0.15, 0)
        k = s.argmin()
        if s[k] < best[0]:
            best = (s[k], i, js[k])
    return best[1], best[2]


def cut(clip, a, b):
    c = Clip(clip.rig, clip.W[a:b + 1], clip.P[a:b + 1], clip.speed, False)
    return c


def face_forward(clip, bone='Hips'):
    h = heading(clip.w(bone))
    yaw_all(clip, -np.arctan2(np.sin(h).mean(), np.cos(h).mean()))
    return clip
