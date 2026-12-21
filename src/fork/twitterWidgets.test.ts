import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as TwitterWidgets from '@/fork/twitterWidgets';

type FakeScript = { src: string; onload?: () => void; onerror?: () => void };

const element = (isConnected = true) => ({ isConnected }) as HTMLElement;

describe('twitterWidgets', () => {
  let scripts: FakeScript[];
  let widgets: typeof TwitterWidgets;
  const load = vi.fn<(elem?: HTMLElement) => void>();

  beforeEach(async () => {
    scripts = [];
    load.mockReset();
    vi.stubGlobal('window', {});
    vi.stubGlobal('document', {
      createElement: () => ({ src: '' }),
      head: { append: (script: FakeScript) => scripts.push(script) },
    });
    // The state lives in the module, so each test needs a fresh one.
    vi.resetModules();
    widgets = await import('@/fork/twitterWidgets');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const succeed = () => {
    window.twttr = { widgets: { load } };
    scripts[0].onload?.();
  };

  it('should not load the script until a tweet is displayed', () => {
    expect(scripts).toHaveLength(0);
    expect(widgets.twitterWidgetsFailed()).toBe(false);
  });

  it('should load the script once for several tweets and render each of them', async () => {
    const [first, second, third] = [element(), element(), element()];
    const rendered = [widgets.renderTweet(first), widgets.renderTweet(second)];
    expect(scripts.map((script) => script.src)).toEqual([
      'https://platform.twitter.com/widgets.js',
    ]);

    succeed();
    await Promise.all(rendered);
    await widgets.renderTweet(third);

    expect(scripts).toHaveLength(1);
    expect(load.mock.calls).toEqual([[first], [second], [third]]);
    expect(widgets.twitterWidgetsFailed()).toBe(false);
  });

  it('should not render a tweet that was removed while loading', async () => {
    const rendered = widgets.renderTweet(element(false));
    succeed();
    await rendered;
    expect(load).not.toHaveBeenCalled();
  });

  it('should report a blocked script and not request it again', async () => {
    const rendered = widgets.renderTweet(element());
    scripts[0].onerror?.();
    await rendered;
    await widgets.renderTweet(element());

    expect(widgets.twitterWidgetsFailed()).toBe(true);
    expect(scripts).toHaveLength(1);
  });

  it('should treat a script replaced with an empty one as blocked', async () => {
    const rendered = widgets.renderTweet(element());
    scripts[0].onload?.();
    await rendered;
    expect(widgets.twitterWidgetsFailed()).toBe(true);
  });
});
