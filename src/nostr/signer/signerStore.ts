import { batch, createSignal } from 'solid-js';

import { type LoginResult } from '@/nostr/signer/protocol';
import {
  createLocalSigner,
  nip07Signer,
  type Signer,
  type SignerKind,
} from '@/nostr/signer/signer';
import {
  SignerWorkerClient,
  type SignerWorkerClientOptions,
} from '@/nostr/signer/signerWorkerClient';
import { defaultBaseUrl } from '@/wasm/loader';

/**
 * Which signer is active in this tab, and the public key of the local one.
 *
 * Only the kind is stored in the browser. A tab that starts with the kind
 * `local` has no session until the user enters the secret key again.
 */

export const SIGNER_KIND_STORAGE_KEY = 'JackRabbitSignerKind';

const browserStorage = (): Storage | undefined =>
  typeof window === 'undefined' ? undefined : window.localStorage;

type SignerStoreOptions = Pick<SignerWorkerClientOptions, 'createWorker'>;

export const createSignerStore = (options: SignerStoreOptions = {}) => {
  // Users who logged in before the local signer existed have no stored kind.
  const [signerKind, setSignerKind] = createSignal<SignerKind>(
    browserStorage()?.getItem(SIGNER_KIND_STORAGE_KEY) === 'local' ? 'local' : 'nip07',
  );
  const [localSession, setLocalSession] = createSignal<LoginResult | undefined>(undefined);

  const client = new SignerWorkerClient({
    ...options,
    onSessionLost: () => setLocalSession(undefined),
  });
  const localSigner = createLocalSigner(client, () => localSession()?.pubkey);

  const activeSigner = (): Signer => (signerKind() === 'local' ? localSigner : nip07Signer);

  /** The user chose the local signer, but this tab does not have the key (any more). */
  const needsSecretKey = (): boolean => signerKind() === 'local' && localSession() == null;

  /** Rejects with a SignerError. The key goes to the worker and is not kept here. */
  const loginWithSecretKey = async (secretKey: string): Promise<void> => {
    const session = await client.login(secretKey, defaultBaseUrl().href);
    browserStorage()?.setItem(SIGNER_KIND_STORAGE_KEY, 'local');
    batch(() => {
      setLocalSession(session);
      setSignerKind('local');
    });
  };

  const leaveLocalSigner = () =>
    batch(() => {
      setLocalSession(undefined);
      setSignerKind('nip07');
    });

  const loginWithExtension = (): void => {
    void client.logout();
    browserStorage()?.setItem(SIGNER_KIND_STORAGE_KEY, 'nip07');
    leaveLocalSigner();
  };

  /** Wipes the key and forgets the login method. The caller clears the logged-in flag. */
  const logout = async (): Promise<void> => {
    await client.logout();
    browserStorage()?.removeItem(SIGNER_KIND_STORAGE_KEY);
    leaveLocalSigner();
  };

  return {
    signerKind,
    localSession,
    activeSigner,
    needsSecretKey,
    loginWithSecretKey,
    loginWithExtension,
    logout,
  };
};

export const {
  signerKind,
  localSession,
  activeSigner,
  needsSecretKey,
  loginWithSecretKey,
  loginWithExtension,
  logout,
} = createSignerStore();
