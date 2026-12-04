/**
 * Posts: one job, work the held queue; the other tabs show what's live, what
 * the writer is on and what came down. Calm rows like Keywords: title,
 * template, state (held rows say why, in plain words), updated.
 *
 * Keyboard: j/k move, Enter opens, e edits a held post, r releases it,
 * u undoes, ? shortcuts.
 */
import type { PostState, PostSummary, Site } from "@aeo/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { ShortcutsButton, ShortcutsDialog } from "../components/Dialogs.tsx";
import { Tabs } from "../components/Tabs.tsx";
import { ago, fullDate, TEMPLATE_LABELS } from "../lib/format.ts";
import { keys, useCurrentSite, usePosts } from "../lib/queries.ts";
import { useDocumentTitle } from "../lib/title.ts";
import { runLastUndo } from "../lib/undo.ts";
import { gateSummary, POST_STATE } from "../lib/words.ts";
import { releasePost } from "./post-actions.ts";
import "../styles/posts.css";

type TabId = "held" | "live" | "progress" | "off";
const TAB_STATES: Record<TabId, PostState[]> = {
	held: ["held"],
	live: ["published", "refreshed"],
	progress: ["candidate", "approved", "briefed", "drafted", "checked"],
	off: ["unpublished", "dropped", "merged", "noindex"],
};
const TAB_LABEL: Record<TabId, string> = { held: "Held", live: "Live", progress: "Drafts and in progress", off: "Unpublished" };
const TAB_IDS = Object.keys(TAB_STATES) as TabId[];

export function Posts() {
	const { site, isPending, error } = useCurrentSite();
	useDocumentTitle("Posts", site?.profile.name);
	if (isPending) return <div className="page" aria-busy="true" />;
	if (!site)
		return (
			<div className="page">
				<div className="empty">
					<p className="empty-line">{error ? "Couldn't load this site. Check that the engine is running, then reload." : "This site doesn't exist."}</p>
				</div>
			</div>
		);
	return <PostsScreen key={site.id} site={site} />;
}

export function tabOfState(state: PostState): TabId {
	return TAB_IDS.find((t) => TAB_STATES[t].includes(state)) ?? "progress";
}

function PostsScreen({ site }: { site: Site }) {
	const q = usePosts(site.id);
	const qc = useQueryClient();
	const navigate = useNavigate();
	const [params, setParams] = useSearchParams();
	const all = q.data?.posts ?? [];
	const byTab = useMemo(() => {
		const out: Record<TabId, PostSummary[]> = { held: [], live: [], progress: [], off: [] };
		for (const p of all) out[tabOfState(p.state)].push(p);
		return out;
	}, [all]);
	const asked = TAB_IDS.find((t) => t === params.get("tab"));
	const tab: TabId = asked ?? (q.data && byTab.held.length === 0 ? "live" : "held");
	const rows = byTab[tab];

	const [cursor, setCursor] = useState<string | null>(null);
	const [shortcutsOpen, setShortcutsOpen] = useState(false);
	const linkRefs = useRef(new Map<string, HTMLAnchorElement>());
	useEffect(() => setCursor(null), [tab]);

	const focusRow = useCallback((id: string | null) => {
		setCursor(id);
		if (id) requestAnimationFrame(() => linkRefs.current.get(id)?.focus());
	}, []);

	const href = (p: PostSummary) => `/sites/${site.slug}/posts/${p.id}`;
	const release = useCallback(
		async (p: PostSummary) => {
			const i = rows.findIndex((r) => r.id === p.id);
			const next = rows[i + 1] ?? rows[i - 1] ?? null;
			const ok = await releasePost(qc, site, p);
			if (ok && cursor === p.id) focusRow(next?.id ?? null);
		},
		[qc, site, rows, cursor, focusRow],
	);

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.metaKey || e.ctrlKey || e.altKey) return;
			const t = e.target as HTMLElement | null;
			if (t?.closest("input, textarea, select, [contenteditable='true'], [role='dialog'], [role='menu'], [role='alertdialog']")) return;
			const i = rows.findIndex((r) => r.id === cursor);
			const current = i >= 0 ? rows[i]! : null;
			const move = (d: number) => {
				if (!rows.length) return;
				const n = i < 0 ? (d > 0 ? 0 : rows.length - 1) : Math.min(rows.length - 1, Math.max(0, i + d));
				focusRow(rows[n]!.id);
			};
			switch (e.key) {
				case "j":
				case "ArrowDown":
					e.preventDefault();
					move(1);
					break;
				case "k":
				case "ArrowUp":
					e.preventDefault();
					move(-1);
					break;
				case "e":
					if (current?.state === "held") navigate(`${href(current)}?edit=1`);
					break;
				case "r":
					if (current?.state === "held") void release(current);
					break;
				case "u":
					runLastUndo();
					break;
				case "?":
					setShortcutsOpen(true);
					break;
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	});

	const counts: Record<TabId, number | undefined> = q.data
		? { held: byTab.held.length, live: byTab.live.length, progress: byTab.progress.length, off: byTab.off.length }
		: { held: undefined, live: undefined, progress: undefined, off: undefined };

	return (
		<div className="page posts-page">
			<header className="page-header kw-header">
				<h1 className="page-title">Posts</h1>
				<div className="page-actions">
					<ShortcutsButton onClick={() => setShortcutsOpen(true)} />
				</div>
			</header>

			<Tabs
				label="Post state"
				idPrefix="posts-tab"
				items={TAB_IDS.map((id) => ({ id, label: TAB_LABEL[id], count: counts[id] }))}
				value={tab}
				onChange={(id) => setParams(id === "held" ? {} : { tab: id }, { replace: true })}
			/>

			<div id="posts-tab-panel" role="tabpanel" aria-labelledby={`posts-tab-${tab}`}>
				{q.isPending ? (
					<SkeletonRows />
				) : q.error ? (
					<div className="empty">
						<p className="empty-line">Couldn't load posts. Check that the engine is running.</p>
						<button className="btn btn-secondary" type="button" onClick={() => q.refetch()}>
							Try again
						</button>
					</div>
				) : rows.length === 0 ? (
					<EmptyTab tab={tab} site={site} />
				) : (
					<div className="list posts-list" role="table" aria-label={TAB_LABEL[tab]}>
						<div className="list-row list-head" role="row">
							<div role="columnheader">Title</div>
							<div role="columnheader" className="posts-col-template">
								Template
							</div>
							<div role="columnheader" className="posts-col-state">
								{tab === "held" ? "Why it's held" : "State"}
							</div>
							<div role="columnheader" className="list-col-end">
								Updated
							</div>
							<div role="columnheader" className="list-col-actions">
								<span className="visually-hidden">Actions</span>
							</div>
						</div>
						{rows.map((p) => (
							<PostRow
								key={p.id}
								p={p}
								href={href(p)}
								isCursor={cursor === p.id}
								linkRef={(el) => {
									if (el) linkRefs.current.set(p.id, el);
									else linkRefs.current.delete(p.id);
								}}
								onFocus={() => setCursor(p.id)}
								onRelease={() => void release(p)}
							/>
						))}
					</div>
				)}
			</div>

			<ShortcutsDialog
				open={shortcutsOpen}
				onOpenChange={setShortcutsOpen}
				shortcuts={[
					[["J", "K"], "Next and previous post"],
					[["Enter"], "Open the post"],
					[["E"], "Edit a held post"],
					[["R"], "Release a held post"],
					[["U"], "Undo"],
				]}
			/>
		</div>
	);
}

