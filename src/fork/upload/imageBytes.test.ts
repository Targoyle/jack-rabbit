import { describe, expect, it } from 'vitest';

import {
  readImageKind,
  readPngInfo,
  stripPngMetadata,
  usesDisplayP3,
} from '@/fork/upload/imageBytes';

const text = (value: string): number[] => [...value].map((char) => char.charCodeAt(0));

const uint32 = (value: number): number[] => [
  (value >>> 24) & 0xff,
  (value >>> 16) & 0xff,
  (value >>> 8) & 0xff,
  value & 0xff,
];

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

// The checksum is not read, so it can be anything.
const chunk = (type: string, data: number[] = []): number[] => [
  ...uint32(data.length),
  ...text(type),
  ...data,
  ...[1, 2, 3, 4],
];

const header = (colorType: number, width = 640, height = 480): number[] =>
  chunk('IHDR', [...uint32(width), ...uint32(height), 8, colorType, 0, 0, 0]);

const png = (...chunks: number[][]): Uint8Array =>
  Uint8Array.from([...PNG_SIGNATURE, ...chunks.flat()]);

const webp = (type: string, flags: number): Uint8Array =>
  Uint8Array.from([
    ...text('RIFF'),
    ...uint32(0),
    ...text('WEBP'),
    ...text(type),
    ...uint32(0),
    flags,
  ]);

const isoMedia = (brand: string): Uint8Array =>
  Uint8Array.from([...uint32(24), ...text('ftyp'), ...text(brand), ...uint32(0)]);

describe('readImageKind', () => {
  it.each([
    ['jpeg', Uint8Array.from([0xff, 0xd8, 0xff, 0xe0])],
    ['png', png(header(2))],
    ['webp', webp('VP8 ', 0)],
    ['webp', webp('VP8X', 0x10)],
    ['heic', isoMedia('heic')],
    ['heic', isoMedia('mif1')],
  ])('should return %s', (kind, bytes) => {
    expect(readImageKind(bytes)).toBe(kind);
  });

  it.each([
    ['an animated WebP', webp('VP8X', 0x02)],
    ['a GIF', Uint8Array.from(text('GIF89a'))],
    ['an MP4 video', isoMedia('isom')],
    ['a QuickTime video', isoMedia('qt  ')],
    ['an AVIF image', isoMedia('avif')],
    ['an empty file', new Uint8Array()],
  ])('should leave %s to the server', (_, bytes) => {
    expect(readImageKind(bytes)).toBeUndefined();
  });
});

describe('readPngInfo', () => {
  it('should return the size', () => {
    expect(readPngInfo(png(header(2, 4032, 70000), chunk('IDAT'), chunk('IEND')))).toStrictEqual({
      width: 4032,
      height: 70000,
      hasAlpha: false,
    });
  });

  it.each([
    ['RGB', false, [header(2)]],
    ['a palette', false, [header(3), chunk('PLTE')]],
    ['a palette with transparent colors', true, [header(3), chunk('PLTE'), chunk('tRNS')]],
    ['gray with alpha', true, [header(4)]],
    ['RGBA', true, [header(6)]],
  ])('should tell whether %s has transparency', (_, hasAlpha, chunks) => {
    expect(readPngInfo(png(...chunks, chunk('IDAT'), chunk('IEND')))?.hasAlpha).toBe(hasAlpha);
  });

  it('should read bytes that start in the middle of a buffer', () => {
    const bytes = png(header(6, 12, 34), chunk('IEND'));
    const shifted = new Uint8Array(bytes.length + 5);
    shifted.set(bytes, 5);
    expect(readPngInfo(shifted.subarray(5))).toStrictEqual({
      width: 12,
      height: 34,
      hasAlpha: true,
    });
  });

  it('should return undefined for a damaged file', () => {
    const bytes = png(header(6), chunk('IDAT', [1, 2, 3]), chunk('IEND'));
    expect(readPngInfo(bytes.subarray(0, -1))).toBeUndefined();
    expect(readPngInfo(png(chunk('IEND')))).toBeUndefined();
    expect(readPngInfo(png())).toBeUndefined();
  });
});

describe('stripPngMetadata', () => {
  it('should remove what may hold private data and keep the rest in order', () => {
    const bytes = png(
      header(6),
      chunk('iCCP', text('profile')),
      chunk('eXIf', text('location')),
      chunk('tEXt', text('author')),
      chunk('IDAT', [1, 2, 3]),
      chunk('zTXt', text('comment')),
      chunk('IDAT', [4, 5, 6]),
      chunk('iTXt', text('history')),
      chunk('tIME', [0]),
      chunk('caBX', text('unknown')),
      chunk('IEND'),
      text('after the end'),
    );
    expect(stripPngMetadata(bytes)).toStrictEqual(
      png(
        header(6),
        chunk('iCCP', text('profile')),
        chunk('IDAT', [1, 2, 3]),
        chunk('IDAT', [4, 5, 6]),
        chunk('IEND'),
      ),
    );
  });

  it('should return undefined for a damaged file', () => {
    expect(stripPngMetadata(png(header(6), chunk('IDAT')))).toBeUndefined();
  });
});

describe('usesDisplayP3', () => {
  const utf16 = (value: string): number[] => text(value).flatMap((code) => [0, code]);

  it('should find the name of the color profile', () => {
    expect(usesDisplayP3(Uint8Array.from([9, 9, 9, ...utf16('Display P3'), 9]))).toBe(true);
    expect(usesDisplayP3(Uint8Array.from(utf16('Display P3')))).toBe(true);
  });

  it('should return false for other profiles', () => {
    expect(usesDisplayP3(Uint8Array.from(utf16('sRGB IEC61966-2.1')))).toBe(false);
    expect(usesDisplayP3(Uint8Array.from(utf16('Display P')))).toBe(false);
    expect(usesDisplayP3(new Uint8Array())).toBe(false);
  });
});
