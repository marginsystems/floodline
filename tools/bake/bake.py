import argparse
import json
import math
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Matrix, Vector
from PIL import Image
from scipy import ndimage as nd

import importlib

from scipy.optimize import nnls

import assets
import geo
import sky as skies
from kit import EYE, FOV, LOOK, T
from verify import script_hash

T0 = time.time()
TURN = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], float)
POWER = 2.5
GROUPS = ('base', 'hall')
LUM = np.array([0.2126, 0.7152, 0.0722], np.float32)
MODULES = dict(corridor='scene', lobby='lobby')
S = None
SKY = None
TMP = os.path.join(assets.CACHE, 'tmp', str(os.getpid()))
os.makedirs(TMP, exist_ok=True)


def say(*a):
    print('[bake %6.1fs]' % (time.time() - T0), *a, flush=True)


def b3(p):
    return Vector((TURN @ np.asarray(p, float)).tolist())


def setup():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    c = s.cycles
    c.device = 'CPU'
    c.use_adaptive_sampling = False
    c.max_bounces = 5
    c.diffuse_bounces = 4
    c.glossy_bounces = 3
    c.transmission_bounces = 2
    c.transparent_max_bounces = 4
    c.sample_clamp_indirect = 4
    c.caustics_reflective = c.caustics_refractive = False
    c.use_denoising = False
    s.render.bake.use_pass_direct = True
    s.render.bake.use_pass_indirect = True
    s.render.bake.use_pass_color = False
    s.render.bake.margin = 0
    w = bpy.data.worlds.new('dark')
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[1].default_value = 0
    s.world = w
    s.view_settings.view_transform = 'Standard'
    return s


def picture(path, raw=False):
    im = bpy.data.images.load(path, check_existing=True)
    im.colorspace_settings.name = 'Non-Color' if raw else 'sRGB'
    return im


MATS = {}


def material(name, tex):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    b = t.nodes['Principled BSDF']
    uv = t.nodes.new('ShaderNodeUVMap')
    uv.uv_map = 'uv'

    def img(k, raw=True):
        n = t.nodes.new('ShaderNodeTexImage')
        n.image = picture(tex[k], raw)
        t.links.new(uv.outputs[0], n.inputs[0])
        return n
    diff = img('diff', False)
    t.links.new(diff.outputs[0], b.inputs['Base Color'])
    sep = t.nodes.new('ShaderNodeSeparateColor')
    t.links.new(img('arm').outputs[0], sep.inputs[0])
    nm = t.nodes.new('ShaderNodeNormalMap')
    nm.uv_map = 'uv'
    t.links.new(img('nor').outputs[0], nm.inputs['Color'])
    target = t.nodes.new('ShaderNodeTexImage')
    target.name = 'BAKE'
    MATS[name] = dict(m=m, t=t, b=b, sep=sep, nm=nm, target=target, diff=diff)
    return m


def surface_mode(bake):
    for name, d in MATS.items():
        t, b = d['t'], d['b']
        for k in ('Metallic', 'Roughness', 'Normal'):
            for l in list(b.inputs[k].links):
                t.links.remove(l)
        if name == 'floor':
            t.links.new(d['diff'].outputs[0], b.inputs['Base Color'])
            if not bake:
                dim, gloss = S.FLOOR_LOOK
                mix = t.nodes.get('DIM') or t.nodes.new('ShaderNodeVectorMath')
                mix.name, mix.operation = 'DIM', 'SCALE'
                mix.inputs['Scale'].default_value = dim
                t.links.new(d['diff'].outputs[0], mix.inputs[0])
                t.links.new(mix.outputs[0], b.inputs['Base Color'])
                b.inputs['Specular IOR Level'].default_value = 0.5
                b.inputs['Roughness'].default_value = gloss
                b.inputs['Metallic'].default_value = 0
                t.links.new(d['nm'].outputs[0], b.inputs['Normal'])
                continue
        if bake:
            b.inputs['Metallic'].default_value = 0
            b.inputs['Roughness'].default_value = 1
            b.inputs['Specular IOR Level'].default_value = 0
        else:
            b.inputs['Specular IOR Level'].default_value = 0.5
            t.links.new(d['sep'].outputs['Green'], b.inputs['Roughness'])
            t.links.new(d['sep'].outputs['Blue'], b.inputs['Metallic'])
            t.links.new(d['nm'].outputs[0], b.inputs['Normal'])


GLOWS = {}


def glow_material(name, path):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    uv, i, e, o = (t.nodes.new(k) for k in ('ShaderNodeUVMap', 'ShaderNodeTexImage', 'ShaderNodeEmission', 'ShaderNodeOutputMaterial'))
    uv.uv_map = 'uv'
    i.image = picture(path)
    t.links.new(uv.outputs[0], i.inputs[0])
    t.links.new(i.outputs[0], e.inputs[0])
    t.links.new(e.outputs[0], o.inputs[0])
    GLOWS[name] = e
    return m


