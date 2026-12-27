import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.js'],
    setupFiles: ['src/test-messages-dir.js'],
    // A developer's own local model (server/.env) never answers for the models the tests name.
    env: { LOCAL_AI_BASE_URL: '' },
  },
});
