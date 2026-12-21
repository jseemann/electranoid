"""Pull the data the web port needs out of the original ENOID.EXE.

Writes data/exe.json: embedded fonts, FM instrument registers, and the
initialized data segment (ball angle tables, enemy door positions, etc).
Offsets were found by disassembling the executable.
"""
import base64, json, struct, sys, os

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
exe = open(os.path.join(root, 'original', 'ENOID.EXE'), 'rb').read()
hdr = struct.unpack_from('<14H', exe, 0)
img = exe[hdr[4] * 16:]

def lin(seg, off):
    return seg * 16 + off

def font(seg, off):
    a = lin(seg, off)
    w, h = img[a + 0x40], img[a + 0x41]
    size = 0x42 + 0x80 + 128 * w * h
    blob = img[a:a + size]
    return {
        'name': blob[:0x40].split(b'\0')[0].decode('latin1'),
        'bytesPerRow': w, 'height': h,
        'widths': list(blob[0x42:0xc2]),
        'glyphs': base64.b64encode(blob[0xc2:]).decode(),
    }

fonts = {
    'small': font(0x973, 0x189b),
    'default': font(0x973, 0x1c5d),
    'stop': font(0x973, 0x219f),
    'wrapper': font(0x000, 0x3fcc),
}

# SBI instruments for sound effects (voices 5..15), see seg 0928.
sbi_offsets = [0x268, 0x29c, 0x2d0, 0x304, 0x338, 0x36b, 0x39f, 0x3d3, 0x407, 0x43b, 0x46f]
instruments = []
for off in sbi_offsets:
    a = lin(0x928, off)
    assert img[a:a + 4] == b'SBI\x1a', hex(off)
    instruments.append(list(img[a + 36:a + 52]))

ds = img[lin(0x1255, 0):]

json.dump({
    'fonts': fonts,
    'sfxInstruments': instruments,
    'dataSegment': base64.b64encode(ds).decode(),
}, open(os.path.join(root, 'data', 'exe.json'), 'w'))
print('fonts', {k: (v['name'], v['bytesPerRow'], v['height']) for k, v in fonts.items()})
