import os

import numpy as np

from assets import GLOW, HALL_GLOW
from geo import bend, box, lathe, move, rounded, roty, sheet, sweep, tube

EYE, LOOK, FOV = (0.1, 1.32, 1.6), (0.1, 1.0, -6), 56
DOOR, DOOR_TOP = 0.62, 2.15
CAB_X, CAB_Z0, CAB_Z1, CAB_H = 1.1, 0.06, 2.4, 2.5
NEAR = -0.15
TUNE = {}
for item in filter(None, os.environ.get('BAKE_TUNE', '').split(',')):
    k, v = item.split('=')
    TUNE[k] = float(v)


def T(key, default):
    return TUNE.get(key, default)


def glow(part, region):
    u0, v0, u1, v1 = GLOW.get(region) or HALL_GLOW[region]
    t = (part.l - part.l.min(0)) / np.maximum(np.ptp(part.l, 0), 1e-6)
    if region in HALL_GLOW and np.ptp(part.l[:, 1]) > np.ptp(part.l[:, 0]):
        t = t[:, ::-1]
    u = u0 + (u1 - u0) * t[:, 0]
    v = v1 - (v1 - v0) * t[:, 1]
    part.uv = np.stack([u, 1 - v], 1)
    return part


def lamp(w, mat, parts, region):
    for p in parts:
        glow(p, region)
    w.add(mat, parts, world_uv=None)


def arr(a):
    return np.array(a, float)


def B(w, mat, lo, hi, skip='', bevel=0.0, density=1.0, seg=1):
    return w.add(mat, box(arr(lo), arr(hi), skip, bevel, seg), density, world_uv='local')


def frame(w, at, yaw=0.0):
    w.frame = (arr(at), roty(yaw))


def free(w):
    w.frame = (np.zeros(3), np.eye(3))


def face(w, mat, o, du, dv, density=1.0, uv='local'):
    return w.add(mat, sheet(o, du, dv), density, uv)


def face_x(w, mat, x, s, z0, z1, y0, y1, density=1.0):
    if z1 - z0 < 1e-4 or y1 - y0 < 1e-4:
        return
    if s > 0:
        w.add(mat, sheet((x, y0, z1), (0, 0, z0 - z1), (0, y1 - y0, 0)), density, True)
    else:
        w.add(mat, sheet((x, y0, z0), (0, 0, z1 - z0), (0, y1 - y0, 0)), density, True)


def face_z(w, mat, z, s, x0, x1, y0, y1, density=1.0):
    if x1 - x0 < 1e-4 or y1 - y0 < 1e-4:
        return
    if s > 0:
        w.add(mat, sheet((x0, y0, z), (x1 - x0, 0, 0), (0, y1 - y0, 0)), density, True)
    else:
        w.add(mat, sheet((x1, y0, z), (x0 - x1, 0, 0), (0, y1 - y0, 0)), density, True)


def face_y(w, mat, y, s, x0, x1, z0, z1, density=1.0):
    if x1 - x0 < 1e-4 or z1 - z0 < 1e-4:
        return
    if s < 0:
        w.add(mat, sheet((x0, y, z0), (x1 - x0, 0, 0), (0, 0, z1 - z0)), density, True)
    else:
        w.add(mat, sheet((x0, y, z1), (x1 - x0, 0, 0), (0, 0, z0 - z1)), density, True)


def panel(w, mat, x0, x1, y0, y1, z=0.0, density=1.0):
    if x1 - x0 > 1e-4 and y1 - y0 > 1e-4:
        w.add(mat, sheet((x0, y0, z), (x1 - x0, 0, 0), (0, y1 - y0, 0)), density, True)


