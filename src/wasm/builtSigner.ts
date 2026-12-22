/**
 * テスト用。public/wasm/ にビルド済みの署名用の wasm を、Node.js で読み込む。
 *
 * wasm は node scripts/buildWasm.mjs で作る。未ビルドなら hasBuiltSigner は false になる。
 */
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

import { instantiateModule, type WasmManifest } from '@/wasm/loader';
import { type SignerExports } from '@/wasm/signerModule';

const wasmDir = path.resolve(import.meta.dirname, '../../public/wasm');
const manifestPath = path.join(wasmDir, 'manifest.json');
const info = fs.existsSync(manifestPath)
  ? (JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as WasmManifest).signer
  : undefined;

export const hasBuiltSigner = info != null;

export const instantiateBuiltSigner = async (): Promise<{
  signer: SignerExports;
  memory: WebAssembly.Memory;
}> => {
  if (info == null) throw new Error('signer not found in manifest');

  const glueUrl = pathToFileURL(path.join(wasmDir, info.js)).href;
  const signer = await instantiateModule<SignerExports>(
    glueUrl,
    fs.readFileSync(path.join(wasmDir, info.wasm)),
  );
  // 初期化済みの wasm-bindgen の JS は、初期化の関数をもう一度呼ぶと wasm の export を返す。
  const glue = (await import(/* @vite-ignore */ glueUrl)) as {
    default: () => Promise<{ memory: WebAssembly.Memory }>;
  };
  const { memory } = await glue.default();
  return { signer, memory };
};
