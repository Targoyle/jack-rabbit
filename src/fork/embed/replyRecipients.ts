import isValidId from '@/nostr/event/isValidId';
import { type ParsedTextNoteResolved } from '@/nostr/parseTextNote';

import type TextNoteLike from '@/nostr/event/TextNoteLike';

// "<kind>:<pubkey>:<d tag>" (NIP-01). A replaceable event has nothing after the last colon.
const addressRegex = /^\d+:([0-9a-f]{64}):/;

/**
 * Pubkeys of the authors of what a post quotes, as far as the post itself tells.
 *
 * NIP-10 says that the authors of the `q` tags SHOULD be added as `p` tags, to notify them.
 * Such a `p` tag does not mean that the post replies to that person.
 *
 * - `q` tag with an event id: the pubkey is the 4th value.
 * - `q` tag with an address: the pubkey is in the address.
 * - `e` tag with the `mention` marker (the older way to quote): the pubkey is the 5th value.
 * - `nevent` and `naddr` in the content.
 */
export const quotedAuthorsOf = (tags: string[][], parsed: ParsedTextNoteResolved): Set<string> => {
  const authors = new Set<string>();

  tags.forEach((tag) => {
    const [name, value] = tag;
    if (name === 'q' && typeof value === 'string') {
      if (isValidId(value)) {
        if (isValidId(tag[3])) authors.add(tag[3]);
      } else {
        const pubkey = addressRegex.exec(value)?.[1];
        if (pubkey != null) authors.add(pubkey);
      }
    } else if (name === 'e' && tag[3] === 'mention' && isValidId(tag[4])) {
      authors.add(tag[4]);
    }
  });

  parsed.forEach((node) => {
    if (node.type !== 'Bech32Entity') return;
    if (node.data.type === 'nevent' && node.data.data.author != null) {
      authors.add(node.data.data.author);
    } else if (node.data.type === 'naddr') {
      authors.add(node.data.data.pubkey);
    }
  });

  return authors;
};

/**
 * The people that the "replying to" line of a post names.
 *
 * A reply names everyone in its `p` tags, as upstream does.
 * A post that is not a reply leaves out the authors of what it quotes:
 * they are tagged to be notified of the quote, and the quote itself shows who they are.
 *
 * @param isReply whether the post has an event that it replies to
 */
export const replyRecipientsOf = (event: TextNoteLike, isReply: boolean): string[] => {
  const tagged = event.taggedPubkeys();
  if (isReply || tagged.length === 0) return tagged;

  const quoted = quotedAuthorsOf(event.tags, event.parsed());
  if (quoted.size === 0) return tagged;
  return tagged.filter((pubkey) => !quoted.has(pubkey));
};
