import math

import numpy as np

from geo import World, lathe, move, rod, sweep
from kit import B, DOOR, DOOR_TOP, NEAR, T, cabin, face_y, frame, free, holed, lamp, moulding, portal, post, recess, shell, turned
from models import prop

NAME = 'lobby'
OUT = 'lobby'
PREVIEW = 'lobby-preview.jpg'
HALF, TOP, EXIT = 3.0, 3.6, -9.6
OUTSIDE = 3.0
DADO = 1.1
GATE, GATE_TOP, HEAD = 1.6, 3.0, 3.35
COLS = [-4.3, -7.25]
CX = 2.2
LAMPS = [(-1.2, 3.0, -3.0), (1.2, 3.0, -5.2), (-1.2, 3.0, -6.4), (1.2, 3.0, -8.2)]
GRID = dict(origin=[-2.5, 0.15, -12.0], spacing=[0.5, 0.45, 0.5], counts=[11, 6, 29])
FLOOR_MIN, FLOOR_MAX, FLOOR_RES = (-3.1, EXIT - OUTSIDE), (3.1, 2.5), (512, 1536)
GROUND = (-3.4, EXIT - OUTSIDE, 3.4, 2.5)
GLOW_STRENGTH = dict(lamp_hall=T('gh', 1.6), lamp_base=1.9)
EXPOSURE = 1.3
FLOOR_LOOK = (1.0, 0.6)
PROFILE = (1.0, -1.0, -3.0, -5.0, -7.0, -9.0, -11.0)
WARM = (1.0, 0.68, 0.40)
SKY = dict(asset='small_harbor_01', u=0.61, level=0.62)

SKIRT = [(0.03, 0), (0.03, 0.18), (0, 0.2)]
RAIL = [(0, DADO - 0.04), (0.035, DADO - 0.03), (0.05, DADO + 0.01), (0.04, DADO + 0.05), (0, DADO + 0.055)]
CROWN = [(0, TOP - 0.2), (0.04, TOP - 0.18), (0.07, TOP - 0.09), (0.15, TOP - 0.04), (0.17, TOP)]


def inside(X, Z):
    return ((np.abs(X) < HALF - 0.04) & (Z < NEAR - 0.02)) | ((np.abs(X) < 1.08) & (Z > 0.09) & (Z < 2.38)) | ((np.abs(X) < 0.6) & (Z >= NEAR - 0.02) & (Z <= 0.09))


def blocked(pts):
    x, y, z = np.abs(pts[:, 0]), pts[:, 1], pts[:, 2]
    return ((np.abs(z) < 0.2) & ((x > 0.6) | (y > 2.1))) | ((z >= 0.2) & (x > 1.05))


def wainscot(w, a, b, d=1.0, holes=()):
    holed(w, 'panel', a, b, 0, DADO, list(holes), density=d)
    holed(w, 'plaster', a, b, DADO, TOP, list(holes), density=d)
    cuts = sorted((h[0], h[1]) for h in holes if h[2] < DADO)
    x = a
    for c0, c1 in cuts + [(b, b)]:
        if c0 - x > 0.05:
            moulding(w, 'panel', SKIRT, x, c0, density=d)
            moulding(w, 'panel', RAIL, x, c0, density=d, r=0.01)
            n = max(1, round((c0 - x) / 0.9))
            step = (c0 - x) / n
            if step > 0.5:
                for i in range(n):
                    B(w, 'panel', (x + i * step + 0.1, 0.32, 0), (x + (i + 1) * step - 0.1, DADO - 0.16, 0.02), 'z', 0.015, d)
        x = c1
    moulding(w, 'ceiling', CROWN, a, b, density=d * 0.7, r=0.02)


