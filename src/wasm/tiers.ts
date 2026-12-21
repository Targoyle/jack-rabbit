/**
 * wasm の階層。同じ Rust のソースを、ターゲット機能を変えてビルドしたもの。
 * 優先度の高い順に書く。scripts/buildWasm.mjs の tiers と名前をそろえる。
 */
export const WasmTiers = ['relaxed-simd', 'simd', 'baseline'] as const;

export type WasmTier = (typeof WasmTiers)[number];

export type WasmFeatureSupport = {
  wasm: boolean;
  simd: boolean;
  relaxedSimd: boolean;
};

export const isTierSupported = (tier: WasmTier, support: WasmFeatureSupport): boolean => {
  if (!support.wasm) return false;
  switch (tier) {
    case 'relaxed-simd':
      return support.simd && support.relaxedSimd;
    case 'simd':
      return support.simd;
    case 'baseline':
      return true;
    default:
      return false;
  }
};

/**
 * 実行環境が対応していて、かつビルド済みの階層のうち、優先度が最も高いものを返す。
 * 該当が無ければ undefined を返す。その場合、呼び出し側は JavaScript の実装を使う。
 */
export const selectTier = (
  support: WasmFeatureSupport,
  available: readonly WasmTier[],
): WasmTier | undefined =>
  WasmTiers.find((tier) => available.includes(tier) && isTierSupported(tier, support));
