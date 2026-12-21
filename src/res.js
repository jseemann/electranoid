// Reads ENOID.RES, the original resource archive, and decodes its
// image format (the 3-bit opcode compressor in segment 0C52:15D3).

export class Resources {
  constructor(buffer) {
    this.bytes = new Uint8Array(buffer);
    this.dir = new Map();
    const d = this.bytes;
    const n = d[0] | (d[1] << 8);
    let p = 2;
    for (let i = 0; i < n; i++) {
      const len = d[p];
      let name = '';
      for (let k = 0; k < len; k++) name += String.fromCharCode(d[p + 1 + k]);
      const off = d[p + 13] | (d[p + 14] << 8) | (d[p + 15] << 16) | (d[p + 16] << 24);
      const size = d[p + 17] | (d[p + 18] << 8) | (d[p + 19] << 16) | (d[p + 20] << 24);
      this.dir.set(name.toUpperCase(), { off, size, type: d[p + 21] });
      p += 22;
    }
  }
  file(name) {
    const e = this.dir.get(name.toUpperCase());
    if (!e) throw new Error(`Resource file "${name}" not found.`);
    return this.bytes.subarray(e.off, e.off + e.size);
  }
  has(name) { return this.dir.has(name.toUpperCase()); }

  // Pascal-style text records: [len][chars...] where chars end with NUL.
  lines(name) {
    const d = this.file(name), out = [];
    let p = 0;
    while (p < d.length) {
      const n = d[p];
      let s = '';
      for (let k = 0; k < n; k++) { const c = d[p + 1 + k]; if (c) s += String.fromCharCode(c); }
      out.push(s); p += 1 + n;
    }
    return out;
  }

  // Level map: 14 columns x 17 rows, stored column-major.
  level(n) {
    return this.file('LEVEL' + String(n).padStart(3, '0') + '.RMP').slice();
  }
}

// Image file (SPF single frame, MPF/ANI multiple delta frames).
export class Picture {
  constructor(bytes) {
    this.d = bytes;
    this.hasPalette = bytes[0] !== 0;
    this.frameCount = bytes[1] + 1;
    this.pos = 4;
    this.palette = null;
    if (this.hasPalette) { this.palette = bytes.slice(4, 4 + 768); this.pos += 768; }
    this.start = this.pos;
    this.frame = 0;
  }
  rewind() { this.pos = this.start; this.frame = 0; }
  // Decode the next frame into buf (Uint8Array(64000)). Skip opcodes leave
  // existing pixels alone, which is how the delta frames work.
  decodeInto(buf) {
    const d = this.d;
    let pos = this.pos, di = 0;
    while (di < 0xfa00) {
      const b = d[pos], op = b >> 5;
      switch (op) {
        case 0: { const n = (b & 0x1f) + 1; buf.set(d.subarray(pos + 1, pos + 1 + n), di); pos += 1 + n; di += n; break; }
        case 1: { const n = (((b << 8) | d[pos + 1]) & 0x1fff) + 1; pos += 2; di += n; break; }
        case 2: { di += (b & 0x1f) + 1; pos += 1; break; }
        case 3: {
          const n = ((b << 8) | d[pos + 1]) & 0x1fff; const lo = d[pos + 2], hi = d[pos + 3]; pos += 4;
          for (let k = 0; k < n; k++) { buf[di++] = lo; buf[di++] = hi; }
          break;
        }
        case 4: { const n = (((b << 8) | d[pos + 1]) & 0x1fff) + 1; buf.fill(d[pos + 2], di, di + n); pos += 3; di += n; break; }
        case 5: { const n = (b & 0x1f) + 1; buf.fill(d[pos + 1], di, di + n); pos += 2; di += n; break; }
        case 6: {
          const dist = (((b << 8) | d[pos + 1]) & 0x1fff) + 1, n = d[pos + 2] + 1; pos += 3;
          for (let k = 0; k < n; k++, di++) buf[di] = buf[di - dist];
          break;
        }
        default: {
          const n = (b & 0x1f) + 1, src = d[pos + 1] | (d[pos + 2] << 8); pos += 3;
          for (let k = 0; k < n; k++) buf[di++] = buf[src + k];
          break;
        }
      }
    }
    this.pos = pos;
    this.frame++;
  }
}
