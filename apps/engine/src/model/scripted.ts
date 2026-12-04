import type { ModelPort, ModelRequest, ModelResponse } from "./port.ts";
import type { TokenUsage } from "./pricing.ts";

/**
 * Deterministic model port for tests. Replies are keyed by agent and an
 * optional match on the request (substring of the first user message, or a
 * predicate). Replies in a list are used in order; the last one repeats.
 *
 *   model.script("writer", { title: "..." })                 // JSON reply
 *   model.script("writer", ["not json", { title: "..." }])   // invalid, then valid
 *   model.script({ agent: "researcher", when: "pricing" }, (req) => ({ ... }))
 */
export type ScriptedReply =
	| string
	| Record<string, unknown>
	| unknown[]
	| { reply: { text?: string; json?: unknown; stopReason?: string; refusalCategory?: string | null; usage?: Partial<TokenUsage>; model?: string } };
type ReplyFn = (req: ModelRequest) => ScriptedReply;

export const DEFAULT_SCRIPTED_USAGE: TokenUsage = { inputTokens: 1000, outputTokens: 500, cacheReadTokens: 0, cacheWriteTokens: 0, webSearches: 0 };

interface Entry {
	agent: string;
	when?: string | ((req: ModelRequest) => boolean);
	replies: (ScriptedReply | ReplyFn)[];
	used: number;
}

/** The request's input: the first user message (a schema retry appends feedback after it). */
function inputText(req: ModelRequest): string {
	const first = req.messages.find((m) => m.role === "user");
	if (!first) return "";
	return typeof first.content === "string" ? first.content : JSON.stringify(first.content);
}

export function createScriptedModel() {
	const entries: Entry[] = [];
	const calls: ModelRequest[] = [];

	const port: ModelPort = {
		async complete(req) {
			calls.push(req);
			const entry = [...entries].reverse().find((e) => {
				if (e.agent !== req.agent) return false;
				if (e.when === undefined) return true;
				return typeof e.when === "string" ? inputText(req).includes(e.when) : e.when(req);
			});
			if (!entry) throw new Error(`scripted model: no reply scripted for agent "${req.agent}"`);
			const next = entry.replies[Math.min(entry.used, entry.replies.length - 1)]!;
			entry.used++;
			const reply = typeof next === "function" ? next(req) : next;
			return toResponse(req, reply);
		},
	};

	return {
		port,
		/** Requests seen, for debugging failing tests (assert on outcomes, not on these). */
		calls,
		script(key: string | { agent: string; when?: string | ((req: ModelRequest) => boolean) }, replies: ScriptedReply | ReplyFn | (ScriptedReply | ReplyFn)[]) {
			const k = typeof key === "string" ? { agent: key } : key;
			// A top-level array is a list of replies; wrap a JSON array reply as { reply: { json: [...] } }.
			const list = Array.isArray(replies) ? (replies as (ScriptedReply | ReplyFn)[]) : [replies];
			entries.push({ ...k, replies: list, used: 0 });
			return this;
		},
		reset() {
			entries.length = 0;
			calls.length = 0;
		},
	};
}
export type ScriptedModel = ReturnType<typeof createScriptedModel>;

function toResponse(req: ModelRequest, reply: ScriptedReply): ModelResponse {
	const r =
		typeof reply === "string"
			? { text: reply }
			: "reply" in reply && typeof reply.reply === "object" && reply.reply !== null && !Array.isArray(reply)
				? (reply as { reply: Record<string, unknown> }).reply
				: { json: reply };
	const text = typeof r.text === "string" ? r.text : JSON.stringify(r.json);
	return {
		model: typeof r.model === "string" ? r.model : req.model,
		text,
		content: [{ type: "text", text, citations: null } as ModelResponse["content"][number]],
		stopReason: typeof r.stopReason === "string" ? r.stopReason : "end_turn",
		refusalCategory: (r.refusalCategory as string | null | undefined) ?? null,
		usage: { ...DEFAULT_SCRIPTED_USAGE, ...(r.usage as Partial<TokenUsage> | undefined) },
	};
}
