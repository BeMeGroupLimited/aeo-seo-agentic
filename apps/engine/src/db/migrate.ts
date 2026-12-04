import path from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type pg from "pg";

const migrationsFolder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../drizzle");

/**
 * Apply committed SQL migrations. Safe to run on every start: an advisory
 * lock serialises concurrent starters (api and worker), and the migration runs
 * on the same connection that holds the lock.
 */
export async function runMigrations(pool: pg.Pool): Promise<void> {
	const client = await pool.connect();
	try {
		await client.query("select pg_advisory_lock(7310001)");
		await migrate(drizzle(client), { migrationsFolder });
	} finally {
		await client.query("select pg_advisory_unlock(7310001)").catch(() => {});
		client.release();
	}
}
