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
OUT = os.path.join(ROOT, 'public', 'bake')
AGENT = 'floodline-lift-bake/1.0'

SOURCES = {
    'worn_tile_floor': '2k',
    'metal_plate_02': '2k',
    'worn_plaster_wall': '2k',
    'decrepit_wallpaper': '2k',
    'painted_plaster_wall': '1k',
    'ceiling_interior': '1k',
    'wood_table_001': '1k',
    'blue_metal_plate': '1k',
    'green_metal_rust': '1k',
    'rusty_metal_02': '1k',
    'hessian_230': '1k',
}
MAPS = (('Diffuse', 'diff'), ('nor_gl', 'nor'), ('arm', 'arm'))

MATERIALS = {
    'wall_upper': dict(src='worn_plaster_wall', tile=(2.8, 2.8), size=2048, mean=(0.36, 0.34, 0.27), sat=0.5, stain='leak', rough=(0.55, 0.95), metal=0.0),
    'wall_lower': dict(src='decrepit_wallpaper', tile=(2.5, 2.5), size=2048, mean=(0.10, 0.16, 0.13), sat=0.25, stain='flood', rough=(0.35, 0.8), metal=0.0),
    'ceiling': dict(src='ceiling_interior', tile=(2.4, 2.4), size=1024, mean=(0.30, 0.29, 0.26), sat=0.4, stain='ring', rough=(0.7, 1.0), metal=0.0),
    'wood': dict(src='wood_table_001', tile=(1.5, 1.5), size=1024, mean=(0.17, 0.085, 0.045), sat=0.75, stain='grime', rough=(0.35, 0.75), metal=0.0),
    'trim': dict(src='painted_plaster_wall', tile=(1.2, 1.2), size=1024, mean=(0.075, 0.06, 0.05), sat=0.3, stain='grime', rough=(0.4, 0.8), metal=0.0),
    'cabin': dict(src='blue_metal_plate', tile=(1.25, 1.25), size=1024, mean=(0.27, 0.28, 0.28), sat=0.15, stain='brushed', rough=(0.38, 0.65), metal=0.4),
    'steel': dict(src='blue_metal_plate', tile=(0.8, 0.8), size=1024, mean=(0.36, 0.35, 0.33), sat=0.1, stain='brushed', rough=(0.25, 0.5), metal=0.7),
    'dark_steel': dict(src='metal_plate_02', tile=(1.0, 1.0), size=1024, mean=(0.09, 0.09, 0.09), sat=0.4, stain='grime', rough=(0.4, 0.75), metal=0.5),
    'pipe': dict(src='rusty_metal_02', tile=(1.0, 1.0), size=1024, mean=(0.20, 0.12, 0.08), sat=0.7, stain='grime', rough=(0.5, 0.9), metal=0.3),
    'enamel': dict(src='green_metal_rust', tile=(1.0, 1.0), size=1024, mean=(0.36, 0.34, 0.29), sat=0.15, stain='grime', rough=(0.35, 0.7), metal=0.1),
    'red_paint': dict(src='green_metal_rust', tile=(0.6, 0.6), size=1024, mean=(0.40, 0.03, 0.02), sat=0.0, stain='grime', rough=(0.25, 0.55), metal=0.1),
    'cardboard': dict(src='painted_plaster_wall', tile=(0.8, 0.8), size=1024, mean=(0.30, 0.20, 0.11), sat=0.2, stain='cardboard', rough=(0.75, 0.95), metal=0.0),
    'burlap': dict(src='hessian_230', tile=(0.27, 0.27), size=1024, mean=(0.26, 0.21, 0.14), sat=0.7, stain='grime', rough=(0.8, 1.0), metal=0.0),
}
FLOOR = 'worn_tile_floor'
FLOOR_TILE = 2.0
DOOR_METAL = 'metal_plate_02'


def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': AGENT})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read()
        except Exception:
            if attempt == 3:
                raise


