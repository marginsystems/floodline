import numpy as np
import clips
import pose
import hands
import carry
import props
from kin import X, Y, euler, ramp, unit, apply, rot
from rig import SIDES, SIGN

USES = {
    'clerk': ['m_walk_neutral', 'Depressed_FW', 'm_run_neutral_01', 'Stiff_FW', 'm_idle_nervous_01', 'm_knock_door'],
    'lady': ['f_walk_self-assured', 'f_run_neutral', 'LeanBack_FW', 'f_walk_neutral_01', 'f_idle_nervous_01', 'f_knock_door'],
    'guard': ['Heavyset_FW', 'm_run_neutral', 'Robot_FW', 'm_walk_fast_01', 'm_idle_nervous_02', 'm_knock_door'],
}


def packed(held, strength=1.2):
    return dict(mesh=held.mesh(), maps=held.prop['model'].atlas.maps(strength))


def nervous(clip, amount=1.0, seed=0):
    rng = np.random.default_rng(seed)
    ph = clip.phase
    a = rng.uniform(0.1, 0.25)
    b = rng.uniform(0.55, 0.7)
    g1 = ramp(ph, a, a + 0.08) * (1 - ramp(ph, a + 0.2, a + 0.3))
    g2 = ramp(ph, b, b + 0.08) * (1 - ramp(ph, b + 0.15, b + 0.25))
    d = rng.choice([-1, 1])
    pose.look(clip, yaw=(24 * g1 - 18 * g2) * d * amount, pitch=3 * g1)
    breaths = max(2, int(round(clip.duration / 1.6)))
    br = pose.wave(clip, breaths)
    pose.shoulders(clip, down=-1.5 * br * amount - 2 * amount)
    clip.turn('Spine2', euler(-1.2 * br * amount, 0, 0))
    return clip


def twitch(clip, amount=10.0, at=0.4, seed=0):
    ph = clip.phase
    g = ramp(ph, at, at + 0.04) * (1 - ramp(ph, at + 0.15, at + 0.3))
    d = 1 if seed % 2 else -1
    pose.look(clip, roll=amount * g * d, yaw=amount * 0.6 * g * d)
    return g


def thrust(held, clip, reach=(0.3, -0.15, 0.8), tilt=70.0, yaw=0.0):
    t = clip.meta['t']
    g = SIGN[held.side]
    u = ramp(t, 0.12, 0.4)
    pose.shoulders(clip, down=-5 * u, fwd=10 * u, side=held.side)
    sh = clip.j(held.side + 'Arm')
    L = clip.rig.arm
    rx, ry, rz = reach
    off = pose.keys(t, [(0, [0.15, -0.93, 0.05]), (0.14, [0.3, -0.7, -0.25]), (0.38, [rx + 0.08, ry + 0.1, rz]),
                        (0.6, [rx, ry, rz])]) * [g, 1, 1]
    v = off * L
    v = unit(v) * np.minimum(np.linalg.norm(v, axis=1), L * 0.97)[:, None]
    Rp = rot(Y, np.radians(yaw) * g * u) @ rot(X, -np.radians(tilt) * u)
    o = sh + v + apply(held.hand_R(Rp), held.t - clip.rig.at(held.side + 'Hand'))
    need = carry.clearance(held, clip, o, Rp, 0.03)
    o[:, 0] += carry.envelope(need, False, 7, 3) * g
    held.place(clip, o, Rp, np.array([0.6 * g, -0.8, -0.4]))
    carry.record(held, clip)


def clerk(body):
    held = carry.handle_grip(body, props.briefcase(), 'Right')
    C = {}

    def burden(c, k=1.0):
        pose.bend(c, roll=-6 * k)
        pose.shoulders(c, down=8 * k, side='Right')
        pose.arms_out(c, 6 * k, 'Left')

    w = clips.gait(body, 'm_walk_neutral', 1.12, upper='Depressed_FW', blend=0.75, sway=0.022, stretch=0.6)
    pose.bend(w, pitch=7)
    pose.shoulders(w, down=4, fwd=10)
    burden(w)
    pose.set_head(w, 20, 0, -4, 0.3)
    pose.swing_scale(w, 'Left', 0.7)
    hands.apply_pose(w, 'Left', hands.relaxed(body, 'Left'))
    carry.hang(held, w, swing=0.18, out=0.07, yaw=-10)
    C['walk'] = w

    r = clips.gait(body, 'm_run_neutral_01', 3.2)
    clips.frighten(r, body, 12, 70, 1.5, 'Left', ['Left'])
    burden(r, 0.6)
    carry.pump(held, r, swing=0.9, out=0.1, drop=0.8)
    C['run'] = r

    c = clips.gait(body, 'Stiff_FW', 1.15, stretch=0.7)
    pose.bend(c, roll=5, pitch=-4)
    pose.set_head(c, 8, 0, 28, 0.9)
    twitch(c, 8, 0.45, 1)
    pose.shoulders(c, down=-10, side='Left')
    hands.apply_pose(c, 'Left', hands.claw(body, 'Left', 0.8))
    carry.hang(held, c, swing=0.1, out=0.08)
    C['creep'] = c

    i = clips.idle(body, 'm_idle_nervous_01')
    burden(i, 0.8)
    pose.bend(i, pitch=5)
    pose.set_head(i, 8, 0, 0, 0.3)
    nervous(i, 0.8, 1)
    carry.hang(held, i, swing=0.2, out=0.07, yaw=-10)
    C['idle'] = i

    k = clips.knock(body, 'm', mirror=True)
    burden(k, 0.6)
    carry.hang(held, k, swing=0.3, out=0.08)
    C['knock'] = k

    l = clips.lunge(body, seed=1, arms=['Left'])
    thrust(held, l, (0.25, -0.3, 0.85), 60)
    C['lunge'] = l
    return packed(held), C


