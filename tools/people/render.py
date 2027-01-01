import json
import math
import os
import sys
from multiprocessing import Pool

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.environ.get('PEOPLE_OUT', os.path.join(ROOT, 'public', 'people'))
WORK = os.environ.get('PEOPLE_WORK', os.path.join(ROOT, 'work', 'people'))


def scene_for(cid):
    import bpy
    from source import quiet
    bpy.ops.wm.read_factory_settings(use_empty=True)
    with quiet():
        bpy.ops.import_scene.gltf(filepath=os.path.join(OUT, f'{cid}.glb'))
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 4
    sc.cycles.transparent_max_bounces = 16
    sc.render.threads_mode = 'FIXED'
    sc.render.threads = int(os.environ.get('PEOPLE_THREADS', '2'))
    sc.view_settings.view_transform = 'AgX'
    sc.view_settings.look = 'AgX - Medium High Contrast'
    sc.render.fps = 30
    w = bpy.data.worlds.new('w')
    sc.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs[0].default_value = (0.32, 0.36, 0.42, 1)
    bg.inputs[1].default_value = 0.35
    arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    for o in bpy.data.objects:
        if o.type == 'MESH' and not o.find_armature():
            o.hide_render = True
    return bpy, sc, arm


def light(bpy, sc, at, target, energy, size, color=(1, 1, 1)):
    from mathutils import Vector
    l = bpy.data.lights.new('l', 'AREA')
    l.energy, l.size, l.color = energy, size, color
    o = bpy.data.objects.new('l', l)
    sc.collection.objects.link(o)
    o.location = at
    o.rotation_euler = (Vector(target) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
    return o


def camera(bpy, sc, at, target, lens):
    from mathutils import Vector
    c = bpy.data.objects.new('c', bpy.data.cameras.new('c'))
    sc.collection.objects.link(c)
    sc.camera = c
    c.data.lens = lens
    c.data.sensor_fit = 'VERTICAL'
    c.data.sensor_height = 24
    c.location = at
    c.rotation_euler = (Vector(target) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
    return c


def play(bpy, sc, arm, clip, phase):
    ad = arm.animation_data
    act = next(a for a in bpy.data.actions if a.name == clip or a.name.startswith(clip + '_') or a.name.split('|')[0] == clip)
    for t in ad.nla_tracks:
        t.mute = True
    ad.action = act
    if hasattr(ad, 'action_slot') and act.slots:
        ad.action_slot = act.slots[0]
    a, b = act.frame_range
    f = a + (b - a) * phase
    sc.frame_set(int(f), subframe=f - int(f))
    bpy.context.view_layer.update()


def shoot(bpy, sc, path, w, h, samples):
    sc.render.resolution_x, sc.render.resolution_y = w, h
    sc.render.resolution_percentage = 100
    sc.cycles.samples = samples
    sc.render.filepath = path
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    from source import quiet
    with quiet():
        bpy.ops.render.render(write_still=True)
    return Image.open(path).convert('RGBA')


def backdrop(w, h, top=(38, 44, 50), bottom=(12, 14, 16)):
    y, x = np.mgrid[0:h, 0:w] / np.array([h, w])[:, None, None]
    g = np.array(top) * (1 - y[..., None]) + np.array(bottom) * y[..., None]
    v = 1 - 0.5 * np.clip(((x - 0.5) ** 2 + (y - 0.4) ** 2) * 2.2, 0, 1)
    return Image.fromarray((g * v[..., None]).astype(np.uint8)).convert('RGBA')


def one(cid):
    info = json.load(open(os.path.join(WORK, f'{cid}.json')))['info']
    bpy, sc, arm = scene_for(cid)
    from mathutils import Vector
    sc.render.film_transparent = True

    pb = arm.pose.bones['Head']

    def head_at(phase):
        play(bpy, sc, arm, 'idle', phase)
        return arm.matrix_world @ pb.matrix @ pb.bone.matrix_local.inverted()

    def tilt(M):
        R = M.to_3x3().normalized()
        return (R @ Vector((0, -1, 0))).angle(Vector((0, -1, 0))) + abs((R @ Vector((1, 0, 0))).z)
    phases = [i / 24 for i in range(24)]
    M = head_at(min(phases, key=lambda p: tilt(head_at(p))))
    R = M.to_3x3().normalized()
    fwd = (R @ Vector((0, -1, 0))).normalized()
    upv = (R @ Vector((0, 0, 1))).normalized()
    side = fwd.cross(upv).normalized()
    rest = pb.bone.head_local
    eyes = [M @ (rest + Vector((e[0], -e[2], e[1]))) for e in info['eyes']]
    mid = (eyes[0] + eyes[1]) / 2
    target = mid - upv * 0.02
    flat = Vector((fwd.x, fwd.y, 0)).normalized()
    cam_dir = (flat * 0.7 + fwd * 0.3).normalized()
    gain = 1.5 if cid == 'stalker' else 1.0
    lights = [light(bpy, sc, target + cam_dir * 1.0 + side * 0.7 + upv * 0.6, target, 28 * gain, 0.8, (1.0, 0.95, 0.9)),
              light(bpy, sc, target + cam_dir * 1.0 - side * 0.9, target, 7, 1.0, (0.75, 0.85, 1.0)),
              light(bpy, sc, target - cam_dir * 0.8 - side * 0.6 + upv * 0.5, target, 25, 0.5, (0.7, 0.8, 1.0))]
    cam = camera(bpy, sc, target + cam_dir * 1.3, target, 24 / (0.41 / 1.3))
    if cid != 'stalker':
        from mathutils import Matrix
        back = cam_dir
        right = upv.cross(back).normalized()
        cam.rotation_euler = Matrix((right, back.cross(right), back)).transposed().to_euler()
    img = shoot(bpy, sc, os.path.join(WORK, f'{cid}_face.png'), 384, 480, 48)
    out = Image.alpha_composite(backdrop(384, 480), img).convert('RGB').resize((192, 240), Image.LANCZOS)
    out.save(os.path.join(OUT, f'{cid}_face.webp'), 'WEBP', quality=88, method=6)
    for o in lights + [cam]:
        bpy.data.objects.remove(o)

    play(bpy, sc, arm, 'walk', 0.08)
    hips = arm.matrix_world @ arm.pose.bones['Hips'].head
    tgt = Vector((hips.x, hips.y, 1.05))
    ang = math.radians(28)
    d = Vector((math.sin(ang), -math.cos(ang), 0.06))
    light(bpy, sc, tgt + Vector((2.0, -3.0, 2.5)), tgt, 420, 2.5, (1.0, 0.95, 0.9))
    light(bpy, sc, tgt + Vector((-3.0, -2.0, 0.5)), tgt, 120, 3, (0.75, 0.85, 1.0))
    light(bpy, sc, tgt + Vector((-1.5, 3.0, 2.0)), tgt, 350, 1.5, (0.7, 0.8, 1.0))
    camera(bpy, sc, tgt + d * 7, tgt, 24 / (2.45 / 7))
    shoot(bpy, sc, os.path.join(WORK, f'{cid}_full.png'), 400, 760, 32)
    return cid


def sheet(ids, path):
    tiles = []
    for cid in ids:
        im = Image.open(os.path.join(WORK, f'{cid}_full.png')).convert('RGBA')
        tiles.append((cid, im))
    w, h = 300, 760
    cols = len(tiles)
    bg = backdrop(w * cols, h + 40, (52, 58, 64), (20, 22, 25))
    floor = Image.new('RGBA', bg.size, (0, 0, 0, 0))
    ImageDraw.Draw(floor).rectangle([0, int(h * 0.86), bg.width, bg.height], fill=(0, 0, 0, 70))
    bg = Image.alpha_composite(bg, floor)
    try:
        font = ImageFont.load_default(size=22)
    except TypeError:
        font = ImageFont.load_default()
    for i, (cid, im) in enumerate(tiles):
        layer = Image.new('RGBA', bg.size, (0, 0, 0, 0))
        layer.paste(im, (i * w - (im.width - w) // 2, 0))
        bg = Image.alpha_composite(bg, layer)
        d = ImageDraw.Draw(bg)
        tw = d.textlength(cid, font=font)
        d.text((i * w + (w - tw) / 2, h + 4), cid, fill=(200, 205, 210), font=font)
    bg.convert('RGB').save(path, 'JPEG', quality=88)


if __name__ == '__main__':
    import cast
    ids = sys.argv[1:] or list(cast.CAST)
    with Pool(min(4, len(ids))) as p:
        for cid in p.imap(one, ids):
            print('rendered', cid, flush=True)
    every = [c for c in cast.CAST if os.path.exists(os.path.join(WORK, f'{c}_full.png'))]
    if len(every) == len(cast.CAST):
        sheet(every, os.environ.get('PEOPLE_SHEET', os.path.join(ROOT, 'docs', 'people.jpg')))