def fetch_one(asset):
    folder = os.path.join(CACHE, 'src', asset)
    os.makedirs(folder, exist_ok=True)
    info_path = os.path.join(folder, 'info.json')
    if os.path.exists(info_path):
        return json.load(open(info_path))
    info = json.loads(get(f'https://api.polyhaven.com/info/{asset}'))
    files = json.loads(get(f'https://api.polyhaven.com/files/{asset}'))
    size = SOURCES[asset]
    for key, short in MAPS:
        options = files.get(key) or files.get({'Diffuse': 'diff', 'nor_gl': 'nor_gl', 'arm': 'arm'}[key])
        if options is None and key == 'Diffuse':
            options = files.get('diff') or next(v for k, v in files.items() if k.lower().startswith(('col', 'diff')))
        item = options[size]['jpg']
        data = get(item['url'])
        if hashlib.md5(data).hexdigest() != item['md5']:
            raise ValueError(f'checksum mismatch for {asset} {key}')
        open(os.path.join(folder, short + '.jpg'), 'wb').write(data)
    rec = dict(id=asset, name=info['name'], authors=list(info.get('authors', {})), size=size,
               metres=[d / 1000 for d in info.get('dimensions', [])], url=f'https://polyhaven.com/a/{asset}', license='CC0')
    json.dump(rec, open(info_path, 'w'))
    return rec


def load(asset, kind, size):
    im = Image.open(os.path.join(CACHE, 'src', asset, kind + '.jpg')).convert('RGB')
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
    Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).save(path, quality=q, subsampling=0 if 'nor' in path or 'arm' in path else 2)


def make(name):
    d = MATERIALS[name]
    folder = os.path.join(CACHE, 'tex')
    os.makedirs(folder, exist_ok=True)
    paths = {k: os.path.join(folder, f'{name}_{k}.jpg') for k in ('diff', 'nor', 'arm')}
    n = d['size']
    seed = sum(map(ord, name))
    col = to_lin(load(d['src'], 'diff', n))
    nor = load(d['src'], 'nor', n)
    arm = load(d['src'], 'arm', n)
    lum = col @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    col = lum[..., None] + (col - lum[..., None]) * d['sat']
    col = col / np.maximum(col.reshape(-1, 3).mean(0), 1e-4) * np.array(d['mean'], np.float32)
    r = arm[..., 1]
    lo, hi = np.percentile(r, [2, 98])
    rough = d['rough'][0] + (d['rough'][1] - d['rough'][0]) * np.clip((r - lo) / max(hi - lo, 1e-3), 0, 1)
    metal = np.full_like(rough, d['metal'])
    height = (1 - (np.arange(n) + 0.5) / n)[:, None] * d['tile'][1]
    brown = np.array([0.55, 0.45, 0.30], np.float32)
    kind = d['stain']
    big = noise(n, 3, seed)
    if kind == 'leak':
        streak = noise(n, 4, seed + 1, stretch=(0.5, 8))
        reach = 2.8 - (0.25 + 1.3 * smooth(0.35, 0.8, big)) * (0.6 + 0.6 * streak)
        edge = height - reach
        wet = smooth(-0.02, 0.05, edge)
        rim = np.exp(-(edge / 0.025) ** 2)
        col = col * (1 - wet[..., None] * 0.45 * (1 - brown * 0.6)) * (1 - 0.35 * rim[..., None])
        col = col * (0.8 + 0.35 * noise(n, 2, seed + 2))[..., None]
        rough = rough - 0.2 * wet
    elif kind == 'flood':
        line = 0.62 + 0.12 * (noise(n, 4, seed + 1) - 0.5) + 0.03 * (noise(n, 24, seed + 3) - 0.5)
        edge = line - height
        wet = smooth(-0.01, 0.03, edge)
        rim = np.exp(-(edge / 0.018) ** 2) + 0.6 * np.exp(-((edge - 0.17 - 0.05 * big) / 0.015) ** 2)
        damp = smooth(0.45, 0.0, height)
        col = col * (1 - wet[..., None] * (1 - np.array([0.62, 0.55, 0.42], np.float32))) * (1 - 0.4 * np.clip(rim, 0, 1))[..., None]
        col = col * (1 - 0.35 * damp)[..., None] * (0.8 + 0.4 * big)[..., None]
        rough = rough * (1 - 0.45 * damp)
    elif kind == 'ring':
        f = noise(n, 2, seed + 1, octaves=5)
        wet = smooth(0.55, 0.58, f)
        rim = np.exp(-((f - 0.56) / 0.012) ** 2) + 0.5 * np.exp(-((f - 0.66) / 0.01) ** 2)
        col = col * (1 - wet[..., None] * (1 - np.array([0.72, 0.62, 0.45], np.float32))) * (1 - 0.3 * np.clip(rim, 0, 1))[..., None]
    elif kind == 'brushed':
        rng = np.random.default_rng(seed)
        s = nd.gaussian_filter(rng.random((n, n)).astype(np.float32), (60, 0.8), mode='wrap')
        s = (s - s.mean()) / s.std()
        grime = smooth(0.45, 0.85, big)
        col = col * (1 + 0.07 * s)[..., None] * (1 - 0.3 * grime)[..., None]
        rough = np.clip(rough + 0.04 * s + 0.15 * grime, 0.1, 1)
        metal = metal * (1 - 0.6 * grime)
    elif kind == 'cardboard':
        x = np.arange(n)[None, :] / n
        ribs = np.sin(x * 2 * np.pi * 90) * np.ones((n, 1))
        tape = (np.abs(x - 0.5) < 0.05) * np.ones((n, 1))
        col = col * (1 + 0.04 * ribs)[..., None] * (0.75 + 0.4 * big)[..., None]
        col = np.where(tape[..., None] > 0, col * np.array([1.25, 1.2, 1.1]), col)
        rough = np.where(tape > 0, 0.35, rough)
        nor = nor.copy()
        nor[..., 0] = np.clip(nor[..., 0] + 0.05 * np.cos(x * 2 * np.pi * 90), 0, 1)
    else:
        grime = smooth(0.4, 0.9, big)
        col = col * (1 - 0.35 * grime)[..., None]
        rough = np.clip(rough + 0.1 * grime, 0, 1)
        metal = metal * (1 - 0.5 * grime)
    save(to_srgb(col), paths['diff'])
    save(nor, paths['nor'], 90)
    save(np.stack([arm[..., 0], rough, metal], -1), paths['arm'])
    return name, paths


