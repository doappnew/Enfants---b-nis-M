import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'], fileParallelism: false, testTimeout: 30000, hookTimeout: 30000,
    env: {
      NODE_ENV: 'test',
      ALLOW_PASSWORD_LOGIN: 'true', // les tests s'authentifient par e-mail ; piOnly.test.ts vérifie le comportement par défaut
      API_RATE_LIMIT: '1000000',
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://postgres@localhost:5433/enfants_benis_test',
      JWT_SECRET: 'test-secret-test-secret-test-secret-123456',
      STORAGE_DIR: '/tmp/eb-test-storage',
    },
  },
});
