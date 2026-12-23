import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const convertImage = vi.fn<(file: File) => Promise<File | undefined>>();
const signEvent = vi.fn((event: object) => Promise.resolve({ ...event, sig: 'signature' }));

vi.mock('@/fork/upload/convertImage', () => ({ convertImage }));
vi.mock('@/nostr/signer/signerStore', () => ({
  activeSigner: () => ({ signEvent }),
  localSession: () => undefined,
  signerKind: () => 'nip07',
}));

const SERVER = 'https://nostr.build/';
const FREE_LIMIT = 1000;
const PLANS = { free: { name: 'Free', max_byte_size: FREE_LIMIT } };

const jpeg = (name: string) => new File([Uint8Array.from([0xff, 0xd8, 0xff, 0xe0])], name);
const video = new File(['not an image'], 'movie.mp4');
const converted = new File(['converted'], 'converted.jpg');

const fetchMock = vi.fn<typeof fetch>();

const answerLimit = (limit: unknown, init?: ResponseInit) =>
  fetchMock.mockImplementation(() =>
    Promise.resolve(new Response(JSON.stringify({ status: 'success', data: { limit } }), init)),
  );

// The limit of an account is remembered in the module.
const load = async ({ enabled = true } = {}) => {
  vi.resetModules();
  const { setLocalConversionEnabled } = await import('@/fork/upload/localConversion');
  setLocalConversionEnabled(enabled);
  return import('@/fork/upload/passThrough');
};

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  answerLimit(FREE_LIMIT);
  convertImage.mockResolvedValue(converted);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fetchMock.mockReset();
  convertImage.mockReset();
  signEvent.mockClear();
});

describe('preparePassThrough', () => {
  it('should convert only the images of a free account', async () => {
    const { preparePassThrough } = await load();
    const files = [jpeg('a.jpg'), video, jpeg('b.jpg')];
    expect(await preparePassThrough(files, SERVER, PLANS)).toStrictEqual([
      converted,
      undefined,
      converted,
    ]);
    expect(convertImage.mock.calls).toStrictEqual([[files[0]], [files[2]]]);
  });

  it('should neither sign nor convert while the experiment is off', async () => {
    const { preparePassThrough } = await load({ enabled: false });
    expect(await preparePassThrough([jpeg('a.jpg')], SERVER, PLANS)).toStrictEqual([undefined]);
    expect(signEvent).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(convertImage).not.toHaveBeenCalled();
  });

  it('should ask for the limit once, with a signed request', async () => {
    const { preparePassThrough } = await load();
    await preparePassThrough([jpeg('a.jpg')], SERVER, PLANS);
    await preparePassThrough([jpeg('b.jpg')], SERVER, PLANS);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('https://nostr.build/api/v2/upload/limit');
    expect(signEvent).toHaveBeenCalledTimes(1);
    expect(signEvent.mock.calls[0][0]).toMatchObject({
      kind: 27235,
      tags: [
        ['u', 'https://nostr.build/api/v2/upload/limit'],
        ['method', 'GET'],
      ],
    });
  });

  it('should leave the images of a paid account to the server', async () => {
    const { preparePassThrough } = await load();
    answerLimit(FREE_LIMIT * 100);
    expect(await preparePassThrough([jpeg('a.jpg')], SERVER, PLANS)).toStrictEqual([undefined]);
    expect(convertImage).not.toHaveBeenCalled();
  });

  it.each([
    ['another server', [jpeg('a.jpg')], 'https://files.example/', PLANS],
    ['a server without a free plan', [jpeg('a.jpg')], SERVER, undefined],
    ['files that are not images', [video], SERVER, PLANS],
  ])('should neither sign nor convert for %s', async (_, files, serverUrl, plans) => {
    const { preparePassThrough } = await load();
    expect(await preparePassThrough(files, serverUrl, plans)).toStrictEqual([undefined]);
    expect(signEvent).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(convertImage).not.toHaveBeenCalled();
  });

  it('should leave the image to the server when the limit is unknown', async () => {
    const { preparePassThrough } = await load();
    answerLimit(FREE_LIMIT, { status: 500 });
    expect(await preparePassThrough([jpeg('a.jpg')], SERVER, PLANS)).toStrictEqual([undefined]);
    answerLimit('1000');
    expect(await preparePassThrough([jpeg('a.jpg')], SERVER, PLANS)).toStrictEqual([undefined]);
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await preparePassThrough([jpeg('a.jpg')], SERVER, PLANS)).toStrictEqual([undefined]);
    signEvent.mockRejectedValueOnce(new Error('denied'));
    expect(await preparePassThrough([jpeg('a.jpg')], SERVER, PLANS)).toStrictEqual([undefined]);
  });

  it('should leave only the images that could not be converted to the server', async () => {
    const { preparePassThrough } = await load();
    convertImage
      .mockRejectedValueOnce(new Error('cannot decode'))
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(new File(['x'.repeat(FREE_LIMIT + 1)], 'large.jpg'));
    const files = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'].map(jpeg);
    expect(await preparePassThrough(files, SERVER, PLANS)).toStrictEqual([
      undefined,
      undefined,
      undefined,
      converted,
    ]);
  });
});

describe('sendPassThrough', () => {
  const original = jpeg('a.jpg');

  it('should send the converted file untransformed', async () => {
    const { sendPassThrough } = await load();
    const send = vi.fn().mockResolvedValue('sent');
    expect(await sendPassThrough(original, converted, send)).toBe('sent');
    expect(send.mock.calls).toStrictEqual([[converted, true]]);
  });

  it('should send the original when there is no converted file', async () => {
    const { sendPassThrough } = await load();
    const send = vi.fn().mockResolvedValue('sent');
    await sendPassThrough(original, undefined, send);
    expect(send.mock.calls).toStrictEqual([[original, false]]);
  });

  it('should send the original when the server refuses the converted file', async () => {
    const { sendPassThrough } = await load();
    const send = vi.fn().mockRejectedValueOnce(new Error('refused')).mockResolvedValueOnce('sent');
    expect(await sendPassThrough(original, converted, send)).toBe('sent');
    expect(send.mock.calls).toStrictEqual([
      [converted, true],
      [original, false],
    ]);
  });

  it('should not send twice when the server is unreachable', async () => {
    const { sendPassThrough } = await load();
    const send = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(sendPassThrough(original, converted, send)).rejects.toThrow('Failed to fetch');
    expect(send).toHaveBeenCalledTimes(1);
  });
});
