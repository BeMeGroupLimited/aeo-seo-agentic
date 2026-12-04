// One build serves every site. Nothing site-specific is baked in:
// - base is the site profile path (/blog), the same for every site in M0;
// - the database connection comes from PG* env vars at runtime (node-postgres
//   reads PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE when no field is given);
// - the public origin comes from EMDASH_SITE_URL at runtime.
import node from "@astrojs/node";
import react from "@astrojs/react";
import { defineConfig } from "astro/config";
import emdash from "emdash/astro";
import { postgres } from "emdash/db";

export default defineConfig({
	output: "server",
	base: "/blog",
	trailingSlash: "ignore",
	adapter: node({ mode: "standalone" }),
	// Emit CSS as files so the spike proves /blog/_astro/* assets load through the rewrite.
	build: { inlineStylesheets: "never" },
	integrations: [react(), emdash({ database: postgres({}) })],
	devToolbar: { enabled: false },
});
