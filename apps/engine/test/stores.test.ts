import { SiteProfileSchema, type Site } from "@aeo/contracts";
import { randomUUID } from "node:crypto";
import { createManualClock } from "../src/clock.ts";
import { createMemoryStore } from "../src/stores/memory.ts";
import { defineContentStoreContract } from "./contracts/content-store.contract.ts";

function fakeSite(domain: string): Site {
	return {
		id: randomUUID(),
		slug: domain.replace(/\./g, "-"),
		profile: SiteProfileSchema.parse({ name: domain, domain }),
		createdAt: new Date().toISOString(),
		updatedAt: new Date().toISOString(),
	};
}

defineContentStoreContract("in-memory fake", async () => {
	const clock = createManualClock();
	return {
		store: createMemoryStore({ clock }),
		site: fakeSite("client-a.example"),
		otherSite: fakeSite("client-b.example"),
		async tick() {
			clock.advance(1000);
		},
	};
});
