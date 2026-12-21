export const CONNECT_BACKOFF_INITIAL_MS = 2_000;
export const CONNECT_BACKOFF_MAX_MS = 60_000;

// 0 for no failures, then 2s, 4s, 8s, ... capped at 60s.
export const connectBackoffDelay = (failureCount: number): number => {
  if (failureCount <= 0) return 0;
  return Math.min(CONNECT_BACKOFF_INITIAL_MS * 2 ** (failureCount - 1), CONNECT_BACKOFF_MAX_MS);
};
