import hashlib
import json
import os

import numpy as np
from PIL import Image
from scipy import ndimage as nd
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

import assets
from geo import Part, roty

TYPES = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
WIDTH = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
LOADED = {}
COUNT = [0]


def folder(asset):
    return os.path.join(assets.CACHE, 'models', asset)


def fetch(asset, size='1k'):
    d = folder(asset)
    info_path = os.path.join(d, 'info.json')
    if os.path.exists(info_path):
        return json.load(open(info_path))
    os.makedirs(d, exist_ok=True)
    info = json.loads(assets.get(f'https://api.polyhaven.com/info/{asset}'))
    files = json.loads(assets.get(f'https://api.polyhaven.com/files/{asset}'))
    root = files['gltf'][size]['gltf']
    todo = [('model.gltf', root)] + list(root['include'].items())
    alpha = {}
    for key, opts in files.items():
        if key.lower().endswith('alpha') and size in opts and 'jpg' in opts[size]:
            name = f'alpha_{key}.jpg'
            todo.append((name, opts[size]['jpg']))
            alpha[key.lower().replace('_alpha', '').replace('alpha', '')] = name
    for name, item in todo:
        if '..' in name or name.startswith('/'):
            raise ValueError(name)
        data = assets.get(item['url'])
        if hashlib.md5(data).hexdigest() != item['md5']:
            raise ValueError(f'checksum mismatch for {asset} {name}')
        path = os.path.join(d, name)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        open(path, 'wb').write(data)
    rec = dict(id=asset, name=info['name'], authors=list(info.get('authors', {})), size=size, kind='model', alpha=alpha,
               metres=[v / 1000 for v in info.get('dimensions', [])], url=f'https://polyhaven.com/a/{asset}', license='CC0')
    json.dump(rec, open(info_path, 'w'))
    return rec


def node_matrix(n):
    if 'matrix' in n:
        return np.array(n['matrix'], float).reshape(4, 4).T
    x, y, z, w = n.get('rotation', (0, 0, 0, 1))
    R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                  [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                  [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
    M = np.eye(4)
    M[:3, :3] = R * np.array(n.get('scale', (1, 1, 1)), float)
    M[:3, 3] = n.get('translation', (0, 0, 0))
    return M


def read(asset):
    if asset in LOADED:
        return LOADED[asset]
    rec = fetch(asset)
    d = folder(asset)
    g = json.load(open(os.path.join(d, 'model.gltf')))
    buf = open(os.path.join(d, g['buffers'][0]['uri']), 'rb').read()

    def acc(k):
        a = g['accessors'][k]
        v = g['bufferViews'][a['bufferView']]
        dt = np.dtype(TYPES[a['componentType']])
        c = WIDTH[a['type']]
        off = v.get('byteOffset', 0) + a.get('byteOffset', 0)
        return np.ndarray((a['count'], c), dt, buf, off, (v.get('byteStride', dt.itemsize * c), dt.itemsize)).copy()

    def image(t):
        return os.path.join(d, g['images'][g['textures'][t['index']]['source']]['uri']) if t else None

    mats = {}
    for m in g['materials']:
        pbr = m.get('pbrMetallicRoughness', {})
        name = m['name']
        alpha = None
        for key, file in rec['alpha'].items():
            if (key and key in name.lower()) or (not key and m.get('alphaMode') == 'MASK'):
                alpha = os.path.join(d, file)
        mats[name] = dict(diff=image(pbr.get('baseColorTexture')), arm=image(pbr.get('metallicRoughnessTexture')), nor=image(m.get('normalTexture')),
                          glass=m.get('alphaMode') == 'BLEND' or 'transmission' in json.dumps(m.get('extensions', {})), alpha=alpha)
    prims = []

    def walk(k, M):
        n = g['nodes'][k]
        M = M @ node_matrix(n)
        if 'mesh' in n:
            for pr in g['meshes'][n['mesh']]['primitives']:
                name = g['materials'][pr['material']]['name']
                if mats[name]['glass'] or not mats[name]['diff']:
                    continue
                A = M[:3, :3]
                p = acc(pr['attributes']['POSITION']).astype(float) @ A.T + M[:3, 3]
                nr = acc(pr['attributes']['NORMAL']).astype(float) @ np.linalg.inv(A)
                nr /= np.maximum(np.linalg.norm(nr, axis=1, keepdims=True), 1e-9)
                uv = acc(pr['attributes']['TEXCOORD_0']).astype(float)
                f = acc(pr['indices']).reshape(-1, 3).astype(np.int64)
                if np.linalg.det(A) < 0:
                    f = f[:, ::-1]
                prims.append(dict(node=n.get('name', ''), mat=name, p=p, n=nr, uv=uv, f=f))
        for c in n.get('children', []):
            walk(c, M)

    for r in g['scenes'][g.get('scene', 0)]['nodes']:
        walk(r, np.eye(4))
    LOADED[asset] = (rec, mats, prims)
    return LOADED[asset]


def merge(prims):
    out = {}
    for pr in prims:
        out.setdefault(pr['mat'], []).append(pr)
    res = {}
    for k, L in out.items():
        off, fs = 0, []
        for pr in L:
            fs.append(pr['f'] + off)
            off += len(pr['p'])
        res[k] = dict(p=np.concatenate([q['p'] for q in L]), n=np.concatenate([q['n'] for q in L]),
                      uv=np.concatenate([q['uv'] for q in L]), f=np.concatenate(fs))
    return res


def tri_area(t):
    e1, e2 = t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]
    if t.shape[2] == 2:
        return 0.5 * np.abs(e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0])
    return 0.5 * np.linalg.norm(np.cross(e1, e2), axis=1)


