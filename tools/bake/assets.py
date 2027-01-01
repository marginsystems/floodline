import hashlib
import json
import os
import shutil
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image
from scipy import ndimage as nd

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
CACHE = os.environ.get('BAKE_CACHE', '/tmp/floodline-cache')
AGENT = 'floodline-lift-bake/1.0'
LUM = np.array([0.2126, 0.7152, 0.0722], np.float32)

MAPS = (('Diffuse', 'diff'), ('nor_gl', 'nor'), ('arm', 'arm'))
DOOR_METAL = 'metal_plate_02'


def M(src, tile, mean, sat=0.5, stain='grime', rough=(0.5, 0.85), metal=0.0, size=1024, **kw):
    return dict(src=src, tile=(tile, tile) if np.isscalar(tile) else tile, size=size, mean=mean, sat=sat, stain=stain, rough=rough, metal=metal, **kw)


SHARED = {
    'cabin': M('walnut_veneer', 1.8, (0.11, 0.085, 0.068), 0.5, 'calm', (0.5, 0.62), 0.0, contrast=0.45, soft=2.0, bump=0.25, ao=0.3),
    'steel': M('blue_metal_plate', 1.2, (0.36, 0.24, 0.13), 0.0, 'brushed', (0.4, 0.52), 0.35, contrast=0.2, soft=3.0, bump=0.2, ao=0.3),
    'dark_steel': M('metal_plate_02', 1.5, (0.06, 0.055, 0.05), 0.3, 'calm', (0.5, 0.65), 0.3, contrast=0.3, soft=3.0, bump=0.3, ao=0.3),
}

SETS = {
    'corridor': dict(floor='worn_tile_floor', tile=2.0, materials={
        'wall_upper': M('worn_plaster_wall', 2.8, (0.36, 0.335, 0.28), 0.35, 'leak', (0.65, 0.9), size=2048, contrast=0.7, soft=1.5, bump=0.6, ao=0.5),
        'wall_lower': M('decrepit_wallpaper', 2.5, (0.07, 0.10, 0.09), 0.2, 'flood', (0.5, 0.8), size=2048, contrast=0.5, soft=1.5, bump=0.5, ao=0.5),
        'ceiling': M('plastered_wall_03', 3.0, (0.30, 0.29, 0.26), 0.3, 'ring', (0.8, 0.95), contrast=0.5, soft=1.5, bump=0.4, ao=0.4),
        'pilaster': M('plastered_wall_03', 2.5, (0.30, 0.285, 0.25), 0.3, 'grime', (0.6, 0.85), contrast=0.5, soft=1.5, bump=0.4, ao=0.4),
        'wood': M('wood_table_001', 1.5, (0.12, 0.07, 0.045), 0.5, 'grime', (0.45, 0.7), contrast=0.6, soft=1.0, bump=0.6, ao=0.5),
        'trim': M('painted_plaster_wall', 1.5, (0.085, 0.065, 0.05), 0.3, 'grime', (0.5, 0.75), contrast=0.5, soft=1.5, bump=0.4, ao=0.4),
        'burlap': M('hessian_230', 0.4, (0.24, 0.20, 0.14), 0.6, 'grime', (0.85, 1.0), contrast=0.45, soft=2.5, bump=0.4, ao=0.5),
    }),
    'lobby': dict(floor='marble_01', tile=2.4, floor_look=dict(gain=0.62, contrast=0.8, sat=0.6), materials={
        'plaster': M('plastered_wall_04', 3.2, (0.40, 0.39, 0.36), 0.3, 'calm', (0.7, 0.9), size=2048, contrast=0.9, soft=1.0, bump=0.5, ao=0.4),
        'stone': M('plastered_wall_03', 3.0, (0.46, 0.43, 0.38), 0.3, 'calm', (0.4, 0.6), size=2048, contrast=0.8, soft=1.5, bump=0.4, ao=0.4),
        'marble': M('marble_01', 2.4, (0.42, 0.40, 0.37), 0.4, 'calm', (0.3, 0.45), contrast=0.9, soft=1.0, bump=0.5, ao=0.5),
        'panel': M('walnut_veneer', 1.8, (0.13, 0.07, 0.04), 0.7, 'calm', (0.4, 0.6), size=2048, contrast=0.7, soft=1.0, bump=0.5, ao=0.4),
        'ceiling': M('plastered_wall_04', 3.2, (0.46, 0.45, 0.42), 0.3, 'calm', (0.8, 0.95), contrast=0.6, soft=1.5, bump=0.3, ao=0.3),
        'brass': M('blue_metal_plate', 1.0, (0.42, 0.30, 0.15), 0.0, 'brushed', (0.38, 0.5), 0.6, contrast=0.2, soft=3.0, bump=0.2, ao=0.3),
        'iron': M('green_metal_rust', 1.2, (0.045, 0.05, 0.05), 0.2, 'calm', (0.4, 0.55), 0.4, contrast=0.4, soft=2.0, bump=0.3, ao=0.4),
        'slate': M('granite_tile', 2.3, (0.09, 0.09, 0.09), 0.3, 'calm', (0.4, 0.55), contrast=0.6, soft=2.0, bump=0.4, ao=0.5),
        'soil': M('plastered_wall_03', 1.0, (0.05, 0.035, 0.025), 0.5, 'grime', (0.9, 1.0), contrast=1.0, soft=1.0),
    }),
}


