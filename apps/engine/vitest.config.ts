import { defineConfig } from "vitest/config";

// Tests run at the seams in docs/spec.md against a real Postgres (compose
// project aeo-test, started by the global setup if it is not running).
export default defineConfig({
	test: {
		include: ["test/**/*.test.ts"],
		globalSetup: ["test/global-setup.ts"],
		pool: "forks",
		maxWorkers: 2,
		testTimeout: 30_000,
		hookTimeout: 120_000,
	},
});
