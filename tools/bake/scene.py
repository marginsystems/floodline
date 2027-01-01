import math

import numpy as np

from geo import World, box, lathe, move, pillow, rod, roty, rotz, sheet, sweep
from kit import B, DOOR, DOOR_TOP, NEAR, T, arr, cabin, casing, face_y, frame, free, holed, lamp, moulding, panel, portal, post, recess, shell, turned
from models import prop

NAME = 'corridor'
OUT = 'bake'
PREVIEW = 'bake-preview.jpg'
HALF, TOP, FAR = 1.39, 2.9, -15.0
DADO = 1.0
PITCH = 2.4
POSTS = [-1.5 - PITCH * i for i in range(6)]
BAYS = [z - PITCH / 2 for z in POSTS[:-1]]
PW, PD = 0.16, 0.15
BEAM = 0.26
LAMPS = [(0, 2.74, BAYS[i]) for i in (0, 1, 3, 4)]
DW, DH, REC = 0.96, 2.12, 0.12
WIN = (0.95, 0.1, 2.5)
GRID = dict(origin=[-1.0, 0.15, -14.5], spacing=[0.5, 0.45, 0.5], counts=[5, 6, 34])
FLOOR_MIN, FLOOR_MAX, FLOOR_RES = (-1.4, -15.5), (1.4, 2.5), (256, 2048)
GROUND = (-1.8, -15.4, 1.8, 2.5)
GLOW_STRENGTH = dict(lamp_hall=T('gh', 1.7), lamp_base=T('gb', 1.9))
EXPOSURE = 1.6
FLOOR_LOOK = (0.6, 0.5)
PROFILE = (1.0, -1.0, -2.7, -3.9, -5.1, -6.3, -7.5, -9.9, -12.3, -14.5)
WARM = (1.0, 0.76, 0.54)
COOL = (0.50, 0.70, 1.0)
DOORS = {-1: (1, 2, 3, 4), 1: (0, 1, 2, 3, 4)}


def inside(X, Z):
    return ((np.abs(X) < HALF - 0.03) & (Z > FAR + 0.02) & (Z < NEAR - 0.02)) | ((np.abs(X) < 1.08) & (Z > 0.09) & (Z < 2.38)) | ((np.abs(X) < 0.6) & (Z >= NEAR - 0.02) & (Z <= 0.09))


def blocked(pts):
    return (np.abs(pts[:, 2]) < 0.2) & ((np.abs(pts[:, 0]) > 0.6) | (pts[:, 1] > 2.1))


def wall(w, side, z=0.0):
    frame(w, (side * HALF, 0, z), -90 * side)


def lx(side, z):
    return side * z


SKIRT = [(0.025, 0), (0.025, 0.16), (0, 0.18)]
RAIL = [(0, DADO - 0.04), (0.03, DADO - 0.03), (0.04, DADO + 0.01), (0.03, DADO + 0.04), (0, DADO + 0.045)]
CROWN = [(0, TOP - 0.16), (0.03, TOP - 0.15), (0.05, TOP - 0.08), (0.12, TOP - 0.03), (0.13, TOP)]


def dens(z):
    return 1.4 if z > -7 else 0.9 if z > -11 else 0.7


def door(w, x, k, d, near):
    h = DW / 2
    bev = 0.008 if near else 0.0
    recess(w, 'trim', x - h, x + h, 0, DH, REC, density=d)
    casing(w, 'trim', [(0, 0), (0, 0.03), (0.02, 0.045), (0.09, 0.045), (0.11, 0.03), (0.11, 0)], x - h, x + h, 0, DH, density=d, r=0.008 if near else 0)
    B(w, 'trim', (x - h - 0.15, DH + 0.11, 0), (x + h + 0.15, DH + 0.18, 0.075), 'z', bev, d)
    f = -REC
    st, rl = 0.13, 0.03
    B(w, 'wood', (x - h, 0, f), (x - h + st, DH, f + rl), 'xyYz', bev, d)
    B(w, 'wood', (x + h - st, 0, f), (x + h, DH, f + rl), 'XyYz', bev, d)
    rails = [(0, 0.26), (0.95, 1.13), (DH - 0.14, DH)]
    for a, b in rails:
        B(w, 'wood', (x - h + st, a, f), (x + h - st, b, f + rl), 'xXz' + ('y' if a == 0 else '') + ('Y' if b == DH else ''), bev, d)
    for (_, a), (b, _) in zip(rails[:-1], rails[1:]):
        panel(w, 'wood', x - h + st, x + h - st, a, b, f, d)
        if near:
            B(w, 'wood', (x - h + st + 0.07, a + 0.07, f), (x + h - st - 0.07, b - 0.07, f + 0.018), 'z', 0.012, d)
    hs = 1 if k % 2 else -1
    hx = x + hs * (h - 0.065)
    if near:
        B(w, 'steel', (hx - 0.03, 0.92, f + rl), (hx + 0.03, 1.14, f + rl + 0.012), 'z', 0.004, d)
        w.add('steel', rod((hx, 1.04, f + rl), (hx, 1.04, f + rl + 0.06), 0.016, 10, False), d)
        w.add('steel', rod((hx + hs * 0.015, 1.04, f + rl + 0.06), (hx - hs * 0.13, 1.04, f + rl + 0.06), 0.016, 10), d)
        B(w, 'steel', (x - 0.09, 1.6, f + 0.018), (x + 0.09, 1.7, f + 0.03), 'z', 0.004, d)


