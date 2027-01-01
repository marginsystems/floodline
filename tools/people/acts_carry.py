import numpy as np
import clips
import pose
import hands
import carry
import props
from acts import packed, nervous, twitch, thrust
from kin import X, Z, euler, ramp, unit, apply, mix
from rig import SIDES, SIGN

USES = {
    'nurse': ['f_walk_fast_01', 'f_run_neutral_01', 'Zombie_FW', 'f_walk_neutral', 'f_idle_nervous_02', 'f_knock_door'],
    'courier': ['Rushed_FW', 'm_run_neutral', 'DragRightLeg_FW', 'm_idle_nervous_03', 'm_knock_door'],
    'elder': ['WalkingStickRight_FW', 'Old_FW', 'm_run_slow_01', 'Morris_FW', 'm_idle_nervous_01', 'm_knock_door'],
}
TORSO = ('Spine', 'Spine1', 'Spine2')


def chest_front(body, y, x0=-0.12, x1=0.12, h=0.12):
    w = body.weight(*TORSO, 'LeftShoulder', 'RightShoulder')
    m = (w > 0.5) & (np.abs(body.V[:, 1] - y) < h) & (body.V[:, 0] > x0) & (body.V[:, 0] < x1)
    return float(body.V[m, 2].max())


def rest_on_chest(body, x, y, W, H, yaw, roll):
    w = body.weight(*TORSO, 'Hips')
    pts = body.V[(w > 0.5) & (body.V[:, 2] > 0)]
    best = None
    for pitch in range(-20, 11, 2):
        R = euler(pitch, yaw, roll)
        loc = (pts - [x, y, 0]) @ R
        m = (np.abs(loc[:, 0]) < W / 2) & (np.abs(loc[:, 1]) < H / 2)
        need = loc[m, 2].max()
        top = loc[m & (loc[:, 1] > 0), 2].max()
        bot = loc[m & (loc[:, 1] <= 0), 2].max()
        gap = abs(top - bot)
        if best is None or gap < best[0]:
            best = (gap, R, need)
    _, R, need = best
    return np.array([x, y, 0]) + R @ [0, 0, need + 0.008], R


def nurse(body):
    prop = props.clipboard()
    W, H, D = prop['size']
    rig = body.rig
    side = 'Left'
    fdir = unit([-1.0, 0.45, 0.0])
    local = np.array([0.035, -0.07, D / 2 + 0.012])
    fingers = hands.pose(body, side, (4, 6, 4), -3, (0, 5, 5), 5, thumb_out=15)
    held = carry.flat_grip(body, prop, side, local, fdir, -Z, fingers, along=0.55)
    y = rig.at('Spine2')[1] - 0.06
    anchor, tilt = rest_on_chest(body, 0.03, y, W, H, 8, -14)

    def hug(c, off=(0, 0, 0), extra=None, keep=0.85):
        o, Rb = carry.follow(c, 'Spine2', anchor + np.asarray(off), keep)
        Rp = Rb @ (tilt if extra is None else extra @ tilt)
        held.place(c, o, Rp, apply(Rb, np.array([0.55, -1.0, -0.1])))

    C = {}
    w = clips.gait(body, 'f_walk_fast_01', 1.6)
    pose.bend(w, pitch=6)
    pose.set_head(w, 3, 0, 0, 0.5)
    pose.swing_scale(w, 'Right', 1.25)
    pose.elbow(w, 'Right', 18)
    hands.apply_pose(w, 'Right', hands.relaxed(body, 'Right'))
    hug(w)
    C['walk'] = w

    r = clips.gait(body, 'f_run_neutral_01', 3.2)
    clips.frighten(r, body, 10, 70, 1.5, 'Right', ['Right'])
    hug(r, (0.01, -0.02, 0.02), euler(0, 0, -10))
    C['run'] = r

    c = clips.gait(body, 'f_walk_neutral', 1.2, upper='Zombie_FW', blend=1.0, sway=0.03)
    pose.set_head(c, 12, 0, 25, 0.7)
    twitch(c, 8, 0.5, 3)
    hands.apply_pose(c, 'Right', hands.claw(body, 'Right', 1.0))
    c.turn('RightHand', euler(25, 0, 0))
    o, Rb = carry.follow(c, 'Spine2', anchor + [0.08, -0.12, 0.14], 0.6, 2)
    held.place(c, o, Rb @ euler(-50, 20, -30), np.array([0.6, -1, -0.2]))
    C['creep'] = c

    i = clips.idle(body, 'f_idle_nervous_02')
    pose.set_head(i, 3, 0, 0, 0.3)
    nervous(i, 1.0, 4)
    hug(i)
    C['idle'] = i

    k = clips.knock(body, 'f')
    if k.meta['side'] == 'Left':
        k = clips.knock(body, 'f', mirror=True)
    hug(k, (0.03, -0.03, 0.0))
    C['knock'] = k

    l = clips.lunge(body, seed=4, lead='Right', arms=['Right'])
    t = l.meta['t']
    u = ramp(t, 0.12, 0.4)
    sh = l.j('LeftArm')
    o0, Rb = carry.follow(l, 'Spine2', anchor, 0.85)
    R1 = rig.hand_rot(side, unit([-0.1, 0.3, 1.0]), unit([-1.0, 0, 0])) @ held.R
    o1 = sh + np.array([0.08, -0.08, rig.arm * 0.95]) - R1 @ local
    o = o0 * (1 - u[:, None]) + o1 * u[:, None]
    held.place(l, o, mix(Rb @ tilt, np.broadcast_to(R1, Rb.shape), u), np.array([0.7, -1, -0.2]))
    C['lunge'] = l
    for c in C.values():
        carry.inside(held, c, 0.0)
    return packed(held), C


