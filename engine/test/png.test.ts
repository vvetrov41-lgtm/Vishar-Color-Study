import { crc32 } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { PNG } from 'pngjs';
import { PPM_300DPI, PngWriter } from '../src/core/png';
import { loadFixture } from './util';

describe('streaming png', () => {
  it('writes rows band by band into a PNG that decodes to the same pixels', async () => {
    const img = loadFixture('landscape'), w = img.w, h = img.h, band = 100;
    const png = new PngWriter(w, h);
    for (let y = 0; y < h; y += band) {
      const rows = Math.min(band, h - y);
      await png.addRows(img.data.subarray(y * w * 4, (y + rows) * w * 4), rows);
    }
    const out = PNG.sync.read(Buffer.from(await (await png.finish()).arrayBuffer()));
    expect([out.width, out.height]).toEqual([w, h]);
    let diff = 0;
    for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) diff += Math.abs(out.data[i * 4 + c] - img.data[i * 4 + c]);
    expect(diff).toBe(0);
  });

  it('refuses to finish with missing rows', async () => {
    const png = new PngWriter(4, 4);
    await png.addRows(new Uint8Array(4 * 4 * 2), 2);
    await expect(png.finish()).rejects.toThrow();
  });

  const build = async (ppm?: number) => {
    const png = new PngWriter(3, 2, ppm === undefined ? {} : { pixelsPerMetre: ppm });
    await png.addRows(new Uint8Array(3 * 2 * 4).fill(77), 2);
    return Buffer.from(await (await png.finish()).arrayBuffer());
  };
  const chunks = (b: Buffer) => {
    const out: { type: string; data: Buffer; ok: boolean }[] = [];
    for (let at = 8; at < b.length;) {
      const n = b.readUInt32BE(at);
      out.push({ type: b.toString('latin1', at + 4, at + 8), data: b.subarray(at + 8, at + 8 + n), ok: crc32(b.subarray(at + 4, at + 8 + n)) === b.readUInt32BE(at + 8 + n) });
      at += 12 + n;
    }
    return out;
  };

  it('writes pHYs 11811 px/m before IDAT with a correct CRC', async () => {
    const c = chunks(await build(PPM_300DPI));
    expect(c.map((x) => x.type)).toEqual(['IHDR', 'pHYs', 'IDAT', 'IEND']);
    expect(c.every((x) => x.ok)).toBe(true);
    expect([c[1].data.readUInt32BE(0), c[1].data.readUInt32BE(4), c[1].data[8], c[1].data.length]).toEqual([11811, 11811, 1, 9]);
  });

  it('writes no pHYs without the option', async () => {
    const plain = await build(), dense = await build(PPM_300DPI);
    expect(chunks(plain).map((x) => x.type)).toEqual(['IHDR', 'IDAT', 'IEND']);
    expect(Buffer.concat([dense.subarray(0, 33), dense.subarray(33 + 21)]).equals(plain)).toBe(true);
  });
});
