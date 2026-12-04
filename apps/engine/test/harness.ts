/**
 * createTestEngine(): the engine with real Postgres and fake ports (scripted
 * model, manual clock, in-memory store, inline queue). See TESTING.md.
 */
import { SiteProfileSchema, type Site, type SiteProfileInput } from "@aeo/contracts";
import { randomUUID } from "node:crypto";
import { generate } from "otplib";
import { inject } from "vitest";
import { createManualClock } from "../src/clock.ts";
import { createPool } from "../src/db/pool.ts";
import { createDatabase } from "../src/db/scoped.ts";
import { createEngine, type EngineOptions } from "../src/engine.ts";
import { createInlineQueue } from "../src/jobs/queue.ts";
import type { JobDefinition } from "../src/jobs/types.ts";
import { DEFAULT_MODEL } from "../src/model/router.ts";
import { createScriptedModel } from "../src/model/scripted.ts";
import { moduleJobs } from "../src/modules.ts";
import { createEnvelope, generateMasterKey, parseKeyring, type Keyring } from "../src/secrets/envelope.ts";
import { createMemoryStore } from "../src/stores/memory.ts";

export interface TestEngineOptions {
	/** Extra jobs (test-only jobs or a module's jobs under test). */
	jobs?: JobDefinition[];
	/** Also register every module's real jobs (default true). */
	moduleJobs?: boolean;
	/** Clock start (default 2026-12-01T00:00:00Z). */
	now?: string;
	devLogin?: boolean;
	keyring?: Keyring;
	modelConfig?: EngineOptions["modelConfig"];
	auth?: EngineOptions["auth"];
	/** ENGINE_INTERNAL_KEY for /internal/* routes (off when unset). */
	internalKey?: string;
}

export async function createTestEngine(opts: TestEngineOptions = {}) {
	const pool = createPool(inject("databaseUrl"), 4);
	const db = createDatabase(pool);
	const clock = createManualClock(opts.now);
	const model = createScriptedModel();
	const store = createMemoryStore({ clock });
	const keyring = opts.keyring ?? parseKeyring(JSON.stringify({ 1: generateMasterKey() }));
	const envelope = createEnvelope(keyring);
	const engine = createEngine({
		db,
		clock,
		envelope,
		modelPort: model.port,
		modelConfig: opts.modelConfig ?? { defaultModel: DEFAULT_MODEL, agents: {} },
		storeResolver: () => store,
		jobs: [...(opts.moduleJobs === false ? [] : moduleJobs), ...(opts.jobs ?? [])],
		createQueue: ({ run }) => createInlineQueue(run),
		devLogin: opts.devLogin ?? false,
		auth: opts.auth,
		internalKey: opts.internalKey ?? null,
	});

	/** Create a site with a unique domain; profile fields override the defaults. */
	async function createSite(profile: Partial<SiteProfileInput> = {}): Promise<Site> {
		const tag = randomUUID().slice(0, 8);
		return engine.sites.create({ profile: SiteProfileSchema.parse({ name: `Site ${tag}`, domain: `site-${tag}.example.com`, ...profile }) }, "system");
	}

	/** Create an operator and log in; returns the Cookie header value. */
	async function login(email = `op-${randomUUID().slice(0, 8)}@kdi.test`): Promise<{ cookie: string; email: string }> {
		const { secret } = await engine.auth.createOperator(email);
		clock.advance(30_000); // a fresh TOTP step, so codes never collide with an earlier login
		const code = await generate({ secret, epoch: Math.floor(clock.now().getTime() / 1000) });
		const res = await request("/api/auth/login", { method: "POST", body: { email, code } });
		if (res.status !== 200) throw new Error(`login failed: ${res.status} ${await res.text()}`);
		const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
		return { cookie, email };
	}

	/** Call the HTTP API in-process. `body` is sent as JSON. */
	function request(path: string, init: { method?: string; body?: unknown; cookie?: string; headers?: Record<string, string>; https?: boolean } = {}) {
		const headers: Record<string, string> = { ...init.headers };
		if (init.cookie) headers.cookie = init.cookie;
		if (init.body !== undefined && !headers["content-type"]) headers["content-type"] = "application/json";
		return engine.app.request(`${init.https ? "https" : "http"}://engine.test${path}`, {
			method: init.method ?? "GET",
			headers,
			body: init.body === undefined ? undefined : typeof init.body === "string" ? init.body : JSON.stringify(init.body),
		});
	}

	return {
		engine,
		db,
		clock,
		model,
		store,
		envelope,
		runJob: engine.runJob,
		createSite,
		login,
		request,
		close: () => engine.close(),
	};
}
export type TestEngine = Awaited<ReturnType<typeof createTestEngine>>;