def materials(name):
    return {**SHARED, **SETS[name]['materials']}


def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': AGENT})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read()
        except Exception:
            if attempt == 3:
                raise


def src_dir(asset, size):
    return os.path.join(CACHE, 'src', f'{asset}_{size}')


def fetch_one(job):
    asset, size = job
    folder = src_dir(asset, size)
    os.makedirs(folder, exist_ok=True)
    info_path = os.path.join(folder, 'info.json')
    if os.path.exists(info_path):
        return json.load(open(info_path))
    info = json.loads(get(f'https://api.polyhaven.com/info/{asset}'))
    files = json.loads(get(f'https://api.polyhaven.com/files/{asset}'))
    for key, short in MAPS:
        options = files.get(key) or files.get({'Diffuse': 'diff', 'nor_gl': 'nor_gl', 'arm': 'arm'}[key])
        if options is None and key == 'Diffuse':
            options = files.get('diff') or next(v for k, v in files.items() if k.lower().startswith(('col', 'diff')))
        item = options[size]['jpg']
        data = get(item['url'])
        if hashlib.md5(data).hexdigest() != item['md5']:
            raise ValueError(f'checksum mismatch for {asset} {key}')
        open(os.path.join(folder, short + '.jpg'), 'wb').write(data)
    rec = dict(id=asset, name=info['name'], authors=list(info.get('authors', {})), size=size, kind='texture',
               metres=[d / 1000 for d in info.get('dimensions', [])], url=f'https://polyhaven.com/a/{asset}', license='CC0')
    json.dump(rec, open(info_path, 'w'))
    return rec


def tier(d):
    return '2k' if d['size'] > 1024 else '1k'


def load(path, size):
    im = Image.open(path).convert('RGB')
    if im.size != (size, size):
        im = im.resize((size, size), Image.LANCZOS)
    return np.asarray(im, np.float32) / 255


def to_lin(a):
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)


def to_srgb(a):
    a = np.clip(a, 0, 1)
    return np.where(a <= 0.0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - 0.055)


def noise(size, cells, seed, stretch=(1, 1), octaves=4):
    rng = np.random.default_rng(seed)
    out = np.zeros((size, size), np.float32)
    amp, total = 1.0, 0.0
    for o in range(octaves):
        cy, cx = max(2, int(cells * stretch[0]) << o), max(2, int(cells * stretch[1]) << o)
        g = rng.random((cy, cx)).astype(np.float32)
        g = np.pad(g, 3, mode='wrap')
        z = nd.zoom(g, (size / cy, size / cx), order=3, mode='grid-wrap', grid_mode=True)
        oy, ox = int(round(3 * size / cy)), int(round(3 * size / cx))
        out += z[oy:oy + size, ox:ox + size] * amp
        total += amp
        amp *= 0.5
    out /= total
    return (out - out.min()) / max(out.max() - out.min(), 1e-6)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def save(a, path, q=88):
    base = os.path.basename(path)
    tmp = f'{path}.{os.getpid()}.tmp'
    Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).save(tmp, 'JPEG', quality=q, subsampling=0 if 'nor' in base or 'arm' in base else 2)
    os.replace(tmp, path)


def stamp(*parts):
    h = hashlib.md5(open(__file__, 'rb').read() + open(os.path.join(HERE, 'models.py'), 'rb').read())
    h.update(json.dumps(parts, sort_keys=True, default=str).encode())
    d = os.path.join(CACHE, 'tex', h.hexdigest()[:12])
    os.makedirs(d, exist_ok=True)
    return d


