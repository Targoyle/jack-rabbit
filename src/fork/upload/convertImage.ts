import {
  readImageKind,
  readPngInfo,
  stripPngMetadata,
  usesDisplayP3,
} from '@/fork/upload/imageBytes';

/**
 * Converts an image in the browser the way nostr.build does for free accounts.
 * The rules and where they come from are in docs/upload-conversion.md.
 */

export const MAX_DIMENSION = 3840;

/** The server does not lower the quality to 75 for images larger than this. */
const OVERSIZE_DIMENSION = 4096;

type Size = { width: number; height: number };

export const fitWithin = ({ width, height }: Size, max: number): Size => {
  const scale = Math.min(1, max / width, max / height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
};

export const jpegQuality = ({ width, height }: Size): number =>
  Math.max(width, height) > OVERSIZE_DIMENSION ? 0.85 : 0.75;

export const jpegFileName = (name: string): string => `${name.replace(/\.[^.]*$/, '')}.jpg`;

const TEST_COLORS = [
  [255, 0, 0],
  [0, 128, 0],
  [0, 0, 255],
  [240, 200, 40],
];

/**
 * Some browsers return other pixels than the drawn ones, to prevent
 * fingerprinting. A slight noise is harmless, but Firefox can also replace the
 * whole image.
 */
const canvasKeepsPixels = (): boolean => {
  const canvas = document.createElement('canvas');
  canvas.width = TEST_COLORS.length;
  canvas.height = 1;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (context == null) return false;
  TEST_COLORS.forEach((color, x) => {
    context.fillStyle = `rgb(${color.join(' ')})`;
    context.fillRect(x, 0, 1, 1);
  });
  const { data } = context.getImageData(0, 0, TEST_COLORS.length, 1);
  return TEST_COLORS.flat().every(
    (value, i) => Math.abs(data[Math.floor(i / 3) * 4 + (i % 3)] - value) <= 8,
  );
};

const encodeJpeg = async (file: File, displayP3: boolean): Promise<Blob | undefined> => {
  if (!canvasKeepsPixels()) return undefined;

  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const canvas = document.createElement('canvas');
  try {
    const size = fitWithin(bitmap, MAX_DIMENSION);
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext('2d', { colorSpace: displayP3 ? 'display-p3' : 'srgb' });
    if (context == null) return undefined;
    // JPEG has no transparency.
    context.fillStyle = '#fff';
    context.fillRect(0, 0, size.width, size.height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/jpeg', jpegQuality(bitmap));
    });
    return blob?.type === 'image/jpeg' ? blob : undefined;
  } finally {
    bitmap.close();
    // iOS limits the total memory of canvases and frees them late.
    canvas.width = 0;
    canvas.height = 0;
  }
};

/** Undefined, or a rejection, means that the server should convert the original. */
export const convertImage = async (file: File): Promise<File | undefined> => {
  const bytes = new Uint8Array(await file.arrayBuffer());

  if (readImageKind(bytes) === 'png') {
    const info = readPngInfo(bytes);
    if (info == null) return undefined;
    if (info.hasAlpha) {
      if (Math.max(info.width, info.height) > MAX_DIMENSION) return undefined;
      const stripped = stripPngMetadata(bytes);
      return stripped && new File([stripped], file.name, { type: 'image/png' });
    }
  }

  const jpeg = await encodeJpeg(file, usesDisplayP3(bytes));
  return jpeg && new File([jpeg], jpegFileName(file.name), { type: 'image/jpeg' });
};
