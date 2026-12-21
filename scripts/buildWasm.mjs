/**
 * Rust のクレートを wasm にビルドし、階層ごとに public/wasm/ へ置く。
 *
 *   node scripts/buildWasm.mjs                すべての階層
 *   node scripts/buildWasm.mjs --tier simd    1 階層だけ（--tier は複数指定できる）
 *
 * 階層の定義と選び方は docs/wasm-tiers.md にある。
 */
import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';

const rootDir = path.resolve(import.meta.dirname, '..');
const crateName = 'jack-rabbit-core';
const artifactName = crateName.replaceAll('-', '_');
const target = 'wasm32-unknown-unknown';
const outRoot = path.join(rootDir, 'public', 'wasm');
const cargoTargetRoot = path.join(rootDir, '.build', 'cargo', 'tiers');

// 優先度の高い順。src/wasm/tiers.ts の WasmTiers と名前をそろえる。
const tiers = [
  { name: 'relaxed-simd', targetFeatures: ['+simd128', '+relaxed-simd'] },
  { name: 'simd', targetFeatures: ['+simd128'] },
  { name: 'baseline', targetFeatures: [] },
];

const wasmBindgenPath = path.join(
  rootDir,
  '.tools',
  'bin',
  process.platform === 'win32' ? 'wasm-bindgen.exe' : 'wasm-bindgen',
);

const run = (command, args, env = {}) => {
  execFileSync(command, args, {
    cwd: rootDir,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
};

const capture = (command, args) =>
  execFileSync(command, args, { cwd: rootDir, encoding: 'utf8' }).trim();

const parseTierArgs = (argv) => {
  const selected = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] !== '--tier') throw new Error(`unknown argument: ${argv[i]}`);
    const name = argv[i + 1];
    if (!tiers.some((tier) => tier.name === name)) {
      throw new Error(`unknown tier: ${name} (${tiers.map((tier) => tier.name).join(', ')})`);
    }
    selected.push(name);
    i += 1;
  }
  return selected.length === 0 ? tiers : tiers.filter((tier) => selected.includes(tier.name));
};

const buildTier = (tier) => {
  const targetDir = path.join(cargoTargetRoot, tier.name);
  const rustflags =
    tier.targetFeatures.length === 0 ? '' : `-C target-feature=${tier.targetFeatures.join(',')}`;

  console.log(`\n== ${tier.name} (${rustflags === '' ? 'default features' : rustflags})`);
  run(
    'cargo',
    ['build', '--release', '--target', target, '--package', crateName, '--target-dir', targetDir],
    { RUSTFLAGS: rustflags },
  );

  const outDir = path.join(outRoot, tier.name);
  fs.rmSync(outDir, { recursive: true, force: true });
  run(wasmBindgenPath, [
    '--target',
    'web',
    '--no-typescript',
    '--out-dir',
    outDir,
    '--out-name',
    artifactName,
    path.join(targetDir, target, 'release', `${artifactName}.wasm`),
  ]);

  const wasmFile = `${artifactName}_bg.wasm`;
  const wasmBytes = fs.readFileSync(path.join(outDir, wasmFile));
  return {
    js: `${tier.name}/${artifactName}.js`,
    wasm: `${tier.name}/${wasmFile}`,
    targetFeatures: tier.targetFeatures.map((feature) => feature.slice(1)),
    bytes: wasmBytes.length,
    sha256: createHash('sha256').update(wasmBytes).digest('hex'),
  };
};

const main = () => {
  const selectedTiers = parseTierArgs(process.argv.slice(2));

  if (!fs.existsSync(wasmBindgenPath)) {
    console.error(`wasm-bindgen が見つかりません: ${wasmBindgenPath}`);
    console.error('入れ方は docs/setup.md にあります。');
    process.exit(1);
  }

  const manifestPath = path.join(outRoot, 'manifest.json');
  const previous = fs.existsSync(manifestPath)
    ? JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
    : { tiers: {} };

  const built = {};
  for (const tier of selectedTiers) {
    built[tier.name] = buildTier(tier);
  }

  // 一部の階層だけをビルドしたときは、ほかの階層の記録を残す。
  const merged = { ...previous.tiers, ...built };
  const manifest = {
    crate: crateName,
    rustc: capture('rustc', ['--version']),
    wasmBindgen: capture(wasmBindgenPath, ['--version']),
    tiers: Object.fromEntries(
      tiers
        .filter((tier) => merged[tier.name] != null)
        .map((tier) => [tier.name, merged[tier.name]]),
    ),
  };
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { encoding: 'utf8' });

  console.log(`\nwrote ${path.relative(rootDir, manifestPath)}`);
  for (const [name, info] of Object.entries(manifest.tiers)) {
    console.log(`  ${name.padEnd(13)} ${String(info.bytes).padStart(8)} bytes`);
  }
};

main();