def courier(body):
    prop = props.parcel()
    S = prop['size']
    rig = body.rig
    hx, hy, hz = S / 2
    fd = unit([0, -0.25, 1.0])
    grip = {s: hands.pose(body, s, (10, 14, 10), 3, (0, 8, 8), 0, thumb_out=25) for s in SIDES}
    loc_r = np.array([-hx - 0.002, -0.03, -0.04])
    loc_l = np.array([hx + 0.002, -0.03, -0.04])
    held = carry.flat_grip(body, prop, 'Right', loc_r, fd, X, grip['Right'])
    y = rig.at('Spine')[1] + 0.1
    zf = chest_front(body, y, -0.15, 0.15, 0.13)
    anchor = np.array([0, y, zf + hz + 0.05])

    def hold(c, off=(0, 0, 0), R=None, keep=0.35, lagf=1.5, damp=0.5):
        o, Rb = carry.follow(c, 'Spine1', anchor + np.asarray(off), keep, lagf, damp)
        Rp = Rb @ (euler(-6, 0, 0) if R is None else R)
        poles = {s: np.array([0.7 * SIGN[s], -0.8, -0.4]) for s in SIDES}
        carry.two_hands(held, c, o, Rp, 'Left', loc_l, fd, -X, grip['Left'], poles)

    def tuck(c):
        Rl = euler(0, 15, 0) @ euler(0, 0, 84)
        at = np.array([-0.3, y + 0.06, zf - 0.02])
        o, Rb = carry.follow(c, 'Spine1', at, 0.6, 1.0, 0.3)
        Rp = Rb @ Rl
        w = body.weight(*TORSO, 'Hips', 'RightUpLeg')
        ids = np.flatnonzero(w > 0.6)[::3]
        loc = np.einsum('fji,fvj->fvi', Rp, body.skin(c, ids) - o[:, None])
        m = (np.abs(loc[..., 0]) < hx) & (np.abs(loc[..., 2]) < hz)
        gap = loc[..., 1][m].max() + hy
        o = o + apply(Rp, np.array([0, gap - 0.005, 0]))
        held.place(c, o, Rp, np.array([-0.7, -0.6, -0.8]))

    C = {}
    w = clips.gait(body, 'Rushed_FW', 1.8, stretch=0.5)
    pose.bend(w, pitch=-8)
    pose.set_head(w, 6, 0, 0, 0.5)
    hold(w)
    C['walk'] = w

    r = clips.gait(body, 'm_run_neutral', 3.4)
    clips.frighten(r, body, 6, 0, 1.0, 'Left', [])
    hold(r, (0, 0.08, 0.02), euler(-12, 0, 0), lagf=2)
    C['run'] = r

    c = clips.gait(body, 'DragRightLeg_FW', 1.08, stretch=0.6, most=1.5)
    pose.bend(c, roll=-8, pitch=14)
    twitch(c, 8, 0.45, 5)
    pose.set_head(c, 15, 0, -30, 0.7)
    hold(c, (0.02, 0.0, 0.06), euler(8, 8, -14), keep=0.6, lagf=3)
    C['creep'] = c

    i = clips.idle(body, 'm_idle_nervous_03')
    pose.set_head(i, 3, 0, 0, 0.3)
    nervous(i, 1.0, 5)
    hold(i, (0, -0.03, 0), damp=0.2, lagf=0)
    C['idle'] = i

    k = clips.knock(body, 'm', mirror=True, force=2.2)
    tuck(k)
    C['knock'] = k

    l = clips.lunge(body, seed=5, arms=[], lean=1.15)
    t = l.meta['t']
    u = ramp(t, 0.12, 0.4)
    pose.shoulders(l, down=-6 * u, fwd=16 * u)
    back = ramp(t, 0.0, 0.14) * (1 - u)
    o, Rb = carry.follow(l, 'Spine1', anchor, 0.3)
    mid = (l.j('LeftArm') + l.j('RightArm')) / 2
    far = mid + np.array([0, -0.1, rig.arm * 0.93 + 0.1])
    o = o + np.c_[0 * u, -0.05 * back, -0.03 * back]
    o = o * (1 - u[:, None]) + far * u[:, None]
    Rp = Rb @ euler(-6 - 8 * u, 0, 0)
    poles = {s: np.array([0.8 * SIGN[s], -0.8, -0.3]) for s in SIDES}
    carry.two_hands(held, l, o, Rp, 'Left', loc_l, fd, -X, grip['Left'], poles)
    C['lunge'] = l
    for c in C.values():
        carry.inside(held, c)
    return packed(held, 0.8), C


