import { defineConfig } from "vitest/config";

// The whole MVP against the running aeo-mvp stack (`pnpm mvp:up`, `pnpm
// mvp:seed-beme`). Run it with `pnpm test:mvp`, which puts the worker on the
// fixture model for the run and restores it afterwards.
export default defineConfig({
	test: {
		include: ["tests/e2e/mvp.e2e.test.ts"],
		testTimeout: 120_000,
		hookTimeout: 180_000,
		fileParallelism: false,
	},
});
