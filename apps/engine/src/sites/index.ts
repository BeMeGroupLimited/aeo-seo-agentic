/**
 * Sites module: the site registry and profiles, the only place client-specific
 * behaviour is configured. Public interface:
 *   createSitesService({ db, queue }) → { list, get, create, update, pause, resume }
 * Every change writes an audit row and re-syncs the site's job schedulers.
 */
import {
	SiteProfileSchema,
	slugFromDomain,
	themeIssues,
	type SiteProfile,
	type Site,
	type SiteCreateRequest,
	type SiteProfilePatch,
} from "@aeo/contracts";
import type { Database } from "../db/scoped.ts";
import { NotFoundError, ValidationError } from "../errors.ts";
import type { JobQueue } from "../jobs/queue.ts";
import type { JobDefinition } from "../jobs/types.ts";
import { assertSetupComplete, enqueueOnboarding } from "../knowledge/setup.ts";

export const jobs: JobDefinition[] = [];

/**
 * Refuse a theme the site container would reject (WCAG AA contrast, font
 * faces outside the heading/body families), so a bad edit fails in the admin
 * instead of being ignored by the blog.
 */
function assertTheme(profile: SiteProfile) {
	const issues = themeIssues(profile);
	if (issues.length) throw new ValidationError("the theme would not render: fix these first", issues.map((i) => ({ path: i.path.split("."), message: i.message })));
}

export function createSitesService(deps: { db: Database; queue: JobQueue }) {
	const { db, queue } = deps;

	async function get(siteId: string): Promise<Site> {
		const site = await db.sites.find(siteId);
		if (!site) throw new NotFoundError("site");
		return site;
	}

	return {
		list: () => db.sites.list(),
		get,
		async create(req: SiteCreateRequest, actor: string): Promise<Site> {
			const profile = SiteProfileSchema.parse(req.profile);
			assertTheme(profile);
			const site = await db.sites.create({ slug: req.slug ?? slugFromDomain(profile.domain), profile });
			await db.forSite(site.id).audit.write({ action: "site.created", actor, subjectType: "site", subjectId: site.id, detail: { domain: profile.domain } });
			await queue.syncSchedules(site);
			if (req.onboard) await enqueueOnboarding(queue, site, `onboard-${site.id}`);
			return site;
		},
		async update(siteId: string, patch: SiteProfilePatch, actor: string): Promise<Site> {
			const current = await get(siteId);
			const profile = SiteProfileSchema.parse({ ...current.profile, ...patch });
			if (patch.theme) assertTheme(profile);
			const scope = db.forSite(siteId);
			const site = await scope.site.updateProfile(profile);
			await scope.audit.write({ action: "site.updated", actor, subjectType: "site", subjectId: siteId, detail: { fields: Object.keys(patch) } });
			await queue.syncSchedules(site);
			return site;
		},
		async setPaused(siteId: string, paused: boolean, actor: string): Promise<Site> {
			const current = await get(siteId);
			// Story 6: a site with a repository stays paused until its code has been read once.
			if (!paused) await assertSetupComplete(db, current);
			const scope = db.forSite(siteId);
			const site = await scope.site.updateProfile({ ...current.profile, paused });
			await scope.audit.write({ action: paused ? "site.paused" : "site.resumed", actor, subjectType: "site", subjectId: siteId });
			await queue.syncSchedules(site);
			return site;
		},
	};
}
export type SitesService = ReturnType<typeof createSitesService>;
