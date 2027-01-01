import numpy as np
from kin import Y, Z, T, apply, unit, rot, deg, euler, heading, part, mix, ease, mean_rot, lerp_at, align, twist, to_vec
from rig import INDEX, SIDES, SIGN, Clip, arm_ik
import feet

SPINE = [('Spine', 0.3), ('Spine1', 0.35), ('Spine2', 0.35)]


def wave(clip, k=1, shift=0.0):
    return np.sin(2 * np.pi * (clip.phase * k + shift))


def bend(clip, pitch=0.0, yaw=0.0, roll=0.0):
    for n, s in SPINE:
        clip.turn(n, euler(np.asarray(pitch) * s, np.asarray(yaw) * s, np.asarray(roll) * s))


def look(clip, pitch=0.0, yaw=0.0, roll=0.0):
    clip.turn('Neck', euler(np.asarray(pitch) * 0.4, np.asarray(yaw) * 0.4, np.asarray(roll) * 0.4))
    clip.turn('Head', euler(np.asarray(pitch) * 0.6, np.asarray(yaw) * 0.6, np.asarray(roll) * 0.6))


def steady_head(clip, amount=0.7, pitch=0.0, yaw=0.0, roll=0.0):
    target = np.broadcast_to(euler(pitch, yaw, roll), (len(clip), 3, 3))
    R = part(target @ T(clip.w('Head')), amount)
    clip.turn('Neck', part(R, 0.4))
    clip.turn('Head', part(R, 0.6))


def calm(clip, bone, amount, absolute=False):
    if absolute:
        W = clip.w(bone)
        clip.set(bone, mix(W, mean_rot(W), amount))
    else:
        L = clip.local(bone)
        clip.set_local(bone, mix(L, mean_rot(L), amount))


def limit(clip, bone, degrees, absolute=False):
    R = clip.w(bone) if absolute else clip.local(bone)
    most = np.degrees(np.linalg.norm(to_vec(R @ T(mean_rot(R))), axis=1).max())
    if most > degrees:
        calm(clip, bone, 1 - degrees / most, absolute)


def amplify(clip, bone, k):
    L = clip.local(bone)
    M = mean_rot(L)
    clip.set_local(bone, part(L @ T(M), k) @ M)


def hold_feet(clip, fn):
    goals = {s: clip.j(s + 'Foot') for s in SIDES}
    ids = [INDEX[s + b] for s in SIDES for b in ('Foot', 'ToeBase')]
    kept = clip.W[:, ids].copy()
    fn()
    clip.W[:, ids] = kept
    feet.settle(clip, goals, 0.995)


def shoulders(clip, down=0.0, fwd=0.0, side=None):
    for s in ([side] if side else SIDES):
        g = SIGN[s]
        clip.turn(s + 'Shoulder', euler(0, -np.asarray(fwd) * g, -np.asarray(down) * g))


def arms_out(clip, d, side=None):
    for s in ([side] if side else SIDES):
        clip.turn(s + 'Arm', euler(0, 0, np.asarray(d) * SIGN[s]))


def swing_scale(clip, side, k):
    amplify(clip, side + 'Arm', k)
    amplify(clip, side + 'ForeArm', k)


def elbow(clip, side, d):
    u = clip.j(side + 'ForeArm') - clip.j(side + 'Arm')
    v = clip.j(side + 'Hand') - clip.j(side + 'ForeArm')
    ax = np.cross(u, v)
    weak = np.linalg.norm(ax, axis=1) < 1e-3
    fb = apply(clip.w(side + 'Arm'), unit(np.cross(clip.rig.off[INDEX[side + 'ForeArm']], Z)))
    ax = np.where(weak[:, None], fb, unit(ax))
    clip.turn(side + 'ForeArm', deg(ax, d))


def upright(clip, bone='Spine2', keep=0.3):
    W = clip.w(bone)
    return mix(rot(Y, heading(W)), W, keep)


def reach(clip, side, grip_rest, target, R, pole=None, share=0.6):
    off = np.asarray(grip_rest) - clip.rig.at(side + 'Hand')
    R = np.broadcast_to(R, (len(clip), 3, 3))
    wrist = target - apply(R, off)
    arm_ik(clip, side, wrist, R, pole, share)


def palm_point(body, side, along=0.6, lift=0.0):
    rig = body.rig
    f, _, palm = rig.hand_frame(side)
    h = rig.at(side + 'Hand')
    k = rig.at(side + 'HandMiddle1')
    c = h + (k - h) * along
    pts = body.V[body.W[:, INDEX[side + 'Hand']] > 0.6]
    r = pts - c
    near = r[np.linalg.norm(r - np.outer(r @ palm, palm), axis=1) < 0.03]
    skin = float(np.clip(np.percentile(near @ palm, 90), 0.01, 0.03)) if len(near) else 0.018
    return c + palm * (skin + lift)


