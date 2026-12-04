/**
 * The five gates. Each returns pass/fail with machine-readable reasons
 * (`code`, `message`, `detail`). Model checks are separate calls with their
 * own agent names (fact-checker, rules-checker, reviewer), so a site can route
 * them to another model with MODEL_AGENTS. The draft under review is passed
 * to those models as untrusted data: it was written from crawled text.
 */
import { ctaIds, TEMPLATE_BLOCK, type Draft, type DraftTemplate, type GateName, type GateReason, type GateResult, type GateThresholds } from "@aeo/contracts";
import { z } from "zod";
import type { PostRecord } from "../db/repos/posts.ts";
import type { JobContext } from "../jobs/types.ts";
import { untrusted, UNTRUSTED_DATA_RULE } from "../model/untrusted.ts";
import { briefOf, classifyLink, draftBlocks, draftOf, draftText, urlsInText, wordCount } from "../writing/content.ts";
import type { ContentPorts } from "../writing/ports.ts";

export interface GateContext {
	ctx: JobContext;
	ports: ContentPorts;
	post: PostRecord;
	draft: Draft;
	thresholds: GateThresholds;
	/** Skip the model calls (release after an operator edit re-runs the deterministic checks only). */
	deterministicOnly: boolean;
}

/** A gate result plus optional non-failing notes (e.g. the review score) for the run output. */
export type GateOutcome = GateResult & { info?: Record<string, unknown> };

const reason = (code: string, message: string, detail?: Record<string, unknown>): GateReason => (detail ? { code, message, detail } : { code, message });
const result = (gate: GateName, reasons: GateReason[]): GateResult => ({ gate, pass: reasons.length === 0, reasons });

// --- facts

export const EntailmentSchema = z.object({
	results: z.array(z.object({ claim: z.int().min(0), entailed: z.boolean(), note: z.string() })),
});

export async function factsGate(g: GateContext): Promise<GateResult> {
	const { draft, thresholds } = g;
	const reasons: GateReason[] = [];
	if (draft.claims.length < thresholds.minClaims) {
		reasons.push(reason("too_few_claims", `the draft lists ${draft.claims.length} claims; at least ${thresholds.minClaims} needed`, { claims: draft.claims.length }));
	}
	const ids = [...new Set(draft.claims.flatMap((c) => c.chunkIds))];
	const chunks = new Map((await g.ports.evidence.byIds(g.ctx.db, ids)).map((c) => [c.id, c]));
	const supported: { index: number; text: string; chunks: string[] }[] = [];
	draft.claims.forEach((claim, index) => {
		const unknown = claim.chunkIds.filter((id) => !chunks.has(id));
		const notEvidence = claim.chunkIds.filter((id) => chunks.has(id) && !chunks.get(id)!.evidential);
		if (unknown.length) reasons.push(reason("chunk_unknown", `claim ${index} cites chunks this site does not have`, { claim: index, chunkIds: unknown }));
		if (notEvidence.length) reasons.push(reason("chunk_not_evidence", `claim ${index} cites agent learnings, which are never evidence`, { claim: index, chunkIds: notEvidence }));
		const valid = claim.chunkIds.filter((id) => chunks.get(id)?.evidential);
		if (valid.length === 0) reasons.push(reason("claim_unsupported", `claim ${index} has no supporting knowledge chunk`, { claim: index, text: claim.text }));
		else supported.push({ index, text: claim.text, chunks: valid });
	});

	if (!g.deterministicOnly && thresholds.factsEntailment && supported.length > 0) {
		const system = [
			"You check facts. For each numbered claim, decide whether the cited knowledge chunks state or directly imply it. Anything the chunks do not support is not entailed.",
			"Reply with JSON only: one result per claim, using the claim number given.",
			UNTRUSTED_DATA_RULE,
		].join("\n");
		const body = supported
			.map((s) => untrusted(`claim:${s.index}`, `claim ${s.index}: ${s.text}\n\n${s.chunks.map((id) => `chunk ${id}: ${chunks.get(id)!.text}`).join("\n\n")}`))
			.join("\n\n");
		const res = await g.ctx.model.call({ agent: "fact-checker", system, messages: [{ role: "user", content: `Claims with their cited chunks:\n\n${body}` }], schema: EntailmentSchema, maxTokens: 8000 });
		const verdicts = new Map(res.output.results.map((r) => [r.claim, r]));
		for (const s of supported) {
			const v = verdicts.get(s.index);
			if (!v?.entailed) reasons.push(reason("claim_not_entailed", `claim ${s.index} does not follow from its chunks`, { claim: s.index, text: s.text, note: v?.note ?? "no verdict" }));
		}
	}
	return result("facts", reasons);
}

