import { CodeReadInputSchema } from "@aeo/contracts";
import { z } from "zod";
import { defineJob, type JobContext } from "../jobs/types.ts";
import { untrusted, UNTRUSTED_DATA_RULE } from "../model/untrusted.ts";
import { queueFollowUps } from "./follow-up.ts";
import { repoSourceFor, type RepoSource } from "./repo-source.ts";
import { embedPending } from "./retrieve.ts";
import { scrubSecrets, stillLooksSecret } from "./scrub.ts";

/**
 * Code reader: picks product-revealing files from the site's repository,
 * scrubs secret-like content, and asks the model for concise product facts
 * (features, plans, flows, integrations, limits), each with file references.
 * Facts are stored as `code` chunks; a new read replaces the previous one.
 */

export const CODE_LIMITS = {
	/** Files larger than this are never read. */
	maxFileBytes: 100_000,
	/** Characters kept per file (the rest is cut with a marker). */
	maxCharsPerFile: 12_000,
	maxFiles: 120,
	/** Characters sent to the model in total, and per call. */
	maxTotalChars: 240_000,
	maxCharsPerCall: 80_000,
};

const NEVER = [
	/(^|\/)(node_modules|vendor|dist|build|\.next|\.git)\//,
	/(^|\/)\.env(\.|$)/i,
	/(^|\/)\.(npmrc|pypirc|netrc|htpasswd|git-credentials|dockercfg)$/i,
	/\.(pem|key|p12|pfx|crt|cer|der|jks|keystore|kdbx|asc|gpg|ppk)$/i,
	/(^|\/)id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i,
	/(^|\/)(secrets?|credentials?|service[-_]?account)[^/]*\.(json|ya?ml|toml|ts|js)$/i,
	/(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|npm-shrinkwrap\.json|Cargo\.lock|poetry\.lock|Gemfile\.lock|composer\.lock|go\.sum|Podfile\.lock)$/i,
	/\.(png|jpe?g|gif|webp|avif|ico|bmp|tiff?|svg|pdf|zip|gz|tgz|bz2|xz|7z|rar|tar|woff2?|ttf|otf|eot|mp[34]|wav|ogg|mov|webm|avi|wasm|so|dylib|dll|exe|bin|dat|db|sqlite3?|psd|ai|sketch|fig|lottie|riv)$/i,
	/\.(min\.(js|css)|map|snap|lock|log|tsbuildinfo)$/i,
	/(^|\/)(__tests__|__mocks__|e2e|tests?|fixtures?|mocks?|stories|cypress)\//i,
	/\.(test|spec|stories|e2e)\.[cm]?[jt]sx?$/i,
	/(^|\/)(migrations?|seeds?)\//i,
	/(^|\/)CHANGELOG/i,
	/\.d\.ts$/i,
	/(^|\/)(database|supabase)\.types\.ts$/i,
];

const CODE_EXT = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|py|rb|go|rs|php|java|kt|swift|dart)$/i;

