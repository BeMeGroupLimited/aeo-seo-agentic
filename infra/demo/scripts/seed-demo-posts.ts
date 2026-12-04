// Publish the demo's sample posts through each site's REST API with an Author
// token, the way the engine's ContentStore adapter will. Idempotent: posts are
// matched by slug and updated in place. Run after `pnpm demo:up`:
//   pnpm demo:seed
// Runs with Node's type stripping (Node 22.18+; pnpm pins 22.23.5).
import { bootstrapAuthor, DEMO_SITES, readDemoEnv, upsertPublished, type DemoSiteKey } from "./demo-sites.ts";
import { BEME_POSTS, SITE_B_POSTS, type SamplePost } from "./sample-posts.ts";

export async function seedDemoPosts(log: (line: string) => void = console.log): Promise<Record<DemoSiteKey, string[]>> {
	const env = readDemoEnv();
	const plan: Array<[DemoSiteKey, SamplePost[]]> = [
		["beme", BEME_POSTS],
		["b", SITE_B_POSTS],
	];
	const published = { beme: [], b: [] } as Record<DemoSiteKey, string[]>;
	for (const [key, posts] of plan) {
		const site = DEMO_SITES[key];
		const token = await bootstrapAuthor(site, env);
		for (const post of posts) {
			const data = { ...post.data, last_updated: new Date().toISOString() };
			await upsertPublished(site, token, { slug: post.slug, data });
			published[key].push(post.slug);
			log(`${site.origin}/blog/${post.slug}`);
		}
	}
	return published;
}

if (import.meta.url === `file://${process.argv[1]}`) {
	await seedDemoPosts();
}