def room(w):
    edges = [NEAR] + COLS + [EXIT]
    for s in (-1, 1):
        frame(w, (s * HALF, 0, 0), -90 * s)
        for z1, z0 in zip(edges[:-1], edges[1:]):
            a, b = sorted((s * z0, s * z1))
            wainscot(w, a, b)
        for z in COLS:
            post(w, 'stone', [(-0.25, 0), (-0.25, 0.1), (-0.22, 0.13), (0.22, 0.13), (0.25, 0.1), (0.25, 0)], 0, TOP - 0.35, (s * z, 0))
    frame(w, (0, 0, NEAR), 180)
    wainscot(w, -HALF, HALF, 0.5, [(-DOOR, DOOR, 0, DOOR_TOP)])
    free(w)
    portal(w)
    for z1, z0 in zip(edges[:-1], edges[1:]):
        face_y(w, 'ceiling', TOP, -1, -HALF, HALF, z0, z1, 0.7)


def beam(w, a, b, half=0.2, drop=0.35):
    y = TOP - drop
    prof = [(-half, TOP), (-half, y + 0.04), (-half + 0.04, y), (half - 0.04, y), (half, y + 0.04), (half, TOP)]
    w.add('ceiling', sweep(prof, [a, b]), 0.8)


def column(w, x, z):
    y = TOP - 0.35
    B(w, 'slate', (x - 0.28, 0, z - 0.28), (x + 0.28, 0.22, z + 0.28), 'y', 0.015)
    turned(w, 'stone', [(0.25, 0.22), (0.25, 0.27), (0.225, 0.31), (0.235, 0.34), (0.205, 0.4)], (x, 0, z), 32)
    turned(w, 'stone', [(0.205, 0.4), (0.2, 1.4), (0.18, y - 0.36)], (x, 0, z), 32)
    turned(w, 'stone', [(0.18, y - 0.36), (0.205, y - 0.34), (0.205, y - 0.3), (0.185, y - 0.28), (0.2, y - 0.2), (0.26, y - 0.1)], (x, 0, z), 32)
    B(w, 'stone', (x - 0.28, y - 0.1, z - 0.28), (x + 0.28, y, z + 0.28), '', 0.012)
    w.solid((x - 0.26, 0, z - 0.26), (x + 0.26, TOP, z + 0.26))


def colonnade(w):
    for z in COLS:
        beam(w, (-HALF, 0, z), (HALF, 0, z))
        for s in (-1, 1):
            column(w, s * CX, z)
    edges = [NEAR] + [v for z in COLS for v in (z + 0.2, z - 0.2)] + [EXIT]
    for s in (-1, 1):
        for z1, z0 in zip(edges[0::2], edges[1::2]):
            beam(w, (s * CX, 0, z1), (s * CX, 0, z0), 0.18, 0.3)


def leaf(w, hinge, width, ang, s):
    frame(w, hinge, ang)
    x0, x1 = sorted((0, -s * width))
    t, st, y0, y1 = 0.03, 0.11, 0.02, GATE_TOP - 0.02
    B(w, 'iron', (x0, y0, -t), (x0 + st, y1, t), '', 0.008)
    B(w, 'iron', (x1 - st, y0, -t), (x1, y1, t), '', 0.008)
    B(w, 'iron', (x0 + st, y0, -t + 0.004), (x1 - st, 0.4, t - 0.004), 'xX')
    B(w, 'iron', (x0 + st, y1 - 0.12, -t + 0.004), (x1 - st, y1, t - 0.004), 'xX')
    B(w, 'iron', (x0 + st, 1.02, -0.02), (x1 - st, 1.1, 0.02), 'xX')
    B(w, 'iron', (x0 + st, 2.1, -0.02), (x1 - st, 2.16, 0.02), 'xX')
    hx = (x0 + 0.055) if s > 0 else (x1 - 0.055)
    for f in (-1, 1):
        w.add('brass', rod((hx, 0.9, f * 0.085), (hx, 1.5, f * 0.085), 0.018, 10))
        for y in (0.97, 1.43):
            w.add('brass', rod((hx, y, f * t), (hx, y, f * 0.085), 0.014, 8, False))
    free(w)


