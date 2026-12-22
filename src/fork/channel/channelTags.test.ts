import { describe, expect, it } from 'vitest';

import { channelIdOf, repliedMessageIdOf } from '@/fork/channel/channelTags';

const channel = 'a'.repeat(64);
const message = 'b'.repeat(64);
const another = 'c'.repeat(64);
const pubkey = 'd'.repeat(64);

describe('channelIdOf and repliedMessageIdOf', () => {
  it.each([
    ['a root message', [['e', channel, '', 'root']], channel, undefined],
    [
      'a reply',
      [
        ['e', channel, 'wss://relay.example/', 'root'],
        ['e', message, 'wss://relay.example/', 'reply'],
        ['p', pubkey],
      ],
      channel,
      message,
    ],
    [
      'a reply with the tags in the other order',
      [
        ['e', message, '', 'reply'],
        ['e', channel, '', 'root'],
      ],
      channel,
      message,
    ],
    ['a root message without a marker', [['e', channel]], channel, undefined],
    [
      'a pubkey in the place of the marker',
      [['e', channel, 'wss://relay.example/', pubkey]],
      channel,
      undefined,
    ],
    [
      'a reply without markers',
      [
        ['e', channel],
        ['e', another],
        ['e', message],
      ],
      channel,
      message,
    ],
    [
      'a reply with a marker only for the channel',
      [
        ['e', message],
        ['p', pubkey],
        ['e', channel, '', 'root'],
      ],
      channel,
      message,
    ],
    [
      'a reply with a marker only for the message',
      [
        ['e', channel],
        ['e', message, '', 'reply'],
      ],
      channel,
      message,
    ],
    [
      'a mention',
      [
        ['e', channel, '', 'root'],
        ['e', another, '', 'mention'],
      ],
      channel,
      undefined,
    ],
    [
      'the channel marked both as root and as reply',
      [
        ['e', channel, '', 'root'],
        ['e', channel, '', 'reply'],
      ],
      channel,
      undefined,
    ],
    ['only a reply marker', [['e', message, '', 'reply']], undefined, message],
    ['no e tag', [['p', pubkey]], undefined, undefined],
    ['an invalid id', [['e', 'channel', '', 'root'], ['e']], undefined, undefined],
  ])('should read %s', (_, tags, expectedChannel, expectedMessage) => {
    expect(channelIdOf(tags)).toBe(expectedChannel);
    expect(repliedMessageIdOf(tags)).toBe(expectedMessage);
  });
});
