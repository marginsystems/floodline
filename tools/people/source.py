import contextlib
import io
import os
import pickle
import numpy as np
import fetch
from rig import BIPED, INDEX, NB, ALL

TO_GL = np.array([[1.0, 0, 0], [0, 0, 1], [0, -1, 0]])


def gl(v):
    return np.asarray(v, float) @ TO_GL.T


def gl_rot(m):
    return TO_GL @ m @ TO_GL.T


@contextlib.contextmanager
def quiet():
    import sys
    sys.stdout.flush()
    saved = os.dup(1)
    null = os.open(os.devnull, os.O_WRONLY)
    os.dup2(null, 1)
    try:
        yield
    finally:
        sys.stdout.flush()
        os.dup2(saved, 1)
        os.close(saved)
        os.close(null)


def load_fbx(path):
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    with quiet():
        bpy.ops.import_scene.fbx(filepath=path, ignore_leaf_bones=False, automatic_bone_orientation=False)
    return bpy


def ortho(m):
    u, _, vt = np.linalg.svd(m)
    return u @ vt


def cached(key, make):
    path = os.path.join(fetch.CACHE, 'parsed', key + '.pkl')
    if os.path.exists(path):
        with open(path, 'rb') as f:
            return pickle.load(f)
    value = make()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = f'{path}.{os.getpid()}'
    with open(tmp, 'wb') as f:
        pickle.dump(value, f)
    os.replace(tmp, path)
    return value


SHAPES = ['AK_03_BrowInnerUp', 'AK_04_BrowOuterUpLeft', 'AK_05_BrowOuterUpRight', 'AK_01_BrowDownLeft',
          'AK_02_BrowDownRight', 'AK_09_EyeBlinkLeft', 'AK_10_EyeBlinkRight', 'AK_21_EyeWideLeft',
          'AK_22_EyeWideRight', 'AK_25_JawOpen', 'AK_46_MouthStretchLeft', 'AK_47_MouthStretchRight',
          'AK_48_MouthUpperUpLeft', 'AK_49_MouthUpperUpRight', 'AK_34_MouthLowerDownLeft',
          'AK_35_MouthLowerDownRight', 'AK_30_MouthFrownLeft', 'AK_31_MouthFrownRight', 'AK_32_MouthFunnel',
          'AK_50_NoseSneerLeft', 'AK_51_NoseSneerRight', 'AU_01_InnerBrowRaiser', 'AU_05_UpperLidRaiser',
          'AU_20_LipStretcher', 'AU_27_MouthStretch', 'AU_45_Blink', 'AU_15_LipCornerDepressor',
          'AU_16_LowerLipDepressor', 'AU_25_LipsPart', 'SR_11_Eye_Left_Wide', 'SR_18_Eye_Right_Wide',
          'SR_21_Jaw_Open', 'SR_03_Cheek_Suck', 'AA_VI_10_aa', 'AA_VI_13_O', 'SR_32_Mouth_Sad_Left',
          'SR_33_Mouth_Sad_Right', 'AU_04_BrowLowerer', 'SR_40_Mouth_Upper_UpLeft', 'SR_41_Mouth_Upper_UpRight', 'HB_11_TongueDown', 'HB_09_TongueIn', 'AU_43_L_EyeClosed', 'AU_43_R_EyeClosed']


def read_avatar(path):
    bpy = load_fbx(path)
    arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    ob = max(meshes, key=lambda o: len(o.data.vertices))
    M = np.array(arm.matrix_world)
    rest = np.zeros((NB, 3))
    axes = np.zeros((NB, 3, 3))
    marks = {}
    owner = {}
    for b in arm.data.bones:
        w = M @ np.array(b.matrix_local)
        marks[b.name.replace('Bip01 ', '')] = gl(w[:3, 3])
        if b.name in BIPED:
            i = BIPED[b.name]
            rest[i] = gl(w[:3, 3])
            axes[i] = gl_rot(ortho(w[:3, :3]))
        k = b
        while k and k.name not in BIPED:
            k = k.parent
        owner[b.name] = BIPED[k.name] if k else 0
    for _, _, src in ALL:
        assert 'Bip01 ' + src in owner, src
    me = ob.data
    me.calc_loop_triangles()
    me.calc_tangents()
    MW = np.array(ob.matrix_world)
    nv = len(me.vertices)

    def coords(data):
        a = np.empty(nv * 3, np.float32)
        data.foreach_get('co', a)
        return gl(a.reshape(-1, 3) @ MW[:3, :3].T + MW[:3, 3])

    keys = me.shape_keys.key_blocks
    V = coords(keys[0].data)
    shapes = {k.name: (coords(k.data) - V).astype(np.float32) for k in keys if k.name in SHAPES}
    W = np.zeros((nv, NB))
    groups = [g.name for g in ob.vertex_groups]
    eye = np.zeros(nv)
    for v in me.vertices:
        for g in v.groups:
            n = groups[g.group]
            if n in owner:
                W[v.index, owner[n]] += g.weight
                if n.endswith('Eye'):
                    eye[v.index] += g.weight
    W /= np.maximum(W.sum(1, keepdims=True), 1e-9)
    jaw = W[:, INDEX['Jaw']].copy()
    nl = len(me.loops)
    uv = np.empty(nl * 2, np.float32)
    me.uv_layers[0].data.foreach_get('uv', uv)
    nor = np.empty(nl * 3, np.float32)
    me.corner_normals.foreach_get('vector', nor)
    tan = np.empty(nl * 3, np.float32)
    me.loops.foreach_get('tangent', tan)
    sign = np.empty(nl, np.float32)
    me.loops.foreach_get('bitangent_sign', sign)
    nt = len(me.loop_triangles)
    tl = np.empty(nt * 3, np.int32)
    me.loop_triangles.foreach_get('loops', tl)
    tv = np.empty(nt * 3, np.int32)
    me.loop_triangles.foreach_get('vertices', tv)
    tm = np.empty(nt, np.int32)
    me.loop_triangles.foreach_get('material_index', tm)
    R3 = ortho(MW[:3, :3])
    return dict(rest=rest, axes=axes, marks=marks, V=V, shapes=shapes, W=W, eye=eye, jaw=jaw,
                uv=uv.reshape(-1, 2).astype(float), nor=gl(nor.reshape(-1, 3) @ R3.T),
                tan=np.c_[gl(tan.reshape(-1, 3) @ R3.T), sign], tl=tl.reshape(-1, 3), tv=tv.reshape(-1, 3),
                tm=tm, mats=[m.name for m in me.materials])


