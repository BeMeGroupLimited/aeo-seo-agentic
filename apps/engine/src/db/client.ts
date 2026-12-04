import { drizzle } from "drizzle-orm/node-postgres";
import type pg from "pg";

/** Private to src/db (enforced by test/isolation.test.ts). No relational query API, so every query names its table. */
export function createDrizzle(pool: pg.Pool) {
	return drizzle(pool);
}

export type Drizzle = ReturnType<typeof createDrizzle>;
/** A drizzle handle or an open transaction on it. */
export type Executor = Drizzle | Parameters<Parameters<Drizzle["transaction"]>[0]>[0];