def elder(body):
    rig = body.rig
    w = clips.gait(body, 'WalkingStickRight_FW', 0.9, upper='Old_FW', blend=0.8, scale=0.85, width=0.02)
    pose.bend(w, pitch=8)
    pose.shoulders(w, fwd=8, down=2)
    pose.set_head(w, 14, 0, 0, 0.4)
    sh = w.j('RightArm').mean(0)
    length = float(np.clip(sh[1] - rig.arm * 0.86 - 0.08, 0.7, 1.0))
    held = carry.handle_grip(body, props.cane(length), 'Right', tilt=18)
    C = {}
    pose.swing_scale(w, 'Left', 1.3)
    hands.apply_pose(w, 'Left', hands.relaxed(body, 'Left', 1.2))
    carry.cane_walk(held, w, phase=0.0, duty=0.55, x=abs(sh[0]) + 0.1, z=0.12)
    C['walk'] = w

    r = clips.gait(body, 'm_run_slow_01', 2.65)
    clips.frighten(r, body, 12, 0, 1.5, 'Left', ['Left'])
    pose.shoulders(r, fwd=6)
    carry.pump(held, r, swing=0.6, out=0.12, fwd=0.2, drop=0.68, tilt=0.5, follow=0.4, pitch=40, yaw=8)
    C['run'] = r

    c = clips.gait(body, 'Morris_FW', 1.3)
    pose.set_head(c, 10, 0, 30, 0.6)
    pose.bend(c, pitch=8, roll=-6)
    hands.apply_pose(c, 'Left', hands.claw(body, 'Left', 1.1))
    carry.pump(held, c, swing=0.5, out=0.12, fwd=0.2, drop=0.72, tilt=0.5, pitch=40, yaw=10)
    C['creep'] = c

    i = clips.idle(body, 'm_idle_nervous_01', window=(12, 30))
    pose.bend(i, pitch=16)
    pose.shoulders(i, fwd=8)
    pose.set_head(i, 10, 0, 0, 0.3)
    nervous(i, 0.7, 6)
    carry.cane_stand(held, i, x=abs(sh[0]) + 0.1, z=0.2)
    C['idle'] = i

    k = clips.knock(body, 'm', mirror=True, tempo=0.8, force=1.8)
    pose.set_head(k, 8, 0, 0)
    carry.cane_stand(held, k, x=abs(sh[0]) + 0.12, z=0.05)
    C['knock'] = k

    l = clips.lunge(body, dur=1.1, seed=6, arms=['Left'], depth=0.8)
    thrust(held, l, (0.3, -0.2, 0.85), 70)
    C['lunge'] = l
    for c in C.values():
        carry.inside(held, c, 0.0)
    return packed(held), C
