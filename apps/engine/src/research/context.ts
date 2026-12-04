import type { SiteScope } from "../db/scoped.ts";

/**
 * What research needs to know about the product, kept narrow so the Knowledge
 * module can supply it (its brand pack and retrieval) without research
 * depending on its internals. `loadResearchContext` is the stand-in that reads
 * knowledge chunks directly; the lead can pass a different loader to
 * `createResearchJob`.
 */
export interface ResearchContext {
	/** The brand pack text (voice, audience, positioning), if one exists. */
	brandPack?: string;
	/** Short statements about the product that are true (evidential chunks). */
	productFacts: string[];
}

const MAX_FACTS = 40;
const MAX_FACT_CHARS = 400;
const MAX_BRAND_CHARS = 3000;

/** Evidential chunks, trusted sources first (human, code, crawl). Agent learnings are never facts. */
export async function loadResearchContext(db: SiteScope): Promise<ResearchContext> {
	const chunks = await db.kbChunks.list({ limit: 200 });
	const rank = { human: 0, code: 1, crawl: 2, agent: 3 } as const;
	const evidential = chunks.filter((c) => c.evidential && c.source !== "agent").sort((a, b) => rank[a.source as keyof typeof rank] - rank[b.source as keyof typeof rank]);
	const brand = chunks.find((c) => c.sourceRef === "brand-pack" || c.sourceRef === "brand_pack");
	return {
		brandPack: brand?.text.slice(0, MAX_BRAND_CHARS),
		productFacts: evidential
			.filter((c) => c !== brand)
			.slice(0, MAX_FACTS)
			.map((c) => c.text.replace(/\s+/g, " ").slice(0, MAX_FACT_CHARS)),
	};
}
