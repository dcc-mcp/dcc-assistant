import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  build: {
    target: 'chrome90',
    // The host contract loads one stylesheet from the archive index.
    cssCodeSplit: false,
    rollupOptions: {
      preserveEntrySignatures: 'strict',
      onwarn(warning, emit) { if (!(warning.code === 'MODULE_LEVEL_DIRECTIVE' && warning.message.includes('use client'))) emit(warning); },
      input: {index: 'index.html', host: 'src/host.tsx'},
      output: {entryFileNames: chunk => chunk.name === 'host' ? 'host.js' : 'assets/[name]-[hash].js'},
    },
  },
});