GLOW = {'window': (0.0, 0.0, 0.75, 1.0), 'warm': (0.80, 0.10, 0.95, 0.40), 'red': (0.80, 0.60, 0.95, 0.90)}


def glow_textures():
    folder = os.path.join(CACHE, 'tex')
    n = 1024
    img = np.zeros((n, n, 3), np.float32)
    w = 768
    y, x = np.mgrid[0:n, 0:w].astype(np.float32)
    u, v = x / w, y / n
    frost = noise(n, 6, 11)[:, :w]
    fine = noise(n, 64, 12, octaves=2)[:, :w]
    core = np.exp(-(((u - 0.55) / 0.6) ** 2 + ((v - 0.4) / 0.7) ** 2))
    val = 0.45 + 0.55 * core
    val *= 0.82 + 0.25 * frost + 0.08 * fine
    a = np.abs(((x + y) / 40) % 1 - 0.5)
    b = np.abs(((x - y) / 40) % 1 - 0.5)
    wire = 1 - 0.45 * smooth(0.44, 0.49, np.maximum(a, b))
    dirt = 1 - 0.45 * smooth(0.72, 1.0, v + 0.1 * frost)
    img[:, :w] = (val * wire * dirt)[..., None] * np.array([0.36, 0.55, 0.85], np.float32)
    img[:512, w:] = (1.0, 0.62, 0.32)
    img[512:, w:] = (1.0, 0.08, 0.03)
    base = os.path.join(folder, 'lamp_base.jpg')
    save(to_srgb(img), base, 92)
    hall = os.path.join(folder, 'lamp_hall.jpg')
    t = np.linspace(0, 1, 256)[None, :, None] * np.ones((256, 1, 1))
    ends = 0.55 + 0.45 * smooth(0, 0.08, np.minimum(t, 1 - t))
    save(to_srgb(ends * np.array([0.78, 1.0, 0.86])), hall, 92)
    return {'lamp_base': base, 'lamp_hall': hall}


def prepare():
    os.makedirs(OUT, exist_ok=True)
    with ThreadPoolExecutor(8) as pool:
        credits = list(pool.map(fetch_one, SOURCES))
        tex = dict(pool.map(make, MATERIALS))
    for k in ('diff', 'nor', 'arm'):
        shutil.copyfile(os.path.join(CACHE, 'src', FLOOR, k + '.jpg'), os.path.join(OUT, f'floor_{k}.jpg'))
        shutil.copyfile(os.path.join(CACHE, 'src', DOOR_METAL, k + '.jpg'), os.path.join(OUT, f'metal_{k}.jpg'))
        tex.setdefault('floor', {})[k] = os.path.join(CACHE, 'src', FLOOR, k + '.jpg')
    return tex, glow_textures(), credits


if __name__ == '__main__':
    print(json.dumps(prepare()[2], indent=1))
