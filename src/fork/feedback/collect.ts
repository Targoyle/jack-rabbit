/** Reads the values of a bug report from the page. See `report.ts` for the text. */
import { errorLog } from '@/fork/feedback/errorLog';
import { lifecycleLog } from '@/fork/feedback/lifecycleLog';
import { type Diagnostics, mergeRelays } from '@/fork/feedback/report';
import { commit } from '@/fork/forkInfo';
import { localSession, signerKind } from '@/nostr/signer/signerStore';
import { type Capabilities, detectCapabilities } from '@/wasm/capabilities';
import { peekCore } from '@/wasm/core';

import type { RelaySnapshot } from '@/nostr/pool/relaySocketRegistry';

/** Asking for a WebGPU adapter must not keep the report from being written. */
const CAPABILITY_TIMEOUT_MS = 3_000;

export type DiagnosticSources = {
  connectionStatus: Map<string, boolean>;
  relaySnapshots: RelaySnapshot[];
  relayCount: number;
  columnTypes: string[];
};

const capabilitiesWithinTimeout = (): Promise<Capabilities | undefined> =>
  Promise.race([
    detectCapabilities().catch(() => undefined),
    new Promise<undefined>((resolve) => {
      setTimeout(() => resolve(undefined), CAPABILITY_TIMEOUT_MS);
    }),
  ]);

export const collectDiagnostics = async (sources: DiagnosticSources): Promise<Diagnostics> => {
  const capabilities = await capabilitiesWithinTimeout();
  const deviceMemory: unknown = Reflect.get(navigator, 'deviceMemory');
  const wasDiscarded: unknown = Reflect.get(document, 'wasDiscarded');

  return {
    app: { name: 'JackRabbit', commit, mode: import.meta.env.MODE },
    time: new Date(),
    secondsSinceOpened: performance.now() / 1000,
    location: `${window.location.origin}${window.location.pathname}`,
    browser: {
      userAgent: navigator.userAgent,
      languages: navigator.languages,
      platform: navigator.platform,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      screen: { width: window.screen.width, height: window.screen.height },
      devicePixelRatio: window.devicePixelRatio,
      hardwareConcurrency: navigator.hardwareConcurrency,
      deviceMemory: typeof deviceMemory === 'number' ? deviceMemory : undefined,
      online: navigator.onLine,
      visibility: document.visibilityState,
      hasNostrExtension: window.nostr != null,
    },
    wasm: { tier: peekCore()?.tier, capabilities },
    signer: { kind: signerKind(), backend: localSession()?.backend },
    relays: mergeRelays(sources.connectionStatus, sources.relaySnapshots),
    config: { relayCount: sources.relayCount, columnTypes: sources.columnTypes },
    lifecycle: {
      wasDiscarded: typeof wasDiscarded === 'boolean' ? wasDiscarded : undefined,
      events: lifecycleLog.list(),
    },
    errors: errorLog.list(),
  };
};
