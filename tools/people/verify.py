import io
import json
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image
import cast
from kin import T, from_quat, to_vec, apply

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.environ.get('PEOPLE_OUT', os.path.join(ROOT, 'public', 'people'))
META = os.environ.get('PEOPLE_JSON', os.path.join(ROOT, 'src', 'generated', 'people.json'))

BONES = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'Jaw'] + [
    s + b for s in ('Left', 'Right') for b in ('Shoulder', 'Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot', 'ToeBase')]
CLIPS = {'walk', 'run', 'idle', 'knock', 'creep', 'lunge'}
SPEEDS = {'walk': (0.85, 1.95), 'run': (2.55, 3.85), 'creep': (0.98, 1.85)}
LENGTHS = {'idle': (3, 6), 'knock': (1.4, 3.1), 'lunge': (0.8, 1.2)}
LIMBS = [s + b for s in ('Left', 'Right') for b in ('Arm', 'ForeArm', 'UpLeg', 'Leg')]
MOST_JOLT = 180
MORPHS = ['fear', 'scream', 'blink']
TYPES = {5126: np.float32, 5123: np.uint16, 5122: np.int16, 5121: np.uint8, 5125: np.uint32}
WIDTH = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
problems = []


def check(ok, text):
    if not ok:
        problems.append(text)


