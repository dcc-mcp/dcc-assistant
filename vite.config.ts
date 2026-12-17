import { defineConfig } from 'vite';

// Embedded DCC hosts keep one responsive column independent of native dock
// placement (docs/embedded-hosts.md). Drop legacy dock-branching selectors
// bundled from upstream `@auroraview/agent-ui/skins.css`.
const stripLegacyDockRules = {
  postcssPlugin: 'dcc-assistant-strip-legacy-dock-rules',
  Rule(rule: { selector: string; parent?: { type?: string; nodes?: unknown[]; remove?: () => void }; remove: () => void }) {
    if (!rule.selector.includes('[data-dcc-dock')) return;
    const parent = rule.parent;
    rule.remove();
    if (parent?.type === 'atrule' && Array.isArray(parent.nodes) && parent.nodes.length === 0) {
      parent.remove?.();
    }
  },
};

export default defineConfig({
  base: './',
  css: {
    postcss: {
      plugins: [stripLegacyDockRules],
    },
  },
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
