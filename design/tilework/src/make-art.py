#!/usr/bin/env python3
"""Makes the light table-art masks in art/mask/ from the originals in art/.

The originals are cream line work on flat teal. Here the lines become an alpha
mask (white, with the line strength as alpha), so the page can tint the art and
let the cloth colour show around it. Needs macOS `sips` and `cwebp`.
Run: python3 design/tilework/src/make-art.py
"""
import os, struct, subprocess, sys, tempfile, zlib

HERE = os.path.dirname(os.path.abspath(__file__))
SIZE = int(sys.argv[1]) if len(sys.argv) > 1 else 640   # longest side, px
NAMES = ['hokm', 'shelem', 'spades', 'poker', 'charbarg', 'twenty-one']

def read_png(path):
    d = open(path, 'rb').read()
    pos, idat = 8, b''
    while pos < len(d):
        n, kind = struct.unpack('>I4s', d[pos:pos + 8])
        body = d[pos + 8:pos + 8 + n]
        pos += 12 + n
        if kind == b'IHDR':
            w, h, depth, ctype, _, _, lace = struct.unpack('>IIBBBBB', body)
            assert depth == 8 and ctype in (2, 6) and lace == 0, 'unsupported PNG'
        elif kind == b'IDAT':
            idat += body
    bpp = 3 if ctype == 2 else 4
    raw, stride = zlib.decompress(idat), w * bpp
    rows, prev = [], bytearray(stride)
    for y in range(h):
        f = raw[y * (stride + 1)]
        line = bytearray(raw[y * (stride + 1) + 1:(y + 1) * (stride + 1)])
        if f == 1:
            for i in range(bpp, stride): line[i] = (line[i] + line[i - bpp]) & 255
        elif f == 2:
            for i in range(stride): line[i] = (line[i] + prev[i]) & 255
        elif f == 3:
            for i in range(stride): line[i] = (line[i] + ((line[i - bpp] if i >= bpp else 0) + prev[i]) // 2) & 255
        elif f == 4:
            for i in range(stride):
                a = line[i - bpp] if i >= bpp else 0
                b = prev[i]
                c = prev[i - bpp] if i >= bpp else 0
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                line[i] = (line[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        rows.append(line)
        prev = line
    return w, h, bpp, rows

def write_rgba(path, w, h, alpha_rows):
    def chunk(kind, body):
        return struct.pack('>I', len(body)) + kind + body + struct.pack('>I', zlib.crc32(kind + body) & 0xffffffff)
    raw = bytearray()
    for row in alpha_rows:
        raw.append(0)
        for a in row:
            raw += bytes((255, 255, 255, a))
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) +
                           chunk(b'IDAT', zlib.compress(bytes(raw), 6)) + chunk(b'IEND', b''))

os.makedirs(os.path.join(HERE, 'art', 'mask'), exist_ok=True)
tmp = tempfile.mkdtemp()
for name in NAMES:
    small = os.path.join(tmp, name + '.png')
    subprocess.run(['sips', '-Z', str(SIZE), os.path.join(HERE, 'art', name + '.png'), '--out', small], check=True, capture_output=True)
    w, h, bpp, rows = read_png(small)
    # the red channel separates cream lines from the teal ground best
    reds = sorted(v for row in rows[::7] for v in row[0::bpp][::7])
    ground, line = reds[len(reds) // 4], reds[int(len(reds) * 0.995)]
    lo, hi = ground + (line - ground) * 0.14, ground + (line - ground) * 0.92
    alpha = [[max(0, min(255, int(round((v - lo) * 255 / (hi - lo))))) for v in row[0::bpp]] for row in rows]
    rgba = os.path.join(tmp, name + '-a.png')
    write_rgba(rgba, w, h, alpha)
    out = os.path.join(HERE, 'art', 'mask', name + '.webp')
    subprocess.run(['cwebp', '-quiet', '-q', '50', '-alpha_q', '55', '-m', '6', rgba, '-o', out], check=True)
    cover = sum(sum(r) for r in alpha) / (255.0 * w * h)
    print('%-11s %4dx%-4d ground %3d line %3d  ink %4.1f%%  %6.1f KB' % (name, w, h, ground, line, cover * 100, os.path.getsize(out) / 1024.0))
