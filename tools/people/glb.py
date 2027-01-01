import io
import json
import struct
import numpy as np
from PIL import Image
from kin import T, to_quat, FPS
from rig import NAMES, PARENT, NB


def encode(img, quality=85, lossless=False):
    if isinstance(img, np.ndarray):
        img = Image.fromarray((np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8))
    buf = io.BytesIO()
    img.save(buf, 'WEBP', quality=quality, method=5, lossless=lossless, exact=False)
    return buf.getvalue()


class Glb:
    def __init__(self, name):
        self.name = name
        self.blob = bytearray()
        self.g = {'asset': {'version': '2.0', 'generator': 'floodline tools/people'},
                  'extensionsUsed': ['EXT_texture_webp'], 'extensionsRequired': ['EXT_texture_webp'],
                  'scene': 0, 'scenes': [{'name': name, 'nodes': [0]}],
                  'nodes': [{'name': 'Armature', 'children': []}],
                  'meshes': [], 'materials': [], 'textures': [], 'images': [], 'skins': [], 'animations': [],
                  'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 33071, 'wrapT': 33071}],
                  'bufferViews': [], 'accessors': []}

    def view(self, data, target=None):
        while len(self.blob) % 4:
            self.blob.append(0)
        v = {'buffer': 0, 'byteOffset': len(self.blob), 'byteLength': len(data)}
        if target:
            v['target'] = target
        self.blob.extend(data)
        self.g['bufferViews'].append(v)
        return len(self.g['bufferViews']) - 1

    def acc(self, a, kind, target=34962, norm=False, bounds=False):
        a = np.ascontiguousarray(a)
        ct = {np.dtype('float32'): 5126, np.dtype('uint16'): 5123, np.dtype('int16'): 5122,
              np.dtype('uint8'): 5121, np.dtype('uint32'): 5125}[a.dtype]
        d = {'bufferView': self.view(a.tobytes(), target), 'componentType': ct, 'count': len(a), 'type': kind}
        if norm:
            d['normalized'] = True
        if bounds:
            b = a.reshape(len(a), -1)
            d['min'] = [float(x) for x in b.min(0)]
            d['max'] = [float(x) for x in b.max(0)]
        self.g['accessors'].append(d)
        return len(self.g['accessors']) - 1

    def sparse(self, a):
        a = np.asarray(a, np.float32)
        idx = np.flatnonzero(np.abs(a).max(1) > 2e-5)
        if not len(idx):
            idx = np.array([0])
        vals = a[idx]
        lo = np.minimum(vals.min(0), 0)
        hi = np.maximum(vals.max(0), 0)
        self.g['accessors'].append({
            'componentType': 5126, 'count': len(a), 'type': 'VEC3',
            'min': [float(x) for x in lo], 'max': [float(x) for x in hi],
            'sparse': {'count': len(idx),
                       'indices': {'bufferView': self.view(idx.astype(np.uint16).tobytes()), 'componentType': 5123},
                       'values': {'bufferView': self.view(vals.tobytes())}}})
        return len(self.g['accessors']) - 1

    def texture(self, data, name):
        self.g['images'].append({'bufferView': self.view(data), 'mimeType': 'image/webp', 'name': name})
        self.g['textures'].append({'sampler': 0, 'extensions': {'EXT_texture_webp': {'source': len(self.g['images']) - 1}}})
        return len(self.g['textures']) - 1

    def material(self, name, maps, mask=None, double=False, occlusion=False):
        c = self.texture(maps['color'], name + '_color')
        n = self.texture(maps['normal'], name + '_normal')
        r = self.texture(maps['orm'], name + '_orm')
        m = {'name': name, 'pbrMetallicRoughness': {'baseColorTexture': {'index': c},
                                                    'metallicRoughnessTexture': {'index': r},
                                                    'metallicFactor': 1.0, 'roughnessFactor': 1.0},
             'normalTexture': {'index': n}}
        if occlusion:
            m['occlusionTexture'] = {'index': r}
        if mask is not None:
            m['alphaMode'] = 'MASK'
            m['alphaCutoff'] = mask
        if double:
            m['doubleSided'] = True
        self.g['materials'].append(m)
        return len(self.g['materials']) - 1

    def skeleton(self, rig):
        self.rig = rig
        for i, n in enumerate(NAMES):
            t = rig.rest[i] if PARENT[i] < 0 else rig.off[i]
            self.g['nodes'].append({'name': n, 'translation': [float(x) for x in t]})
        for i in range(NB):
            p = 0 if PARENT[i] < 0 else PARENT[i] + 1
            self.g['nodes'][p].setdefault('children', []).append(i + 1)
        ibm = np.tile(np.eye(4, dtype=np.float32), (NB, 1, 1))
        ibm[:, 3, :3] = -rig.rest
        self.g['skins'].append({'name': self.name, 'joints': list(range(1, NB + 1)), 'skeleton': 1,
                                'inverseBindMatrices': self.acc(ibm.reshape(NB, 16), 'MAT4', None)})

    def mesh(self, name, m, material, morphs=None):
        top = np.argsort(-m['W'], 1)[:, :4]
        w = np.take_along_axis(m['W'], top, 1)
        w = w / np.maximum(w.sum(1, keepdims=True), 1e-9)
        w8 = np.round(w * 255).astype(int)
        w8[:, 0] += 255 - w8.sum(1)
        top[w8 == 0] = 0
        uv = np.c_[m['uv'][:, 0], 1 - m['uv'][:, 1]]
        attrs = {'POSITION': self.acc(m['P'].astype(np.float32), 'VEC3', bounds=True),
                 'NORMAL': self.acc(m['N'].astype(np.float32), 'VEC3'),
                 'TEXCOORD_0': self.acc(np.round(np.clip(uv, 0, 1) * 65535).astype(np.uint16), 'VEC2', norm=True),
                 'JOINTS_0': self.acc(top.astype(np.uint8), 'VEC4'),
                 'WEIGHTS_0': self.acc(w8.astype(np.uint8), 'VEC4', norm=True)}
        if 'tan' in m:
            attrs['TANGENT'] = self.acc(m['tan'].astype(np.float32), 'VEC4')
        prim = {'attributes': attrs, 'material': material,
                'indices': self.acc(m['I'].astype(np.uint16).ravel(), 'SCALAR', 34963)}
        mesh = {'name': name, 'primitives': [prim]}
        if morphs:
            prim['targets'] = [{'POSITION': self.sparse(d), 'NORMAL': self.sparse(dn)} for d, dn in morphs.values()]
            mesh['weights'] = [0.0] * len(morphs)
            mesh['extras'] = {'targetNames': list(morphs)}
        self.g['meshes'].append(mesh)
        self.g['nodes'].append({'name': name, 'mesh': len(self.g['meshes']) - 1, 'skin': 0})
        self.g['nodes'][0]['children'].append(len(self.g['nodes']) - 1)

    def animation(self, name, clip):
        W, P = clip.W, clip.P
        if clip.loop:
            W = np.concatenate([W, W[:1]])
            P = np.concatenate([P, P[:1]])
        n = len(W)
        times = (np.arange(n) / FPS).astype(np.float32)
        full = self.acc(times, 'SCALAR', None, bounds=True)
        ends = self.acc(times[[0, -1]], 'SCALAR', None, bounds=True)
        samplers, channels = [], []

        def add(node, path, inp, out):
            samplers.append({'input': inp, 'output': out, 'interpolation': 'LINEAR'})
            channels.append({'sampler': len(samplers) - 1, 'target': {'node': node, 'path': path}})

        add(1, 'translation', full, self.acc(P.astype(np.float32), 'VEC3', None))
        for i in range(NB):
            L = W[:, i] if PARENT[i] < 0 else T(W[:, PARENT[i]]) @ W[:, i]
            q = to_quat(L)
            dots = (q[1:] * q[:-1]).sum(1)
            flips = np.cumprod(np.r_[1, np.where(dots < 0, -1, 1)])
            q = q * flips[:, None]
            still = np.abs(q - q[0]).max() < 4e-4
            if still:
                q = q[[0, -1]]
            q16 = np.round(q / np.linalg.norm(q, axis=1, keepdims=True) * 32767).astype(np.int16)
            add(i + 1, 'rotation', ends if still else full, self.acc(q16, 'VEC4', None, norm=True))
        self.g['animations'].append({'name': name, 'samplers': samplers, 'channels': channels})

    def save(self, path):
        while len(self.blob) % 4:
            self.blob.append(0)
        self.g['buffers'] = [{'byteLength': len(self.blob)}]
        j = json.dumps(self.g, separators=(',', ':')).encode()
        j += b' ' * (-len(j) % 4)
        with open(path, 'wb') as f:
            f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(j) + len(self.blob)))
            f.write(struct.pack('<II', len(j), 0x4E4F534A) + j)
            f.write(struct.pack('<II', len(self.blob), 0x004E4942) + bytes(self.blob))
