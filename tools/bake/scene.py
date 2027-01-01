import math

import numpy as np

from assets import GLOW
from geo import World, bend, box, lathe, move, pillow, rod, roty, rotz, sheet, tube

LAMPS = [(0, 2.72, z) for z in (-2.2, -5.6, -9.0, -12.4)]
HALF, TOP, NEAR, FAR = 1.3, 2.8, -0.15, -15.0
DADO = 1.05
DOORS = {-1: [-3.3, -7.6, -11.8], 1: [-4.9, -9.3, -13.2]}
DW, DH = 0.92, 2.08
WIN = (0.8, 0.12, 2.32)


def glow(part, region):
    u0, v0, u1, v1 = GLOW[region]
    t = (part.l - part.l.min(0)) / np.maximum(np.ptp(part.l, 0), 1e-6)
    u = u0 + (u1 - u0) * t[:, 0]
    v = v1 - (v1 - v0) * t[:, 1]
    part.uv = np.stack([u, 1 - v], 1)
    return part


def lamp(w, mat, parts, region=None):
    for p in parts:
        if region:
            glow(p, region)
        else:
            t = (p.l - p.l.min(0)) / np.maximum(np.ptp(p.l, 0), 1e-6)
            p.uv = t[:, ::-1] if np.ptp(p.l[:, 1]) > np.ptp(p.l[:, 0]) else t
    w.add(mat, parts, world_uv=None)


def B(w, mat, lo, hi, skip='', bevel=0.0, density=1.0):
    return w.add(mat, box(np.array(lo, float), np.array(hi, float), skip, bevel), density, world_uv='local')


def wall_frame(w, side, z):
    w.frame = (np.array([side * HALF, 0, z]), roty(90 if side < 0 else -90))


def free(w):
    w.frame = (np.zeros(3), np.eye(3))


def face_x(w, mat, x, s, z0, z1, y0, y1, density=1.0):
    if s > 0:
        w.add(mat, sheet((x, y0, z1), (0, 0, z0 - z1), (0, y1 - y0, 0)), density, True)
    else:
        w.add(mat, sheet((x, y0, z0), (0, 0, z1 - z0), (0, y1 - y0, 0)), density, True)


def face_z(w, mat, z, s, x0, x1, y0, y1, density=1.0):
    if s > 0:
        w.add(mat, sheet((x0, y0, z), (x1 - x0, 0, 0), (0, y1 - y0, 0)), density, True)
    else:
        w.add(mat, sheet((x1, y0, z), (x0 - x1, 0, 0), (0, y1 - y0, 0)), density, True)


def face_y(w, mat, y, s, x0, x1, z0, z1, density=1.0):
    if s < 0:
        w.add(mat, sheet((x0, y, z0), (x1 - x0, 0, 0), (0, 0, z1 - z0)), density, True)
    else:
        w.add(mat, sheet((x0, y, z1), (x1 - x0, 0, 0), (0, 0, z0 - z1)), density, True)


