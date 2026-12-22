import { type Component, createResource, Show } from 'solid-js';

import { peekCore, startLoadingCore } from '@/wasm/core';

/**
 * Tells which wasm tier this page runs, for the About dialog. Without wasm the
 * JavaScript implementation does the same work, so that is what it says then.
 */
const describeTier = async (): Promise<string> => {
  await startLoadingCore();
  // Not the result of the load: the core is dropped when a call into it fails.
  return peekCore()?.tier ?? 'none (JavaScript)';
};

const WasmTierLabel: Component = () => {
  const [tier] = createResource(describeTier);

  return (
    <p id="wasm-tier" class="text-xs text-fg-secondary">
      wasm:{' '}
      <Show when={tier()} fallback="...">
        {tier()}
      </Show>
    </p>
  );
};

export default WasmTierLabel;
