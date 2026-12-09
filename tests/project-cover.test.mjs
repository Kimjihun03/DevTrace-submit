import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { normalizeProjectCover } from '../apps/web/src/lib/normalize-project-cover.ts';
import { readBodyBytes } from '../apps/web/src/lib/validation.ts';
import { maxCoverBytes } from '../apps/web/src/lib/project-cover.ts';

const raster = { create: { width: 32, height: 18, channels: 3, background: '#acefc3' } };
const endpoint = 'http://localhost/api/cover';

test('cover decodes each supported raster format and stores a fresh WebP', async () => {
  for (const format of ['jpeg', 'png', 'webp']) {
    const source = await sharp(raster).toFormat(format).toBuffer();
    const normalized = await normalizeProjectCover(source, format === 'jpeg' ? 'jpg' : format, `image/${format}`);
    const metadata = await sharp(normalized).metadata();
    assert.equal(metadata.format, 'webp');
    assert.equal(metadata.width, 32);
    assert.equal(metadata.height, 18);
    assert.equal(metadata.exif, undefined);
  }
});

test('cover rejects disguised, invalid, truncated and unsupported data', async () => {
  const png = await sharp(raster).png().toBuffer();
  const jpg = await sharp(raster).jpeg().toBuffer();
  for (const [data, extension, mime] of [
    [Buffer.from('<svg/>'), 'png', 'image/png'], [png, 'jpg', 'image/jpeg'],
    [png, 'png', 'image/jpeg'], [jpg.subarray(0, 20), 'jpg', 'image/jpeg'],
    [png, 'svg', 'image/png'],
  ]) assert.equal(await normalizeProjectCover(data, extension, mime), null);
});

test('cover accepts a valid JPEG at 4 MiB and rejects an extra byte', async () => {
  const jpg = await sharp(raster).jpeg().toBuffer();
  const segments = [];
  let remaining = 4_194_304 - jpg.length;
  while (remaining > 0) {
    const size = Math.min(64_000, remaining);
    const segment = Buffer.alloc(size);
    segment.writeUInt16BE(0xfffe, 0);
    segment.writeUInt16BE(size - 2, 2);
    segments.push(segment);
    remaining -= size;
  }
  const exact = Buffer.concat([jpg.subarray(0, 2), ...segments, jpg.subarray(2)]);
  const oversized = Buffer.concat([exact, Buffer.from([0])]);
  assert.equal(maxCoverBytes, 4_194_304);
  assert.ok(await normalizeProjectCover(exact, 'jpg', 'image/jpeg'));
  assert.equal(await normalizeProjectCover(oversized, 'jpg', 'image/jpeg'), null);
});

test('cover rejects streaming bodies larger than 4 MiB without Content-Length', async () => {
  const request = new Request(endpoint, { method: 'PUT', duplex: 'half', body: new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(maxCoverBytes));
      controller.enqueue(new Uint8Array(1));
      controller.close();
    },
  }) });
  await assert.rejects(readBodyBytes(request, maxCoverBytes), { status: 413 });
});