def lady(body):
    held = carry.handle_grip(body, props.handbag(), 'Left', tilt=22)
    C = {}

    def crook(c, bob=1.0, lift=0.0):
        sh = c.j('LeftArm')
        L = c.rig.arm
        anchor = c.P.mean(0) + (sh - c.P).mean(0)
        base = anchor + (c.P - c.P.mean(0)) * [0.6, 0.8 * bob, 0.6] if c.loop else sh
        wrist = base + np.array([0.08, -0.8 * L + lift, 0.3 * L])
        sw = pose.lag((c.P[:, 1] - c.P[:, 1].mean()), 3, c.loop)
        Rp = rot(Y, np.radians(-25)) @ rot(X, sw * 2.0 - 0.12)
        o = wrist + apply(held.hand_R(Rp), held.t - c.rig.at('LeftHand'))
        need = carry.clearance(held, c, o, Rp, 0.025)
        o[:, 0] += carry.envelope(need, c.loop, 9, 4) if need.max() > 0 else 0
        held.place(c, o, Rp, np.array([0.35, -0.6, -1.0]))
        carry.record(held, c)

    w = clips.gait(body, 'f_walk_self-assured', 1.25, sway=0.012)
    pose.sway(w, 0.012, roll=4, twist=6)
    pose.bend(w, pitch=-2)
    pose.shoulders(w, down=3, fwd=-4)
    pose.set_head(w, -2, 0, 3, 0.5)
    pose.swing_scale(w, 'Right', 0.8)
    hands.apply_pose(w, 'Right', hands.relaxed(body, 'Right', 0.8))
    crook(w)
    C['walk'] = w

    r = clips.gait(body, 'f_run_neutral', 3.1)
    clips.frighten(r, body, 10, 0, 1.4, 'Right', ['Right'])
    carry.pump(held, r, swing=0.8, out=0.1, drop=0.72, tilt=0.6)
    C['run'] = r

    c = clips.gait(body, 'f_walk_neutral_01', 1.15, upper='LeanBack_FW', blend=1.0)
    pose.bend(c, pitch=-8, roll=-6)
    pose.set_head(c, 18, 0, -30, 0.8)
    twitch(c, 8, 0.3, 2)
    hands.apply_pose(c, 'Right', hands.claw(body, 'Right', 0.9))
    pose.arms_out(c, 10, 'Right')
    carry.hang(held, c, swing=0.3, out=0.07, tilt=0.8)
    C['creep'] = c

    i = clips.idle(body, 'f_idle_nervous_01')
    pose.set_head(i, 2, 0, 0, 0.3)
    nervous(i, 0.9, 2)
    crook(i)
    C['idle'] = i

    k = clips.knock(body, 'f')
    if k.meta['side'] == 'Left':
        k = clips.knock(body, 'f', mirror=True)
    crook(k)
    C['knock'] = k

    l = clips.lunge(body, seed=2, lead='Right', arms=['Right'])
    thrust(held, l, (0.25, -0.25, 0.85), 55)
    C['lunge'] = l
    return packed(held), C


def guard(body):
    C = {}
    w = clips.gait(body, 'Heavyset_FW', 1.2, width=0.05, stretch=0.6)
    pose.sway(w, 0.015, roll=2, twist=5, counter=1.3)
    pose.bend(w, pitch=-3)
    pose.shoulders(w, down=-3, fwd=-2)
    pose.set_head(w, 2, 0, 0, 0.6)
    for s in SIDES:
        pose.swing_scale(w, s, 1.7)
        pose.arms_out(w, -2, s)
        w.turn(s + 'Arm', euler(-12, 0, 0))
        pose.elbow(w, s, 8)
        hands.apply_pose(w, s, hands.pose(body, s, (40, 50, 30), -3, (10, 15, 15), 20))
    C['walk'] = w

    r = clips.gait(body, 'm_run_neutral', 3.3, width=0.02)
    clips.frighten(r, body, 12, 0, 1.5, 'Right')
    C['run'] = r

    c = clips.gait(body, 'm_walk_fast_01', 1.25, upper='Robot_FW', blend=1.0, width=0.03)
    for s in SIDES:
        pose.calm(c, s + 'Arm', 0.7)
        pose.calm(c, s + 'ForeArm', 0.7)
        hands.apply_pose(c, s, hands.flat(body, s, 0.3))
    pose.calm(c, 'Spine1', 0.6)
    pose.set_head(c, 0, 0, 0, 1.0)
    ph = c.phase
    snap = ramp(ph, 0.1, 0.16) * (1 - ramp(ph, 0.6, 0.66))
    pose.look(c, yaw=24 * snap - 10, roll=16 * snap)
    k = pose.wave(c, 1, 0.25)
    k = np.tanh(2.5 * k) / np.tanh(2.5)
    c.turn('LeftArm', euler(-22 * k - 5, 0, 0))
    c.turn('RightArm', euler(22 * k - 5, 0, 0))
    for s in SIDES:
        pose.elbow(c, s, 15)
    C['creep'] = c

    i = clips.idle(body, 'm_idle_nervous_02')
    pose.set_head(i, 2, 0, 0, 0.3)
    nervous(i, 0.8, 3)
    pose.arms_out(i, 6)
    C['idle'] = i

    C['knock'] = clips.knock(body, 'm', force=2.6, tempo=0.85, gap=0.3)
    C['lunge'] = clips.lunge(body, seed=3, spread=0.08)
    return None, C
