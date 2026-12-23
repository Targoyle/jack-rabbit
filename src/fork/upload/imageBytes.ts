/**
 * Reads what the conversion needs to know from the bytes of an image file.
 * The type that the browser reports comes from the file name, so it is not used.
 */

export type ImageKind = 'jpeg' | 'png' | 'webp' | 'heic';

/** `readImageKind` needs no more than this from the start of a file. */
export const IMAGE_KIND_BYTES = 32;

const HEIC_BRANDS = ['heic', 'heix', 'heim', 'heis', 'mif1'];

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const startsWith = (bytes: Uint8Array, expected: number[]): boolean =>
  bytes.length >= expected.length && expected.every((value, i) => bytes[i] === value);

const ascii = (bytes: Uint8Array, start: number, end: number): string =>
  String.fromCharCode(...bytes.subarray(start, end));

const isWebp = (bytes: Uint8Array): boolean =>
  ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP';

const isAnimatedWebp = (bytes: Uint8Array): boolean =>
  ascii(bytes, 12, 16) === 'VP8X' && (bytes[20] & 0x02) !== 0;

/** Undefined for files that the server should handle, such as videos and animated images. */
export const readImageKind = (bytes: Uint8Array): ImageKind | undefined => {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (startsWith(bytes, PNG_SIGNATURE)) return 'png';
  if (isWebp(bytes)) return isAnimatedWebp(bytes) ? undefined : 'webp';
  if (ascii(bytes, 4, 8) === 'ftyp' && HEIC_BRANDS.includes(ascii(bytes, 8, 12))) return 'heic';
  return undefined;
};

/**
 * Chunks that decide how a PNG looks. The others may hold private data, such
 * as the location in `eXIf` and the editing history in `iTXt`.
 */
const PNG_CHUNKS_TO_KEEP = new Set([
  ...['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS'],
  ...['cHRM', 'gAMA', 'iCCP', 'sBIT', 'sRGB', 'cICP', 'mDCV', 'cLLI', 'bKGD', 'pHYs'],
  ...['acTL', 'fcTL', 'fdAT'],
]);

const PNG_COLOR_TYPES_WITH_ALPHA = [4, 6];

type PngChunk = { type: string; start: number; end: number };

/** Undefined if the file ends before its last chunk. */
const readPngChunks = (bytes: Uint8Array): PngChunk[] | undefined => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: PngChunk[] = [];
  let start = PNG_SIGNATURE.length;
  while (start + 12 <= bytes.length) {
    const type = ascii(bytes, start + 4, start + 8);
    const end = start + 12 + view.getUint32(start);
    if (end > bytes.length) return undefined;
    chunks.push({ type, start, end });
    if (type === 'IEND') return chunks;
    start = end;
  }
  return undefined;
};

export type PngInfo = { width: number; height: number; hasAlpha: boolean };

/** Undefined if the file is damaged. */
export const readPngInfo = (bytes: Uint8Array): PngInfo | undefined => {
  const chunks = readPngChunks(bytes);
  if (chunks?.[0]?.type !== 'IHDR') return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset + chunks[0].start + 8);
  return {
    width: view.getUint32(0),
    height: view.getUint32(4),
    hasAlpha:
      PNG_COLOR_TYPES_WITH_ALPHA.includes(view.getUint8(9)) ||
      chunks.some(({ type }) => type === 'tRNS'),
  };
};

/** Copies a PNG without its metadata. The pixels stay as they are. */
export const stripPngMetadata = (bytes: Uint8Array): Uint8Array<ArrayBuffer> | undefined => {
  const chunks = readPngChunks(bytes);
  if (chunks == null) return undefined;
  const parts = [
    bytes.subarray(0, PNG_SIGNATURE.length),
    ...chunks
      .filter(({ type }) => PNG_CHUNKS_TO_KEEP.has(type))
      .map(({ start, end }) => bytes.subarray(start, end)),
  ];
  const stripped = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  parts.forEach((part) => {
    stripped.set(part, offset);
    offset += part.length;
  });
  return stripped;
};

/** Color profiles come before the pixels, after a thumbnail at most. */
const PROFILE_SEARCH_BYTES = 256 * 1024;

/** The name in the color profile, which is stored as UTF-16BE. */
const DISPLAY_P3_NAME = [...'Display P3'].flatMap((char) => [0, char.charCodeAt(0)]);

/** Whether the colors are in Display P3, as in the photos of an iPhone. */
export const usesDisplayP3 = (bytes: Uint8Array): boolean => {
  const last = Math.min(bytes.length, PROFILE_SEARCH_BYTES) - DISPLAY_P3_NAME.length;
  for (let start = 0; start <= last; start += 1) {
    if (DISPLAY_P3_NAME.every((value, i) => bytes[start + i] === value)) return true;
  }
  return false;
};
