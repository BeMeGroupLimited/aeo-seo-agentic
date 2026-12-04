import { z } from "zod";
import { startOfMonthInZone, type Clock } from "../clock.ts";
import type { Database } from "../db/scoped.ts";
import { BudgetExceededError, ModelOutputInvalidError, ModelRefusalError, SecretInPromptError } from "../errors.ts";
import type { ContentBlock, Effort, MessageParam, ModelPort, ToolDefinition } from "./port.ts";
import { costMicros, MODEL_PRICES, type TokenUsage } from "./pricing.ts";
import { findSecret } from "./untrusted.ts";

export const DEFAULT_MODEL = "claude-sonnet-5-5";

export interface ModelRouterConfig {
	/** Model for every agent unless overridden. */
	defaultModel: string;
	/** Per-agent overrides, e.g. `{ reviewer: "claude-opus-5-5" }`. */
	agents: Record<string, string>;
	/** Per-agent effort; omitted means the model's default. */
	effort?: Record<string, Effort>;
	defaultMaxTokens?: number;
}

export interface ModelCall<S extends z.ZodType | undefined> {
	siteId: string;
	/** The run the cost is recorded on. */
	runId: string;
	/** Agent name (researcher, briefer, writer, reviewer, ...); selects model and script. */
	agent: string;
	system: string;
	messages: MessageParam[];
	/** Output schema. The output is validated; one retry on invalid output, then ModelOutputInvalidError. */
	schema?: S;
	tools?: ToolDefinition[];
	maxTokens?: number;
	/**
	 * Constrain decoding to the schema (structured outputs; default true).
	 * Set false for schemas too large for the API's grammar compiler (the
	 * writer's draft with every block type): the JSON Schema then goes into the
	 * system prompt and the reply is validated and retried the same way.
	 */
	constrained?: boolean;
}

export interface ModelResult<T> {
	/** Parsed, schema-valid output (undefined when no schema was given). */
	output: T;
	text: string;
	content: ContentBlock[];
	model: string;
	/** Usage and cost summed over attempts. */
	usage: TokenUsage;
	costUsd: number;
	attempts: number;
}

type Output<S> = S extends z.ZodType ? z.infer<S> : undefined;

function parseJson(text: string): unknown {
	const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
	return JSON.parse(trimmed);
}

/**
 * The single entry point for model calls. Before every call it checks the
 * site's budget (month to date in the site's time zone) and refuses with
 * BudgetExceededError plus an alert when the budget is reached. It blocks
 * prompts that contain credential-like text, records tokens and cost on the
 * run, and validates output against the schema with one retry.
 */
export function createModelRouter(deps: { db: Database; port: ModelPort; clock: Clock; config: ModelRouterConfig }) {
	const { db, port, clock, config } = deps;
	for (const m of [config.defaultModel, ...Object.values(config.agents)]) {
		if (!MODEL_PRICES[m]) throw new Error(`model ${m} has no price in MODEL_PRICES; refusing to run without cost tracking`);
	}

	function modelFor(agent: string): string {
		return config.agents[agent] ?? config.defaultModel;
	}

	async function guardBudget(siteId: string, runId: string, agent: string): Promise<void> {
		const scope = db.forSite(siteId);
		const site = await scope.site.get();
		const { start, month } = startOfMonthInZone(clock.now(), site.profile.timeZone);
		const { totalMicros } = await scope.runs.spendSince(start);
		const budgetMicros = Math.round(site.profile.monthlyBudgetUsd * 1_000_000);
		if (totalMicros >= budgetMicros) {
			const err = new BudgetExceededError(totalMicros / 1_000_000, site.profile.monthlyBudgetUsd);
			await scope.alerts.write({ kind: "budget_reached", message: `${month}: ${err.message}; model calls stopped`, runId });
			await scope.audit.write({ action: "budget.refused", actor: "system", runId, detail: { agent, month, spentUsd: totalMicros / 1_000_000, budgetUsd: site.profile.monthlyBudgetUsd } });
			throw err;
		}
	}

	async function call<S extends z.ZodType | undefined = undefined>(req: ModelCall<S>): Promise<ModelResult<Output<S>>> {
		const leaked = findSecret(req.system) ?? findSecret(JSON.stringify(req.messages));
		if (leaked) throw new SecretInPromptError(leaked);

		const model = modelFor(req.agent);
		const total: TokenUsage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, webSearches: 0 };
		let totalMicros = 0;
		let messages = req.messages;
		const system =
			req.schema && req.constrained === false
				? `${req.system}\n\nReply with one JSON object only (no prose, no code fences) that matches this JSON Schema:\n${JSON.stringify(z.toJSONSchema(req.schema, { io: "input", unrepresentable: "any" }))}`
				: req.system;
		let lastIssues: unknown = null;

		for (let attempt = 1; attempt <= 2; attempt++) {
			await guardBudget(req.siteId, req.runId, req.agent);
			const res = await port.complete({
				model,
				agent: req.agent,
				siteId: req.siteId,
				system,
				messages,
				tools: req.tools,
				maxTokens: req.maxTokens ?? config.defaultMaxTokens ?? 16_000,
				schema: req.constrained === false ? undefined : req.schema,
				effort: config.effort?.[req.agent],
			});
			const priced = MODEL_PRICES[res.model] ? res.model : model;
			const micros = costMicros(priced, res.usage);
			await db.forSite(req.siteId).runs.addUsage(req.runId, { ...res.usage, costMicros: micros });
			totalMicros += micros;
			for (const k of Object.keys(total) as (keyof TokenUsage)[]) total[k] += res.usage[k];

			if (res.stopReason === "refusal") throw new ModelRefusalError(req.agent, res.refusalCategory);

			const done = (output: unknown): ModelResult<Output<S>> => ({
				output: output as Output<S>,
				text: res.text,
				content: res.content,
				model: res.model,
				usage: total,
				costUsd: totalMicros / 1_000_000,
				attempts: attempt,
			});

			if (!req.schema) return done(undefined);

			let issues: unknown;
			if (res.stopReason === "max_tokens") {
				issues = "output was cut off at max_tokens";
			} else {
				try {
					const parsed = req.schema.safeParse(parseJson(res.text));
					if (parsed.success) return done(parsed.data);
					issues = parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
				} catch (e) {
					issues = `output is not valid JSON: ${(e as Error).message}`;
				}
			}
			lastIssues = issues;
			messages = [
				...req.messages,
				{ role: "assistant", content: res.text || "(no text)" },
				{
					role: "user",
					content: `Your previous reply did not match the required output schema. Problems: ${JSON.stringify(issues).slice(0, 4000)}. Reply again with only output that matches the schema.`,
				},
			];
		}
		throw new ModelOutputInvalidError(req.agent, lastIssues);
	}

	return { call, modelFor };
}
export type ModelRouter = ReturnType<typeof createModelRouter>;
