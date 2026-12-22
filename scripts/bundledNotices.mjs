/**
 * パッケージのファイルからは拾えないライセンス表示を、About 画面の依存一覧に補う。
 *
 * - nostr-wasm と webln は、パッケージにも上流のリポジトリにもライセンスファイルが無い。
 *   generatePackageInfo.mjs が代わりに拾う README には許諾文が無いので、`package.json` の宣言と
 *   MIT の標準の本文に置き換える。
 * - nostr-wasm の wasm には libsecp256k1 がコンパイルされて入っている。npm の依存には
 *   現れないので、固定のエントリとして足す。
 *
 * scripts/licenses/ の本文は、次のファイルをそのまま写したもの。
 *   libsecp256k1-COPYING.txt
 *     https://github.com/bitcoin-core/secp256k1/blob/77af1da9f631fa622fb5b5895fd27be431432368/COPYING
 *   spdx-MIT.txt
 *     https://github.com/spdx/license-list-data/blob/v3.29.0/text/MIT.txt
 * 根拠は docs/licensing/npm-dependencies.md の 3 節にある。
 */
import fs from 'fs/promises';
import path from 'path';

const rootDir = path.resolve(import.meta.dirname, '..');

const withoutLicenseFile = [
  { name: 'nostr-wasm', version: '0.1.0', repository: 'https://github.com/fiatjaf/nostr-wasm' },
  { name: 'webln', version: '0.3.2', repository: 'https://github.com/joule-labs/webln' },
];

// nostr-wasm 0.1.0 が git submodule で指している commit。
const secp256k1Commit = '77af1da9f631fa622fb5b5895fd27be431432368';

const read = async (file) => (await fs.readFile(path.join(rootDir, file), 'utf8')).trim();

// 表示の中身はバージョンごとに確認したもの。依存を上げたら、ここで止めて見直す。
const findPackage = (packages, name, version) => {
  const found = packages.find((p) => p.name === name);
  if (found?.version !== version) {
    throw new Error(
      `${name} が ${version} ではありません。scripts/bundledNotices.mjs の表示を見直してください。`,
    );
  }
  return found;
};

export const addBundledNotices = async (packages) => {
  const mit = await read('scripts/licenses/spdx-MIT.txt');

  for (const { name, version, repository } of withoutLicenseFile) {
    const entry = findPackage(packages, name, version);
    const { author } = JSON.parse(await read(`node_modules/${name}/package.json`));
    // 連絡先は表示に要らないので、名前だけを載せる。
    const authorName = author?.replace(/\s*<.*>/, '');
    entry.licenseText = [
      `${name} ${version} does not include a license file, and neither does its repository:`,
      repository,
      authorName == null
        ? 'Its package.json declares "license": "MIT" and names no author.'
        : `Its package.json declares "license": "MIT" and the author "${authorName}".`,
      'Below is the standard MIT License text from SPDX. The package states no year or copyright holder.',
      '',
      mit,
    ].join('\n');
  }

  const nostrWasm = findPackage(packages, 'nostr-wasm', '0.1.0');
  packages.splice(packages.indexOf(nostrWasm) + 1, 0, {
    name: 'libsecp256k1',
    version: secp256k1Commit.slice(0, 12),
    licenseSpdx: 'MIT',
    licenseText: [
      'Compiled into the WebAssembly binary that nostr-wasm 0.1.0 ships.',
      `https://github.com/bitcoin-core/secp256k1/tree/${secp256k1Commit}`,
      '',
      await read('scripts/licenses/libsecp256k1-COPYING.txt'),
    ].join('\n'),
  });
};
