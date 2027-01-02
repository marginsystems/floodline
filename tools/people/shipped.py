import io
import json
import os
import struct
import numpy as np
from PIL import Image
from scipy import ndimage
import tex

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.environ.get('PEOPLE_OUT', os.path.join(ROOT, 'public', 'people'))
META = os.environ.get('PEOPLE_JSON', os.path.join(ROOT, 'src', 'generated', 'people.json'))
KIND = {5126: np.float32, 5123: np.uint16, 5121: np.uint8, 5122: np.int16, 5125: np.uint32}
WIDTH = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


class Shipped:
    def __init__(self, cid):
        data = open(os.path.join(OUT, f'{cid}.glb'), 'rb').read()
        size = struct.unpack('<I', data[12:16])[0]
        self.g = json.loads(data[20:20 + size])
        self.blob = data[28 + size:]
        self.id = cid

    def view(self, i):
        v = self.g['bufferViews'][i]
        at = v.get('byteOffset', 0)
        return self.blob[at:at + v['byteLength']]

    def acc(self, i):
        a = self.g['accessors'][i]
        kind, wide, n = KIND[a['componentType']], WIDTH[a['type']], a['count']
        if 'bufferView' in a:
            out = np.frombuffer(self.view(a['bufferView']), kind)[:n * wide].reshape(n, wide).astype(np.float64)
        else:
            out = np.zeros((n, wide))
        if 'sparse' in a:
            s = a['sparse']
            idx = np.frombuffer(self.view(s['indices']['bufferView']), KIND[s['indices']['componentType']])[:s['count']]
            out[idx] = np.frombuffer(self.view(s['values']['bufferView']), kind)[:s['count'] * wide].reshape(-1, wide)
        return out / np.iinfo(kind).max if a.get('normalized') else out

    def picture(self, name, mode='RGB'):
        image = next(i for i in self.g['images'] if i['name'] == f'{self.id}_{name}')
        im = Image.open(io.BytesIO(self.view(image['bufferView']))).convert(mode)
        return np.asarray(im).astype(np.float32) / 255

    def joint(self, name):
        names = [n.get('name') for n in self.g['nodes']]
        at = names.index(name) - 1
        ibm = self.acc(self.g['skins'][0]['inverseBindMatrices']).reshape(-1, 4, 4)
        return -ibm[at, 3, :3]

    def part(self, name):
        mesh = next((m for m in self.g['meshes'] if m['name'] == f'{self.id}_{name}'), None)
        if mesh is None:
            return None
        p = mesh['primitives'][0]
        a = p['attributes']
        uv = self.acc(a['TEXCOORD_0'])
        uv[:, 1] = 1 - uv[:, 1]
        joints, weights = self.acc(a['JOINTS_0']).astype(int), self.acc(a['WEIGHTS_0'])
        if weights.max() > 1.5:
            weights /= 255
        names = [n.get('name') for n in self.g['nodes']]
        jaw = (weights * (joints == names.index('Jaw') - 1)).sum(1)
        keys = mesh.get('extras', {}).get('targetNames', [])
        morphs = {k: self.acc(t['POSITION']) for k, t in zip(keys, p.get('targets', []))}
        return dict(P=self.acc(a['POSITION']), N=self.acc(a['NORMAL']), uv=uv, jaw=jaw, morphs=morphs,
                    I=self.acc(p['indices']).astype(int).reshape(-1, 3))


def islands(uv, I):
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    key = np.unique(np.round(uv * 4096).astype(np.int64), axis=0, return_inverse=True)[1].ravel()
    e = key[I]
    n = key.max() + 1
    g = coo_matrix((np.ones(e.size), (e.ravel(), np.roll(e, 1, 1).ravel())), shape=(n, n))
    return connected_components(g, directed=False)[1][e[:, 0]]


def zbuffer(P, I, view, size):
    w, h = size
    px = view(P)
    zb = np.full((h, w), -1e9)
    who = np.full((h, w), -1)
    bar = np.zeros((h, w, 3))
    for t, tri in enumerate(I):
        a, b, c = px[tri]
        x0, y0 = np.maximum(np.floor(px[tri, :2].min(0)).astype(int), 0)
        x1, y1 = min(int(np.ceil(px[tri, 0].max())), w - 1), min(int(np.ceil(px[tri, 1].max())), h - 1)
        if x1 < x0 or y1 < y0:
            continue
        den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(den) < 1e-9:
            continue
        ys, xs = np.mgrid[y0:y1 + 1, x0:x1 + 1]
        w0 = ((b[1] - c[1]) * (xs - c[0]) + (c[0] - b[0]) * (ys - c[1])) / den
        w1 = ((c[1] - a[1]) * (xs - c[0]) + (a[0] - c[0]) * (ys - c[1])) / den
        w2 = 1 - w0 - w1
        z = w0 * a[2] + w1 * b[2] + w2 * c[2]
        ok = (w0 >= -1e-6) & (w1 >= -1e-6) & (w2 >= -1e-6) & (z > zb[y0:y1 + 1, x0:x1 + 1])
        zb[y0:y1 + 1, x0:x1 + 1][ok] = z[ok]
        who[y0:y1 + 1, x0:x1 + 1][ok] = t
        bar[y0:y1 + 1, x0:x1 + 1][ok] = np.stack([w0, w1, w2], -1)[ok]
    return who, bar


def lookup(img, uv):
    S = img.shape[0]
    at = [np.clip((1 - uv[..., 1]) * S - 0.5, 0, S - 1), np.clip(uv[..., 0] * S - 0.5, 0, S - 1)]
    return np.stack([ndimage.map_coordinates(img[..., i], at, order=1) for i in range(img.shape[-1])], -1)