def make_object(name, p, n, f, uvs, mats, index=None):
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(p))
    me.vertices.foreach_set('co', (p @ TURN.T).astype(np.float32).ravel())
    k = len(f)
    me.loops.add(k * 3)
    me.loops.foreach_set('vertex_index', f.astype(np.int32).ravel())
    me.polygons.add(k)
    me.polygons.foreach_set('loop_start', np.arange(0, k * 3, 3, dtype=np.int32))
    me.polygons.foreach_set('loop_total', np.full(k, 3, np.int32))
    me.update(calc_edges=True)
    i = f.ravel()
    for key, a in uvs.items():
        layer = me.uv_layers.new(name=key)
        layer.data.foreach_set('uv', np.stack([a[i, 0], 1 - a[i, 1]], 1).astype(np.float32).ravel())
    if n is not None:
        me.polygons.foreach_set('use_smooth', np.ones(k, bool))
        me.normals_split_custom_set_from_vertices((n @ TURN.T).astype(np.float32))
    for m in mats:
        me.materials.append(m)
    if index is not None:
        me.polygons.foreach_set('material_index', index.astype(np.int32))
    me.update()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def hide_from_rays(o):
    o.visible_diffuse = o.visible_glossy = o.visible_transmission = o.visible_shadow = o.visible_volume_scatter = False


LIGHTS = []
GAIN = {}


def add_lights(world):
    for i, l in enumerate(world.lights):
        d = bpy.data.lights.new(f'L{i}', l['kind'])
        d.color = l['color']
        d.energy = l['watts']
        o = bpy.data.objects.new(f'L{i}', d)
        bpy.context.scene.collection.objects.link(o)
        o.location = b3(l['at'])
        o.visible_camera = False
        if l['kind'] == 'AREA':
            d.shape = 'RECTANGLE'
            d.size, d.size_y = l['rect']
            d.spread = math.radians(l['spread'])
            fwd = (b3(l['look']) - o.location).normalized()
            z = -fwd
            x = Vector((1, 0, 0)) if abs(fwd.x) < 0.9 else Vector((0, 1, 0))
            y = z.cross(x).normalized()
            x = y.cross(z).normalized()
            o.rotation_euler = Matrix((x, y, z)).transposed().to_euler()
        elif l['kind'] == 'SUN':
            d.angle = l['size']
            o.rotation_euler = (b3(l['look']) - o.location).to_track_quat('-Z', 'Y').to_euler()
        else:
            d.shadow_soft_size = l['size']
        if l['kind'] == 'SPOT':
            d.spot_size = math.radians(l['spread'])
            d.spot_blend = l.get('blend', 0.8)
            o.rotation_euler = (b3(l['look']) - o.location).to_track_quat('-Z', 'Y').to_euler()
        rig = l.get('rig', 'fixed')
        GAIN.setdefault(rig, 1.0)
        LIGHTS.append(dict(group=l['group'], o=o, watts=l['watts'], rig=rig, share=dict(field=l.get('field', 1.0), surface=l.get('surface', 1.0))))


MODE = ['field']


def burn(*groups, rigs=None):
    for l in LIGHTS:
        on = l['group'] in groups and (rigs is None or l['rig'] in rigs)
        e = l['watts'] * GAIN[l['rig']] * l['share'][MODE[0]]
        l['o'].hide_render = not on or e <= 0
        l['o'].data.energy = e
    if SKY:
        SKY['node'].inputs[1].default_value = SKY['light'] if 'base' in groups and (rigs is None or 'sky' in rigs) else 0.0
    for g in GROUPS:
        GLOWS['lamp_' + g].inputs[1].default_value = S.GLOW_STRENGTH['lamp_' + g] if g in groups else 0.0


def select(o):
    for q in bpy.context.view_layer.objects:
        q.select_set(False)
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def run_bake(o, im, samples, passes=('DIRECT', 'INDIRECT')):
    s = bpy.context.scene
    s.cycles.samples = samples
    select(o)
    r = bpy.ops.object.bake(type='DIFFUSE', pass_filter=set(passes), margin=0, use_clear=True)
    if 'FINISHED' not in r:
        raise RuntimeError('bake failed')
    w, h = im.size
    a = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(a)
    return np.nan_to_num(a.reshape(h, w, 4))


def receiver(name, p, f, uv):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    d, out, target = t.nodes.new('ShaderNodeBsdfDiffuse'), t.nodes.new('ShaderNodeOutputMaterial'), t.nodes.new('ShaderNodeTexImage')
    d.inputs['Color'].default_value = (1, 1, 1, 1)
    t.links.new(d.outputs[0], out.inputs[0])
    t.nodes.active = target
    o = make_object(name, p, None, f, {'light': uv}, [m])
    hide_from_rays(o)
    return o, target


