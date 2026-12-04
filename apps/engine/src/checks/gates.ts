/**
 * The five gates. Each returns pass/fail with machine-readable reasons
 * (`code`, `message`, `detail`). Model checks are separate calls with their
 * own agent names (fact-checker, rules-checker, originality-checker, reviewer), so a site can route
 * them to another model with MODEL_AGENTS. The draft under review is passed
 * to those models as untrusted data: it was written from crawled text.
 */
import { ctaIds, TEMPLATE_BLOCK, type Draft, type DraftTemplate, type GateName, type GateReason, type GateResult, type GateThresholds } from "@aeo/contracts";
import { z } from "zod";
import type { PostRecord } from "../db/repos/posts.ts";
import type { JobContext } from "../jobs/types.ts";
import { untrusted, UNTRUSTED_DATA_RULE } from "../model/untrusted.ts";
import { rubricForReviewer, UNSUPPORTED_RULE } from "./rubric.ts";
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
	/** Set on the re-check after the one self-revision: the review is anchored to the first review. */
	anchor?: ReviewAnchor;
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
			"You check facts. For each numbered claim, decide whether the cited knowledge chunks state or directly imply it. A faithful paraphrase or summary of the chunks is entailed; the wording need not match. Anything the chunks do not support (an extra detail, a different number, a stronger promise) is not entailed.",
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

/** At most this many possible duplicates go to the intent check (closest first). */
const INTENT_CHECK_MAX = 10;

export const IntentCheckSchema = z.object({
	results: z.array(z.object({ post: z.int().min(0), duplicate: z.boolean(), reason: z.string() })),
});

const INTENT_CHECK_SYSTEM = [
	"You check a new blog post against existing posts on the same site before it is published.",
	"Decide, for each existing post, whether the new post is a DUPLICATE: it answers the same question or serves the same search intent, so a reader searching the new post's question would be fully served by the existing post and the two pages would compete for the same searches.",
	"Posts on the same topic, product or audience are NOT duplicates when they answer different questions. For example, on a fitness site: 'best running shoes for flat feet' (which product) and 'can I run in walking shoes' (whether it works); 'how much does a gym membership cost' and 'gym or home workouts for weight loss'; 'what is a deload week' (definition) and 'how to plan a deload week' (how-to). Shared facts, shared sections and the same brand do not make a duplicate. The same question reworded does: 'how to plan a deload week' and 'deload week: how should I structure it?'.",
	"Report every existing post by its number. Reply with JSON only.",
	UNTRUSTED_DATA_RULE,
].join("\n");

/** What the intent check sees of a post: its question and the parts that state its intent. */
function intentSummary(question: string, d: Draft): string {
	return JSON.stringify({ question, title: d.title, answer: d.answer, headings: d.sections.map((s) => s.heading).filter(Boolean), faq: d.faq.map((f) => f.question) });
}

/**
 * Originality: the draft must not duplicate an existing post (same question or
 * search intent). Embedding similarity of the whole post text finds possible
 * duplicates: at or above `originalNearCopy` the draft fails as a near copy;
 * between `originalMaxSimilarity` and that, a model decides whether it answers
 * the same question (topical neighbours pass, they build topical authority).
 * Calibrated on BeMe's real posts: docs/originality.md. On release
 * (deterministicOnly) only near copies fail.
 */