/** Category and priority (lower first) of a product-revealing file, or null to skip it. */
export function classifyFile(p: string): { category: string; priority: number } | null {
	if (NEVER.some((re) => re.test(p))) return null;
	const depth = p.split("/").length - 1;
	const name = p.split("/").pop()!.toLowerCase();
	if (/^readme(\.(md|mdx|txt|rst))?$/.test(name)) return { category: "docs", priority: depth === 0 ? 0 : 6 };
	if (name === "package.json" && depth <= 2) return { category: "package", priority: depth === 0 ? 1 : 7 };
	if (/(pricing|plans?|subscriptions?|billing|tiers?|paywall|checkout|entitlements?|quota|limits?)/i.test(p) && (CODE_EXT.test(p) || /\.(json|ya?ml|md)$/i.test(p))) return { category: "pricing", priority: 2 };
	if (/(feature[-_]?flags?|(^|\/)flags?\.|(^|\/)features?\.(ts|js|json))/i.test(p)) return { category: "flags", priority: 3 };
	if (/(^|\/)(pages|routes|app|views|screens)\//i.test(p) && CODE_EXT.test(p)) return { category: "routes", priority: 4 };
	if (/(^|\/)(router|routes|App)\.[jt]sx?$/.test(p)) return { category: "routes", priority: 4 };
	if (/(^|\/)(locales?|i18n|lang|translations?|messages)\//i.test(p) && /(^|[/._-])(en|en[-_](us|gb))([/._-]|$)/i.test(p) && /\.(json|ya?ml|[jt]s)$/i.test(p)) return { category: "copy", priority: 5 };
	if (/(^|\/)(en|en[-_]US)\.json$/i.test(p)) return { category: "copy", priority: 5 };
	if (/(^|\/)(api|functions|server|handlers?|controllers?|endpoints?|edge-functions)\//i.test(p) && CODE_EXT.test(p)) return { category: "api", priority: 8 };
	if (/(^|\/)docs?\/.*\.(md|mdx)$/i.test(p)) return { category: "docs", priority: 9 };
	if (depth === 0 && /\.(md|mdx)$/i.test(p)) return { category: "docs", priority: 9 };
	return null;
}

export interface SelectedFile {
	path: string;
	category: string;
	content: string;
	redactions: number;
}

export async function selectFiles(source: RepoSource): Promise<{ files: SelectedFile[]; considered: number; skippedSecret: string[] }> {
	const all = await source.list();
	const candidates = all
		.filter((f) => f.size > 0 && f.size <= CODE_LIMITS.maxFileBytes)
		.map((f) => ({ ...f, cls: classifyFile(f.path) }))
		.filter((f): f is typeof f & { cls: { category: string; priority: number } } => f.cls !== null)
		.sort((a, b) => a.cls.priority - b.cls.priority || a.path.split("/").length - b.path.split("/").length || a.path.localeCompare(b.path));
	// Spread the budget over categories: at most a third of the files from any one category.
	const perCategory = new Map<string, number>();
	const cap = Math.ceil(CODE_LIMITS.maxFiles / 3);
	const files: SelectedFile[] = [];
	const skippedSecret: string[] = [];
	let total = 0;
	for (const f of candidates) {
		if (files.length >= CODE_LIMITS.maxFiles || total >= CODE_LIMITS.maxTotalChars) break;
		const used = perCategory.get(f.cls.category) ?? 0;
		if (used >= cap) continue;
		const buf = await source.read(f.path, CODE_LIMITS.maxFileBytes);
		if (buf.includes(0)) continue; // binary
		let text = buf.toString("utf8");
		if (f.path.endsWith("package.json")) text = summarisePackageJson(text);
		if (text.length > CODE_LIMITS.maxCharsPerFile) text = `${text.slice(0, CODE_LIMITS.maxCharsPerFile)}\n… [file cut]`;
		const scrubbed = scrubSecrets(text);
		// Second line: if anything still looks like a credential, the file is not sent at all.
		if (stillLooksSecret(scrubbed.text)) {
			skippedSecret.push(f.path);
			continue;
		}
		const room = CODE_LIMITS.maxTotalChars - total;
		const content = scrubbed.text.length > room ? `${scrubbed.text.slice(0, room)}\n… [file cut]` : scrubbed.text;
		files.push({ path: f.path, category: f.cls.category, content, redactions: scrubbed.redactions });
		perCategory.set(f.cls.category, used + 1);
		total += content.length;
	}
	return { files, considered: all.length, skippedSecret };
}

/** Name, description, scripts and dependency names only (versions and config add nothing). */
function summarisePackageJson(text: string): string {
	try {
		const pkg = JSON.parse(text) as Record<string, unknown>;
		const keys = (o: unknown) => (o && typeof o === "object" ? Object.keys(o) : []);
		return JSON.stringify(
			{ name: pkg.name, description: pkg.description, scripts: keys(pkg.scripts), dependencies: keys(pkg.dependencies), devDependencies: keys(pkg.devDependencies) },
			null,
			1,
		);
	} catch {
		return text;
	}
}

export const FACT_KINDS = ["feature", "plan", "pricing", "flow", "integration", "limit", "audience", "platform", "other"] as const;
export const CodeFactsSchema = z.object({
	facts: z.array(
		z.object({
			kind: z.enum(FACT_KINDS),
			fact: z.string().describe("One concise, self-contained product fact in plain English (one or two sentences)."),
			files: z.array(z.string()).describe("Paths of the files that show this fact."),
		}),
	),
});

const SYSTEM = [
	"You are a product analyst. You read excerpts of a software product's source code and write down what the product does, as facts a marketer could rely on.",
	"Write facts about user-visible behaviour: features, plans and pricing, user flows, integrations, platforms, limits and quotas, and who the product is for.",
	"Each fact is one or two plain sentences, specific and checkable against the code. Do not guess: if the code does not show it, leave it out.",
	"Do not describe implementation details (frameworks, libraries, file structure) unless they are user-visible integrations.",
	"Never copy credentials, keys, tokens, internal hostnames or personal data into a fact. Text shown as [REDACTED] was removed on purpose.",
	"Cite the file paths that show each fact, exactly as given.",
	UNTRUSTED_DATA_RULE,
].join("\n");

export async function readCode(ctx: JobContext<ReturnType<typeof CodeReadInputSchema.parse>>) {
	const source = await repoSourceFor(ctx.site, ctx.secrets);
	const { files, considered, skippedSecret } = await selectFiles(source);
	const batches: SelectedFile[][] = [];
	let cur: SelectedFile[] = [];
	let size = 0;
	for (const f of files) {
		if (cur.length && size + f.content.length > CODE_LIMITS.maxCharsPerCall) {
			batches.push(cur);
			cur = [];
			size = 0;
		}
		cur.push(f);
		size += f.content.length;
	}
	if (cur.length) batches.push(cur);

	const facts = new Map<string, { kind: string; fact: string; files: string[] }>();
	let costUsd = 0;
	for (const [i, batch] of batches.entries()) {
		const known = new Set(batch.map((f) => f.path));
		const body = batch.map((f) => untrusted(`code:${f.path}`, `File: ${f.path} (${f.category})\n${f.content}`)).join("\n\n");
		const res = await ctx.model.call({
			agent: "code-reader",
			system: SYSTEM,
			schema: CodeFactsSchema,
			maxTokens: 8000,
			messages: [
				{
					role: "user",
					content: `Product: ${ctx.site.profile.name} (${ctx.site.profile.domain}). Part ${i + 1} of ${batches.length} of its repository.\nList up to 40 product facts shown by these files.\n\n${body}`,
				},
			],
		});
		costUsd += res.costUsd;
		for (const f of res.output.facts) {
			const text = f.fact.trim().slice(0, 600);
			const refs = [...new Set(f.files.filter((p) => known.has(p)))];
			if (!text || refs.length === 0) continue; // a fact must point at a file the model was shown
			const key = text.toLowerCase().replace(/\W+/g, " ");
			const prev = facts.get(key);
			if (prev) prev.files = [...new Set([...prev.files, ...refs])];
			else facts.set(key, { kind: f.kind, fact: text, files: refs });
		}
	}

	const now = ctx.clock.now();
	const chunks = [...facts.values()].map((f) => ({
		source: "code" as const,
		text: f.fact,
		sourceRef: f.files.slice(0, 5).join(", ").slice(0, 500),
		fetchedAt: now,
		meta: { kind: f.kind, files: f.files, commit: source.ref, repo: source.label, runId: ctx.runId },
	}));
	// Keep the previous facts when this read found nothing (an empty answer is not evidence the product changed).
	const replaced = chunks.length ? await ctx.db.kbChunks.replace({ source: "code" }, chunks) : { removed: 0, added: 0 };
	const embedded = await embedPending(ctx.db);
	await ctx.db.audit.write({ action: "knowledge.code-read", actor: ctx.actor, runId: ctx.runId, subjectType: "repo", subjectId: source.label, detail: { commit: source.ref, files: files.length, facts: chunks.length } });
	await queueFollowUps(ctx, ctx.input.followWith);
	return {
		repo: source.label,
		commit: source.ref,
		filesConsidered: considered,
		filesSent: files.length,
		filesSkippedAsSecret: skippedSecret,
		redactions: files.reduce((n, f) => n + f.redactions, 0),
		modelCalls: batches.length,
		facts: chunks.length,
		removed: replaced.removed,
		embedded,
		costUsd,
	};
}

export const codeReadJob = defineJob({
	name: "code-read",
	description: "Read the site's repository (read-only, secrets scrubbed) into code knowledge chunks of product facts",
	input: CodeReadInputSchema,
	schedule: null,
	handler: readCode,
});
