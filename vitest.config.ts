import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const src = (path: string) => fileURLToPath(new URL(`./src/${path}`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      { find: /^nestjs-file-processing\/s3$/, replacement: src('storage/s3.storage.ts') },
      { find: /^nestjs-file-processing$/, replacement: src('index.ts') },
    ],
  },
  test: {
    globals: true,
    include: ['test/**/*.spec.ts'],
    testTimeout: 20_000,
    coverage: { include: ['src/**'] },
  },
});
