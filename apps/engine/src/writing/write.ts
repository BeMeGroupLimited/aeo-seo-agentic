/**
 * The `write` job: take the next approved keyword, brief it, write a draft,
 * then queue `check-and-publish`. Each step moves the post one state
 * (approved → briefed → drafted), so a failed run resumes where it stopped.
 */
import { ctaIds, DraftSchema, type Block, type Brief, type Draft, type DraftTemplate, type SiteProfile } from "@aeo/contracts";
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
	answer: '["Article", "FAQPage"]',
	compare: '["Article", "FAQPage"]',
	howto: '["HowTo", "FAQPage"]',
	glossary: '["DefinedTerm", "Article", "FAQPage"]',
	best: '["ItemList", "Article", "FAQPage"]',
	stats: '["Article", "FAQPage"]',
};

/** The structure each template carries, as custom blocks the reader theme renders (apps/site/CONTENT_MODEL.md). */
const TEMPLATE_GUIDE: Record<DraftTemplate, string> = {
	answer:
		'Template "answer": paragraphs under clear headings. Add one {"type":"callout","tone":"takeaway","points":[...]} block with 2 to 4 key takeaways near the top.',
	compare:
		'Template "compare": include exactly one {"type":"comparison","items":[...],"rows":[{"feature":"...","values":[...]}],"verdict":"..."} block. "items" are the 2 to 4 things compared; every row has one value per item, in the same order. Then explain the differences in paragraphs.',
	howto:
		'Template "howto": include exactly one {"type":"steps","items":[{"name":"...","text":"..."}]} block with 3 to 10 steps in order; each name is a short imperative ("Open Settings"), each text says exactly what to do. Add "totalTime" (ISO 8601, e.g. "PT10M") only when the knowledge states it.',
	glossary:
		'Template "glossary": open the first section with one {"type":"definition","term":"...","text":"...","aliases":[...]} block that defines the term in one or two sentences, then explain context and examples in paragraphs.',
	best:
		'Template "best": include exactly one {"type":"rankedList","items":[{"name":"...","text":"...","bestFor":"..."}]} block with 3 to 10 picks, best first. An item "url" may only be one of the internal link targets or a page on an allowed outbound domain.',
	stats:
		'Template "stats": include at least 3 {"type":"stat","value":"...","label":"...","source":{"title":"...","url":"..."}} blocks. Every figure comes from the knowledge chunks, is also listed in "claims", and its source URL is a page on the site\'s own domain or an allowed outbound domain (use the chunk\'s source page when it has one). Never a figure without a source.',
};

/** The site's calls to action as the writer may reference them (`cta`, cta blocks). */
function ctaList(p: SiteProfile): { id: string; label: string }[] {
	const ids = ctaIds(p.callsToAction);
	return p.callsToAction.map((c, i) => ({ id: ids[i]!, label: c.label }));
}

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
	return chunks.map((c) => untrusted(`knowledge:${c.source}:${c.id}`, `chunk id: ${c.id}\nsource: ${c.source}${c.sourceRef && /^https?:\/\//.test(c.sourceRef) ? `\nsource page: ${c.sourceRef}` : ""}\n${c.text}`)).join("\n\n");
}

function siteRules(p: SiteProfile): string {
	return [
		`Site: ${p.name} (https://${p.domain}), posts live under ${p.path}.`,
		`Allowed outbound domains: ${p.allowedOutboundDomains.length ? p.allowedOutboundDomains.join(", ") : "none (no outbound links)"}.`,
		`Forbidden claims: ${p.forbiddenClaims.length ? p.forbiddenClaims.map((c) => JSON.stringify(c)).join("; ") : "none"}.`,
		`Forbidden topics: ${p.forbiddenTopics.length ? p.forbiddenTopics.map((c) => JSON.stringify(c)).join("; ") : "none"}.`,
		`Calls to action (id: label): ${ctaList(p).length ? ctaList(p).map((c) => `${c.id}: ${JSON.stringify(c.label)}`).join("; ") : "none"}.`,
	].join("\n");
}

