import hashlib
import json
import math
import os
import re
import shutil

import numpy as np
from PIL import Image

import assets

LIMIT = 25e6
LUM = np.array([0.2126, 0.7152, 0.0722], np.float32)


def fetch(asset):
    d = os.path.join(assets.CACHE, 'sky', asset)
    os.makedirs(d, exist_ok=True)
    path, info_path = os.path.join(d, 'sky_4k.hdr'), os.path.join(d, 'info.json')
    if os.path.exists(info_path):
        return path, json.load(open(info_path))
    info = json.loads(assets.get(f'https://api.polyhaven.com/info/{asset}'))
    item = json.loads(assets.get(f'https://api.polyhaven.com/files/{asset}'))['hdri']['4k']['hdr']
    data = assets.get(item['url'])
    if len(data) != item['size'] or hashlib.md5(data).hexdigest() != item['md5']:
        raise ValueError(f'checksum mismatch for {asset}')
    m = re.search(rb'(?m)^-Y\s+(\d+)\s+\+X\s+(\d+)\s*$', data[:4096])
    if not data.startswith(b'#?') or not m or (int(m[2]), int(m[1])) != (4096, 2048):
        raise ValueError(f'{asset} is not a 4096x2048 Radiance file')
    open(path, 'wb').write(data)
    rec = dict(id=asset, name=info['name'], authors=list(info.get('authors', {})), size='4k', kind='sky', bytes=len(data),
               sha256=hashlib.sha256(data).hexdigest(), url=f'https://polyhaven.com/a/{asset}', license='CC0')
    json.dump(rec, open(info_path, 'w'))
    return path, rec


def yaw_for(u, heading=-math.pi / 2):
    yaw = (u - 0.5) * 2 * math.pi - heading
    return round(math.atan2(math.sin(yaw), math.cos(yaw)), 4)


def u_of(direction, yaw):
    x, _, z = direction
    return ((math.atan2(z, x) + yaw) / (2 * math.pi) + 0.5) % 1.0


def direction_of(u, v, yaw):
    phi = (u - 0.5) * 2 * math.pi - yaw
    el = (0.5 - v) * math.pi
    return np.array([math.cos(el) * math.cos(phi), math.sin(el), math.cos(el) * math.sin(phi)])


def window(img, u, half=12, low=-2, high=10):
    h, w = img.shape[:2]
    cols = (np.arange(int((u - half / 360) * w), int((u + half / 360) * w))) % w
    r0, r1 = int((0.5 - high / 180) * h), int((0.5 - low / 180) * h)
    return img[r0:r1][:, cols]


def brightest(img):
    h, w = img.shape[:2]
    small = img[:h // 2].reshape(h // 32, 16, w // 16, 16, 3).mean((1, 3))
    lum = small @ LUM
    r, c = np.unravel_index(np.argmax(lum), lum.shape)
    return (c + 0.5) / lum.shape[1], (r + 0.5) / (2 * lum.shape[0]), small[r, c]


def ship(path, img, intensity, u, out):
    if os.path.getsize(path) < LIMIT:
        dst = os.path.join(out, 'sky.hdr')
        shutil.copyfile(path, dst)
        return dst, round(float(intensity), 4)
    seen = window(img, u, 60, -10, 40) * intensity
    scale = float(np.percentile(seen.max(-1), 99.5)) * 1.15
    x = img * (intensity / scale)
    m = x.max(-1, keepdims=True)
    knee = 0.75
    over = np.maximum(m - knee, 0)
    comp = np.where(m > knee, knee + (1 - knee) * (1 - np.exp(-over / (1 - knee))), m)
    x = x * comp / np.maximum(m, 1e-6)
    dst = os.path.join(out, 'sky.jpg')
    Image.fromarray((assets.to_srgb(x) * 255 + 0.5).astype(np.uint8)).save(dst, quality=93, subsampling=0)
    return dst, round(scale, 4)
