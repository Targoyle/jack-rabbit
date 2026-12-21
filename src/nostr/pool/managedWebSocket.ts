import type { RelaySocketRegistry, TrackedSocket } from '@/nostr/pool/relaySocketRegistry';
import type { VerifyGate } from '@/nostr/pool/verifyGate';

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

type Phase = 'connecting' | 'open' | 'closed' | 'abandoned';

/**
 * Builds a WebSocket implementation for nostr-tools' pool that keeps at most
 * one live socket per relay URL, closes abandoned sockets, and backs off
 * exponentially after failed connection attempts.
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

    constructor(url: string) {
      this.url = url;
      this.gate = createMessageGate?.((ev) => this.onmessage?.(ev));
      if (!registry.admit(url, this, now())) {
        // The relay attaches its handlers right after construction, so fail later.
        Promise.resolve().then(() => this.handleBlocked());
        return;
      }
      try {
        const socket = new webSocketImplementation(url);
        this.socket = socket;
        socket.onopen = (ev) => this.handleOpen(ev);
        socket.onerror = (ev) => this.handleError(ev);
        socket.onclose = (ev) => this.handleClose(ev);
        socket.onmessage = (ev) => this.handleMessage(ev);
      } catch (err) {
        this.phase = 'closed';
        registry.noteFailed(url, this, now());
        throw err;
      }
    }

    isLive(): boolean {
      return this.phase === 'connecting' || this.phase === 'open';
    }

    send(data: string): void {
      if (this.phase === 'open') this.socket?.send(data);
    }

    close(): void {
      if (!this.isLive()) return;
      this.gate?.close();
      const connecting = this.phase === 'connecting';
      this.phase = 'closed';
      if (connecting) registry.noteFailed(this.url, this, now());
      else registry.noteClosed(this.url, this);
      this.socket?.close();
    }

    abandon(): void {
      if (!this.isLive()) return;
      this.gate?.close();
      this.phase = 'abandoned';
      this.socket?.close();
    }

    private handleBlocked(): void {
      if (this.phase !== 'connecting') return;
      this.gate?.close();
      this.phase = 'closed';
      this.onerror?.(new Event('error'));
    }

    private handleOpen(ev: Event): void {
      if (this.phase !== 'connecting') {
        this.socket?.close();
        return;
      }
      this.phase = 'open';
      registry.noteOpened(this.url);
      this.onopen?.(ev);
    }

    private handleError(ev: Event): void {
      if (this.phase === 'closed' || this.phase === 'abandoned') return;
      this.gate?.close();
      const connecting = this.phase === 'connecting';
      this.phase = 'closed';
      if (connecting) registry.noteFailed(this.url, this, now());
      else registry.noteClosed(this.url, this);
      this.socket?.close();
      this.onerror?.(ev);
    }

    private handleClose(ev: Event): void {
      if (this.phase === 'closed' || this.phase === 'abandoned') return;
      // Flush messages that were ready before the close, in order, first.
      this.gate?.close();
      const connecting = this.phase === 'connecting';
      this.phase = 'closed';
      if (connecting) registry.noteFailed(this.url, this, now());
      else registry.noteClosed(this.url, this);
      this.onclose?.(ev);
    }

    private handleMessage(ev: MessageEvent): void {
      if (this.phase !== 'open') return;
      if (this.gate != null) this.gate.handleMessage(ev);
      else this.onmessage?.(ev);
    }
  };
};