def entrance(w):
    G = 2.75
    depth = 0.3
    frame(w, (0, 0, EXIT))
    side = [(-G, -GATE - 0.14, 0.45, HEAD), (GATE + 0.14, G, 0.45, HEAD)]
    holes = [(-GATE, GATE, 0, HEAD)] + side
    holed(w, 'stone', -HALF, HALF, 0, TOP, holes)
    recess(w, 'stone', -GATE, GATE, 0, HEAD, depth)
    for h in side:
        recess(w, 'stone', *h, depth, floor=True)
    zf = -0.15
    B(w, 'iron', (-GATE, GATE_TOP, zf - 0.05), (GATE, GATE_TOP + 0.09, zf + 0.05), 'xX')
    B(w, 'iron', (-GATE, HEAD - 0.07, zf - 0.05), (GATE, HEAD, zf + 0.05), 'xXY')
    for a, b, c, d in side:
        B(w, 'iron', (a, c, zf - 0.05), (b, c + 0.08, zf + 0.05), 'xXy')
        B(w, 'iron', (a, d - 0.07, zf - 0.05), (b, d, zf + 0.05), 'xXY')
        B(w, 'iron', (a, GATE_TOP, zf - 0.05), (b, GATE_TOP + 0.09, zf + 0.05), 'xX')
        for x0, x1, sk in ((a, a + 0.08, 'x'), (b - 0.08, b, 'X')):
            B(w, 'iron', (x0, c + 0.08, zf - 0.04), (x1, GATE_TOP, zf + 0.04), 'yY' + sk)
            B(w, 'iron', (x0, GATE_TOP + 0.09, zf - 0.04), (x1, d - 0.07, zf + 0.04), 'yY' + sk)
        B(w, 'slate', (a - 0.05, c - 0.06, 0), (b + 0.05, c, 0.06), 'z', 0.01)
    moulding(w, 'ceiling', CROWN, -HALF, HALF, density=0.7, r=0.02)
    free(w)
    frame(w, (0, 0, EXIT - depth), 180)
    holed(w, 'stone', -HALF - 0.4, HALF + 0.4, 0, TOP + 0.6, holes, density=0.3)
    free(w)
    for s in (-1, 1):
        leaf(w, (s * (GATE - 0.05), 0, EXIT - 0.22), GATE - 0.06, s * -T('swing', 74), s)


def terrace(w):
    z0, z1 = EXIT - OUTSIDE, EXIT - 0.3
    for s in (-1, 1):
        a, b = sorted((s * 2.8, s * 3.1))
        B(w, 'stone', (a, 0, z0), (b, 0.75, z1), 'yZ', 0.02, 0.5)
        B(w, 'slate', (a - 0.04, 0.75, z0 - 0.04), (b + 0.04, 0.83, z1), 'Z', 0.015, 0.5)


def world_of(w, p):
    at, R = w.frame
    return tuple(float(v) for v in R @ np.asarray(p, float) + at)


def desk(w, at, yaw):
    L, D, H = 1.05, 0.3, 1.06
    frame(w, at, yaw)
    B(w, 'slate', (-L + 0.05, 0, -D + 0.05), (L - 0.05, 0.12, D - 0.05), 'yY')
    B(w, 'panel', (-L, 0.12, -D), (L, H, D), 'Y', 0.012, 1.3)
    B(w, 'marble', (-L - 0.06, H, -D - 0.05), (L + 0.06, H + 0.06, D + 0.08), '', 0.015, 1.3)
    for i in range(3):
        a = -L + i * 2 * L / 3
        B(w, 'panel', (a + 0.1, 0.26, D), (a + 2 * L / 3 - 0.1, H - 0.16, D + 0.025), 'z', 0.015, 1.2)
    for s in (-1, 1):
        B(w, 'panel', (s * L, 0.26, -D + 0.1), (s * (L + 0.025), H - 0.16, D - 0.1), 'x' if s > 0 else 'X', 0.015, 1.2)
    B(w, 'brass', (-L + 0.03, H - 0.1, D), (L - 0.03, H - 0.06, D + 0.012), 'z')
    w.solid((-L, 0, -D), (L, H + 0.06, D))
    top = H + 0.06
    cx = 0.62
    turned(w, 'brass', [(0, 0), (0.1, 0), (0.1, 0.025), (0.03, 0.05), (0.02, 0.1), (0.02, 0.36), (0, 0.36)], (cx, top, 0), 16)
    lamp(w, 'lamp_hall', move(lathe([(0.18, 0.3), (0.11, 0.52), (0, 0.52)], 24), (cx, top, 0)), 'mid')
    w.light('hall', 'POINT', world_of(w, (cx, top + 0.24, 0)), WARM, 14, size=0.08, rig='key')
    turned(w, 'brass', [(0, 0), (0.06, 0), (0.06, 0.015), (0.05, 0.02), (0.045, 0.05), (0.02, 0.07), (0, 0.075)], (0.05, top, 0.12), 16)
    vase = world_of(w, (-0.68, top, 0))
    free(w)
    prop(w, 'ceramic_vase_02', vase, yaw=20, look=dict(gain=0.8), solid=False)


