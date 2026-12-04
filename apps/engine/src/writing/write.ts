/**
 * The `write` job: take the next approved keyword, brief it, write a draft,
 * then queue `check-and-publish`. Each step moves the post one state
 * (approved → briefed → drafted), so a failed run resumes where it stopped.
 */
import { DraftSchema, type Brief, type Draft, type DraftTemplate, type SiteProfile } from "@aeo/contracts";
import { z } from "zod";
import { localDate } from "../clock.ts";
import type { PostRecord } from "../db/repos/posts.ts";
import { defineJob, type JobContext } from "../jobs/types.ts";
import { untrusted, UNTRUSTED_DATA_RULE } from "../model/untrusted.ts";
import { classifyLink, type PostContent } from "./content.ts";
import type { BacklogItem, ContentPorts, EvidenceChunk } from "./ports.ts";

export const WRITE_JOB = "write";
export const CHECK_AND_PUBLISH_JOB = "check-and-publish";

const EVIDENCE_K = 12;

export const WriteInputSchema = z.object({
	/** Write this keyword instead of the next one from the backlog. */
	keywordId: z.uuid().optional(),
});

/** What the briefer returns; the engine keeps only links and chunk ids it offered. */
export const BriefModelSchema = z.object({
	workingTitle: z.string().min(1).max(120),
	outline: z.array(z.object({ heading: z.string().min(1), points: z.array(z.string()) })).min(1),
	targetLinks: z.array(z.object({ href: z.string(), anchor: z.string() })),
	evidenceChunkIds: z.array(z.string()),
});

const JSON_LD_HINT: Record<DraftTemplate, string> = {
	answer: '["Article", "FAQPage"] (FAQPage only when the FAQ has items)',
	compare: '["Article"] plus "FAQPage" when the FAQ has items',
	howto: '["HowTo"] plus "FAQPage" when the FAQ has items',
	glossary: '["DefinedTerm", "Article"]',
	best: '["ItemList", "Article"]',
	stats: '["Article", "Dataset"]',
};

interface LinkTarget {
	href: string;
	anchor: string;
}

/** Pages on the client domain the post may link to: live posts, the blog index, the home page, CTAs and nav links. */
async function internalLinkTargets(ctx: JobContext, selfId?: string): Promise<LinkTarget[]> {
	const p = ctx.site.profile;
	const out = new Map<string, string>();
	const add = (href: string, anchor: string) => {
		if (classifyLink(href, p) === "internal" && !out.has(href)) out.set(href, anchor);
	};
	const live = await ctx.db.posts.list({ states: ["published", "refreshed"], limit: 200 });
	for (const post of live) if (post.id !== selfId && post.url) add(post.url, post.title ?? post.slug ?? post.url);
	for (const c of p.callsToAction) add(c.url, c.label);
	for (const l of [...p.theme.headerLinks, ...p.theme.footerLinks]) add(l.url, l.label);
	add(`https://${p.domain}${p.path}`, `${p.name} blog`);
	add(`https://${p.domain}/`, p.name);
	return [...out].map(([href, anchor]) => ({ href, anchor }));
}

function evidenceBlock(chunks: EvidenceChunk[]): string {
	if (chunks.length === 0) return "(no knowledge chunks found)";
	return chunks.map((c) => untrusted(`knowledge:${c.source}:${c.id}`, `chunk id: ${c.id}\nsource: ${c.source}\n${c.text}`)).join("\n\n");
}

function siteRules(p: SiteProfile): string {
	return [
		`Site: ${p.name} (https://${p.domain}), posts live under ${p.path}.`,
		`Allowed outbound domains: ${p.allowedOutboundDomains.length ? p.allowedOutboundDomains.join(", ") : "none (no outbound links)"}.`,
		`Forbidden claims: ${p.forbiddenClaims.length ? p.forbiddenClaims.map((c) => JSON.stringify(c)).join("; ") : "none"}.`,
		`Forbidden topics: ${p.forbiddenTopics.length ? p.forbiddenTopics.map((c) => JSON.stringify(c)).join("; ") : "none"}.`,
	].join("\n");
}

