import { defineConfig } from 'vitest/config'
import path from 'node:path'
export default defineConfig({
  test: {
    environment: 'node',
    include: ['lib/**/*.test.ts'],
    env: { TOKEN_ENCRYPTION_KEY: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' },
  },
  resolve: {
    alias: { '@': path.resolve(__dirname, '.') },
  },
})
