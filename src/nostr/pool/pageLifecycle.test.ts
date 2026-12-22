import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CLOCK_CHECK_MS,
  PageLifecycle,
  type PageLifecycleEvent,
  TIMER_GAP_MS,
} from '@/nostr/pool/pageLifecycle';

describe('PageLifecycle', () => {
  let documentTarget: EventTarget & { visibilityState: DocumentVisibilityState };
  let windowTarget: EventTarget;
  let events: PageLifecycleEvent[];

  const watch = (visibilityState: DocumentVisibilityState = 'visible') => {
    documentTarget.visibilityState = visibilityState;
    new PageLifecycle({ windowTarget, documentTarget }).subscribe((event) => events.push(event));
  };

  const setVisibility = (state: DocumentVisibilityState) => {
    documentTarget.visibilityState = state;
    documentTarget.dispatchEvent(new Event('visibilitychange'));
  };

  /** The clock moves on, but no timer runs. */
  const stopTimersFor = (ms: number) => vi.setSystemTime(Date.now() + ms);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    documentTarget = Object.assign(new EventTarget(), {
      visibilityState: 'visible' as DocumentVisibilityState,
    });
    windowTarget = new EventTarget();
    events = [];
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reports the events of the browser', () => {
    watch();
    documentTarget.dispatchEvent(new Event('freeze'));
    documentTarget.dispatchEvent(new Event('resume'));
    windowTarget.dispatchEvent(new Event('offline'));
    windowTarget.dispatchEvent(new Event('online'));
    windowTarget.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false }));
    windowTarget.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));

    expect(events.map(({ type }) => type)).toEqual([
      'freeze',
      'resume',
      'offline',
      'online',
      'pageshow persisted',
    ]);
  });

  it('tells how long the page was hidden', () => {
    watch();
    setVisibility('hidden');
    vi.advanceTimersByTime(30_000);
    setVisibility('visible');

    expect(events).toEqual([{ type: 'hidden' }, { type: 'visible', hiddenMs: 30_000 }]);
  });

  it('counts the time since it was opened for a page opened in the background', () => {
    watch('hidden');
    vi.advanceTimersByTime(5_000);
    setVisibility('visible');

    expect(events).toEqual([{ type: 'visible', hiddenMs: 5_000 }]);
  });

  it('reports a gap once, on the first tick after it', () => {
    watch();
    vi.advanceTimersByTime(CLOCK_CHECK_MS);
    stopTimersFor(TIMER_GAP_MS);
    vi.advanceTimersByTime(CLOCK_CHECK_MS * 5);

    expect(events).toEqual([{ type: 'timer gap', gapMs: TIMER_GAP_MS + CLOCK_CHECK_MS }]);
  });

  it('reports the gap together with the event that ended it', () => {
    watch();
    stopTimersFor(3_600_000);
    documentTarget.dispatchEvent(new Event('resume'));
    vi.advanceTimersByTime(CLOCK_CHECK_MS * 5);

    expect(events).toEqual([{ type: 'resume' }, { type: 'timer gap', gapMs: 3_600_000 }]);
  });

  it('takes neither throttled timers nor a clock set back for a gap', () => {
    watch();
    // Timers of a background tab run once a minute.
    for (let i = 0; i < 10; i += 1) {
      stopTimersFor(60_000 - CLOCK_CHECK_MS);
      vi.advanceTimersByTime(CLOCK_CHECK_MS);
    }
    stopTimersFor(-3_600_000);
    vi.advanceTimersByTime(CLOCK_CHECK_MS * 5);

    expect(events).toEqual([]);
  });
});
