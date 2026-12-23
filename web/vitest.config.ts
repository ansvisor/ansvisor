import { configDefaults, defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    environment: "jsdom",
    alias: {
      "@": "/src",
    },
    // Playwright's end-to-end tests run with `yarn test:e2e`, not Vitest.
    exclude: [...configDefaults.exclude, "e2e/**"],
  },
})
