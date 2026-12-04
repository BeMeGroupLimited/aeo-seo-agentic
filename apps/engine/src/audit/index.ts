/**
 * Audit module. Every publish, unpublish, merge and noindex is written with its
 * run id by the posts repository's `transition` (one place). Other auditable
 * actions use the site-scoped repository:
 *   ctx.db.audit.write({ action, actor, runId?, subjectType?, subjectId?, detail? })
 *   ctx.db.audit.list({ limit?, before?, action? })
 * Actions in use: site.created, site.updated, site.paused, site.resumed,
 * post.<state>, post.created, job.run-now, secret.set, secret.deleted,
 * budget.refused.
 */
export type { AuditInput } from "../db/repos/audit.ts";
