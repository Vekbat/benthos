import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        // A change to the simulation or shaders can reuse both engine files.
        manualChunks(id) {
          if (id.endsWith('/three.core.js')) return 'three-core';
          if (id.endsWith('/three.module.js')) return 'three-webgl';
        },
      },
    },
  },
});