def holed(w, mat, x0, x1, y0, y1, holes, z=0.0, density=1.0):
    xs = sorted({x0, x1} | {min(max(v, x0), x1) for h in holes for v in h[:2]})
    ys = sorted({y0, y1} | {min(max(v, y0), y1) for h in holes for v in h[2:]})
    for a, b in zip(xs[:-1], xs[1:]):
        run = None
        for c, d in zip(ys[:-1], ys[1:]):
            mx, my = (a + b) / 2, (c + d) / 2
            inside = any(h[0] < mx < h[1] and h[2] < my < h[3] for h in holes)
            if not inside and run is None:
                run = c
            if inside and run is not None:
                panel(w, mat, a, b, run, c, z, density)
                run = None
        if run is not None:
            panel(w, mat, a, b, run, ys[-1], z, density)


def recess(w, mat, x0, x1, y0, y1, depth, floor=False, density=1.0):
    face(w, mat, (x0, y0, 0), (0, 0, -depth), (0, y1 - y0, 0), density)
    face(w, mat, (x1, y0, -depth), (0, 0, depth), (0, y1 - y0, 0), density)
    face(w, mat, (x0, y1, -depth), (x1 - x0, 0, 0), (0, 0, depth), density)
    if floor:
        face(w, mat, (x0, y0, 0), (x1 - x0, 0, 0), (0, 0, -depth), density)


def moulding(w, mat, profile, x0, x1, caps=(False, False), density=1.0, r=0.0):
    if x1 - x0 < 0.01:
        return []
    q = [(d, y) for d, y in profile]
    if r:
        q = rounded(q, r)
    parts = sweep(q, [(x0, 0, 0), (x1, 0, 0)], caps=any(caps))
    if any(caps):
        body, c0, c1 = parts[:-2], parts[-2], parts[-1]
        parts = body + ([c0] if caps[0] else []) + ([c1] if caps[1] else [])
    return w.add(mat, parts, density)


def casing(w, mat, profile, x0, x1, y0, y1, closed=False, density=1.0, r=0.0, z=0.0):
    q = [(o, d) for o, d in profile][::-1]
    if r:
        q = rounded(q, r)
    if closed:
        path = [(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)]
    else:
        path = [(x1, y0, z), (x1, y1, z), (x0, y1, z), (x0, y0, z)]
    return w.add(mat, sweep(q, path, up=(0, 0, 1), closed=closed), density)


def post(w, mat, profile, y0, y1, at=(0, 0), caps=False, density=1.0, r=0.0, loop=False):
    q = np.asarray(profile, float)
    if r:
        q = rounded(q, r)
    q = np.asarray(q)
    turn = sum(q[i, 0] * q[(i + 1) % len(q), 1] - q[(i + 1) % len(q), 0] * q[i, 1] for i in range(len(q)))
    if turn > 0:
        q = q[::-1]
    caps = caps if isinstance(caps, tuple) else (caps, caps)
    parts = sweep(q, [(at[0], y0, at[1]), (at[0], y1, at[1])], up=(0, 0, 1), caps=any(caps), loop=loop)
    if any(caps):
        parts = parts[:-2] + [c for c, on in zip(parts[-2:], caps) if on]
    return w.add(mat, parts, density)


def turned(w, mat, profile, at, seg=20, density=1.0):
    return w.add(mat, move(lathe(profile, seg), at), density)


