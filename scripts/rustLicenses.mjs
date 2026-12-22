/**
 * wasm にリンクされる Rust クレートと、Rust 標準ライブラリのライセンス表示を集める。
 *
 * About 画面の依存一覧（public/packageInfo.json）に、npm の依存と同じ形で足すために使う。
 * リンクされるクレートの集合は `cargo tree` で取り、本文は cargo のレジストリに
 * 展開されたクレートのソースから読む。標準ライブラリは cargo の依存に現れないので、
 * 固定のエントリとして足し、本文はツールチェーン同梱のものから読む。
 * 根拠と注意点は docs/licensing/rust-crates.md の 2 節と 3 節にある。
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const rootDir = path.resolve(import.meta.dirname, '..');

// 自分自身のクレート。ライセンスは本体と同じ AGPL-3.0-or-later で、About の冒頭に出る。
// crates/ に足したクレートがここに無いと、レジストリに本文が見つからず、エラーで止まる。
const selfCrates = ['jack-rabbit-core', 'jack-rabbit-signer', 'jack-rabbit-bech32'];

// 標準ライブラリが使う部品のうち、Zlib のもの（foldhash）の表示。
// wasm32 の標準ライブラリで実際に使われるかは未確認なので、安全側に倒して含める。
const zlibLicenseText = `Copyright (c) 2024 Orson Peters

This software is provided 'as-is', without any express or implied warranty. In
no event will the authors be held liable for any damages arising from the use of
this software.

Permission is granted to anyone to use this software for any purpose, including
commercial applications, and to alter it and redistribute it freely, subject to
the following restrictions:

1. The origin of this software must not be misrepresented; you must not claim
    that you wrote the original software. If you use this software in a product,
    an acknowledgment in the product documentation would be appreciated but is
    not required.

2. Altered source versions must be plainly marked as such, and must not be
    misrepresented as being the original software.

3. This notice may not be removed or altered from any source distribution.`;

const capture = (command, args) =>
  execFileSync(command, args, { cwd: rootDir, encoding: 'utf8' }).trim();

/** 公開するすべての wasm（本文の解析と署名）について、リンクされるクレートをまとめて返す。 */
const linkedCrates = () => {
  const output = capture('cargo', [
    'tree',
    '--workspace',
    '-e',
    'normal,no-proc-macro',
    '--target',
    'wasm32-unknown-unknown',
    '--prefix',
    'none',
    '--format',
    '{p}|{l}',
  ]);
  const crates = new Map();
  for (const line of output.split('\n')) {
    // 行末の (*) は、cargo tree が 2 回目以降に出すクレートに付ける印。
    const match = line.match(/^(\S+) v(\S+)(?: \(.*\))?\|(.+?)(?: \(\*\))?$/);
    if (match == null) continue;
    const [, name, version, licenseSpdx] = match;
    if (selfCrates.includes(name)) continue;
    crates.set(`${name}@${version}`, { name, version, licenseSpdx });
  }
  return [...crates.values()].sort((a, b) => a.name.localeCompare(b.name));
};

const crateLicenseText = ({ name, version }) => {
  const cargoHome = process.env.CARGO_HOME ?? path.join(os.homedir(), '.cargo');
  const registryDir = path.join(cargoHome, 'registry', 'src');
  const candidates = fs
    .readdirSync(registryDir)
    .map((registry) => path.join(registryDir, registry, `${name}-${version}`))
    .filter((dir) => fs.existsSync(dir));
  if (candidates.length === 0) {
    throw new Error(`${name} ${version} のソースが ${registryDir} に見つかりません`);
  }
  const dir = candidates[0];
  const files = fs
    .readdirSync(dir)
    .filter((file) => /^(LICENSE|LICENCE|COPYING|NOTICE)/i.test(file))
    .sort();
  if (files.length === 0) {
    throw new Error(`${name} ${version} にライセンス本文のファイルがありません: ${dir}`);
  }
  return files
    .map((file) => `--- ${file} ---\n${fs.readFileSync(path.join(dir, file), 'utf8').trim()}`)
    .join('\n\n');
};

const standardLibrary = () => {
  const version = capture('rustc', ['--version']).replace(/^rustc /, '');
  const sysroot = capture('rustc', ['--print', 'sysroot']);
  const licensesDir = path.join(sysroot, 'share', 'doc', 'rust', 'licenses');
  const read = (file) => fs.readFileSync(path.join(licensesDir, file), 'utf8').trim();
  return {
    name: 'Rust standard library',
    version,
    licenseSpdx: '(MIT OR Apache-2.0) AND Unicode-3.0',
    licenseText: [
      `--- MIT ---\n${read('MIT.txt')}`,
      `--- Unicode-3.0 ---\n${read('Unicode-3.0.txt')}`,
      `--- Zlib ---\n${zlibLicenseText}`,
    ].join('\n\n'),
  };
};

export const collectRustPackages = () => [
  ...linkedCrates().map((crate) => ({ ...crate, licenseText: crateLicenseText(crate) })),
  standardLibrary(),
];
