/**
 * Story 25: tell the operator on Slack when a batch of candidates is ready.
 * Sent only when the site has a `slack-webhook` secret (an incoming-webhook
 * URL set with PUT /api/sites/:id/secrets/slack-webhook); otherwise skipped
 * quietly. A failure here never fails the research run.
 */
import type { SiteSecrets } from "../secrets/index.ts";

export const SLACK_WEBHOOK_SECRET = "slack-webhook";

export type NotifyResult = { status: "sent" } | { status: "skipped"; reason: string } | { status: "failed"; reason: string };

/** Slack treats &, < and > in message text as markup. Questions come from the web, so escape them. */
function slackEscape(text: string): string {
	return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** https only; plain http only to a loopback address outside production (local fake webhook in tests and demos). */
function webhookUrl(raw: string): URL | null {
	let url: URL;
	try {
		url = new URL(raw.trim());
	} catch {
		return null;
	}
	if (url.protocol === "https:") return url;
	const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
	return url.protocol === "http:" && loopback && process.env.NODE_ENV !== "production" ? url : null;
}

export async function notifyBatchReady(
	secrets: SiteSecrets,
	batch: { siteName: string; count: number; top: string[] },
): Promise<NotifyResult> {
	const raw = await secrets.reveal(SLACK_WEBHOOK_SECRET);
	if (!raw) return { status: "skipped", reason: `no ${SLACK_WEBHOOK_SECRET} secret` };
	const url = webhookUrl(raw);
	if (!url) return { status: "failed", reason: `the ${SLACK_WEBHOOK_SECRET} secret is not an https URL` };

	const lines = [
		`*${slackEscape(batch.siteName)}*: ${batch.count} new keyword candidates are ready to approve.`,
		...batch.top.slice(0, 3).map((q, i) => `${i + 1}. ${slackEscape(q)}`),
	];
	try {
		const res = await fetch(url, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ text: lines.join("\n") }),
			redirect: "error",
			signal: AbortSignal.timeout(5000),
		});
		return res.ok ? { status: "sent" } : { status: "failed", reason: `Slack answered HTTP ${res.status}` };
	} catch (e) {
		// Never include the URL (it is a secret) in what we record.
		return { status: "failed", reason: `could not reach Slack: ${(e as Error).name}` };
	}
}

export function describeNotify(r: NotifyResult): string {
	return r.status === "sent" ? "sent" : `${r.status}: ${r.reason}`;
}
