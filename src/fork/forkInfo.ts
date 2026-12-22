export const upstreamUrl = 'https://github.com/syusui-s/rabbit';

export const repositoryUrl = 'https://github.com/Targoyle/jack-rabbit';

/**
 * The fork author's public key, for the profile link in the About dialog.
 * npub1targ0yle577hpqnumt2u2em78eve07jn6zfq42kyuvp2cr2garnseahjvn in hex.
 */
export const forkAuthorPubkey = '5f468793f9a7bd70827cdad5c5677e3e5997fa53d0920aaac4e302ac0d48e8e7';

/** The commit this build was made from, shown in the About dialog. Undefined in development. */
export const commit = import.meta.env.VITE_COMMIT as string | undefined;

/**
 * Where users get the source (AGPL section 13): the repository itself.
 * The About dialog tells which commit is running, so that commit must be pushed
 * before the build is published.
 */
export const sourceUrl = repositoryUrl;