async function makeBrief(ctx: JobContext, ports: ContentPorts, item: BacklogItem, postId: string): Promise<Brief> {
	const chunks = await ports.evidence.retrieve(ctx.db, item.query, { k: EVIDENCE_K, evidenceOnly: true });
	const targets = await internalLinkTargets(ctx, postId);
	const { minInternalLinks } = ctx.site.profile.gates;
	const system = [
		"You are the briefer for an SEO and answer-engine content team. Plan one post that answers the reader's question directly.",
		"Use only the knowledge chunks given as evidence; choose the chunk ids that support the post.",
		`Pick at least ${minInternalLinks} internal link targets from the list offered, the ones most useful to this reader.`,
		"Reply with JSON only, matching the schema.",
		UNTRUSTED_DATA_RULE,
	].join("\n");
	const user = [
		`Query: ${JSON.stringify(item.query)}`,
		`Template: ${item.template}`,
		siteRules(ctx.site.profile),
		"Internal link targets (href, anchor):",
		JSON.stringify(targets),
		"Knowledge chunks:",
		evidenceBlock(chunks),
	].join("\n\n");
	const res = await ctx.model.call({ agent: "briefer", system, messages: [{ role: "user", content: user }], schema: BriefModelSchema, maxTokens: 8000 });

	// Keep only what was offered: links on the list, chunk ids that were retrieved.
	const offered = new Map(targets.map((t) => [t.href, t]));
	const links = res.output.targetLinks.filter((l) => offered.has(l.href)).map((l) => ({ href: l.href, anchor: l.anchor || offered.get(l.href)!.anchor }));
	for (const t of targets) {
		if (links.length >= minInternalLinks) break;
		if (!links.some((l) => l.href === t.href)) links.push(t);
	}
	const known = new Set(chunks.map((c) => c.id));
	const chosen = res.output.evidenceChunkIds.filter((id) => known.has(id));
	return {
		keywordId: item.keywordId,
		query: item.query,
		template: item.template,
		workingTitle: res.output.workingTitle,
		outline: res.output.outline,
		targetLinks: links,
		evidenceChunkIds: chosen.length ? chosen : chunks.map((c) => c.id),
	};
}

/**
 * Enforce the link rules on the writer's output: internal links must be on
 * the client domain, outbound links only to allowed domains. Anything else is
 * removed (and recorded), so text injected into evidence cannot add a link.
 */
export function sanitizeLinks(draft: Draft, profile: SiteProfile): { draft: Draft; stripped: { href: string; reason: string }[] } {
	const stripped: { href: string; reason: string }[] = [];
	const internal: Draft["links"]["internal"] = [];
	const outbound: Draft["links"]["outbound"] = [];
	const seen = new Set<string>();
	for (const l of [...draft.links.internal, ...draft.links.outbound]) {
		if (seen.has(l.href)) continue;
		seen.add(l.href);
		const kind = classifyLink(l.href, profile);
		if (kind === "internal") internal.push(l);
		else if (kind === "allowed") outbound.push(l);
		else stripped.push({ href: l.href, reason: kind === "invalid" ? "invalid_url" : "domain_not_allowed" });
	}
	return { draft: { ...draft, links: { internal, outbound } }, stripped };
}

async function uniqueSlug(ctx: JobContext, slug: string, postId: string): Promise<string> {
	let candidate = slug;
	for (let i = 2; await ctx.db.posts.findBySlug(candidate, { exceptId: postId }); i++) candidate = `${slug}-${i}`;
	return candidate;
}

async function writeDraft(ctx: JobContext, ports: ContentPorts, brief: Brief, postId: string): Promise<{ draft: Draft; stripped: PostContent["stripped"] }> {
	const p = ctx.site.profile;
	const g = p.gates;
	const chunks = await ports.evidence.byIds(ctx.db, brief.evidenceChunkIds);
	const system = [
		"You are the writer for an SEO and answer-engine content team. Write one post as structured JSON blocks matching the schema. Never write HTML or Markdown links.",
		`Rules:`,
		`- "answer" is a direct ${g.answerMinWords} to ${g.answerMaxWords} word answer to the query, shown first. Count the words. Sections build on it; never repeat it as a "short answer" section.`,
		`- Every factual statement about the product, company or market goes in "claims" with the ids of the knowledge chunks that support it. Use only facts stated in the knowledge chunks; never invent numbers, features or prices.`,
		`- "links.internal": at least ${g.minInternalLinks} links, chosen only from the internal link targets given. Use the href exactly as given.`,
		`- "links.outbound": only to the allowed outbound domains; leave it empty when none are allowed.`,
		`- Never state a forbidden claim or discuss a forbidden topic.`,
		`- "slug" is lowercase words joined by single dashes. "jsonLdTypes" for this template: ${JSON_LD_HINT[brief.template]}.`,
		`- Tables go in "tables" and are placed with a {"type":"table","tableIndex":n} block.`,
		"Plain, specific, helpful writing. No hype, no filler.",
		UNTRUSTED_DATA_RULE,
	].join("\n");
	const user = [
		`Query: ${JSON.stringify(brief.query)}`,
		`Template: ${brief.template}`,
		siteRules(p),
		"Brief (outline and working title):",
		JSON.stringify({ workingTitle: brief.workingTitle, outline: brief.outline }),
		"Internal link targets (href, anchor):",
		JSON.stringify(brief.targetLinks),
		"Knowledge chunks (the only evidence you may cite):",
		evidenceBlock(chunks),
	].join("\n\n");
	const res = await ctx.model.call({ agent: "writer", system, messages: [{ role: "user", content: user }], schema: DraftSchema, maxTokens: 16000 });
	const cleaned = sanitizeLinks(DraftSchema.parse(res.output), p);
	const draft = { ...cleaned.draft, template: brief.template, slug: await uniqueSlug(ctx, cleaned.draft.slug, postId) };
	return { draft, stripped: cleaned.stripped };
}

