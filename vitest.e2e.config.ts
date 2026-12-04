import { defineConfig } from "vitest/config";

// End-to-end tests at the public HTTP seam. They need the spike stack running
// (`pnpm spike:up`); the global setup bootstraps users and tokens per run.
export default defineConfig({
	test: {
		include: ["tests/e2e/**/*.e2e.test.ts"],
		globalSetup: ["tests/e2e/global-setup.ts"],
		testTimeout: 60_000,
		hookTimeout: 180_000,
		fileParallelism: false,
	},
});
