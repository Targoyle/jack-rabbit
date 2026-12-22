/**
 * Builds the site for publication into .build/site.
 *
 *   node scripts/buildSite.mjs
 *
 * The site shows the commit it was built from and links to the repository, because the
 * AGPL requires offering the source to the users. Push the commit before publishing the site.
 */
import { spawn } from 'node:child_process';
import { stat } from 'node:fs/promises';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const SITE_DIR = path.join(ROOT, '.build', 'site');

export const run = (command, args, { env = {}, input, cwd = ROOT, capture = false } = {}) =>
  new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: [input == null ? 'ignore' : 'pipe', capture ? 'pipe' : 'inherit', 'inherit'],
    });
    let output = '';
    child.stdout?.on('data', (chunk) => {
      output += chunk;
    });
    if (input != null) input.pipe(child.stdin);
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve(output.trim());
      else reject(new Error(`${command} ${args.join(' ')} exited with ${code}`));
    });
  });

const runBin = (bin, args, options) =>
  run(process.execPath, [path.join(ROOT, 'node_modules', bin), ...args], options);

export const buildSite = async () => {
  if ((await run('git', ['status', '--porcelain'], { capture: true })) !== '') {
    throw new Error('Commit the changes first: the published source must match the build.');
  }
  const commit = await run('git', ['rev-parse', '--short=12', 'HEAD'], { capture: true });

  await Promise.all([
    runBin('vitest/vitest.mjs', ['run', '--no-watch']),
    runBin('typescript/bin/tsc', ['--noEmit', '--skipLibCheck']),
  ]);

  // Build every wasm tier into public/wasm/ so that Vite copies it into the site.
  // The app loads it at runtime, and the crates' licenses go into packageInfo.json.
  await run(process.execPath, [path.join(ROOT, 'scripts', 'buildWasm.mjs')]);

  process.env.JACK_RABBIT_REQUIRE_RUST_LICENSES = '1';
  const { default: generatePackageInfo } = await import('./generatePackageInfo.mjs');
  await generatePackageInfo();
  await runBin('vite/bin/vite.js', ['build', '--outDir', SITE_DIR, '--emptyOutDir'], {
    env: { VITE_COMMIT: commit },
  });

  await stat(path.join(SITE_DIR, 'index.html'));
  await stat(path.join(SITE_DIR, 'wasm', 'manifest.json'));
  console.log(`built ${commit} in ${path.relative(ROOT, SITE_DIR)}`);
  return commit;
};

if (process.argv[1] === import.meta.filename) await buildSite();
