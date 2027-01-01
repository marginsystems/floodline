import numpy as np
from scipy.ndimage import maximum_filter1d
from kin import X, Y, Z, T, apply, rot, deg, align, blur
from rig import SIGN
import hands
import pose


class Held:
    def __init__(self, body, prop, side, R, grip_rest, grip_local=(0, 0, 0), fingers=None):
        self.body, self.prop, self.side = body, prop, side
        self.R = np.asarray(R, float)
        self.grip = np.asarray(grip_rest, float)
        self.t = self.grip - self.R @ np.asarray(grip_local, float)
        self.fingers = fingers
        P = prop['model'].arrays()[0]
        self.samples = P[::max(1, len(P) // 400)]

    def mesh(self):
        return self.prop['model'].skinned(self.side + 'Hand', self.R, self.t)

    def hand_R(self, Rp):
        return Rp @ T(self.R)

    def place(self, clip, origin, Rp, pole=None, share=0.6):
        Rp = np.broadcast_to(Rp, (len(clip), 3, 3))
        Rh = self.hand_R(Rp)
        pose.reach(clip, self.side, self.t, origin, Rh, pole, share)
        if self.fingers:
            hands.apply_pose(clip, self.side, self.fingers)

    def world(self, clip):
        Rh = clip.w(self.side + 'Hand')
        return Rh @ self.R, clip.point(self.side + 'Hand', self.t)

    def points(self, clip, pts=None):
        Rp, o = self.world(clip)
        pts = self.samples if pts is None else pts
        return np.einsum('fij,vj->fvi', Rp, pts) + o[:, None]


def handle_grip(body, prop, side, tilt=10.0, flip=False, pitch=0.0, roll=0.0, back=0.012, depth=0.0):
    c, axis = hands.grip_frame(body, side, prop['radius'], tilt, depth, back)
    f, across, palm = body.rig.hand_frame(side)
    fingers = hands.wrap_grip(body, side, c, axis, prop['radius'])
    zax = -axis if flip else axis
    R = align(Z, Y, zax, -f)
    if pitch:
        R = R @ deg(X, pitch)
    if roll:
        R = R @ deg(Z, roll)
    return Held(body, prop, side, R, c, fingers=fingers)


def leg_points(body):
    if not hasattr(body, '_legpts'):
        w = body.weight('Hips', 'LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg', 'Spine')
        ids = np.flatnonzero((w > 0.6) & (body.V[:, 1] > 0.15))
        body._legpts = ids[::max(1, len(ids) // 500)]
    return body._legpts


def clearance(held, clip, origin, Rp, margin=0.02):
    body = held.body
    g = SIGN[held.side]
    L = body.skin(clip, leg_points(body))
    lo, hi = held.prop['bounds']
    Rp = np.broadcast_to(Rp, (len(clip), 3, 3))
    loc = np.einsum('fji,fvj->fvi', Rp, L - origin[:, None])
    out_dir = np.einsum('fji,j->fi', Rp, np.array([g, 0, 0.0]))
    ax = np.abs(out_dir).argmax(1)
    need = np.zeros(len(clip))
    for i in range(len(clip)):
        a = ax[i]
        others = [k for k in range(3) if k != a]
        m = np.ones(loc.shape[1], bool)
        for k in others:
            m &= (loc[i, :, k] > lo[k] - margin) & (loc[i, :, k] < hi[k] + margin)
        if not m.any():
            continue
        s = np.sign(out_dir[i, a])
        ext = (loc[i, m, a] * s).max()
        inner = lo[a] if s > 0 else -hi[a]
        need[i] = max(0.0, ext + margin - inner)
    return need


def envelope(x, loop, width=5, sigma=3.0):
    mode = 'wrap' if loop else 'nearest'
    return np.maximum(x, blur(maximum_filter1d(x, width, mode=mode), sigma, loop))


def hang(held, clip, swing=0.25, out=0.06, fwd=0.02, drop=0.97, tilt=0.5, yaw=0.0, lift=0.0, margin=0.025, base=None):
    s, g = held.side, SIGN[held.side]
    rig = clip.rig
    sh = clip.j(s + 'Arm')
    L = rig.arm
    orig = clip.j(s + 'Hand') - sh
    rel = orig - orig.mean(0)
    sw = rel[:, 2] * swing if base is None else base
    sw = np.broadcast_to(sw, (len(clip),))
    x = np.full(len(clip), out * g)
    z = fwd + sw
    y = -np.sqrt(np.maximum((L * drop) ** 2 - x ** 2 - z ** 2, 0.04)) + lift
    wrist = sh + np.c_[x, y, z]
    ang = np.arctan2(z, -y) * tilt
    Rp = rot(Y, np.full(len(clip), np.radians(yaw) * g)) @ rot(X, -ang)
    off = apply(held.hand_R(Rp), held.t - rig.at(s + 'Hand'))
    origin = wrist + off
    need = clearance(held, clip, origin, Rp, margin)
    if need.max() > 0:
        push = envelope(need, clip.loop, 9, 4.0)
        push = np.maximum(push, need.max() * 0.8) if clip.loop else push
        x = x + push * g
        y = -np.sqrt(np.maximum((L * drop) ** 2 - x ** 2 - z ** 2, 0.04)) + lift
        origin = sh + np.c_[x, y, z] + off
        rollang = np.arctan2(push, L) * 0.5 * g
        Rp = rot(Z, rollang) @ Rp
        off = apply(held.hand_R(Rp), held.t - rig.at(s + 'Hand'))
        origin = sh + np.c_[x, y, z] + off
    pole = np.array([0.3 * g, 0, -1.0])
    held.place(clip, origin, Rp, pole)
    record(held, clip)
    return clip


def pump(held, clip, swing=0.6, out=0.1, fwd=0.12, drop=0.8, tilt=0.8, yaw=0.0, margin=0.03, follow=0.5, pitch=0.0):
    s, g = held.side, SIGN[held.side]
    rig = clip.rig
    sh = clip.j(s + 'Arm')
    L = rig.arm
    orig = clip.j(s + 'Hand') - sh
    rel = orig - orig.mean(0)
    z = fwd + rel[:, 2] * swing
    x = np.full(len(clip), out * g)
    y = -L * drop + rel[:, 1] * follow + 0.25 * np.abs(rel[:, 2]) * swing
    v = np.c_[x, y, z]
    ang = np.arctan2(z, -y) * tilt + np.radians(pitch)
    Rp = rot(Y, np.full(len(clip), np.radians(yaw) * g)) @ rot(X, -ang)
    off = apply(held.hand_R(Rp), held.t - rig.at(s + 'Hand'))
    origin = sh + v + off
    need = clearance(held, clip, origin, Rp, margin)
    if need.max() > 0:
        push = np.maximum(envelope(need, clip.loop, 7, 3.0), need.max() * 0.7)
        v[:, 0] += push * g
        origin = sh + v + off
    held.place(clip, origin, Rp, np.array([0.35 * g, -0.2, -1.0]))
    record(held, clip)
    return clip


def record(held, clip):
    Rp, o = held.world(clip)
    clip.meta['penetration'] = float(clearance(held, clip, o, Rp, 0.0).max())


def flat_grip(body, prop, side, local, fingers_dir, palm_dir, fingers=None, along=0.6, lift=0.0):
    rig = body.rig
    f, _, palm = rig.hand_frame(side)
    R = align(np.asarray(fingers_dir, float), np.asarray(palm_dir, float), f, palm)
    g = pose.palm_point(body, side, along, lift)
    return Held(body, prop, side, R, g, local, fingers or hands.flat(body, side))


def follow(clip, bone, rest_point, keep=0.5, lagf=0.0, damp=0.0):
    p = clip.point(bone, rest_point)
    if damp:
        anchor = clip.P + (p - clip.P).mean(0)
        anchor = anchor.copy()
        anchor[:, 1] = p[:, 1].mean() + (clip.P[:, 1] - clip.P[:, 1].mean())
        p = p * (1 - damp) + anchor * damp
    if lagf:
        m = p.mean(0)
        p = m + pose.lag(p - m, lagf, clip.loop)
    return p, pose.upright(clip, bone, keep)


def two_hands(held, clip, origin, Rp, other, local, fingers_dir, palm_dir, fingers, poles=None):
    s = held.side
    Rp = np.broadcast_to(Rp, (len(clip), 3, 3))
    poles = poles or {k: np.array([0.6 * SIGN[k], -0.8, -0.3]) for k in ('Left', 'Right')}
    held.place(clip, origin, Rp, poles[s])
    Ra, o = held.world(clip)
    target = o + apply(Ra, np.asarray(local, float))
    R = clip.rig.hand_rot(other, apply(Ra, np.asarray(fingers_dir, float)), apply(Ra, np.asarray(palm_dir, float)))
    pose.reach(clip, other, pose.palm_point(held.body, other, 0.6), target, R, poles[other])
    hands.apply_pose(clip, other, fingers)


def cane_walk(held, clip, phase=0.0, duty=0.55, x=0.3, z=0.12, lift=0.06):
    s, g = held.side, SIGN[held.side]
    n = len(clip)
    cyc = clip.meta.get('cycles', 1)
    per = n / cyc
    travel = clip.speed / 30
    sh = clip.j(s + 'Arm')
    span = travel * per * duty
    zc = sh[:, 2].mean() + z
    xs = sh[:, 0].mean() + (x - abs(sh[:, 0].mean())) * g
    tips = np.zeros((n, 3))
    for i in range(n):
        u = ((i / per) - phase) % 1.0
        if u < duty:
            tz = zc + span / 2 - travel * per * u
            ty = 0.0
        else:
            v = (u - duty) / (1 - duty)
            a, b = zc - span / 2, zc + span / 2
            m0 = -travel * per * (1 - duty)
            h00, h10, h01, h11 = 2 * v ** 3 - 3 * v ** 2 + 1, v ** 3 - 2 * v ** 2 + v, -2 * v ** 3 + 3 * v ** 2, v ** 3 - v ** 2
            tz = h00 * a + h10 * m0 * 0.5 + h01 * b + h11 * m0 * 0.5
            ty = lift * np.sin(np.pi * v) ** 0.8
        tips[i] = [xs, ty, tz]
    want = sh + np.array([0.06 * g, -clip.rig.arm * 0.85, 0.16])
    want[:, 2] += (tips[:, 2] - zc) * 0.45
    want[:, 0] = xs - 0.03 * g
    cane_pose(held, clip, tips, want)


def cane_pose(held, clip, tips, want):
    tip_l = held.prop['tip']
    L = np.linalg.norm(tip_l)
    d = want - tips
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    o = tips + d * L
    Rp = align(-tip_l, Z, d, np.broadcast_to(Z, d.shape))
    g = SIGN[held.side]
    held.place(clip, o, Rp, np.array([0.5 * g, -0.3, -1.0]))
    return o


def cane_stand(held, clip, x=0.3, z=0.2):
    s, g = held.side, SIGN[held.side]
    sh = clip.j(s + 'Arm')
    m = sh.mean(0)
    tips = np.repeat(np.array([[m[0] + (x - abs(m[0])) * g, 0, m[2] + z]]), len(clip), 0)
    want = m + (sh - m) * 0.5 + np.array([0.05 * g, -clip.rig.arm * 0.85, 0.14])
    cane_pose(held, clip, tips, want)


def inside(held, clip, shrink=0.01):
    body = held.body
    w = body.weight('LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg')
    ids = np.flatnonzero(w > 0.7)
    ids = ids[::max(1, len(ids) // 600)]
    L = body.skin(clip, ids)
    Rp, o = held.world(clip)
    lo, hi = held.prop['bounds']
    loc = np.einsum('fji,fvj->fvi', Rp, L - o[:, None])
    depth = np.minimum(loc - (np.asarray(lo) + shrink), (np.asarray(hi) - shrink) - loc).min(-1)
    clip.meta['penetration'] = float(max(0.0, depth.max()))
