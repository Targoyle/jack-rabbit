import * as Kind from 'nostr-tools/kinds';
import { type AddressPointer } from 'nostr-tools/nip19';

/**
 * What an `naddr` (NIP-19) points to, as the request that fetches it.
 *
 * - `Profile`: kind 0. It is fetched like any other profile, so that it shares the cache.
 * - `Replaceable`: one event per author and kind (NIP-01). The identifier is ignored.
 * - `Addressable`: one event per author, kind and `d` tag (NIP-01).
 * - `Unknown`: the kind can not be referred to by an address.
 */
export type AddressTarget =
  | { type: 'Profile'; pubkey: string }
  | { type: 'Replaceable'; kind: number; author: string }
  | { type: 'Addressable'; kind: number; author: string; identifier: string }
  | { type: 'Unknown' };

export const addressTargetOf = (pointer: AddressPointer): AddressTarget => {
  const { kind, pubkey, identifier } = pointer;

  // The wasm scanner yields NaN when the kind is missing.
  if (!Number.isInteger(kind) || kind < 0) return { type: 'Unknown' };

  if (kind === Kind.Metadata) return { type: 'Profile', pubkey };
  if (Kind.isReplaceableKind(kind)) return { type: 'Replaceable', kind, author: pubkey };
  if (Kind.isParameterizedReplaceableKind(kind)) {
    return { type: 'Addressable', kind, author: pubkey, identifier };
  }
  return { type: 'Unknown' };
};