def pilaster(w, x, d, near):
    r = 0.015 if near else 0
    c = 0.025
    shaft = [(-PW, 0), (-PW, PD - c), (-PW + c, PD), (PW - c, PD), (PW, PD - c), (PW, 0)]
    grow = lambda g: [(px + math.copysign(g, px), pz + (g if pz > 0 else 0)) for px, pz in shaft]
    cap = [(px, pz + (0.035 if pz > 0 else 0)) for px, pz in shaft]
    top = TOP - BEAM
    for prof, a, b, mat in ((grow(0.03), 0, 0.24, 'trim'), (grow(0.015), 0.24, DADO - 0.05, 'wall_lower'), (grow(0.04), DADO - 0.05, DADO + 0.05, 'trim'),
                            (shaft, DADO + 0.05, top - 0.16, 'pilaster'), (cap, top - 0.16, top, 'pilaster')):
        post(w, mat, prof, a, b, (x, 0), caps=(a > 0, b < top), density=d, r=r)


def side_wall(w, side, k0):
    wall(w, side)
    edges = [NEAR] + POSTS + [FAR]
    k = k0
    for i, (z1, z0) in enumerate(zip(edges[:-1], edges[1:])):
        a, b = sorted((lx(side, z0), lx(side, z1)))
        zc = (z0 + z1) / 2
        d, near = dens(zc), zc > -8.5
        bay = i - 1
        has = bay in DOORS[side]
        xc = (a + b) / 2
        holes = [(xc - DW / 2, xc + DW / 2, 0, DH)] if has else []
        holed(w, 'wall_lower', a, b, 0, DADO, holes, density=d)
        holed(w, 'wall_upper', a, b, DADO, TOP, holes, density=d)
        ia = a + (PW if z0 in POSTS and side > 0 or z1 in POSTS and side < 0 else 0)
        ib = b - (PW if z1 in POSTS and side > 0 or z0 in POSTS and side < 0 else 0)
        spans = [(ia, xc - DW / 2 - 0.1), (xc + DW / 2 + 0.1, ib)] if has else [(ia, ib)]
        for s0, s1 in spans:
            moulding(w, 'trim', SKIRT, s0, s1, density=d, r=0.006 if near else 0)
            moulding(w, 'trim', RAIL, s0, s1, density=d, r=0.01 if near else 0)
        moulding(w, 'pilaster', CROWN, ia, ib, density=d * 0.8, r=0.015 if near else 0)
        if has:
            door(w, xc, k, d, near)
            k += 1
    for z in POSTS:
        pilaster(w, lx(side, z), dens(z), z > -8.5)
    free(w)
    return k


def ceiling(w):
    edges = [NEAR] + POSTS + [FAR]
    for z1, z0 in zip(edges[:-1], edges[1:]):
        face_y(w, 'ceiling', TOP, -1, -HALF, HALF, z0, z1, dens(z1) * 0.8)
    for z in POSTS:
        y = TOP - BEAM
        prof = [(-PW, TOP), (-PW, y + 0.03), (-PW + 0.03, y), (PW - 0.03, y), (PW, y + 0.03), (PW, TOP)]
        w.add('pilaster', sweep([(-pz, py) for pz, py in prof], [(-HALF, 0, z), (HALF, 0, z)]), dens(z))
        for s in (-1, 1):
            w.solid((s * (HALF - PD - 0.04), 0, z - PW - 0.04), (s * HALF, TOP, z + PW + 0.04))