async function itemForPost(ctx: JobContext, post: PostRecord): Promise<BacklogItem> {
	const brief = post.content.brief as Brief | undefined;
	if (brief) return { keywordId: brief.keywordId ?? post.keywordId ?? "", query: brief.query, template: brief.template };
	if (!post.keywordId) throw new Error(`post ${post.id} has no keyword to write from`);
	const kw = await ctx.db.keywords.get(post.keywordId);
	const template = (kw.template ?? "answer") as DraftTemplate;
	return { keywordId: kw.id, query: kw.question, template };
}

export function createWriteJob(ports: ContentPorts) {
	return defineJob({
		name: WRITE_JOB,
		description: "Brief and write the next approved keyword from the backlog, then queue check-and-publish",
		schedule: "0 7 * * *",
		input: WriteInputSchema,
		async handler(ctx) {
			const scope = ctx.db;
			const day = localDate(ctx.clock.now(), ctx.site.profile.timeZone);

			// Checked posts held back by the pause switch or the daily cap get another chance today.
			for (const waiting of await scope.posts.list({ state: "checked", limit: 50 })) {
				await ctx.enqueue({ name: CHECK_AND_PUBLISH_JOB, input: { postId: waiting.id }, idempotencyKey: `cap-${waiting.id}-${day}` });
			}

			// Resume an unfinished post first, so a failed run never leaves a keyword half-written.
			const inProgress = (p: PostRecord | null) => p !== null && ["candidate", "approved", "briefed"].includes(p.state);
			let item: BacklogItem | null = null;
			let post: PostRecord | null;
			if (ctx.input.keywordId) {
				const kw = await scope.keywords.get(ctx.input.keywordId);
				item = { keywordId: kw.id, query: kw.question, template: (kw.template ?? "answer") as DraftTemplate };
				post = await scope.posts.findByKeyword(kw.id);
			} else {
				// list() is newest first, so the last one is the oldest unfinished post.
				post = (await scope.posts.list({ states: ["approved", "briefed"], limit: 50 })).at(-1) ?? null;
				if (!post) {
					item = await ports.backlog.next(scope, { takenBy: `write-${ctx.runId}`, actor: ctx.actor, runId: ctx.runId });
					if (!item) return { status: "backlog-empty" };
					post = await scope.posts.findByKeyword(item.keywordId);
				}
			}
			if (post && !inProgress(post)) {
				// Already written: take it off the backlog and stop.
				if (item) await ports.backlog.markUsed(scope, item.keywordId);
				return { status: "already-written", postId: post.id, state: post.state };
			}
			post ??= await scope.posts.create({ state: "approved", keywordId: item!.keywordId, title: item!.query, actor: ctx.actor, runId: ctx.runId });
			if (post.state === "candidate") post = await scope.posts.transition(post.id, "approved", { actor: ctx.actor, runId: ctx.runId });
			item ??= await itemForPost(ctx, post);

			if (post.state === "approved") {
				const brief = await makeBrief(ctx, ports, item, post.id);
				post = await scope.posts.transition(post.id, "briefed", {
					actor: ctx.actor,
					runId: ctx.runId,
					patch: { title: brief.workingTitle, content: { ...post.content, brief } satisfies PostContent },
				});
			}

			if (post.state === "briefed") {
				const brief = post.content.brief as Brief;
				const { draft, stripped } = await writeDraft(ctx, ports, brief, post.id);
				post = await scope.posts.transition(post.id, "drafted", {
					actor: ctx.actor,
					runId: ctx.runId,
					patch: { slug: draft.slug, title: draft.title, content: { ...post.content, draft, stripped } satisfies PostContent },
					detail: stripped?.length ? { strippedLinks: stripped } : undefined,
				});
				if (item.keywordId) await ports.backlog.markUsed(scope, item.keywordId);
			}

			await ctx.enqueue({ name: CHECK_AND_PUBLISH_JOB, input: { postId: post.id }, idempotencyKey: `cap-${post.id}` });
			return { status: "drafted", postId: post.id, slug: post.slug, state: post.state };
		},
	});
}
