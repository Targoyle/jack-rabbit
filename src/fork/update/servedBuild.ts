/**
 * Tells the build that this page runs from the build that the site serves now,
 * by the module scripts of the top page. A build names them after their
 * contents, so another name means another build.
 */

const SCRIPT_TAG = /<script\b[^>]*>/gi;

const attribute = (tag: string, name: string): string | undefined => {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return match?.[1] ?? match?.[2] ?? match?.[3];
};

/**
 * Paths of the given script addresses that belong to the site of the page, sorted.
 * Scripts of other sites, such as the ones that browser extensions add, are left out.
 */
export const sameSitePaths = (sources: string[], pageUrl: string): string[] => {
  const { origin } = new URL(pageUrl);
  return sources
    .flatMap((source) => {
      try {
        const url = new URL(source, pageUrl);
        return url.origin === origin ? [url.pathname] : [];
      } catch {
        return [];
      }
    })
    .sort();
};

/** Paths of the module scripts that the HTML of the page at `pageUrl` loads from its own site. */
export const moduleScriptPaths = (html: string, pageUrl: string): string[] => {
  const sources = (html.match(SCRIPT_TAG) ?? []).flatMap((tag) => {
    const source = attribute(tag, 'src');
    return attribute(tag, 'type')?.toLowerCase() === 'module' && source != null ? [source] : [];
  });
  return sameSitePaths(sources, pageUrl);
};

/**
 * Whether the site serves another build than the one running. An empty list
 * means that the scripts could not be read, which says nothing about the build.
 */
export const isAnotherBuild = (running: string[], served: string[]): boolean =>
  running.length > 0 &&
  served.length > 0 &&
  (running.length !== served.length || running.some((path, i) => path !== served[i]));
