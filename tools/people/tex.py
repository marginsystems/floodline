import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage


def load(path, size=1024, mode='RGB'):
    im = Image.open(path).convert(mode)
    if im.size != (size, size):
        im = im.resize((size, size), Image.LANCZOS)
    return np.asarray(im).astype(np.float32) / 255


def resize(a, size):
    if a.shape[0] == size:
        return a
    if a.ndim == 2:
        return np.asarray(Image.fromarray(a.astype(np.float32)).resize((size, size), Image.BILINEAR))
    return np.stack([resize(a[..., i], size) for i in range(a.shape[2])], -1)


def lum(c):
    return c[..., :3] @ np.array([0.2126, 0.7152, 0.0722], np.float32)


def sat(c, k):
    l = lum(c)[..., None]
    return l + (c - l) * k


def sstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def noise(shape, scale, seed=0, octaves=4, aniso=(1, 1)):
    rng = np.random.default_rng(seed)
    h, w = shape[:2]
    out = np.zeros((h, w), np.float32)
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        gh = max(2, int(h / (scale * aniso[0]) * 2 ** o))
        gw = max(2, int(w / (scale * aniso[1]) * 2 ** o))
        g = rng.random((gh + 1, gw + 1)).astype(np.float32)
        z = ndimage.zoom(g, (h / (gh + 1) * 1.0001, w / (gw + 1) * 1.0001), order=3)[:h, :w]
        out += z * amp
        tot += amp
        amp *= 0.5
    out /= tot
    return (out - out.mean()) / (out.std() + 1e-6)


def noise3(p, scale, seed=0, octaves=3):
    rng = np.random.default_rng(seed)
    out = np.zeros(p.shape[:-1], np.float32)
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        g = rng.random((32, 32, 32)).astype(np.float32)
        q = (p / (scale / 2 ** o)).reshape(-1, 3).T + rng.random((3, 1)) * 32
        out += ndimage.map_coordinates(g, q, order=1, mode='grid-wrap').reshape(out.shape) * amp
        tot += amp
        amp *= 0.5
    out /= tot
    return (out - out.mean()) / (out.std() + 1e-6)


def height_to_normal(h, strength=1.0):
    dy, dx = np.gradient(h.astype(np.float32))
    n = np.stack([-dx * strength, dy * strength, np.ones_like(h)], -1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True)


def unpack(n):
    v = n * 2 - 1
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-6)


def pack(v):
    v = v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-6)
    return v * 0.5 + 0.5


def add_normal(base, h, strength):
    d = height_to_normal(h, strength)
    v = base.copy()
    v[..., :2] += d[..., :2]
    return v / np.linalg.norm(v, axis=-1, keepdims=True)


def is_directx(n):
    v = unpack(n)
    r, g = v[..., 0], v[..., 1]
    dr_dy = np.gradient(r, axis=0)
    dg_dx = np.gradient(g, axis=1)
    return float((dr_dy * dg_dx).mean()) > 0


def orm(rough, metal=0.0, ao=1.0):
    rough = np.asarray(rough, np.float32)
    return np.stack([np.broadcast_to(ao, rough.shape), rough, np.broadcast_to(metal, rough.shape)], -1).astype(np.float32)


def raster(uv, attrs, size):
    C = attrs.shape[-1]
    out = np.zeros((size, size, C), np.float32)
    mask = np.zeros((size, size), bool)
    px = np.stack([uv[..., 0] * size - 0.5, (1 - uv[..., 1]) * size - 0.5], -1)
    for t in range(len(px)):
        a, b, c = px[t]
        x0, y0 = np.maximum(np.floor(px[t].min(0)).astype(int), 0)
        x1, y1 = np.minimum(np.ceil(px[t].max(0)).astype(int), size - 1)
        if x1 < x0 or y1 < y0:
            continue
        den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(den) < 1e-9:
            continue
        ys, xs = np.mgrid[y0:y1 + 1, x0:x1 + 1]
        w0 = ((b[1] - c[1]) * (xs - c[0]) + (c[0] - b[0]) * (ys - c[1])) / den
        w1 = ((c[1] - a[1]) * (xs - c[0]) + (a[0] - c[0]) * (ys - c[1])) / den
        w2 = 1 - w0 - w1
        inside = (w0 >= -0.02) & (w1 >= -0.02) & (w2 >= -0.02)
        if not inside.any():
            continue
        val = w0[inside, None] * attrs[t, 0] + w1[inside, None] * attrs[t, 1] + w2[inside, None] * attrs[t, 2]
        out[ys[inside], xs[inside]] = val
        mask[ys[inside], xs[inside]] = True
    return out, mask


def pad(img, mask):
    if mask.all() or not mask.any():
        return img
    idx = ndimage.distance_transform_edt(~mask, return_distances=False, return_indices=True)
    return img[idx[0], idx[1]]


def veins(shape, seeds, seed, length=120, width=2.2, count=1, wander=0.35, branch=0.06):
    rng = np.random.default_rng(seed)
    S = 2
    im = Image.new('L', (shape[1] * S, shape[0] * S), 0)
    d = ImageDraw.Draw(im)

    def grow(x, y, ang, L, w, depth):
        steps = int(L / 4)
        for i in range(steps):
            ang += rng.normal(0, wander) * 0.6
            nx, ny = x + np.cos(ang) * 4, y + np.sin(ang) * 4
            ww = max(0.6, w * (1 - i / steps) ** 0.7)
            val = int(255 * (1 - 0.6 * i / steps))
            d.line([(x * S, y * S), (nx * S, ny * S)], fill=val, width=max(1, int(ww * S)))
            if depth < 3 and rng.random() < branch:
                grow(nx, ny, ang + rng.choice([-1, 1]) * rng.uniform(0.4, 1.0), L * (1 - i / steps) * 0.7, ww * 0.7, depth + 1)
            x, y = nx, ny

    for (x, y, ang) in seeds:
        for _ in range(count):
            grow(x, y, ang + rng.normal(0, 0.25), length * rng.uniform(0.6, 1.3), width * rng.uniform(0.7, 1.2), 0)
    return np.asarray(im.resize((shape[1], shape[0]), Image.LANCZOS)).astype(np.float32) / 255
