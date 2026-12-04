/**
 * The self-revision: one rewrite of a draft that failed only the review gate,
 * from the reviewer's per-criterion notes. It uses the writer's own system
 * prompt (the same rubric), the same evidence refs and the same link targets,
 * and keeps the slug, so the post's URL does not change.
 */
import { DraftSchema, type Brief, type Draft } from "@aeo/contracts";
import type { JobContext } from "../jobs/types.ts";
import { untrusted } from "../model/untrusted.ts";
import { lintDraft, withRefs, type LintIssue } from "./craft.ts";
import type { ContentPorts } from "./ports.ts";
import { briefEvidence, finishDraft, writerContext, writerSystem } from "./write.ts";

export interface ReviewNotes {
	score: number;
	min: number;
	summary: string;
	criteria: { name: string; score: number; note: string }[];
	fixes: string[];
}

export interface Revision {
	draft: Draft;
	stripped: { href: string; reason: string }[];
	/** Deterministic issues left in the revised draft (for the record; the gates decide). */
	lint: LintIssue[];
	costUsd: number;
}

export async function reviseDraft(ctx: JobContext, ports: ContentPorts, brief: Brief, draft: Draft, notes: ReviewNotes): Promise<Revision> {
	const p = ctx.site.profile;
	const refs = await briefEvidence(ctx, ports, brief);
	const system = [
		writerSystem(p, brief.template),
		"",
		`You are now revising your own draft. The editor scored it ${notes.score}/10; it needs ${notes.min}/10 to publish. Fix every point in the editor's notes, keep what already works, and keep every rule above. Do not add facts, numbers or claims the knowledge chunks do not state; when a note asks for something the chunks cannot support, say what the product does do, or leave it out. Keep the slug. Reply with the complete revised draft as JSON only.`,
	].join("\n");
	const editor = [
		`Overall: ${notes.score}/10. ${notes.summary}`,
		...notes.criteria.map((c) => `- ${c.name}: ${c.score}/10. ${c.note}`),
		...(notes.fixes.length ? ["Edits the editor asks for:", ...notes.fixes.map((f) => `- ${f}`)] : []),
	].join("\n");
	const user = [
		writerContext(brief, p, refs),
		"Your draft (claims cite refs):",
		untrusted("draft-under-revision", JSON.stringify(withRefs(draft, refs))),
		"The editor's notes:",
		untrusted("review-notes", editor),
	].join("\n\n");
	const res = await ctx.model.call({ agent: "reviser", system, messages: [{ role: "user", content: user }], schema: DraftSchema, constrained: false, maxTokens: 16000 });
	const out = finishDraft(res.output, refs, p, brief.template);
	const revised = { ...out.draft, slug: draft.slug };
	return { draft: revised, stripped: out.stripped, lint: lintDraft(revised, { thresholds: p.gates, refs, query: brief.query }), costUsd: res.costUsd };
}
