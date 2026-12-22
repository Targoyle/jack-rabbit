import { describe, expect, it, vi } from 'vitest';

import {
  createFeedbackClient,
  type FetchLike,
  resolveFeedbackBaseUrl,
} from '@/fork/feedback/client';

const BASE_URL = 'https://app.example/api/jackrabbit/';

const clientWith = (respond: () => Response | Promise<Response>) => {
  const fetch = vi.fn<FetchLike>(async () => respond());
  return { fetch, client: createFeedbackClient({ baseUrl: BASE_URL, fetch }) };
};

const offline = () => Promise.reject(new TypeError('Failed to fetch'));

/** A server that accepts the request and never answers: only the abort signal ends it. */
const hangingFetch: FetchLike = (_url, init) =>
  new Promise<Response>((_resolve, reject) => {
    init.signal?.addEventListener('abort', () => reject(init.signal?.reason as Error));
  });

describe('resolveFeedbackBaseUrl', () => {
  it('uses the configured URL and ends it with a slash', () => {
    expect(
      resolveFeedbackBaseUrl('https://api.example/feedback', '/', 'https://app.example/'),
    ).toBe('https://api.example/feedback/');
    expect(resolveFeedbackBaseUrl('/feedback/', '/', 'https://app.example/')).toBe('/feedback/');
  });

  it('defaults to a path under the app, without the query and the hash', () => {
    const expected = 'https://app.example/sub/api/jackrabbit/';
    expect(resolveFeedbackBaseUrl(undefined, '/sub/', 'https://app.example/sub/?a=1#/x')).toBe(
      expected,
    );
    expect(resolveFeedbackBaseUrl('', './', 'https://app.example/sub/index.html')).toBe(expected);
  });
});

describe('checkAvailability', () => {
  it('is true for an ok response whose body is "ok"', async () => {
    const { client, fetch } = clientWith(() => new Response('ok\n'));

    await expect(client.checkAvailability()).resolves.toBe(true);
    expect(fetch).toHaveBeenCalledWith(`${BASE_URL}health`, {
      cache: 'no-store',
      signal: expect.any(AbortSignal) as AbortSignal,
    });
  });

  it('is false when the server does not answer in time', async () => {
    const client = createFeedbackClient({
      baseUrl: BASE_URL,
      fetch: hangingFetch,
      healthTimeoutMs: 20,
    });
    await expect(client.checkAvailability()).resolves.toBe(false);
  });

  it('remembers only a positive answer', async () => {
    let body = '<!doctype html>';
    const { client, fetch } = clientWith(() => new Response(body));

    await expect(client.checkAvailability()).resolves.toBe(false);
    body = 'ok';
    await expect(client.checkAvailability()).resolves.toBe(true);
    await expect(client.checkAvailability()).resolves.toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['another body', () => new Response('ok!')],
    ['another status', () => new Response('ok', { status: 500 })],
    ['a network error', offline],
  ])('is false for %s', async (_name, respond) => {
    const { client } = clientWith(respond);
    await expect(client.checkAvailability()).resolves.toBe(false);
  });
});

describe('send', () => {
  it('posts the body as plain text', async () => {
    const { client, fetch } = clientWith(() => new Response('{}', { status: 201 }));

    await client.send('report body');

    expect(fetch).toHaveBeenCalledWith(`${BASE_URL}report`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      cache: 'no-store',
      body: 'report body',
      signal: expect.any(AbortSignal) as AbortSignal,
    });
  });

  it('gives up when the server does not answer in time', async () => {
    const client = createFeedbackClient({
      baseUrl: BASE_URL,
      fetch: hangingFetch,
      sendTimeoutMs: 20,
    });
    await expect(client.send('x')).resolves.toEqual({ type: 'unreachable' });
  });

  it.each([
    ['{"id":"a1b2"}', 'a1b2'],
    ['{"id":42}', '42'],
    ['{}', undefined],
    ['{"id":""}', undefined],
    ['{"id":{}}', undefined],
    ['null', undefined],
    ['not json', undefined],
  ])('reads the receipt number from %s', async (json, id) => {
    const { client } = clientWith(() => new Response(json, { status: 201 }));
    await expect(client.send('x')).resolves.toEqual({ type: 'sent', id });
  });

  it('tells apart the rate limit', async () => {
    const { client } = clientWith(() => new Response('', { status: 429 }));
    await expect(client.send('x')).resolves.toEqual({ type: 'rateLimited' });
  });

  it.each([200, 404, 500])('rejects status %d', async (status) => {
    const { client } = clientWith(() => new Response('{"id":"a"}', { status }));
    await expect(client.send('x')).resolves.toEqual({ type: 'rejected', status });
  });

  it('reports a network error', async () => {
    const { client } = clientWith(offline);
    await expect(client.send('x')).resolves.toEqual({ type: 'unreachable' });
  });
});
