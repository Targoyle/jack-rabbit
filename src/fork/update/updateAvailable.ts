/**
 * Notices that the site serves a newer build than this page runs. A page that
 * stays open keeps its build, and a tab that the browser discarded comes back
 * from the HTTP cache with the old one.
 */
import { createSignal } from 'solid-js';

import { isAnotherBuild, moduleScriptPaths, sameSitePaths } from '@/fork/update/servedBuild';
import { UpdateWatcher } from '@/fork/update/UpdateWatcher';

/** The first check waits, so that it does not compete with the start of the app. */
const FIRST_CHECK_DELAY_MS = 5_000;

/** How often a page that stays visible asks. */
const VISIBLE_CHECK_INTERVAL_MS = 15 * 60_000;

const FETCH_TIMEOUT_MS = 10_000;

const [updateAvailable, setUpdateAvailable] = createSignal(false);

export { updateAvailable };

const runningScripts = (pageUrl: string): string[] =>
  sameSitePaths(
    Array.from(
      document.querySelectorAll<HTMLScriptElement>('script[type="module"][src]'),
      (script) => script.src,
    ),
    pageUrl,
  );

const findUpdate = async (): Promise<boolean> => {
  // The app routes by the hash, so the path is always the one of the top page.
  const pageUrl = new URL(window.location.pathname, window.location.origin).href;
  const response = await fetch(pageUrl, {
    cache: 'no-store',
    signal: AbortSignal.timeout?.(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) return false;
  return isAnotherBuild(runningScripts(pageUrl), moduleScriptPaths(await response.text(), pageUrl));
};

let watching = false;

/** Starts the checks: soon after the start, whenever the page comes back, and now and then. */
export const watchForUpdate = (): void => {
  if (watching || typeof window === 'undefined') return;
  watching = true;

  const watcher = new UpdateWatcher(findUpdate, () => setUpdateAvailable(true));
  const checkIfVisible = () => {
    if (document.visibilityState !== 'visible') return;
    watcher.check().catch(() => {
      /* check() does not reject */
    });
  };

  setTimeout(checkIfVisible, FIRST_CHECK_DELAY_MS);
  setInterval(checkIfVisible, VISIBLE_CHECK_INTERVAL_MS);
  document.addEventListener('visibilitychange', checkIfVisible);
};
