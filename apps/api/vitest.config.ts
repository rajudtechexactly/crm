import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    setupFiles: ["src/test/setup.ts"],
    pool: "forks",
    poolOptions: { forks: { singleFork: true } },
    hookTimeout: 30000,
    // Set BEFORE any module loads — config.ts reads NODE_ENV at import time to
    // pick DATABASE_URL_TEST instead of DATABASE_URL. Setting this in
    // beforeAll would be too late (config has already cached the dev URL).
    env: { NODE_ENV: "test" },
  },
});