export async function originalGate(g: GateContext): Promise<GateOutcome> {
	const others = (await g.ctx.db.posts.list({ states: ["checked", "published", "refreshed"], limit: 500 })).filter((p) => p.id !== g.post.id);
	const candidates = others.flatMap((p) => {
		const d = draftOf(p);
		return d ? [{ id: p.id, text: draftText(d), slug: p.slug, draft: d, question: briefOf(p)?.query ?? d.title }] : [];
	});
	const ranked = await g.ports.similarity.rank(g.ctx.db, draftText(g.draft), candidates);
	const { originalMaxSimilarity: max, originalNearCopy: nearCopy, originalIntentCheck: intentCheck } = g.thresholds;
	const byId = new Map(candidates.map((c) => [c.id, c]));
	const sim = (s: number) => Number(s.toFixed(4));
	const reasons: GateReason[] = [];
	const possible = ranked.filter((r) => r.similarity >= max);
	const near = intentCheck ? possible.filter((r) => r.similarity >= nearCopy) : possible;
	for (const r of near) {
		reasons.push(reason("too_similar", `too close to an existing post (${r.similarity.toFixed(2)} ≥ ${intentCheck ? nearCopy : max})`, { postId: r.id, slug: byId.get(r.id)?.slug ?? null, similarity: sim(r.similarity) }));
	}
	const grey = intentCheck ? possible.filter((r) => r.similarity < nearCopy) : [];
	if (grey.length === 0) return result("original", reasons);
	if (g.deterministicOnly) return { ...result("original", reasons), info: { intentCheck: "skipped_on_release", possibleDuplicates: grey.length } };

	const judged = grey.slice(0, INTENT_CHECK_MAX);
	const query = briefOf(g.post)?.query ?? g.draft.title;
	const user = [
		`New post:\n${untrusted("draft-under-review", intentSummary(query, g.draft))}`,
		`Existing posts:\n${untrusted("existing-posts", judged.map((r, i) => `[${i}] ${intentSummary(byId.get(r.id)!.question, byId.get(r.id)!.draft)}`).join("\n"))}`,
		'Reply: {"results": [{"post": <number>, "duplicate": true|false, "reason": "one sentence"}]}',
	].join("\n\n");
	const res = await g.ctx.model.call({ agent: "originality-checker", system: INTENT_CHECK_SYSTEM, messages: [{ role: "user", content: user }], schema: IntentCheckSchema, maxTokens: 2000 });
	const verdicts = judged.map((r, i) => ({ r, v: res.output.results.find((x) => x.post === i) }));
	for (const { r, v } of verdicts) {
		// A post the model did not report counts as a duplicate: the gate fails closed.
		if (v && !v.duplicate) continue;
		const c = byId.get(r.id)!;
		reasons.push(
			reason("duplicate_intent", v ? `answers the same question as an existing post: ${v.reason}` : "the intent check did not rule out an existing post", {
				postId: r.id,
				slug: c.slug ?? null,
				similarity: sim(r.similarity),
				...(v ? { note: v.reason.slice(0, 300) } : {}),
			}),
		);
	}
	const notJudged = grey.length - judged.length;
	return { ...result("original", reasons), info: { intentChecked: verdicts.map(({ r, v }) => ({ postId: r.id, similarity: sim(r.similarity), duplicate: v?.duplicate ?? null })), ...(notJudged ? { notJudged } : {}) } };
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
	/** Concrete edits that would bring the post to the publish score (used by the one self-revision). */
	fixes: z.array(z.string()).optional(),
	/** Statements of fact the knowledge chunks do not support, quoted. Any entry is a factual risk. */
	unsupported: z.array(z.string()).optional(),
});
export type Review = z.infer<typeof ReviewSchema>;

export const FIX_VERDICTS = ["fixed", "partly", "not_fixed"] as const;
/** What makes a new issue severe enough to lower an anchored score. "minor" never does. */
export const ISSUE_KINDS = ["factual_risk", "rule_breach", "misleading_claim", "minor"] as const;

/** The re-review after the self-revision: the first review's fixes checked one by one, then the rubric again. */
export const ReReviewSchema = z.object({
	fixChecks: z.array(z.object({ fix: z.int().min(0), verdict: z.enum(FIX_VERDICTS), note: z.string() })),
	criteria: z.array(z.object({ name: z.string(), score: z.number().min(0).max(10), note: z.string() })),
	newIssues: z.array(z.object({ criterion: z.string(), issue: z.string(), kind: z.enum(ISSUE_KINDS), why: z.string() })),
	score: z.number().min(0).max(10),
	summary: z.string(),
	/** Edits still needed: listed fixes not fully done, and fixes for severe new issues only. */
	fixes: z.array(z.string()),
	/** Statements of fact the knowledge chunks do not support, quoted. Any entry is a factual risk. */
	unsupported: z.array(z.string()).optional(),
});
export type ReReview = z.infer<typeof ReReviewSchema>;

