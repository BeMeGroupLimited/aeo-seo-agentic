/**
 * Fixture model port (MODEL_PORT=fixture): deterministic replies for the
 * writing pipeline, built only from the request's own prompt (the query, the
 * template, the knowledge chunks and link targets it was given). It lets an
 * end-to-end test drive a running stack (`write` → gates → EmDash) without
 * Claude. Refused when NODE_ENV=production (see config.ts). Agents it does
 * not know (research, knowledge) get an error, so nothing pretends to work.
 *
 * Unit tests keep using the scripted model (model/scripted.ts); this port has
 * no script, which is what a separate worker process needs.
 */
import type { DraftTemplate } from "@aeo/contracts";
import type { ModelPort, ModelRequest, ModelResponse } from "./port.ts";

const USAGE = { inputTokens: 200, outputTokens: 100, cacheReadTokens: 0, cacheWriteTokens: 0, webSearches: 0 };

function userText(req: ModelRequest): string {
	const first = req.messages.find((m) => m.role === "user");
	if (!first) return "";
	return typeof first.content === "string" ? first.content : JSON.stringify(first.content);
}

interface Chunk {
	id: string;
	text: string;
	page: string | null;
}

/** Knowledge chunks as the writing prompts present them (inside untrusted-data blocks). */
function chunksOf(text: string): Chunk[] {
	const out: Chunk[] = [];
	const re = /chunk id: ([0-9a-f-]{36})\nsource: \w+\n(?:source page: (\S+)\n)?([\s\S]*?)(?=\n<\/untrusted_data|$)/g;
	for (const m of text.matchAll(re)) out.push({ id: m[1]!, page: m[2] ?? null, text: m[3]!.trim() });
	return out;
}

function jsonAfter(text: string, label: string): unknown {
	const at = text.indexOf(label);
	if (at < 0) return null;
	const rest = text.slice(at + label.length).trimStart();
	const end = rest.indexOf("\n\n");
	try {
		return JSON.parse(end < 0 ? rest : rest.slice(0, end));
	} catch {
		return null;
	}
}

const field = (text: string, re: RegExp) => re.exec(text)?.[1] ?? null;

function slugify(s: string): string {
	return s
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 60)
		.replace(/-+$/, "");
}

function sentence(s: string): string {
	const t = s.trim().replace(/\s+/g, " ");
	return /[.!?]$/.test(t) ? t : `${t}.`;
}

/** Exactly `n` words: the lead, then words from the evidence, then a fixed tail. */
function words(n: number, lead: string, pool: string[]): string {
	const filler = "The details below cover what to know, the steps involved and where to learn more on the site".split(" ");
	const all = [...lead.split(/\s+/), ...pool.join(" ").split(/\s+/), ...filler, ...filler].filter(Boolean);
	return sentence(all.slice(0, n).join(" ").replace(/[.,;:]+$/, ""));
}

function reply(req: ModelRequest, json: unknown): ModelResponse {
	const text = JSON.stringify(json);
	return { model: req.model, text, content: [{ type: "text", text, citations: null } as ModelResponse["content"][number]], stopReason: "end_turn", refusalCategory: null, usage: USAGE };
}

function brief(req: ModelRequest): unknown {
	const text = userText(req);
	const query = (JSON.parse(field(text, /Query: (".*")/) ?? '"post"') as string).trim();
	const targets = (jsonAfter(text, "Internal link targets (href, anchor):") as { href: string; anchor: string }[] | null) ?? [];
	return {
		workingTitle: query.charAt(0).toUpperCase() + query.slice(1),
		outline: [
			{ heading: "What to know", points: ["the direct answer"] },
			{ heading: "Details", points: ["from the knowledge chunks"] },
		],
		targetLinks: targets.slice(0, 4),
		evidenceChunkIds: chunksOf(text).map((c) => c.id),
	};
}