class File:
    def __init__(self, path):
        raw = open(path, 'rb').read()
        self.size = len(raw)
        n = struct.unpack_from('<I', raw, 12)[0]
        self.g = json.loads(raw[20:20 + n])
        self.blob = raw[28 + n:]
        self.nodes = self.g['nodes']
        self.index = {nd['name']: i for i, nd in enumerate(self.nodes)}
        self.parent = {c: i for i, nd in enumerate(self.nodes) for c in nd.get('children', [])}

    def view(self, i):
        v = self.g['bufferViews'][i]
        return self.blob[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']]

    def acc(self, i):
        a = self.g['accessors'][i]
        t = TYPES[a['componentType']]
        d = np.frombuffer(self.view(a['bufferView']), t).reshape(a['count'], WIDTH[a['type']]).astype(float)
        if a.get('normalized'):
            d /= np.iinfo(t).max
        return d

    def tracks(self, anim):
        n = max(self.g['accessors'][s['input']]['count'] for s in anim['samplers'])
        out = {}
        for ch in anim['channels']:
            s = anim['samplers'][ch['sampler']]
            v = self.acc(s['output'])
            out[(ch['target']['node'], ch['target']['path'])] = np.repeat(v[:1], n, 0) if len(v) < n else v
        return out, n

    def world(self, tr, n):
        W, P = {}, {}
        for i in self.g['skins'][0]['joints']:
            R = from_quat(tr[(i, 'rotation')])
            t = tr.get((i, 'translation'))
            t = np.repeat(np.array([self.nodes[i]['translation']]), n, 0) if t is None else t
            p = self.parent[i]
            if p in W:
                W[i], P[i] = W[p] @ R, P[p] + apply(W[p], t)
            else:
                W[i], P[i] = R, t
        return W, P


def soles(f, cid):
    mesh = next(m for m in f.g['meshes'] if m['name'] == f'{cid}_body')['primitives'][0]['attributes']
    P, J, Wt = f.acc(mesh['POSITION']), f.acc(mesh['JOINTS_0']).astype(int), f.acc(mesh['WEIGHTS_0'])
    joints = np.array(f.g['skins'][0]['joints'])
    ibm = f.acc(f.g['skins'][0]['inverseBindMatrices']).reshape(-1, 4, 4)[:, 3, :3]
    low = P[:, 1] < 0.04
    return P[low], J[low], Wt[low], joints, ibm


def skinned(s, W, P, n):
    V, J, Wt, joints, ibm = s
    out = np.zeros((n, len(V), 3))
    for k in range(4):
        for j in np.unique(J[:, k][Wt[:, k] > 0]):
            m = (J[:, k] == j) & (Wt[:, k] > 0)
            node = joints[j]
            out[:, m] += (np.einsum('fij,vj->fvi', W[node], V[m] + ibm[j]) + P[node][:, None]) * Wt[m, k][None, :, None]
    return out


def slide(S, side, speed):
    S = S[:-1, side].copy()
    n = len(S)
    worst = 0.0
    start = int(np.argmax(S[..., 1].min(1)))
    path = np.zeros(2)
    for q in range(1, n + 1):
        a, b = S[(start + q - 1) % n], S[(start + q) % n]
        h = np.maximum(a[:, 1], b[:, 1])
        if h.min() > 0.002:
            path = np.zeros(2)
            continue
        k = np.argsort(h)[:3]
        mv = (b[k] - a[k]).mean(0)
        path = path + [mv[0], mv[2] + speed / 30]
        worst = max(worst, np.linalg.norm(path))
    return worst


def jolt(f, tr):
    worst, where = 0.0, ''
    for b in LIMBS:
        R = from_quat(tr[(f.index[b], 'rotation')][:-1])
        turn = to_vec(T(R) @ np.roll(R, -1, 0)) * 30
        peak = np.linalg.norm(turn - np.roll(turn, 1, 0), axis=-1).max() * 30
        if peak > worst:
            worst, where = peak, b
    return worst, where


def one(cid, info):
    f = File(os.path.join(OUT, f'{cid}.glb'))
    g = f.g
    check(f.size < 5e6, f'{cid}: {f.size} bytes')
    check(set(g.get('extensionsUsed', [])) <= {'EXT_texture_webp'}, f'{cid}: unexpected extension')
    root = f.nodes[0]
    check(not any(k in root for k in ('rotation', 'scale', 'matrix', 'translation')), f'{cid}: root transform')
    for b in BONES:
        check(b in f.index, f'{cid}: bone {b} missing')
    check(not any(' ' in n or '.' in n for n in f.index), f'{cid}: bad node name')
    mats = {m['name']: m for m in g['materials']}
    check({f'{cid}_body', f'{cid}_head'} <= set(mats) <= {f'{cid}_{k}' for k in ('body', 'head', 'hair', 'prop')},
          f'{cid}: materials {sorted(mats)}')
    check((f'{cid}_prop' in mats) == (info['prop'] is not None), f'{cid}: prop mismatch')
    if f'{cid}_hair' in mats:
        check(mats[f'{cid}_hair'].get('alphaMode') == 'MASK', f'{cid}: hair is not masked')
    for im in g['images']:
        size = Image.open(io.BytesIO(f.view(im['bufferView']))).size
        check(size[0] in (1024, 2048), f'{cid}: {im["name"]} is {size}')
    head = next(m for m in g['meshes'] if m['name'] == f'{cid}_head')
    check(head.get('extras', {}).get('targetNames') == MORPHS, f'{cid}: morph targets')
    check({a['name'] for a in g['animations']} == CLIPS and set(info['clips']) == CLIPS, f'{cid}: clips')
    check(info['eyes'][0][0] > 0 > info['eyes'][1][0] and info['eyes'][0][2] > 0, f'{cid}: eyes {info["eyes"]}')
    s = soles(f, cid)
    row = []
    for a in g['animations']:
        name, c = a['name'], info['clips'][a['name']]
        tr, n = f.tracks(a)
        check(abs((n - 1) / 30 - c['duration']) < 1e-3, f'{cid} {name}: duration')
        W, P = f.world(tr, n)
        S = skinned(s, W, P, n)
        low = S[..., 1].min()
        check(-0.01 < low < 0.01, f'{cid} {name}: lowest sole at {low:.4f}')
        if name != 'lunge':
            for v in tr.values():
                d = np.abs(v[0] - v[-1]).max()
                if v.shape[1] == 4:
                    d = min(d, np.abs(v[0] + v[-1]).max())
                if d > 1e-3:
                    check(False, f'{cid} {name}: seam {d:.4f}')
                    break
            hips = P[f.index['Hips']][:-1].mean(0)
            check(abs(hips[0]) < 0.02 and abs(hips[2]) < 0.02, f'{cid} {name}: off centre {hips}')
        if name in SPEEDS:
            lo, hi = SPEEDS[name]
            check(lo <= c['speed'] <= hi, f'{cid} {name}: speed {c["speed"]}')
            check(len(c['steps']) == 2 and c['steps'][0] == 0, f'{cid} {name}: steps {c["steps"]}')
            ahead = P[f.index['LeftFoot']][0, 2] - P[f.index['RightFoot']][0, 2]
            check(ahead > 0, f'{cid} {name}: left foot is behind at phase 0')
            d = max(slide(S, s[0][:, 0] > 0, c['speed']), slide(S, s[0][:, 0] < 0, c['speed']))
            check(d < 0.03, f'{cid} {name}: sole slides {d:.4f}')
            peak, limb = jolt(f, tr)
            if name == 'walk':
                check(peak <= MOST_JOLT, f'{cid} walk: {limb} jolts with {peak:.0f} rad/s2')
            row.append(f'{name} {c["speed"]:.2f} m/s slide {d * 1000:.1f} mm jolt {peak:.0f} {limb}')
        else:
            lo, hi = LENGTHS[name]
            check(lo <= c['duration'] <= hi, f'{cid} {name}: length {c["duration"]}')
        if name == 'knock':
            check(len(c['hits']) > 0, f'{cid}: no knock hits')
    face = os.path.join(OUT, f'{cid}_face.webp')
    check(os.path.exists(face) and Image.open(face).size == (192, 240), f'{cid}: portrait')
    print(f'{cid:8s} {f.size / 1e6:.2f} MB  ' + '  '.join(row))
    return f.size


def dread(ids):
    seen = {}
    for cid in ids:
        path = os.path.join(OUT, f'{cid}_dread.webp')
        check(os.path.exists(path), f'{cid}: dread texture missing')
        if not os.path.exists(path):
            continue
        with Image.open(path) as img:
            check(img.size == (1024, 1024), f'{cid}: dread texture is {img.size}')
            small = np.asarray(img.convert('RGB').resize((128, 128))).astype(float)
        for other, own in seen.items():
            check(np.abs(small - own).mean() > 12, f'{cid} and {other} share a monster face')
        seen[cid] = small


def main():
    meta = json.load(open(META))
    check(set(meta) == set(cast.CAST), f'people.json lists {sorted(meta)}')
    dread(cast.CAST)
    check(os.path.exists(os.path.join(OUT, 'LICENSE-rocketbox.txt')), 'licence missing')
    for cid in meta:
        one(cid, meta[cid])
    total = sum(os.path.getsize(os.path.join(OUT, x)) for x in os.listdir(OUT))
    check(total < 40e6, f'total {total}')
    print(f'total {total / 1e6:.2f} MB')
    for p in problems:
        print('PROBLEM', p)
    sys.exit(1 if problems else 0)


if __name__ == '__main__':
    main()
