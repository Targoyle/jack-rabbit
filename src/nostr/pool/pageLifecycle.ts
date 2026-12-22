/** How often the clock is compared with the previous time. */
export const CLOCK_CHECK_MS = 10_000;

/**
 * A longer gap between two clock checks means that no timers ran at all. It has
 * to exceed the 60 s to which browsers throttle the timers of a background tab.
 */
export const TIMER_GAP_MS = 90_000;

export type PageLifecycleEvent =
  | { type: 'freeze' | 'resume' | 'hidden' | 'pageshow persisted' | 'online' | 'offline' }
  | { type: 'visible'; hiddenMs: number }
  | { type: 'timer gap'; gapMs: number };

export type PageLifecycleListener = (event: PageLifecycleEvent) => void;

export type PageLifecycleOptions = {
  /** Target for `pageshow`, `online` and `offline`. */
  windowTarget: EventTarget;
  /** Target for the events of the Page Lifecycle API and `visibilitychange`. */
  documentTarget: EventTarget & { readonly visibilityState: DocumentVisibilityState };
};

/**
 * Reports what the browser and the PC do to this page: hiding, freezing and
 * restoring it, or stopping all timers. Not every browser has `freeze` and
 * `resume`, and none reports the sleep of the PC, hence the look at the clock.
 */
export class PageLifecycle {
  private readonly listeners: PageLifecycleListener[] = [];

  private hiddenAt: number | undefined;

  private lastClockCheckAt = Date.now();

  constructor({ windowTarget, documentTarget }: PageLifecycleOptions) {
    const noteVisibility = () => {
      if (documentTarget.visibilityState === 'hidden') this.noteHidden();
      else this.noteVisible();
    };
    if (documentTarget.visibilityState === 'hidden') this.hiddenAt = Date.now();

    documentTarget.addEventListener('freeze', () => this.emit({ type: 'freeze' }));
    documentTarget.addEventListener('resume', () => this.noteReturn({ type: 'resume' }));
    documentTarget.addEventListener('visibilitychange', noteVisibility);
    windowTarget.addEventListener('pageshow', (event) => {
      if ((event as PageTransitionEvent).persisted) {
        this.noteReturn({ type: 'pageshow persisted' });
      }
    });
    windowTarget.addEventListener('online', () => this.emit({ type: 'online' }));
    windowTarget.addEventListener('offline', () => this.emit({ type: 'offline' }));
    setInterval(() => this.checkClock(), CLOCK_CHECK_MS);
  }

  /** Listeners run in the order in which they subscribed. */
  subscribe(listener: PageLifecycleListener): void {
    this.listeners.push(listener);
  }

  private emit(event: PageLifecycleEvent): void {
    this.listeners.forEach((listener) => listener(event));
  }

  private noteHidden(): void {
    this.hiddenAt ??= Date.now();
    this.emit({ type: 'hidden' });
  }

  private noteVisible(): void {
    const hiddenMs = this.hiddenAt == null ? 0 : Date.now() - this.hiddenAt;
    this.hiddenAt = undefined;
    this.noteReturn({ type: 'visible', hiddenMs });
  }

  /** Looks at the clock right away, so that the next tick has no old gap to report. */
  private noteReturn(event: PageLifecycleEvent): void {
    this.emit(event);
    this.checkClock();
  }

  private checkClock(): void {
    const now = Date.now();
    const gapMs = now - this.lastClockCheckAt;
    this.lastClockCheckAt = now;
    if (gapMs >= TIMER_GAP_MS) this.emit({ type: 'timer gap', gapMs });
  }
}

/** The one of this page. Undefined outside a browser. */
export const pageLifecycle =
  typeof window === 'undefined' || typeof document === 'undefined'
    ? undefined
    : new PageLifecycle({ windowTarget: window, documentTarget: document });
