import { defineConfig } from "drizzle-kit";

// Only used by `pnpm --filter engine db:generate` to write SQL migrations into
// ./drizzle; the engine applies them on start (src/db/migrate.ts).
export default defineConfig({
	dialect: "postgresql",
	schema: "./src/db/schema.ts",
	out: "./drizzle",
});
