import type { DraftInput } from "@aeo/contracts";
import { z } from "zod";
import { defineJob } from "../src/jobs/types.ts";

/** A small valid draft for store and publishing tests, with a few of the reader theme's custom blocks. */
export function sampleDraft(slug = "what-is-beme", title = "What is BeMe?"): DraftInput {
	return {
		template: "answer",
		slug,
		title,
		meta: { description: "A short answer." },
		answer: "BeMe is an app that helps people build habits. It pairs short daily check-ins with reminders and progress views so users can see change over time and stay on track without much effort each day.",
		sections: [
			{
				heading: "How it works",
				blocks: [
					{ type: "paragraph", text: "Daily check-ins." },
					{ type: "callout", tone: "takeaway", points: ["One check-in a day.", "Weekly trends show progress."] },
					{ type: "dataTable", columns: ["Step", "Time"], rows: [["Check in", "10 seconds"]] },
				],
			},
		],
		faq: [{ question: "Is it free to start?", answer: "Yes." }],
		sources: [{ title: "Home page", url: "https://example.com/", publisher: "Example" }],
		cta: "signup",
		jsonLdTypes: ["Article", "FAQPage"],
	};
}

/**
 * Test-only jobs that drive the core through the job runner the way real
 * module jobs will.
 */
export const advancePost = defineJob({
	name: "test-advance-post",
	description: "move a post to a state",
	schedule: null,
	input: z.object({ postId: z.string(), to: z.string() }),
	async handler(ctx) {
		const post = await ctx.db.posts.transition(ctx.input.postId, ctx.input.to as never, { actor: ctx.actor, runId: ctx.runId });
		return { state: post.state };
	},
});

export const createPostJob = defineJob({
	name: "test-create-post",
	description: "create one post (an effect that must not repeat)",
	schedule: null,
	input: z.object({ title: z.string() }),
	async handler(ctx) {
		const post = await ctx.db.posts.create({ state: "approved", title: ctx.input.title, actor: ctx.actor, runId: ctx.runId });
		return { postId: post.id };
	},
});

export const AnswerSchema = z.object({ answer: z.string().min(1), words: z.int().min(1) });

export const askModel = defineJob({
	name: "test-ask-model",
	description: "call the model n times with a schema",
	schedule: null,
	input: z.object({ calls: z.int().min(1).default(1), prompt: z.string().default("hello") }),
	async handler(ctx) {
		const outputs = [];
		for (let i = 0; i < ctx.input.calls; i++) {
			const res = await ctx.model.call({ agent: "writer", system: "Answer briefly.", messages: [{ role: "user", content: ctx.input.prompt }], schema: AnswerSchema });
			outputs.push({ output: res.output, attempts: res.attempts });
		}
		return { outputs };
	},
});

let flakyFailures = 0;
export const flaky = defineJob({
	name: "test-flaky",
	description: "fails with an unknown error the first time, then succeeds",
	schedule: null,
	input: z.object({}),
	async handler(ctx) {
		if (flakyFailures++ === 0) throw new Error("connection reset");
		const post = await ctx.db.posts.create({ title: "after retry", actor: ctx.actor, runId: ctx.runId });
		return { postId: post.id };
	},
});

export const testJobs = [advancePost, createPostJob, askModel, flaky];

/** Queues a follow-up job; used to prove chaining works inline and through the API. */
export const chainJob = defineJob({
	name: "test-chain",
	description: "queues test-create-post as a follow-up",
	schedule: null,
	input: z.object({ title: z.string(), fail: z.boolean().default(false) }),
	async handler(ctx) {
		await ctx.enqueue({ name: createPostJob.name, input: { title: ctx.input.title }, idempotencyKey: `chain-${ctx.runId}` });
		if (ctx.input.fail) throw new Error("parent failed after queueing");
	},
});

testJobs.push(chainJob);
