/** The site is not asked again within this time, however often the page comes back. */
export const MIN_CHECK_GAP_MS = 60_000;

/**
 * Asks whether the site serves a newer build, and reports the first yes once.
 * The caller decides when to ask; this class keeps the questions apart.
 */
export class UpdateWatcher {
  private lastCheckAt = Number.NEGATIVE_INFINITY;

  private checking = false;

  private found = false;

  constructor(
    /** Resolves to true when the site serves another build than the one running. */
    private readonly findUpdate: () => Promise<boolean>,
    private readonly onFound: () => void,
  ) {}

  async check(now: number = Date.now()): Promise<void> {
    if (this.found || this.checking || now - this.lastCheckAt < MIN_CHECK_GAP_MS) return;
    this.checking = true;
    this.lastCheckAt = now;
    try {
      if (await this.findUpdate()) {
        this.found = true;
        this.onFound();
      }
    } catch {
      // Offline, or the site did not answer. The next check asks again.
    } finally {
      this.checking = false;
    }
  }
}
