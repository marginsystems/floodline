import numpy as np


def clip(subject, clipper):
    out = list(subject)
    for i in range(3):
        a, b = clipper[i], clipper[(i + 1) % 3]
        ex, ey = b[0] - a[0], b[1] - a[1]
        src, out = out, []
        if not src:
            return 0.0
        prev = src[-1]
        dp = ex * (prev[1] - a[1]) - ey * (prev[0] - a[0])
        for cur in src:
            dc = ex * (cur[1] - a[1]) - ey * (cur[0] - a[0])
            if (dc > 0) != (dp > 0):
                t = dp / (dp - dc)
                out.append((prev[0] + t * (cur[0] - prev[0]), prev[1] + t * (cur[1] - prev[1])))
            if dc > 0:
                out.append(cur)
            prev, dp = cur, dc
    if len(out) < 3:
        return 0.0
    return 0.5 * abs(sum(out[i - 1][0] * out[i][1] - out[i][0] * out[i - 1][1] for i in range(len(out))))


def coplanar(tris, tol=0.0015, least=2e-4):
    tris = np.asarray(tris, float)
    n = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    area = np.linalg.norm(n, axis=1)
    keep = np.nonzero(area / 2 > least)[0]
    n = n[keep] / area[keep, None]
    t = tris[keep]
    off = (n * t[:, 0]).sum(1)
    key = np.round(n * 50).astype(int)
    _, grp = np.unique(key, axis=0, return_inverse=True)
    grp = grp.ravel()
    order = np.lexsort((off, grp))
    found = []
    bounds = np.nonzero(np.diff(grp[order]))[0] + 1
    for idx in np.split(order, bounds):
        if len(idx) < 2:
            continue
        cuts = np.nonzero(np.diff(off[idx]) > tol)[0] + 1
        for cl in np.split(idx, cuts):
            if len(cl) < 2:
                continue
            nn = n[cl[0]]
            ax = int(np.argmax(np.abs(nn)))
            u, v = [i for i in range(3) if i != ax]
            q = t[cl][:, :, [u, v]]
            cr = (q[:, 1, 0] - q[:, 0, 0]) * (q[:, 2, 1] - q[:, 0, 1]) - (q[:, 1, 1] - q[:, 0, 1]) * (q[:, 2, 0] - q[:, 0, 0])
            q[cr < 0] = q[cr < 0][:, ::-1]
            scale = abs(nn[ax])
            lo, hi = q.min(1), q.max(1)
            o = np.argsort(lo[:, 0])
            for ii, i in enumerate(o):
                rest = o[ii + 1:]
                rest = rest[:np.searchsorted(lo[rest, 0], hi[i, 0] - 1e-4)]
                if not len(rest):
                    continue
                m = (lo[rest, 1] < hi[i, 1] - 1e-4) & (hi[rest, 1] > lo[i, 1] + 1e-4) & (np.abs(off[cl[rest]] - off[cl[i]]) < tol)
                for j in rest[m]:
                    a = clip(q[i].tolist(), q[j].tolist()) / scale
                    if a > least:
                        found.append((int(keep[cl[i]]), int(keep[cl[j]]), a))
    return found
