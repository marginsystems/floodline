import io
import os
import struct
import subprocess
import sys
import time
import zipfile
import zlib
from concurrent.futures import ThreadPoolExecutor

COMMIT = '0943055db6ec570bcef9f2c8b41c9e5467c808f9'
ROCKETBOX = f'https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/{COMMIT}/'
STYLE_URL = 'https://zenodo.org/api/records/8127870/files/100STYLE.zip/content'
STYLE_SIZE = 1468515354
CACHE = os.environ.get('PEOPLE_CACHE', '/tmp/people-cache')


def curl(url, dest=None, span=None, tries=8):
    cmd = ['curl', '-sSfL', '--max-time', '900']
    if span:
        cmd += ['-r', f'{span[0]}-{span[1]}']
    if dest:
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        cmd += ['-o', f'{dest}.{os.getpid()}.part']
    for attempt in range(tries):
        r = subprocess.run(cmd + [url], capture_output=True)
        if r.returncode == 0:
            if dest:
                os.replace(f'{dest}.{os.getpid()}.part', dest)
                return dest
            return r.stdout
        if b'404' in r.stderr or attempt == tries - 1:
            raise RuntimeError(f'{url}: {r.stderr.decode(errors="replace").strip()}')
        time.sleep(min(90, (20 if b'429' in r.stderr else 3) * (attempt + 1)))


def rocketbox(path):
    dest = os.path.join(CACHE, 'rb', path)
    return dest if os.path.exists(dest) else curl(ROCKETBOX + path.replace(' ', '%20'), dest)


def rocketbox_many(paths):
    with ThreadPoolExecutor(12) as pool:
        return list(pool.map(rocketbox, paths))


def avatar_files(avatar, prefix, parts):
    group, name = avatar.split('/')
    base = f'Assets/Avatars/{group}/{name}/'
    out = {'fbx': base + f'Export/{name}_facial.fbx'}
    for part in parts:
        kinds = ['color'] if part == 'opacity' else ['color', 'normal', 'specular']
        for kind in kinds:
            out[f'{part}_{kind}'] = base + f'Textures/{prefix}_{part}_{kind}.tga'
    return out


def anim_file(name):
    folder = 'xy' if any(k in name for k in ('_walk_', '_run_')) else 'static'
    return f'Assets/Animations/all_animations_max_motextr_{folder}/{name}.max.fbx'


class Remote(io.RawIOBase):
    def __init__(self, url, size):
        self.url, self.size, self.pos = url, size, 0
        self.tail_at = max(0, size - (4 << 20))
        cached = os.path.join(CACHE, 'style', 'tail.bin')
        if not os.path.exists(cached):
            curl(url, cached, (self.tail_at, size - 1))
        self.tail = open(cached, 'rb').read()

    def seekable(self):
        return True

    def readable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, offset, whence=0):
        self.pos = [offset, self.pos + offset, self.size + offset][whence]
        return self.pos

    def read(self, n=-1):
        n = self.size - self.pos if n < 0 else min(n, self.size - self.pos)
        if n <= 0:
            return b''
        if self.pos >= self.tail_at:
            data = self.tail[self.pos - self.tail_at:self.pos - self.tail_at + n]
        else:
            data = curl(self.url, span=(self.pos, self.pos + n - 1))
        self.pos += len(data)
        return data

    def readinto(self, buffer):
        data = self.read(len(buffer))
        buffer[:len(data)] = data
        return len(data)


_index = None


def style_index():
    global _index
    if _index is None:
        archive = zipfile.ZipFile(Remote(STYLE_URL, STYLE_SIZE))
        _index = {os.path.basename(i.filename): i for i in archive.infolist() if i.filename.startswith('100STYLE/')}
    return _index


def style(name):
    dest = os.path.join(CACHE, 'style', name)
    if os.path.exists(dest):
        return dest
    info = style_index()[name]
    end = min(STYLE_SIZE - 1, info.header_offset + 30 + len(info.filename) + 1024 + info.compress_size)
    for attempt in range(4):
        raw = curl(STYLE_URL, span=(info.header_offset, end))
        try:
            n, m = struct.unpack('<HH', raw[26:30])
            body = raw[30 + n + m:30 + n + m + info.compress_size]
            data = zlib.decompress(body, -15) if info.compress_type == 8 else body
            if zlib.crc32(data) != info.CRC:
                raise ValueError('crc')
            break
        except (ValueError, zlib.error, struct.error):
            if attempt == 3:
                raise
            time.sleep(15)
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    with open(dest + '.part', 'wb') as f:
        f.write(data)
    os.replace(dest + '.part', dest)
    return dest


def style_many(names):
    missing = [n for n in names if not os.path.exists(os.path.join(CACHE, 'style', n))]
    if missing:
        style_index()
        with ThreadPoolExecutor(2) as pool:
            list(pool.map(style, missing))
    return [style(n) for n in names]


if __name__ == '__main__':
    style_many(sys.argv[1:])
