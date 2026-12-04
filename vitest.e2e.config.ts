import { configDefaults, defineConfig } from "vitest/config";

// End-to-end tests at the public HTTP seam. They need the spike stack running
// (`pnpm spike:up`); the global setup bootstraps users and tokens per run.
// The reader-theme test runs against the demo stack instead (vitest.demo.config.ts),
// the MVP test against the aeo-mvp stack (vitest.mvp.config.ts).
export default defineConfig({
	test: {
		include: ["tests/e2e/**/*.e2e.test.ts"],
		exclude: [...configDefaults.exclude, "tests/e2e/site-template.e2e.test.ts", "tests/e2e/mvp.e2e.test.ts"],
		globalSetup: ["tests/e2e/global-setup.ts"],
		testTimeout: 60_000,
		hookTimeout: 180_000,
		fileParallelism: false,
	},
});
