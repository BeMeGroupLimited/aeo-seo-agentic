import { SiteProfileSchema, type Site, type SiteProfile } from "@aeo/contracts";
import { and, desc, eq } from "drizzle-orm";
import { ConflictError, NotFoundError } from "../../errors.ts";
import type { Executor } from "../client.ts";
import { sites } from "../schema.ts";
import { iso } from "./common.ts";

type SiteRow = typeof sites.$inferSelect;

export function toSite(row: SiteRow): Site {
	return {
		id: row.id,
		slug: row.slug,
		profile: SiteProfileSchema.parse(row.profile),
		createdAt: iso(row.createdAt),
		updatedAt: iso(row.updatedAt),
	};
}

function isUniqueViolation(err: unknown): boolean {
	const e = err as { code?: string; cause?: { code?: string } };
	return e?.code === "23505" || e?.cause?.code === "23505";
}

/** The tenant root. Sites are not site-owned rows, so this registry is the one unscoped repository. */
export function siteRegistry(ex: Executor) {
	return {
		async list(): Promise<Site[]> {
			const rows = await ex.select().from(sites).orderBy(desc(sites.createdAt));
			return rows.map(toSite);
		},
		async find(id: string): Promise<Site | null> {
			const [row] = await ex.select().from(sites).where(eq(sites.id, id));
			return row ? toSite(row) : null;
		},
		async findBySlug(slug: string): Promise<Site | null> {
			const [row] = await ex.select().from(sites).where(eq(sites.slug, slug));
			return row ? toSite(row) : null;
		},
		async create(input: { slug: string; profile: SiteProfile }): Promise<Site> {
			try {
				const [row] = await ex
					.insert(sites)
					.values({ slug: input.slug, domain: input.profile.domain, profile: input.profile })
					.returning();
				return toSite(row!);
			} catch (err) {
				if (isUniqueViolation(err)) throw new ConflictError("a site with this slug or domain already exists");
				throw err;
			}
		},
	};
}

/** The scoped view of one site's own row. */
export function siteRepo(ex: Executor, siteId: string) {
	return {
		async get(): Promise<Site> {
			const [row] = await ex.select().from(sites).where(eq(sites.id, siteId));
			if (!row) throw new NotFoundError("site");
			return toSite(row);
		},
		async updateProfile(profile: SiteProfile): Promise<Site> {
			try {
				const [row] = await ex
					.update(sites)
					.set({ profile, domain: profile.domain, updatedAt: new Date() })
					.where(and(eq(sites.id, siteId)))
					.returning();
				if (!row) throw new NotFoundError("site");
				return toSite(row);
			} catch (err) {
				if (isUniqueViolation(err)) throw new ConflictError("another site already uses this domain");
				throw err;
			}
		},
	};
}
