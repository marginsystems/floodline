import numpy as np
from kin import unit
import face


def extract(body, sel, uv=None, morphs=None):
    tv = body.tv[sel]
    tuv = (body.tuv if uv is None else uv)[sel].reshape(-1, 2)
    tn = body.tnor[sel].reshape(-1, 3)
    tt = body.ttan[sel].reshape(-1, 4)
    vid = tv.ravel()
    key = np.c_[vid, np.round(tuv * 8192), np.round(tn * 50), np.round(tt * 20)].astype(np.int64)
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    inv = inv.ravel()
    src = vid[first]
    N = unit(tn[first])
    t = tt[first].copy()
    t[:, :3] = t[:, :3] - N * (t[:, :3] * N).sum(1, keepdims=True)
    bad = np.linalg.norm(t[:, :3], axis=1) < 1e-4
    t[bad, :3] = np.cross(N[bad], [0.3, 0.9, 0.1])
    t[:, :3] = unit(t[:, :3])
    t[:, 3] = np.where(t[:, 3] < 0, -1, 1)
    m = dict(P=body.V[src], N=N, uv=tuv[first], tan=t, W=body.W[src], I=inv.reshape(-1, 3), src=src)
    out = None
    if morphs:
        base = face.vertex_normals(body.V, body.tv)
        out = {}
        for k, d in morphs.items():
            dn = face.vertex_normals(body.V + d, body.tv) - base
            out[k] = (d[src], dn[src])
    return m, out
