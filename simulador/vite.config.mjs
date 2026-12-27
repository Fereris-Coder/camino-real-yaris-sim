import path from 'node:path';
import fs from 'node:fs';

const localDeps = 'C:/Users/renat/camino-real-deps/node_modules';
const hasLocalDeps = fs.existsSync(path.join(localDeps, 'three'));

export default {
  resolve: {
    alias: hasLocalDeps
      ? {
          three: path.join(localDeps, 'three'),
        }
      : {},
  },
  server: {
    port: 5173,
    strictPort: false,
    watch: {
      usePolling: true,
      interval: 1000,
    },
    fs: {
      allow: ['..', 'C:/Users/renat/camino-real-deps'],
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
  },
};
