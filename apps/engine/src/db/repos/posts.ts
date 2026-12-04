import { AUDITED_TRANSITIONS, canTransition, type Post, type PostState } from "@aeo/contracts";
import { and, desc, eq, gte, inArray, ne, sql } from "drizzle-orm";
import { EngineError, IllegalTransitionError, NotFoundError } from "../../errors.ts";
import type { Executor } from "../client.ts";
import { auditLog, posts } from "../schema.ts";
import { iso, isoOrNull } from "./common.ts";

type PostRow = typeof posts.$inferSelect;

export interface PostRecord extends Post {
	/** Brief and draft as stored (structured blocks). */
	content: Record<string, unknown>;
}

function toPost(row: PostRow): PostRecord {
	return {
		id: row.id,
		siteId: row.siteId,
		keywordId: row.keywordId,
		state: row.state as PostState,
		slug: row.slug,
		title: row.title,
		storeId: row.storeId,
		url: row.url,
		publishedAt: isoOrNull(row.publishedAt),
		createdAt: iso(row.createdAt),
		updatedAt: iso(row.updatedAt),
		content: (row.content ?? {}) as Record<string, unknown>,
	};
}

export interface TransitionOptions {
	/** `operator:<email>`, `job:<name>` or `system`. */
	actor: string;
	/** Required for published, unpublished, merged and noindex (spec: audit with run id). */
	runId?: string | null;
	reason?: string;
	detail?: Record<string, unknown>;
	/** Fields that change together with the state (e.g. the store id and URL on publish). */
	patch?: { slug?: string; title?: string; content?: Record<string, unknown>; storeId?: string | null; url?: string | null; publishedAt?: Date | null };
}

/**
 * Posts are created here and change state only through `transition`, which
 * enforces the state machine from @aeo/contracts and writes the audit row in
 * the same transaction. There is no other way to write `posts.state`.
 */
export function postsRepo(ex: Executor, siteId: string) {
	const mine = (id: string) => and(eq(posts.siteId, siteId), eq(posts.id, id));
	return {
		async create(input: {
			state?: Extract<PostState, "candidate" | "approved">;
			keywordId?: string | null;
			slug?: string | null;
			title?: string | null;
			content?: Record<string, unknown>;
			actor: string;
			runId?: string | null;
		}): Promise<PostRecord> {
			return ex.transaction(async (tx) => {
				const [row] = await tx
					.insert(posts)
					.values({
						siteId,
						state: input.state ?? "candidate",
						keywordId: input.keywordId ?? null,
						slug: input.slug ?? null,
						title: input.title ?? null,
						content: input.content ?? {},
					})
					.returning();
				await tx.insert(auditLog).values({
					siteId,
					action: "post.created",
					actor: input.actor,
					runId: input.runId ?? null,
					subjectType: "post",
					subjectId: row!.id,
					detail: { state: row!.state },
				});
				return toPost(row!);
			});
		},

		async get(id: string): Promise<PostRecord> {
			const [row] = await ex.select().from(posts).where(mine(id));
			if (!row) throw new NotFoundError("post");
			return toPost(row);
		},

		async list(opts: { state?: PostState; states?: readonly PostState[]; limit?: number } = {}): Promise<PostRecord[]> {
			const conds = [eq(posts.siteId, siteId)];
			if (opts.state) conds.push(eq(posts.state, opts.state));
			if (opts.states?.length) conds.push(inArray(posts.state, [...opts.states]));
			const rows = await ex
				.select()
				.from(posts)
				.where(and(...conds))
				.orderBy(desc(posts.createdAt))
				.limit(opts.limit ?? 100);
			return rows.map(toPost);
		},

		/** The post for a keyword (most recent first), if any. */
		async findByKeyword(keywordId: string): Promise<PostRecord | null> {
			const [row] = await ex
				.select()
				.from(posts)
				.where(and(eq(posts.siteId, siteId), eq(posts.keywordId, keywordId)))
				.orderBy(desc(posts.createdAt))
				.limit(1);
			return row ? toPost(row) : null;
		},

		/** Another post of this site that already uses `slug`. */
		async findBySlug(slug: string, opts: { exceptId?: string } = {}): Promise<PostRecord | null> {
			const conds = [eq(posts.siteId, siteId), eq(posts.slug, slug)];
			if (opts.exceptId) conds.push(ne(posts.id, opts.exceptId));
			const [row] = await ex.select().from(posts).where(and(...conds)).limit(1);
			return row ? toPost(row) : null;
		},

		/** Posts whose publishedAt is at or after `since` (any state). */
		async listPublishedSince(since: Date, limit = 500): Promise<PostRecord[]> {
			const rows = await ex
				.select()
				.from(posts)
				.where(and(eq(posts.siteId, siteId), gte(posts.publishedAt, since)))
				.orderBy(desc(posts.publishedAt))
				.limit(limit);
			return rows.map(toPost);
		},

		/**
		 * Claim an unfinished post (candidate, approved or briefed) for one writer run. Atomic: it succeeds
		 * only when no other writer run that is still queued or running holds it, so two writes started
		 * together never brief or draft the same post. Returns the post, or null when another run has it.
		 */
		async claimForWriter(id: string, runId: string): Promise<PostRecord | null> {
			const rows = await ex.execute(sql`
				update posts set content = jsonb_set(content, '{writerRun}', to_jsonb(${runId}::text)), updated_at = now()
				where site_id = ${siteId} and id = ${id} and state in ('candidate', 'approved', 'briefed')
				and (
					content->>'writerRun' is null or content->>'writerRun' = ${runId}
					or not exists (select 1 from runs r where r.site_id = ${siteId} and r.id::text = posts.content->>'writerRun' and r.status in ('queued', 'running'))
				)
				returning id`);
			if (rows.rows.length === 0) return null;
			const [row] = await ex.select().from(posts).where(mine(id));
			return row ? toPost(row) : null;
		},

		/** Edit content without changing state (e.g. an operator fixing a held post). */
		async updateContent(id: string, patch: { slug?: string; title?: string; content?: Record<string, unknown> }): Promise<PostRecord> {
			const [row] = await ex
				.update(posts)
				.set({ ...patch, updatedAt: new Date() })
				.where(mine(id))
				.returning();
			if (!row) throw new NotFoundError("post");
			return toPost(row);
		},

		async transition(id: string, to: PostState, opts: TransitionOptions): Promise<PostRecord> {
			if (AUDITED_TRANSITIONS.includes(to) && !opts.runId) {
				throw new EngineError("run_id_required", `moving a post to ${to} needs the run id for the audit log`);
			}
			return ex.transaction(async (tx) => {
				const [current] = await tx.select().from(posts).where(mine(id)).for("update");
				if (!current) throw new NotFoundError("post");
				const from = current.state as PostState;
				if (!canTransition(from, to)) throw new IllegalTransitionError(from, to);
				const [row] = await tx
					.update(posts)
					.set({ ...opts.patch, state: to, updatedAt: new Date() })
					.where(mine(id))
					.returning();
				await tx.insert(auditLog).values({
					siteId,
					action: `post.${to}`,
					actor: opts.actor,
					runId: opts.runId ?? null,
					subjectType: "post",
					subjectId: id,
					detail: { from, to, ...(opts.reason ? { reason: opts.reason } : {}), ...opts.detail },
				});
				return toPost(row!);
			});
		},
	};
}
