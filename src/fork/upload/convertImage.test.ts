import { describe, expect, it } from 'vitest';

import { fitWithin, jpegFileName, jpegQuality } from '@/fork/upload/convertImage';

describe('fitWithin', () => {
  it.each([
    [
      { width: 4032, height: 3024 },
      { width: 3840, height: 2880 },
    ],
    [
      { width: 3024, height: 4032 },
      { width: 2880, height: 3840 },
    ],
    [
      { width: 3840, height: 3840 },
      { width: 3840, height: 3840 },
    ],
    [
      { width: 640, height: 480 },
      { width: 640, height: 480 },
    ],
    [
      { width: 20000, height: 1 },
      { width: 3840, height: 1 },
    ],
  ])('should shrink %o to %o', (size, expected) => {
    expect(fitWithin(size, 3840)).toStrictEqual(expected);
  });
});

describe('jpegQuality', () => {
  it('should be higher only for images over 4096 pixels', () => {
    expect(jpegQuality({ width: 4032, height: 3024 })).toBe(0.75);
    expect(jpegQuality({ width: 4096, height: 4096 })).toBe(0.75);
    expect(jpegQuality({ width: 3024, height: 4097 })).toBe(0.85);
  });
});

describe('jpegFileName', () => {
  it('should replace the extension', () => {
    expect(jpegFileName('IMG_0001.HEIC')).toBe('IMG_0001.jpg');
    expect(jpegFileName('a.b.png')).toBe('a.b.jpg');
    expect(jpegFileName('image')).toBe('image.jpg');
  });
});