def uv_overlap(uv, f):
    if uv.min() < -0.01 or uv.max() > 1.01:
        return 1.0
    t = uv[f]
    rng = np.random.default_rng(0)
    area = tri_area(t)
    if area.sum() <= 0:
        return 1.0
    S, N = 64, 120000
    i = rng.choice(len(t), N, p=area / area.sum())
    r = rng.random((N, 2))
    s = np.sqrt(r[:, 0])
    w = np.stack([1 - s, s * (1 - r[:, 1]), s * r[:, 1]], 1)
    q = (t[i] * w[..., None]).sum(1)
    cell = np.clip((q * S).astype(int), 0, S - 1)
    hist = np.bincount(cell[:, 0] * S + cell[:, 1], minlength=S * S) / N * area.sum() * S * S
    return float((hist > 1.6).sum() / max((hist > 0.3).sum(), 1))


def weld(p):
    _, inv = np.unique(np.round(p * 5000).astype(np.int64), axis=0, return_inverse=True)
    return inv.ravel()


def components(f, nv):
    e = np.concatenate([f[:, [0, 1]], f[:, [1, 2]]])
    g = coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(nv, nv))
    return connected_components(g, directed=False)[1][f[:, 0]]


def open_faces(p, f):
    w = weld(p)
    F = w[f]
    E = np.sort(np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]), 1)
    key = E[:, 0] * (w.max() + 1) + E[:, 1]
    _, inv, cnt = np.unique(key, return_inverse=True, return_counts=True)
    edge = (cnt[inv.ravel()] == 1).reshape(3, -1).any(0)
    comp = components(F, w.max() + 1)
    share = np.bincount(comp, edge) / np.maximum(np.bincount(comp), 1)
    t = p[f]
    c = np.zeros((comp.max() + 1, 3))
    np.add.at(c, comp, t.mean(1))
    c /= np.maximum(np.bincount(comp), 1)[:, None]
    r = t - c[comp][:, None]
    vol = np.abs(np.bincount(comp, np.einsum('ij,ij->i', r[:, 0], np.cross(r[:, 1], r[:, 2])) / 6))
    area = np.bincount(comp, tri_area(t))
    thick = vol / np.maximum(area, 1e-9)
    return ((share > 0.05) & (thick < 0.004))[comp]


def face_normals(p, f):
    t = p[f]
    n = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


AXES = [(2, 1), (0, 2), (0, 1)]


def layout(rects, gap):
    order = np.argsort([-r[1] for r in rects])
    total = sum((r[0] + gap) * (r[1] + gap) for r in rects)
    width = max(max(r[0] for r in rects) + gap, np.sqrt(total) * 1.1)
    pos = np.zeros((len(rects), 2))
    x = y = row = 0.0
    for i in order:
        w, h = rects[i]
        if x > 0 and x + w > width:
            x, y, row = 0.0, y + row + gap, 0.0
        pos[i] = (x, y)
        x += w + gap
        row = max(row, h)
    return pos


def split(m, label, coords):
    key = m['f'] * (label.max() + 1) + label[:, None]
    uniq, inv = np.unique(key.ravel(), return_inverse=True)
    src = uniq // (label.max() + 1)
    l = np.zeros((len(uniq), 2))
    l[inv.ravel()] = coords.reshape(-1, 2)
    return dict(p=m['p'][src], n=m['n'][src], uv=m['uv'][src], f=inv.reshape(-1, 3), l=l)


