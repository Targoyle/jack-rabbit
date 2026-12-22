import { describe, expect, it } from 'vitest';

import {
  buildDiagnosticText,
  buildReportBody,
  cutToBytes,
  CUT_MARKER,
  type Diagnostics,
  MAX_BODY_BYTES,
  MAX_COMMENT_LENGTH,
  mergeRelays,
} from '@/fork/feedback/report';

const bytes = (text: string) => new TextEncoder().encode(text).length;

const HEAD = '== comment from the reporter ==\n';

const diagnostics = (overrides: Partial<Diagnostics> = {}): Diagnostics => ({
  app: { name: 'JackRabbit', commit: 'abc1234', mode: 'production' },
  time: new Date(Date.UTC(2026, 11, 22, 1, 2, 3)),
  secondsSinceOpened: 12.34,
  location: 'https://app.example/',
  browser: {
    userAgent: 'ExampleBrowser/1.0',
    languages: ['ja', 'en'],
    platform: 'ExampleOS',
    viewport: { width: 1280, height: 720 },
    screen: { width: 1920, height: 1080 },
    devicePixelRatio: 1.5,
    hardwareConcurrency: 8,
    deviceMemory: 8,
    online: true,
    visibility: 'visible',
    hasNostrExtension: false,
  },
  wasm: {
    tier: 'simd',
    capabilities: {
      wasm: true,
      simd: true,
      relaxedSimd: false,
      wasmThreads: true,
      crossOriginIsolated: false,
      sharedMemoryThreads: false,
      hardwareConcurrency: 8,
      webgpu: false,
    },
  },
  signer: { kind: 'nip07', backend: undefined },
  relays: [],
  config: { relayCount: 2, columnTypes: ['Following', 'Search'] },
  lifecycle: { wasDiscarded: false, events: [] },
  errors: [],
  ...overrides,
});

describe('buildReportBody', () => {
  it('puts the comment before the diagnostic text', () => {
    expect(buildReportBody('  the column stays empty \n', 'a: 1')).toBe(
      `${HEAD}the column stays empty\n\na: 1\n`,
    );
  });

  it('says when there is no comment', () => {
    expect(buildReportBody('', 'a: 1')).toBe(`${HEAD}(none)\n\na: 1\n`);
    expect(buildReportBody('   \n ', 'a: 1')).toBe(`${HEAD}(none)\n\na: 1\n`);
  });

  it('limits the comment', () => {
    const body = buildReportBody('x'.repeat(MAX_COMMENT_LENGTH + 10), 'a: 1');
    expect(body).toBe(`${HEAD}${'x'.repeat(MAX_COMMENT_LENGTH)}\n\na: 1\n`);
  });

  it('removes a secret key pasted into the comment', () => {
    const secret = ['nsec', '1', 'q'.repeat(58)].join('');
    const body = buildReportBody(`my key is ${secret}!`, 'a: 1');
    expect(body).not.toContain(secret);
    expect(body).toContain('my key is <secret key removed>!');
  });

  it('keeps a body that is exactly at the limit', () => {
    const whole = buildReportBody('c', 'abcdef');
    expect(buildReportBody('c', 'abcdef', bytes(whole))).toBe(whole);
  });

  it('cuts the diagnostic text to the byte limit and marks the cut', () => {
    const body = buildReportBody('c', 'd'.repeat(MAX_BODY_BYTES));
    expect(bytes(body)).toBe(MAX_BODY_BYTES);
    expect(body.startsWith(`${HEAD}c\n\nddd`)).toBe(true);
    expect(body.endsWith(`d${CUT_MARKER}\n`)).toBe(true);
  });

  it('counts bytes and never splits a multi-byte character', () => {
    // 3 and 4 bytes per character in UTF-8.
    const text = 'あ😀'.repeat(200);
    const comment = 'うさぎ';
    const whole = buildReportBody(comment, text);

    for (let limit = 150; limit < 175; limit += 1) {
      const body = buildReportBody(comment, text, limit);
      expect(bytes(body)).toBeLessThanOrEqual(limit);
      // Everything before the marker is an unchanged prefix of the whole body.
      expect(body.endsWith(`${CUT_MARKER}\n`)).toBe(true);
      expect(whole.startsWith(body.slice(0, -(CUT_MARKER.length + 1)))).toBe(true);
      expect(body).not.toContain('\uFFFD');
      // No more than one character is given up.
      expect(bytes(body)).toBeGreaterThan(limit - 4);
    }
  });

  it('never exceeds a limit too small for the marker', () => {
    for (const limit of [0, 1, 10, 40, 60]) {
      expect(bytes(buildReportBody('あいうえお', 'かきくけこ', limit))).toBeLessThanOrEqual(limit);
    }
  });

  it('stays within the real limit with a long multi-byte report', () => {
    const body = buildReportBody('漢'.repeat(MAX_COMMENT_LENGTH), '字'.repeat(100_000));
    expect(bytes(body)).toBeLessThanOrEqual(MAX_BODY_BYTES);
    expect(bytes(body)).toBeGreaterThan(MAX_BODY_BYTES - 3);
    expect(body).not.toContain('\uFFFD');
  });
});

