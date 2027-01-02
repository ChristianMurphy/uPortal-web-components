import { defineConfig } from 'vite-plus';
const entries: Record<string, string> = {
  'waffle-menu': 'src/components/waffle-menu/waffle-menu.ts',
  'content-carousel': 'src/components/content-carousel/content-carousel.ts',
  esco: 'src/components/esco/index.ts',
  dashboard: 'src/components/dashboard/index.ts',
  content: 'src/components/content-renderer/index.ts',
  'user-profile-menu': 'src/components/user-menu/user-profile-menu.ts',
  'eyebrow-user-info': 'src/components/user-menu/eyebrow-user-info.ts',
  'sidebar-nav': 'src/components/sidebar-nav/sidebar-nav.ts',
  ...(process.env.EXTRA ? { [process.env.EXTRA]: process.env.EXTRA_FILE! } : {}),
};
const c = process.env.COMPONENT;
const ext = process.env.EXTERNAL?.split(',').map((n) => new RegExp(`^${n}(/|$)`)) ?? [];
const shared = process.env.SHARED;
const D = new URL('./node_modules/xstate/dist/', import.meta.url).pathname;
export default defineConfig({
  ...(process.env.ESM
    ? {
        resolve: {
          alias: [
            { find: /^xstate$/, replacement: D + 'xstate.esm.js' },
            { find: 'xstate/persist', replacement: D + 'xstate-persist.esm.js' },
            { find: 'xstate/fsm', replacement: D + 'xstate-fsm.esm.js' },
          ],
        },
      }
    : {}),
  build: {
    outDir: process.env.OUT!,
    emptyOutDir: false,
    target: 'es2023',
    sourcemap: false,
    minify: true,
    rolldownOptions: {
      external: ext,
      input: c ? { [c]: entries[c] } : entries,
      output: c
        ? { format: ext.length ? 'es' : 'iife', entryFileNames: '[name].js' }
        : {
            format: 'es',
            entryFileNames: '[name].js',
            chunkFileNames: '[name]-[hash].js',
            ...(shared
              ? {
                  codeSplitting: {
                    groups: [
                      { name: 'xstate', test: /node_modules\/xstate/ },
                      { name: 'lit', test: /node_modules\/(lit|@lit)/ },
                    ],
                  },
                }
              : {}),
          },
    },
  },
});
