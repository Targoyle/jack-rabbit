import * as Kind from 'nostr-tools/kinds';
import {
  naddrEncode,
  neventEncode,
  noteEncode,
  nprofileEncode,
  npubEncode,
} from 'nostr-tools/nip19';
import { describe, expect, it } from 'vitest';

import {
  mentionedPubkeysOf,
  quotedAuthorsOf,
  replyRecipientsOf,
} from '@/fork/embed/replyRecipients';
import TextNote from '@/nostr/event/TextNote';

const author = '1'.repeat(64);
const quoted = 'a'.repeat(64);
const mentioned = 'b'.repeat(64);
const parent = 'c'.repeat(64);
const quotedEventId = 'd'.repeat(64);
const parentEventId = 'e'.repeat(64);

const note = (content: string, tags: string[][]): TextNote =>
  new TextNote({
    id: 'f'.repeat(64),
    sig: '0'.repeat(128),
    kind: Kind.ShortTextNote,
    pubkey: author,
    created_at: 1700000000,
    content,
    tags,
  });

const isReply = (event: TextNote) => event.replyingToEvent() != null || event.rootEvent() != null;
const recipients = (event: TextNote) => replyRecipientsOf(event, isReply(event));

describe('replyRecipientsOf', () => {
  it('leaves out the author of a quoted event', () => {
    const event = note(`nostr:${neventEncode({ id: quotedEventId })}\nlook`, [
      ['q', quotedEventId, 'wss://relay.example/', quoted],
      ['p', quoted],
    ]);
    expect(recipients(event)).toEqual([]);
  });

  it('leaves out the author of a quoted address', () => {
    const naddr = naddrEncode({ kind: 0, pubkey: quoted, identifier: '' });
    const event = note(`nostr:${naddr}\nwho is this`, [
      ['q', `0:${quoted}:`, ''],
      ['p', quoted],
    ]);
    expect(recipients(event)).toEqual([]);
  });

  it('reads the author from an address with an identifier', () => {
    const event = note('an article', [
      ['q', `30023:${quoted}:my-article`, 'wss://relay.example/'],
      ['p', quoted],
    ]);
    expect(recipients(event)).toEqual([]);
  });

  it('reads the author from an nevent in the content when the tag does not tell', () => {
    const nevent = neventEncode({ id: quotedEventId, author: quoted });
    const event = note(`nostr:${nevent}`, [
      ['q', quotedEventId],
      ['p', quoted],
    ]);
    expect(recipients(event)).toEqual([]);
  });

  it('reads the author from an e tag with the mention marker', () => {
    const event = note(`nostr:${noteEncode(quotedEventId)}`, [
      ['e', quotedEventId, '', 'mention', quoted],
      ['p', quoted],
    ]);
    expect(recipients(event)).toEqual([]);
  });

  it('leaves out a person mentioned in the content', () => {
    const event = note(`hello nostr:${npubEncode(mentioned)}`, [['p', mentioned, '', 'mention']]);
    expect(recipients(event)).toEqual([]);
  });

  it('leaves out a person mentioned by nprofile or without the prefix', () => {
    const other = '2'.repeat(64);
    const event = note(
      `nostr:${nprofileEncode({ pubkey: mentioned, relays: ['wss://relay.example/'] })} ${npubEncode(other)}`,
      [
        ['p', mentioned],
        ['p', other],
      ],
    );
    expect(recipients(event)).toEqual([]);
  });

  it('leaves out a person mentioned by the index of the tag', () => {
    const event = note('hello #[0]', [['p', mentioned]]);
    expect(recipients(event)).toEqual([]);
  });

  it('leaves out both the quoted author and the mentioned person', () => {
    const event = note(
      `nostr:${npubEncode(mentioned)} nostr:${neventEncode({ id: quotedEventId })}`,
      [
        ['q', quotedEventId, '', quoted],
        ['p', quoted],
        ['p', mentioned],
      ],
    );
    expect(recipients(event)).toEqual([]);
  });

  it('keeps the people who are tagged for no reason that the post tells', () => {
    const event = note(
      `nostr:${npubEncode(mentioned)} nostr:${neventEncode({ id: quotedEventId })}`,
      [
        ['q', quotedEventId, '', quoted],
        ['p', quoted],
        ['p', mentioned],
        ['p', parent],
      ],
    );
    expect(recipients(event)).toEqual([parent]);
  });

  it('keeps everyone when the post is a reply', () => {
    const event = note(
      `nostr:${npubEncode(mentioned)} nostr:${neventEncode({ id: quotedEventId })}`,
      [
        ['e', parentEventId, '', 'root'],
        ['q', quotedEventId, '', quoted],
        ['p', parent],
        ['p', quoted],
        ['p', mentioned],
      ],
    );
    expect(recipients(event)).toEqual([parent, quoted, mentioned]);
  });

  it('keeps the person when the post does not tell who wrote the quoted event', () => {
    const event = note(`nostr:${noteEncode(quotedEventId)}`, [
      ['q', quotedEventId],
      ['p', quoted],
    ]);
    expect(recipients(event)).toEqual([quoted]);
  });

  it('keeps everyone when the post quotes nothing', () => {
    const event = note('hello', [['p', mentioned]]);
    expect(recipients(event)).toEqual([mentioned]);
  });

  it('returns nothing for a post without p tags', () => {
    const event = note(`nostr:${neventEncode({ id: quotedEventId, author: quoted })}`, [
      ['q', quotedEventId, '', quoted],
    ]);
    expect(recipients(event)).toEqual([]);
  });
});

describe('mentionedPubkeysOf', () => {
  it('does not take the author of a quoted event as mentioned', () => {
    const event = note(`nostr:${neventEncode({ id: quotedEventId, author: quoted })} #[0] #[1]`, [
      ['e', quotedEventId],
      ['t', 'tag'],
    ]);
    expect(mentionedPubkeysOf(event.parsed())).toEqual(new Set());
  });
});

describe('quotedAuthorsOf', () => {
  it('ignores values that are not pubkeys', () => {
    const tags = [
      ['q', quotedEventId, '', 'not-a-pubkey'],
      ['q', `0:${'z'.repeat(64)}:`],
      ['q', 'something else'],
      ['q'],
      ['e', quotedEventId, '', 'mention', 'not-a-pubkey'],
      ['e', quotedEventId, '', 'reply', quoted],
      ['a', `30023:${quoted}:article`],
    ];
    expect(quotedAuthorsOf(tags, [])).toEqual(new Set());
  });

  it('collects the authors from all the sources', () => {
    const other = '2'.repeat(64);
    const third = '3'.repeat(64);
    const event = note(`nostr:${naddrEncode({ kind: 30023, pubkey: third, identifier: 'x' })}`, [
      ['q', quotedEventId, '', quoted],
      ['q', `10002:${other}:`],
    ]);
    expect(quotedAuthorsOf(event.tags, event.parsed())).toEqual(new Set([quoted, other, third]));
  });
});
