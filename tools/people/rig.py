import numpy as np
from kin import Z, T, apply, unit, between, rot, twist, align, FPS

FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']
SIDES = ['Left', 'Right']
SIGN = {'Left': 1.0, 'Right': -1.0}

CORE = [('Hips', None, 'Pelvis'), ('Spine', 'Hips', 'Spine'), ('Spine1', 'Spine', 'Spine1'),
        ('Spine2', 'Spine1', 'Spine2'), ('Neck', 'Spine2', 'Neck'), ('Head', 'Neck', 'Head'),
        ('Jaw', 'Head', 'MJaw')]
for s, b in (('Left', 'L'), ('Right', 'R')):
    CORE += [(s + 'Shoulder', 'Spine2', f'{b} Clavicle'), (s + 'Arm', s + 'Shoulder', f'{b} UpperArm'),
             (s + 'ForeArm', s + 'Arm', f'{b} Forearm'), (s + 'Hand', s + 'ForeArm', f'{b} Hand')]
for s, b in (('Left', 'L'), ('Right', 'R')):
    CORE += [(s + 'UpLeg', 'Hips', f'{b} Thigh'), (s + 'Leg', s + 'UpLeg', f'{b} Calf'),
             (s + 'Foot', s + 'Leg', f'{b} Foot'), (s + 'ToeBase', s + 'Foot', f'{b} Toe0')]
BODY = len(CORE)
ALL = list(CORE)
for s, b in (('Left', 'L'), ('Right', 'R')):
    for k, f in enumerate(FINGERS):
        parent = s + 'Hand'
        for j in range(3):
            name = f'{s}Hand{f}{j + 1}'
            ALL.append((name, parent, f'{b} Finger{k}' + (str(j) if j else '')))
            parent = name
NAMES = [a[0] for a in ALL]
INDEX = {n: i for i, n in enumerate(NAMES)}
PARENT = [INDEX[a[1]] if a[1] else -1 for a in ALL]
BIPED = {'Bip01 ' + a[2]: i for i, a in enumerate(ALL)}
NB = len(NAMES)


def mirror_name(n):
    if n.startswith('Left'):
        return 'Right' + n[4:]
    if n.startswith('Right'):
        return 'Left' + n[5:]
    return n


MIRROR = [INDEX[mirror_name(n)] for n in NAMES]
FLIP = np.diag([-1.0, 1.0, 1.0])


def below(i):
    out = [i]
    for k in range(i + 1, NB):
        if PARENT[k] in out:
            out.append(k)
    return out


SUB = [below(i) for i in range(NB)]


class Rig:
    def __init__(self, rest):
        self.rest = np.asarray(rest, float)
        self.off = self.rest - self.rest[[max(p, 0) for p in PARENT]]
        self.off[0] = 0

    def at(self, n):
        return self.rest[INDEX[n]]

    def length(self, a, b):
        return float(np.linalg.norm(self.at(a) - self.at(b)))

    @property
    def leg(self):
        return self.length('LeftUpLeg', 'LeftLeg') + self.length('LeftLeg', 'LeftFoot')

    @property
    def arm(self):
        return self.length('LeftArm', 'LeftForeArm') + self.length('LeftForeArm', 'LeftHand')

    def fk(self, W, P):
        J = np.zeros(W.shape[:-2] + (3,))
        J[:, 0] = P
        for i in range(1, NB):
            p = PARENT[i]
            J[:, i] = J[:, p] + apply(W[:, p], self.off[i])
        return J

    def hand_frame(self, side):
        h = self.at(side + 'Hand')
        mid = self.at(side + 'HandMiddle1')
        idx = self.at(side + 'HandIndex1')
        pinky = self.at(side + 'HandPinky1')
        f = unit(mid - h)
        across = unit(idx - pinky)
        across = unit(across - f * (across @ f))
        palm = np.cross(f, across) * SIGN[side]
        return f, across, palm

    def hand_rot(self, side, fingers, palm):
        f, _, n = self.hand_frame(side)
        return align(f, n, fingers, palm)