async function makeBrief(ctx: JobContext, ports: ContentPorts, item: BacklogItem, postId: string): Promise<Brief> {
	const chunks = await ports.evidence.retrieve(ctx.db, item.query, { k: EVIDENCE_K, evidenceOnly: true });
	const targets = await internalLinkTargets(ctx, postId);
	const { minInternalLinks } = ctx.site.profile.gates;
	const system = [
		"You are the briefer for an SEO and answer-engine content team. Plan one post that answers the reader's question directly.",
		"Use only the knowledge chunks given as evidence; choose the chunk ids that support the post. A chunk id is the UUID on its \"chunk id:\" line, never the nonce attribute of an <untrusted_data> tag.",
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
	const reasonOf = (kind: string) => (kind === "invalid" ? "invalid_url" : "domain_not_allowed");
	for (const l of [...draft.links.internal, ...draft.links.outbound]) {
		if (seen.has(l.href)) continue;
		seen.add(l.href);
		const kind = classifyLink(l.href, profile);
		if (kind === "internal") internal.push(l);
		else if (kind === "allowed") outbound.push(l);
		else stripped.push({ href: l.href, reason: reasonOf(kind) });
	}
	// Ranked-list item links and cited sources follow the same allowlist.
	const sources = draft.sources.filter((src) => {
		const kind = classifyLink(src.url, profile);
		if (kind === "internal" || kind === "allowed") return true;
		stripped.push({ href: src.url, reason: reasonOf(kind) });
		return false;
	});
	// CTA references must name one of the site's CTAs; unknown ones are dropped (the theme falls back to the first CTA).
	const ids = new Set(ctaIds(profile.callsToAction));
	const cta = draft.cta && ids.has(draft.cta) ? draft.cta : null;
	if (draft.cta && !cta) stripped.push({ href: `cta:${draft.cta}`, reason: "cta_unknown" });
	const sections = draft.sections.map((sec) => ({
		...sec,
		blocks: sec.blocks.flatMap((b): Block[] => {
			if (b.type === "cta" && !ids.has(b.ctaId)) {
				stripped.push({ href: `cta:${b.ctaId}`, reason: "cta_unknown" });
				return [];
			}
			if (b.type !== "rankedList") return [b];
			return [
				{
					...b,
					items: b.items.map((item) => {
						if (!item.url) return item;
						const kind = classifyLink(item.url, profile);
						if (kind === "internal" || kind === "allowed") return item;
						stripped.push({ href: item.url, reason: reasonOf(kind) });
						const { url: _url, ...rest } = item;
						return rest;
					}),
				},
			];
		}),
	}));
	return { draft: { ...draft, sections, sources, cta, links: { internal, outbound } }, stripped };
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
		`- Each knowledge chunk's id is the UUID on its "chunk id:" line (for example 3f2b8c1e-…). Cite only those ids, exactly as written; never the nonce attribute of an <untrusted_data> tag.`,
		`- Every factual statement about the product, company or market goes in "claims" with the ids of the knowledge chunks that support it. Use only facts stated in the knowledge chunks; never invent numbers, features or prices.`,
		`- "links.internal": at least ${g.minInternalLinks} links, chosen only from the internal link targets given. Use the href exactly as given.`,
		`- "links.outbound": only to the allowed outbound domains; leave it empty when none are allowed.`,
		`- Never state a forbidden claim or discuss a forbidden topic.`,
		`- "slug" is lowercase words joined by single dashes. "jsonLdTypes" for this template: ${JSON_LD_HINT[brief.template]}; leave out "FAQPage" when the FAQ is empty.`,
		`- ${TEMPLATE_GUIDE[brief.template]}`,
		`- Plain tables use a {"type":"dataTable","columns":[...],"rows":[[...]]} block. An inline {"type":"cta","ctaId":"..."} block may appear once, mid-post, when it helps the reader.`,
		`- "sources": the public pages the post relies on ({"title","url","publisher"}), only on the site's own domain or an allowed outbound domain; take them from the knowledge chunks' source pages.`,
		`- "cta": the id of the call to action that fits this reader best, from the list given (null when none is given).`,
		`- All text is plain text: no Markdown, no HTML.`,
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
	// The draft schema (every block type) is too large for constrained decoding, so it goes in the prompt and is validated with one retry.
	const res = await ctx.model.call({ agent: "writer", system, messages: [{ role: "user", content: user }], schema: DraftSchema, constrained: false, maxTokens: 16000 });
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
