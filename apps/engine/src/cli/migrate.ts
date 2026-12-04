import { createPool } from "../db/pool.ts";
import { runMigrations } from "../db/migrate.ts";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("set DATABASE_URL");
const pool = createPool(url, 1);
await runMigrations(pool);
await pool.end();
console.log("migrations applied");
