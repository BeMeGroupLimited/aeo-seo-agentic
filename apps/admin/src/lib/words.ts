/**
 * Engine codes turned into plain words, in one place: post states, gate
 * results, run errors and audit entries. Screens never show a raw code; the
 * raw text stays one click deeper (Activity) or in a title attribute.
 */
import type { AuditEntry, GateName, GateReason, GateResult, KnowledgeSource, PostState, Run, RunTrigger } from "@aeo/contracts";
import type { Tone } from "./format.ts";

// --- posts

export const POST_STATE: Record<PostState, { word: string; tone: Tone }> = {
	candidate: { word: "Candidate", tone: "neutral" },
	approved: { word: "Waiting for the writer", tone: "neutral" },
	briefed: { word: "Brief ready", tone: "neutral" },
	drafted: { word: "Drafted, waiting for checks", tone: "neutral" },
	checked: { word: "Passed checks", tone: "neutral" },
	held: { word: "Held", tone: "warning" },
	dropped: { word: "Dropped", tone: "neutral" },
	published: { word: "Live", tone: "success" },
	refreshed: { word: "Live, refreshed", tone: "success" },
	merged: { word: "Merged", tone: "neutral" },
	noindex: { word: "Hidden from search", tone: "neutral" },
	unpublished: { word: "Unpublished", tone: "neutral" },
};

export const GATE_LABEL: Record<GateName, string> = {
	facts: "Facts",
	rules: "Rules",
	original: "Original",
	structure: "Structure",
	review: "Review",
};

const num = (v: unknown) => (typeof v === "number" ? v : null);
const str = (v: unknown) => (typeof v === "string" ? v : null);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Claim numbers a facts result complains about. */
function failingClaims(reasons: GateReason[]): number[] {
	const set = new Set<number>();
	for (const r of reasons) {
		const c = num(r.detail?.claim);
		if (c !== null) set.add(c);
	}
	return [...set].sort((a, b) => a - b);
}

/** A failed gate's result without the gate's name: "7.5 out of 10", "7 claims unsupported". */
export function gateShort(result: GateResult): string {
	const r = result.reasons;
	switch (result.gate) {
		case "review": {
			const score = num(r.find((x) => x.code === "review_score_low")?.detail?.score);
			return score !== null ? `${score} out of 10` : "Failed";
		}
		case "facts": {
			const claims = failingClaims(r).length;
			if (claims) return `${plural(claims, "claim", "claims")} unsupported`;
			if (r.some((x) => x.code === "too_few_claims")) return "Too few claims";
			return "Failed";
		}
		case "original": {
			const sim = num(r.find((x) => x.code === "too_similar")?.detail?.similarity);
			return sim !== null ? `${Math.round(sim * 100)}% like another post` : "Failed";
		}
		case "rules":
			return r.length ? plural(r.length, "forbidden item", "forbidden items") : "Failed";
		case "structure":
			return r.length === 1 ? reasonText(r[0]!).replace(/\.$/, "") : plural(r.length, "problem", "problems");
	}
}

/** One short phrase for a failed gate, for list rows: "Review 7.5/10", "Facts: 7 claims unsupported". */
export function gateSummary(result: GateResult): string {
	if (result.gate === "review") {
		const score = num(result.reasons.find((x) => x.code === "review_score_low")?.detail?.score);
		if (score !== null) return `Review ${score}/10`;
	}
	const short = gateShort(result);
	return short === "Failed" ? `${GATE_LABEL[result.gate]} failed` : `${GATE_LABEL[result.gate]}: ${short.charAt(0).toLowerCase()}${short.slice(1)}`;
}

