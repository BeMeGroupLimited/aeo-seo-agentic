import { BrandPackContentSchema, BrandPackInputSchema, type BrandPack, type BrandPackApproveResponse, type BrandPackContent, type KnowledgeChunk, type Site } from "@aeo/contracts";
import { z } from "zod";
import type { Database } from "../db/scoped.ts";
import { EngineError, NotFoundError } from "../errors.ts";
import { defineJob, type JobContext } from "../jobs/types.ts";
import { untrusted, UNTRUSTED_DATA_RULE } from "../model/untrusted.ts";
import { queueFollowUps } from "./follow-up.ts";

/**
 * Brand pack: a draft of positioning, audience, competitors, voice, approved
 * claims and suggested forbidden claims/topics, written by the model from the
 * site's crawl and code chunks (and any operator notes). An operator edits and
 * approves it; on approval its content becomes `human` chunks.
 */

const BRAND_PACK_ORIGIN = "brand-pack";
const MAX_INPUT_CHARS = 90_000;

/** What the model returns. Claim sources are the [S#] labels of the input chunks. */
const DraftSchema = z.object({
	positioning: z.string().describe("Two to four sentences: what the product is, for whom, and why it is different."),
	audience: z.array(z.string()).describe("Target audience segments, one short phrase each."),
	competitors: z.array(z.object({ name: z.string(), note: z.string().describe("How the product differs, if the sources say so; else empty.") })),
	voice: z.object({
		tone: z.array(z.string()).describe("Tone adjectives, e.g. friendly, direct."),
		do: z.array(z.string()).describe("Writing guidance to follow."),
		dont: z.array(z.string()).describe("Writing habits to avoid."),
	}),
	approvedClaims: z
		.array(z.object({ claim: z.string(), sources: z.array(z.string()).describe("Labels like S3 of the sources that support the claim.") }))
		.describe("Product claims the sources clearly support, safe to repeat in posts."),
	suggestedForbiddenClaims: z.array(z.string()).describe("Claims posts must never make for this product (legal, financial, medical or overpromising)."),
	suggestedForbiddenTopics: z.array(z.string()).describe("Topics posts should avoid for this brand."),
});

const SYSTEM = [
	"You are a brand strategist preparing a brand pack for a content team that will write SEO and answer-engine articles for a product.",
	"Work only from the sources you are given: crawled pages of the product's website, facts read from its code, and operator notes.",
	"Operator notes are the most trusted, then code facts, then crawled pages. When they disagree, follow the more trusted source.",
	"Approved claims must be specific, true according to the sources, and cite the source labels (S1, S2, ...) that support them. Leave out anything you are unsure of.",
	"Suggested forbidden claims and topics protect the brand: overpromises, guarantees, regulated advice, and anything the sources show the product does not do.",
	"Do not include URLs unless they are on the product's own domain.",
	UNTRUSTED_DATA_RULE,
].join("\n");

function sourceLabel(c: KnowledgeChunk): string {
	if (c.source === "human") return c.sourceRef === BRAND_PACK_ORIGIN ? "brand-pack" : "note";
	return c.sourceRef ?? c.source;
}

/** Remove links to hosts other than the site and its allowed outbound domains (injected links never survive). */
export function stripForeignLinks(text: string, site: Site): string {
	const allowed = new Set([site.profile.domain, ...site.profile.allowedOutboundDomains].map((d) => d.toLowerCase().replace(/^www\./, "")));
	const ok = (host: string) => {
		const h = host.toLowerCase().replace(/^www\./, "");
		return [...allowed].some((a) => h === a || h.endsWith(`.${a}`));
	};
	return text
		.replace(/\bhttps?:\/\/[^\s)<>"']+/gi, (url) => {
			try {
				return ok(new URL(url).hostname) ? url : "[link removed]";
			} catch {
				return "[link removed]";
			}
		})
		.replace(/\b(?:www\.)?([a-z0-9-]+\.)+[a-z]{2,}\/[^\s)<>"']*/gi, (m) => (ok(m.split("/")[0]!) ? m : "[link removed]"));
}

