import { describe, expect, it, vi } from 'vitest';

import { MIN_CHECK_GAP_MS, UpdateWatcher } from '@/fork/update/UpdateWatcher';

describe('UpdateWatcher', () => {
  it('should report an update once and stop asking', async () => {
    const findUpdate = vi.fn(() => Promise.resolve(true));
    const onFound = vi.fn();
    const watcher = new UpdateWatcher(findUpdate, onFound);

    await watcher.check(0);
    await watcher.check(MIN_CHECK_GAP_MS * 10);

    expect(onFound).toHaveBeenCalledTimes(1);
    expect(findUpdate).toHaveBeenCalledTimes(1);
  });

  it('should not report while the site serves the same build', async () => {
    const onFound = vi.fn();
    const watcher = new UpdateWatcher(() => Promise.resolve(false), onFound);

    await watcher.check(0);

    expect(onFound).not.toHaveBeenCalled();
  });

  it('should not ask again before the gap has passed', async () => {
    const findUpdate = vi.fn(() => Promise.resolve(false));
    const watcher = new UpdateWatcher(findUpdate, vi.fn());

    await watcher.check(1_000);
    await watcher.check(1_000 + MIN_CHECK_GAP_MS - 1);
    expect(findUpdate).toHaveBeenCalledTimes(1);

    await watcher.check(1_000 + MIN_CHECK_GAP_MS);
    expect(findUpdate).toHaveBeenCalledTimes(2);
  });

  it('should not ask while an answer is pending', async () => {
    let answer: (updated: boolean) => void = () => {};
    const findUpdate = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          answer = resolve;
        }),
    );
    const onFound = vi.fn();
    const watcher = new UpdateWatcher(findUpdate, onFound);

    const first = watcher.check(0);
    await watcher.check(MIN_CHECK_GAP_MS * 2);
    expect(findUpdate).toHaveBeenCalledTimes(1);

    answer(true);
    await first;
    expect(onFound).toHaveBeenCalledTimes(1);
  });

  it('should ask again after a failure, and find a later update', async () => {
    const findUpdate = vi
      .fn<() => Promise<boolean>>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(true);
    const onFound = vi.fn();
    const watcher = new UpdateWatcher(findUpdate, onFound);

    await expect(watcher.check(0)).resolves.toBeUndefined();
    expect(onFound).not.toHaveBeenCalled();

    await watcher.check(MIN_CHECK_GAP_MS);
    expect(onFound).toHaveBeenCalledTimes(1);
  });
});
