import io
import json
import os
import struct
import sys

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'public', 'bake')


def hits(tri, lo, hi):
    lo, hi = np.asarray(lo, float), np.asarray(hi, float)
    c, e = (lo + hi) / 2, (hi - lo) / 2
    t = tri - c
    near = ((t.max(1) > -e) & (t.min(1) < e)).all(1)
    t = t[near]
    if not len(t):
        return tri[near]
    edges = [t[:, 1] - t[:, 0], t[:, 2] - t[:, 1], t[:, 0] - t[:, 2]]
    axes = [np.cross(edges[0], edges[1])] + [np.cross(ax, ed) for ed in edges for ax in np.eye(3)]
    ok = np.ones(len(t), bool)
    for ax in axes:
        p = np.einsum('nij,nj->ni', t, ax)
        r = np.abs(ax) @ e
        ok &= ~((p.min(1) > r) | (p.max(1) < -r))
    return tri[near][ok]


def clearance(tris):
    eps = 1e-3
    zones = {
        'door slot': ((-1.4, -1, -0.06), (1.4, 2.25, 0.05)),
        'door opening': ((-0.62 + eps, eps, -0.15), (0.62 - eps, 2.15 - eps, 0.3)),
        'walking lane': ((-0.85, -1, -15 + eps), (0.85, 2.3, -0.15 - eps)),
        'control panel': ((0.68, 0.8, 0.06 + eps), (1.08, 2.1, 0.3)),
        'floor indicator': ((-0.4, 2.2, 0.06 + eps), (0.4, 2.45, 0.3)),
    }
    bad = 0
    for k, (lo, hi) in zones.items():
        h = hits(tris, lo, hi)
        print(f'{k}: {len(h)} intruding triangles')
        if len(h):
            bad += 1
            print('  e.g.', h[0].round(3).tolist())
    return bad


def main():
    meta = json.load(open(os.path.join(OUT, 'bake.json')))
    assert list(meta) == ['range', 'power', 'grid', 'floor', 'lamps', 'exposure', 'samples', 'resolution', 'triangles', 'hash']
    raw = open(os.path.join(OUT, 'world.glb'), 'rb').read()
    n = struct.unpack_from('<I', raw, 12)[0]
    g = json.loads(raw[20:20 + n])
    blob = raw[28 + n:]

    def view(i):
        v = g['bufferViews'][i]
        return blob[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']]

    def acc(i):
        a = g['accessors'][i]
        k = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}[a['type']]
        return np.frombuffer(view(a['bufferView']), np.float32 if a['componentType'] == 5126 else np.uint32).reshape(-1, k)

    tris, count = [], 0
    names = [m['name'] for m in g['materials']]
    for m in g['materials']:
        if m['name'].startswith('lamp_'):
            assert max(m['emissiveFactor']) > 0
        else:
            pbr = m['pbrMetallicRoughness']
            assert 'baseColorTexture' in pbr and 'metallicRoughnessTexture' in pbr and 'normalTexture' in m
    assert 'lamp_hall' in names and 'lamp_base' in names
    for im in g['images']:
        assert im['mimeType'] in ('image/jpeg', 'image/webp')
        if not im['name'].startswith('lamp_'):
            assert 1024 <= max(Image.open(io.BytesIO(view(im['bufferView']))).size) <= 2048
    for mesh in g['meshes']:
        for pr in mesh['primitives']:
            p, uv1 = acc(pr['attributes']['POSITION']), acc(pr['attributes']['TEXCOORD_1'])
            assert uv1.min() >= 0 and uv1.max() <= 1
            f = acc(pr['indices']).reshape(-1, 3)
            tris.append(p[f].astype(float))
            count += len(f)
    tris = np.concatenate(tris)
    print('glb %.1f MB, %d triangles, %d materials, extensions %s' % (len(raw) / 1e6, count, len(names), g.get('extensionsUsed')))
    print('bounds', tris.reshape(-1, 3).min(0).round(3), tris.reshape(-1, 3).max(0).round(3))
    assert count == meta['triangles'] and count < 150000 and len(names) <= 25 and len(raw) < 25e6
    bad = clearance(tris)
    for grp in ('base', 'hall'):
        for kind, size in (('light', (2048, 2048)), ('floor', (256, 2048))):
            im = Image.open(os.path.join(OUT, f'{kind}_{grp}.webp'))
            assert im.size == size, im.size
            v = (np.asarray(im.convert('RGB')) / 255.0) ** 2.5 * meta['range'][grp]
            print(f'{kind}_{grp}: mean {v.mean():.3f} p99 {np.percentile(v, 99):.3f}')
            assert v.mean() > 0.005
    field = np.fromfile(os.path.join(OUT, 'field.bin'), np.uint8)
    assert field.size == 36720
    field = field.reshape(2, 34, 6, 5, 6, 3) / 255.0
    for i, grp in enumerate(('base', 'hall')):
        v = field[i] ** 2.5 * meta['range'][grp]
        print(f'field {grp} at (0,1.05,-2.0) +x -x +y -y +z -z:', v[25, 2, 2].mean(1).round(3), ' at z=-14:', v[1, 2, 2].mean(1).round(3))
    head = open(os.path.join(OUT, 'env.hdr'), 'rb').read(200)
    assert head.startswith(b'#?') and b'-Y 512 +X 1024' in head, head
    for k in ('floor', 'metal'):
        for m in ('diff', 'nor', 'arm'):
            s = Image.open(os.path.join(OUT, f'{k}_{m}.jpg')).size
            assert s == (2048, 2048) or (k == 'metal' and s == (1024, 1024)), s
    assert os.path.getsize(os.path.join(ROOT, 'docs', 'bake-preview.jpg')) > 10000
    print(json.dumps(meta))
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
