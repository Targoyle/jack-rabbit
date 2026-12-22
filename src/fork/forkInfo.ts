export const upstreamUrl = 'https://github.com/syusui-s/rabbit';

export const repositoryUrl = 'https://github.com/Targoyle/jack-rabbit';

/** The commit this build was made from, shown in the About dialog. Undefined in development. */
export const commit = import.meta.env.VITE_COMMIT as string | undefined;

/**
 * Where users get the source (AGPL section 13): the repository itself.
 * The About dialog tells which commit is running, so that commit must be pushed
 * before the build is published.
 */
export const sourceUrl = repositoryUrl;
