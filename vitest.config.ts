import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // The phone has few spare cores: run files one at a time so the end-to-end server test is not starved.
    fileParallelism: false,
    projects: [
      {
        test: {
          name: 'node',
          include: ['test/*.test.ts'],
          setupFiles: ['test/setup.ts'],
          environment: 'node',
          fileParallelism: false,
          testTimeout: 20000,
          hookTimeout: 60000,
        },
      },
      {
        // Vue components in a fake DOM (happy-dom, pure JS): the phone's surfaces without a browser.
        plugins: [vue()],
        resolve: { alias: { '~': fileURLToPath(new URL('./app', import.meta.url)) } },
        test: {
          name: 'components',
          include: ['test/components/**/*.test.ts'],
          environment: 'happy-dom',
          fileParallelism: false,
        },
      },
    ],
  },
})
