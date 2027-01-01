import numpy as np
from scipy.spatial.transform import Rotation

X = np.array([1.0, 0.0, 0.0])
Y = np.array([0.0, 1.0, 0.0])
Z = np.array([0.0, 0.0, 1.0])
FPS = 30


def unit(v):
    v = np.asarray(v, float)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def T(m):
    return np.swapaxes(m, -1, -2)


def apply(m, v):
    return np.einsum('...ij,...j->...i', m, v)


def rot(axis, angle):
    axis = unit(axis)
    angle = np.asarray(angle, float)
    axis, _ = np.broadcast_arrays(axis, np.zeros(angle.shape + (3,)))
    angle = np.broadcast_to(angle, axis.shape[:-1])
    x, y, z = axis[..., 0], axis[..., 1], axis[..., 2]
    c, s = np.cos(angle), np.sin(angle)
    t = 1 - c
    m = np.stack([t * x * x + c, t * x * y - s * z, t * x * z + s * y,
                  t * x * y + s * z, t * y * y + c, t * y * z - s * x,
                  t * x * z - s * y, t * y * z + s * x, t * z * z + c], -1)
    return m.reshape(angle.shape + (3, 3))


def deg(axis, d):
    return rot(axis, np.radians(d))


def euler(pitch=0.0, yaw=0.0, roll=0.0):
    return deg(Y, yaw) @ deg(X, pitch) @ deg(Z, roll)


def to_quat(m):
    return Rotation.from_matrix(m.reshape(-1, 3, 3)).as_quat().reshape(m.shape[:-2] + (4,))


def from_quat(q):
    return Rotation.from_quat(q.reshape(-1, 4)).as_matrix().reshape(q.shape[:-1] + (3, 3))


def to_vec(m):
    return Rotation.from_matrix(m.reshape(-1, 3, 3)).as_rotvec().reshape(m.shape[:-2] + (3,))


def from_vec(v):
    return Rotation.from_rotvec(np.asarray(v, float).reshape(-1, 3)).as_matrix().reshape(np.shape(v)[:-1] + (3, 3))


def part(m, w):
    w = np.asarray(w, float)
    return from_vec(to_vec(m) * w[..., None])


def mix(a, b, w):
    return part(b @ T(a), w) @ a


def between(a, b):
    a, b = unit(a), unit(b)
    a, b = np.broadcast_arrays(a, b)
    axis = np.cross(a, b)
    s = np.linalg.norm(axis, axis=-1)
    c = (a * b).sum(-1)
    fallback = unit(np.cross(a, np.where(np.abs(a[..., :1]) < 0.9, X, Y)))
    axis = np.where((s < 1e-9)[..., None], fallback, axis)
    return rot(axis, np.arctan2(s, c))


def frame(a, b):
    a = unit(a)
    b = np.asarray(b, float)
    b = unit(b - a * (a * b).sum(-1, keepdims=True))
    return np.stack([a, b, np.cross(a, b)], -1)


def align(a0, b0, a1, b1):
    return frame(a1, b1) @ T(frame(a0, b0))


def twist(m, axis):
    q = to_quat(m)
    axis = unit(axis)
    d = (q[..., :3] * axis).sum(-1)
    ang = 2 * np.arctan2(d, q[..., 3])
    return (ang + np.pi) % (2 * np.pi) - np.pi


def heading(m):
    f = m[..., :, 2]
    return np.arctan2(f[..., 0], f[..., 2])


def wrap(a):
    return (a + np.pi) % (2 * np.pi) - np.pi


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def ease(t):
    t = np.clip(t, 0, 1)
    return t * t * t * (t * (t * 6 - 15) + 10)


def ramp(x, a, b):
    return smooth((np.asarray(x, float) - a) / (b - a))


def blur(x, sigma, loop=True):
    from scipy.ndimage import gaussian_filter1d
    if sigma <= 0:
        return x
    return gaussian_filter1d(np.asarray(x, float), sigma, axis=0, mode='wrap' if loop else 'nearest')


def mean_rot(m):
    q = to_quat(m)
    q = q * np.where((q * q[0]).sum(-1, keepdims=True) < 0, -1, 1)
    return from_quat(unit(q.mean(0)))


def sample(m, t):
    t = np.asarray(t, float)
    n = len(m)
    i = np.clip(np.floor(t).astype(int), 0, n - 1)
    j = np.minimum(i + 1, n - 1)
    w = t - i
    shape = (len(t),) + (1,) * (m.ndim - 3)
    return mix(m[i], m[j], np.broadcast_to(w.reshape(shape), m[i].shape[:-2]))


def lerp_at(x, t):
    t = np.asarray(t, float)
    n = len(x)
    i = np.clip(np.floor(t).astype(int), 0, n - 1)
    j = np.minimum(i + 1, n - 1)
    w = (t - i).reshape((len(t),) + (1,) * (x.ndim - 1))
    return x[i] * (1 - w) + x[j] * w