def cabin(w):
    X, Z0, Z1, H = 1.1, 0.06, 2.4, 2.5
    D, T = 0.62, 2.15
    face_z(w, 'cabin', Z0, 1, -X, -D, 0, H, 1.6)
    face_z(w, 'cabin', Z0, 1, D, X, 0, H, 1.6)
    face_z(w, 'cabin', Z0, 1, -D, D, T, H, 1.6)
    face_x(w, 'cabin', -X, 1, Z0, Z1, 0, H, 1.0)
    face_x(w, 'cabin', X, -1, Z0, Z1, 0, H, 1.0)
    face_z(w, 'cabin', Z1, -1, -X, X, 0, H, 0.4)
    face_y(w, 'cabin', H, -1, -X, X, Z0, Z1, 0.8)
    back = 0.052
    face_x(w, 'steel', -D, 1, back, Z0, 0, T, 1.0)
    face_x(w, 'steel', D, -1, back, Z0, 0, T, 1.0)
    face_y(w, 'steel', T, -1, -D, D, back, Z0, 1.0)
    face_z(w, 'dark_steel', back, -1, -1.45, -D, 0, 2.3, 0.3)
    face_z(w, 'dark_steel', back, -1, D, 1.45, 0, 2.3, 0.3)
    face_z(w, 'dark_steel', back, -1, -D, D, T, 2.3, 0.3)
    face_x(w, 'dark_steel', -1.45, 1, -0.065, back, 0, 2.3, 0.3)
    face_x(w, 'dark_steel', 1.45, -1, -0.065, back, 0, 2.3, 0.3)
    face_y(w, 'dark_steel', 2.3, -1, -1.45, 1.45, -0.065, back, 0.3)
    for s in (-1, 1):
        B(w, 'steel', (s * D, 0, Z0), (s * (D + 0.05), T + 0.04, Z0 + 0.025), 'yz', density=1.6)
    B(w, 'steel', (-D, T, Z0), (D, T + 0.04, Z0 + 0.025), 'xXz', density=1.6)
    for s in (-1, 1):
        B(w, 'dark_steel', (s * (D + 0.05), 0, Z0), (s * X, 0.14, Z0 + 0.012), 'yz', density=1.2)
        B(w, 'dark_steel', (s * X, 0, Z0 + 0.012), (s * (X - 0.012), 0.14, Z1), 'y', density=0.8)
        for z in (0.62, 1.22, 1.82):
            B(w, 'dark_steel', (s * X, 0.14, z - 0.012), (s * (X - 0.008), H, z + 0.012), 'yY' + ('x' if s < 0 else 'X'), density=0.8)
        B(w, 'dark_steel', (s * X, H - 0.05, Z0), (s * (X - 0.03), H, Z1), 'Y' + ('x' if s < 0 else 'X'), density=0.6)
        rx = s * (X - 0.07)
        w.add('steel', tube(bend([(s * X, 0.92, 0.4), (rx, 0.92, 0.4), (rx, 0.92, 2.15), (s * X, 0.92, 2.15)], 0.04), 0.02, 14), 1.2)
        for z in (0.7, 1.7):
            w.add('steel', rod((s * X, 0.92, z), (rx, 0.92, z), 0.012, 10, False))
            w.add('steel', rod((s * X, 0.92, z), (s * (X - 0.01), 0.92, z), 0.035, 14))
    B(w, 'dark_steel', (-X, 0.62, Z0), (-D - 0.05, 0.64, Z0 + 0.008), 'z', density=1.2)
    B(w, 'dark_steel', (-X, 1.75, Z0), (-D - 0.05, 1.77, Z0 + 0.008), 'z', density=1.2)
    B(w, 'dark_steel', (D + 0.05, 0.62, Z0), (X, 0.64, Z0 + 0.008), 'z', density=1.2)
    B(w, 'steel', (-1.0, 1.1, Z0), (-0.76, 1.5, Z0 + 0.01), 'z', density=1.2)
    for i in range(6):
        y = 1.95 + i * 0.035
        B(w, 'dark_steel', (-1.0, y, Z0), (-0.76, y + 0.016, Z0 + 0.01), 'z', density=0.8)
    lz = 1.15
    B(w, 'dark_steel', (-0.36, H - 0.04, lz - 0.2), (0.36, H, lz + 0.2), 'Y')
    lamp(w, 'lamp_base', box(np.array([-0.32, H - 0.07, lz - 0.16]), np.array([0.32, H - 0.04, lz + 0.16]), 'Y'), 'warm')
    for i in range(5):
        x = -0.24 + i * 0.12
        B(w, 'dark_steel', (x - 0.006, H - 0.08, lz - 0.17), (x + 0.006, H - 0.07, lz + 0.17), 'Y', density=0.5)
    w.light('base', 'AREA', (0, H - 0.1, lz), (1.0, 0.60, 0.30), 14, look=(0, 0, lz), rect=(0.6, 0.3))
    w.light('base', 'POINT', (0, 2.0, 1.7), (1.0, 0.60, 0.30), 6, size=0.3)


def shell(w):
    for s in (-1, 1):
        face_x(w, 'dark_steel', s * 1.6, s, -15.3, 2.5, 0, 2.95, 0.02)
    face_y(w, 'dark_steel', 2.95, 1, -1.6, 1.6, -15.3, 2.5, 0.02)
    face_z(w, 'dark_steel', 2.5, 1, -1.6, 1.6, 0, 2.95, 0.02)
    face_z(w, 'dark_steel', -15.3, -1, -1.6, 1.6, 0, 2.95, 0.02)


