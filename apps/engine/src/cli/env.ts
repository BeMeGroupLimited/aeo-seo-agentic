import { createPool } from "../db/pool.ts";
import { runMigrations } from "../db/migrate.ts";
import { createDatabase } from "../db/scoped.ts";
import { createEnvelope, parseKeyring } from "../secrets/envelope.ts";

/** Database and envelope for CLI commands, from the same env vars as the engine. */
export async function cliContext() {
	const url = process.env.DATABASE_URL;
	const keys = process.env.ENGINE_MASTER_KEYS;
	if (!url || !keys) throw new Error("set DATABASE_URL and ENGINE_MASTER_KEYS (see infra/dev/README.md)");
	const pool = createPool(url, 2);
	await runMigrations(pool);
	const current = process.env.ENGINE_MASTER_KEY_CURRENT ? Number(process.env.ENGINE_MASTER_KEY_CURRENT) : undefined;
	return { db: createDatabase(pool), envelope: createEnvelope(parseKeyring(keys, current)) };
}
