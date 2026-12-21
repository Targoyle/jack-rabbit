export const upstreamUrl = 'https://github.com/syusui-s/rabbit';

export const repositoryUrl = 'https://github.com/Targoyle/jack-rabbit';

/** The commit this build was made from. Undefined in development. */
export const commit = import.meta.env.VITE_COMMIT as string | undefined;

/**
 * Where users get the source of the version they are running (AGPL section 13).
 * The commit must be pushed before the build is published.
 */
export const sourceUrl = commit == null ? repositoryUrl : `${repositoryUrl}/tree/${commit}`;
