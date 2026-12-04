import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { EngineError } from "../errors.ts";
import type { TokenUsage } from "./pricing.ts";
import type { ContentBlock, MessageParam, ModelPort, ModelRequest, ModelResponse } from "./port.ts";

const MAX_PAUSE_CONTINUATIONS = 4;

/**
 * Production model port on the Claude API. Uses the beta endpoint for
 * server-side refusal fallbacks (`fallbacks: "default"`), continues
 * `pause_turn` responses from server tools, and maps API errors to engine
 * errors (429, 5xx and connection errors are retryable by the job runner).
 */
export function createAnthropicPort(opts: { apiKey?: string; client?: Anthropic; refusalFallback?: boolean } = {}): ModelPort {
	const client = opts.client ?? new Anthropic(opts.apiKey ? { apiKey: opts.apiKey } : {});
	const fallback = opts.refusalFallback ?? true;

	return {
		async complete(req: ModelRequest): Promise<ModelResponse> {
			const messages: MessageParam[] = [...req.messages];
			const usage: TokenUsage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, webSearches: 0 };
			const content: ContentBlock[] = [];
			let model = req.model;
			for (let i = 0; ; i++) {
				let res: Anthropic.Beta.BetaMessage;
				try {
					res = await client.beta.messages.create({
						model: req.model,
						max_tokens: req.maxTokens,
						system: req.system,
						messages,
						...(req.tools?.length ? { tools: req.tools } : {}),
						output_config: {
							...(req.effort ? { effort: req.effort } : {}),
							...(req.schema ? { format: betaZodOutputFormat(req.schema) } : {}),
						},
						...(fallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
					});
				} catch (err) {
					throw mapError(err);
				}
				model = res.model;
				usage.inputTokens += res.usage.input_tokens;
				usage.outputTokens += res.usage.output_tokens;
				usage.cacheReadTokens += res.usage.cache_read_input_tokens ?? 0;
				usage.cacheWriteTokens += res.usage.cache_creation_input_tokens ?? 0;
				usage.webSearches += res.usage.server_tool_use?.web_search_requests ?? 0;
				content.push(...res.content);
				if (res.stop_reason === "pause_turn" && i < MAX_PAUSE_CONTINUATIONS) {
					messages.push({ role: "assistant", content: res.content });
					continue;
				}
				const text = content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
				const refusalCategory = res.stop_reason === "refusal" ? (res.stop_details?.category ?? null) : null;
				return { model, text, content, stopReason: res.stop_reason, refusalCategory, usage };
			}
		},
	};
}

function mapError(err: unknown): Error {
	if (err instanceof Anthropic.RateLimitError) return new EngineError("model_rate_limited", err.message, { retryable: true, cause: err });
	if (err instanceof Anthropic.APIConnectionError) return new EngineError("model_unavailable", err.message, { retryable: true, cause: err });
	if (err instanceof Anthropic.InternalServerError) return new EngineError("model_unavailable", err.message, { retryable: true, cause: err });
	if (err instanceof Anthropic.APIError) {
		const retryable = typeof err.status === "number" && (err.status === 408 || err.status === 409 || err.status >= 500);
		return new EngineError("model_api_error", `Claude API ${err.status}: ${err.message}`, { retryable, cause: err });
	}
	return err instanceof Error ? err : new Error(String(err));
}
