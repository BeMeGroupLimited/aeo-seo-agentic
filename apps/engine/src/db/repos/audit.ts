import type { AuditEntry } from "@aeo/contracts";
import { and, desc, eq, gte, lt } from "drizzle-orm";
import type { Executor } from "../client.ts";
import { alerts, auditLog } from "../schema.ts";
import { iso } from "./common.ts";

export interface AuditInput {
	action: string;
	actor: string;
	runId?: string | null;
	subjectType?: string | null;
	subjectId?: string | null;
	detail?: Record<string, unknown>;
}

export function auditRepo(ex: Executor, siteId: string) {
	return {
		async write(e: AuditInput): Promise<void> {
			await ex.insert(auditLog).values({
				siteId,
				action: e.action,
				actor: e.actor,
				runId: e.runId ?? null,
				subjectType: e.subjectType ?? null,
				subjectId: e.subjectId ?? null,
				detail: e.detail ?? {},
			});
		},
		async list(opts: { limit?: number; before?: Date; action?: string } = {}): Promise<AuditEntry[]> {
			const conds = [eq(auditLog.siteId, siteId)];
			if (opts.before) conds.push(lt(auditLog.createdAt, opts.before));
			if (opts.action) conds.push(eq(auditLog.action, opts.action));
			const rows = await ex
				.select()
				.from(auditLog)
				.where(and(...conds))
				.orderBy(desc(auditLog.createdAt))
				.limit(opts.limit ?? 50);
			return rows.map((r) => ({
				id: r.id,
				siteId: r.siteId,
				action: r.action,
				actor: r.actor,
				runId: r.runId,
				subjectType: r.subjectType,
				subjectId: r.subjectId,
				detail: r.detail,
				createdAt: iso(r.createdAt),
			}));
		},
	};
}

export interface Alert {
	id: string;
	kind: string;
	message: string;
	runId: string | null;
	createdAt: string;
}

export function alertsRepo(ex: Executor, siteId: string) {
	return {
		async write(a: { kind: string; message: string; runId?: string | null }): Promise<void> {
			await ex.insert(alerts).values({ siteId, kind: a.kind, message: a.message, runId: a.runId ?? null });
		},
		async list(opts: { since?: Date; kind?: string; limit?: number } = {}): Promise<Alert[]> {
			const conds = [eq(alerts.siteId, siteId)];
			if (opts.since) conds.push(gte(alerts.createdAt, opts.since));
			if (opts.kind) conds.push(eq(alerts.kind, opts.kind));
			const rows = await ex
				.select()
				.from(alerts)
				.where(and(...conds))
				.orderBy(desc(alerts.createdAt))
				.limit(opts.limit ?? 50);
			return rows.map((r) => ({ id: r.id, kind: r.kind, message: r.message, runId: r.runId, createdAt: iso(r.createdAt) }));
		},
	};
}
