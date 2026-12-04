import type { TestProject } from "vitest/node";

import { bootstrapSite, readSpikeEnv } from "./bootstrap.js";
import { SITES, type SiteKey, type SiteTokens } from "./spike-config.js";

export default async function setup(project: TestProject): Promise<void> {
	const env = readSpikeEnv();
	const tokens = {} as Record<SiteKey, SiteTokens>;
	for (const site of Object.values(SITES)) {
		tokens[site.key] = await bootstrapSite(site, env);
	}
	project.provide("spikeTokens", tokens);
}