def avatar(path):
    return cached('v3_' + os.path.basename(path), lambda: read_avatar(fetch.rocketbox(path)))


def read_anim(path):
    bpy = load_fbx(path)
    arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    act = arm.animation_data.action
    a, b = [int(round(x)) for x in act.frame_range]
    sc = bpy.context.scene
    bones = [arm.pose.bones['Bip01 ' + s] for _, _, s in ALL]
    n = b - a + 1
    out = np.zeros((n, NB, 4, 4))
    for f in range(n):
        sc.frame_set(a + f)
        M = np.array(arm.matrix_world)
        out[f] = M @ np.array([pb.matrix for pb in bones])
    R = gl_rot(ortho(out[..., :3, :3]))
    P = gl(out[..., :3, 3])
    return dict(R=R.astype(np.float32), P=P.astype(np.float32))


def anim(name):
    return cached('anim_' + name, lambda: read_anim(fetch.rocketbox(fetch.anim_file(name))))


def read_bvh(path, start=0, stop=None, step=2):
    from kin import rot, X, Y, Z
    text = open(path).read()
    cut = text.index('MOTION')
    names, parent, offset, chans, stack = [], [], [], [], []
    for line in text[:cut].splitlines():
        w = line.split()
        if not w:
            continue
        if w[0] in ('ROOT', 'JOINT'):
            names.append(w[1])
            parent.append(stack[-1] if stack else -1)
            stack.append(len(names) - 1)
        elif w[0] == 'End':
            names.append(names[stack[-1]] + '_end')
            parent.append(stack[-1])
            chans.append([])
            stack.append(len(names) - 1)
        elif w[0] == 'OFFSET':
            offset.append([float(x) * 0.01 for x in w[1:4]])
        elif w[0] == 'CHANNELS':
            chans.append(w[2:])
        elif w[0] == '}':
            stack.pop()
    lines = text[cut:].splitlines()
    fps = round(1 / float(lines[2].split(':')[1]))
    body = lines[3:]
    body = [l for l in body[start:stop:step] if l.strip()]
    data = np.loadtxt(io.StringIO('\n'.join(body)))
    offset = np.array(offset)
    n, nb = len(data), len(names)
    R = np.zeros((n, nb, 3, 3))
    P = np.zeros((n, nb, 3))
    rest = np.zeros((nb, 3))
    axis = {'X': X, 'Y': Y, 'Z': Z}
    k = 0
    for i in range(nb):
        L = np.broadcast_to(np.eye(3), (n, 3, 3)).copy()
        t = np.broadcast_to(offset[i], (n, 3)).copy()
        for c in chans[i]:
            if c.endswith('position'):
                t[:, 'XYZ'.index(c[0])] = data[:, k] * 0.01
            else:
                L = L @ rot(axis[c[0]], np.radians(data[:, k]))
            k += 1
        p = parent[i]
        if p < 0:
            R[:, i], P[:, i] = L, t
        else:
            R[:, i] = R[:, p] @ L
            P[:, i] = P[:, p] + np.einsum('nij,nj->ni', R[:, p], t)
            rest[i] = rest[p] + offset[i]
    return dict(names=names, rest=rest, R=R, P=P, fps=fps / step)


def cuts():
    rows = [l.strip().split(',') for l in open(fetch.style('Frame_Cuts.csv')) if l.strip()]
    head = rows[0]
    return {r[0]: dict(zip(head, r)) for r in rows[1:]}


def style(take):
    def make():
        s, kind = take.split('_')
        c = cuts()[s]
        d = read_bvh(fetch.style(take + '.bvh'), int(c[kind + '_START']), int(c[kind + '_STOP']))
        d['R'] = d['R'].astype(np.float32)
        d['P'] = d['P'].astype(np.float32)
        d['start'] = int(c[kind + '_START'])
        return d
    return cached('style_' + take, make)
