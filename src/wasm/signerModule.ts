import { detectWasmFeatures } from '@/wasm/capabilities';
import { fetchManifest, instantiateModule, moduleUrls } from '@/wasm/loader';

/**
 * Loads the signer (crates/signer), a wasm module of its own.
 *
 * Only the signer worker may call loadSigner. Everyone else would download code
 * that is of no use without a secret key.
 */

/**
 * What crates/signer exports. Expected failures return undefined. An exception
 * always means that the wasm instance broke.
 */
export type SignerExports = {
  signerLogin: (secret: Uint8Array) => string | undefined;
  signerPublicKey: () => string | undefined;
  signerLogout: () => void;
  signerSign: (id: Uint8Array, auxRand: Uint8Array) => Uint8Array | undefined;
  signerNip04Encrypt: (peer: Uint8Array, plaintext: string, iv: Uint8Array) => string | undefined;
  signerNip04Decrypt: (peer: Uint8Array, payload: string) => string | undefined;
};

const signerExportNames = [
  'signerLogin',
  'signerPublicKey',
  'signerLogout',
  'signerSign',
  'signerNip04Encrypt',
  'signerNip04Decrypt',
] as const satisfies (keyof SignerExports)[];

export const hasSignerExports = (module: Partial<SignerExports>): module is SignerExports =>
  signerExportNames.every((name) => typeof module[name] === 'function');

/**
 * Returns undefined when there is no wasm, no signer in the manifest (one from
 * before the signer became a separate module, for example), or when loading
 * fails. The caller then uses the JavaScript implementation.
 */
export const loadSigner = async (baseUrl: URL): Promise<SignerExports | undefined> => {
  if (!detectWasmFeatures().wasm) return undefined;
  const info = (await fetchManifest(baseUrl))?.signer;
  if (info == null) return undefined;

  try {
    const urls = moduleUrls(info, baseUrl);
    const signer = await instantiateModule<Partial<SignerExports>>(urls.glue.href, urls.wasm);
    if (!hasSignerExports(signer)) {
      throw new Error('the wasm module does not export the signer functions');
    }
    return signer;
  } catch (err) {
    console.error('failed to load the wasm signer', err);
    return undefined;
  }
};
