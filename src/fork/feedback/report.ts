/**
 * Builds the text of a bug report. No DOM here: `collect.ts` reads the values.
 * Only what `Diagnostics` names can end up in a report.
 */
import { removeSecretKeys, sanitizeRelayUrl, truncate } from '@/fork/feedback/redact';

import type { RelaySnapshot } from '@/nostr/pool/relaySocketRegistry';
import type { Capabilities } from '@/wasm/capabilities';

export const MAX_BODY_BYTES = 200_000;
export const MAX_COMMENT_LENGTH = 2_000;
export const CUT_MARKER = '\n... cut here to fit the size limit ...';

export type RelayReport = {
  url: string;
  /** Undefined when the pool no longer holds the relay. */
  connected: boolean | undefined;
  /** Undefined when the socket registry has never seen the relay. */
  socket: RelaySnapshot | undefined;
};

type Size = { width: number; height: number };

export type Diagnostics = {
  app: { name: string; commit: string | undefined; mode: string };
  time: Date;
  secondsSinceOpened: number;
  /** Origin and path only: the query and the hash can carry ids. */
  location: string;
  browser: {
    userAgent: string;
    languages: readonly string[];
    platform: string;
    viewport: Size;
    screen: Size;
    devicePixelRatio: number;
    hardwareConcurrency: number | undefined;
    deviceMemory: number | undefined;
    online: boolean;
    visibility: string;
    hasNostrExtension: boolean;
  };
  wasm: { tier: string | undefined; capabilities: Capabilities | undefined };
  /** The login method only. The public key is not part of a report. */
  signer: { kind: string; backend: string | undefined };
  relays: RelayReport[];
  config: { relayCount: number; columnTypes: string[] };
  lifecycle: {
    /** The browser dropped the page to save memory and loaded it again. Undefined if unknown. */
    wasDiscarded: boolean | undefined;
    /** Names, times and counts only. See `lifecycleLog.ts`. */
    events: string[];
  };
  errors: string[];
};

export const mergeRelays = (
  connectionStatus: Map<string, boolean>,
  snapshots: RelaySnapshot[],
): RelayReport[] => {
  const sockets = new Map(snapshots.map((snapshot) => [snapshot.url, snapshot]));
  const urls = new Set([...connectionStatus.keys(), ...sockets.keys()]);
  return [...urls].sort().map((url) => ({
    url,
    connected: connectionStatus.get(url),
    socket: sockets.get(url),
  }));
};

const formatSocket = (socket: RelaySnapshot | undefined): string[] => {
  if (socket == null) return ['socket: not tracked'];
  let state = socket.live ? 'live' : 'none';
  if (socket.released) state = 'live, handshake outlasted its attempt';
  return [
    `socket: ${state}`,
    `consecutive failures: ${socket.failureCount}`,
    `next attempt allowed in: ${(socket.retryInMs / 1000).toFixed(1)} s`,
  ];
};

const formatRelay = ({ url, connected, socket }: RelayReport): string => {
  let state = 'not in pool';
  if (connected != null) state = connected ? 'connected' : 'not connected';
  return [sanitizeRelayUrl(url), state, ...formatSocket(socket)].join(' | ');
};

const formatCapabilities = (capabilities: Capabilities | undefined): string[] => {
  if (capabilities == null) return ['capabilities: unknown'];
  return Object.entries(capabilities).map(([name, value]) => `${name}: ${String(value)}`);
};

const section = (name: string, lines: string[]): string =>
  [`== ${name} ==`, ...(lines.length > 0 ? lines : ['(none)'])].join('\n');

export const buildDiagnosticText = (diagnostics: Diagnostics): string => {
  const { app, browser, wasm, signer, config, lifecycle } = diagnostics;
  const { viewport, screen, deviceMemory } = browser;

  return [
    section('app', [
      `name: ${app.name}`,
      `commit: ${app.commit ?? '(dev)'}`,
      `build mode: ${app.mode}`,
      `time: ${diagnostics.time.toISOString()}`,
      `seconds since page opened: ${diagnostics.secondsSinceOpened.toFixed(1)}`,
      `location: ${diagnostics.location}`,
    ]),
    section('browser', [
      `user agent: ${browser.userAgent}`,
      `languages: ${browser.languages.join(', ')}`,
      `platform: ${browser.platform}`,
      `viewport: ${viewport.width}x${viewport.height}`,
      `screen: ${screen.width}x${screen.height}`,
      `device pixel ratio: ${browser.devicePixelRatio}`,
      `hardware concurrency: ${browser.hardwareConcurrency ?? 'unknown'}`,
      ...(deviceMemory == null ? [] : [`device memory (GB): ${deviceMemory}`]),
      `online: ${browser.online}`,
      `visibility: ${browser.visibility}`,
      `window.nostr exists: ${browser.hasNostrExtension}`,
    ]),
    section('wasm', [
      `loaded tier: ${wasm.tier ?? 'not loaded'}`,
      ...formatCapabilities(wasm.capabilities),
    ]),
    section('login', [
      `method: ${signer.kind}`,
      ...(signer.kind === 'local' ? [`key held by: ${signer.backend ?? 'no session'}`] : []),
    ]),
    section('relays', diagnostics.relays.map(formatRelay)),
    section('config', [
      `configured relays: ${config.relayCount}`,
      `column types: ${config.columnTypes.join(', ') || '(none)'}`,
    ]),
    section('page lifecycle', [
      `discarded before this load: ${lifecycle.wasDiscarded ?? 'unknown'}`,
      ...lifecycle.events,
    ]),
    section('recent errors', diagnostics.errors),
  ].join('\n\n');
};

const byteLength = (text: string): number => new TextEncoder().encode(text).length;

/** Cuts to at most `maxBytes` of UTF-8, between characters. */
export const cutToBytes = (text: string, maxBytes: number): string => {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length <= maxBytes) return text;

  let end = Math.max(0, maxBytes);
  // Bytes of the form 10xxxxxx continue a character: step back to its start.
  while (end > 0 && (bytes[end] & 0xc0) === 0x80) end -= 1;
  return new TextDecoder().decode(bytes.subarray(0, end));
};

/** The request body: the comment, then the diagnostic text, cut if it is too long. */
export const buildReportBody = (
  comment: string,
  diagnosticText: string,
  maxBytes: number = MAX_BODY_BYTES,
): string => {
  const written = truncate(removeSecretKeys(comment.trim()), MAX_COMMENT_LENGTH);
  const head = `== comment from the reporter ==\n${written || '(none)'}\n\n`;
  const body = `${head}${diagnosticText}\n`;
  if (byteLength(body) <= maxBytes) return body;

  const tail = `${CUT_MARKER}\n`;
  const room = maxBytes - byteLength(head) - byteLength(tail);
  // Only a limit smaller than the real one leaves no room for the marker.
  if (room < 0) return cutToBytes(body, maxBytes);
  return `${head}${cutToBytes(diagnosticText, room)}${tail}`;
};