/** A gate reason as a sentence a person can act on. */
export function reasonText(r: GateReason): string {
	const d = r.detail ?? {};
	switch (r.code) {
		case "review_score_low":
			return `Scored ${num(d.score)} out of 10; it needs ${num(d.min) ?? 8}.`;
		case "claim_unsupported":
			return "No knowledge chunk supports it.";
		case "chunk_unknown":
			return "It cites knowledge this site doesn't have.";
		case "chunk_not_evidence":
			return "It cites agent learnings, which never count as evidence.";
		case "claim_not_entailed":
			return str(d.note) ? `Its sources don't say this. ${str(d.note)}` : "Its sources don't say this.";
		case "too_few_claims":
			return `The draft lists ${num(d.claims)} claims; it needs more.`;
		case "too_similar":
			return `${Math.round((num(d.similarity) ?? 0) * 100)}% similar to ${str(d.slug) ? `“${str(d.slug)}”` : "an existing post"}.`;
		case "answer_length":
			return `The answer has ${num(d.words)} words; it needs ${num(d.min)} to ${num(d.max)}.`;
		case "too_few_internal_links":
			return `${num(d.internal)} links to the site; it needs at least ${num(d.min)}.`;
		case "outbound_not_allowed":
		case "source_not_allowed":
		case "stat_source_not_allowed":
			return `Links to ${str(d.href) ?? "a domain"}, which isn't on the allowed list.`;
		case "internal_link_offsite":
			return `An internal link points off the site: ${str(d.href)}.`;
		case "slug_taken":
			return `Another post already uses the address ${str(d.slug)}.`;
		case "cta_unknown":
			return `It uses a call to action (${str(d.ctaId)}) the site doesn't have.`;
		case "template_block_missing":
			return `The ${str(d.template)} template needs a ${str(d.block)} block.`;
		default:
			return sentence(r.message);
	}
}

/** Facts reasons grouped by claim, so each claim shows once with all its problems. */
export function factsByClaim(reasons: GateReason[], claims: { text: string }[] | undefined): { claim: number | null; text: string | null; problems: string[] }[] {
	const groups = new Map<number | null, { claim: number | null; text: string | null; problems: string[] }>();
	// "Cites a chunk the site doesn't have" adds nothing when the claim also has a stronger problem.
	const others = new Set(reasons.filter((r) => r.code !== "chunk_unknown").map((r) => num(r.detail?.claim)));
	reasons = reasons.filter((r) => r.code !== "chunk_unknown" || !others.has(num(r.detail?.claim)));
	for (const r of reasons) {
		const c = num(r.detail?.claim);
		const g = groups.get(c) ?? { claim: c, text: str(r.detail?.text) ?? (c !== null ? (claims?.[c]?.text ?? null) : null), problems: [] };
		const t = reasonText(r);
		if (!g.problems.includes(t)) g.problems.push(t);
		groups.set(c, g);
	}
	return [...groups.values()];
}

// --- runs

const AGENT: Record<string, string> = {
	writer: "writer's draft",
	reviewer: "reviewer's score",
	briefer: "brief",
	researcher: "research results",
	"brand-pack": "brand pack draft",
	"code-reader": "code summary",
	entailment: "facts check",
	rules: "rules check",
};

/**
 * Run errors as plain sentences. The raw engine text stays available one
 * click deeper (Activity) and in a title attribute.
 */