def projected(m, islands):
    p, f = m['p'], m['f']
    n = face_normals(p, f)
    ax = np.abs(n).argmax(1)
    side = ax * 2 + (n[np.arange(len(n)), ax] < 0)
    t = p[f]
    flat = np.zeros((len(f), 3, 2))
    for a, (i, j) in enumerate(AXES):
        flat[ax == a] = t[ax == a][:, :, [i, j]]
    label = side.copy()
    if islands:
        w = weld(p)
        F = w[f]
        nv = w.max() + 1
        label = components(F * 6 + side[:, None], nv * 6)
        _, label = np.unique(label, return_inverse=True)
        label = label.ravel()
        area = np.bincount(label, tri_area(t))
        small = area[label] < max(0.004, area.sum() * 0.002)
        label = np.where(small, label.max() + 1 + side, label)
    _, label = np.unique(label, return_inverse=True)
    label = label.ravel()
    k = label.max() + 1
    lo = np.full((k, 2), np.inf)
    hi = np.full((k, 2), -np.inf)
    np.minimum.at(lo, label, flat.min(1))
    np.maximum.at(hi, label, flat.max(1))
    ext = np.maximum(hi - lo, 0.01)
    gap = max(0.03, 0.06 * np.sqrt(ext.prod(1).sum())) if islands else 0.08
    pos = layout(ext, min(gap, 0.08))
    return split(m, label, flat - lo[label][:, None] + pos[label][:, None])


def cut_leaves(m, alpha):
    a = np.asarray(Image.open(alpha).convert('L'), np.float32) / 255
    t = m['uv'][m['f']]
    ws = np.array([[1 / 3, 1 / 3, 1 / 3], [.6, .2, .2], [.2, .6, .2], [.2, .2, .6]])
    s = np.einsum('kj,tjc->tkc', ws, t)
    x = np.clip((s * [a.shape[1], a.shape[0]]).astype(int), 0, [a.shape[1] - 1, a.shape[0] - 1])
    cov = a[x[..., 1], x[..., 0]].mean(1)
    m = dict(m)
    m['f'] = m['f'][cov > 0.4]
    return m


def thin(m, keep, seed=1):
    w = weld(m['p'])
    _, comp = np.unique(components(w[m['f']], w.max() + 1), return_inverse=True)
    comp = comp.ravel()
    k = comp.max() + 1
    rng = np.random.default_rng(seed)
    alive = rng.random(k) < keep
    t = m['p'][m['f']]
    cen = np.zeros((k, 3))
    np.add.at(cen, comp, t.mean(1))
    cen /= np.bincount(comp, minlength=k)[:, None]
    vc = np.zeros(len(m['p']), int)
    vc[m['f'].ravel()] = np.repeat(comp, 3)
    grow = min(1.3, (1 / keep) ** 0.4)
    p = cen[vc] + (m['p'] - cen[vc]) * grow
    return dict(m, p=p, f=m['f'][alive[comp]])


def texture(asset, name, src, look, out):
    sig = json.dumps(look, sort_keys=True)
    key, i = name, 1
    while key in out and (out[key]['sig'] != sig or out[key]['model'] != asset):
        i += 1
        key = f'{name}_{i}'
    if key in out:
        return key
    d = assets.stamp(asset, key, look)
    paths = {k: os.path.join(d, f'{key}_{k}.jpg') for k in ('diff', 'nor', 'arm')}
    done = all(os.path.exists(v) for v in paths.values())
    paths['model'] = asset
    paths['sig'] = sig
    if done:
        out[key] = paths
        return key
    n = look.get('size', 1024)

    def img(path, fill):
        if not path:
            return np.ones((n, n, 3), np.float32) * np.array(fill, np.float32)
        im = Image.open(path).convert('RGB')
        if im.size != (n, n):
            im = im.resize((n, n), Image.LANCZOS)
        return np.asarray(im, np.float32) / 255

    col = assets.to_lin(img(src['diff'], (0.5, 0.5, 0.5)))
    nor = img(src['nor'], (0.5, 0.5, 1.0))
    arm = img(src['arm'], (1.0, 0.6, 0.0)).copy()
    if src['alpha']:
        a = np.asarray(Image.open(src['alpha']).convert('L').resize((n, n)), np.float32) / 255
        solid = nd.binary_erosion(a > 0.6, iterations=2)
        idx = nd.distance_transform_edt(~solid, return_distances=False, return_indices=True)
        col, nor, arm = col[idx[0], idx[1]], nor[idx[0], idx[1]], arm[idx[0], idx[1]]
    lum = col @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    col = lum[..., None] + (col - lum[..., None]) * look.get('sat', 1.0)
    col = col * np.array(look.get('tint', (1, 1, 1)), np.float32) * look.get('gain', 1.0)
    soft = look.get('soft', 0.0)
    if soft:
        col = nd.gaussian_filter(col, (soft, soft, 0))
    arm[..., 0] = 1 - (1 - arm[..., 0]) * look.get('ao', 0.6)
    arm[..., 1] = np.clip(np.maximum(arm[..., 1], look.get('rough', 0.3)), 0, 1)
    arm[..., 2] = arm[..., 2] * look.get('metal', 0.8)
    bump = look.get('bump', 1.0)
    nor = np.concatenate([0.5 + (nor[..., :2] - 0.5) * bump, nor[..., 2:]], -1)
    assets.save(assets.to_srgb(col), paths['diff'], 86)
    assets.save(nor, paths['nor'], 86)
    assets.save(arm, paths['arm'], 86)
    out[key] = paths
    return key


