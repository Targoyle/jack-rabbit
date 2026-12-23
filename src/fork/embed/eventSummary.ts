/**
 * A short description of an event of a kind that this client can not render.
 *
 * It is made only from tags, because the content of such an event has an unknown format.
 * The tags are the ones that the common kinds share:
 * `title`, `summary` (NIP-23, NIP-53), `name`, `description` (NIP-51, NIP-72) and `alt` (NIP-31).
 */
export type EventSummary = {
  title: string | undefined;
  description: string | undefined;
};

const titleTagNames = ['title', 'name'];
const descriptionTagNames = ['summary', 'description', 'alt'];

export const maxTitleLength = 100;
export const maxDescriptionLength = 300;

// The length is counted in code points, so that a surrogate pair is not cut in half.
const cut = (text: string, maxLength: number): string => {
  const chars = Array.from(text);
  if (chars.length <= maxLength) return text;
  return `${chars.slice(0, maxLength).join('')}…`;
};

const firstTagValue = (tags: string[][], names: string[]): string | undefined => {
  for (const name of names) {
    const tag = tags.find(([tagName, value]) => tagName === name && typeof value === 'string');
    const value = tag?.[1].trim() ?? '';
    if (value.length > 0) return value;
  }
  return undefined;
};

export const summarizeEvent = (event: { tags: string[][] }): EventSummary => {
  const title = firstTagValue(event.tags, titleTagNames) ?? firstTagValue(event.tags, ['d']);
  const description = firstTagValue(event.tags, descriptionTagNames);

  return {
    title: title != null ? cut(title, maxTitleLength) : undefined,
    description: description != null ? cut(description, maxDescriptionLength) : undefined,
  };
};