/**
 * An accuracy slip is never minor. A statement the knowledge does not support
 * ("goes slightly beyond the chunks", an extra detail, a stronger promise) is a
 * factual risk, whatever kind the reviewer gave it: listed in "unsupported", or
 * a new issue under accuracy or worded as unsupported.
 */
const UNSUPPORTED_WORDING = /\b(beyond (what )?the (knowledge|chunks?|evidence)|not (supported|backed|stated|in the (knowledge|chunks?|evidence))|unsupported|unverified|invent(ed|s)?|no chunk)\b/i;

export function isFactualRisk(issue: { criterion: string; issue: string; kind: string; why: string }): boolean {
	return issue.kind === "factual_risk" || issue.criterion.trim().toLowerCase() === "accuracy" || UNSUPPORTED_WORDING.test(`${issue.issue} ${issue.why}`);
}

const quoted = (list: string[] | undefined) => (list ?? []).map((s) => s.trim()).filter((s) => s.length > 0);

/**
 * The hard limits on a reviewer's overall score, applied after the model:
 * one criterion at 5 or less caps the overall at 6 (the rubric's rule), and
 * any unsupported statement caps it below the publish score (at most 6), so a
 * post that states something the knowledge does not support is never published
 * on its average.
 */
export function cappedScore(score: number, criteria: { score: number }[], unsupported: number, min: number): number {
	const cap = Math.min(6, min - 1);
	if (unsupported > 0 || criteria.some((c) => c.score <= 5)) return Math.min(score, cap);
	return score;
}

/** Each unsupported statement becomes a fix the one revision must make. */
function withUnsupportedFixes(fixes: string[], unsupported: string[]): string[] {
	const extra = unsupported.filter((u) => !fixes.some((f) => f.includes(u))).map((u) => `Remove or rewrite this statement so the knowledge supports it: ${JSON.stringify(u)}`);
	return [...fixes, ...extra];
}

/** What the reviser says it did for one listed fix (the re-review verifies it against the post). */
export interface FixNote {
	fix: number;
	status: "done" | "partly" | "not_possible";
	change: string;
}

