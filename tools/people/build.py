import argparse
import json
import os
import sys
import time
import traceback
from multiprocessing import Pool

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fetch
import source
import look
import face
import hands
import export
import glb
import cast
from body import Body

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.environ.get('PEOPLE_OUT', os.path.join(ROOT, 'public', 'people'))
WORK = os.environ.get('PEOPLE_WORK', os.path.join(ROOT, 'work', 'people'))


def load(cid):
    spec = cast.CAST[cid]
    parts = ['body', 'head'] + spec.get('extra', []) + (['opacity'] if spec.get('hair') else [])
    paths = fetch.avatar_files(spec['avatar'], spec['tex'], parts)
    fetch.rocketbox_many(list(paths.values()))
    files = {k: fetch.rocketbox(v) for k, v in paths.items()}
    body = Body(paths['fbx'])
    body.id = cid
    hands.find_tips(body)
    return spec, files, body


def textures(cid, spec, files, body):
    seed = spec['seed']
    reg = look.head_regions(body)
    maps = {'body': look.body_maps(body, files, seed, spec.get('wet', 1.0), spec.get('sat', 0.78)),
            'head': look.head_maps(body, files, reg, seed)}
    if 'opacity' in body.mats and 'opacity_color' in files:
        maps['hair'] = look.hair_maps(files, spec.get('hair_sat', 0.8))
    extras = {e: look.extra_maps(files, e, spec.get('sat', 0.78)) for e in spec.get('extra', []) if e in body.mats}
    return maps, extras, reg


def build(cid):
    t0 = time.time()
    try:
        spec, files, body = load(cid)
        os.makedirs(OUT, exist_ok=True)
        os.makedirs(WORK, exist_ok=True)
        if 'make' in spec:
            maps, extras, prop, clips = spec['make'](body, files, spec)
        else:
            face.build(body, **spec.get('face', {}))
            maps, extras, reg = textures(cid, spec, files, body)
            with open(os.path.join(OUT, f'{cid}_dread.webp'), 'wb') as f:
                f.write(glb.encode(look.dread(body, maps['head'], reg, spec['seed']), 88))
            prop, clips = spec['act'](body)
        info, report = export.info(body, spec, clips)
        size = export.write(os.path.join(OUT, f'{cid}.glb'), cid, body, maps, clips, extras, prop)
        with open(os.path.join(WORK, f'{cid}.json'), 'w') as f:
            json.dump({'info': info, 'report': report, 'size': size, 'avatar': spec['avatar']}, f, indent=1)
        lines = [f'{cid}: {size / 1e6:.2f} MB in {time.time() - t0:.0f}s']
        for k, r in report.items():
            lines.append(f'  {k:6s} ' + ' '.join(f'{a}={b}' for a, b in r.items()))
        return '\n'.join(lines)
    except Exception:
        return f'{cid}: FAILED\n' + traceback.format_exc()


def sources(ids):
    rb, st = set(), set()
    for cid in ids:
        for s in cast.CAST[cid].get('uses', []):
            (st if s[0].isupper() else rb).add(s)
    return sorted(rb), sorted(st)


def gather(ids):
    path = os.environ.get('PEOPLE_JSON', os.path.join(ROOT, 'src', 'generated', 'people.json'))
    old = json.load(open(path)) if os.path.exists(path) else {}
    out = {}
    for cid in cast.CAST:
        p = os.path.join(WORK, f'{cid}.json')
        if os.path.exists(p):
            out[cid] = json.load(open(p))['info']
        elif cid in old:
            out[cid] = old[cid]
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w') as f:
        f.write(fmt(out) + '\n')
    with open(fetch.rocketbox('LICENSE.md')) as a, open(os.path.join(OUT, 'LICENSE-rocketbox.txt'), 'w') as b:
        b.write(a.read())


def fmt(v, ind=0):
    pad = '  ' * (ind + 1)
    if isinstance(v, dict):
        if all(not isinstance(x, dict) for x in v.values()) and 'clips' not in v:
            return '{ ' + ', '.join(f'{json.dumps(k)}: {json.dumps(x)}' for k, x in v.items()) + ' }'
        return '{\n' + ',\n'.join(f'{pad}{json.dumps(k)}: {fmt(x, ind + 1)}' for k, x in v.items()) + '\n' + '  ' * ind + '}'
    return json.dumps(v)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('ids', nargs='*')
    ap.add_argument('-j', type=int, default=4)
    args = ap.parse_args()
    ids = args.ids or list(cast.CAST)
    rb, st = sources(ids)
    fetch.rocketbox_many([fetch.anim_file(n) for n in rb])
    need = [s for s in st if not os.path.exists(os.path.join(fetch.CACHE, 'parsed', f'style_{s}.pkl'))]
    if need:
        fetch.style_many(['Frame_Cuts.csv'] + [s + '.bvh' for s in need])
    with Pool(min(8, os.cpu_count())) as pool:
        pool.map(source.anim, rb)
        pool.map(source.style, st)
    with Pool(max(1, min(args.j, len(ids)))) as pool:
        res = pool.map(build, ids, chunksize=1)
    print('\n'.join(res))
    gather(ids)
    if any('FAILED' in r for r in res):
        sys.exit(1)


if __name__ == '__main__':
    main()
