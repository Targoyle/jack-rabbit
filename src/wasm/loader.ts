/**
 * wasm の読み込み。
 *
 * 生成物は public/wasm/ に置かれ、ビルド時には参照しない（Vite も tsc も wasm の有無を知らない）。
 * 実行時に manifest.json を取りにいき、取得できなければ undefined を返す。
 * 呼び出し側は、その場合に JavaScript の実装を使う。
 */
import { detectCapabilities } from '@/wasm/capabilities';
import { selectTier, WasmTiers, type WasmFeatureSupport, type WasmTier } from '@/wasm/tiers';

/**
 * 秘密鍵での署名と NIP-04 の関数（crates/core/src/signer.rs）。署名用の Worker だけが使う。
 * 想定できる失敗では undefined を返す。例外は、wasm の異常終了だけを意味する。
 */
export type SignerExports = {
  signerLogin: (secret: Uint8Array) => string | undefined;
  signerPublicKey: () => string | undefined;
  signerLogout: () => void;
  signerSign: (id: Uint8Array, auxRand: Uint8Array) => Uint8Array | undefined;
  signerNip04Encrypt: (peer: Uint8Array, plaintext: string, iv: Uint8Array) => string | undefined;
  signerNip04Decrypt: (peer: Uint8Array, payload: string) => string | undefined;
};

/** crates/core が wasm-bindgen で公開している関数。署名の関数は、古い wasm には無い。 */
export type CoreModule = {
  buildFeatures: () => string;
  scanTextNotes: (data: Uint8Array, lengths: Uint32Array) => Uint32Array;
} & Partial<SignerExports>;

const signerExportNames = [
  'signerLogin',
  'signerPublicKey',
  'signerLogout',
  'signerSign',
  'signerNip04Encrypt',
  'signerNip04Decrypt',
] as const satisfies (keyof SignerExports)[];

export const hasSignerExports = (core: CoreModule): core is CoreModule & SignerExports =>
  signerExportNames.every((name) => typeof core[name] === 'function');

export type WasmSource = BufferSource | WebAssembly.Module | URL | string | Response;

type CoreGlue = CoreModule & {
  default: (input: { module_or_path: WasmSource | Promise<WasmSource> }) => Promise<unknown>;
};

export type WasmTierInfo = {
  js: string;
  wasm: string;
  targetFeatures: string[];
  bytes: number;
  sha256: string;
};

export type WasmManifest = {
  crate: string;
  rustc: string;
  wasmBindgen: string;
  tiers: Partial<Record<WasmTier, WasmTierInfo>>;
};

export type LoadedCore = {
  tier: WasmTier;
  core: CoreModule;
};

export const availableTiers = (manifest: WasmManifest): WasmTier[] =>
  WasmTiers.filter((tier) => manifest.tiers[tier] != null);

/**
 * wasm-bindgen が生成した JS を読み込み、wasm を初期化する。
 * wasmSource を省くと、JS と同じ場所にある wasm を取りにいく。
 */
export const instantiateCore = async (
  glueUrl: string,
  wasmSource?: WasmSource,
): Promise<CoreModule> => {
  const glue = (await import(/* @vite-ignore */ glueUrl)) as CoreGlue;
  await glue.default({
    module_or_path: wasmSource ?? new URL(glueUrl.replace(/\.js$/, '_bg.wasm')),
  });
  return glue;
};

const fetchManifest = async (baseUrl: URL): Promise<WasmManifest | undefined> => {
  try {
    const res = await fetch(new URL('manifest.json', baseUrl));
    if (!res.ok) return undefined;
    return (await res.json()) as WasmManifest;
  } catch {
    return undefined;
  }
};

/** wasm の生成物の置き場所。window を使うので、Worker にはメインスレッドで求めた値を渡す。 */
export const defaultBaseUrl = (): URL =>
  new URL(`${import.meta.env.BASE_URL}wasm/`, window.location.href);

/**
 * 実行環境に合う階層の wasm を読み込む。
 * wasm が無い、対応する階層が無い、初期化に失敗した、のいずれでも undefined を返す。
 */
export const loadCore = async (
  options: { baseUrl?: URL; support?: WasmFeatureSupport } = {},
): Promise<LoadedCore | undefined> => {
  const baseUrl = options.baseUrl ?? defaultBaseUrl();
  const manifest = await fetchManifest(baseUrl);
  if (manifest == null) return undefined;

  const support = options.support ?? (await detectCapabilities());
  const tier = selectTier(support, availableTiers(manifest));
  if (tier == null) return undefined;

  const info = manifest.tiers[tier];
  if (info == null) return undefined;

  try {
    // 内容が変わったら URL も変わるように、ハッシュをクエリに付ける。
    const version = info.sha256.slice(0, 16);
    const glueUrl = new URL(`${info.js}?v=${version}`, baseUrl);
    const wasmUrl = new URL(`${info.wasm}?v=${version}`, baseUrl);
    const core = await instantiateCore(glueUrl.href, wasmUrl);
    // 古い manifest と新しいアプリが組み合わさった場合など、必要な関数が無ければ使わない。
    if (typeof core.scanTextNotes !== 'function') {
      throw new Error('the wasm module does not export scanTextNotes');
    }

    const expected = info.targetFeatures.join(',');
    if (core.buildFeatures() !== expected) {
      console.warn(`wasm tier mismatch: expected "${expected}", got "${core.buildFeatures()}"`);
    }
    return { tier, core };
  } catch (err) {
    console.error(`failed to load wasm tier "${tier}"`, err);
    return undefined;
  }
};