class Clip:
    def __init__(self, rig, W, P, speed=0.0, loop=True):
        self.rig, self.W, self.P = rig, np.array(W, float), np.array(P, float)
        self.speed, self.loop = speed, loop
        self.meta = {}

    def __len__(self):
        return len(self.W)

    @property
    def duration(self):
        return (len(self.W) if self.loop else len(self.W) - 1) / FPS

    @property
    def phase(self):
        return np.arange(len(self.W)) / (len(self.W) if self.loop else len(self.W) - 1)

    def copy(self):
        c = Clip(self.rig, self.W.copy(), self.P.copy(), self.speed, self.loop)
        c.meta = dict(self.meta)
        return c

    def joints(self):
        return self.rig.fk(self.W, self.P)

    def j(self, n):
        chain = [INDEX[n]]
        while chain[-1] > 0:
            chain.append(PARENT[chain[-1]])
        p = self.P.copy()
        for i in reversed(chain[:-1]):
            p = p + apply(self.W[:, PARENT[i]], self.rig.off[i])
        return p

    def w(self, n):
        return self.W[:, INDEX[n]]

    def turn(self, n, R):
        s = SUB[INDEX[n]]
        R = np.asarray(R)
        self.W[:, s] = (R[:, None] if R.ndim == 3 else R) @ self.W[:, s]

    def set(self, n, R):
        i = INDEX[n]
        R = np.broadcast_to(R, (len(self), 3, 3))
        self.turn(n, R @ T(self.W[:, i]))

    def local(self, n):
        i = INDEX[n]
        return T(self.W[:, PARENT[i]]) @ self.W[:, i]

    def set_local(self, n, L):
        i = INDEX[n]
        self.set(n, self.W[:, PARENT[i]] @ L)

    def point(self, n, rest_point):
        i = INDEX[n]
        return self.j(n) + apply(self.W[:, i], np.asarray(rest_point) - self.rig.rest[i])

    def mirrored(self):
        c = self.copy()
        c.W = FLIP @ self.W[:, MIRROR] @ FLIP
        c.P = self.P * [-1, 1, 1]
        return c

    def rolled(self, k):
        c = self.copy()
        c.W = np.roll(self.W, -k, 0)
        c.P = np.roll(self.P, -k, 0)
        return c


def rest_clip(rig, n=1):
    W = np.broadcast_to(np.eye(3), (n, NB, 3, 3)).copy()
    return Clip(rig, W, np.repeat(rig.rest[:1], n, 0))


def two_bone(clip, a, b, c, goal, pole=None, keep=True, limit=0.9995, fallback=None):
    rig = clip.rig
    ia, ib, ic = INDEX[a], INDEX[b], INDEX[c]
    h, k, e = clip.j(a), clip.j(b), clip.j(c)
    l1 = np.linalg.norm(rig.off[ib])
    l2 = np.linalg.norm(rig.off[ic])
    end = clip.W[:, ic].copy()
    to = goal - h
    d = np.linalg.norm(to, axis=-1)
    reach = (l1 + l2) * limit
    d = np.clip(d, abs(l1 - l2) + 0.02, reach)
    to = unit(to)
    swing = between(e - h, to)
    clip.turn(a, swing)
    k = h + apply(swing, k - h)
    if pole is None:
        side = k - h
        side = side - to * (side * to).sum(-1, keepdims=True)
        if fallback is not None:
            fb = np.broadcast_to(fallback, side.shape)
            fb = fb - to * (fb * to).sum(-1, keepdims=True)
            side = side + unit(fb) * 0.004
    else:
        side = np.broadcast_to(np.asarray(pole, float), to.shape)
        side = side - to * (side * to).sum(-1, keepdims=True)
    side = unit(side)
    cos = np.clip((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1)
    knee = h + to * (cos * l1)[:, None] + side * (np.sqrt(1 - cos * cos) * l1)[:, None]
    clip.turn(a, between(k - h, knee - h))
    e2 = clip.j(c)
    target = h + to * d[:, None]
    clip.turn(b, between(e2 - knee, target - knee))
    if keep:
        clip.set(c, end)
    return np.linalg.norm(goal - h, axis=-1) - reach


def leg_ik(clip, side, goal, pole=None):
    fb = apply(clip.w(side + 'UpLeg'), Z)
    return two_bone(clip, side + 'UpLeg', side + 'Leg', side + 'Foot', goal, pole, True, fallback=fb)


def arm_ik(clip, side, goal, R=None, pole=None, share=0.6):
    rig = clip.rig
    a, b, c = side + 'Arm', side + 'ForeArm', side + 'Hand'
    s = SIGN[side]
    chest = clip.w('Spine2')
    h = clip.j(a)
    u0 = rig.off[INDEX[b]]
    v0 = rig.off[INDEX[c]]
    l1, l2 = np.linalg.norm(u0), np.linalg.norm(v0)
    to = goal - h
    d = np.clip(np.linalg.norm(to, axis=-1), 0.08, (l1 + l2) * 0.998)
    to = unit(to)
    if pole is None:
        pole = apply(chest, np.array([0.45 * s, -0.6, -0.6]))
    pole = np.broadcast_to(np.asarray(pole, float), to.shape)
    side_v = unit(pole - to * (pole * to).sum(-1, keepdims=True))
    cos = np.clip((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1)
    elbow = h + to * (cos * l1)[:, None] + side_v * (np.sqrt(1 - cos * cos) * l1)[:, None]
    wrist = h + to * d[:, None]
    hinge0 = unit(np.cross(u0, Z))
    hinge = unit(np.cross(to, -side_v))
    Ru = align(u0, hinge0, elbow - h, hinge)
    Rv = align(v0, hinge0, wrist - elbow, hinge)
    clip.set(a, Ru)
    clip.set(b, Rv)
    if R is None:
        clip.set(c, Rv)
        return
    R = np.broadcast_to(R, Rv.shape)
    ang = twist(R @ T(Rv), unit(wrist - elbow))
    ang = np.unwrap(ang)
    ang = ang - 2 * np.pi * np.round(ang.mean() / (2 * np.pi))
    clip.set(b, rot(unit(wrist - elbow), ang * share) @ Rv)
    clip.set(c, R)
