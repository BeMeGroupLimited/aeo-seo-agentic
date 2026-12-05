/**
 * What a run actually did, in one sentence, from its recorded output: which post it
 * wrote, published or held (and why), how many questions research kept, how much of the
 * site the crawl read. Lists show this instead of a bare job name and status.
 */
import type { GateName, Run } from "@aeo/contracts";
import type { Tone } from "./format.ts";
import { GATE_LABEL, runErrorText } from "./words.ts";

export interface RunStory {
	/** One sentence, sentence case, no trailing full stop. */
	text: string;
	/** The post the run touched, when there is one. */
	postId?: string;
	/** A colour for the sentence when the outcome needs attention. */
	tone?: Tone;
}

type Out = Record<string, unknown>;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === "string" && v ? v : null);
const count = (n: number, one: string, many: string) => `${new Intl.NumberFormat().format(n)} ${n === 1 ? one : many}`;

/** A post's title from the list, else a readable form of its slug, else "a post". */
function titled(out: Out, titleOf: (postId: string) => string | undefined): string {
	const id = str(out.postId);
	const title = id ? titleOf(id) : undefined;
	if (title) return `“${title}”`;
	const slug = str(out.slug) ?? str(out.url)?.split("/").filter(Boolean).pop() ?? null;
	if (slug) return `“${slug.replaceAll("-", " ").replace(/^./, (c) => c.toUpperCase())}”`;
	return "a post";
}

function failingGates(out: Out): GateName[] {
	const gates = Array.isArray(out.gates) ? (out.gates as { gate?: unknown; pass?: unknown }[]) : [];
	return gates.filter((g) => g.pass === false && typeof g.gate === "string").map((g) => g.gate as GateName);
}

const list = (words: string[]) => new Intl.ListFormat(undefined, { style: "long", type: "conjunction" }).format(words);

export function describeRun(run: Run, titleOf: (postId: string) => string | undefined = () => undefined): RunStory | null {
	if (run.status === "failed" || run.status === "refused") {
		const why = runErrorText(run);
		return why ? { text: why, tone: run.status === "failed" ? "danger" : "warning" } : null;
	}
	if (run.status === "queued") return { text: "Waiting to start" };
	if (run.status === "running") return { text: "Running now" };
	const out = (run.output && typeof run.output === "object" ? run.output : {}) as Out;
	const postId = str(out.postId) ?? undefined;
	switch (run.job) {
		case "write": {
			if (out.status === "backlog-empty") return { text: "Nothing to write: the backlog is empty" };
			if (postId) return { text: `Drafted ${titled(out, titleOf)}`, postId };
			break;
		}
		case "check-and-publish": {
			const failed = failingGates(out);
			if (out.state === "published") return { text: `Published ${titled(out, titleOf)}, all checks passed`, postId };
			if (out.state === "held" || failed.length)
				return { text: `Held ${titled(out, titleOf)}: ${list(failed.map((g) => GATE_LABEL[g] ?? g))} failed`, postId, tone: "warning" };
			if (postId) return { text: `Checked ${titled(out, titleOf)}`, postId };
			break;
		}
		case "release":
			if (postId) return { text: `Released ${titled(out, titleOf)} to the site`, postId };
			break;
		case "unpublish":
			if (postId) return { text: `Took ${titled(out, titleOf)} off the site`, postId };
			break;
		case "research": {
			const kept = num(out.candidates);
			const found = num(out.discovered);
			if (kept !== null && found !== null) return { text: `Found ${count(found, "question", "questions")}, kept ${new Intl.NumberFormat().format(kept)} to review` };
			if (kept !== null) return { text: `Kept ${count(kept, "question", "questions")} to review` };
			break;
		}
		case "crawl": {
			const chunks = num(out.chunks);
			const errors = Array.isArray(out.errors) ? out.errors.length : 0;
			if (chunks !== null) return { text: `Read ${count(chunks, "piece", "pieces")} of knowledge from the site${errors ? `, ${count(errors, "page", "pages")} failed` : ""}`, tone: errors ? "warning" : undefined };
			break;
		}
		case "code-read": {
			const facts = num(out.facts);
			const files = num(out.filesSent);
			if (facts !== null) return { text: `Learned ${count(facts, "fact", "facts")} from the code${files !== null ? ` (${count(files, "file", "files")} read)` : ""}` };
			break;
		}
		case "brand-pack": {
			const claims = num(out.claims);
			if (claims !== null) return { text: `Drafted the brand pack with ${count(claims, "claim", "claims")}` };
			break;
		}
		case "knowledge-embed": {
			const n = num(out.embedded);
			if (n !== null) return { text: `Indexed ${count(n, "piece", "pieces")} of knowledge` };
			break;
		}
		case "linking": {
			const n = num(out.links) ?? num(out.added);
			if (n !== null) return { text: `Added ${count(n, "internal link", "internal links")}` };
			break;
		}
	}
	return null;
}

const timeOnly = () => new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

/** "2:10 AM" today, "Yesterday, 11:04 PM", then "Dec 2, 3:00 PM". */
export function when(iso: string, now = new Date()): string {
	const d = new Date(iso);
	const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
	const diff = Math.round((day(now) - day(d)) / 86_400_000);
	if (diff === 0) return timeOnly().format(d);
	if (diff === 1) return `Yesterday, ${timeOnly().format(d)}`;
	return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(d);
}
