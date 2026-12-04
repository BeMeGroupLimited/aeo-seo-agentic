// The production EmDash site template. One build serves every site; nothing
// site-specific is baked in:
// - base is the site path (/blog), the same for every site (the site profile's
//   `path` must match it, checked at start);
// - the database connection comes from PG* env vars at runtime (node-postgres
//   reads PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE when no field is given);
// - the public origin comes from EMDASH_SITE_URL at runtime;
// - the look comes from the site profile (SITE_PROFILE_JSON, optional
//   SITE_PROFILE_URL) at runtime. See THEME.md.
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
	// One small stylesheet as a cacheable file under /blog/_astro/.
	build: { inlineStylesheets: "never" },
	integrations: [react(), emdash({ database: postgres({}) })],
	devToolbar: { enabled: false },
});