def two_tone_x(w, side, z0, z1, density):
    x = side * HALF
    face_x(w, 'wall_lower', x, -side, z0, z1, 0, DADO, density)
    face_x(w, 'wall_upper', x, -side, z0, z1, DADO, TOP, density)


def trims(w, x0, x1):
    if x1 - x0 < 0.02:
        return
    B(w, 'trim', (x0, 0, 0), (x1, 0.14, 0.022), 'yz')
    B(w, 'trim', (x0, 0.14, 0), (x1, 0.16, 0.012), 'yz', density=0.7)
    B(w, 'trim', (x0, DADO - 0.025, 0), (x1, DADO + 0.025, 0.025), 'z')
    B(w, 'trim', (x0, DADO - 0.01, 0.025), (x1, DADO + 0.015, 0.035), 'z', density=0.7)
    B(w, 'enamel', (x0, TOP - 0.07, 0), (x1, TOP, 0.03), 'Yz', density=0.6)


def door(w, side, z, k):
    wall_frame(w, side, z)
    h, r = DW / 2, 0.09
    face_local(w, 'trim', (-h, 0, 0), (0, 0, -r), (0, DH, 0))
    face_local(w, 'trim', (h, 0, -r), (0, 0, r), (0, DH, 0))
    face_local(w, 'trim', (-h, DH, -r), (DW, 0, 0), (0, 0, r))
    face_local(w, 'wood', (-h, 0, -r), (DW, 0, 0), (0, DH, 0))
    for s in (-1, 1):
        B(w, 'trim', (s * h, 0, 0), (s * (h + 0.08), DH + 0.08, 0.03), 'yz')
        B(w, 'trim', (s * (h + 0.06), 0, 0.03), (s * (h + 0.08), DH + 0.08, 0.042), 'yz', density=0.7)
    B(w, 'trim', (-h, DH, 0), (h, DH + 0.08, 0.03), 'xXz')
    B(w, 'trim', (-h - 0.06, DH + 0.06, 0.03), (h + 0.06, DH + 0.08, 0.042), 'xXz', density=0.7)
    B(w, 'trim', (-h - 0.11, DH + 0.08, 0), (h + 0.11, DH + 0.12, 0.055), 'z')
    f = -r + 0.018
    for (a, b) in ((-h, -h + 0.12), (h - 0.12, h), (-0.05, 0.05)):
        B(w, 'wood', (a, 0, -r), (b, DH, f), 'yz')
    for (a, b) in ((0, 0.24), (0.92, 1.12), (DH - 0.14, DH)):
        for s in (-1, 1):
            B(w, 'wood', (s * 0.05, a, -r), (s * (h - 0.12), b, f), 'xXz' + ('y' if a == 0 else ''))
    for s in (-1, 1):
        for (a, b) in ((0.3, 0.86), (1.18, DH - 0.2)):
            B(w, 'wood', (s * 0.1, a, -r), (s * (h - 0.17), b, -r + 0.01), bevel=0.008)
    hs = 1 if k % 2 else -1
    hx = hs * (h - 0.07)
    B(w, 'steel', (hx - 0.025, 0.92, f), (hx + 0.025, 1.12, f + 0.008), 'z')
    w.add('steel', rod((hx, 1.04, f), (hx, 1.04, f + 0.05), 0.011, 10))
    w.add('steel', rod((hx + hs * 0.01, 1.04, f + 0.05), (hx - hs * 0.12, 1.04, f + 0.05), 0.011, 10))
    B(w, 'steel', (-0.07, 1.62, f), (0.07, 1.69, f + 0.006), 'z')
    w.add('steel', rod((0, 1.5, f), (0, 1.5, f + 0.012), 0.012, 10))
    for y in (0.25, 1.05, 1.8):
        w.add('dark_steel', rod((-hx * 1.17, y, -r + 0.03), (-hx * 1.17, y + 0.1, -r + 0.03), 0.008, 8))
    if k == 2:
        for i, (y, a) in enumerate(((0.7, 8), (1.35, -11))):
            w.add('wood', move(box(np.array([-0.62, -0.07, -0.012]), np.array([0.62, 0.07, 0.012]), bevel=0.006), (0, y, 0.056 + i * 0.0), rotz(a)), 1.0, 'local')
    B(w, 'enamel', (h + 0.2, 1.25, 0), (h + 0.28, 1.37, 0.012), 'z', density=0.8)
    free(w)