def mailboxes(w, side, z):
    frame(w, (side * HALF, 0, z), -90 * side)
    nx, ny, cw, ch = 5, 4, 0.28, 0.23
    W, H, y0, d = nx * cw, ny * ch, 1.3, 0.24
    B(w, 'panel', (-W / 2 - 0.07, y0 - 0.07, 0), (W / 2 + 0.07, y0 + H + 0.07, d), 'z', 0.012)
    for i in range(nx):
        for j in range(ny):
            a, b = -W / 2 + i * cw, y0 + j * ch
            B(w, 'brass', (a + 0.015, b + 0.015, d), (a + cw - 0.015, b + ch - 0.015, d + 0.015), 'z', 0.006, 0.8)
            B(w, 'slate', (a + 0.06, b + ch - 0.085, d + 0.015), (a + cw - 0.06, b + ch - 0.05, d + 0.022), 'z', 0, 0.5)
    w.solid((-W / 2, y0, 0), (W / 2, y0 + H, d))
    free(w)


def keys(w, z):
    frame(w, (-HALF, 0, z), 90)
    B(w, 'panel', (-0.8, 1.5, 0), (0.8, 2.5, 0.05), 'z', 0.01)
    for i in range(5):
        for j in range(3):
            a, b = -0.72 + i * 0.29, 1.58 + j * 0.285
            B(w, 'slate', (a + 0.02, b + 0.02, 0.05), (a + 0.26, b + 0.255, 0.06), 'z', 0, 0.6)
    free(w)


GREEN = dict(sat=0.85, gain=0.9, rough=0.5)


def planter(w, x, z, variant, yaw, scale=1.0, r=0.3, h=0.55):
    turned(w, 'slate', [(0, 0), (r * 0.7, 0), (r * 0.75, 0.03), (r, h - 0.06), (r * 1.04, h - 0.05), (r * 1.04, h), (r * 0.92, h), (r * 0.9, h - 0.06)], (x, 0, z), 28)
    turned(w, 'soil', [(r * 0.9, h - 0.06), (0, h - 0.05)], (x, 0, z), 28, 0.5)
    prop(w, 'pachira_aquatica_01', (x, h - 0.08, z), yaw=yaw, scale=scale, nodes=['_' + variant], anchor='stem', look=GREEN, density=0.8, solid=False, keep=0.8)
    w.solid((x - r, 0, z - r), (x + r, h, z + r))


def pot(w, x, z, yaw, scale=1.3):
    prop(w, 'potted_plant_02', (x, 0, z), yaw=yaw, scale=scale, drop=['dirt'], anchor='origin', look=GREEN, keep=0.8)
    turned(w, 'soil', [(0.215 * scale, 0.31 * scale), (0, 0.32 * scale)], (x, 0, z), 20, 0.5)