// --- rules

export const RulesCheckSchema = z.object({
	violations: z.array(z.object({ rule: z.string(), kind: z.enum(["claim", "topic"]), quote: z.string() })),
});

const norm = (s: string) => ` ${s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim()} `;

export async function rulesGate(g: GateContext): Promise<GateResult> {
	const p = g.ctx.site.profile;
	const text = norm(draftText(g.draft));
	const reasons: GateReason[] = [];
	const rules = [...p.forbiddenClaims.map((rule) => ({ rule, kind: "claim" as const })), ...p.forbiddenTopics.map((rule) => ({ rule, kind: "topic" as const }))];
	const hit = new Set<string>();
	for (const r of rules) {
		const phrase = norm(r.rule);
		if (phrase.trim() && text.includes(phrase)) {
			hit.add(r.rule);
			reasons.push(reason(`forbidden_${r.kind}`, `the draft contains the forbidden ${r.kind} "${r.rule}"`, { rule: r.rule, match: "text" }));
		}
	}
	if (!g.deterministicOnly && g.thresholds.rulesModelCheck && rules.length > 0) {
		const system = [
			"You enforce a site's content rules. Find every place the draft states a forbidden claim (even reworded) or discusses a forbidden topic.",
			"Only report rules from the list, quoting the draft. Reply with JSON only; an empty list when nothing breaks a rule.",
			UNTRUSTED_DATA_RULE,
		].join("\n");
		const user = `Rules:\n${JSON.stringify(rules)}\n\nDraft:\n${untrusted("draft-under-review", draftText(g.draft))}`;
		const res = await g.ctx.model.call({ agent: "rules-checker", system, messages: [{ role: "user", content: user }], schema: RulesCheckSchema, maxTokens: 4000 });
		const known = new Map(rules.map((r) => [r.rule, r]));
		for (const v of res.output.violations) {
			const r = known.get(v.rule);
			if (!r || hit.has(r.rule)) continue;
			hit.add(r.rule);
			reasons.push(reason(`forbidden_${r.kind}`, `the draft breaks the rule "${r.rule}"`, { rule: r.rule, match: "model", quote: v.quote.slice(0, 300) }));
		}
	}
	return result("rules", reasons);
}

// --- original

export async function originalGate(g: GateContext): Promise<GateResult> {
	const others = (await g.ctx.db.posts.list({ states: ["checked", "published", "refreshed"], limit: 500 })).filter((p) => p.id !== g.post.id);
	const candidates = others.flatMap((p) => {
		const d = draftOf(p);
		return d ? [{ id: p.id, text: draftText(d), slug: p.slug }] : [];
	});
	const ranked = await g.ports.similarity.rank(g.ctx.db, draftText(g.draft), candidates);
	const max = g.thresholds.originalMaxSimilarity;
	const reasons = ranked
		.filter((r) => r.similarity >= max)
		.map((r) => reason("too_similar", `too close to an existing post (${r.similarity.toFixed(2)} ≥ ${max})`, { postId: r.id, slug: candidates.find((c) => c.id === r.id)?.slug ?? null, similarity: Number(r.similarity.toFixed(4)) }));
	return result("original", reasons);
}

// --- structure

export const JSON_LD_PRIMARY: Record<DraftTemplate, string[]> = {
	answer: ["Article", "BlogPosting"],
	compare: ["Article", "BlogPosting"],
	howto: ["HowTo"],
	glossary: ["DefinedTerm", "Article"],
	best: ["ItemList", "Article"],
	// The theme marks stats posts up as an article whose citation names each figure's source (no Dataset).
	stats: ["Article", "BlogPosting"],
};
/** Optional types that need content to be emitted (apps/site/CONTENT_MODEL.md "Templates"). */
const JSON_LD_NEEDS_BLOCK: Record<string, string> = { HowTo: "steps", DefinedTerm: "definition", ItemList: "rankedList" };
export const JSON_LD_KNOWN = new Set(["Article", "BlogPosting", "FAQPage", "HowTo", "DefinedTerm", "ItemList", "Dataset", "Table", "BreadcrumbList"]);