def face_local(w, mat, o, du, dv):
    return w.add(mat, sheet(o, du, dv), 1.0, 'local')


def corridor(w):
    k = 0
    for side in (-1, 1):
        edges = [NEAR]
        for z in DOORS[side]:
            edges += [z + DW / 2, z - DW / 2]
        edges.append(FAR)
        for i in range(0, len(edges), 2):
            z1, z0 = edges[i], edges[i + 1]
            n = max(1, math.ceil((z1 - z0) / 4))
            for j in range(n):
                a, b = z0 + (z1 - z0) * j / n, z0 + (z1 - z0) * (j + 1) / n
                two_tone_x(w, side, a, b, 1.3 if b > -8 else 0.9)
            wall_frame(w, side, 0)
            m = 0.08
            lo, hi = z0 + (m if z0 > FAR else 0), z1 - (m if z1 < NEAR else 0)
            trims(w, *((-hi, -lo) if side < 0 else (lo, hi)))
            free(w)
        for z in DOORS[side]:
            face_x(w, 'wall_upper', side * HALF, -side, z - DW / 2, z + DW / 2, DH, TOP, 1.0)
            wall_frame(w, side, z)
            B(w, 'enamel', (-DW / 2 - 0.08, TOP - 0.07, 0), (DW / 2 + 0.08, TOP, 0.03), 'xXYz', density=0.6)
            free(w)
            door(w, side, z, k)
            k += 1
    cuts = np.linspace(FAR, NEAR, 5)
    for a, b in zip(cuts[:-1], cuts[1:]):
        face_y(w, 'ceiling', TOP, -1, -HALF, HALF, a, b, 0.9)
    for z in (-3.9, -7.3, -10.7):
        B(w, 'ceiling', (-HALF, TOP - 0.16, z - 0.12), (HALF, TOP, z + 0.12), 'xXY', density=0.9)
    D, T, back = 0.62, 2.15, -0.065
    for s in (-1, 1):
        a, b = sorted((s * D, s * HALF))
        face_z(w, 'wall_lower', NEAR, -1, a, b, 0, DADO, 0.5)
        face_z(w, 'wall_upper', NEAR, -1, a, b, DADO, TOP, 0.5)
        a, b = sorted((s * D, s * 1.45))
        face_z(w, 'dark_steel', back, 1, a, b, 0, 2.3, 0.3)
    face_z(w, 'wall_upper', NEAR, -1, -D, D, T, TOP, 0.5)
    face_z(w, 'dark_steel', back, 1, -D, D, T, 2.3, 0.3)
    face_x(w, 'dark_steel', -D, 1, NEAR, back, 0, T, 1.2)
    face_x(w, 'dark_steel', D, -1, NEAR, back, 0, T, 1.2)
    face_y(w, 'dark_steel', T, -1, -D, D, NEAR, back, 1.2)


