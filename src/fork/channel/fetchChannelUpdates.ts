import { createRoot } from 'solid-js';

import useConfig from '@/core/useConfig';
import { type Channel, channelUpdatesFilter, isUpdateOf } from '@/fork/channel/channelMetadata';
import { BatchedEventsTask } from '@/nostr/useBatchedEvents';
import usePool from '@/nostr/usePool';
import useBatch from '@/utils/batch/useBatch';
import timeout from '@/utils/timeout';

import type { Event as NostrEvent } from 'nostr-tools/pure';

type ChannelUpdatesTask = BatchedEventsTask<Channel>;

// The batch of upstream (useBatchedEvents) has no task that matches events by both
// the author and the e tag, so the kind 41 events have a batch of their own.
const { addTask, removeTask } = createRoot(() => {
  const { config } = useConfig();
  const pool = usePool();

  return useBatch<ChannelUpdatesTask>(() => ({
    interval: 2000,
    batchSize: 150,
    executor: (tasks) => {
      const filter = channelUpdatesFilter(tasks.map((task) => task.req));
      const sub = pool().subscribeMany(config().relayUrls, [filter], {
        onevent: (event) => {
          tasks
            .filter((task) => isUpdateOf(task.req)(event))
            .forEach((task) => task.addEvent(event));
        },
        oneose: () => {
          tasks.forEach((task) => task.complete());
          sub.close();
        },
      });
    },
  }));
});

/** Fetches the kind 41 events of a channel from the user's relays. */
const fetchChannelUpdates = (channel: Channel, signal?: AbortSignal): Promise<NostrEvent[]> => {
  const task: ChannelUpdatesTask = new BatchedEventsTask(channel);
  // The task rejects when no event was found, which is usual for a channel.
  const promise = task.toCompletePromise().catch(() => []);
  addTask(task);
  signal?.addEventListener('abort', () => removeTask(task));
  return timeout(15000, `fetchChannelUpdates: ${channel.channelId}`)(promise);
};

export default fetchChannelUpdates;
