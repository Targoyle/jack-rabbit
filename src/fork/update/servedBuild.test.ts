import { describe, expect, it } from 'vitest';

import { isAnotherBuild, moduleScriptPaths, sameSitePaths } from '@/fork/update/servedBuild';

const PAGE = 'https://client.example/';

const builtHtml = (entry: string) => `<!doctype html>
<html lang="ja">
  <head>
    <meta charset="utf-8" />
    <title>JackRabbit</title>
    <script type="module" crossorigin src="/assets/${entry}"></script>
    <link rel="modulepreload" crossorigin href="/assets/web-B_xYOoxu.js">
    <link rel="stylesheet" crossorigin href="/assets/index-BESEUdHL.css">
  </head>
  <body>
    <noscript>You need to enable JavaScript to run this app.</noscript>
    <div id="root"></div>
  </body>
</html>`;

describe('moduleScriptPaths', () => {
  it('should return the entry script of a built page', () => {
    expect(moduleScriptPaths(builtHtml('index-Cfsx5MeW.js'), PAGE)).toStrictEqual([
      '/assets/index-Cfsx5MeW.js',
    ]);
  });

  it('should return the scripts of a page of the development server', () => {
    const html = `<head><script type="module" src="/@vite/client"></script></head>
      <body><script src="/src/index.tsx" type="module"></script></body>`;
    expect(moduleScriptPaths(html, 'http://localhost:3000/')).toStrictEqual([
      '/@vite/client',
      '/src/index.tsx',
    ]);
  });

  it('should resolve a relative address against the page', () => {
    const html = `<script type="module" src="./assets/index-a.js"></script>`;
    expect(moduleScriptPaths(html, 'https://client.example/app/')).toStrictEqual([
      '/app/assets/index-a.js',
    ]);
  });

  it('should read single quotes, no quotes and upper case', () => {
    const html = `<SCRIPT TYPE='module' SRC='/assets/a.js'></SCRIPT>
      <script type=module src=/assets/b.js></script>`;
    expect(moduleScriptPaths(html, PAGE)).toStrictEqual(['/assets/a.js', '/assets/b.js']);
  });

  it('should leave out scripts that are not modules, inline ones and other sites', () => {
    const html = `<script src="/classic.js"></script>
      <script type="module">import '/inline.js';</script>
      <script type="module" src="https://other.example/assets/index-a.js"></script>
      <script type="module" src="/assets/index-a.js"></script>`;
    expect(moduleScriptPaths(html, PAGE)).toStrictEqual(['/assets/index-a.js']);
  });

  it('should return nothing for a page without scripts', () => {
    expect(moduleScriptPaths('<html><body>502 Bad Gateway</body></html>', PAGE)).toStrictEqual([]);
    expect(moduleScriptPaths('', PAGE)).toStrictEqual([]);
  });
});

describe('sameSitePaths', () => {
  it('should drop the query, sort the paths and leave out other sites', () => {
    const sources = [
      'https://client.example/assets/b.js?v=1',
      'chrome-extension://abcdefgh/nostr-provider.js',
      'https://client.example/assets/a.js',
    ];
    expect(sameSitePaths(sources, PAGE)).toStrictEqual(['/assets/a.js', '/assets/b.js']);
  });

  it('should leave out an address that cannot be read', () => {
    expect(sameSitePaths(['http://[', '/assets/a.js'], PAGE)).toStrictEqual(['/assets/a.js']);
  });
});

describe('isAnotherBuild', () => {
  const running = moduleScriptPaths(builtHtml('index-Cfsx5MeW.js'), PAGE);

  it('should be false while the site serves the running build', () => {
    expect(isAnotherBuild(running, moduleScriptPaths(builtHtml('index-Cfsx5MeW.js'), PAGE))).toBe(
      false,
    );
  });

  it('should be true when the entry script has another name', () => {
    expect(isAnotherBuild(running, moduleScriptPaths(builtHtml('index-DHBDpR-i.js'), PAGE))).toBe(
      true,
    );
  });

  it('should be true when the number of scripts differs', () => {
    expect(isAnotherBuild(['/a.js'], ['/a.js', '/b.js'])).toBe(true);
  });

  it('should be false when either side could not be read', () => {
    expect(isAnotherBuild(running, [])).toBe(false);
    expect(isAnotherBuild([], running)).toBe(false);
  });
});
