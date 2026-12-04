import pg from "pg";

/** A Postgres connection pool. Pass it to createDatabase(); never query it directly outside src/db. */
export function createPool(databaseUrl: string, max = 10): pg.Pool {
	return new pg.Pool({ connectionString: databaseUrl, max, idleTimeoutMillis: 30_000 });
}
