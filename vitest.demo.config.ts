import { defineConfig } from "vitest/config";

// The reader theme (apps/site) at the public HTTP seam. Needs the demo stack
// running (`pnpm demo:up`); the global setup mints an Author token per site
// and publishes the sample posts through the REST API on each run.
export default defineConfig({
	test: {
		include: ["tests/e2e/site-template.e2e.test.ts"],
		globalSetup: ["tests/e2e/demo-setup.ts"],
		testTimeout: 60_000,
		hookTimeout: 180_000,
		fileParallelism: false,
	},
});