/** The first review the re-review is anchored to, plus the reviser's fix-by-fix notes. */
export interface ReviewAnchor {
	first: { score: number; summary: string; criteria: Review["criteria"]; fixes: string[] };
	fixNotes: FixNote[];
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * The anchored score of a re-review. The first review's fixes are the edits it
 * said would bring the post to `min`, so progress on them moves the score from
 * the first score toward `min`: floor = first + (min - first) * progress, with
 * progress = (fixed + 0.5 * partly) / fixes. The reviewer's own score counts
 * when it is higher. Only a severe new issue (factual risk, rule breach,
 * misleading claim, with a reason) removes the floor; a minor new issue never
 * lowers the score. Pure, so the rule is testable and visible in the run.
 */
export function anchoredScore(
	anchor: ReviewAnchor,
	review: ReReview,
	min: number,
): { score: number; rawScore: number; floor: number | null; progress: number; severe: ReReview["newIssues"]; unsupported: string[] } {
	const n = anchor.first.fixes.length;
	const verdict = (i: number) => review.fixChecks.find((c) => c.fix === i)?.verdict ?? "not_fixed";
	const done = Array.from({ length: n }, (_, i) => (verdict(i) === "fixed" ? 1 : verdict(i) === "partly" ? 0.5 : 0)).reduce((a: number, b: number) => a + b, 0);
	const progress = n > 0 ? done / n : 0;
	// A factual risk is severe whatever kind the reviewer gave it; other kinds need a reason.
	const severe = review.newIssues.filter((i) => isFactualRisk(i) || (i.kind !== "minor" && i.why.trim().length > 0));
	const unsupported = [...quoted(review.unsupported), ...review.newIssues.filter(isFactualRisk).map((i) => i.issue.trim())].filter((s, i, all) => s && all.indexOf(s) === i);
	const floor = severe.length > 0 || unsupported.length > 0 ? null : round1(anchor.first.score + Math.max(0, min - anchor.first.score) * progress);
	const anchored = floor === null ? review.score : Math.max(review.score, floor);
	return { score: cappedScore(anchored, floor === null ? review.criteria : [], unsupported.length, min), rawScore: review.score, floor, progress: round1(progress * 100) / 100, severe, unsupported };
}

function reviewInputs(g: GateContext) {
	const brief = briefOf(g.post);
	const p = g.ctx.site.profile;
	const ctas = p.callsToAction.map((c, i) => `${ctaIds(p.callsToAction)[i]}: ${c.label}`).join("; ") || "none";
	// The theme shows the chosen CTA, or the site's first one (apps/site/src/pages/[slug].astro).
	const shownCta = p.callsToAction[Math.max(0, ctaIds(p.callsToAction).indexOf(g.draft.cta ?? ""))];
	const cited = [...new Set([...(brief?.evidenceChunkIds ?? []), ...g.draft.claims.flatMap((c) => c.chunkIds)])];
	return {
		query: brief?.query ?? g.draft.title,
		cited,
		head: (query: string) => [
			`Query: ${JSON.stringify(query)}`,
			`Template: ${g.draft.template}`,
			`Site: ${p.name} (${p.domain}). Calls to action (id: label): ${ctas}.`,
			`The theme renders the post's "cta" as a call-to-action box after the body${shownCta ? ` (${JSON.stringify([shownCta.title, shownCta.text, shownCta.label].filter(Boolean).join(" / "))})` : ""}; the body text does not need to repeat it, and one inline "cta" block mid-post is also allowed.`,
		],
	};
}

export async function reviewGate(g: GateContext): Promise<GateOutcome> {
	if (g.anchor) return reReviewGate(g, g.anchor);
	const min = g.thresholds.reviewMinScore;
	const { query, cited, head } = reviewInputs(g);
	const system = [
		"You are a strict editor reviewing a post before it is published on a client's blog for search engines and AI answer engines.",
		"Score it from 0 to 10 on each criterion of this rubric (report each under its id), then give an overall score:",
		rubricForReviewer(),
		`The answer must be ${g.thresholds.answerMinWords} to ${g.thresholds.answerMaxWords} words. Judge accuracy against the knowledge chunks given: a statement they support is not invented.`,
		`${UNSUPPORTED_RULE} List each one in "unsupported" (quote it); empty when there are none.`,
		`An ${min} means ready to publish as is. When the overall score is below ${min}, list in "fixes" EVERY specific edit (quote the text to change) needed to bring it to ${min}; each fix must be possible with the knowledge given. After one revision you will check exactly these fixes, and a post with all of them done scores ${min}: list all you need now, and leave out optional polish. Reply with JSON only.`,
		UNTRUSTED_DATA_RULE,
	].join("\n");
	const chunks = (await g.ports.evidence.byIds(g.ctx.db, cited)).filter((c) => c.evidential);
	const user = [
		...head(query),
		`Knowledge chunks the post may rely on:\n${untrusted("knowledge", chunks.map((c) => `- ${c.text}`).join("\n") || "(none)")}`,
		`Post:\n${untrusted("draft-under-review", JSON.stringify({ ...g.draft, claims: undefined }))}`,
	].join("\n\n");
	const res = await g.ctx.model.call({ agent: "reviewer", system, messages: [{ role: "user", content: user }], schema: ReviewSchema, maxTokens: 4000 });
	const unsupported = quoted(res.output.unsupported);
	const score = cappedScore(res.output.score, res.output.criteria, unsupported.length, min);
	const fixes = withUnsupportedFixes(res.output.fixes ?? [], unsupported);
	const extra = score === res.output.score ? {} : { rawScore: res.output.score };
	const reasons =
		score >= min
			? []
			: [reason("review_score_low", `review score ${score}/10 is below ${min}`, { score, min, ...extra, summary: res.output.summary, criteria: res.output.criteria, fixes, unsupported })];
	return { ...result("review", reasons), info: { score, ...extra, summary: res.output.summary, criteria: res.output.criteria, fixes, unsupported } };
}

/**
 * The anchored re-review after the one self-revision. The reviewer sees its
 * own first review (per-criterion scores, numbered fixes), the reviser's
 * fix-by-fix notes and the revised post; it judges each fix and scores the
 * rubric again. New issues count only when severe. The score is then anchored
 * (anchoredScore), so the bar stays the same but the goalposts do not move.
 */
async function reReviewGate(g: GateContext, anchor: ReviewAnchor): Promise<GateOutcome> {
	const min = g.thresholds.reviewMinScore;
	const { query, cited, head } = reviewInputs(g);
	const system = [
		"You are a strict editor re-checking a post you reviewed before. The writer revised it from your notes; you now check the revision against those notes.",
		"The rubric (the same one you scored with before):",
		rubricForReviewer(),
		`The answer must be ${g.thresholds.answerMinWords} to ${g.thresholds.answerMaxWords} words. Judge accuracy against the knowledge chunks given.`,
		"Do this in order:",
		'1. "fixChecks": for each numbered fix from your first review, compare the revised post with what the fix asked: "fixed", "partly" or "not_fixed", with a one-sentence note. The writer\'s notes say what it changed; verify them in the post, do not trust them.',
		'2. "criteria": score each rubric criterion again (under its id). Start from your first score for that criterion; raise it where its fixes were done; do not lower it for anything you did not flag before.',
		`3. "newIssues": a problem you did not flag before. A statement the knowledge does not support, even one that goes only slightly beyond it, is always "factual_risk", never "minor". Mark it "rule_breach" (a forbidden claim or topic, a broken site rule) or "misleading_claim" ONLY when it is that severe, and say in "why" what makes it severe. Anything else is "minor": note it, it does not change the score. Do not go looking for new polish: an ${min} means ready to publish, not perfect.`,
		`   ${UNSUPPORTED_RULE} List every such statement in the revised post in "unsupported" (quote it), old or new; empty when there are none.`,
		`4. "score": the overall score. Your first fixes were the edits that bring the post to ${min}, so when every fix is fixed and there is no severe new issue, the score is at least ${min}.`,
		`5. "fixes": the edits still needed (quote the text to change): unfinished listed fixes, and fixes for severe new issues only. Empty when the score is ${min} or more.`,
		"Reply with JSON only.",
		UNTRUSTED_DATA_RULE,
	].join("\n");
	const chunks = (await g.ports.evidence.byIds(g.ctx.db, cited)).filter((c) => c.evidential);
	const first = [
		`Overall: ${anchor.first.score}/10. ${anchor.first.summary}`,
		...anchor.first.criteria.map((c) => `- ${c.name}: ${c.score}/10. ${c.note}`),
		"Fixes you asked for (numbered):",
		...anchor.first.fixes.map((f, i) => `[${i}] ${f}`),
	].join("\n");
	const notes = anchor.fixNotes.length ? anchor.fixNotes.map((n) => `[${n.fix}] ${n.status}: ${n.change}`).join("\n") : "(the writer gave no notes)";
	const user = [
		...head(query),
		`Your first review:\n${untrusted("first-review", first)}`,
		`The writer's notes, fix by fix:\n${untrusted("revision-notes", notes)}`,
		`Knowledge chunks the post may rely on:\n${untrusted("knowledge", chunks.map((c) => `- ${c.text}`).join("\n") || "(none)")}`,
		`Revised post:\n${untrusted("draft-under-review", JSON.stringify({ ...g.draft, claims: undefined }))}`,
	].join("\n\n");
	const res = await g.ctx.model.call({ agent: "reviewer", system, messages: [{ role: "user", content: user }], schema: ReReviewSchema, maxTokens: 6000 });
	const out = res.output;
	const a = anchoredScore(anchor, out, min);
	const fixes = withUnsupportedFixes(out.fixes, a.unsupported);
	const info = {
		score: a.score,
		rawScore: a.rawScore,
		anchored: { fromScore: anchor.first.score, floor: a.floor, progress: a.progress, severeNewIssues: a.severe.length },
		summary: out.summary,
		criteria: out.criteria,
		fixes,
		fixChecks: out.fixChecks,
		newIssues: out.newIssues,
		unsupported: a.unsupported,
	};
	const reasons =
		a.score >= min
			? []
			: [
					reason("review_score_low", `review score ${a.score}/10 is below ${min}`, {
						score: a.score,
						min,
						rawScore: a.rawScore,
						summary: out.summary,
						criteria: out.criteria,
						fixes,
						fixChecks: out.fixChecks,
						newIssues: out.newIssues,
						unsupported: a.unsupported,
					}),
				];
	return { ...result("review", reasons), info };
}
