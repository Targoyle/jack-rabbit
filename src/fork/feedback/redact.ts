/**
 * Removes what could identify a person, or carry what they wrote, from text that
 * goes into a bug report. For error messages, which the app does not compose
 * itself, this is a safety net: the reporter can read everything before sending.
 */

/** Longer input is cut before the patterns run over it. */
const MAX_INPUT_LENGTH = 4_000;

const urlPattern = /((?:https?|wss?):\/\/[^\s"<>]+)/gi;
/** NIP-19 and NIP-49 strings: public and secret keys, event ids, profiles. */
const nostrIdPattern = /(?:npub|nsec|nprofile|note|nevent|naddr|nrelay|ncryptsec)1[0-9a-z]{6,}/gi;
const secretKeyPattern = /(?:nsec|ncryptsec)1[0-9a-z]+/gi;
/** Public keys, event ids and signatures in hex. */
const hexPattern = /[0-9a-f]{32,}/gi;
/** Mail addresses, which lightning addresses and NIP-05 names look like. */
const addressPattern = /[\w.+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi;
/** Base64 ciphertext, invoices and other long blobs. */
const longRunPattern = /[A-Za-z0-9+]{48,}={0,2}/g;

/** Cuts to at most `length` characters without splitting a surrogate pair. */
export const truncate = (text: string, length: number): string =>
  text.length <= length ? text : text.slice(0, length).replace(/[\uD800-\uDBFF]$/, '');

const redactIds = (text: string): string =>
  text.replace(nostrIdPattern, '<nostr-id>').replace(hexPattern, '<hex>');

/** Drops the user name, the query and the fragment. */
const stripUrl = (url: string): string => {
  // A stack frame ends in `:line:column`, perhaps followed by a parenthesis.
  const suffix = /(?::\d+){0,2}\)*$/.exec(url)?.[0] ?? '';
  const rest = url
    .slice(0, url.length - suffix.length)
    .replace(/^([a-z]+:\/\/)[^/?#]*@/i, '$1')
    .replace(/[?#].*$/, '');
  return `${rest}${suffix}`;
};

export const redact = (input: string): string => {
  // Cutting back to a space leaves no half identifier that the patterns would miss.
  const capped =
    input.length <= MAX_INPUT_LENGTH
      ? input
      : `${input.slice(0, MAX_INPUT_LENGTH).replace(/\S+$/, '')}<cut>`;

  return (
    capped
      // Parsers quote what they could not read. Take everything from the first
      // quotation mark to the last one, because the quoted text may hold more.
      .replace(/"(?:.*"|.*)/s, '"<redacted>"')
      .split(urlPattern)
      // `split` puts the URLs at the odd indices.
      .map((part, index) =>
        index % 2 === 1
          ? redactIds(stripUrl(part))
          : redactIds(part.replace(addressPattern, '<address>')).replace(longRunPattern, '<long>'),
      )
      .join('')
  );
};

/** For the reporter's own comment, which is otherwise sent as written. */
export const removeSecretKeys = (text: string): string =>
  text.replace(secretKeyPattern, '<secret key removed>');

/** Relay URLs can carry a key or an access token in the path or the query. */
export const sanitizeRelayUrl = (url: string): string => {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return '<unreadable URL>';
  }
  const path = parsed.pathname
    .split('/')
    .map((segment) => (segment.length >= 24 ? '<redacted>' : segment))
    .join('/');
  const query = parsed.search === '' ? '' : '?<redacted>';
  return redactIds(`${parsed.protocol}//${parsed.host}${path}${query}`);
};
