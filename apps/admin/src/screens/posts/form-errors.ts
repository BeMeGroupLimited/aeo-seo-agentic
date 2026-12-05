import type { z } from "zod";
import { sentence } from "@/lib/words";

export type FieldErrors = Record<string, string>;

/** Zod issues → one message per dotted path ("draft.sections.0.heading"). */
export function errorsFrom<S extends z.ZodType>(schema: S, value: unknown): FieldErrors {
	const r = schema.safeParse(value);
	if (r.success) return {};
	const out: FieldErrors = {};
	for (const i of r.error.issues) {
		const key = i.path.map(String).join(".");
		if (!out[key]) out[key] = sentence(i.message);
	}
	return out;
}
