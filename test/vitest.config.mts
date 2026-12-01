import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'src');

export default defineConfig({
  root,
  resolve: {
    alias: [
      { find: /^@\//, replacement: `${src}/` },
      { find: /^server-only$/, replacement: path.join(root, 'test/app/support/empty.ts') },
      { find: /^next\/server$/, replacement: path.join(src, 'node_modules/next/server.js') },
    ],
  },
  test: {
    environment: 'node',
    include: ['test/app/**/*.test.ts'],
    setupFiles: ['test/app/support/setup.ts'],
    restoreMocks: true,
    testTimeout: 15000,
  },
});
