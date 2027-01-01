import numpy as np
from scipy.signal import find_peaks
import source
import motion
import feet
import pose
import hands
from kin import X, Y, Z, FPS, apply, unit, rot, deg, euler, mix, ramp, blur, heading, mean_rot
from rig import INDEX, SIDES, SIGN, Clip, leg_ik, arm_ik, two_bone, rest_clip


def is_style(src):
    return src[0].isupper()


def gait(body, src, speed=None, cycles=1, mirror=False, pick=0, lo=None, hi=None, stretch=0.5, width=0.0,
         level=None, prefer=None, wrist=0.35, lift=1.0, yaw_fix=0.0, flat=0.0, most=1.6, upper=None, blend=1.0,
         sway=0.0, scale=None):
    run = src.endswith('_FR') or '_run_' in src
    if is_style(src) and cycles > 1:
        one = gait(body, src, speed, 1, mirror, pick, lo, hi, stretch, width, level, prefer, wrist, lift, yaw_fix, flat,
                   most, upper, blend, sway, scale)
        out = pose.repeat(one, cycles)
        out.meta['cycles'] = cycles
        return out
    if is_style(src):
        d = source.style(src)
        idx = {n: i for i, n in enumerate(d['names'])}
        k = body.rig.leg / (np.linalg.norm(d['rest'][idx['LeftKnee']] - d['rest'][idx['LeftHip']]) +
                            np.linalg.norm(d['rest'][idx['LeftAnkle']] - d['rest'][idx['LeftKnee']]))
        score, a, b, v = motion.find_cycle(d, cycles, lo or (0.45 if run else 0.75) * cycles,
                                           hi or (1.3 if run else 2.6) * cycles,
                                           speed / k if speed else None, pick, prefer)
        raw = motion.from_style(body, d, a, b + 1, wrist)
        clip = motion.make_loop(raw)
        clip.meta['source'] = f'100STYLE {src}'
        clip.meta['cut'] = [int(d['start'] + 2 * a), int(d['start'] + 2 * b)]
        clip.meta['score'] = float(score)
    else:
        raw = motion.from_rocketbox(body, src)
        if len(raw) > 61:
            raw = motion.cut(raw, 0, (len(raw) - 1) // 2)
        clip = motion.make_loop(raw)
        clip.meta['source'] = f'Rocketbox {src}'
        if cycles > 1:
            clip = pose.repeat(clip, cycles)
    if mirror:
        clip = clip.mirrored()
        clip.meta['source'] += ' (mirrored)'
    clip.meta['natural'] = clip.speed
    clip.meta['cycles'] = cycles
    motion.centre(clip)
    feet.ground(body, clip, 10)
    if speed:
        r = speed / clip.speed
        s = r ** stretch
        s = float(np.clip(s, 0.7, most)) if scale is None else scale
        if abs(s - 1) > 0.01 or width or lift != 1:
            feet.stride(body, clip, s, width, lift)
        n = max(12, int(round(len(clip) * clip.speed / speed)))
        if n != len(clip):
            clip = motion.retime(clip, n)
    elif width or lift != 1:
        feet.stride(body, clip, 1.0, width, lift)
    spans = {s: feet.detect(body, clip, s, cycles) for s in SIDES}
    lv = (0.8 if is_style(src) else 0.3) if level is None else level
    if lv or yaw_fix or flat:
        feet.level_feet(body, clip, spans, lv, yaw_fix, flat)
    feet.plant(body, clip, cycles)
    clip = feet.to_contact(clip)
    if is_style(src):
        for s in SIDES:
            hands.apply_pose(clip, s, hands.relaxed(body, s))
    if upper:
        up = gait(body, upper, None, cycles, mirror)
        pose.graft(clip, up, blend)
    if sway or (not is_style(src) and np.ptp(clip.P[:, 0]) < 0.01):
        pose.sway(clip, sway or (0.008 if run else 0.015))
    return clip


def frighten(clip, body, lean=10.0, glance=0.0, wild=1.3, side='Left', arms=SIDES):
    pose.bend(clip, pitch=lean)
    pose.shoulders(clip, down=-5, fwd=6)
    for s in arms:
        pose.swing_scale(clip, s, min(wild, 1.25))
        pose.arms_out(clip, 9, s)
        clip.turn(s + 'Arm', euler(-14, 0, 0))
        hands.apply_pose(clip, s, hands.pose(body, s, (25, 30, 20), 6, (5, 10, 10), 10, thumb_out=10))
    pose.set_head(clip, -2, 0, 0, 0.3)
    if glance:
        g = 0.62 + 0.1 * pose.wave(clip, 1, 0.1)
        pose.bend(clip, yaw=glance * 0.3 * g * SIGN[side])
        pose.look(clip, yaw=glance * 0.7 * g * SIGN[side], roll=-4 * SIGN[side])
    else:
        pose.look(clip, yaw=5 * pose.wave(clip, 1, 0.2), pitch=3 * pose.wave(clip, 2, 0.1))
    return clip


def idle(body, src, lo=3.5, hi=5.5, window=None, energy=0.3, mirror=False):
    if is_style(src):
        raw = motion.from_style(body, source.style(src))
        name = f'100STYLE {src}'
    else:
        raw = motion.from_rocketbox(body, src)
        name = f'Rocketbox {src}'
    a, b = (int(window[0] * FPS), int(window[1] * FPS)) if window else (0, len(raw))
    i, j = motion.find_still(raw, lo, hi, a, b, 4, energy)
    clip = motion.make_loop(motion.cut(raw, i, j), travel=False, spread=0.6)
    motion.face_forward(clip)
    if mirror:
        clip = clip.mirrored()
        name += ' (mirrored)'
    motion.centre(clip)
    pose.limit(clip, 'Hips', 5, True)
    for b in ('Spine', 'Spine1', 'Spine2'):
        pose.limit(clip, b, 4)
    lean = np.degrees(heading(mean_rot(clip.w('Spine2'))))
    pose.bend(clip, yaw=-0.7 * lean)
    for s in SIDES:
        pose.limit(clip, s + 'Shoulder', 4)
        pose.limit(clip, s + 'Arm', 10)
        pose.limit(clip, s + 'ForeArm', 12)
    off = clip.P - clip.P.mean(0)
    far = np.linalg.norm(off, axis=1).max()
    if far > 0.03:
        clip.P = clip.P.mean(0) + off * (0.03 / far)
    feet.stand(body, clip)
    pose.calm(clip, 'Neck', 0.3)
    pose.calm(clip, 'Head', 0.4, True)
    pose.limit(clip, 'Head', 10, True)
    clip.meta['source'] = name
    clip.meta['cut'] = [int(i), int(j)]
    if is_style(src):
        for s in SIDES:
            hands.apply_pose(clip, s, hands.relaxed(body, s))
    return clip


def knock(body, sex, mirror=False, bursts=2, per=3, force=2.2, gap=0.35, tempo=1.0, reach=0.16):
    src = f'{sex}_knock_door'
    raw = motion.from_rocketbox(body, src)
    side = max(SIDES, key=lambda s: raw.j(s + 'Hand')[:, 1].max())
    hand = raw.j(side + 'HandMiddle1')
    up = np.flatnonzero(hand[:, 1] > hand[:, 1].max() - 0.1)
    a, b = up[0], up[-1]
    rel = hand[:, 2] - raw.P[:, 2]
    pk, _ = find_peaks(rel[a:b + 1], prominence=0.01, distance=4)
    pk = pk + a
    if len(pk) > 1:
        period = int(round(np.median(np.diff(pk))))
        ok = np.flatnonzero(np.diff(pk) > period * 1.8)
        if len(ok):
            pk = pk[:ok[0] + 1]
    else:
        period = 7
    tr = [p0 + int(np.argmin(rel[p0:p1])) for p0, p1 in zip(pk[:-1], pk[1:])]
    if len(pk) > 1:
        lo = max(0, pk[0] - period)
        tr = [lo + int(np.argmin(rel[lo:pk[0]]))] + tr
    if len(tr) < 2:
        tr = [a + 4, b - 4]
    i, j = tr[0], tr[min(len(tr) - 1, per)]
    burst = motion.make_loop(motion.cut(raw, i, j), travel=False)
    n = len(burst)
    nb = max(6, int(round(n / tempo)))
    if nb != n:
        burst = motion.retime(burst, nb)
    g = int(round(gap * FPS))
    hold = np.repeat(burst.W[:1], g, 0)
    holdp = np.repeat(burst.P[:1], g, 0)
    W = np.concatenate([np.concatenate([burst.W, hold])] * bursts)
    P = np.concatenate([np.concatenate([burst.P, holdp])] * bursts)
    clip = Clip(body.rig, W, P, 0.0, True)
    motion.face_forward(clip, 'Spine2')
    name = f'Rocketbox {src}'
    if mirror:
        clip = clip.mirrored()
        side = 'Left' if side == 'Right' else 'Right'
        name += ' (mirrored)'
    motion.centre(clip)
    feet.stand(body, clip)
    m = len(clip)
    z = clip.j(side + 'HandMiddle1')[:, 2]
    zz = np.r_[z, z, z]
    hits, _ = find_peaks(zz, prominence=max(0.008, 0.35 * np.ptp(z)), distance=4)
    hits = sorted(set(int(h - m) for h in hits if m <= h < 2 * m))
    drive = (z - z.min()) / max(np.ptp(z), 1e-4)
    drive = blur(drive, 0.7)
    target = clip.j(side + 'Hand').copy()
    extra = (force - 1) * 0.08
    sg = SIGN[side]
    target[:, 2] += reach - (1 - drive) * extra
    target[:, 1] += (1 - drive) * extra * 0.25 - 0.07
    target[:, 0] -= 0.02 * sg
    lagd = pose.lag(drive, 1.5)

    def push():
        clip.P[:, 2] += 0.012 * lagd * force / 1.8
        clip.P[:, 1] += 0.006 * pose.wave(clip, bursts) - 0.01
    pose.hold_feet(clip, push)
    pose.bend(clip, pitch=2.5 * lagd * force / 1.8, yaw=-3 * lagd * sg)
    pose.set_head(clip, 6, 0, 0, 0.3)
    pose.look(clip, pitch=2 * pose.lag(drive, 3), yaw=4 * pose.wave(clip, 1))
    two_bone(clip, side + 'Arm', side + 'ForeArm', side + 'Hand', target, fallback=np.array([0.5 * sg, -1, 0]))
    clip.meta.update(source=name, cut=[int(i), int(j)], side=side, hits=[round(h / m, 3) for h in hits])
    return clip


def lunge(body, dur=1.0, lead='Left', depth=1.0, seed=0, arms=SIDES, lean=1.0, spread=0.0, height=0.0):
    rig = body.rig
    rng = np.random.default_rng(seed)
    n = int(round(dur * FPS)) + 1
    t = np.arange(n) / FPS
    clip = rest_clip(rig, n)
    clip.loop = False
    sc = rig.leg / 0.8
    K = lambda *kv: pose.keys(t, kv)
    go = K((0, 0), (0.14, -0.2), (0.38, 1.1), (0.52, 0.96), (0.7, 1.0))
    shake = np.sin(t * 60) * ramp(t, 0.38, 0.5) * (1 - ramp(t, 0.75, dur))
    clip.P[:, 0] = 0
    clip.P[:, 2] = -0.12 * sc + go * 0.24 * depth * sc
    clip.P[:, 1] = rig.rest[0, 1] + K((0, -0.03), (0.14, -0.08), (0.32, -0.04), (0.46, -0.12), (0.65, -0.1)) * sc
    clip.P[:, 0] += go * 0.02 * SIGN[lead]
    g = np.maximum(go, -0.3)
    clip.turn('Hips', euler(12 * g * lean, -10 * g * SIGN[lead], 0))
    pose.bend(clip, pitch=24 * g * lean + shake * 0.8, yaw=12 * g * SIGN[lead], roll=rng.uniform(-7, 7) * g)
    tilt = rng.choice([-1, 1]) * rng.uniform(6, 14)
    pose.steady_head(clip, 1.0)
    pose.look(clip, pitch=K((0, 10), (0.14, 16), (0.36, -12), (0.55, -4)) + shake * 1.5, roll=tilt * g)
    goals = {}
    step = ramp(t, 0.12, 0.4)
    for s in SIDES:
        f, tb = INDEX[s + 'Foot'], INDEX[s + 'ToeBase']
        start = np.array([0.12 * SIGN[s] * sc, 0, -0.14 * sc + (0.05 if s == lead else -0.03)])
        if s == lead:
            yaw = 0.12 * SIGN[s]
            end = start + [0.03 * SIGN[s], 0, 0.52 * depth * sc]
            p = start + (end - start) * step[:, None]
            p[:, 1] = 0.09 * np.sin(np.pi * step) * sc
            pitch = -14 * np.sin(np.pi * step) * step
        else:
            yaw = 0.45 * SIGN[s]
            p = np.repeat(start[None], n, 0)
            pitch = 30 * np.clip(go, 0, 1.1)
        R = rot(Y, np.full(n, yaw)) @ deg(X, pitch)
        clip.W[:, f] = R
        clip.W[:, tb] = rot(Y, np.full(n, yaw)) @ deg(X, np.minimum(pitch, 0))
        d = body.soles[s]
        ank0 = rig.at(s + 'Foot')
        piv = d['ball']
        Ry = rot(Y, yaw)
        ank = p + Ry @ (piv - ank0 * [1, 0, 1]) + apply(R, ank0 - piv)
        clip.W[:, INDEX[s + 'UpLeg']] = Ry
        clip.W[:, INDEX[s + 'Leg']] = Ry
        leg_ik(clip, s, ank, pole=Ry @ Z)
        S = body.sole(clip, s)
        goals[s] = ank.copy()
        goals[s][:, 1] += p[:, 1] - S[..., 1].min(1)
    drop = feet.reach_drop(clip, goals, 0.985)
    clip.P[:, 1] -= np.maximum(drop, blur(drop, 2, False))
    for s in SIDES:
        leg_ik(clip, s, goals[s], pole=unit(np.array([0.25 * SIGN[s], 0, 1.0])))
    clip.meta['spans'] = {}
    lunge_arms(clip, body, t, arms, spread, height)
    clip.meta['source'] = 'authored lunge'
    clip.meta['t'] = t
    return clip


def lunge_arms(clip, body, t, sides, spread=0.0, height=0.0):
    rig = body.rig
    L = rig.arm
    for s in sides:
        g = SIGN[s]
        tt = t - (0.0 if s == 'Left' else 0.035)
        u = ramp(tt, 0.1, 0.36)
        pose.shoulders(clip, down=-8 * u, fwd=14 * u, side=s)
        sh = clip.j(s + 'Arm')
        off = pose.keys(tt, [(0, [0.12, -0.8, 0.25]), (0.14, [0.3, -0.35, 0.05]), (0.36, [0.3, 0.28, 0.92]),
                             (0.5, [0.1, 0.08, 0.95]), (0.7, [0.12, 0.06, 0.96])])
        off = off * [g, 1, 1]
        off[:, 0] += spread * g
        off[:, 1] += height * u
        trem = np.sin(tt * 50 + g) * ramp(tt, 0.42, 0.55) * (1 - ramp(tt, 0.75, t[-1])) * 0.01
        v = off * L + np.c_[trem, trem * 0.7, 0 * trem]
        target = sh + unit(v) * np.minimum(np.linalg.norm(v, axis=1), L * 0.975)[:, None]
        fing = unit(np.array([0, -1, 0.4]) * (1 - u[:, None]) + np.array([0.15 * g, 0.9, 0.45]) * u[:, None])
        palm = unit(np.array([-g, 0, 0.1]) * (1 - u[:, None]) + np.array([-0.25 * g, -0.4, 0.9]) * u[:, None])
        R = rig.hand_rot(s, fing, palm)
        arm_ik(clip, s, target, R, np.array([0.7 * g, -0.8, -0.1]))
        a, b = hands.claw(body, s, 0.4), hands.claw(body, s, 0.85)
        c = ramp(tt, 0.38, 0.52)
        H = clip.w(s + 'Hand')
        for k in a:
            clip.W[:, INDEX[k]] = H @ mix(np.broadcast_to(a[k], H.shape), np.broadcast_to(b[k], H.shape), c)
