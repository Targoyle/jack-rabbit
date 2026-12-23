import { describe, expect, it } from 'vitest';

import { maxDescriptionLength, maxTitleLength, summarizeEvent } from '@/fork/embed/eventSummary';

describe('summarizeEvent', () => {
  it('takes the title and the summary of a long-form article', () => {
    const tags = [
      ['d', 'my-article'],
      ['title', 'How it works'],
      ['summary', 'A short explanation.'],
      ['alt', 'Long-form article'],
    ];
    expect(summarizeEvent({ tags })).toEqual({
      title: 'How it works',
      description: 'A short explanation.',
    });
  });

  it('takes the name and the description of a list', () => {
    const tags = [
      ['d', 'list-1'],
      ['name', 'Friends'],
      ['description', 'People I know'],
    ];
    expect(summarizeEvent({ tags })).toEqual({ title: 'Friends', description: 'People I know' });
  });

  it('falls back to the identifier and the alt tag', () => {
    const tags = [
      ['d', 'emoji-set'],
      ['alt', 'A set of custom emojis'],
    ];
    expect(summarizeEvent({ tags })).toEqual({
      title: 'emoji-set',
      description: 'A set of custom emojis',
    });
  });

  it('skips tags that are empty or have no value', () => {
    const tags = [['title', '   '], ['title'], ['name', 'Named'], ['summary', ''], ['d', '']];
    expect(summarizeEvent({ tags })).toEqual({ title: 'Named', description: undefined });
  });

  it('returns nothing for an event without those tags', () => {
    expect(summarizeEvent({ tags: [['p', 'a'.repeat(64)]] })).toEqual({
      title: undefined,
      description: undefined,
    });
  });

  it('cuts long texts without splitting a surrogate pair', () => {
    const title = '😀'.repeat(maxTitleLength + 5);
    const description = 'x'.repeat(maxDescriptionLength + 5);
    const summary = summarizeEvent({
      tags: [
        ['title', title],
        ['summary', description],
      ],
    });
    expect(summary.title).toBe(`${'😀'.repeat(maxTitleLength)}…`);
    expect(summary.description).toBe(`${'x'.repeat(maxDescriptionLength)}…`);
  });

  it('keeps a text of exactly the limit as it is', () => {
    const title = 'x'.repeat(maxTitleLength);
    expect(summarizeEvent({ tags: [['title', title]] }).title).toBe(title);
  });
});
