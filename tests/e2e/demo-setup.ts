import type { TestProject } from "vitest/node";

import type { DemoSiteKey } from "../../infra/demo/scripts/demo-sites.ts";
import { seedDemoPosts } from "../../infra/demo/scripts/seed-demo-posts.ts";

export default async function setup(project: TestProject): Promise<void> {
	project.provide("demoPosts", await seedDemoPosts(() => {}));
}

declare module "vitest" {
	interface ProvidedContext {
		demoPosts: Record<DemoSiteKey, string[]>;
	}
}