def measure(points, normals, runs, tile=2):
    c, n = np.asarray(points, float), np.asarray(normals, float)
    ref = np.where(np.abs(n[:, 1:2]) < 0.9, np.array([[0, 1.0, 0]]), np.array([[1.0, 0, 0]]))
    a = np.cross(ref, n)
    a /= np.linalg.norm(a, axis=1, keepdims=True)
    b = np.cross(n, a)
    cor = np.array([(0, 0), (1, 0), (1, 1), (0, 1)], float)
    v = (c[:, None] + n[:, None] * 0.001 + (a[:, None] * (2 * cor[None, :, :1] - 1) + b[:, None] * (2 * cor[None, :, 1:] - 1)) * 0.001).reshape(-1, 3)
    m = len(c)
    cols = min(256, m)
    rows = -(-m // cols)
    k = np.arange(m)
    uv = (np.stack([k % cols, k // cols], 1)[:, None] + cor[None]) / (cols, rows)
    f = (k[:, None, None] * 4 + np.array([[0, 1, 2], [0, 2, 3]])[None]).reshape(-1, 3)
    o, target = receiver('probe', v, f, uv.reshape(-1, 2))
    im = bpy.data.images.new('probe', cols * tile, rows * tile, float_buffer=True, is_data=True)
    target.image = im
    out = []
    for g, samples, *rigs in runs:
        burn(g, rigs=rigs[0] if rigs else None)
        q = run_bake(o, im, samples)[::-1]
        out.append(q.reshape(rows, tile, cols, tile, 4).mean((1, 3)).reshape(-1, 4)[:m, :3])
    bpy.data.objects.remove(o, do_unlink=True)
    bpy.data.images.remove(im)
    return out


def calibrate():
    MODE[0] = 'surface'
    for rig, r in S.RIGS.items():
        pts, nrm = zip(*r['pts'])
        (v,) = measure(pts, nrm, [(r['group'], 64, [rig])])
        lum = v @ LUM
        got = float(lum.mean() if r['pct'] is None else np.percentile(lum, r['pct']))
        say('calibration %s %.4f -> %.3f' % (rig, got, r['target']))
        if got <= 1e-6:
            raise RuntimeError(f'calibration of {rig} measured no light')
        GAIN[rig] = r['target'] / got
    MODE[0] = 'field'
    F = getattr(S, 'FILL', None)
    if F:
        fills = [k for k in GAIN if k.startswith('fill')]
        others = [k for k in GAIN if k not in fills]
        pts = [(0, F['y'], z) for z in F['zs']]
        nrm = [(0, 0, 1)] * len(pts)
        runs = [('base', 64, others), ('hall', 64, others)] + [(F['group'], 32, [k]) for k in fills]
        res = [v @ LUM for v in measure(pts, nrm, runs)]
        have = res[0] + res[1]
        A = np.stack(res[2:], 1)
        want = np.array([F['target'](z) for z in F['zs']])
        wt = np.array([F['weight'](z) for z in F['zs']])
        reg = np.eye(len(fills)) * 0.03 * A.max()
        sol, _ = nnls(np.vstack([A * wt[:, None], reg]), np.concatenate([np.maximum(want - have, 0) * wt, np.zeros(len(fills))]))
        for k, g in zip(fills, sol):
            GAIN[k] = float(g)
        say('fill before', [round(float(v), 2) for v in have[::2]])
        say('fill after ', [round(float(v), 2) for v in (have + A @ sol)[::2]])
    say('gains', {k: round(v, 3) for k, v in GAIN.items()})


def survey():
    zs = np.arange(S.GRID['origin'][2], 1.01, 0.5)
    pts = [(0, 1.5, z) for z in zs]
    six = [(0, 0, 1), (0, 0, -1), (0, 1, 0)]
    res = measure(np.repeat(pts, 3, 0), six * len(pts), [(g, 48) for g in GROUPS])
    b, h = [(v @ LUM).reshape(-1, 3) for v in res]
    say('   z    base+Z base-Z base+Y  hall+Z hall-Z hall+Y')
    for z, x, y in zip(zs, b, h):
        say('%6.1f  %6.3f %6.3f %6.3f  %6.3f %6.3f %6.3f' % (z, *x, *y))
    if hasattr(S, 'WALLS'):
        pts, nrm = zip(*S.WALLS)
        MODE[0] = 'surface'
        res = measure(pts, nrm, [(g, 48) for g in GROUPS])
        MODE[0] = 'field'
        for p, x, y in zip(pts, res[0] @ LUM, res[1] @ LUM):
            say('wall %s base %.3f hall %.3f' % (np.round(p, 2).tolist(), x, y))


def read_exr(path):
    im = bpy.data.images.load(path)
    w, h = im.size
    a = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(a)
    bpy.data.images.remove(im)
    return np.nan_to_num(a.reshape(h, w, 4)[::-1, :, :3])


def oidn(a, name):
    h, w = a.shape[:2]
    im = bpy.data.images.new('noisy_' + name, w, h, float_buffer=True, is_data=True)
    im.pixels.foreach_set(np.concatenate([a, np.ones((h, w, 1))], 2).astype(np.float32)[::-1].ravel())
    s = bpy.data.scenes.new('denoise')
    s.render.engine = 'CYCLES'
    c = s.cycles
    c.samples = 1
    c.use_denoising = True
    c.denoiser = 'OPENIMAGEDENOISE'
    c.denoising_input_passes = 'RGB'
    c.pixel_filter_type = 'BOX'
    c.filter_width = 0.01
    c.max_bounces = 0
    asp = w / h
    me = bpy.data.meshes.new('sheet')
    me.from_pydata([(-asp / 2, -.5, 0), (asp / 2, -.5, 0), (asp / 2, .5, 0), (-asp / 2, .5, 0)], [], [(0, 1, 2, 3)])
    me.uv_layers.new(name='uv').data.foreach_set('uv', [0, 0, 1, 0, 1, 1, 0, 1])
    m = bpy.data.materials.new('sheet')
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    i, e, o = t.nodes.new('ShaderNodeTexImage'), t.nodes.new('ShaderNodeEmission'), t.nodes.new('ShaderNodeOutputMaterial')
    i.image = im
    i.interpolation = 'Closest'
    t.links.new(i.outputs[0], e.inputs[0])
    t.links.new(e.outputs[0], o.inputs[0])
    me.materials.append(m)
    s.collection.objects.link(bpy.data.objects.new('sheet', me))
    d = bpy.data.cameras.new('flat')
    d.type = 'ORTHO'
    d.sensor_fit = 'VERTICAL'
    d.ortho_scale = 1
    k = bpy.data.objects.new('flat', d)
    k.location = (0, 0, 1)
    s.collection.objects.link(k)
    s.camera = k
    r = s.render
    r.resolution_x, r.resolution_y, r.resolution_percentage = w, h, 100
    r.image_settings.file_format = 'OPEN_EXR'
    r.image_settings.color_depth = '32'
    r.filepath = os.path.join(TMP, f'clean_{name}.exr')
    bpy.ops.render.render(write_still=True, scene=s.name)
    out = np.maximum(read_exr(r.filepath), 0)
    bpy.data.scenes.remove(s)
    bpy.data.images.remove(im)
    say('denoised', name, 'mean before %.4f after %.4f' % (a.mean(), out.mean()))
    if abs(out.mean() - a.mean()) > 0.25 * a.mean() + 1e-4:
        say('denoiser drifted, using gaussian fallback')
        out = nd.gaussian_filter(a, (1.5, 1.5, 0))
    return out


def spread(a, full):
    idx = nd.distance_transform_edt(~full, return_distances=False, return_indices=True)
    return a[idx[0], idx[1]]


def despeckle(a):
    med = nd.median_filter(a, size=(3, 3, 1))
    return np.minimum(a, med * 3 + 0.02)


def clean_atlas(raw, rects, name, pad=4):
    a = raw[..., :3].copy()
    full = raw[..., 3] > 0.5
    if not full.any():
        full = np.zeros(full.shape, bool)
        for x, y, w, h in rects:
            full[y:y + h, x:x + w] = True
    filled = np.zeros_like(a)
    cover = np.zeros(full.shape, bool)
    small = []
    for x, y, w, h in rects:
        sl = (slice(y, y + h), slice(x, x + w))
        c, m = a[sl], full[sl]
        if not m.any():
            continue
        if not m.all():
            c = spread(c, m)
        if min(w, h) >= 12:
            c = despeckle(c)
        else:
            small.append(sl)
            c = nd.uniform_filter(c, size=(min(5, h), min(5, w), 1), mode='nearest')
        big = (slice(y - pad, y + h + pad), slice(x - pad, x + w + pad))
        filled[big] = np.pad(c, ((pad, pad), (pad, pad), (0, 0)), mode='edge')
        cover[big] = True
    filled = spread(filled, cover)
    out = oidn(filled, name)
    for sl in small:
        out[sl] = filled[sl]
    for x, y, w, h in rects:
        big = (slice(y - pad, y + h + pad), slice(x - pad, x + w + pad))
        out[big] = np.pad(out[y:y + h, x:x + w], ((pad, pad), (pad, pad), (0, 0)), mode='edge')
    return out, full


def bake_atlas(obj, rects, size, samples):
    im = bpy.data.images.new('atlas', size, size, float_buffer=True, alpha=True, is_data=True)
    obj.data.uv_layers['uv'].active_render = True
    obj.data.uv_layers.active = obj.data.uv_layers['light']
    for d in MATS.values():
        d['target'].image = im
        d['t'].nodes.active = d['target']
    res = {}
    MODE[0] = 'surface'
    for g in GROUPS:
        burn(g)
        raw = run_bake(obj, im, samples)[::-1].copy()
        say('baked atlas', g, 'coverage %.2f' % (raw[..., 3] > 0.5).mean())
        res[g], full = clean_atlas(raw, rects, g, 4 if size >= 2048 else 2)
    return res, full


def bake_floor(samples):
    (x0, z0), (x1, z1) = S.FLOOR_MIN, S.FLOOR_MAX
    p = np.array([(x0, 0.002, z0), (x0, 0.002, z1), (x1, 0.002, z1), (x1, 0.002, z0)])
    uv = np.array([(0, 0), (0, 1), (1, 1), (1, 0)], float)
    o, target = receiver('floor_probe', p, np.array([(0, 1, 2), (0, 2, 3)]), uv)
    W, H = S.FLOOR_RES
    im = bpy.data.images.new('floor_probe', W, H, float_buffer=True, is_data=True)
    target.image = im
    xs = x0 + (np.arange(W) + 0.5) / W * (x1 - x0)
    zs = z0 + (np.arange(H) + 0.5) / H * (z1 - z0)
    X, Z = np.meshgrid(xs, zs)
    inside = S.inside(X, Z)
    res = {}
    MODE[0] = 'surface'
    for g in GROUPS:
        burn(g)
        a = run_bake(o, im, samples)[::-1, :, :3].copy()
        res[g] = oidn(despeckle(spread(a, inside)), 'floor_' + g)
        say('baked floor', g)
    bpy.data.objects.remove(o, do_unlink=True)
    return res, inside


def bake_field(world, samples):
    MODE[0] = 'field'
    GRID = S.GRID
    nx, ny, nz = GRID['counts']
    z, y, x = np.meshgrid(np.arange(nz), np.arange(ny), np.arange(nx), indexing='ij')
    pts = np.array(GRID['origin']) + np.stack([x, y, z], -1).reshape(-1, 3) * np.array(GRID['spacing'])
    six = np.array([(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)], float)
    vals = [v.reshape(-1, 6, 3) for v in measure(np.repeat(pts, 6, 0), np.tile(six, (len(pts), 1)), [(g, samples) for g in GROUPS])]
    bad = S.blocked(pts)
    for lo, hi in world.solids:
        bad |= ((pts > lo - 0.02) & (pts < hi + 0.02)).all(1)
    bright = sum(v.sum((1, 2)) for v in vals).reshape(nz, ny, nx)
    bad = bad.reshape(nz, ny, nx) | (bright < nd.median_filter(bright, 3, mode='nearest') * 0.15) | (bright <= 0)
    say('field probes filled from neighbours:', int(bad.sum()))
    res = {}
    for g, v in zip(GROUPS, vals):
        vol = v.reshape(nz, ny, nx, 18).copy()
        ok = ~bad
        while not ok.all():
            wsum = nd.uniform_filter(ok.astype(np.float32), 3, mode='constant')
            acc = nd.uniform_filter(vol * ok[..., None], (3, 3, 3, 1), mode='constant')
            new = ~ok & (wsum > 1e-6)
            vol[new] = acc[new] / wsum[new][:, None]
            ok = ok | new
        res[g] = vol.reshape(-1, 6, 3)
    return res, int(bad.sum())


def encode(a, rng):
    return np.clip(np.round(np.clip(a / rng, 0, 1) ** (1 / POWER) * 255), 0, 255).astype(np.uint8)


def camera(eye, look, size):
    s = bpy.context.scene
    c = bpy.data.cameras.new('cam')
    c.sensor_fit = 'VERTICAL'
    c.angle = math.radians(FOV)
    c.clip_start = 0.05
    o = bpy.data.objects.new('cam', c)
    s.collection.objects.link(o)
    o.location = b3(eye)
    o.rotation_euler = (b3(look) - o.location).to_track_quat('-Z', 'Y').to_euler()
    s.camera = o
    s.render.resolution_x, s.render.resolution_y = size
    s.render.resolution_percentage = 100
    return o


def render(samples, path, fmt='OPEN_EXR'):
    s = bpy.context.scene
    s.cycles.samples = samples
    s.cycles.use_denoising = True
    s.cycles.denoiser = 'OPENIMAGEDENOISE'
    s.render.image_settings.file_format = fmt
    s.render.image_settings.color_mode = 'RGB'
    if fmt == 'OPEN_EXR':
        s.render.image_settings.color_depth = '32'
    s.render.filepath = path
    bpy.ops.render.render(write_still=True)
    s.cycles.use_denoising = False


def tonemap(a, exposure):
    x = a * exposure / 0.6
    mi = np.array([[0.59719, 0.35458, 0.04823], [0.07600, 0.90834, 0.01566], [0.02840, 0.13383, 0.83777]], np.float32)
    mo = np.array([[1.60475, -0.53108, -0.07367], [-0.10208, 1.10813, -0.00605], [-0.00327, -0.07276, 1.07602]], np.float32)
    v = x @ mi.T
    v = (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081)
    return assets.to_srgb(v @ mo.T)


def save_jpg(a, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).save(path, quality=92)


def add_sky(out):
    global SKY
    cfg = S.SKY
    path, rec = skies.fetch(cfg['asset'])
    im = bpy.data.images.load(path)
    w, h = im.size
    a = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(a)
    img = np.nan_to_num(a.reshape(h, w, 4)[::-1, :, :3])
    u = T('skyu', cfg['u'])
    yaw = skies.yaw_for(u)
    seen = skies.window(img, u)
    level = float(np.median(seen @ LUM))
    light = T('sky', cfg['level']) / level
    tint = np.minimum(seen, level * 8).reshape(-1, 3).mean(0)
    bu, bv, _ = skies.brightest(img)
    shipped, strength = skies.ship(path, img, light, u, out)
    if shipped.endswith('.jpg'):
        bpy.data.images.remove(im)
        im = bpy.data.images.load(shipped)
        a = np.empty(w * h * 4, np.float32)
        im.pixels.foreach_get(a)
        img = assets.to_lin(a.reshape(h, w, 4)[::-1, :, :3])
    light = strength
    t = bpy.context.scene.world.node_tree
    bg = t.nodes['Background']
    tc, mp, env = t.nodes.new('ShaderNodeTexCoord'), t.nodes.new('ShaderNodeMapping'), t.nodes.new('ShaderNodeTexEnvironment')
    env.image = im
    mp.inputs['Rotation'].default_value[2] = -yaw
    t.links.new(tc.outputs['Generated'], mp.inputs['Vector'])
    t.links.new(mp.outputs[0], env.inputs[0])
    t.links.new(env.outputs[0], bg.inputs[0])
    SKY = dict(node=bg, light=light, yaw=yaw, img=img, file=os.path.basename(shipped), rec=rec, sun=skies.direction_of(bu, bv, yaw), tint=tint / tint.max())
    say('sky', cfg['asset'], 'yaw', yaw, 'median', round(level, 3), 'intensity', round(light, 3), 'brightest u,v', round(bu, 3), round(bv, 3),
        'dir', SKY['sun'].round(2).tolist(), 'tint', SKY['tint'].round(2).tolist(), 'max', float(img.max()))


def check_sky():
    hidden = [o for o in bpy.context.scene.objects if o.type == 'MESH' and not o.hide_render]
    for o in hidden:
        o.hide_render = True
    burn('base', rigs=['sky'])
    errs = []
    for ang in (0, 70, 160, 250):
        r = math.radians(ang)
        d = np.array([math.cos(r), 0.25, math.sin(r)])
        d /= np.linalg.norm(d)
        cam = camera((0, 50, 0), tuple(np.array((0, 50, 0)) + d), (32, 32))
        cam.data.angle = math.radians(10)
        path = os.path.join(TMP, 'skychk.exr')
        render(4, path)
        got = read_exr(path)[8:24, 8:24].reshape(-1, 3).mean(0) / SKY['light']
        el = math.degrees(math.asin(d[1]))
        want = skies.window(SKY['img'], skies.u_of(d, SKY['yaw']), 2.5, el - 2.5, el + 2.5).reshape(-1, 3).mean(0)
        errs.append(float(abs(got @ LUM - want @ LUM) / max(want @ LUM, 1e-4)))
        say('sky check', ang, got.round(3).tolist(), want.round(3).tolist())
    for o in hidden:
        o.hide_render = False
    if np.median(errs) > 0.2:
        raise RuntimeError('sky orientation in Blender does not match the recorded yaw')
    return max(errs)


def figures(spots):
    cast = json.load(open(os.path.join(assets.ROOT, 'src', 'generated', 'cast.json')))
    pts = [(x, 1.3, z) for z, _, x in spots]
    six = [(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)]
    MODE[0] = 'field'
    cube = sum(measure(np.repeat(pts, 6, 0), six * len(pts), [(g, 64) for g in GROUPS])).reshape(-1, 6, 3)
    objs = []
    for (z, who, x), c in zip(spots, cube):
        im = np.asarray(Image.open(os.path.join(assets.ROOT, 'public', 'cast', who + '.png')).convert('RGBA'), np.float32) / 255
        im = im[:, :im.shape[1] // 3]
        dark = 1 - 0.96 * float(1 - assets.smooth(-6.6, -5.4, z)) if S.NAME == 'corridor' else 1.0
        light = (c[4] + 0.25 * c[2]) * 1.25 * dark + 0.01
        col = assets.to_lin(im[..., :3]) * light
        hgt = 1.72 * cast[who]['scale'][0]
        wid = hgt * cast[who]['aspect']
        img = bpy.data.images.new('fig', im.shape[1], im.shape[0], float_buffer=True, alpha=True)
        img.pixels.foreach_set(np.concatenate([col, im[..., 3:]], -1)[::-1].astype(np.float32).ravel())
        m = bpy.data.materials.new('fig')
        m.use_nodes = True
        t = m.node_tree
        t.nodes.clear()
        tx, e, tr, mx, o = (t.nodes.new(k) for k in ('ShaderNodeTexImage', 'ShaderNodeEmission', 'ShaderNodeBsdfTransparent', 'ShaderNodeMixShader', 'ShaderNodeOutputMaterial'))
        tx.image = img
        t.links.new(tx.outputs[0], e.inputs[0])
        t.links.new(tx.outputs[1], mx.inputs[0])
        t.links.new(tr.outputs[0], mx.inputs[1])
        t.links.new(e.outputs[0], mx.inputs[2])
        t.links.new(mx.outputs[0], o.inputs[0])
        p = np.array([(x - wid / 2, 0, z), (x + wid / 2, 0, z), (x + wid / 2, hgt, z), (x - wid / 2, hgt, z)])
        ob = make_object('fig', p, None, np.array([(0, 1, 2), (0, 2, 3)]), {'uv': np.array([(0, 1), (1, 1), (1, 0), (0, 0)], float)}, [m])
        hide_from_rays(ob)
        objs.append(ob)
    return objs


def shot(path, size, samples, *groups, view=(EYE, LOOK)):
    MODE[0] = 'surface'
    burn(*groups)
    camera(view[0], view[1], size)
    tmp = os.path.join(TMP, 'shot.exr')
    render(samples, tmp)
    a = read_exr(tmp)
    save_jpg(tonemap(a, T('exp', S.EXPOSURE)), path)
    return a


def regions(a):
    h, w = a.shape[:2]
    lum = a @ LUM
    cab = np.concatenate([lum[h // 5:4 * h // 5, w // 20:w // 5].ravel(), lum[h // 5:4 * h // 5, 3 * w // 4:19 * w // 20].ravel()])
    mid = lum[h // 4:3 * h // 4, w // 3:3 * w // 5]
    return dict(cabin=round(float(cab.mean()), 4), opening=round(float(mid.mean()), 4), frame=round(float(lum.mean()), 4))


def main():
    global S
    ap = argparse.ArgumentParser()
    ap.add_argument('--set', default='corridor', choices=list(MODULES))
    ap.add_argument('--preview', action='store_true')
    ap.add_argument('--draft', action='store_true')
    ap.add_argument('--size', type=int, default=2048)
    ap.add_argument('--samples', type=int, default=64)
    ap.add_argument('--budget', type=float, default=300)
    ap.add_argument('--tag', default='')
    ap.add_argument('--work', default=os.path.join(assets.ROOT, 'work'))
    args = ap.parse_args()
    S = importlib.import_module(MODULES[args.set])
    work = os.path.join(args.work, args.set)
    os.makedirs(work, exist_ok=True)
    out = os.path.join(assets.ROOT, 'public', S.OUT)
    if args.preview:
        out = TMP
    if args.draft:
        out = os.path.join(work, 'draft')
        args.size, args.samples = 1024, 16
    world = S.build()
    tex, glow, credits = assets.prepare(S.NAME, out, set(world.parts))
    tex.update(world.models)
    credits += list(world.credits.values())
    say('textures ready')
    tiles = {k: v['tile'] for k, v in assets.materials(S.NAME).items()}
    meshes, rects, density = geo.pack(world, tiles, args.size, pad=4 if args.size >= 2048 else 2)
    say('charts', len(rects), 'texels/m %.1f' % density, 'triangles', sum(len(m['f']) + len(m['back']) for m in meshes.values()))

    setup()
    names = [k for k in meshes if k not in glow]
    off, fs, idx = 0, [], []
    for i, k in enumerate(names):
        fs.append(meshes[k]['f'] + off)
        idx.append(np.full(len(meshes[k]['f']), i))
        off += len(meshes[k]['p'])
    cat = lambda key: np.concatenate([meshes[k][key] for k in names])
    obj = make_object('world', cat('p'), cat('n'), np.concatenate(fs), {'uv': cat('uv'), 'light': cat('l')}, [material(k, tex[k]) for k in names], np.concatenate(idx))
    for k in glow:
        m = meshes[k]
        hide_from_rays(make_object(k, m['p'], m['n'], m['f'], {'uv': m['uv']}, [glow_material(k, glow[k])]))
    x0, z0, x1, z1 = S.GROUND
    fp = np.array([(x0, 0, z0), (x0, 0, z1), (x1, 0, z1), (x1, 0, z0)])
    fmat = material('floor', tex['floor'])
    make_object('floor', fp, None, np.array([(0, 1, 2), (0, 2, 3)]), {'uv': np.stack([fp[:, 0], -fp[:, 2]], 1) / assets.SETS[S.NAME]['tile']}, [fmat])
    sky_err = None
    if hasattr(S, 'SKY'):
        add_sky(out)
        credits.append(SKY['rec'])
        S.daylight(world, SKY)
        sky_err = check_sky()
    add_lights(world)
    surface_mode(True)
    MODE[0] = 'field'
    calibrate()
    exposure = T('exp', S.EXPOSURE)

    if args.preview and T('quick', 0):
        surface_mode(False)
        say('regions', regions(shot(os.path.join(work, f'preview{args.tag}.jpg'), (960, 540), 24, *GROUPS)))
        return
    if args.preview:
        survey()
        figs = figures(S.FIGURES)
        for f in figs:
            f.hide_render = True
        surface_mode(False)
        tag = args.tag
        a = shot(os.path.join(work, f'preview{tag}.jpg'), (960, 540), 32, *GROUPS)
        say('regions', regions(a))
        for f in figs:
            f.hide_render = False
        shot(os.path.join(work, f'figures{tag}.jpg'), (960, 540), 24, *GROUPS)
        for f in figs:
            f.hide_render = True
        shot(os.path.join(work, f'base{tag}.jpg'), (640, 360), 16, 'base')
        for i, v in enumerate(getattr(S, 'VIEWS', [])):
            shot(os.path.join(work, f'view{i}{tag}.jpg'), (640, 360), 16, *GROUPS, view=v)
        return

    im = bpy.data.images.new('timing', 256, 256, float_buffer=True, alpha=True, is_data=True)
    obj.data.uv_layers.active = obj.data.uv_layers['light']
    for d in MATS.values():
        d['target'].image = im
        d['t'].nodes.active = d['target']
    samples = args.samples
    if not args.draft:
        MODE[0] = 'surface'
        burn('hall' if not SKY else 'base')
        t = time.time()
        run_bake(obj, im, 4)
        t1 = time.time()
        run_bake(obj, im, 36)
        per = max((time.time() - t1) - (t1 - t), 0.05) / 32 * (args.size / 256) ** 2
        samples = int(np.clip(args.budget / 2 / max(per, 1e-3), 24, args.samples))
        say('estimated %.2fs per sample, using %d' % (per, samples))

    atlas, full = bake_atlas(obj, rects, args.size, samples)
    floor, inside = bake_floor(max(samples, 64) if not args.draft else 16)
    field, filled = bake_field(world, 128 if not args.draft else 24)

    ranges, stats = {}, {}
    blob = b''
    for g in GROUPS:
        peak = max(np.percentile(atlas[g][full].max(1), 99.8), np.percentile(floor[g][inside].max(1), 99.8), np.percentile(field[g].reshape(-1, 3).max(1), 99))
        ranges[g] = float(math.ceil(peak * 4) / 4)
        Image.fromarray(encode(atlas[g], ranges[g])).save(os.path.join(out, f'light_{g}.webp'), quality=95, method=4)
        Image.fromarray(encode(floor[g], ranges[g])).save(os.path.join(out, f'floor_{g}.webp'), quality=95, method=4)
        blob += encode(field[g], ranges[g]).tobytes()
        stats[g] = dict(atlas_p50_p95_p99=[round(float(v), 3) for v in np.percentile(atlas[g][full] @ LUM, [50, 95, 99])],
                        floor_p50_p95=[round(float(v), 3) for v in np.percentile(floor[g][inside] @ LUM, [50, 95])],
                        field_mean_max=[round(float((field[g] @ LUM).mean()), 3), round(float((field[g] @ LUM).max()), 3)])
    nx, ny, nz = S.GRID['counts']
    assert len(blob) == nx * ny * nz * 36
    open(os.path.join(out, 'field.bin'), 'wb').write(blob)
    W, H = S.FLOOR_RES
    row = lambda z: int((z - S.FLOOR_MIN[1]) / (S.FLOOR_MAX[1] - S.FLOOR_MIN[1]) * H)
    col = int((0 - S.FLOOR_MIN[0]) / (S.FLOOR_MAX[0] - S.FLOOR_MIN[0]) * W)
    stats['floor_profile'] = {str(z): {g: round(float(floor[g][row(z), col] @ LUM), 3) for g in GROUPS} for z in S.PROFILE}
    say(json.dumps(stats), ranges)

    surface_mode(False)
    docs = work if args.draft else os.path.join(assets.ROOT, 'docs')
    a = shot(os.path.join(docs, S.PREVIEW), (1280, 720), 64 if not args.draft else 24, *GROUPS)
    stats['regions'] = regions(a)
    shot(os.path.join(work, 'preview_base.jpg'), (640, 360), 32, 'base')
    figs = figures(S.FIGURES)
    shot(os.path.join(work, 'figures.jpg'), (1280, 720), 32, *GROUPS)
    for f in figs:
        f.hide_render = True

    MODE[0] = 'surface'
    burn(*GROUPS)
    cam = camera((0, 1.4, 1.0), (5, 1.4, 1.0), (1024, 512))
    cam.data.type = 'PANO'
    cam.data.panorama_type = 'EQUIRECTANGULAR'
    render(32, os.path.join(out, 'env.hdr'), 'HDR')
    say('env done')

    tris = geo.write_glb(os.path.join(out, 'world.glb'), meshes, tex, glow, S.GLOW_STRENGTH)
    meta = {'range': ranges, 'power': POWER, 'grid': S.GRID, 'floor': {'min': list(S.FLOOR_MIN), 'max': list(S.FLOOR_MAX), 'tile': assets.SETS[S.NAME]['tile']},
            'lamps': [[round(float(c), 3) for c in l] for l in S.LAMPS], 'exposure': exposure, 'samples': samples, 'resolution': args.size, 'triangles': tris, 'hash': script_hash()}
    if SKY:
        meta['sky'] = {'file': SKY['file'], 'yaw': SKY['yaw'], 'intensity': SKY['light']}
        meta['exit'] = S.EXIT
    json.dump(meta, open(os.path.join(out, 'bake.json'), 'w'), indent=1)
    report = dict(stats=stats, gains=GAIN, texels_per_metre=density, charts=len(rects), coverage=float(full.mean()), filled=filled,
                  materials=len(meshes), seconds=time.time() - T0, credits=credits, sky_error=sky_err,
                  sky_light=SKY['light'] if SKY else None, meta=meta)
    json.dump(report, open(os.path.join(work, 'report.json'), 'w'), indent=1)
    print('REPORT ' + json.dumps(report), flush=True)
    say('done')


main()
