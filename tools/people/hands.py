import numpy as np
from kin import unit, deg, between
from rig import FINGERS, INDEX


def chain(side, f):
    return [f'{side}Hand{f}{j}' for j in (1, 2, 3)]


def finger_dirs(body, side, f):
    c = chain(side, f)
    p = [body.rig.at(n) for n in c]
    tip = body.tips[(side, f)]
    return np.array(p + [tip])


def find_tips(body):
    body.tips = {}
    for side in ('Left', 'Right'):
        for f in FINGERS:
            c = chain(side, f)
            a, b = body.rig.at(c[1]), body.rig.at(c[2])
            d = unit(b - a)
            pts = body.V[body.W[:, INDEX[c[2]]] > 0.5]
            L = (pts - b) @ d if len(pts) else np.array([0.02])
            body.tips[(side, f)] = b + d * max(0.012, L.max() - 0.006)


def pose(body, side, curl=(20, 25, 15), spread=0.0, thumb=(10, 10, 10), thumb_in=0.0, per=None, thumb_out=0.0):
    rig = body.rig
    f_dir, across, palm = rig.hand_frame(side)
    out = {}
    for k, f in enumerate(FINGERS[1:]):
        c = chain(side, f)
        p = finger_dirs(body, side, f)
        angles = per[k] if per is not None else [a * (1 + 0.12 * k) for a in curl]
        acc = np.eye(3)
        for j in range(3):
            d = unit(p[j + 1] - p[j])
            axis = unit(np.cross(d, palm))
            R = deg(axis, angles[j])
            if j == 0 and spread:
                s_ax = unit(np.cross(d, across))
                R = deg(s_ax, spread * (1.2 - k)) @ R
            acc = acc @ R
            out[c[j]] = acc
    c = chain(side, 'Thumb')
    p = finger_dirs(body, side, 'Thumb')
    d0 = unit(p[1] - p[0])
    toward = unit(palm * 0.8 - across * 0.6)
    acc = np.eye(3)
    base = deg(unit(np.cross(d0, toward)), thumb_in) @ deg(unit(np.cross(d0, across)), thumb_out)
    for j in range(3):
        d = unit(p[j + 1] - p[j])
        axis = unit(np.cross(d, toward))
        R = deg(axis, thumb[j])
        if j == 0:
            R = base @ R
        acc = acc @ R
        out[c[j]] = acc
    return out


def apply_pose(clip, side, ps):
    H = clip.w(side + 'Hand')
    for n, R in ps.items():
        clip.W[:, INDEX[n]] = H @ R


def relaxed(body, side, k=1.0):
    return pose(body, side, (14 * k, 20 * k, 12 * k), -2, (6, 10, 10), 8)


def claw(body, side, k=1.0):
    return pose(body, side, (18 * k, 45 * k, 40 * k), 9, (5, 20, 25), 15, thumb_out=12)


def flat(body, side, k=1.0):
    return pose(body, side, (6 * k, 8 * k, 5 * k), -3, (0, 5, 5), 10)


def wrap_grip(body, side, centre, axis, radius, thick=0.009, thumb_goal=None, limit=(95, 105, 80)):
    rig = body.rig
    _, across, palm = rig.hand_frame(side)
    axis = unit(axis)
    out = {}

    def dist(q):
        r = q - centre
        return np.linalg.norm(r - axis * (r @ axis)) - radius - thick

    for f in FINGERS[1:]:
        c = chain(side, f)
        p = finger_dirs(body, side, f)
        cur = p.copy()
        acc = np.eye(3)
        for j in range(3):
            d = unit(cur[j + 1] - cur[j])
            ax = unit(np.cross(unit(p[j + 1] - p[j]), palm))
            ax_now = acc @ ax
            ang = 0.0
            for a in range(-15 if j == 0 else 0, limit[j] + 1, 3):
                R = deg(ax_now, a)
                q = (cur[j + 1:] - cur[j]) @ R.T + cur[j]
                seg = [cur[j] + (q[0] - cur[j]) * t for t in (0.5, 0.75, 1.0)]
                if min(dist(x) for x in seg) < 0:
                    break
                ang = a
            R = deg(ax_now, ang)
            cur[j + 1:] = (cur[j + 1:] - cur[j]) @ R.T + cur[j]
            acc = R @ acc
            out[c[j]] = acc
    c = chain(side, 'Thumb')
    p = finger_dirs(body, side, 'Thumb')
    f_dir = rig.hand_frame(side)[0]
    if thumb_goal is None:
        along = (p[1] - centre) @ axis
        thumb_goal = centre + axis * (along * 0.55) + palm * (radius + thick * 1.3) + f_dir * 0.012
    out.update(reach_thumb(body, side, thumb_goal, 30))
    return out


def reach_thumb(body, side, goal, bend=25):
    c = chain(side, 'Thumb')
    p = finger_dirs(body, side, 'Thumb')
    _, across, palm = body.rig.hand_frame(side)
    toward = unit(palm * 0.8 - across * 0.6)
    L = [np.eye(3)]
    for j in (1, 2):
        d = unit(p[j + 1] - p[j])
        L.append(L[-1] @ deg(unit(np.cross(d, toward)), bend))
    q = [p[0]]
    for j in range(3):
        q.append(q[-1] + L[j] @ (p[j + 1] - p[j]))
    R = between(q[3] - q[0], goal - q[0])
    return {c[j]: R @ L[j] for j in range(3)}


def grip_frame(body, side, radius=0.014, tilt=12.0, depth=0.0, back=0.012):
    rig = body.rig
    f, across, palm = rig.hand_frame(side)
    k = np.mean([rig.at(f'{side}Hand{n}1') for n in FINGERS[1:]], 0)
    pts = body.V[body.W[:, INDEX[side + 'Hand']] > 0.6]
    near = pts[np.linalg.norm((pts - k) - np.outer((pts - k) @ palm, palm), axis=1) < 0.035]
    skin = np.percentile((near - k) @ palm, 90) if len(near) else 0.015
    skin = float(np.clip(skin, 0.008, 0.022))
    centre = k - f * back + palm * (skin + radius * 0.85 + depth)
    axis = unit(across * np.cos(np.radians(tilt)) + f * np.sin(np.radians(tilt)))
    return centre, axis
