import { z } from "zod";
import { DEFAULT_MODEL } from "./model/router.ts";

const jsonRecord = z
	.string()
	.default("{}")
	.transform((s, ctx) => {
		try {
			return z.record(z.string(), z.string()).parse(JSON.parse(s));
		} catch {
			ctx.addIssue({ code: "custom", message: "must be a JSON object of strings" });
			return z.NEVER;
		}
	});

/** Environment configuration. Secrets (master keys, API keys) come only from env, never from files in the repo. */
export const ConfigSchema = z.object({
	NODE_ENV: z.string().default("development"),
	DATABASE_URL: z.string().min(1),
	REDIS_URL: z.string().default("redis://127.0.0.1:18102"),
	ENGINE_MASTER_KEYS: z.string().min(1, "set ENGINE_MASTER_KEYS (run `pnpm --filter engine keys:generate`)"),
	ENGINE_MASTER_KEY_CURRENT: z.coerce.number().int().positive().optional(),
	API_HOST: z.string().default("127.0.0.1"),
	API_PORT: z.coerce.number().int().default(18100),
	ADMIN_DEV_LOGIN: z.string().optional(),
	COOKIE_SECURE: z.enum(["auto", "true", "false"]).default("auto"),
	TRUST_PROXY: z.enum(["0", "1"]).default("0"),
	SESSION_TTL_HOURS: z.coerce.number().positive().default(12),
	ANTHROPIC_API_KEY: z.string().optional(),
	MODEL_DEFAULT: z.string().default(DEFAULT_MODEL),
	/** Per-agent model overrides, e.g. {"reviewer":"claude-opus-5-5"}. */
	MODEL_AGENTS: jsonRecord,
	WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(2),
	MIGRATE_ON_START: z.enum(["0", "1"]).default("1"),
	/** Signs per-site tokens for /internal/* (site containers fetch their live profile). Unset: /internal/* is off. */
	ENGINE_INTERNAL_KEY: z.string().min(32, "ENGINE_INTERNAL_KEY needs at least 32 characters").optional(),
	/**
	 * `anthropic` (default) or `fixture`: a deterministic stand-in that writes
	 * from the prompt's own evidence, for end-to-end tests of a running stack
	 * only. Refused when NODE_ENV=production.
	 */
	MODEL_PORT: z.enum(["anthropic", "fixture"]).default("anthropic"),
}).refine((c) => !(c.MODEL_PORT === "fixture" && c.NODE_ENV === "production"), { path: ["MODEL_PORT"], message: "the fixture model is for tests only and is refused when NODE_ENV=production" });
export type Config = z.infer<typeof ConfigSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
	const parsed = ConfigSchema.safeParse(env);
	if (!parsed.success) {
		const lines = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
		throw new Error(`invalid configuration:\n${lines}`);
	}
	return parsed.data;
}
