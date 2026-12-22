import { type ProbeOutcome, SocketProbe } from '@/nostr/pool/socketProbe';

import type { RelaySocketRegistry, TrackedSocket } from '@/nostr/pool/relaySocketRegistry';
import type { VerifyGate } from '@/nostr/pool/verifyGate';

/**
 * How long a handshake may take. Browsers run one WebSocket handshake at a time
 * per IP address and port, across all tabs, so a hanging one blocks other sites
 * that use the same relay. This is a compromise between them and slow relays.
 */
export const HANDSHAKE_LIMIT_MS = 10_000;

export type ManagedWebSocketOptions = {
  registry: RelaySocketRegistry;
  webSocketImplementation?: typeof WebSocket;
  now?: () => number;
  /** Target for the `online` event, usually `window`. */
  onlineTarget?: EventTarget;
  /**
   * Builds the gate that holds EVENT messages until their signatures are
   * verified in a worker. Without it, messages are delivered as they arrive
   * and nostr-tools verifies them synchronously.
   */
  createMessageGate?: (deliver: (event: MessageEvent) => void) => VerifyGate;
};

/** `released`: still in its handshake, but the relay has stopped waiting for it. */
type Phase = 'connecting' | 'released' | 'open' | 'closed' | 'abandoned';

/**
 * Builds a WebSocket implementation for nostr-tools' pool that keeps at most
 * one live socket per relay URL, closes abandoned sockets, and backs off
 * exponentially after failed connection attempts.
 *
 * A handshake slower than the relay's timeout is not thrown away: `release`
 * lets it finish on its own, and the opened socket then goes to the next
 * attempt through the registry.
 */
export const createManagedWebSocket = ({
  registry,
  webSocketImplementation = WebSocket,
  now = () => Date.now(),
  onlineTarget,
  createMessageGate,
}: ManagedWebSocketOptions) => {
  onlineTarget?.addEventListener('online', () => {
    registry.resetBackoff();
  });

  return class ManagedWebSocket implements TrackedSocket {
    onopen: ((ev: Event) => void) | null = null;

    onerror: ((ev: Event) => void) | null = null;

    onclose: ((ev: Event) => void) | null = null;

    onmessage: ((ev: MessageEvent) => void) | null = null;

    private readonly url: string;

    private socket: WebSocket | null = null;

    private phase: Phase = 'connecting';

    private readonly gate: VerifyGate | undefined;

    private limitTimer: ReturnType<typeof setTimeout> | undefined;

    private readonly socketProbe = new SocketProbe((data) => this.send(data), now);

    constructor(url: string) {
      this.url = url;
      this.gate = createMessageGate?.((ev) => this.onmessage?.(ev));
      const opened = registry.takeOpened(url, this);
      if (opened != null) {
        this.attach(opened);
        // The relay attaches its handlers right after construction, so open later.
        Promise.resolve().then(() => this.handleOpen(new Event('open')));
        return;
      }
      if (!registry.admit(url, this, now())) {
        // The relay attaches its handlers right after construction, so fail later.
        Promise.resolve().then(() => this.handleBlocked());
        return;
      }
      try {
        this.attach(new webSocketImplementation(url));
        this.limitTimer = setTimeout(() => this.handleHung(), HANDSHAKE_LIMIT_MS);
      } catch (err) {
        this.phase = 'closed';
        registry.noteFailed(url, this, now());
        throw err;
      }
    }

    isLive(): boolean {
      return this.isConnecting() || this.phase === 'open';
    }

    isReleased(): boolean {
      return this.phase === 'released';
    }

    send(data: string): void {
      if (this.phase === 'open') this.socket?.send(data);
    }

    close(): void {
      if (!this.isLive()) return;
      this.finish();
      this.socket?.close();
    }

    abandon(): void {
      if (!this.isLive()) return;
      clearTimeout(this.limitTimer);
      this.gate?.close();
      this.phase = 'abandoned';
      this.socketProbe.noteClosed();
      this.socket?.close();
    }

    release(): void {
      if (this.phase === 'connecting') this.phase = 'released';
    }

    probe(): Promise<ProbeOutcome> | undefined {
      if (this.phase !== 'open') return undefined;
      return this.socketProbe.start().then((outcome) => {
        if (outcome === 'unanswered') this.handleDead();
        return outcome;
      });
    }

    private isConnecting(): boolean {
      return this.phase === 'connecting' || this.phase === 'released';
    }

    private attach(socket: WebSocket): void {
      this.socket = socket;
      socket.onopen = (ev) => this.handleOpen(ev);
      socket.onerror = (ev) => this.handleError(ev);
      socket.onclose = (ev) => this.handleClose(ev);
      socket.onmessage = (ev) => this.handleMessage(ev);
    }

    /** Leaves the live phases and tells the registry how it ended. */
    private finish(hung = false): void {
      clearTimeout(this.limitTimer);
      // Flush messages that were ready, in order, first.
      this.gate?.close();
      const connecting = this.isConnecting();
      this.phase = 'closed';
      this.socketProbe.noteClosed();
      if (!connecting) registry.noteClosed(this.url, this);
      else if (hung) registry.noteHung(this.url, this, now());
      else registry.noteFailed(this.url, this, now());
    }

    private handleBlocked(): void {
      if (this.phase !== 'connecting') return;
      this.gate?.close();
      this.phase = 'closed';
      this.onerror?.(new Event('error'));
    }

    private handleOpen(ev: Event): void {
      if (this.phase === 'released') {
        this.handleLateOpen();
        return;
      }
      if (this.phase !== 'connecting') {
        this.socket?.close();
        return;
      }
      clearTimeout(this.limitTimer);
      this.phase = 'open';
      registry.noteOpened(this.url);
      this.onopen?.(ev);
    }

    /** The relay has given up on this object, so the socket goes to a new one. */
    private handleLateOpen(): void {
      clearTimeout(this.limitTimer);
      this.gate?.close();
      this.phase = 'abandoned';
      const { socket } = this;
      if (socket != null && !registry.handOver(this.url, socket)) socket.close();
    }

    private handleHung(): void {
      if (this.isConnecting()) this.handleError(new Event('error'), true);
    }

    private handleError(ev: Event, hung = false): void {
      if (!this.isLive()) return;
      const released = this.isReleased();
      this.finish(hung);
      this.socket?.close();
      if (!released) this.onerror?.(ev);
    }

    private handleClose(ev: Event): void {
      if (!this.isLive()) return;
      const released = this.isReleased();
      this.finish();
      if (!released) this.onclose?.(ev);
    }

    /**
     * The connection is dead, but the browser has not noticed. Chromium sends the
     * `close` event 60 s after `close()` then, so the relay is told right away.
     */
    private handleDead(): void {
      if (this.phase !== 'open') return;
      this.finish();
      this.socket?.close();
      this.onclose?.(new Event('close'));
    }

    private handleMessage(ev: MessageEvent): void {
      if (this.phase !== 'open') return;
      this.socketProbe.noteMessage(ev.data);
      if (this.gate != null) this.gate.handleMessage(ev);
      else this.onmessage?.(ev);
    }
  };
};
