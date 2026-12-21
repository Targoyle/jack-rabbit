import { createSignal } from 'solid-js';

/**
 * Loads the script of X (Twitter) only when a tweet is about to be displayed.
 * Upstream loads it at startup, which contacts X even if no tweet is shown.
 */
const SCRIPT_URL = 'https://platform.twitter.com/widgets.js';

type Twttr = NonNullable<Window['twttr']>;

let loading: Promise<Twttr | undefined> | undefined;

const [failed, setFailed] = createSignal(false);

/** True after the script could not be loaded, e.g. because an extension blocked it. */
export const twitterWidgetsFailed = failed;

const insertScript = (): Promise<Twttr | undefined> =>
  new Promise((resolve) => {
    const script = document.createElement('script');
    script.async = true;
    script.src = SCRIPT_URL;
    script.onload = () => resolve(window.twttr);
    script.onerror = () => resolve(undefined);
    document.head.append(script);
  });

const loadTwitterWidgets = (): Promise<Twttr | undefined> => {
  // A failure is remembered until the page is reloaded, so that a blocked script
  // is not requested again for every tweet.
  loading ??= insertScript().then((twttr) => {
    if (twttr == null) setFailed(true);
    return twttr;
  });
  return loading;
};

export const renderTweet = async (element: HTMLElement): Promise<void> => {
  const twttr = await loadTwitterWidgets();
  // The post may have been scrolled out of the column while the script was loading.
  if (element.isConnected) twttr?.widgets?.load(element);
};
