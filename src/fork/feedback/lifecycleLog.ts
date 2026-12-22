/**
 * Remembers what the browser did to this page, and how the relay connections
 * were when the page came back, for the bug report. Names, times and counts only.
 * Importing this module in a browser starts the record.
 */
import { pageLifecycle, type PageLifecycleEvent } from '@/nostr/pool/pageLifecycle';

import type { ConnectionCheckResult } from '@/nostr/pool/connectionChecker';

export const MAX_LIFECYCLE_ENTRIES = 50;

const inSeconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

const describeEvent = (event: PageLifecycleEvent): string => {
  switch (event.type) {
    case 'visible':
      return `visible after ${inSeconds(event.hiddenMs)} hidden`;
    case 'timer gap':
      return `timer gap: no timers for ${inSeconds(event.gapMs)}`;
    default:
      return event.type;
  }
};

/**
 * A ring buffer of one-line entries. They carry the time of day, not the seconds
 * since the page opened, because that clock may stop while the PC sleeps.
 */
export class LifecycleLog {
  private readonly lines: string[] = [];

  recordEvent(event: PageLifecycleEvent): void {
    this.record(describeEvent(event));
  }

  recordCheck({ closed, probed, unanswered }: ConnectionCheckResult): void {
    this.record(`connection check: closed ${closed}, probed ${probed}, unanswered ${unanswered}`);
  }

  /** Oldest first. */
  list(): string[] {
    return [...this.lines];
  }

  private record(text: string): void {
    this.lines.push(`${new Date().toISOString()} ${text}`);
    if (this.lines.length > MAX_LIFECYCLE_ENTRIES) this.lines.shift();
  }
}

export const lifecycleLog = new LifecycleLog();

pageLifecycle?.subscribe((event) => lifecycleLog.recordEvent(event));
