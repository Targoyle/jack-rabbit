/**
 * Rust のクレートを wasm にビルドし、public/wasm/ へ置く。
 *
 *   node scripts/buildWasm.mjs                すべて（crates/core の全階層と、crates/signer）
 *   node scripts/buildWasm.mjs --tier simd    crates/core の 1 階層だけ（--tier は複数指定できる）
 *   node scripts/buildWasm.mjs --signer       crates/signer だけ（--tier と組み合わせられる）
 *
 * 階層の定義と選び方は docs/wasm-tiers.md にある。
 */
import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';

const rootDir = path.resolve(import.meta.dirname, '..');
const coreCrate = 'jack-rabbit-core';
const signerCrate = 'jack-rabbit-signer';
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

const parseArgs = (argv) => {
  if (argv.length === 0) return { selectedTiers: tiers, signer: true };

  const selected = [];
  let signer = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--signer') {
      signer = true;
      continue;
    }
    if (argv[i] !== '--tier') throw new Error(`unknown argument: ${argv[i]}`);
    const name = argv[i + 1];
    if (!tiers.some((tier) => tier.name === name)) {
      throw new Error(`unknown tier: ${name} (${tiers.map((tier) => tier.name).join(', ')})`);
    }
    selected.push(name);
    i += 1;
  }
  return { selectedTiers: tiers.filter((tier) => selected.includes(tier.name)), signer };
};

/** クレートを 1 つの階層でビルドし、public/wasm/<dirName>/ に置く。 */
const buildModule = (crateName, tier, dirName) => {
  const artifactName = crateName.replaceAll('-', '_');
  const targetDir = path.join(cargoTargetRoot, tier.name);
  const rustflags =
    tier.targetFeatures.length === 0 ? '' : `-C target-feature=${tier.targetFeatures.join(',')}`;

  console.log(
    `\n== ${crateName}: ${tier.name} (${rustflags === '' ? 'default features' : rustflags})`,
  );
  run(
    'cargo',
    ['build', '--release', '--target', target, '--package', crateName, '--target-dir', targetDir],
    { RUSTFLAGS: rustflags },
  );

  const outDir = path.join(outRoot, dirName);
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
    js: `${dirName}/${artifactName}.js`,
    wasm: `${dirName}/${wasmFile}`,
    bytes: wasmBytes.length,
    sha256: createHash('sha256').update(wasmBytes).digest('hex'),
  };
};

const buildTier = (tier) => ({
  ...buildModule(coreCrate, tier, tier.name),
  targetFeatures: tier.targetFeatures.map((feature) => feature.slice(1)),
});

// 署名では階層による差が出なかったので、baseline だけをビルドする（docs/wasm-tiers.md）。
const buildSigner = () =>
  buildModule(
    signerCrate,
    tiers.find((tier) => tier.name === 'baseline'),
    'signer',
  );

const main = () => {
  const { selectedTiers, signer } = parseArgs(process.argv.slice(2));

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

  const builtSigner = signer ? buildSigner() : undefined;

  // 一部だけをビルドしたときは、ほかの記録を残す。
  const merged = { ...previous.tiers, ...built };
  const manifest = {
    crate: coreCrate,
    rustc: capture('rustc', ['--version']),
    wasmBindgen: capture(wasmBindgenPath, ['--version']),
    tiers: Object.fromEntries(
      tiers
        .filter((tier) => merged[tier.name] != null)
        .map((tier) => [tier.name, merged[tier.name]]),
    ),
    signer: builtSigner ?? previous.signer,
  };
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { encoding: 'utf8' });

  console.log(`\nwrote ${path.relative(rootDir, manifestPath)}`);
  const files = { ...manifest.tiers, ...(manifest.signer && { signer: manifest.signer }) };
  for (const [name, info] of Object.entries(files)) {
    console.log(`  ${name.padEnd(13)} ${String(info.bytes).padStart(8)} bytes`);
  }
};

main();
