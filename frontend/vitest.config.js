import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

const currentDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: currentDir,
  plugins: [react()],
  test: {
    environment: 'jsdom',
    include: [path.resolve(currentDir, '../tests/frontend/**/*.test.{js,jsx}')],
    setupFiles: [path.resolve(currentDir, '../tests/frontend/setup.js')]
  }
});