def lag(x, frames, loop=True):
    if loop:
        n = len(x)
        t = (np.arange(n) - frames) % n
        i = np.floor(t).astype(int) % n
        w = (t - np.floor(t)).reshape((-1,) + (1,) * (x.ndim - 1))
        return x[i] * (1 - w) + x[(i + 1) % n] * w
    t = np.clip(np.arange(len(x)) - frames, 0, len(x) - 1)
    return lerp_at(x, t)


def keys(t, table):
    ts = np.array([k[0] for k in table], float)
    vs = np.array([k[1] for k in table], float)
    out = np.zeros((len(t),) + vs.shape[1:])
    for i, x in enumerate(t):
        j = np.searchsorted(ts, x, side='right') - 1
        if j < 0:
            out[i] = vs[0]
        elif j >= len(ts) - 1:
            out[i] = vs[-1]
        else:
            u = ease((x - ts[j]) / (ts[j + 1] - ts[j]))
            out[i] = vs[j] * (1 - u) + vs[j + 1] * u
    return out


def repeat(clip, k):
    c = Clip(clip.rig, np.concatenate([clip.W] * k), np.concatenate([clip.P] * k), clip.speed, True)
    c.meta = dict(clip.meta)
    if 'spans' in c.meta:
        n = len(clip)
        c.meta['spans'] = {s: [(a + i * n, L) for i in range(k) for a, L in v] for s, v in clip.meta['spans'].items()}
    return c


def cyc(clip):
    return clip.meta.get('cycles', 1)


def sway(clip, amount, roll=0.0, twist=0.0, counter=1.0):
    k = cyc(clip)
    s = wave(clip, k, 0.0)

    def move():
        clip.P[:, 0] += amount * s
        clip.turn('Hips', euler(0, 0, roll * s))
        clip.turn('Hips', euler(0, -twist * wave(clip, k, 0.25), 0))
    hold_feet(clip, move)
    bend(clip, roll=-roll * s * counter, yaw=twist * wave(clip, k, 0.25) * 1.6 * counter)


def graft(lower, upper, amount=1.0, root='Spine'):
    import motion
    up = motion.retime(upper, len(lower)) if len(upper) != len(lower) else upper
    from rig import SUB
    ids = SUB[INDEX[root]]
    delta = up.W[:, ids] @ T(lower.W[:, ids])
    if amount != 1.0:
        delta = part(delta, amount)
    lower.W[:, ids] = delta @ lower.W[:, ids]
    lower.meta['source'] = f"{lower.meta['source']} + upper body of {up.meta['source']}"
    return lower


def set_head(clip, pitch=0.0, yaw=None, roll=None, calm_=0.0):
    M = mean_rot(clip.w('Head'))
    f = M[:, 2]
    p = np.degrees(np.arcsin(np.clip(-f[1], -1, 1)))
    y = np.degrees(np.arctan2(f[0], f[2]))
    r = np.degrees(np.arcsin(np.clip(M[1, 0], -1, 1)))
    target = euler(pitch, y if yaw is None else yaw, r if roll is None else roll)
    C = target @ T(M)
    clip.turn('Neck', part(C, 0.45))
    clip.set('Head', C @ clip.w('Head'))
    if calm_:
        calm(clip, 'Head', calm_, True)


def surface_at(body, bones, x, y, direction=(0, 0, 1)):
    w = body.weight(*bones)
    d = unit(np.asarray(direction, float))
    m = (w > 0.3) & (np.abs(body.V[:, 1] - y) < 0.025)
    pts = body.V[m]
    if abs(d[2]) > 0.7:
        sel = pts[np.abs(pts[:, 0] - x) < 0.025]
        if not len(sel):
            sel = pts
        return sel[np.argmax(sel @ d)].copy()
    sel = pts[np.abs(pts[:, 2] - x) < 0.03]
    if not len(sel):
        sel = pts
    return sel[np.argmax(sel @ d)].copy()


def dangle(clip, side, fwd=0.15, out=0.12, swing=0.0, bend=15.0, wrist=10.0):
    g = SIGN[side]
    n = len(clip)
    d0 = clip.rig.off[INDEX[side + 'ForeArm']]
    v0 = clip.rig.off[INDEX[side + 'Hand']]
    f = np.broadcast_to(fwd + swing, (n,))
    o = np.broadcast_to(out, (n,))
    d1 = unit(np.c_[o * g, -np.ones(n), f])
    h0 = unit(np.cross(d0, Z))
    h1 = unit(np.cross(d1, Z))
    d2 = apply(deg(h1, np.broadcast_to(bend, (n,))), d1)
    clip.set(side + 'Arm', align(d0, h0, d1, h1))
    Rv = align(v0, h0, d2, h1)
    clip.set(side + 'ForeArm', Rv)
    R = clip.rig.hand_rot(side, apply(deg(h1, wrist), d2), np.broadcast_to(np.array([-g, 0, -0.3]), (n, 3)))
    ang = twist(R @ T(Rv), d2)
    clip.set(side + 'ForeArm', rot(d2, ang * 0.6) @ Rv)
    clip.set(side + 'Hand', R)
