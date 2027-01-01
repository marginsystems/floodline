import numpy as np
import clips
import pose
import hands
import tailor
from acts import nervous, twitch
import motion
from kin import euler, unit, apply, blur
from rig import SIDES, SIGN, arm_ik, INDEX, SUB

USES = {
    'hoodie': ['HandsInPockets_FW', 'm_run_neutral_01', 'BentForward_FW', 'm_idle_nervous_02', 'm_knock_door'],
    'worker': ['LimpRight_FW', 'm_run_injured', 'm_run_neutral', 'm_walk_drunk', 'm_idle_nervous_03', 'm_knock_door'],
}
TORSO = ('Hips', 'Spine', 'Spine1', 'Spine2')


def hoodie(body):
    rig = body.rig
    y0 = rig.at('Hips')[1] + 0.09
    y1 = y0 + 0.2
    hw = min(body.half_width(y0 + 0.05), 0.17)
    w0, w1 = hw * 0.95, hw * 0.5
    pk = tailor.pocket(body, y0, y1, w0, w1, 0.045)
    v = 0.55
    ym = y0 + v * 0.2
    xm = w0 + (w1 - w0) * v ** 1.3
    zm = float(pk['depth'](xm, ym)[0])
    zi = float(pk['depth'](xm * 0.5, ym - 0.05)[0])

    def pockets(c, sides=SIDES):
        for s in sides:
            g = SIGN[s]
            entry = np.array([xm * g, ym, zm + 0.012])
            inside = np.array([xm * 0.45 * g, ym - 0.06, zi - 0.005])
            fd = unit(inside - entry)
            wrist = entry - fd * 0.01 + [0, 0, 0.01]
            target = c.point('Spine', wrist)
            Wb = c.w('Spine')
            R = rig.hand_rot(s, apply(Wb, fd), apply(Wb, unit([-0.2 * g, 0, -1.0])))
            arm_ik(c, s, target, R, apply(Wb, np.array([0.6 * g, -0.5, -0.8])))
            hands.apply_pose(c, s, hands.pose(body, s, (25, 30, 20), -5, (10, 15, 15), 35))

    def slouch(c, k=1.0):
        pose.bend(c, pitch=8 * k)
        c.turn('Spine2', euler(6 * k, 0, 0))
        pose.shoulders(c, down=5 * k, fwd=10 * k)
        c.turn('Neck', euler(8 * k, 0, 0))
        pose.set_head(c, 12 * k, 0, 0, 0.3)

    C = {}
    w = clips.gait(body, 'HandsInPockets_FW', 1.15, stretch=0.5, lift=0.8)
    slouch(w)
    pose.sway(w, 0.01, twist=4, counter=1.5)
    pockets(w)
    C['walk'] = w

    r = clips.gait(body, 'm_run_neutral_01', 3.5, mirror=True)
    clips.frighten(r, body, 14, 75, 1.6, 'Right')
    C['run'] = r

    c = clips.gait(body, 'BentForward_FW', 1.2, stretch=0.7)
    pose.bend(c, pitch=-12)
    pose.set_head(c, 5, 0, -20, 0.8)
    twitch(c, 8, 0.5, 4)
    for s in SIDES:
        sw = pose.wave(c, 1, 0.6 if s == 'Left' else 0.1)
        pose.dangle(c, s, 0.08 if s == 'Left' else 0.3, 0.16, 0.14 * sw, 14 if s == 'Left' else 30)
        hands.apply_pose(c, s, hands.claw(body, s, 0.7))
    C['creep'] = c

    i = clips.idle(body, 'm_idle_nervous_02', window=(8, 30))
    slouch(i, 0.8)
    nervous(i, 0.9, 7)
    pockets(i)
    C['idle'] = i

    k = clips.knock(body, 'm', force=2.2, bursts=2, gap=0.45)
    pockets(k, ['Left'])
    C['knock'] = k

    C['lunge'] = clips.lunge(body, dur=0.9, seed=7, lead='Right', height=0.05)
    return None, C


def worker(body):
    rig = body.rig
    y = rig.at('Spine1')[1] + 0.03
    p = pose.surface_at(body, TORSO, -0.07, y)

    def ribs(c):
        target = c.point('Spine1', p)
        Wb = c.w('Spine1')
        R = rig.hand_rot('Right', apply(Wb, unit([1.0, 0.1, 0.25])), apply(Wb, unit([0.25, 0, -1.0])))
        pose.reach(c, 'Right', pose.palm_point(body, 'Right', 0.6, 0.0), target, R,
                   apply(Wb, np.array([-0.6, -1.0, -0.3])))
        hands.apply_pose(c, 'Right', hands.pose(body, 'Right', (8, 14, 10), 4, (5, 10, 10), 10, thumb_out=10))

    C = {}
    w = clips.gait(body, 'LimpRight_FW', 1.03, stretch=0.8, most=1.5)
    a, L = w.meta['spans']['Right'][0]
    n = len(w)
    ph = ((np.arange(n) - a) % n) / max(L, 1)
    load = np.where(ph <= 1, np.sin(np.pi * np.clip(ph, 0, 1)), 0)
    load = blur(load, 1.5)
    pose.bend(w, pitch=12 + 6 * load, roll=6 + 8 * load)
    def dip():
        w.P[:, 1] -= 0.03 * load
    pose.hold_feet(w, dip)
    pose.shoulders(w, down=6, fwd=8, side='Right')
    pose.set_head(w, 10, 0, 6, 0.3)
    pose.look(w, pitch=5 * load)
    pose.arms_out(w, 10, 'Left')
    pose.swing_scale(w, 'Left', 1.6)
    hands.apply_pose(w, 'Left', hands.relaxed(body, 'Left', 1.3))
    ribs(w)
    C['walk'] = w

    r = clips.gait(body, 'm_run_injured', 2.9)
    pose.set_head(r, 8, 0, 0, 0.3)
    g = 0.7 + 0.1 * pose.wave(r, 1, 0.1)
    pose.look(r, yaw=45 * g)
    src = clips.gait(body, 'm_run_neutral', 2.9)
    src = motion.retime(src, len(r))
    for b in SUB[INDEX['LeftArm']]:
        r.W[:, b] = src.W[:, b]
    r.meta['source'] += ' + left arm of Rocketbox m_run_neutral'
    pose.swing_scale(r, 'Left', 1.4)
    pose.arms_out(r, 10, 'Left')
    hands.apply_pose(r, 'Left', hands.pose(body, 'Left', (25, 30, 20), 6))
    ribs(r)
    C['run'] = r

    c = clips.gait(body, 'm_walk_drunk', 1.2, stretch=0.6)
    pose.sway(c, 0.04)
    pose.bend(c, roll=6 * pose.wave(c, 1), pitch=8)
    pose.set_head(c, 12, 0, -28, 0.5)
    pose.look(c, roll=8 * pose.wave(c, 1, 0.2))
    for s in SIDES:
        hands.apply_pose(c, s, hands.claw(body, s, 0.8))
    pose.shoulders(c, down=-10, side='Right')
    pose.arms_out(c, 14, 'Left')
    C['creep'] = c

    i = clips.idle(body, 'm_idle_nervous_03', window=(10, 30))
    pose.bend(i, pitch=8, roll=5)
    pose.set_head(i, 8, 0, 4, 0.3)
    nervous(i, 0.8, 8)
    ribs(i)
    C['idle'] = i

    k = clips.knock(body, 'm', mirror=True, force=2.4, tempo=0.9)
    ribs(k)
    C['knock'] = k

    C['lunge'] = clips.lunge(body, seed=8, spread=0.05, lean=1.1)
    return None, C