export function runErrorText(run: Pick<Run, "error" | "errorCode" | "status">): string | null {
	if (run.status !== "failed" && run.status !== "refused") return null;
	const raw = run.error ?? "";
	switch (codeOf(run.errorCode)) {
		case "model_output_invalid": {
			const agent = /agent "([^"]+)"/.exec(raw)?.[1];
			return `The ${AGENT[agent ?? ""] ?? "model's answer"} didn't match the required format, even after one retry.`;
		}
		case "model_refusal":
			return "The model declined this request, so nothing was written.";
		case "budget_exceeded":
			return "This month's budget is used up, so the job didn't call the model.";
		case "secret_in_prompt":
			return "Stopped before calling the model: the prompt held something that looks like a password or key.";
		case "site_unreachable":
			return "Couldn't reach the website, so nothing was read.";
		case "robots_disallowed":
			return "The site's robots.txt doesn't let the crawler read it.";
		case "robots_unavailable":
			return "The site's robots.txt answered with a server error, so the crawl stopped.";
		case "bad_start_url":
			return "The crawl's start address isn't a valid URL.";
		case "no_knowledge":
			return "There's nothing to draft from yet. Run a crawl or a code read first.";
		case "repo_token_missing":
			return "The code repository has no GitHub token. Add one in Settings, Code repository.";
		case "repo_forbidden":
			return "GitHub refused the token. Replace it in Settings, Code repository.";
		case "repo_not_found":
			return "The repository wasn't found, or the token can't see it.";
		case "repo_not_connected":
		case "repo_not_configured":
			return "No code repository is connected.";
		case "repo_unavailable":
			return "GitHub didn't answer, so the code wasn't read. It retries on its own.";
		case "local_repo_refused":
			return "A local checkout can't be read here.";
		case "store_unavailable":
			return "The blog didn't answer, so nothing changed on the site.";
		case "store_forbidden":
			return "The blog refused this site's token, so nothing changed on the site.";
		case "store_not_found":
			return "The post wasn't on the blog anymore.";
		case "setup_incomplete":
			return "Setup isn't finished: the site's code has to be read once before it can go live.";
		case "illegal_transition":
		case "conflict":
			return "The post had already moved on, so nothing changed.";
		case "internal":
			if (/authentication method|api[ _-]?key|ANTHROPIC_API_KEY/i.test(raw)) return "The worker has no model API key, so it couldn't call the model. Set ANTHROPIC_API_KEY for the worker.";
			if (/ECONNREFUSED|ETIMEDOUT|fetch failed|socket hang up/i.test(raw)) return "A service the job needs didn't answer. It retries on its own.";
			return "The engine hit an unexpected error. Activity has the raw message.";
		default:
			return raw ? sentence(raw) : "The run failed without a message.";
	}
}

/** Error codes are snake_case ("model_output_invalid"); older runs stored the class name ("ModelOutputInvalidError"). */
function codeOf(code: string | null): string | null {
	if (!code || !/Error$/.test(code)) return code;
	return code
		.replace(/Error$/, "")
		.replace(/([a-z0-9])([A-Z])/g, "$1_$2")
		.toLowerCase();
}

export const TRIGGER_WORD: Record<RunTrigger, string> = {
	schedule: "Scheduled",
	operator: "By an operator",
	event: "Automatic",
	test: "Test",
};

/** "42 s", "3 min", "1 h 5 min". */
export function duration(run: Pick<Run, "startedAt" | "finishedAt">): string | null {
	if (!run.startedAt || !run.finishedAt) return null;
	const s = Math.max(0, Math.round((new Date(run.finishedAt).getTime() - new Date(run.startedAt).getTime()) / 1000));
	if (s < 60) return `${s} s`;
	const m = Math.round(s / 60);
	if (m < 60) return `${m} min`;
	return `${Math.floor(m / 60)} h ${m % 60} min`;
}

// --- audit

/** A keyword's question in curly quotes, or "a keyword" when the entry has none. */
const quoted = (q: unknown) => (typeof q === "string" && q.trim() ? `“${q.trim()}”` : "a keyword");

