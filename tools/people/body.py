import numpy as np
import source
from kin import unit
from rig import Rig, INDEX, SIDES


class Body:
    def __init__(self, path):
        d = source.avatar(path)
        self.src = d
        self.axes = d['axes']
        self.marks = {k: v.copy() for k, v in d['marks'].items()}
        self.V = d['V'].copy()
        self.W = d['W'].copy()
        self.shapes = {k: v.astype(float) for k, v in d['shapes'].items()}
        self.eye = d['eye']
        self.tv = d['tv'].copy()
        self.tuv = d['uv'][d['tl']].copy()
        self.tnor = d['nor'][d['tl']].copy()
        self.ttan = d['tan'][d['tl']].copy()
        self.mats = [m.split('_', 1)[1] if '_' in m else m for m in d['mats']]
        self.tm = d['tm'].copy()
        self.rig = Rig(d['rest'].copy())
        self.morphs = {}
        self.measure()

    def set_rest(self, rest):
        self.rig = Rig(rest)

    def weight(self, *names):
        return sum(self.W[:, INDEX[n]] for n in names)

    def part(self, mat):
        return np.unique(self.tv[self.tm == self.mats.index(mat)]) if mat in self.mats else np.zeros(0, int)

    def measure(self):
        self.height = float(self.V[:, 1].max())
        self.soles = {}
        for s in SIDES:
            f, t = INDEX[s + 'Foot'], INDEX[s + 'ToeBase']
            w = self.W[:, f] + self.W[:, t]
            ids = np.flatnonzero((w > 0.6) & (self.V[:, 1] < 0.06))
            pts = self.V[ids]
            low = ids[pts[:, 1] < pts[:, 1].min() + 0.025]
            if len(low) > 60:
                order = np.argsort(self.V[low, 2])
                keep = set(low[order[::max(1, len(low) // 40)]].tolist())
                for ax in (0, 2):
                    keep |= {int(low[self.V[low, ax].argmin()]), int(low[self.V[low, ax].argmax()])}
                keep |= set(low[np.argsort(self.V[low, 1])[:10]].tolist())
                low = np.array(sorted(keep))
            share = self.W[low, t] / w[low]
            ank, toe = self.rig.at(s + 'Foot'), self.rig.at(s + 'ToeBase')
            fwd = unit((toe - ank) * [1, 0, 1])
            along = (self.V[low] - ank) @ fwd
            heel = ank * [1, 0, 1] + fwd * (along.min() + 0.01)
            tip = ank * [1, 0, 1] + fwd * (along.max() - 0.005)
            self.soles[s] = dict(pts=self.V[low].copy(), share=share, heel=heel, tip=tip,
                                 ball=toe * [1, 0, 1], fwd=fwd)

    def skin(self, clip, ids=None, frames=None):
        ids = np.arange(len(self.V)) if ids is None else ids
        frames = np.arange(len(clip)) if frames is None else np.atleast_1d(frames)
        W, J = clip.W[frames], clip.joints()[frames]
        w = self.W[ids]
        out = np.zeros((len(frames), len(ids), 3))
        for b in np.flatnonzero(w.max(0) > 1e-4):
            m = w[:, b] > 1e-4
            rel = self.V[ids[m]] - self.rig.rest[b]
            out[:, m] += (np.einsum('fij,vj->fvi', W[:, b], rel) + J[:, b, None]) * w[m, b][None, :, None]
        return out

    def sole(self, clip, s):
        d = self.soles[s]
        f, t = INDEX[s + 'Foot'], INDEX[s + 'ToeBase']
        jf, jt = clip.j(s + 'Foot'), clip.j(s + 'ToeBase')
        a = np.einsum('fij,vj->fvi', clip.W[:, f], d['pts'] - self.rig.rest[f]) + jf[:, None]
        b = np.einsum('fij,vj->fvi', clip.W[:, t], d['pts'] - self.rig.rest[t]) + jt[:, None]
        return a * (1 - d['share'])[None, :, None] + b * d['share'][None, :, None]

    def half_width(self, y, band=0.03):
        w = self.weight('Hips', 'Spine', 'Spine1', 'Spine2', 'LeftUpLeg', 'RightUpLeg')
        m = (w > 0.5) & (np.abs(self.V[:, 1] - y) < band)
        return float(np.abs(self.V[m, 0]).max()) if m.any() else 0.17
