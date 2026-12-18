import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    // Bind dual-stack so both http://localhost:5173 and
    // http://127.0.0.1:5173 reach the dev server.
    host: true,
    port: 5173,
    strictPort: true,
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/recharts') || id.includes('node_modules/lodash-es') || id.includes('node_modules/eventemitter3')) {
            return 'charts-vendor';
          }
          if (id.includes('node_modules/cmdk')) return 'cmdk';
          return undefined;
        },
      },
    },
  },
});
