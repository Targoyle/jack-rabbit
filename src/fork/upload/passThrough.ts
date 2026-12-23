import { type ServerConfiguration } from 'nostr-tools/nip96';
import { getToken } from 'nostr-tools/nip98';

import { convertImage } from '@/fork/upload/convertImage';
import { IMAGE_KIND_BYTES, readImageKind } from '@/fork/upload/imageBytes';
import { localConversionEnabled } from '@/fork/upload/localConversion';
import { activeSigner, localSession, signerKind } from '@/nostr/signer/signerStore';

/**
 * Converts images before the upload and asks the server to store them as they
 * are (`no_transform` of NIP-96). See docs/upload-conversion.md.
 */

/** The only server whose conversion `convertImage` follows. */
const SUPPORTED_HOST = 'nostr.build';

const LIMIT_TIMEOUT_MS = 8_000;

/** The size limit of each account that uploaded from this page. */
const accountLimits = new Map<string, number>();

const accountKey = (): string =>
  signerKind() === 'local' ? (localSession()?.pubkey ?? 'local') : 'nip07';

const fetchAccountLimit = async (serverUrl: string): Promise<number | undefined> => {
  const key = accountKey();
  const known = accountLimits.get(key);
  if (known != null) return known;

  const url = new URL('/api/v2/upload/limit', serverUrl).href;
  const authorization = await getToken(url, 'GET', (ev) => activeSigner().signEvent(ev), true);
  const response = await fetch(url, {
    headers: { Authorization: authorization },
    signal: AbortSignal.timeout(LIMIT_TIMEOUT_MS),
  });
  if (!response.ok) return undefined;
  const { data } = (await response.json()) as { data?: { limit?: unknown } };
  if (typeof data?.limit !== 'number') return undefined;
  accountLimits.set(key, data.limit);
  return data.limit;
};

const isConvertible = async (file: File): Promise<boolean> =>
  readImageKind(new Uint8Array(await file.slice(0, IMAGE_KIND_BYTES).arrayBuffer())) != null;

/**
 * Returns the converted file for each given file, or undefined where the
 * server should convert the original. Never rejects.
 */
export const preparePassThrough = async (
  files: File[],
  serverUrl: string,
  plans: ServerConfiguration['plans'],
): Promise<(File | undefined)[]> => {
  const leaveToServer = files.map(() => undefined);
  if (!localConversionEnabled()) return leaveToServer;

  const freeLimit = plans?.free?.max_byte_size;
  if (new URL(serverUrl).host !== SUPPORTED_HOST || freeLimit == null) return leaveToServer;

  try {
    const convertible = await Promise.all(files.map(isConvertible));
    if (!convertible.includes(true)) return leaveToServer;
    // The server neither shrinks nor recompresses the images of paid accounts.
    if ((await fetchAccountLimit(serverUrl)) !== freeLimit) return leaveToServer;

    const converted: (File | undefined)[] = [];
    // One at a time, because a decoded photo takes about 50 MB.
    for (const [i, file] of files.entries()) {
      const result = convertible[i]
        ? await convertImage(file).catch((err) => {
            console.warn('failed to convert the image before the upload', err);
            return undefined;
          })
        : undefined;
      converted.push(result != null && result.size <= freeLimit ? result : undefined);
    }
    return converted;
  } catch (err) {
    console.warn('failed to prepare the upload', err);
    return leaveToServer;
  }
};

/** Sends the original if the server refuses the converted file, which NIP-96 allows. */
export const sendPassThrough = async <T>(
  original: File,
  converted: File | undefined,
  send: (file: File, noTransform: boolean) => Promise<T>,
): Promise<T> => {
  if (converted == null) return send(original, false);
  try {
    return await send(converted, true);
  } catch (err) {
    // `fetch` rejects with a TypeError when it could not reach the server.
    if (err instanceof TypeError) throw err;
    console.warn('the server refused the converted image', err);
    return send(original, false);
  }
};