def near_wall(w):
    frame(w, (0, 0, NEAR), 180)
    hole = [(-DOOR, DOOR, 0, DOOR_TOP)]
    holed(w, 'wall_lower', -HALF, HALF, 0, DADO, hole, density=0.4)
    holed(w, 'wall_upper', -HALF, HALF, DADO, TOP, hole, density=0.4)
    free(w)
    portal(w)


def end_wall(w):
    hw, y0, y1 = WIN
    g = 0.16
    frame(w, (0, 0, FAR))
    hole = [(-hw, hw, y0, y1)]
    holed(w, 'wall_lower', -HALF, HALF, 0, DADO, hole)
    holed(w, 'wall_upper', -HALF, HALF, DADO, TOP, hole)
    recess(w, 'pilaster', -hw, hw, y0, y1, g, floor=True)
    casing(w, 'trim', [(0, 0), (0, 0.04), (0.1, 0.04), (0.1, 0)], -hw, hw, 0, y1)
    lamp(w, 'lamp_base', [sheet((-hw, y0, -g), (2 * hw, 0, 0), (0, y1 - y0, 0))], 'window')
    t, za, zb = 0.07, -g, -g + 0.08
    B(w, 'dark_steel', (-hw, y0, za), (-hw + t, y1, zb), 'xzyY')
    B(w, 'dark_steel', (hw - t, y0, za), (hw, y1, zb), 'XzyY')
    B(w, 'dark_steel', (-hw + t, y0, za), (hw - t, y0 + t, zb), 'xXzy')
    B(w, 'dark_steel', (-hw + t, y1 - t, za), (hw - t, y1, zb), 'xXzY')
    B(w, 'dark_steel', (-hw + t, 2.12, za), (hw - t, 2.19, zb - 0.01), 'xXz')
    for s in (-1, 1):
        a, b = sorted((s * (hw + 0.1), s * HALF))
        moulding(w, 'trim', SKIRT, a, b)
        moulding(w, 'trim', RAIL, a, b)
    free(w)


def fixture(w, i, z):
    region = ('full', 'full', 'low', 'low')[i]
    turned(w, 'steel', [(0.18, TOP - 0.07), (0.23, TOP - 0.06), (0.24, TOP - 0.02), (0.24, TOP)], (0, 0, z), 28, 0.8)
    prof = [(0.19 * math.sin(a), TOP - 0.07 - 0.1 * math.cos(a)) for a in np.linspace(0, math.pi / 2, 7)]
    lamp(w, 'lamp_hall', move(lathe(prof, 28), (0, 0, z)), region)


def emergency(w, side, z):
    wall(w, side, z)
    B(w, 'dark_steel', (-0.14, 2.2, 0), (0.14, 2.38, 0.05), 'z', 0.01)
    lamp(w, 'lamp_base', box(arr([-0.1, 2.24, 0.05]), arr([0.1, 2.34, 0.11]), 'z', 0.015), 'red')
    free(w)
    w.light('base', 'POINT', (side * (HALF - 0.35), 2.2, z), (1.0, 0.14, 0.05), 8.0 * T('red', 1), size=0.1, rig='fixed')


def sandbags(w, side, z, rows=(3, 2, 1), seed=0):
    wall(w, side, z)
    rng = np.random.default_rng(seed)
    k = seed * 20
    for row, n in enumerate(rows):
        for i in range(n):
            x = (i - (n - 1) / 2) * 0.5 + rng.uniform(-0.03, 0.03)
            parts = pillow((0.56, 0.2, 0.36), k)
            k += 1
            w.add('burlap', move(parts, (x, 0.075 + row * 0.15, 0.25 + rng.uniform(-0.01, 0.02)), roty(rng.uniform(-5, 5))), 0.9)
    w.solid((-0.75, 0, 0.05), (0.75, 0.15 * len(rows), 0.45))
    free(w)


