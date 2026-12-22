/**
 * How long a connection outlives its last use. The pool cannot see when a publish
 * ends, so this is longer than the 4.4 s after which nostr-tools gives up on one.
 */
export const UNUSED_RELAY_CLOSE_MS = 10_000;

type Usage = {
  users: number;
  timer: ReturnType<typeof setTimeout> | undefined;
};

/**
 * Counts the users of each relay, and reports the relays that nobody needs any
 * more: they have had no user for a while, and are not among those to keep.
 */
export class RelayUsage {
  private readonly usages = new Map<string, Usage>();

  /** Undefined until `keep` is called. Every relay is kept until then. */
  private kept: Set<string> | undefined;

  constructor(private readonly onUnused: (url: string) => void) {}

  /** Replaces the relays that are kept even without a user. */
  keep(urls: string[]): void {
    this.kept = new Set(urls);
    this.usages.forEach((usage, url) => this.update(url, usage));
  }

  /** Adds a user. Returns a function that removes it, to be called once. */
  use(url: string): () => void {
    const usage = this.usages.get(url) ?? { users: 0, timer: undefined };
    this.usages.set(url, usage);
    usage.users += 1;
    this.update(url, usage);
    return () => {
      usage.users -= 1;
      this.update(url, usage);
    };
  }

  private update(url: string, usage: Usage): void {
    if (usage.users > 0 || this.kept == null || this.kept.has(url)) {
      clearTimeout(usage.timer);
      usage.timer = undefined;
      return;
    }
    usage.timer ??= setTimeout(() => {
      this.usages.delete(url);
      this.onUnused(url);
    }, UNUSED_RELAY_CLOSE_MS);
  }
}
