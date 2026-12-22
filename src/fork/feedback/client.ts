/**
 * Sends bug reports to the site's own server. The protocol is in docs/feedback.md.
 * The server is optional, so nothing here throws.
 */

export type SendResult =
  | { type: 'sent'; id: string | undefined }
  | { type: 'rateLimited' }
  | { type: 'rejected'; status: number }
  | { type: 'unreachable' };

export type FeedbackClient = {
  /** Whether the endpoint is there. Only a positive answer is remembered. */
  checkAvailability(): Promise<boolean>;
  send(body: string): Promise<SendResult>;
};

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/**
 * A server that accepts the connection and then never answers must not leave
 * the dialog waiting. A request that runs longer counts as a failure.
 */
export const HEALTH_TIMEOUT_MS = 8_000;
export const SEND_TIMEOUT_MS = 30_000;

/** `configured` wins. Otherwise the endpoint is under the app's own base path. */
export const resolveFeedbackBaseUrl = (
  configured: string | undefined,
  basePath: string,
  pageUrl: string,
): string => {
  if (configured != null && configured !== '') {
    return configured.endsWith('/') ? configured : `${configured}/`;
  }
  return new URL('api/jackrabbit/', new URL(basePath, pageUrl)).href;
};

const readReceiptId = async (res: Response): Promise<string | undefined> => {
  try {
    const body = (await res.json()) as { id?: unknown } | null;
    const id = body?.id;
    if (typeof id === 'number') return String(id);
    return typeof id === 'string' && id !== '' ? id : undefined;
  } catch {
    // The report was accepted even without a readable number.
    return undefined;
  }
};

export const createFeedbackClient = ({
  baseUrl,
  fetch: fetchImpl = (url, init) => globalThis.fetch(url, init),
  healthTimeoutMs = HEALTH_TIMEOUT_MS,
  sendTimeoutMs = SEND_TIMEOUT_MS,
}: {
  baseUrl: string;
  fetch?: FetchLike;
  healthTimeoutMs?: number;
  sendTimeoutMs?: number;
}): FeedbackClient => {
  let available = false;

  return {
    async checkAvailability() {
      if (available) return true;
      try {
        const res = await fetchImpl(`${baseUrl}health`, {
          cache: 'no-store',
          signal: AbortSignal.timeout(healthTimeoutMs),
        });
        // A static host may answer any path with a page, so the body must match.
        available = res.ok && (await res.text()).trim() === 'ok';
      } catch {
        available = false;
      }
      return available;
    },

    async send(body) {
      let res: Response;
      try {
        res = await fetchImpl(`${baseUrl}report`, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          cache: 'no-store',
          body,
          signal: AbortSignal.timeout(sendTimeoutMs),
        });
      } catch {
        // Includes the timeout. The server may still have stored the report.
        return { type: 'unreachable' };
      }
      if (res.status === 201) return { type: 'sent', id: await readReceiptId(res) };
      if (res.status === 429) return { type: 'rateLimited' };
      return { type: 'rejected', status: res.status };
    },
  };
};

let sharedClient: FeedbackClient | undefined;

export const feedbackClient = (): FeedbackClient => {
  sharedClient ??= createFeedbackClient({
    baseUrl: resolveFeedbackBaseUrl(
      import.meta.env.VITE_FEEDBACK_API_URL as string | undefined,
      import.meta.env.BASE_URL,
      window.location.href,
    ),
  });
  return sharedClient;
};
