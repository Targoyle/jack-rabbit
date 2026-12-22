export const CONNECT_BACKOFF_INITIAL_MS = 2_000;
export const CONNECT_BACKOFF_MAX_MS = 60_000;

/**
 * The shortest wait after a handshake that hung. Unlike a refused connection, a
 * hanging handshake keeps every other tab from connecting to the same IP address
 * and port, so there has to be plenty of time between two of them.
 */
export const HUNG_HANDSHAKE_WAIT_MS = 30_000;

// 0 for no failures, then 2s, 4s, 8s, ... capped at 60s.
export const connectBackoffDelay = (failureCount: number): number => {
  if (failureCount <= 0) return 0;
  return Math.min(CONNECT_BACKOFF_INITIAL_MS * 2 ** (failureCount - 1), CONNECT_BACKOFF_MAX_MS);
};
