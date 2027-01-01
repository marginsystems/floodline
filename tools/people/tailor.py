import numpy as np
from scipy.spatial import cKDTree
from kin import unit
import face


def front_depth(body, x, y, ids):
    pts = body.V[ids]
    tree = cKDTree(pts[:, :2])
    q = np.c_[x.ravel(), y.ravel()]
    out = np.zeros(len(q))
    for i, nb in enumerate(tree.query_ball_point(q, 0.035)):
        if not nb:
            nb = [tree.query(q[i])[1]]
        out[i] = pts[nb, 2].max()
    return out.reshape(x.shape)


def append(body, V, tris, uv, W, mat):
    n0 = len(body.V)
    N = face.vertex_normals(V, tris)
    body.V = np.vstack([body.V, V])
    body.W = np.vstack([body.W, W])
    body.eye = np.r_[body.eye, np.zeros(len(V))]
    for k in body.shapes:
        body.shapes[k] = np.vstack([body.shapes[k], np.zeros_like(V)])
    for k in body.morphs:
        body.morphs[k] = np.vstack([body.morphs[k], np.zeros_like(V)])
    t = tris + n0
    tuv = uv[tris]
    P = V[tris]
    e1, e2 = P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]
    d1, d2 = tuv[:, 1] - tuv[:, 0], tuv[:, 2] - tuv[:, 0]
    r = d1[:, 0] * d2[:, 1] - d2[:, 0] * d1[:, 1]
    r = np.where(np.abs(r) < 1e-12, 1e-12, r)
    tan = unit((e1 * d2[:, 1:] - e2 * d1[:, 1:]) / r[:, None])
    tt = np.concatenate([np.repeat(tan[:, None], 3, 1), np.ones(tris.shape + (1,))], -1)
    body.tv = np.vstack([body.tv, t])
    body.tuv = np.vstack([body.tuv, tuv])
    body.tnor = np.vstack([body.tnor, N[tris]])
    body.ttan = np.vstack([body.ttan, tt])
    body.tm = np.r_[body.tm, np.full(len(tris), body.mats.index(mat))]


def grid_tris(r, c, flip=False):
    i, j = np.meshgrid(np.arange(r - 1), np.arange(c - 1), indexing='ij')
    a = (i * c + j).ravel()
    T = np.concatenate([np.c_[a, a + 1, a + c + 1], np.c_[a, a + c + 1, a + c]])
    return T[:, ::-1] if flip else T


def torso_front(body):
    w = body.weight('Hips', 'Spine', 'Spine1', 'Spine2')
    return np.flatnonzero((w > 0.5) & (body.V[:, 2] > 0))


def uv_lookup(body, mat='body'):
    sel = body.tm == body.mats.index(mat)
    vid = body.tv[sel].ravel()
    uv = body.tuv[sel].reshape(-1, 2)
    return vid, uv


def pocket(body, y0, y1, w0, w1, bulge=0.03):
    ids = torso_front(body)
    R, C = 9, 15
    v, u = np.meshgrid(np.linspace(0, 1, R), np.linspace(-1, 1, C), indexing='ij')
    half = w0 + (w1 - w0) * v ** 1.3
    x = u * half
    y = y0 + (y1 - y0) * v
    z = front_depth(body, x, y, ids)
    from scipy import ndimage
    z = ndimage.gaussian_filter(z, 1.0, mode='nearest')
    puff = bulge * np.sin(np.pi * np.clip(v, 0, 1)) ** 0.7 * (0.45 + 0.55 * np.abs(u) ** 0.7)
    outer = np.stack([x, y, z + 0.004 + puff], -1).reshape(-1, 3)
    inner = np.stack([x, y, z + 0.002 + puff * 0.9], -1).reshape(-1, 3)
    vid, uvs = uv_lookup(body)
    keep = np.isin(vid, ids)
    vid, uvs = vid[keep], uvs[keep]
    centre = np.array([0.0, (y0 + y1) / 2 + 0.12])
    k0 = np.argmin(np.linalg.norm(body.V[vid, :2] - centre, axis=1))
    near = np.linalg.norm(uvs - uvs[k0], axis=1) < 0.2
    A = np.c_[body.V[vid[near], :2], np.ones(near.sum())]
    M = np.linalg.lstsq(A, uvs[near], rcond=None)[0]
    uv = np.c_[outer[:, 0] * 0.8, outer[:, 1] + 0.14, np.ones(len(outer))] @ M
    tree = cKDTree(body.V[ids])
    _, nb = tree.query(outer, k=4)
    W = body.W[ids[nb]].mean(1)
    append(body, outer, grid_tris(R, C), uv, W, 'body')
    append(body, inner, grid_tris(R, C, True), uv, W, 'body')
    return dict(y0=y0, y1=y1, w0=w0, w1=w1, depth=lambda x, y: front_depth(body, np.atleast_1d(x), np.atleast_1d(y), ids))
