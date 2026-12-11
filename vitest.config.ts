import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    setupFiles: ['test/setup.ts'],
    environment: 'node',
    // The phone has few spare cores: run files one at a time so the end-to-end server test is not starved.
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 60000,
  },
})