def blur(a, s):
    if s <= 0:
        return a
    return nd.gaussian_filter(a, (s, s, 0) if a.ndim == 3 else s, mode='wrap')


def make(job):
    which, name, d = job
    folder = stamp(name, d)
    paths = {k: os.path.join(folder, f'{name}_{k}.jpg') for k in ('diff', 'nor', 'arm')}
    if all(os.path.exists(v) for v in paths.values()):
        return name, paths
    n = d['size']
    k = n / 1024
    seed = sum(map(ord, name))
    src = src_dir(d['src'], tier(d))
    soft = d.get('soft', 0) * k
    col = blur(to_lin(load(os.path.join(src, 'diff.jpg'), n)), soft)
    nor = blur(load(os.path.join(src, 'nor.jpg'), n), soft)
    arm = blur(load(os.path.join(src, 'arm.jpg'), n), soft)
    lum = col @ LUM
    col = lum[..., None] + (col - lum[..., None]) * d['sat']
    col = col / np.maximum(col.reshape(-1, 3).mean(0), 1e-4)
    col = np.clip(1 + (col - 1) * d.get('contrast', 1.0), 0.2, 3) * np.array(d['mean'], np.float32)
    r = arm[..., 1]
    lo, hi = np.percentile(r, [2, 98])
    rough = d['rough'][0] + (d['rough'][1] - d['rough'][0]) * np.clip((r - lo) / max(hi - lo, 1e-3), 0, 1)
    metal = np.full_like(rough, d['metal'])
    height = (1 - (np.arange(n) + 0.5) / n)[:, None] * d['tile'][1]
    brown = np.array([0.55, 0.45, 0.30], np.float32)
    kind = d['stain']
    big = noise(n, 3, seed)
    if kind == 'leak':
        streak = noise(n, 4, seed + 1, stretch=(0.5, 6), octaves=3)
        reach = 2.8 - (0.25 + 1.1 * smooth(0.35, 0.8, big)) * (0.7 + 0.5 * streak)
        edge = height - reach
        wet = smooth(-0.08, 0.15, edge)
        rim = np.exp(-(edge / 0.05) ** 2)
        col = col * (1 - wet[..., None] * 0.45 * (1 - brown * 0.6)) * (1 - 0.22 * rim[..., None])
        col = col * (0.88 + 0.22 * noise(n, 2, seed + 2))[..., None]
        rough = rough - 0.15 * wet
    elif kind == 'flood':
        line = 0.62 + 0.12 * (noise(n, 4, seed + 1, octaves=3) - 0.5)
        edge = line - height
        wet = smooth(-0.03, 0.06, edge)
        rim = np.exp(-(edge / 0.035) ** 2) + 0.5 * np.exp(-((edge - 0.17 - 0.05 * big) / 0.03) ** 2)
        damp = smooth(0.45, 0.0, height)
        col = col * (1 - wet[..., None] * (1 - np.array([0.68, 0.6, 0.48], np.float32))) * (1 - 0.25 * np.clip(rim, 0, 1))[..., None]
        col = col * (1 - 0.3 * damp)[..., None] * (0.88 + 0.24 * big)[..., None]
        rough = rough * (1 - 0.35 * damp)
    elif kind == 'ring':
        f = noise(n, 2, seed + 1, octaves=3)
        wet = smooth(0.55, 0.65, f)
        rim = np.exp(-((f - 0.58) / 0.03) ** 2)
        col = col * (1 - wet[..., None] * (1 - np.array([0.8, 0.72, 0.6], np.float32))) * (1 - 0.15 * rim)[..., None]
    elif kind == 'brushed':
        rng = np.random.default_rng(seed)
        s = nd.gaussian_filter(rng.random((n, n)).astype(np.float32), (80 * k, 3 * k), mode='wrap')
        s = (s - s.mean()) / s.std()
        col = col * (1 + 0.025 * s)[..., None] * (0.95 + 0.1 * big)[..., None]
        rough = np.clip(rough + 0.02 * s, 0.1, 1)
    elif kind == 'calm':
        col = col * (0.94 + 0.12 * big)[..., None]
    else:
        grime = smooth(0.4, 0.9, big)
        col = col * (1 - 0.25 * grime)[..., None]
        rough = np.clip(rough + 0.08 * grime, 0, 1)
        metal = metal * (1 - 0.4 * grime)
    bump = d.get('bump', 1.0)
    v = nor * 2 - 1
    v[..., :2] *= bump
    v /= np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-6)
    ao = 1 - (1 - arm[..., 0]) * d.get('ao', 1.0)
    save(to_srgb(col), paths['diff'])
    save(v * 0.5 + 0.5, paths['nor'], 88)
    save(np.stack([ao, rough, metal], -1), paths['arm'], 86)
    return name, paths