/** "Published", "Added a note"; the subject (post title) is shown beside it. */
export function auditWords(e: AuditEntry): string {
	const a = e.action;
	const d = (e.detail ?? {}) as Record<string, unknown>;
	if (a.startsWith("post.") && a.endsWith("-requested")) return `Asked to ${a.slice(5, -10)}`;
	const map: Record<string, string> = {
		"post.created": "Created",
		"post.approved": "Approved",
		"post.briefed": "Briefed",
		"post.drafted": "Drafted",
		"post.checked": "Passed checks",
		"post.held": "Held",
		"post.published": "Published",
		"post.dropped": "Dropped",
		"post.unpublished": "Unpublished",
		"post.refreshed": "Refreshed",
		"post.merged": "Merged",
		"post.noindex": "Hid from search",
		"post.edited": "Edited the draft of",
		"post.linked": "Added links to",
		"post.release-refused": "Couldn't release",
		"post.revised": "Revised once from the review of",
		"post.revision-not-kept": "Kept the first draft over the revision of",
		"site.store-provisioned": "Connected the blog",
		"site.store-deprovisioned": "Disconnected the blog",
		"publish.blocked": d.reason === "paused" ? "Not published while paused:" : d.reason === "daily_cap" ? "Not published, daily cap reached:" : "Publishing blocked",
		"keyword.approved": `Approved ${quoted(d.question)}`,
		"keyword.rejected": `Rejected ${quoted(d.question)}`,
		"keyword.reopened": `Put ${quoted(d.question)} back in To review`,
		"keyword.edited": `Edited ${quoted(d.question)}`,
		"keyword.taken": `Started writing ${quoted(d.question)}`,
		"keyword.released": `Put ${quoted(d.question)} back in the backlog`,
		"brand-pack.drafted": "Drafted the brand pack",
		"brand-pack.edited": "Edited the brand pack",
		"brand-pack.approved": "Approved the brand pack",
		"knowledge.note-added": "Added a note",
		"knowledge.note-edited": "Edited a note",
		"knowledge.note-deleted": "Deleted a note",
		"knowledge.chunk-deleted": "Deleted a knowledge chunk",
		"knowledge.crawled": "Crawled the site",
		"knowledge.code-read": "Read the code",
		"knowledge.onboard": "Started onboarding",
		"site.created": "Added the site",
		"site.updated": Array.isArray(d.fields) ? `Changed settings: ${(d.fields as string[]).map(fieldWord).join(", ")}` : "Changed settings",
		"site.paused": "Paused publishing",
		"site.resumed": "Went live",
		"secret.set": `Set the ${secretWord(e.subjectId)}`,
		"secret.deleted": `Removed the ${secretWord(e.subjectId)}`,
		"job.run-now": `Started ${e.subjectId ?? "a job"}`,
		"research.batch": "New keywords ready",
		"budget.refused": "Stopped by the budget",
		"digest.daily": "Daily summary",
		"webhook.push": "Code pushed to the repository",
		"webhook.rejected": "Refused a webhook with a bad signature",
	};
	return map[a] ?? sentence(a.replaceAll(/[.-]/g, " "));
}

/** Who did it: the operator's email, or "Engine" for jobs and the system. */
export function actorWord(actor: string): string {
	if (actor.startsWith("operator:")) return actor.slice(9);
	return "Engine";
}

const FIELD_WORD: Record<string, string> = {
	name: "name",
	domain: "domain",
	path: "blog path",
	framework: "framework",
	hookupLevel: "hookup",
	theme: "look",
	callsToAction: "calls to action",
	allowedOutboundDomains: "allowed domains",
	forbiddenClaims: "forbidden claims",
	forbiddenTopics: "forbidden topics",
	timeZone: "time zone",
	dailyCap: "daily cap",
	monthlyBudgetUsd: "budget",
	crawlMaxPages: "pages per crawl",
	repo: "code repository",
	gates: "checks",
	paused: "publishing",
	store: "blog store",
};
const fieldWord = (f: string) => FIELD_WORD[f] ?? f;

export const SECRET_WORD: Record<string, string> = {
	"github-token": "GitHub token",
	"github-webhook": "GitHub webhook secret",
	"slack-webhook": "Slack webhook",
	"emdash-token": "blog token",
};
const secretWord = (kind: string | null) => (kind ? (SECRET_WORD[kind] ?? kind) : "secret");

// --- knowledge

export const SOURCE_WORD: Record<KnowledgeSource, string> = { human: "Human", code: "Code", crawl: "Crawl", agent: "Agent" };

// --- schedules

const DAYS = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];

/** Plain words for the engine's cron patterns ("Mondays at 06:00", "Daily at 07:00"); anything else stays as written. */
export function cronWords(cron: string | null): string {
	if (!cron) return "When needed";
	const m = /^(\d{1,2}) (\d{1,2}) \* \* (\*|\d)$/.exec(cron.trim());
	if (!m) return cron;
	const time = `${m[2]!.padStart(2, "0")}:${m[1]!.padStart(2, "0")}`;
	return m[3] === "*" ? `Daily at ${time}` : `${DAYS[Number(m[3])] ?? "Weekly"} at ${time}`;
}

export const sentence = (s: string) => {
	const t = s.trim();
	if (!t) return t;
	const out = t.charAt(0).toUpperCase() + t.slice(1);
	return /[.!?]$/.test(out) ? out : `${out}.`;
};
