/* eslint import/no-extraneous-dependencies: 0 */
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import { nodePolyfills } from 'vite-plugin-node-polyfills';
import solidPlugin from 'vite-plugin-solid';
import solidSvg from 'vite-plugin-solid-svg';

export default defineConfig({
  plugins: [
    solidPlugin(),
    solidSvg(),
    tailwindcss(),
    nodePolyfills({
      include: ['buffer', 'stream'],
    }),
  ],
  server: {
    port: 3000,
    // jack-rabbit: cargo and uv write into these folders. Watching them makes the
    // dev server stop with EBUSY while a build is running.
    watch: {
      ignored: ['**/.build/**', '**/.tools/**', '**/.venv/**', '**/.uv-cache/**'],
    },
  },
  // Unexpectedly, JSX is replaced by React.createElement due to optimizeDeps.
  // https://github.com/vitejs/vite/issues/17310
  // optimizeDeps: {
  //   extensions: ['jsx'],
  // },
  build: {
    target: 'esnext',
    sourcemap: true,
  },
  resolve: {
    alias: {
      '@/': `${import.meta.dirname}/src/`,
    },
  },
});
