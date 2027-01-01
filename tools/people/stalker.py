import numpy as np
import clips
import pose
import hands
import face
import feet
import stalker_body
import stalker_look
from acts import twitch
from kin import Y, Z, euler, unit, rot
from rig import SIDES, SIGN, INDEX, arm_ik, rest_clip, leg_ik

USES = ['LimpLeft_FW', 'm_run_neutral_01', 'm_knock_door']


def claws(c, body, k=0.5):
    for s in SIDES:
        hands.apply_pose(c, s, hands.pose(body, s, (14 * k, 32 * k, 28 * k), 7, (5, 15, 20), 12, thumb_out=10))


def hunch(c, k=1.0):
    pose.bend(c, pitch=12 * k)
    c.turn('Spine2', euler(10 * k, 0, 0))
    pose.shoulders(c, down=-4 * k, fwd=12 * k)
    c.turn('Neck', euler(18 * k, 0, 0))


def creep(body):
    c = clips.gait(body, 'LimpLeft_FW', 1.25, stretch=0.8, most=1.6, width=0.02)
    hunch(c, 1.3)
    pose.bend(c, roll=-4 + 4 * pose.wave(c, 1), yaw=6 * pose.wave(c, 1, 0.3))
    pose.set_head(c, 6, 0, 16, 0.9)
    twitch(c, 8, 0.35, 1)
    for s in SIDES:
        sw = 0.16 * pose.wave(c, 1, 0.6 if s == 'Left' else 0.1)
        pose.dangle(c, s, 0.06, 0.14, sw, 14 + 6 * pose.wave(c, 1, 0.5 if s == 'Left' else 0.0))
    claws(c, body, 0.8)
    return c


def chase(body):
    c = clips.gait(body, 'm_run_neutral_01', 3.6, scale=1.15)
    def sink():
        c.P[:, 1] -= 0.08 + 0.03 * pose.wave(c, 2, 0.6)
    pose.hold_feet(c, sink)
    hunch(c, 1.8)
    pose.bend(c, yaw=10 * pose.wave(c, 1, 0.25), roll=5 * pose.wave(c, 1))
    pose.set_head(c, 0, 0, 12, 0.8)
    L = c.rig.arm
    for s in SIDES:
        g = SIGN[s]
        ph = 0.5 if s == 'Left' else 0.0
        a = 2 * np.pi * (c.phase + ph)
        sh = c.j(s + 'Arm')
        off = np.c_[np.full(len(c), 0.12 * g), -0.5 + 0.22 * np.cos(a), 0.4 + 0.42 * np.cos(a)] * L
        R = c.rig.hand_rot(s, unit(np.c_[np.zeros(len(c)), -0.5 + 0.5 * np.cos(a), np.ones(len(c))]),
                           np.broadcast_to(unit([-0.5 * g, -1, 0.0]), (len(c), 3)))
        arm_ik(c, s, sh + off, R, np.array([0.5 * g, -0.5, -0.8]))
    claws(c, body, 1.0)
    return c


def plant_stand(body, c, width=0.15, stagger=0.08):
    goals = {}
    for s in SIDES:
        g = SIGN[s]
        R = rot(Y, 0.2 * g)
        c.W[:, INDEX[s + 'Foot']] = R
        c.W[:, INDEX[s + 'ToeBase']] = R
        a = body.rig.at(s + 'Foot')
        p = np.array([width * g, a[1], stagger * g])
        goals[s] = np.repeat(p[None], len(c), 0)
        leg_ik(c, s, goals[s], pole=R @ Z)
        goals[s][:, 1] -= body.sole(c, s)[0, :, 1].min()
    drop = feet.reach_drop(c, goals, 0.98)
    c.P[:, 1] -= drop.max()
    for s in SIDES:
        leg_ik(c, s, goals[s], pole=unit([0.3 * SIGN[s], 0, 1]))
    c.meta['spans'] = {s: [(0, len(c) - 1)] for s in SIDES}


def idle(body):
    n = 150
    c = rest_clip(body.rig, n)
    br = pose.wave(c, 3)
    sw = pose.wave(c, 1)
    c.P[:, 0] += 0.03 * sw
    c.P[:, 1] += -0.05 + 0.008 * br
    plant_stand(body, c)
    hunch(c, 0.9)
    pose.bend(c, pitch=2.5 * br, roll=3 * sw)
    pose.shoulders(c, down=-3 * br)
    pose.set_head(c, 6, 0, 14, 1.0)
    twitch(c, 16, 0.3, 1)
    twitch(c, 18, 0.68, 2)
    for s in SIDES:
        pose.dangle(c, s, 0.1, 0.15, 0.05 * pose.wave(c, 1, 0.2 if s == 'Left' else 0.5), 18)
    claws(c, body, 0.7)
    c.meta['source'] = 'authored idle'
    return c


def knock(body):
    k = clips.knock(body, 'm', force=3.2, tempo=0.7, bursts=2, per=2, gap=0.4, reach=0.3)
    plant_stand(body, k, 0.14, 0.06)
    side = k.meta['side']
    z = k.j(side + 'Hand')[:, 2]
    drive = (z - z.min()) / max(np.ptp(z), 1e-4)
    hunch(k, 0.8)
    pose.bend(k, pitch=6 * pose.lag(drive, 1.5), yaw=6 * drive * SIGN[side])
    pose.set_head(k, 5, 0, 14, 0.8)
    g = SIGN[side]
    sh = k.j(side + 'Arm')
    L = k.rig.arm
    base = sh.mean(0)
    target = base + np.c_[np.zeros(len(k)), -0.2 + 0.16 * (1 - drive), 0.6 + 0.32 * drive] * L
    R = k.rig.hand_rot(side, unit(np.c_[np.zeros(len(k)), 0.9 - 0.3 * drive, 0.2 + 0.5 * drive]),
                       np.broadcast_to(unit([-0.3 * g, -0.4, 1.0]), (len(k), 3)))
    arm_ik(k, side, target, R, np.array([0.6 * g, -1.0, -0.2]))
    pose.dangle(k, 'Left' if side == 'Right' else 'Right', 0.12, 0.14, 0.0, 18)
    claws(k, body, 1.2)
    return k


def make(body, files, spec):
    stalker_body.reshape(body, 2.05)
    stalker_body.gaunt(body)
    body.measure()
    hands.find_tips(body)
    face.build(body, scream=36, drop=0.014, wide=0.008)
    maps = {'body': stalker_look.torso(body, files), 'head': stalker_look.head(body, files),
            'hair': stalker_look.cards(body)}
    c = creep(body)
    C = {'walk': c, 'creep': c.copy(), 'run': chase(body), 'idle': idle(body), 'knock': knock(body),
         'lunge': clips.lunge(body, dur=1.0, seed=9, spread=0.04, height=0.0, lean=1.2)}
    return maps, {}, None, C
