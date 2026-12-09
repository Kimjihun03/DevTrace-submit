import sharp from 'sharp';
import { maxCoverBytes } from './project-cover.ts';

export async function normalizeProjectCover(bytes: Uint8Array, extension: string, contentType: string) {
  if (bytes.byteLength > maxCoverBytes) return null;
  const input = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const format = input.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ? 'jpeg'
    : input.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'png'
      : input.toString('ascii', 0, 4) === 'RIFF' && input.toString('ascii', 8, 12) === 'WEBP' ? 'webp' : null;
  if (!format || (extension === 'jpg' ? 'jpeg' : extension) !== format
    || !['', 'application/octet-stream', `image/${format}`].includes(contentType)) return null;
  try {
    return await sharp(input, { failOn: 'warning', limitInputPixels: 16_000_000 })
      .timeout({ seconds: 15 })
      .rotate().resize({ width: 2560, height: 2560, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 88 }).toBuffer();
  } catch { return null; }
}
