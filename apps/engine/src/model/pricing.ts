/**
 * USD per million tokens (Anthropic first-party rates, 2026-11) and per web
 * search. Cache writes are priced at the 5-minute TTL rate (1.25x input).
 */
export interface ModelPrice {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
}

export const MODEL_PRICES: Readonly<Record<string, ModelPrice>> = {
	"claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
	"claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
	"claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
	"claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
	"claude-fable-5-2": { input: 8, output: 40, cacheRead: 0.2, cacheWrite: 10 },
};

/** $10 per 1,000 web searches. */
export const WEB_SEARCH_USD = 0.01;

export interface TokenUsage {
	inputTokens: number;
	outputTokens: number;
	cacheReadTokens: number;
	cacheWriteTokens: number;
	webSearches: number;
}

export function costMicros(model: string, u: TokenUsage): number {
	const p = MODEL_PRICES[model];
	if (!p) throw new Error(`no price for model ${model}; add it to MODEL_PRICES`);
	const usd =
		(u.inputTokens * p.input + u.outputTokens * p.output + u.cacheReadTokens * p.cacheRead + u.cacheWriteTokens * p.cacheWrite) / 1_000_000 +
		u.webSearches * WEB_SEARCH_USD;
	return Math.round(usd * 1_000_000);
}