def select(asset, nodes=None, drop=()):
    rec, mats, prims = read(asset)
    keep = [pr for pr in prims if (nodes is None or any(pr['node'].endswith(s) or pr['node'].startswith(s) for s in nodes)) and not any(s in pr['node'] for s in drop)]
    return rec, mats, merge(keep)


def prop(w, asset, at, yaw=0.0, scale=1.0, nodes=None, drop=(), anchor='base', look=None, R=None, density=1.0, solid=True, keep=1.0):
    rec, mats, ms = select(asset, nodes, drop)
    if R is not None:
        ms = {k: dict(m, p=m['p'] @ R.T, n=m['n'] @ R.T) for k, m in ms.items()}
    P = np.concatenate([m['p'][np.unique(m['f'])] for m in ms.values()])
    lo, hi = P.min(0), P.max(0)
    c = (lo + hi) / 2
    if anchor == 'base':
        o = np.array([c[0], lo[1], c[2]])
    elif anchor == 'wall':
        o = np.array([c[0], c[1], lo[2]])
    elif anchor == 'back':
        o = np.array([c[0], lo[1], lo[2]])
    elif anchor == 'stem':
        low = P[P[:, 1] < lo[1] + 0.08]
        o = np.array([low[:, 0].mean(), lo[1], low[:, 2].mean()])
    else:
        o = np.zeros(3)
    M = roty(yaw) * scale
    at = np.asarray(at, float)
    if w.lane and at[2] < 0:
        xs = ((P - o) @ M.T)[:, 0] + at[0]
        if at[0] > 0 and xs.min() < w.lane:
            at = at + [w.lane - xs.min(), 0, 0]
        elif at[0] < 0 and xs.max() > -w.lane:
            at = at - [xs.max() + w.lane, 0, 0]
    COUNT[0] += 1
    look = look or {}
    allp = []
    for name, m in ms.items():
        src = mats[name]
        leaf = bool(src['alpha'])
        if src['alpha']:
            m = cut_leaves(m, src['alpha'])
            if keep < 1:
                m = thin(m, keep)
        m = dict(m, p=(m['p'] - o) @ M.T + at, n=m['n'] @ (M / scale).T)
        if leaf or uv_overlap(m['uv'], m['f']) > 0.03:
            m = projected(m, not leaf)
        else:
            t = m['uv'][m['f']]
            k = np.sqrt(tri_area(m['p'][m['f']]).sum() / max(tri_area(t).sum(), 1e-6))
            m['l'] = m['uv'] * k
        key = texture(asset, name, src, look, w.models)
        uv = np.stack([m['uv'][:, 0], 1 - m['uv'][:, 1]], 1)
        o_f = np.ones(len(m['f']), bool) if leaf else open_faces(m['p'], m['f'])
        groups = [(m['f'][~o_f], False), (m['f'][o_f], True)]
        for f, back in groups:
            if not len(f):
                continue
            used, inv = np.unique(f, return_inverse=True)
            part = Part(m['p'][used], m['n'][used], uv[used], m['l'][used], inv.reshape(-1, 3))
            part.chart = (COUNT[0], name)
            part.back = back
            w.add(key, part, density, world_uv=None)
            allp.append(part.p)
    allp = np.concatenate(allp)
    blo, bhi = allp.min(0), allp.max(0)
    if solid:
        inset = (bhi - blo) * 0.1
        w.solids.append((blo + inset * [1, 0, 1], bhi - inset * [1, 0, 1]))
    w.credits[asset] = rec
    return blo, bhi
