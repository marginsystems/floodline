import glob
import hashlib
import io
import json
import os
import struct
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from overlap import coplanar

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
LUM = np.array([0.2126, 0.7152, 0.0722])
KEYS = ['range', 'power', 'grid', 'floor', 'lamps', 'exposure', 'samples', 'resolution', 'triangles', 'hash']
FILES = ['bake.json', 'world.glb', 'env.hdr', 'field.bin'] + [f'{a}_{b}.webp' for a in ('light', 'floor') for b in ('base', 'hall')] + \
    [f'{a}_{b}.jpg' for a in ('floor', 'metal') for b in ('diff', 'nor', 'arm')]
SETS = {'corridor': ('bake', 'bake-preview.jpg'), 'lobby': ('lobby', 'lobby-preview.jpg')}


def script_hash():
    h = hashlib.sha256()
    for f in sorted(glob.glob(os.path.join(HERE, '*.py')) + glob.glob(os.path.join(HERE, '*.sh'))):
        h.update(os.path.basename(f).encode())
        h.update(open(f, 'rb').read())
    return h.hexdigest()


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


def zones(name, meta=None):
    eps = 1e-3
    z = {
        'door slot': ((-1.4, -1, -0.06), (1.4, 2.25, 0.05)),
        'door opening': ((-0.62 + eps, eps, -0.15), (0.62 - eps, 2.15 - eps, 0.3)),
        'control panel': ((0.68, 0.8, 0.06 + eps), (1.08, 2.1, 0.3)),
        'floor indicator': ((-0.4, 2.2, 0.06 + eps), (0.4, 2.45, 0.3)),
    }
    if name == 'corridor':
        z['walking lane'] = ((-0.85, -1, -15 + eps), (0.85, 2.3, -0.15 - eps))
    else:
        end = meta['floor']['min'][1] if meta else -14.0
        z['walking lane'] = ((-1.0, -1, end), (1.0, 2.3, -0.4))
    return z


def clearance(tris, name, meta):
    bad = 0
    for k, (lo, hi) in zones(name, meta).items():
        h = hits(tris, lo, hi)
        print(f'{k}: {len(h)} intruding triangles')
        if len(h):
            bad += 1
            print('  e.g.', h[0].round(3).tolist())
    return bad


def sample(vol, grid, at):
    o, s, c = (np.array(grid[k], float) for k in ('origin', 'spacing', 'counts'))
    t = np.clip((np.asarray(at, float) - o) / s, 0, c - 1)
    i = np.minimum(np.floor(t).astype(int), c.astype(int) - 2)
    f = t - i
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                wgt = (f[0] if dx else 1 - f[0]) * (f[1] if dy else 1 - f[1]) * (f[2] if dz else 1 - f[2])
                out = out + wgt * vol[i[2] + dz, i[1] + dy, i[0] + dx]
    return out


