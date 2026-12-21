/**
 * Test helper: a WebSocket that only changes state when the test tells it to.
 */
export class FakeWebSocket {
  static instances: FakeWebSocket[] = [];

  readonly url: string;

  closed = false;

  sent: string[] = [];

  onopen: ((ev: Event) => void) | null = null;

  onerror: ((ev: Event) => void) | null = null;

  onclose: ((ev: Event) => void) | null = null;

  onmessage: ((ev: MessageEvent) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.onclose?.(new Event('close'));
  }

  static live(): FakeWebSocket[] {
    return FakeWebSocket.instances.filter((ws) => !ws.closed);
  }

  // Test controls, acting as the browser would.
  open() {
    this.onopen?.(new Event('open'));
  }

  fail(message = 'socket failed') {
    this.onerror?.({ message } as unknown as Event);
  }

  receive(data: string) {
    this.onmessage?.({ data } as MessageEvent);
  }
}