def end_wall(w):
    hw, y0, y1 = WIN
    g = FAR - 0.12
    for s in (-1, 1):
        a, b = sorted((s * hw, s * HALF))
        face_z(w, 'wall_lower', FAR, 1, a, b, 0, DADO)
        face_z(w, 'wall_upper', FAR, 1, a, b, DADO, TOP)
        c, d = sorted((s * (hw + 0.07), s * HALF))
        B(w, 'trim', (c, 0, FAR), (d, 0.14, FAR + 0.022), 'yz')
        B(w, 'trim', (c, DADO - 0.025, FAR), (d, DADO + 0.025, FAR + 0.025), 'z')
    face_z(w, 'wall_upper', FAR, 1, -hw, hw, y1, TOP)
    face_z(w, 'wall_lower', FAR, 1, -hw, hw, 0, y0)
    face_x(w, 'wall_upper', -hw, 1, g, FAR, y0, y1)
    face_x(w, 'wall_upper', hw, -1, g, FAR, y0, y1)
    face_y(w, 'wall_upper', y1, -1, -hw, hw, g, FAR)
    face_y(w, 'wall_upper', y0, 1, -hw, hw, g, FAR)
    lamp(w, 'lamp_base', [sheet((-hw, y0, g), (2 * hw, 0, 0), (0, y1 - y0, 0))], 'window')
    t, za, zb = 0.05, g, FAR - 0.04
    for x in (-hw, hw - t):
        B(w, 'dark_steel', (x, y0, za), (x + t, y1, zb), 'zyY')
    for y in (y0, y1 - t):
        B(w, 'dark_steel', (-hw + t, y, za), (hw - t, y + t, zb), 'zxX')
    B(w, 'dark_steel', (-0.025, y0 + t, za), (0.025, y1 - t, zb), 'zyY')
    B(w, 'dark_steel', (-hw + t, 1.72, za), (hw - t, 1.77, zb - 0.005), 'zxX')
    for s in (-1, 1):
        B(w, 'trim', (s * (hw + 0.06), y0 - 0.06, FAR), (s * (hw + 0.12), y1 + 0.06, FAR + 0.025), 'z')
    B(w, 'trim', (-hw - 0.12, y1, FAR), (hw + 0.12, y1 + 0.06, FAR + 0.03), 'z')
    w.light('base', 'AREA', (0, (y0 + y1) / 2, FAR + 0.02), (0.55, 0.75, 1.0), 110, look=(0, (y0 + y1) / 2, 0), rect=(1.5, 2.1))


def fixtures(w):
    for i, (x, y, z) in enumerate(LAMPS):
        L = 0.55
        B(w, 'enamel', (-L - 0.05, y + 0.025, z - 0.11), (L + 0.05, TOP, z + 0.11), 'Y')
        for s in (-1, 1):
            B(w, 'enamel', (s * L, y - 0.03, z - 0.1), (s * (L + 0.04), y + 0.025, z + 0.1), 'Y', density=0.8)
            B(w, 'dark_steel', (-L, y - 0.035, z + s * 0.1), (L, y + 0.025, z + s * 0.11), 'xXY', density=0.6)
            lamp(w, 'lamp_hall', rod((-L, y, z + s * 0.045), (L, y, z + s * 0.045), 0.016, 12, False))
        gain = (1.0, 1.0, 0.85, 0.7)[i]
        col = (0.78, 1.0, 0.86)
        w.light('hall', 'SPOT', (0, y - 0.12, z), col, 120 * gain, size=0.07, look=(0, 0, z), spread=80)
        for s in (-1, 1):
            w.light('hall', 'SPOT', (s * 0.2, y - 0.12, z), col, 110 * gain, size=0.07, look=(s * 1.3, 1.3, z), spread=85)
    for side, z in ((1, -2.4), (-1, -6.6), (1, -11.0)):
        wall_frame(w, side, z)
        B(w, 'dark_steel', (-0.12, 2.3, 0), (0.12, 2.46, 0.05), 'z')
        lamp(w, 'lamp_base', box(np.array([-0.09, 2.33, 0.05]), np.array([0.09, 2.43, 0.1]), 'z'), 'red')
        free(w)
        w.light('base', 'POINT', (side * (HALF - 0.25), 2.36, z), (1.0, 0.16, 0.06), 4.0, size=0.08)
    for z in (-4.0, -9.5):
        w.light('base', 'POINT', (0, 2.2, z), (0.45, 0.6, 1.0), 3.5, size=0.5)