GLOW = {'window': (0.02, 0.02, 0.73, 0.98), 'warm': (0.80, 0.10, 0.95, 0.40), 'red': (0.80, 0.60, 0.95, 0.90)}
HALL_GLOW = {'full': (0.02, 0.05, 0.98, 0.30), 'mid': (0.02, 0.40, 0.98, 0.60), 'low': (0.02, 0.70, 0.98, 0.95)}
GLOW_LOOK = {
    'corridor': dict(hall=(1.0, 0.80, 0.58), warm=(1.0, 0.62, 0.32), red=(1.0, 0.10, 0.04)),
    'lobby': dict(hall=(1.0, 0.74, 0.46), warm=(1.0, 0.62, 0.32), red=(1.0, 0.10, 0.04)),
}


def glow_textures(which):
    look = GLOW_LOOK[which]
    folder = os.path.join(CACHE, 'tex', which)
    os.makedirs(folder, exist_ok=True)
    n = 512
    img = np.zeros((n, n, 3), np.float32)
    w = 384
    y, x = np.mgrid[0:n, 0:w].astype(np.float32)
    u, v = x / w, y / n
    frost = noise(n, 3, 11, octaves=3)[:, :w]
    core = np.exp(-(((u - 0.5) / 0.55) ** 2 + ((v - 0.5) / 0.6) ** 2))
    val = (0.55 + 0.45 * core) * (0.9 + 0.15 * frost)
    dirt = 1 - 0.3 * smooth(0.8, 1.0, v + 0.06 * frost)
    img[:, :w] = (val * dirt)[..., None] * np.array([0.36, 0.56, 0.95], np.float32)
    for i, key in enumerate(('warm', 'red')):
        img[i * 256:(i + 1) * 256, w:] = look[key]
    base = os.path.join(folder, 'lamp_base.jpg')
    save(to_srgb(img), base, 92)
    hall = os.path.join(folder, 'lamp_hall.jpg')
    t = np.linspace(0, 1, 256)[None, :] * np.ones((256, 1))
    ends = 0.7 + 0.3 * smooth(0, 0.12, np.minimum(t, 1 - t))
    rows = np.ones(256)
    rows[90:166] = 0.45
    rows[166:] = 0.12
    save(to_srgb((ends * rows[:, None])[..., None] * np.array(look['hall'])), hall, 92)
    return {'lamp_base': base, 'lamp_hall': hall}


def floor_files(which, out):
    s = SETS[which]
    src = src_dir(s['floor'], '2k')
    look = s.get('floor_look')
    res = {}
    for k in ('diff', 'nor', 'arm'):
        dst = os.path.join(out, f'floor_{k}.jpg')
        a = os.path.join(src, k + '.jpg')
        if look and k == 'diff':
            col = to_lin(load(a, 2048))
            lum = col @ LUM
            col = lum[..., None] + (col - lum[..., None]) * look['sat']
            mean = col.reshape(-1, 3).mean(0)
            col = (mean + (col - mean) * look['contrast']) * look['gain']
            save(to_srgb(col), dst, 90)
        elif look:
            save(load(a, 2048), dst, 90)
        else:
            shutil.copyfile(a, dst)
        res[k] = dst
        shutil.copyfile(os.path.join(src_dir(DOOR_METAL, '2k'), k + '.jpg'), os.path.join(out, f'metal_{k}.jpg'))
    return res


def prepare(which, out, used=None):
    os.makedirs(out, exist_ok=True)
    mats = {k: v for k, v in materials(which).items() if used is None or k in used}
    jobs = sorted({(SETS[which]['floor'], '2k'), (DOOR_METAL, '2k')} | {(d['src'], tier(d)) for d in mats.values()})
    with ThreadPoolExecutor(8) as pool:
        credits = list(pool.map(fetch_one, jobs))
        tex = dict(pool.map(make, [(which, k, d) for k, d in mats.items()]))
    tex['floor'] = floor_files(which, out)
    return tex, glow_textures(which), credits
