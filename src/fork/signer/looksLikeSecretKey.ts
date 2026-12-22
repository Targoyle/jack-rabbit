/**
 * Whether the text has the shape of a complete secret key: an nsec or 64 hex
 * digits. The checksum is left to the signer worker, because decoding the key
 * here would leave more copies of it on the main thread.
 */
const looksLikeSecretKey = (text: string): boolean =>
  /^(?:[0-9a-f]{64}|nsec1[02-9ac-hj-np-z]{58})$/i.test(text);

export default looksLikeSecretKey;
