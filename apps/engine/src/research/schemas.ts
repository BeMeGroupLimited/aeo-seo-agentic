import { KEYWORD_INTENTS, KEYWORD_TEMPLATES, SOURCE_KINDS } from "@aeo/contracts";
import { z } from "zod";

/**
 * What the model returns. Deliberately loose (no length or format rules the
 * structured-output API cannot express); `index.ts` validates each item
 * strictly and drops the bad ones instead of failing the run.
 */
export const DiscoveryOutputSchema = z.object({
	questions: z.array(
		z.object({
			question: z.string(),
			intent: z.enum(KEYWORD_INTENTS),
			template: z.enum(KEYWORD_TEMPLATES),
			/** 0-1: how well the question fits the product and audience. */
			fit: z.number(),
			sources: z.array(z.object({ url: z.string(), title: z.string(), kind: z.enum(SOURCE_KINDS) })),
		}),
	),
});
export type DiscoveryOutput = z.infer<typeof DiscoveryOutputSchema>;

export const GapOutputSchema = z.object({
	assessments: z.array(
		z.object({
			/** The number the question had in the request. */
			id: z.number(),
			note: z.string(),
			results: z.array(z.object({ url: z.string(), strongAnswer: z.boolean(), exact: z.boolean(), competitor: z.boolean(), asking: z.boolean() })),
		}),
	),
});
export type GapOutput = z.infer<typeof GapOutputSchema>;
