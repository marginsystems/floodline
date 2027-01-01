import numpy as np
from kin import unit
from rig import NAMES, INDEX, PARENT, NB, SIDES, FINGERS
import face

CHILD = {'Hips': 'Spine', 'Spine': 'Spine1', 'Spine1': 'Spine2', 'Spine2': 'Neck', 'Neck': 'Head'}
for s in SIDES:
    CHILD.update({s + 'Shoulder': s + 'Arm', s + 'Arm': s + 'ForeArm', s + 'ForeArm': s + 'Hand',
                  s + 'Hand': s + 'HandMiddle1', s + 'UpLeg': s + 'Leg', s + 'Leg': s + 'Foot', s + 'Foot': s + 'ToeBase'})
    for f in FINGERS:
        CHILD[f'{s}Hand{f}1'] = f'{s}Hand{f}2'
        CHILD[f'{s}Hand{f}2'] = f'{s}Hand{f}3'

SHAPE = {'Hips': (1.0, 0.86, 0.85), 'Spine': (1.14, 0.76, 0.74), 'Spine1': (1.12, 0.8, 0.78), 'Spine2': (1.02, 0.9, 0.82),
         'Neck': (1.75, 0.78, 0.8), 'Head': (1.06, 0.88, 0.98), 'Jaw': (1.06, 0.88, 0.98)}
LIMB = {'Shoulder': (0.95, 0.8), 'Arm': (1.28, 0.68), 'ForeArm': (1.38, 0.66), 'Hand': (1.2, 0.85),
        'UpLeg': (1.14, 0.74), 'Leg': (1.2, 0.72), 'Foot': (1.08, 0.9), 'ToeBase': (1.08, 0.9)}


def axis_of(rest, n):
    if n in CHILD:
        return unit(rest[INDEX[CHILD[n]]] - rest[INDEX[n]])
    p = NAMES[PARENT[INDEX[n]]]
    return unit(rest[INDEX[n]] - rest[INDEX[p]])


def stretch(axis, along, across):
    a = np.outer(axis, axis)
    return across * np.eye(3) + (along - across) * a


def reshape(body, height=2.05):
    rest = body.rig.rest.copy()
    M = np.zeros((NB, 3, 3))
    for i, n in enumerate(NAMES):
        if n in SHAPE:
            l, wx, wz = SHAPE[n]
            M[i] = np.diag([wx, l, wz])
            continue
        side = 'Left' if n.startswith('Left') else 'Right'
        part = n[len(side):]
        if part.startswith('Hand') and part != 'Hand':
            M[i] = stretch(axis_of(rest, n), 1.45 if 'Thumb' not in part else 1.25, 0.82)
        elif part in ('Foot', 'ToeBase'):
            M[i] = np.diag([0.9, 1.0, 1.1])
        elif part == 'Shoulder':
            M[i] = np.diag([0.98, 0.85, 0.85])
        else:
            l, g = LIMB[part]
            M[i] = stretch(axis_of(rest, n), l, g)
    new = np.zeros_like(rest)
    new[0] = rest[0]
    for i in range(1, NB):
        p = PARENT[i]
        off = rest[i] - rest[p]
        n = NAMES[i]
        if n.endswith('UpLeg'):
            new[i] = new[p] + off * [0.95, 1, 1]
        else:
            new[i] = new[p] + M[p] @ off
    V = np.where((body.W > 1e-5).any(1)[:, None], 0.0, body.V)
    A = np.zeros((len(V), 3, 3))
    for i in range(NB):
        w = body.W[:, i]
        m = w > 1e-5
        if not m.any():
            continue
        V[m] += ((body.V[m] - rest[i]) @ M[i].T + new[i]) * w[m, None]
        A[m] += M[i] * w[m, None, None]
    h, hm = rest[INDEX['Head']], M[INDEX['Head']]
    marks = {k: (v - h) @ hm.T + new[INDEX['Head']] for k, v in body.marks.items()}
    lo = V[:, 1].min()
    k = height / (V[:, 1].max() - lo)
    shift = np.array([0, -lo, 0])
    fix = lambda p: (p + shift) * k
    body.V = fix(V)
    body.set_rest(fix(new))
    body.marks = {a: fix(b) for a, b in marks.items()}
    A[~A.any((1, 2))] = np.eye(3)
    for s in body.shapes:
        body.shapes[s] = np.einsum('vij,vj->vi', A, body.shapes[s]) * k
    inv = np.linalg.inv(A)
    body.tnor = unit(np.einsum('tcji,tcj->tci', inv[body.tv], body.tnor))
    body.ttan[..., :3] = unit(np.einsum('tcij,tcj->tci', A[body.tv], body.ttan[..., :3]))
    body.scale = k


def blob(V, c, r):
    return np.exp(-(((V - c) / np.asarray(r)) ** 2).sum(1))


def gaunt(body):
    V = body.V
    N = face.vertex_normals(V, body.tv)
    E = face.eyes(body)
    m = face.mouth_centre(body)
    head = np.clip(body.weight('Head', 'Jaw'), 0, 1) * (body.eye < 0.3)
    d = np.zeros(len(V))
    for i, e in enumerate(E):
        g = 1 if i == 0 else -1
        d -= 0.007 * blob(V, e + [0, -0.002, 0.012], [0.02, 0.016, 0.03])
        d -= 0.013 * blob(V, m + [0.045 * g, 0.012, -0.03], [0.02, 0.025, 0.035])
        d += 0.005 * blob(V, e + [0.018 * g, -0.028, 0.0], [0.015, 0.01, 0.03])
        d -= 0.007 * blob(V, e + [0.035 * g, 0.025, -0.035], [0.02, 0.02, 0.03])
        d += 0.004 * blob(V, e + [0, 0.02, 0.015], [0.025, 0.008, 0.03])
    d -= 0.004 * blob(V, body.marks['MNose'], [0.02, 0.02, 0.02])
    move = N * (d * head)[:, None]
    w = face.jaw_weights(body)[0]
    chin = blob(V, m + [0, -0.04, -0.01], [0.04, 0.03, 0.05])
    move[:, 1] -= 0.008 * chin * w
    move[:, 0] -= V[:, 0] * 0.15 * chin * w
    move = face.relax(body, move, 2, 0.5, keep=body.eye > 0.3)
    move[body.eye > 0.3] = [0, 0, -0.004]
    before = N
    body.V = V + move
    after = face.vertex_normals(body.V, body.tv)
    body.tnor = unit(body.tnor + (after - before)[body.tv])