describe('cutToBytes', () => {
  it('steps back to a character boundary', () => {
    expect(cutToBytes('aあ', 4)).toBe('aあ');
    expect(cutToBytes('aあ', 3)).toBe('a');
    expect(cutToBytes('aあ', 2)).toBe('a');
    expect(cutToBytes('😀', 3)).toBe('');
  });
});

describe('mergeRelays', () => {
  it('lists every relay known to the pool or the registry once', () => {
    const socket = {
      url: 'wss://b.example/',
      live: false,
      released: false,
      failureCount: 2,
      retryInMs: 4_000,
    };
    const merged = mergeRelays(new Map([['wss://a.example/', true]]), [socket]);

    expect(merged).toEqual([
      { url: 'wss://a.example/', connected: true, socket: undefined },
      { url: 'wss://b.example/', connected: undefined, socket },
    ]);
  });
});

describe('buildDiagnosticText', () => {
  it('writes one fact per line under section headers', () => {
    const text = buildDiagnosticText(diagnostics());

    expect(text).toContain('== app ==\nname: JackRabbit\ncommit: abc1234\nbuild mode: production');
    expect(text).toContain('time: 2026-12-22T01:02:03.000Z\nseconds since page opened: 12.3');
    expect(text).toContain('location: https://app.example/');
    expect(text).toContain('languages: ja, en');
    expect(text).toContain('viewport: 1280x720\nscreen: 1920x1080\ndevice pixel ratio: 1.5');
    expect(text).toContain('device memory (GB): 8');
    expect(text).toContain('window.nostr exists: false');
    expect(text).toContain('== wasm ==\nloaded tier: simd\nwasm: true');
    expect(text).toContain('relaxedSimd: false');
    expect(text).toContain('== login ==\nmethod: nip07\n\n== relays ==');
    expect(text).toContain('== relays ==\n(none)');
    expect(text).toContain('configured relays: 2\ncolumn types: Following, Search');
    expect(text.endsWith('== recent errors ==\n(none)')).toBe(true);
  });

  it('says what is missing', () => {
    const base = diagnostics();
    const text = buildDiagnosticText(
      diagnostics({
        app: { ...base.app, commit: undefined },
        browser: { ...base.browser, deviceMemory: undefined },
        wasm: { tier: undefined, capabilities: undefined },
      }),
    );

    expect(text).toContain('commit: (dev)');
    expect(text).not.toContain('device memory');
    expect(text).toContain('loaded tier: not loaded\ncapabilities: unknown');
  });

  it('says where a secret key login keeps the key, and nothing else about it', () => {
    const held = (backend: string | undefined) =>
      buildDiagnosticText(diagnostics({ signer: { kind: 'local', backend } }));

    expect(held('wasm')).toContain('== login ==\nmethod: local\nkey held by: wasm\n\n');
    expect(held('javascript')).toContain('method: local\nkey held by: javascript\n\n');
    // The page was opened again and the key has not been entered yet.
    expect(held(undefined)).toContain('method: local\nkey held by: no session\n\n');
  });

  it('describes each relay without keys or tokens from its URL', () => {
    const pubkey = 'f'.repeat(64);
    const relays = mergeRelays(new Map([[`wss://relay.example/${pubkey}?token=abc`, false]]), [
      {
        url: 'wss://slow.example/',
        live: true,
        released: true,
        failureCount: 1,
        retryInMs: 2_500,
      },
    ]);
    const text = buildDiagnosticText(diagnostics({ relays }));

    expect(text).toContain(
      'wss://relay.example/<redacted>?<redacted> | not connected | socket: not tracked',
    );
    expect(text).toContain(
      'wss://slow.example/ | not in pool | socket: live, handshake outlasted its attempt | consecutive failures: 1 | next attempt allowed in: 2.5 s',
    );
    expect(text).not.toContain(pubkey);
    expect(text).not.toContain('token=abc');
  });

  it('tells what the browser did to the page', () => {
    const events = [
      '2026-12-22T01:00:00.000Z freeze',
      '2026-12-22T01:02:00.000Z resume',
      '2026-12-22T01:02:00.500Z connection check: closed 2, probed 3, unanswered 1',
    ];
    const text = buildDiagnosticText(diagnostics({ lifecycle: { wasDiscarded: true, events } }));

    expect(text).toContain(
      `== page lifecycle ==\ndiscarded before this load: true\n${events.join('\n')}\n\n== `,
    );
  });

  it('says when the browser does not tell whether it discarded the page', () => {
    const text = buildDiagnosticText(
      diagnostics({ lifecycle: { wasDiscarded: undefined, events: [] } }),
    );
    expect(text).toContain('== page lifecycle ==\ndiscarded before this load: unknown\n\n== ');
  });

  it('includes the recent errors', () => {
    const text = buildDiagnosticText(diagnostics({ errors: ['+1.0s error: a', '+2.0s error: b'] }));
    expect(text.endsWith('== recent errors ==\n+1.0s error: a\n+2.0s error: b')).toBe(true);
  });
});