def cabin(w):
    X, Z0, Z1, H = CAB_X, CAB_Z0, CAB_Z1, CAB_H
    D, Tp = DOOR, DOOR_TOP
    fw, fd = 0.048, 0.03
    back = 0.052
    face_z(w, 'cabin', Z0, 1, -X, -D - fw, 0, H, 1.4)
    face_z(w, 'cabin', Z0, 1, D + fw, X, 0, H, 1.4)
    face_z(w, 'cabin', Z0, 1, -D - fw, D + fw, Tp + fw, H, 1.4)
    face_x(w, 'cabin', -X, 1, Z0, Z1, 0, H, 0.8)
    face_x(w, 'cabin', X, -1, Z0, Z1, 0, H, 0.8)
    face_z(w, 'cabin', Z1, -1, -X, X, 0, H, 0.3)
    face_y(w, 'cabin', H, -1, -X, X, Z0, Z1, 0.5)
    prof = [(0, back - Z0), (0, fd - 0.014), (0.014, fd), (fw - 0.01, fd), (fw, fd - 0.012), (fw, 0)]
    casing(w, 'steel', prof, -D, D, 0, Tp, density=2.0, r=0.006, z=Z0)
    face_z(w, 'dark_steel', back, -1, -1.45, -D, 0, 2.3, 0.2)
    face_z(w, 'dark_steel', back, -1, D, 1.45, 0, 2.3, 0.2)
    face_z(w, 'dark_steel', back, -1, -D, D, Tp, 2.3, 0.2)
    face_x(w, 'dark_steel', -1.45, 1, -0.065, back, 0, 2.3, 0.2)
    face_x(w, 'dark_steel', 1.45, -1, -0.065, back, 0, 2.3, 0.2)
    face_y(w, 'dark_steel', 2.3, -1, -1.45, 1.45, -0.065, back, 0.2)
    kick = [(0.014, 0), (0.014, 0.16), (0, 0.175)]
    frame(w, (0, 0, Z0))
    moulding(w, 'dark_steel', kick, -X, -D - fw, r=0.006)
    moulding(w, 'dark_steel', kick, D + fw, X, r=0.006)
    for s in (-1, 1):
        frame(w, (s * X, 0, 0), -90 * s)
        a, b = (-Z1, -Z0) if s < 0 else (Z0, Z1)
        moulding(w, 'dark_steel', kick, a, b, density=0.6, r=0.006)
        for z in (0.9, 1.7):
            x = -z if s < 0 else z
            B(w, 'dark_steel', (x - 0.02, 0.175, 0), (x + 0.02, H, 0.008), 'yYz', 0.004, 0.5)
        a, b = s * 0.4, s * 2.15
        w.add('steel', tube(bend([(a, 0.92, 0), (a, 0.92, 0.07), (b, 0.92, 0.07), (b, 0.92, 0)], 0.05), 0.022, 16), 1.0)
    free(w)
    lz = 1.15
    B(w, 'dark_steel', (-0.36, H - 0.04, lz - 0.2), (0.36, H, lz + 0.2), 'Y', 0.01, 0.5)
    lamp(w, 'lamp_base', box(arr([-0.32, H - 0.06, lz - 0.16]), arr([0.32, H - 0.04, lz + 0.16]), 'Y'), 'warm')
    k = T('cabin', 1.0)
    w.light('base', 'AREA', (0, H - 0.1, lz), (1.0, 0.66, 0.40), 10 * k, look=(0, 0, lz), rect=(0.9, 0.6), rig='cabin')
    w.light('base', 'AREA', (0, 1.5, 2.3), (1.0, 0.70, 0.45), 6 * k, look=(0, 1.4, 0), rect=(1.2, 1.0), rig='cabin')


def portal(w):
    D, Tp, back = DOOR, DOOR_TOP, -0.065
    for s in (-1, 1):
        a, b = sorted((s * D, s * 1.45))
        face_z(w, 'dark_steel', back, 1, a, b, 0, 2.3, 0.2)
    face_z(w, 'dark_steel', back, 1, -D, D, Tp, 2.3, 0.2)
    face_x(w, 'dark_steel', -D, 1, NEAR, back, 0, Tp, 1.2)
    face_x(w, 'dark_steel', D, -1, NEAR, back, 0, Tp, 1.2)
    face_y(w, 'dark_steel', Tp, -1, -D, D, NEAR, back, 1.2)


def shell(w, x, top, z0, z1=2.5, far=True):
    for s in (-1, 1):
        face_x(w, 'dark_steel', s * x, s, z0, z1, 0, top, 0.02)
    face_y(w, 'dark_steel', top, 1, -x, x, z0, z1, 0.02)
    face_z(w, 'dark_steel', z1, 1, -x, x, 0, top, 0.02)
    if far:
        face_z(w, 'dark_steel', z0, -1, -x, x, 0, top, 0.02)
