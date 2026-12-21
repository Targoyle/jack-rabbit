import resolveAsset from '@/utils/resolveAsset';

export const upstreamUrl = 'https://github.com/syusui-s/rabbit';

/** The commit this build was made from. Undefined in development. */
export const commit = import.meta.env.VITE_COMMIT as string | undefined;

/**
 * Where users get the source of the version they are running (AGPL section 13).
 * scripts/buildSite.mjs puts the archive of the built commit there.
 */
export const sourceUrl = (): string =>
  commit == null ? upstreamUrl : resolveAsset(`source/jack-rabbit-${commit}.tar.gz`);