function draft(req: ModelRequest): unknown {
	const text = userText(req);
	const query = (JSON.parse(field(text, /Query: (".*")/) ?? '"post"') as string).trim();
	const template = (field(text, /Template: (\w+)/) ?? "answer") as DraftTemplate;
	const domain = field(text, /\(https:\/\/([^)/\s]+)\)/) ?? "example.com";
	const ctas = [...(field(text, /Calls to action \(id: label\): (.*)\./) ?? "").matchAll(/([a-z0-9][a-z0-9-]*): "/g)].map((m) => m[1]!);
	const targets = (jsonAfter(text, "Internal link targets (href, anchor):") as { href: string; anchor: string }[] | null) ?? [];
	const chunks = chunksOf(text);
	const facts = chunks.length ? chunks.map((c) => sentence(c.text)) : [`${query} is covered on ${domain}.`];
	const title = query.charAt(0).toUpperCase() + query.slice(1);
	const home = `https://${domain}/`;
	const sourceOf = (i: number) => ({ title: `${title} source ${i + 1}`, url: chunks[i]?.page ?? home });
	const short = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

	const structural: Record<DraftTemplate, Record<string, unknown>> = {
		answer: { type: "callout", tone: "takeaway", points: facts.slice(0, 3).map((f) => short(f, 300)) },
		compare: {
			type: "comparison",
			items: ["Option A", "Option B"],
			rows: facts.slice(0, 3).map((f, i) => ({ feature: `Point ${i + 1}`, values: [short(f, 200), "See the details below."] })),
			verdict: short(facts[0]!, 600),
		},
		howto: { type: "steps", items: facts.slice(0, 4).concat(facts.length < 2 ? ["Check the result."] : []).map((f, i) => ({ name: `Step ${i + 1}`, text: short(f, 800) })) },
		glossary: { type: "definition", term: short(title, 80), text: short(facts[0]!, 600) },
		best: { type: "rankedList", items: facts.slice(0, 3).concat(facts.length < 2 ? ["A second option."] : []).map((f, i) => ({ name: `Pick ${i + 1}`, text: short(f, 1000), bestFor: "readers who want the short version" })) },
		stats: {},
	};
	const blocks: Record<string, unknown>[] =
		template === "stats"
			? [0, 1, 2].map((i) => ({ type: "stat", value: `${i + 1}`, label: short(facts[i % facts.length]!, 160), source: sourceOf(i) }))
			: [structural[template]];
	const jsonLd: Record<DraftTemplate, string[]> = {
		answer: ["Article", "FAQPage"],
		compare: ["Article", "FAQPage"],
		howto: ["HowTo", "FAQPage"],
		glossary: ["DefinedTerm", "Article", "FAQPage"],
		best: ["ItemList", "Article", "FAQPage"],
		stats: ["Article", "FAQPage"],
	};
	return {
		template,
		slug: slugify(query) || "post",
		title: short(title, 120),
		meta: { description: short(`${title}: ${facts[0]}`, 300) },
		answer: words(48, `${title}:`, facts),
		sections: [
			{ heading: "What to know", blocks: [{ type: "paragraph", text: facts.slice(0, 2).join(" ") }, ...blocks] },
			{ heading: "More detail", blocks: [{ type: "paragraph", text: facts.slice(2).join(" ") || facts[0] }] },
		],
		faq: [{ question: `What is the short answer to "${short(query, 150)}"?`, answer: short(facts[0]!, 1000) }],
		links: { internal: targets.slice(0, 4), outbound: [] },
		claims: chunks.slice(0, 3).map((c) => ({ text: short(sentence(c.text), 300), chunkIds: [c.id] })),
		jsonLdTypes: jsonLd[template],
		sources: [{ title: `${title} on ${domain}`, url: chunks[0]?.page ?? home }],
		cta: ctas[0] ?? null,
	};
}

export function createFixtureModelPort(): ModelPort {
	return {
		async complete(req) {
			switch (req.agent) {
				case "briefer":
					return reply(req, brief(req));
				case "writer":
					return reply(req, draft(req));
				case "fact-checker": {
					const claims = [...userText(req).matchAll(/claim (\d+): /g)].map((m) => Number(m[1]));
					return reply(req, { results: [...new Set(claims)].map((claim) => ({ claim, entailed: true, note: "fixture: stated in the chunk" })) });
				}
				case "rules-checker":
					return reply(req, { violations: [] });
				case "reviewer":
					return reply(req, { score: 9, criteria: [], summary: "fixture review" });
				default:
					throw new Error(`fixture model: no fixture for agent "${req.agent}"; run this job with MODEL_PORT=anthropic`);
			}
		},
	};
}
