import type Anthropic from "@anthropic-ai/sdk";
import type { z } from "zod";
import type { TokenUsage } from "./pricing.ts";

export type MessageParam = Anthropic.Beta.BetaMessageParam;
/** Client tools and server tools (e.g. `{ type: "web_search_20260209", name: "web_search", max_uses: 5 }`). */
export type ToolDefinition = Anthropic.Beta.BetaToolUnion;
export type ContentBlock = Anthropic.Beta.BetaContentBlock;
export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

/** What the router asks a model provider for. Adapters: Anthropic (prod), scripted (tests). */
export interface ModelRequest {
	model: string;
	agent: string;
	siteId: string;
	system: string;
	messages: MessageParam[];
	tools?: ToolDefinition[];
	maxTokens: number;
	/** When set, the provider is asked for JSON matching this schema (structured outputs). */
	schema?: z.ZodType;
	effort?: Effort;
}

export interface ModelResponse {
	/** The model that actually answered (may differ after a refusal fallback). */
	model: string;
	/** All text blocks joined. */
	text: string;
	content: ContentBlock[];
	stopReason: string | null;
	refusalCategory: string | null;
	usage: TokenUsage;
}

export interface ModelPort {
	complete(req: ModelRequest): Promise<ModelResponse>;
}
