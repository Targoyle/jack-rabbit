/** A little longer than the 4.4 s nostr-tools itself waits for an EOSE. */
export const PROBE_TIMEOUT_MS = 5_000;

/**
 * Events in the first moments after the question do not count as an answer. The
 * browser may have received them before the connection died and the page stopped.
 */
export const PROBE_BUFFERED_EVENTS_MS = 1_000;

/** `closed`: the socket was closed before an answer or the timeout. */
export type ProbeOutcome = 'answered' | 'unanswered' | 'closed';

const PROBE_ID = 'probe';
// An id that no event has: the relay looks up one key and answers with EOSE.
const PROBE_REQUEST = JSON.stringify(['REQ', PROBE_ID, { ids: ['0'.repeat(64)], limit: 1 }]);
const PROBE_END = JSON.stringify(['CLOSE', PROBE_ID]);

/**
 * Finds out whether an open socket still reaches its relay. Nostr has no ping
 * and browsers do not expose the one of WebSocket, so this sends a tiny REQ.
 * A relay that refuses it (CLOSED, NOTICE, AUTH) is as alive as one that
 * answers it, so any message will do. nostr-tools ignores the replies, because
 * it has no subscription with this id.
 */
export class SocketProbe {
  /** Whoever waits for the outcome. Empty when no probe is under way. */
  private waiting: ((outcome: ProbeOutcome) => void)[] = [];

  private sentAt = 0;

  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly send: (data: string) => void,
    private readonly now: () => number,
  ) {}

  /** Asks again, with a new deadline for everybody, if a probe is under way. */
  start(): Promise<ProbeOutcome> {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.finish('unanswered'), PROBE_TIMEOUT_MS);
    this.sentAt = this.now();
    this.send(PROBE_REQUEST);
    return new Promise((resolve) => {
      this.waiting.push(resolve);
    });
  }

  /** Must see every message of the socket. */
  noteMessage(data: unknown): void {
    if (this.waiting.length === 0) return;
    const isEvent = typeof data === 'string' && data.startsWith('["EVENT"');
    if (isEvent && this.now() - this.sentAt < PROBE_BUFFERED_EVENTS_MS) return;
    this.finish('answered');
    this.send(PROBE_END);
  }

  noteClosed(): void {
    this.finish('closed');
  }

  private finish(outcome: ProbeOutcome): void {
    clearTimeout(this.timer);
    const { waiting } = this;
    this.waiting = [];
    waiting.forEach((settle) => settle(outcome));
  }
}