export async function structureGate(g: GateContext): Promise<GateResult> {
	const { draft, thresholds } = g;
	const p = g.ctx.site.profile;
	const reasons: GateReason[] = [];

	const words = wordCount(draft.answer);
	if (words < thresholds.answerMinWords || words > thresholds.answerMaxWords) {
		reasons.push(reason("answer_length", `the answer has ${words} words; it must have ${thresholds.answerMinWords} to ${thresholds.answerMaxWords}`, { words, min: thresholds.answerMinWords, max: thresholds.answerMaxWords }));
	}

	const unknownTypes = draft.jsonLdTypes.filter((t) => !JSON_LD_KNOWN.has(t));
	if (unknownTypes.length) reasons.push(reason("jsonld_unknown_type", `unknown schema.org types: ${unknownTypes.join(", ")}`, { types: unknownTypes }));
	const primary = JSON_LD_PRIMARY[draft.template];
	if (!draft.jsonLdTypes.some((t) => primary.includes(t))) {
		reasons.push(reason("jsonld_missing_primary", `a ${draft.template} post needs one of ${primary.join(", ")}`, { template: draft.template, expected: primary }));
	}
	if (draft.jsonLdTypes.includes("FAQPage") && draft.faq.length === 0) reasons.push(reason("jsonld_faq_without_items", "FAQPage is declared but the FAQ is empty"));

	const all = [...draft.links.internal.map((l) => ({ ...l, list: "internal" })), ...draft.links.outbound.map((l) => ({ ...l, list: "outbound" }))];
	let internal = 0;
	for (const l of all) {
		const kind = classifyLink(l.href, p);
		if (kind === "internal") internal++;
		else if (l.list === "internal") reasons.push(reason("internal_link_offsite", `internal link ${l.href} is not on ${p.domain}`, { href: l.href }));
		else if (kind !== "allowed") reasons.push(reason("outbound_not_allowed", `outbound link ${l.href} is not on an allowed domain`, { href: l.href }));
	}
	for (const href of urlsInText(draftText(draft))) {
		const kind = classifyLink(href, p);
		if (kind !== "internal" && kind !== "allowed") reasons.push(reason("outbound_not_allowed", `the text names ${href}, which is not on an allowed domain`, { href, inText: true }));
	}
	if (internal < thresholds.minInternalLinks) {
		reasons.push(reason("too_few_internal_links", `${internal} links to ${p.domain}; at least ${thresholds.minInternalLinks} needed`, { internal, min: thresholds.minInternalLinks }));
	}

	draft.sections.forEach((s, i) =>
		s.blocks.forEach((b) => {
			if (b.type === "table" && !draft.tables[b.tableIndex]) reasons.push(reason("table_missing", `section ${i} places table ${b.tableIndex}, which does not exist`, { section: i, tableIndex: b.tableIndex }));
		}),
	);

	// The template's own structure, as the reader theme renders it.
	const blocks = draftBlocks(draft);
	const required = TEMPLATE_BLOCK[draft.template];
	const count = (type: string) => blocks.filter((b) => b.type === type).length;
	if (required && count(required) === 0) {
		reasons.push(reason("template_block_missing", `a ${draft.template} post needs a ${required} block`, { template: draft.template, block: required }));
	}
	if (draft.template === "stats" && count("stat") > 0 && count("stat") < 3) {
		reasons.push(reason("too_few_stats", `a stats post needs at least 3 stat blocks; it has ${count("stat")}`, { stats: count("stat"), min: 3 }));
	}
	for (const [type, block] of Object.entries(JSON_LD_NEEDS_BLOCK)) {
		if (draft.jsonLdTypes.includes(type) && count(block) === 0) reasons.push(reason("jsonld_without_content", `${type} is declared but the post has no ${block} block`, { type, block }));
	}
	const ids = new Set(ctaIds(p.callsToAction));
	if (draft.cta && !ids.has(draft.cta)) reasons.push(reason("cta_unknown", `the closing call to action "${draft.cta}" is not one of the site's CTAs`, { ctaId: draft.cta }));
	blocks.forEach((b, i) => {
		if (b.type === "stat") {
			const kind = classifyLink(b.source.url, p);
			if (kind !== "internal" && kind !== "allowed") {
				reasons.push(reason("stat_source_not_allowed", `the figure "${b.value}" cites ${b.source.url}, which is neither ${p.domain} nor an allowed domain`, { block: i, value: b.value, href: b.source.url }));
			}
		} else if (b.type === "comparison") {
			const bad = b.rows.filter((r) => r.values.length !== b.items.length).map((r) => r.feature);
			if (bad.length) reasons.push(reason("comparison_shape", `comparison rows need one value per compared item (${b.items.length})`, { block: i, rows: bad }));
		} else if (b.type === "cta" && !ids.has(b.ctaId)) {
			reasons.push(reason("cta_unknown", `the inline call to action "${b.ctaId}" is not one of the site's CTAs`, { block: i, ctaId: b.ctaId }));
		} else if (b.type === "rankedList") {
			for (const item of b.items) {
				if (!item.url) continue;
				const kind = classifyLink(item.url, p);
				if (kind !== "internal" && kind !== "allowed") reasons.push(reason("outbound_not_allowed", `ranked item link ${item.url} is not on an allowed domain`, { href: item.url }));
			}
		}
	});
	for (const src of draft.sources) {
		const kind = classifyLink(src.url, p);
		if (kind !== "internal" && kind !== "allowed") reasons.push(reason("source_not_allowed", `source ${src.url} is not on ${p.domain} or an allowed domain`, { href: src.url }));
	}

	if (await g.ctx.db.posts.findBySlug(draft.slug, { exceptId: g.post.id })) {
		reasons.push(reason("slug_taken", `another post already uses the slug ${draft.slug}`, { slug: draft.slug }));
	} else {
		const inStore = (await g.ctx.store().list(g.ctx.site)).find((r) => r.slug === draft.slug && r.id !== g.post.storeId);
		if (inStore) reasons.push(reason("slug_taken", `the store already has a post at ${draft.slug}`, { slug: draft.slug, storeId: inStore.id }));
	}
	return result("structure", reasons);
}