def pipes(w):
    z0, z1 = NEAR, FAR
    for x, y, r, mat in ((-1.12, 2.52, 0.05, 'pipe'), (-0.98, 2.56, 0.028, 'enamel'), (1.18, 2.56, 0.016, 'steel'), (1.12, 2.56, 0.016, 'steel')):
        for a, b in zip(np.linspace(z0, z1, 5)[:-1], np.linspace(z0, z1, 5)[1:]):
            w.add(mat, rod((x, y, a), (x, y, b), r, 14 if r > 0.02 else 8, False), 0.8)
        for z in np.arange(-1.2, -15, -1.7):
            w.add(mat, rod((x, y, z - 0.03), (x, y, z + 0.03), r * 1.3, 12), 0.5)
    for z in np.arange(-2.0, -15, -1.7):
        B(w, 'dark_steel', (-HALF, 2.45, z - 0.015), (-0.92, 2.47, z + 0.015), 'x', density=0.5)
        B(w, 'dark_steel', (1.08, 2.53, z - 0.015), (HALF, 2.545, z + 0.015), 'X', density=0.5)
    for z in (-2.4, -6.9, -11.0):
        B(w, 'steel', (1.1, 2.5, z - 0.07), (1.22, 2.62, z + 0.07), density=0.7)
    w.add('steel', rod((1.18, 2.56, -2.4), (1.27, 2.46, -2.4), 0.014, 8, False), 0.6)
    w.add('pipe', tube(bend([(-1.12, 2.52, -5.0), (-1.22, 2.52, -5.0), (-1.22, 0.0, -5.0)], 0.06), 0.03, 12), 0.8)
    w.add('pipe', rod((-1.22, 1.3, -5.0), (-1.12, 1.3, -5.0), 0.012, 8))
    ring = [(-1.11, 1.3 + 0.07 * math.cos(a), -5.0 + 0.07 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 17)]
    w.add('red_paint', tube(ring, 0.012, 8), 0.8)
    w.add('red_paint', rod((-1.11, 1.23, -5.0), (-1.11, 1.37, -5.0), 0.008, 6, False), 0.6)
    w.add('pipe', rod((1.2, 0, -14.4), (1.2, TOP, -14.4), 0.055, 14, False), 0.6)
    for i in range(3):
        t = np.linspace(0, 1, 14)
        path = np.stack([0.55 + 0.05 * i + 0.03 * np.sin(t * 5 + i), 2.62 - (0.16 + 0.05 * i) * 4 * t * (1 - t), -4.02 - 3.16 * t], 1)
        w.add('dark_steel', tube(path, 0.009, 6), 0.5)


def radiator(w, side, z):
    wall_frame(w, side, z)
    n = 14
    for i in range(n):
        x = (i - (n - 1) / 2) * 0.065
        for d in (0.09, 0.17):
            w.add('enamel', move(lathe([(0, 0.12), (0.02, 0.13), (0.027, 0.17), (0.027, 0.7), (0.02, 0.74), (0, 0.75)], 10), (x, 0, d)), 0.6)
        for y in (0.18, 0.69):
            w.add('enamel', rod((x, y, 0.09), (x, y, 0.17), 0.022, 8, False), 0.5)
    for y in (0.18, 0.69):
        w.add('enamel', rod((-0.46, y, 0.13), (0.46, y, 0.13), 0.02, 8), 0.5)
    for x in (-0.36, 0.36):
        B(w, 'enamel', (x - 0.02, 0, 0.08), (x + 0.02, 0.16, 0.18), 'y', density=0.6)
    w.add('pipe', tube(bend([(0.45, 0.18, 0.13), (0.56, 0.18, 0.13), (0.56, 0, 0.13)], 0.04), 0.016, 8), 0.7)
    w.solid((-0.47, 0.1, 0.05), (0.47, 0.76, 0.21))
    free(w)


def extinguisher(w, side, z):
    wall_frame(w, side, z)
    B(w, 'dark_steel', (-0.05, 0.95, 0), (0.05, 1.5, 0.015), 'z')
    c = (0, 0.85, 0.12)
    w.add('red_paint', move(lathe([(0, 0), (0.07, 0), (0.08, 0.015), (0.08, 0.42), (0.07, 0.47), (0.045, 0.5), (0.025, 0.51), (0, 0.51)], 20), c), 1.4)
    w.add('enamel', move(lathe([(0.0815, 0.16), (0.0815, 0.34)], 12, 0.4), c, roty(-20)), 1.4)
    w.add('steel', rod((0, 1.35, 0.12), (0, 1.42, 0.12), 0.022, 10))
    B(w, 'dark_steel', (-0.02, 1.41, 0.105), (0.12, 1.43, 0.135))
    w.add('dark_steel', move(box(np.array([0, -0.008, -0.012]), np.array([0.12, 0.008, 0.012])), (0, 1.44, 0.12), rotz(14)), 1.0, 'local')
    w.add('dark_steel', tube(bend([(-0.02, 1.39, 0.12), (-0.13, 1.38, 0.13), (-0.12, 1.0, 0.15)], 0.08), 0.011, 8))
    B(w, 'red_paint', (-0.1, 1.7, 0), (0.1, 1.9, 0.008), 'z')
    B(w, 'enamel', (-0.025, 1.74, 0.008), (0.025, 1.84, 0.011), 'z')
    w.solid((-0.15, 0.85, 0), (0.15, 1.48, 0.21))
    free(w)


