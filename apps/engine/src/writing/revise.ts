/**
 * The self-revision: one rewrite of a draft that failed only the review gate,
 * from the reviewer's per-criterion notes. It uses the writer's own system
 * prompt (the same rubric), the same evidence refs and the same link targets,
 * and keeps the slug, so the post's URL does not change.
 */
import { DraftSchema, type Brief, type Draft } from "@aeo/contracts";
import { z } from "zod";
import type { FixNote } from "../checks/gates.ts";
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
	/** What the reviser says it did for each numbered fix; the re-review verifies it. */
	fixNotes: FixNote[];
	costUsd: number;
}

/** The revised draft plus one note per numbered fix. The notes are removed before the draft is stored. */
export const RevisionOutputSchema = DraftSchema.extend({
	fixNotes: z
		.array(z.object({ fix: z.int().min(0), status: z.enum(["done", "partly", "not_possible"]), change: z.string() }))
		.default([])
		.describe("One entry per numbered editor fix: what you changed (quote the new text briefly), or why the knowledge does not allow it."),
});

export async function reviseDraft(ctx: JobContext, ports: ContentPorts, brief: Brief, draft: Draft, notes: ReviewNotes): Promise<Revision> {
	const p = ctx.site.profile;
	const refs = await briefEvidence(ctx, ports, brief);
	const system = [
		writerSystem(p, brief.template),
		"",
		`You are now revising your own draft. The editor scored it ${notes.score}/10; it needs ${notes.min}/10 to publish.`,
		"Edit, do not rewrite: apply every one of the editor's numbered fixes, one by one, and leave the parts the editor did not criticise as they are. The editor will re-check exactly these fixes, so each one must be visibly done in the post. Its criterion notes explain the fixes; do not start new changes beyond them.",
		'In "fixNotes", give one entry per numbered fix: "done", "partly" or "not_possible", and what you changed (quote the new text briefly) or why the knowledge chunks do not allow it.',
		"Then check the whole draft once more before replying: every fact appears in exactly one place (answer, sections, FAQ); every section and FAQ question is about the query; the answer's first sentence is a plain reply; nothing states a product fact the knowledge chunks do not.",
		"Do not add facts, numbers or claims the knowledge chunks do not state; when a note asks for something the chunks cannot support, give practical, general guidance instead, or leave it out. Removing an off-topic or repeated part is usually better than adding new text. Keep the slug. Reply with the complete revised draft, plus \"fixNotes\", as JSON only.",
	].join("\n");
	const editor = [
		`Overall: ${notes.score}/10. ${notes.summary}`,
		...notes.criteria.map((c) => `- ${c.name}: ${c.score}/10. ${c.note}`),
		...(notes.fixes.length ? ["Fixes the editor asks for (numbered):", ...notes.fixes.map((f, i) => `[${i}] ${f}`)] : []),
	].join("\n");
	const user = [
		writerContext(brief, p, refs),
		"Your draft (claims cite refs):",
		untrusted("draft-under-revision", JSON.stringify(withRefs(draft, refs))),
		"The editor's notes:",
		untrusted("review-notes", editor),
	].join("\n\n");
	const res = await ctx.model.call({ agent: "reviser", system, messages: [{ role: "user", content: user }], schema: RevisionOutputSchema, constrained: false, maxTokens: 16000 });
	const { fixNotes, ...rest } = res.output;
	const out = finishDraft(rest, refs, p, brief.template);
	const revised = { ...out.draft, slug: draft.slug };
	const known = fixNotes.filter((n) => n.fix < notes.fixes.length).map((n) => ({ ...n, change: n.change.slice(0, 600) }));
	return { draft: revised, stripped: out.stripped, lint: lintDraft(revised, { thresholds: p.gates, refs, query: brief.query }), fixNotes: known, costUsd: res.costUsd };
}
