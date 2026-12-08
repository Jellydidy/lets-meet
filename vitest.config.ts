import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@lets-meet/shared': path.resolve(__dirname, 'packages/shared/src/index.ts'),
      '@lets-meet/city-data': path.resolve(__dirname, 'packages/city-data/src/index.ts'),
      '@lets-meet/core': path.resolve(__dirname, 'packages/core/src/index.ts'),
    },
  },
  test: {
    include: [
      'packages/*/src/**/*.test.ts',
      'apps/server/src/**/*.test.ts',
    ],
    environment: 'node',
  },
});