def boxes(w, side, z):
    wall_frame(w, side, z)
    stack = [((0, 0, 0.2), (0.5, 0.36, 0.36), 3), ((0.52, 0, 0.19), (0.42, 0.3, 0.34), -4), ((0.03, 0.36, 0.19), (0.42, 0.32, 0.32), -6),
             ((0.5, 0.3, 0.18), (0.34, 0.26, 0.3), 5), ((0.0, 0.68, 0.18), (0.32, 0.24, 0.28), 8)]
    for (x, y, d), (sx, sy, sz), a in stack:
        parts = box(np.array([-sx / 2, 0, -sz / 2]), np.array([sx / 2, sy, sz / 2]), 'y', 0.01)
        for p in parts:
            t = p.l - p.l.mean(0)
            p.uv = t + np.array([0.4, w.rng.random()])
        w.add('cardboard', move(parts, (x, y, d), roty(a)), 1.0, jitter=False)
        w.solid((x - sx / 2, y, d - sz / 2), (x + sx / 2, y + sy, d + sz / 2))
    free(w)


def sandbags(w, side, z, seed=0):
    wall_frame(w, side, z)
    rng = np.random.default_rng(seed)
    k = seed * 20
    for row, n in enumerate((3, 2, 2)):
        for i in range(n):
            x = (i - (n - 1) / 2) * 0.5 + rng.uniform(-0.03, 0.03)
            parts = pillow((0.56, 0.2, 0.34), k)
            k += 1
            w.add('burlap', move(parts, (x, 0.075 + row * 0.15, 0.21 + rng.uniform(-0.01, 0.02)), roty(rng.uniform(-6, 6))), 0.9)
    w.solid((-0.75, 0, 0.03), (0.75, 0.45, 0.4))
    free(w)


def chair(w, side, z, turn):
    base = roty(90 if side < 0 else -90) @ roty(turn)
    w.frame = (np.array([side * 1.085, 0, z]), base)
    s, h = 0.17, 0.44
    B(w, 'wood', (-s, h - 0.03, -s * 0.9), (s, h, s * 0.9), bevel=0.008)
    for x in (-1, 1):
        for d in (-1, 1):
            top = 0.9 if d < 0 else h - 0.03
            B(w, 'wood', (x * (s - 0.02) - 0.017, 0, d * (s * 0.9 - 0.02) - 0.017), (x * (s - 0.02) + 0.017, top, d * (s * 0.9 - 0.02) + 0.017), 'y')
        B(w, 'wood', (x * (s - 0.02) - 0.01, 0.16, -0.125), (x * (s - 0.02) + 0.01, 0.185, 0.125), 'zZ', density=0.7)
    for y in (0.62, 0.8):
        B(w, 'wood', (-s + 0.03, y, -0.145), (s - 0.03, y + 0.08, -0.12), 'xX')
    w.solid((-s, 0, -s), (s, 0.9, s))
    free(w)


def build():
    w = World()
    cabin(w)
    corridor(w)
    end_wall(w)
    fixtures(w)
    pipes(w)
    extinguisher(w, 1, -2.9)
    radiator(w, -1, -5.85)
    sandbags(w, 1, -4.9, 1)
    boxes(w, 1, -6.9)
    chair(w, -1, -9.4, 18)
    sandbags(w, -1, -11.8, 2)
    radiator(w, 1, -11.3)
    boxes(w, -1, -13.6)
    shell(w)
    return w