function PostRow({ p, href, isCursor, linkRef, onFocus, onRelease }: { p: PostSummary; href: string; isCursor: boolean; linkRef: (el: HTMLAnchorElement | null) => void; onFocus: () => void; onRelease: () => void }) {
	const state = POST_STATE[p.state];
	const reasons = p.failing.map(gateSummary);
	const template = p.template ? TEMPLATE_LABELS[p.template] : null;
	return (
		<div className="list-row" role="row" data-cursor={isCursor ? "" : undefined}>
			<div role="cell" className="list-main">
				<Link ref={linkRef} to={href} className="list-open" onFocus={onFocus}>
					<span className="list-title">{p.title ?? "Untitled draft"}</span>
				</Link>
				<span className="list-meta">{[template, p.state === "held" ? reasons.join(", ") || "Held" : state.word].filter(Boolean).join(" · ")}</span>
			</div>
			<div role="cell" className="posts-col-template">
				{template ?? <span className="kw-missing">–</span>}
			</div>
			<div role="cell" className="posts-col-state">
				{p.state === "held" ? (
					<span className="status" data-tone="warning">
						{reasons.length ? reasons.join(", ") : "Held"}
					</span>
				) : (
					<span className="status" data-tone={state.tone}>
						{state.word}
					</span>
				)}
			</div>
			<div role="cell" className="list-col-end">
				<time className="tabular" dateTime={p.updatedAt} title={fullDate(p.updatedAt)}>
					{ago(p.updatedAt)}
				</time>
			</div>
			<div role="cell" className="list-col-actions">
				{p.state === "held" ? (
					<button className="btn btn-quiet row-action" type="button" onClick={onRelease} title="Release (R)">
						Release
					</button>
				) : null}
			</div>
		</div>
	);
}

function SkeletonRows() {
	return (
		<div className="list posts-list" aria-busy="true" aria-label="Loading posts">
			{[64, 48, 70, 55].map((w, i) => (
				<div key={i} className="list-row list-skeleton" aria-hidden="true">
					<div>
						<span className="skeleton" style={{ width: `${w}%` }} />
					</div>
					<div className="posts-col-template">
						<span className="skeleton" style={{ width: "3.5rem" }} />
					</div>
					<div>
						<span className="skeleton" style={{ width: "7rem" }} />
					</div>
					<div className="list-col-end">
						<span className="skeleton" style={{ width: "4rem", marginLeft: "auto" }} />
					</div>
					<div />
				</div>
			))}
		</div>
	);
}

function EmptyTab({ tab, site }: { tab: TabId; site: Site }) {
	const text: Record<TabId, React.ReactNode> = {
		held: (
			<>
				<strong>Nothing is held.</strong> Drafts that fail a check wait here for you.
			</>
		),
		live: <>No posts are live on {site.profile.domain} yet.</>,
		progress: <>The writer isn't working on anything. It takes the next approved keyword each day.</>,
		off: <>No posts have been unpublished or dropped.</>,
	};
	return (
		<div className="empty">
			<p className="empty-line">{text[tab]}</p>
			{tab === "progress" ? (
				<Link className="btn btn-secondary" to={`/sites/${site.slug}/keywords?tab=backlog`}>
					See the backlog
				</Link>
			) : null}
		</div>
	);
}