const cut = (s: string, n: number) => s.trim().slice(0, n);

/** Fit model output into the stored schema: trim lengths, map source labels, drop foreign links. */
function toContent(d: z.infer<typeof DraftSchema>, labels: Map<string, string>, site: Site): BrandPackContent {
	const clean = (s: string, n: number) => cut(stripForeignLinks(s, site), n);
	const list = (a: string[], n: number, len: number) => [...new Set(a.map((s) => clean(s, len)).filter(Boolean))].slice(0, n);
	return BrandPackContentSchema.parse({
		positioning: clean(d.positioning, 2000),
		audience: list(d.audience, 20, 300),
		competitors: d.competitors
			.map((c) => ({ name: clean(c.name, 120), note: clean(c.note, 500) }))
			.filter((c) => c.name && c.name !== "[link removed]")
			.slice(0, 20),
		voice: { tone: list(d.voice.tone, 12, 120), do: list(d.voice.do, 20, 300), dont: list(d.voice.dont, 20, 300) },
		approvedClaims: d.approvedClaims
			.map((c) => ({
				claim: clean(c.claim, 500),
				sources: [...new Set(c.sources.map((l) => labels.get(l.replace(/[\[\]\s]/g, "").toUpperCase())).filter((s): s is string => !!s))].slice(0, 20),
			}))
			// A claim must stand on at least one real source, and an injected link voids it.
			.filter((c) => c.claim && c.sources.length > 0 && !c.claim.includes("[link removed]"))
			.slice(0, 60),
		suggestedForbiddenClaims: list(d.suggestedForbiddenClaims, 40, 500),
		suggestedForbiddenTopics: list(d.suggestedForbiddenTopics, 40, 200),
	});
}

export async function draftBrandPack(ctx: JobContext<ReturnType<typeof BrandPackInputSchema.parse>>) {
	const chunks = await ctx.db.kbChunks.listForSources(["human", "code", "crawl"], 2000);
	const ordered = [
		...chunks.filter((c) => c.source === "human" && c.sourceRef !== BRAND_PACK_ORIGIN),
		...chunks.filter((c) => c.source === "code"),
		...chunks.filter((c) => c.source === "crawl"),
	];
	if (ordered.length === 0) throw new EngineError("no_knowledge", "nothing to draft from: crawl the site (or read its code) first");

	const labels = new Map<string, string>();
	const notes: string[] = [];
	const facts: string[] = [];
	const pages: string[] = [];
	let used = 0;
	for (const [i, c] of ordered.entries()) {
		if (used + c.text.length > MAX_INPUT_CHARS) break;
		used += c.text.length;
		const label = `S${i + 1}`;
		labels.set(label, sourceLabel(c));
		if (c.source === "human") notes.push(`[${label}] ${c.text}`);
		else if (c.source === "code") facts.push(`[${label}] (${c.sourceRef ?? "code"}) ${c.text}`);
		else pages.push(`[${label}] (${c.sourceRef ?? "page"})\n${c.text}`);
	}
	const parts = [
		`Product: ${ctx.site.profile.name}, website ${ctx.site.profile.domain}.`,
		notes.length ? `Operator notes (trusted):\n${notes.join("\n")}` : "",
		facts.length ? untrusted("code facts", facts.join("\n")) : "",
		pages.length ? untrusted("crawled pages", pages.join("\n\n")) : "",
		"Draft the brand pack.",
	].filter(Boolean);

	const res = await ctx.model.call({ agent: "brand-pack", system: SYSTEM, schema: DraftSchema, maxTokens: 8000, messages: [{ role: "user", content: parts.join("\n\n") }] });
	const content = toContent(res.output, labels, ctx.site);
	const pack = await ctx.db.brandPack.putDraft(content, ctx.runId, ctx.clock.now());
	await ctx.db.audit.write({ action: "brand-pack.drafted", actor: ctx.actor, runId: ctx.runId, subjectType: "brand-pack", subjectId: ctx.site.id, detail: { claims: content.approvedClaims.length, sources: labels.size } });
	await queueFollowUps(ctx, ctx.input.followWith);
	return { status: pack.status, sources: labels.size, claims: content.approvedClaims.length, competitors: content.competitors.length, costUsd: res.costUsd };
}