def check(name):
    folder, preview = SETS[name]
    out = os.path.join(ROOT, 'public', folder)
    print(f'== {name}')
    for f in FILES:
        assert os.path.exists(os.path.join(out, f)), f
    meta = json.load(open(os.path.join(out, 'bake.json')))
    assert list(meta) == KEYS + (['sky', 'exit'] if name == 'lobby' else []), list(meta)
    assert meta['hash'] == script_hash(), 'bake does not match the scripts'
    assert len(meta['lamps']) == 4
    raw = open(os.path.join(out, 'world.glb'), 'rb').read()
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

    tris, built, owner, count = [], [], [], 0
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
    glow = {}
    for mesh in g['meshes']:
        for pr in mesh['primitives']:
            p, uv1 = acc(pr['attributes']['POSITION']), acc(pr['attributes']['TEXCOORD_1'])
            assert uv1.min() >= 0 and uv1.max() <= 1
            assert np.isfinite(p).all() and np.isfinite(acc(pr['attributes']['NORMAL'])).all()
            f = acc(pr['indices']).reshape(-1, 3)
            t = p[f].astype(float)
            tris.append(t)
            count += len(f)
            mat = g['materials'][pr['material']]
            if 'model' not in mat.get('extras', {}):
                built.append(t)
                owner += [mat['name']] * len(t)
            if mat['name'].startswith('lamp_'):
                glow[mat['name']] = t
    tris = np.concatenate(tris)
    print('glb %.1f MB, %d triangles, %d materials, extensions %s' % (len(raw) / 1e6, count, len(names), g.get('extensionsUsed')))
    print('bounds', tris.reshape(-1, 3).min(0).round(3), tris.reshape(-1, 3).max(0).round(3))
    assert count == meta['triangles'] and count < 200000 and len(names) <= 32 and len(raw) < 30e6
    bad = clearance(tris, name, meta)
    built = np.concatenate(built)
    clash = coplanar(built)
    print(f'coplanar overlapping faces: {len(clash)}')
    for i, j, a in sorted(clash, key=lambda c: -c[2])[:8]:
        print(f'  {a:.4f} m2 {owner[i]} {built[i].mean(0).round(3)} / {owner[j]} {built[j].mean(0).round(3)}')
    bad += bool(clash)
    for lamp in meta['lamps']:
        d = np.linalg.norm(glow['lamp_hall'].mean(1) - lamp, axis=1).min()
        assert d < 0.8, f'no lamp_hall surface near {lamp}'
    far = glow['lamp_base'][..., 2].max(1) < -14
    if name == 'corridor':
        assert far.any(), 'no window surface beyond z = -14'
        mid = glow['lamp_base'][~far][..., 2]
        assert (mid > -14).all()
    nx, ny, nz = meta['grid']['counts']
    field = np.fromfile(os.path.join(out, 'field.bin'), np.uint8)
    assert field.size == nx * ny * nz * 36
    field = field.reshape(2, nz, ny, nx, 6, 3) / 255.0
    vol = {}
    for i, grp in enumerate(('base', 'hall')):
        for kind in ('light', 'floor'):
            im = Image.open(os.path.join(out, f'{kind}_{grp}.webp'))
            if kind == 'light':
                assert im.size == (meta['resolution'],) * 2, im.size
            elif name == 'corridor':
                assert im.size == (256, 2048), im.size
            v = (np.asarray(im.convert('RGB')) / 255.0) ** 2.5 * meta['range'][grp]
            print(f'{kind}_{grp}: mean {v.mean():.3f} p99 {np.percentile(v, 99):.3f}')
            assert v.mean() > 0.002
        vol[grp] = field[i] ** 2.5 * meta['range'][grp]
    both = vol['base'] + vol['hall']
    if name == 'corridor':
        assert field.size == 36720
        zs = np.arange(-6.5, -0.99, 0.5)
        front = np.array([sample(both, meta['grid'], (0, 1.5, z))[4] @ LUM for z in zs])
        print('+Z at y=1.5 from z=-6.5 to -1:', front.round(2).tolist())
        if front.min() < 0.22 or front.max() > 0.7:
            print('frontal light outside 0.22-0.7')
            bad += 1
        under = sample(vol['hall'], meta['grid'], (0, 1.3, -2.2))
        assert under[2, 1] > under[3, 1]
        for z in range(-11, 2):
            assert (sample(vol['base'], meta['grid'], (0, 1.3, z)) > 0.001).any(), z
    else:
        zs = np.arange(np.ceil(meta['exit']), 0, 1.0)
        for k, label in ((5, '-Z'), (4, '+Z')):
            print(f'{label} at y=1.5 from z={zs[0]:.0f}:', [round(float(sample(both, meta['grid'], (0, 1.5, z))[k] @ LUM), 2) for z in zs])
        sky = meta['sky']
        assert set(sky) == {'file', 'yaw', 'intensity'} and sky['intensity'] > 0
        path = os.path.join(out, sky['file'])
        if path.endswith('.hdr'):
            head = open(path, 'rb').read(400)
            assert head.startswith(b'#?') and b'-Y 2048 +X 4096' in head, head
        else:
            assert Image.open(path).size == (4096, 2048)
        print('sky', sky, '%.1f MB' % (os.path.getsize(path) / 1e6), 'exit', meta['exit'])
        assert meta['floor']['min'][1] <= meta['exit'] < -5
    head = open(os.path.join(out, 'env.hdr'), 'rb').read(200)
    assert head.startswith(b'#?') and b'-Y 512 +X 1024' in head, head
    for k in ('floor', 'metal'):
        for m in ('diff', 'nor', 'arm'):
            s = Image.open(os.path.join(out, f'{k}_{m}.jpg')).size
            assert s == (2048, 2048) or (k == 'metal' and s == (1024, 1024)), s
    assert os.path.getsize(os.path.join(ROOT, 'docs', preview)) > 10000
    print(json.dumps(meta))
    return bad


def main():
    names = sys.argv[1:] or list(SETS)
    bad = sum(check(n) for n in names)
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
