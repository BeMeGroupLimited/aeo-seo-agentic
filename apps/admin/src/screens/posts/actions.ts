/**
 * Release, drop and unpublish, shared by the Posts list and the post page.
 * Release and unpublish run as engine jobs: the toast says it started, then the
 * outcome once the run finishes. Drop can't be reversed by the engine, so it waits
 * for the undo toast to close before it is sent.
 */
import type { PostDetail, PostListResponse, PostState, PostSummary, Run, Site } from "@aeo/contracts";
import type { QueryClient } from "@tanstack/react-query";
import { notify } from "@/components/ui/toast";
import { api, ApiRequestError } from "@/lib/api";
import { keys } from "@/lib/queries";
import { deferWithUndo } from "@/lib/undo";
import { runErrorText } from "@/lib/words";

export const clip = (s: string | null, n = 44) => {
	const t = s ?? "Untitled draft";
	return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};

/** Wait for a run to finish (the worker picks it up within a second or two). */
async function settle(site: Site, run: Run, tries = 20): Promise<Run> {
	let r = run;
	for (let i = 0; i < tries && (r.status === "queued" || r.status === "running"); i++) {
		await new Promise((res) => setTimeout(res, i < 5 ? 500 : 1500));
		r = (await api.run(site.id, r.id)).run;
	}
	return r;
}

function blockedText(err: unknown, site: Site): string {
	if (err instanceof ApiRequestError && err.status === 409) {
		const reason = (err.details as { reason?: string } | undefined)?.reason;
		if (reason === "paused") return `${site.profile.name} is paused. Go live on Overview, then release.`;
		if (reason === "daily_cap") return "Today's post limit is reached. Release it tomorrow, or raise the limit in Settings.";
		return "This post isn't held anymore. Reload to see where it is.";
	}
	return "Couldn't release. Check your connection and try again.";
}

const refresh = (qc: QueryClient, site: Site, postId: string) => {
	void qc.invalidateQueries({ queryKey: keys.posts(site.id) });
	void qc.invalidateQueries({ queryKey: keys.post(site.id, postId) });
	void qc.invalidateQueries({ queryKey: keys.runs(site.id) });
	void qc.invalidateQueries({ queryKey: keys.digest(site.id) });
};

export async function releasePost(qc: QueryClient, site: Site, post: { id: string; title: string | null }): Promise<boolean> {
	notify(`Releasing “${clip(post.title)}”…`);
	let run: Run;
	try {
		run = (await api.release(site.id, post.id)).run;
	} catch (err) {
		notify(blockedText(err, site));
		return false;
	}
	const done = await settle(site, run).catch(() => run);
	refresh(qc, site, post.id);
	if (done.status === "succeeded") {
		notify(`“${clip(post.title)}” is live`);
		return true;
	}
	if (done.status === "queued" || done.status === "running") {
		notify(`Release of “${clip(post.title)}” is still running. Activity shows when it finishes.`);
		return true;
	}
	notify(`Not released. ${runErrorText(done) ?? ""}`.trim(), { timeout: 8000 });
	return false;
}

export async function unpublishPost(qc: QueryClient, site: Site, post: { id: string; title: string | null }): Promise<boolean> {
	let run: Run;
	try {
		run = (await api.unpublish(site.id, post.id)).run;
	} catch {
		notify("Couldn't unpublish. Check your connection and try again.");
		return false;
	}
	const done = await settle(site, run).catch(() => run);
	refresh(qc, site, post.id);
	if (done.status === "failed" || done.status === "refused") {
		notify(`Still live. ${runErrorText(done) ?? ""}`.trim(), { timeout: 8000 });
		return false;
	}
	notify(done.status === "succeeded" ? `“${clip(post.title)}” is off the site` : "Unpublishing. Activity shows when it finishes.");
	return true;
}

/** Move a post's state in the cached lists so the change shows at once. */
function setCachedState(qc: QueryClient, site: Site, postId: string, state: PostState | ((p: PostSummary) => PostSummary)) {
	const next = (p: PostSummary): PostSummary => {
		if (p.id !== postId) return p;
		if (typeof state === "function") return state(p);
		return { ...p, state, failing: state === "held" ? p.failing : [] };
	};
	qc.setQueryData<PostListResponse>(keys.posts(site.id), (d) => (d ? { posts: d.posts.map(next) } : d));
	qc.setQueryData<PostDetail>(keys.post(site.id, postId), (d) => (d && typeof state === "string" ? { ...d, post: { ...d.post, state } } : d));
}

export function dropPost(qc: QueryClient, site: Site, post: { id: string; title: string | null; state: PostState }) {
	const before = qc.getQueryData<PostListResponse>(keys.posts(site.id))?.posts.find((p) => p.id === post.id);
	setCachedState(qc, site, post.id, "dropped");
	deferWithUndo({
		key: `drop-${post.id}`,
		label: `Dropped “${clip(post.title)}”`,
		undoneLabel: `“${clip(post.title)}” is back in Held`,
		commit: async (keepalive) => {
			await api.drop(site.id, post.id, keepalive);
			if (!keepalive) refresh(qc, site, post.id);
		},
		onUndo: () => setCachedState(qc, site, post.id, before ? () => before : "held"),
		onError: () => {
			notify("Couldn't drop it. It's still held.");
			refresh(qc, site, post.id);
		},
	});
}

/** Single-key shortcuts stay out of the way while typing or inside a dialog or menu. */
export function ignoreKey(e: KeyboardEvent): boolean {
	if (e.metaKey || e.ctrlKey || e.altKey) return true;
	const t = e.target as HTMLElement | null;
	return Boolean(t?.closest("input, textarea, select, [contenteditable='true'], [role='dialog'], [role='menu'], [role='alertdialog'], [role='listbox']"));
}
