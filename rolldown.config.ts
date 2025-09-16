import { defineConfig } from 'rolldown';

export default defineConfig({
  input: [
    'src/main.ts',
  ],
  experimental: {
    attachDebugInfo: 'none'
  },
  plugins: [{
    name: 'vite-ignore',
    resolveId(source, importer, options) {
      if (source.startsWith('/api/proxy/')) {
        return { id: source, external: true };
      }
    }
  }]
});