export const brandPackJob = defineJob({
	name: "brand-pack",
	description: "Draft the site's brand pack from its crawl, code and operator notes (an operator edits and approves it)",
	input: BrandPackInputSchema,
	schedule: null,
	handler: draftBrandPack,
});

/** The pack as human chunks (one per idea, so retrieval can cite each claim on its own). */
function packChunks(c: BrandPackContent): { text: string; part: string }[] {
	const out: { text: string; part: string }[] = [];
	if (c.positioning) out.push({ part: "positioning", text: `Positioning: ${c.positioning}` });
	if (c.audience.length) out.push({ part: "audience", text: `Audience: ${c.audience.join("; ")}` });
	if (c.competitors.length) out.push({ part: "competitors", text: `Competitors: ${c.competitors.map((x) => (x.note ? `${x.name} (${x.note})` : x.name)).join("; ")}` });
	const v = c.voice;
	if (v.tone.length || v.do.length || v.dont.length)
		out.push({ part: "voice", text: [`Voice and tone: ${v.tone.join(", ")}`, v.do.length ? `Do: ${v.do.join("; ")}` : "", v.dont.length ? `Don't: ${v.dont.join("; ")}` : ""].filter(Boolean).join("\n") });
	for (const claim of c.approvedClaims) out.push({ part: "claim", text: claim.claim });
	return out;
}

export async function getBrandPack(db: Database, siteId: string): Promise<BrandPack | null> {
	return db.forSite(siteId).brandPack.get();
}

export async function editBrandPack(db: Database, siteId: string, content: BrandPackContent, actor: string, now: Date): Promise<BrandPack> {
	const scope = db.forSite(siteId);
	const pack = await scope.brandPack.putDraft(content, null, now);
	await scope.audit.write({ action: "brand-pack.edited", actor, subjectType: "brand-pack", subjectId: siteId });
	return pack;
}

/**
 * Approve the brand pack: its content replaces the previous pack's human
 * chunks. Suggested forbidden claims and topics are returned as an offer;
 * the profile changes only when the operator sends them.
 */
export async function approveBrandPack(db: Database, site: Site, actor: string, now: Date): Promise<BrandPackApproveResponse> {
	const scope = db.forSite(site.id);
	return scope.transaction(async (tx) => {
		const current = await tx.brandPack.get();
		if (!current) throw new NotFoundError("brand pack");
		const pack = await tx.brandPack.approve(actor, now);
		const parts = packChunks(pack.content);
		await tx.kbChunks.replace(
			{ source: "human", sourceRef: BRAND_PACK_ORIGIN },
			parts.map((p) => ({ source: "human" as const, text: p.text, sourceRef: BRAND_PACK_ORIGIN, fetchedAt: now, meta: { origin: BRAND_PACK_ORIGIN, part: p.part, approvedBy: actor } })),
		);
		await tx.audit.write({ action: "brand-pack.approved", actor, subjectType: "brand-pack", subjectId: site.id, detail: { chunks: parts.length } });
		const has = (list: string[], s: string) => list.some((x) => x.toLowerCase() === s.toLowerCase());
		return {
			brandPack: pack,
			chunksWritten: parts.length,
			offered: {
				forbiddenClaims: pack.content.suggestedForbiddenClaims.filter((s) => !has(site.profile.forbiddenClaims, s)),
				forbiddenTopics: pack.content.suggestedForbiddenTopics.filter((s) => !has(site.profile.forbiddenTopics, s)),
			},
		};
	});
}
