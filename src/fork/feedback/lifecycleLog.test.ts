import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LifecycleLog, MAX_LIFECYCLE_ENTRIES } from '@/fork/feedback/lifecycleLog';

describe('LifecycleLog', () => {
  let log: LifecycleLog;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 22, 1, 2, 3) });
    log = new LifecycleLog();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('writes the time and the name of each event', () => {
    log.recordEvent({ type: 'hidden' });
    vi.setSystemTime(Date.now() + 1_500);
    log.recordEvent({ type: 'freeze' });
    log.recordEvent({ type: 'pageshow persisted' });

    expect(log.list()).toEqual([
      '2026-12-22T01:02:03.000Z hidden',
      '2026-12-22T01:02:04.500Z freeze',
      '2026-12-22T01:02:04.500Z pageshow persisted',
    ]);
  });

  it('writes how long the page was hidden or stopped', () => {
    log.recordEvent({ type: 'visible', hiddenMs: 61_240 });
    log.recordEvent({ type: 'timer gap', gapMs: 3_600_000 });

    expect(log.list()).toEqual([
      '2026-12-22T01:02:03.000Z visible after 61.2 s hidden',
      '2026-12-22T01:02:03.000Z timer gap: no timers for 3600.0 s',
    ]);
  });

  it('writes the outcome of a connection check in numbers', () => {
    log.recordCheck({ closed: 2, probed: 3, unanswered: 1 });

    expect(log.list()).toEqual([
      '2026-12-22T01:02:03.000Z connection check: closed 2, probed 3, unanswered 1',
    ]);
  });

  it('keeps only the latest entries', () => {
    log.recordEvent({ type: 'freeze' });
    for (let i = 0; i < MAX_LIFECYCLE_ENTRIES; i += 1) {
      log.recordCheck({ closed: i, probed: 0, unanswered: 0 });
    }

    const entries = log.list();
    expect(entries).toHaveLength(MAX_LIFECYCLE_ENTRIES);
    expect(entries[0]).toContain('closed 0,');
    expect(entries.at(-1)).toContain(`closed ${MAX_LIFECYCLE_ENTRIES - 1},`);
  });
});
