/**
 * テスト用。public/wasm/ にビルド済みの階層を、Node.js で読み込む。
 *
 * wasm は node scripts/buildWasm.mjs で作る。未ビルドなら builtTiers は空になる。
 */
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

import { detectWasmFeatures } from '@/wasm/capabilities';
import { availableTiers, instantiateCore, type CoreModule, type WasmManifest } from '@/wasm/loader';
import { isTierSupported, type WasmTier } from '@/wasm/tiers';

const wasmDir = path.resolve(import.meta.dirname, '../../public/wasm');
const manifestPath = path.join(wasmDir, 'manifest.json');
const manifest: WasmManifest | undefined = fs.existsSync(manifestPath)
  ? (JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as WasmManifest)
  : undefined;

/** ビルド済みで、かつこの実行環境が対応している階層。 */
export const builtTiers: WasmTier[] =
  manifest == null
    ? []
    : availableTiers(manifest).filter((tier) => isTierSupported(tier, detectWasmFeatures()));

export const instantiateBuiltTier = async (
  tier: WasmTier,
): Promise<{ core: CoreModule; memory: WebAssembly.Memory }> => {
  const info = manifest?.tiers[tier];
  if (info == null) throw new Error(`tier not found in manifest: ${tier}`);

  const glueUrl = pathToFileURL(path.join(wasmDir, info.js)).href;
  const core = await instantiateCore(glueUrl, fs.readFileSync(path.join(wasmDir, info.wasm)));
  // 初期化済みの wasm-bindgen の JS は、初期化の関数をもう一度呼ぶと wasm の export を返す。
  const glue = (await import(/* @vite-ignore */ glueUrl)) as {
    default: () => Promise<{ memory: WebAssembly.Memory }>;
  };
  const { memory } = await glue.default();
  return { core, memory };
};