def dressing(w):
    aged = dict(sat=0.65, gain=0.8, rough=0.5)
    z = BAYS[0] - 0.2
    lo, hi = prop(w, 'small_wooden_table_01', (-HALF + 0.05, 0, z), yaw=90, scale=1.05, anchor='back', look=dict(aged, gain=0.9))
    prop(w, 'ceramic_vase_01', ((lo[0] + hi[0]) / 2, hi[1], z - 0.25), yaw=30, scale=1.1, look=dict(aged, gain=0.38), solid=False)
    prop(w, 'fancy_picture_frame_01', (-HALF + 0.003, 1.58, z), yaw=90, scale=1.6, anchor='wall', R=rotz(-6), look=dict(aged, gain=0.7), solid=False)

    z = BAYS[1]
    prop(w, 'vintage_suitcase', (HALF - 0.3, 0, z + 0.45), yaw=-50, scale=0.9, nodes=['vintage_suitcase_01'], look=dict(aged, gain=1.5))
    prop(w, 'WetFloorSign_01', (1.1, 0, z - 0.5), yaw=-30, look=dict(sat=0.6, gain=0.5, rough=0.55, soft=2.0))

    sandbags(w, -1, BAYS[2], (3, 2, 1), 1)
    prop(w, 'painted_wooden_chair_01', (HALF - 0.3, 0, BAYS[3] + 0.2), yaw=-20, look=dict(aged, gain=0.55))


def lights(w):
    hw, y0, y1 = WIN
    w.light('base', 'AREA', (0, (y0 + y1) / 2, FAR + 0.05), COOL, 160, look=(0, (y0 + y1) / 2, 0), rect=(1.8, 2.3), spread=T('wspread', 100), rig='window')
    for z in (-4.0, -9.0):
        w.light('base', 'POINT', (0, 2.3, z), (0.45, 0.6, 1.0), 1.5, size=0.5, rig='window')
    share = T('share', 0.22)
    for i, (x, y, z) in enumerate(LAMPS):
        if i < 2:
            g = (T('k0', 0.75), 1.0)[i]
            w.light('hall', 'SPOT', (0, y - 0.1, z), WARM, 200 * g, size=0.25, look=(0, 0, z - 0.3), spread=110, rig='key', field=share)
            for s in (-1, 1):
                w.light('hall', 'SPOT', (-s * 0.3, y - 0.2, z + 0.2), WARM, 260 * g, size=0.3, look=(s * HALF, 1.1, z - 0.2), spread=100, rig='key', field=share)
        else:
            w.light('hall', 'SPOT', (0, y - 0.12, z), WARM, 80 * T('far', 1), size=0.15, look=(0, 0, z), spread=90, rig='key', field=0.6)
    for j, z in enumerate(np.arange(-0.3, -6.4, -0.5)):
        w.light('hall', 'AREA', (0, 2.25, z), WARM, 10, look=(0, 1.3, z - 0.8), rect=(1.4, 0.4), spread=90, rig=f'fill{j}', surface=T('spill', 0.5))


def stage_target(z):
    if z < -6.6:
        return max(0.05, 0.3 + (z + 6.5) * 0.25)
    return 0.42 + 0.09 * math.cos((z + 3.2) / 2.4 * 2 * math.pi)


RIGS = dict(
    key=dict(group='hall', target=T('key', 0.6), pct=75,
             pts=[((s * (HALF - 0.01), y, z + dz), (-s, 0, 0)) for z in BAYS[:2] for s in (-1, 1) for y in (1.3, 1.7, 2.3) for dz in (-0.8, 0.8)]),
    cabin=dict(group='base', target=T('cab', 0.24), pct=None, pts=[((x, y, 0.08), (0, 0, 1)) for x in (-0.9, 0.9) for y in (1.2, 1.6, 2.0)]),
    window=dict(group='base', target=T('win', 1.1), pct=None, pts=[((0, 1.5, z), (0, 0, -1)) for z in (-12.0, -12.5)]),
)
FILL = dict(group='hall', y=1.5, weight=lambda z: 1.0 if z > -6.6 else 0.4, zs=[float(z) for z in np.arange(-9.0, -0.9, 0.25)], target=stage_target)
FIGURES = [(-3.8, 'coat', 0.3), (-8.2, 'nurse', -0.3)]
WALLS = [((-HALF + 0.01, 1.9, z), (1, 0, 0)) for z in [-0.9] + [b + 0.8 for b in BAYS] + [-14.3]] + [((-HALF + 0.08, 1.6, z + PW + 0.01), (0, 0, 1)) for z in POSTS]


def build():
    w = World()
    w.lane = 0.87
    cabin(w)
    k = side_wall(w, -1, 0)
    side_wall(w, 1, k)
    ceiling(w)
    near_wall(w)
    end_wall(w)
    for i, (_, _, z) in enumerate(LAMPS):
        fixture(w, i, z)
    emergency(w, 1, BAYS[2] + 0.82)
    dressing(w)
    lights(w)
    shell(w, 1.8, 3.05, -15.4)
    return w