def pendant(w, x, y, z, gain):
    w.add('brass', rod((x, y + 0.15, z), (x, TOP, z), 0.02, 10, False), 0.6)
    turned(w, 'brass', [(0.085, y + 0.11), (0.065, y + 0.16), (0.03, y + 0.18), (0, y + 0.18)], (x, 0, z), 20)
    turned(w, 'brass', [(0, TOP - 0.04), (0.1, TOP - 0.03), (0.12, TOP)], (x, 0, z), 16, 0.5)
    prof = [(0.16 * math.sin(a), y - 0.15 * math.cos(a)) for a in np.linspace(0, math.pi * 0.84, 10)]
    lamp(w, 'lamp_hall', move(lathe(prof, 24), (x, 0, z)), 'full')
    w.light('hall', 'POINT', (x, y - 0.25, z), WARM, 80 * gain, size=0.18, rig='key')


def dressing(w):
    desk(w, (-1.62, 0, -5.75), 80)
    keys(w, -5.75)
    mailboxes(w, -1, -8.35)
    prop(w, 'GreenChair_01', (2.45, 0, -6.0), yaw=-55, look=dict(gain=1.3, rough=0.6))
    prop(w, 'fancy_picture_frame_01', (HALF - 0.003, 1.95, -5.8), yaw=-90, scale=1.8, anchor='wall', look=dict(gain=0.9), solid=False)
    planter(w, -1.95, -9.2, 'c', 30, 1.25)
    planter(w, 2.15, -8.7, 'c', 210, 1.3)
    pot(w, -1.6, -3.6, 40)
    pot(w, 1.75, -4.9, 160, 1.2)


def daylight(w, sky):
    d = np.array(sky['sun'], float)
    d[2] = min(d[2], -0.6)
    d[0] = np.clip(d[0], -0.3, 0.3)
    d[1] = np.clip(d[1], 0.2, 0.32)
    d /= np.linalg.norm(d)
    tint = np.array(sky['tint'])
    warm = tuple(float(v) for v in (0.4 * tint + 0.6 * np.array([1.0, 0.72, 0.5])))
    cool = tuple(float(v) for v in (0.5 * tint + 0.5 * np.array([0.7, 0.82, 1.0])))
    src = np.array([0, 1.5, EXIT]) + d * 10
    w.light('base', 'SUN', tuple(src), warm, 4.0 * T('sun', 1), size=0.06, look=(0, 1.5, EXIT), rig='dawn')
    w.light('base', 'AREA', (0, 2.4, EXIT - OUTSIDE - 1.0), cool, 700, look=(0, 1.0, 0), rect=(6.0, 4.0), rig='dawn')


RIGS = dict(
    key=dict(group='hall', target=T('key', 0.22), pct=None, pts=[((0, 0.05, z), (0, 1, 0)) for z in (-3, -5, -7, -8.5)]),
    cabin=dict(group='base', target=T('cab', 0.24), pct=None, pts=[((x, y, 0.08), (0, 0, 1)) for x in (-0.9, 0.9) for y in (1.2, 1.6, 2.0)]),
    dawn=dict(group='base', target=T('dawn', 0.7), pct=None, pts=[((x, 1.5, z), (0, 0, -1)) for x in (-0.6, 0, 0.6) for z in (-5, -6, -7, -8)]),
)
FIGURES = [(-5.5, 'coat', 0.3)]
VIEWS = [((0, 1.6, -1.0), (0, 1.4, -10))]
WALLS = [((-HALF + 0.01, 2.8, z), (1, 0, 0)) for z in (-2, -5.8, -8.4)] + [((HALF - 0.01, 2.8, z), (-1, 0, 0)) for z in (-2, -5.8, -8.4)]


def build():
    w = World()
    w.lane = 1.03
    cabin(w)
    room(w)
    colonnade(w)
    entrance(w)
    terrace(w)
    dressing(w)
    for l, g in zip(LAMPS, (0.6, 1.0, 1.0, 0.8)):
        pendant(w, *l, g)
    shell(w, HALF + 0.4, TOP + 0.6, EXIT - 0.3, far=False)
    return w
