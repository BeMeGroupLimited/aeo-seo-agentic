/**
 * Typed engine errors. `code` is stable and shown to operators (runs.error_code,
 * API error codes). `retryable` tells the job runner whether BullMQ should try
 * the job again.
 */
export class EngineError extends Error {
	readonly code: string;
	readonly httpStatus: number;
	readonly retryable: boolean;
	readonly details: unknown;

	constructor(code: string, message: string, opts: { httpStatus?: number; retryable?: boolean; details?: unknown; cause?: unknown } = {}) {
		super(message, opts.cause === undefined ? undefined : { cause: opts.cause });
		this.name = new.target.name;
		this.code = code;
		this.httpStatus = opts.httpStatus ?? 500;
		this.retryable = opts.retryable ?? false;
		this.details = opts.details;
	}
}

export class NotFoundError extends EngineError {
	constructor(what: string) {
		super("not_found", `${what} not found`, { httpStatus: 404 });
	}
}

export class ConflictError extends EngineError {
	constructor(message: string, details?: unknown) {
		super("conflict", message, { httpStatus: 409, details });
	}
}

export class ValidationError extends EngineError {
	constructor(message: string, details?: unknown) {
		super("bad_request", message, { httpStatus: 400, details });
	}
}

export class IllegalTransitionError extends EngineError {
	readonly from: string;
	readonly to: string;
	constructor(from: string, to: string) {
		super("illegal_transition", `post cannot move from ${from} to ${to}`, { httpStatus: 409, details: { from, to } });
		this.from = from;
		this.to = to;
	}
}

/** The site's month-to-date spend reached its monthly budget; no model call was made. */
export class BudgetExceededError extends EngineError {
	constructor(spentUsd: number, budgetUsd: number) {
		super("budget_exceeded", `monthly budget reached: spent $${spentUsd.toFixed(2)} of $${budgetUsd.toFixed(2)}`, {
			httpStatus: 402,
			details: { spentUsd, budgetUsd },
		});
	}
}

/** The model output failed schema validation twice (first try and one retry). */
export class ModelOutputInvalidError extends EngineError {
	constructor(agent: string, issues: unknown) {
		super("model_output_invalid", `model output for agent "${agent}" failed schema validation after one retry`, { details: issues });
	}
}

export class ModelRefusalError extends EngineError {
	constructor(agent: string, category: string | null) {
		super("model_refusal", `model declined the request for agent "${agent}" (${category ?? "no category"})`, { details: { category } });
	}
}

/** A prompt contained something that looks like a credential; the call was blocked. */
export class SecretInPromptError extends EngineError {
	constructor(pattern: string) {
		super("secret_in_prompt", `prompt blocked: it contains text that looks like a secret (${pattern})`);
	}
}

export class NotImplementedError extends EngineError {
	constructor(what: string) {
		super("not_implemented", `${what} is not implemented yet`, { httpStatus: 501 });
	}
}

export class StoreError extends EngineError {
	constructor(code: "store_not_found" | "store_forbidden" | "store_unavailable", message: string, retryable = false) {
		super(code, message, { httpStatus: code === "store_not_found" ? 404 : 502, retryable });
	}
}
