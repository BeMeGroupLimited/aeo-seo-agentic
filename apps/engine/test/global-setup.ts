import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import type { TestProject } from "vitest/node";
import { runMigrations } from "../src/db/migrate.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const composeFile = path.resolve(here, "../../../infra/dev/compose.test.yaml");
const ADMIN_URL = process.env.TEST_PG_ADMIN_URL ?? "postgres://postgres:test@127.0.0.1:18110/postgres";
const REDIS_URL = process.env.TEST_REDIS_URL ?? "redis://127.0.0.1:18111";
// TEST_DB_NAME lets parallel worktrees share the aeo-test server without clobbering each other.
const DB_NAME = process.env.TEST_DB_NAME ?? "aeo_test";
if (!/^[a-z_][a-z0-9_]*$/.test(DB_NAME)) throw new Error(`invalid TEST_DB_NAME: ${DB_NAME}`);

async function canConnect(url: string): Promise<boolean> {
	const c = new pg.Client({ connectionString: url, connectionTimeoutMillis: 2000 });
	try {
		await c.connect();
		await c.end();
		return true;
	} catch {
		return false;
	}
}

/** Starts the aeo-test compose project when needed, then recreates and migrates the test database. */
export default async function setup(project: TestProject) {
	if (!(await canConnect(ADMIN_URL))) {
		console.log("[test] starting podman compose project aeo-test ...");
		execFileSync("podman", ["compose", "-p", "aeo-test", "-f", composeFile, "up", "-d", "--wait"], { stdio: "inherit" });
		const deadline = Date.now() + 60_000;
		while (!(await canConnect(ADMIN_URL))) {
			if (Date.now() > deadline) throw new Error(`test Postgres not reachable at ${ADMIN_URL}`);
			await new Promise((r) => setTimeout(r, 1000));
		}
	}
	const admin = new pg.Client({ connectionString: ADMIN_URL });
	await admin.connect();
	await admin.query(`drop database if exists ${DB_NAME} with (force)`);
	await admin.query(`create database ${DB_NAME}`);
	await admin.end();

	const url = new URL(ADMIN_URL);
	url.pathname = `/${DB_NAME}`;
	const pool = new pg.Pool({ connectionString: url.toString(), max: 1 });
	await runMigrations(pool);
	await pool.end();

	project.provide("databaseUrl", url.toString());
	project.provide("redisUrl", REDIS_URL);
}

declare module "vitest" {
	export interface ProvidedContext {
		databaseUrl: string;
		redisUrl: string;
	}
}
