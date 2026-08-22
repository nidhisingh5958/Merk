import { defineConfig } from 'vitest/config';

// Unit tests here only ever exercise the pure, vscode-free parts of the
// scanner subsystem (see src/scanner/types.ts for why that split exists),
// so a plain Node environment is enough — no vscode test harness needed.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
