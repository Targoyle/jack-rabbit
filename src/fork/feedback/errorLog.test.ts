import { beforeEach, describe, expect, it } from 'vitest';

import {
  ErrorLog,
  installErrorLog,
  MAX_ERROR_ENTRIES,
  MAX_ERROR_ENTRY_LENGTH,
} from '@/fork/feedback/errorLog';

const withStack = (error: Error, stack: string): Error => {
  error.stack = stack;
  return error;
};

describe('errorLog', () => {
  let target: EventTarget;
  let log: ErrorLog;
  let seconds: number;

  const emit = (type: string, fields: object) => {
    target.dispatchEvent(Object.assign(new Event(type), fields));
  };

  beforeEach(() => {
    target = new EventTarget();
    log = new ErrorLog();
    seconds = 1.25;
    installErrorLog(target, log, () => seconds);
  });

  it('records an error with its first stack line', () => {
    const error = withStack(
      new TypeError('x is undefined'),
      'TypeError: x is undefined\n    at run (https://app.example/a.js:1:2)\n    at b.js:3:4',
    );

    emit('error', { message: 'Uncaught TypeError: x is undefined', error });

    expect(log.list()).toEqual([
      '+1.3s error: TypeError: x is undefined | at run (https://app.example/a.js:1:2)',
    ]);
  });

  it('finds the first frame of a stack without a header', () => {
    const error = withStack(
      new Error('boom'),
      'run@https://app.example/a.js:1:2\nmain@https://app.example/a.js:5:1',
    );

    emit('unhandledrejection', { reason: error });

    expect(log.list()).toEqual(['+1.3s rejection: Error: boom | run@https://app.example/a.js:1:2']);
  });

  it('uses the location of the event when there is no error object', () => {
    emit('error', {
      message: 'Script error.',
      error: null,
      filename: 'https://app.example/a.js',
      lineno: 7,
      colno: 8,
    });

    expect(log.list()).toEqual(['+1.3s error: Script error. | at https://app.example/a.js:7:8']);
  });

  it('does not serialise a value that is not an error', () => {
    emit('unhandledrejection', { reason: { content: 'a private message' } });
    emit('unhandledrejection', { reason: undefined });
    emit('unhandledrejection', { reason: 'connection timed out' });

    expect(log.list()).toEqual([
      '+1.3s rejection: non-Error value (object)',
      '+1.3s rejection: non-Error value (undefined)',
      '+1.3s rejection: connection timed out',
    ]);
  });

  it('redacts messages and frames', () => {
    const pubkey = 'a'.repeat(64);
    const error = withStack(
      new Error(`no profile for ${pubkey}`),
      `Error: no profile for ${pubkey}\n    at https://app.example/a.js?key=${pubkey}:1:2`,
    );

    emit('unhandledrejection', { reason: error });

    expect(log.list()).toEqual([
      '+1.3s rejection: Error: no profile for <hex> | at https://app.example/a.js:1:2',
    ]);
  });

  it('cuts each entry and keeps it on one line', () => {
    emit('unhandledrejection', { reason: `first\nsecond ${'word '.repeat(200)}` });

    const [entry] = log.list();
    expect(entry).toHaveLength(MAX_ERROR_ENTRY_LENGTH);
    expect(entry.startsWith('+1.3s rejection: first second word ')).toBe(true);
    expect(entry).not.toContain('\n');
  });

  it('keeps only the latest entries', () => {
    for (let i = 0; i < MAX_ERROR_ENTRIES + 5; i += 1) {
      seconds = i;
      emit('unhandledrejection', { reason: `error ${i}` });
    }

    const entries = log.list();
    expect(entries).toHaveLength(MAX_ERROR_ENTRIES);
    expect(entries[0]).toBe('+5.0s rejection: error 5');
    expect(entries.at(-1)).toBe('+34.0s rejection: error 34');
  });
});