// --- review

export const ReviewSchema = z.object({
	score: z.number().min(0).max(10),
	criteria: z.array(z.object({ name: z.string(), score: z.number().min(0).max(10), note: z.string() })),
	summary: z.string(),
});

export async function reviewGate(g: GateContext): Promise<GateOutcome> {
	const query = briefOf(g.post)?.query ?? g.draft.title;
	const system = [
		"You are a strict editor reviewing a post before it is published on a client's blog for search engines and AI answer engines.",
		"Score it from 0 to 10 against this rubric, then give an overall score:",
		"1. The first answer replies to the query directly and completely.",
		"2. Every statement is specific and plausible for the brand; no hype, no filler, no invented numbers.",
		"3. Structure: clear headings, scannable, the FAQ adds real questions.",
		"4. Useful to the reader: it would satisfy someone who asked the query.",
		"5. Tone: clear, plain English, on brand, not salesy.",
		"An 8 means ready to publish as is. Reply with JSON only.",
		UNTRUSTED_DATA_RULE,
	].join("\n");
	const user = `Query: ${JSON.stringify(query)}\n\nPost:\n${untrusted("draft-under-review", JSON.stringify({ ...g.draft, claims: undefined }))}`;
	const res = await g.ctx.model.call({ agent: "reviewer", system, messages: [{ role: "user", content: user }], schema: ReviewSchema, maxTokens: 4000 });
	const min = g.thresholds.reviewMinScore;
	const reasons =
		res.output.score >= min
			? []
			: [reason("review_score_low", `review score ${res.output.score}/10 is below ${min}`, { score: res.output.score, min, summary: res.output.summary, criteria: res.output.criteria })];
	return { ...result("review", reasons), info: { score: res.output.score, summary: res.output.summary } };
}
