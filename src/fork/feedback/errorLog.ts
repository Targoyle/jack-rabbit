/**
 * Remembers the last uncaught errors of this page for the bug report.
 * Importing this module in a browser starts the listeners.
 */
import { redact, truncate } from '@/fork/feedback/redact';

export const MAX_ERROR_ENTRIES = 30;
export const MAX_ERROR_ENTRY_LENGTH = 300;

type Thrown = { message: string; frame: string | undefined };

const isFrame = (line: string): boolean => line.startsWith('at ') || /@.*:\d+:\d+$/.test(line);

const firstFrame = (error: Error): string | undefined => {
  const stack = error.stack ?? '';
  // V8 repeats the message, which may span lines, before the frames.
  const start = error.message === '' ? -1 : stack.indexOf(error.message);
  const frames = start < 0 ? stack : stack.slice(start + error.message.length);
  return frames
    .split('\n')
    .map((line) => line.trim())
    .find(isFrame);
};

const describeThrown = (value: unknown): Thrown => {
  if (value instanceof Error) {
    return { message: `${value.name}: ${value.message}`, frame: firstFrame(value) };
  }
  if (typeof value === 'string') return { message: value, frame: undefined };
  // Objects are not serialised: they may be events, with their content.
  const type = value === null ? 'null' : typeof value;
  return { message: `non-Error value (${type})`, frame: undefined };
};

const describeErrorEvent = (event: ErrorEvent): Thrown => {
  const thrown =
    event.error != null
      ? describeThrown(event.error)
      : { message: String(event.message), frame: undefined };
  const location = event.filename
    ? `at ${event.filename}:${event.lineno}:${event.colno}`
    : undefined;
  return { message: thrown.message, frame: thrown.frame ?? location };
};

/** A ring buffer of one-line entries. */
export class ErrorLog {
  private readonly lines: string[] = [];

  record(kind: 'error' | 'rejection', { message, frame }: Thrown, seconds: number): void {
    const location = frame == null ? '' : ` | ${redact(frame)}`;
    const line = `+${seconds.toFixed(1)}s ${kind}: ${redact(message)}${location}`;
    this.lines.push(truncate(line.replace(/\s+/g, ' '), MAX_ERROR_ENTRY_LENGTH));
    if (this.lines.length > MAX_ERROR_ENTRIES) this.lines.shift();
  }

  /** Oldest first. */
  list(): string[] {
    return [...this.lines];
  }
}

export const errorLog = new ErrorLog();

export const installErrorLog = (
  target: EventTarget,
  log: ErrorLog,
  secondsSinceOpened: () => number = () => performance.now() / 1000,
): void => {
  target.addEventListener('error', (event) => {
    log.record('error', describeErrorEvent(event as ErrorEvent), secondsSinceOpened());
  });
  target.addEventListener('unhandledrejection', (event) => {
    const { reason } = event as PromiseRejectionEvent;
    log.record('rejection', describeThrown(reason), secondsSinceOpened());
  });
};

if (typeof window !== 'undefined') installErrorLog(window, errorLog);
