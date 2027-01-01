import os
import numpy as np
import glb
import mesh
import tex
import face
import feet
import look

ORDER = ['walk', 'run', 'idle', 'knock', 'creep', 'lunge']


def pack(m, q=(86, 88, 80)):
    return {'color': glb.encode(m['color'], q[0]), 'normal': glb.encode(tex.pack(m['normal']), q[1]),
            'orm': glb.encode(tex.orm(m['rough'], m['metal'], m.get('ao', 1.0)), q[2])}


def merge_extra(body, maps, extras):
    uv = body.tuv.copy()
    if not extras:
        return uv, maps
    S = look.SIZE
    out = {k: np.zeros((S, S) + maps[k].shape[2:], np.float32) for k in ('color', 'normal', 'rough', 'metal')}
    main = int(S * 0.75)
    for k in out:
        out[k][:main, :main] = tex.resize(maps[k], main)
    sel = look.tris_of(body, 'body')
    uv[sel] = np.clip(uv[sel], 0, 1) * [0.75, 0.75] + [0, 0.25]
    cell = S - main
    for i, (name, e) in enumerate(extras.items()):
        x0, y0 = main, i * cell
        for k in out:
            out[k][y0:y0 + cell, x0:x0 + cell] = tex.resize(e[k], cell)
        sel = look.tris_of(body, name)
        uv[sel] = np.clip(uv[sel], 0.002, 0.998) * 0.25 + [0.75, 0.75 - 0.25 * i]
    out['normal'][main:, :] = [0, 0, 1]
    out['normal'][cell * len(extras):, main:] = [0, 0, 1]
    out['rough'][main:] = 0.7
    return uv, out


def info(body, spec, clips):
    head = body.rig.at('Head')
    eyes = [[round(float(v), 4) for v in e - head] for e in face.eyes(body)]
    out = {'height': round(body.height, 3), 'sex': spec['sex'], 'eyes': eyes, 'prop': spec.get('prop'), 'clips': {}}
    report = {}
    for name in ORDER:
        c = clips[name]
        d = {'duration': round(c.duration, 4)}
        if name in ('walk', 'run', 'creep'):
            d['speed'] = round(float(c.speed), 3)
            d['steps'] = feet.steps(c)
        if name == 'knock':
            d['hits'] = c.meta['hits']
        out['clips'][name] = d
        r = {'source': c.meta.get('source', ''), **d, **feet.measure(body, c)}
        for k in ('cut', 'natural', 'drop', 'note', 'penetration'):
            if k in c.meta:
                v = c.meta[k]
                r[k] = round(float(v), 3) if isinstance(v, (float, np.floating)) else v
        report[name] = r
    return out, report


def write(path, cid, body, maps, clips, extras=None, prop=None):
    g = glb.Glb(cid)
    g.skeleton(body.rig)
    uv, bm = merge_extra(body, maps['body'], extras or {})
    sel = look.tris_of(body, 'body')
    for e in (extras or {}):
        sel = sel | look.tris_of(body, e)
    m, _ = mesh.extract(body, sel, uv)
    g.mesh(f'{cid}_body', m, g.material(f'{cid}_body', pack(bm), occlusion='ao' in bm))
    m, mo = mesh.extract(body, look.tris_of(body, 'head'), morphs=body.morphs)
    g.mesh(f'{cid}_head', m, g.material(f'{cid}_head', pack(maps['head'], (90, 88, 80)), occlusion='ao' in maps['head']), mo)
    if 'hair' in maps:
        hm, mo = maps['hair'], None
        if 'mesh' in hm:
            m, mo = hm['mesh'], hm.get('morphs')
        else:
            hs = look.tris_of(body, 'opacity')
            moves = max(np.abs(d[body.tv[hs]]).max() for d in body.morphs.values()) > 0.001
            m, mo = mesh.extract(body, hs, morphs=body.morphs if moves else None)
        g.mesh(f'{cid}_hair', m, g.material(f'{cid}_hair', pack(hm), mask=hm.get('cutoff', 0.4), double=True), mo)
    if prop:
        g.mesh(f'{cid}_prop', prop['mesh'], g.material(f'{cid}_prop', pack(prop['maps']), occlusion='ao' in prop['maps'],
                                                        mask=prop.get('cutoff'), double=prop.get('double', False)))
    for name in ORDER:
        g.animation(name, clips[name])
    os.makedirs(os.path.dirname(path), exist_ok=True)
    g.save(path)
    return os.path.getsize(path)
