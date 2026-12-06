/**
 * Posts. Its one job: work the held queue. The inbox layout: a list column (held posts
 * lead, each saying in plain words which check stopped it, with Release one press away;
 * segments for what's live, what the writer is on and what came down) beside a pane that
 * shows the selected post (the first one until you move) with its actions. Enter or Open
 * goes to the full post page.
 *
 * Moving through the queue is the operator's most frequent action, so nothing here
 * animates. Keyboard: j/k (or arrows) move, Enter opens, e edits a held post, r releases
 * it, u undoes, ? lists the shortcuts.
 */
import type { PostState, PostSummary, Site } from "@aeo/contracts";
import { Alert02Icon, Archive02Icon, InboxCheckIcon, News01Icon, PencilEdit02Icon } from "@hugeicons/core-free-icons";
import { SplitPlaceholder, SplitView } from "@/components/ui/split";
import { Tile } from "@/components/ui/tile";
import { templateGlyph } from "@/lib/glyphs";
import { DESKTOP } from "@/lib/use-media";
import { PostPane } from "./posts/PostPane.tsx";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Page } from "@/components/ui/page";
import { Segmented } from "@/components/ui/segmented";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/ui/states";
import { ago, fullDate, TEMPLATE_LABELS } from "@/lib/format";
import { useCurrentSite, usePosts } from "@/lib/queries";
import { useMedia } from "@/lib/use-media";
import { useDocumentTitle } from "@/lib/title";
import { runLastUndo } from "@/lib/undo";
import { cn } from "@/lib/utils";
import { gateSummary, POST_STATE } from "@/lib/words";
import { ignoreKey, releasePost } from "./posts/actions.ts";
import { ShortcutsButton, ShortcutsDialog } from "./posts/Shortcuts.tsx";

export const TAB_IDS = ["held", "live", "progress", "off"] as const;
export type TabId = (typeof TAB_IDS)[number];
const TAB_STATES: Record<TabId, PostState[]> = {
	held: ["held"],
	live: ["published", "refreshed"],
	progress: ["candidate", "approved", "briefed", "drafted", "checked"],
	off: ["unpublished", "dropped", "merged", "noindex"],
};
const TAB_LABEL: Record<TabId, string> = { held: "Held", live: "Live", progress: "Drafts", off: "Unpublished" };

export function tabOfState(state: PostState): TabId {
	return TAB_IDS.find((t) => TAB_STATES[t].includes(state)) ?? "progress";
}

export function Posts() {
	const { site, isPending, error } = useCurrentSite();
	useDocumentTitle("Posts", site?.profile.name);
	if (isPending) return <Page title="Posts" busy>{null}</Page>;
	if (!site)
		return (
			<Page title="Posts">
				{error ? <ErrorState what="this site" /> : <EmptyState title="This site doesn't exist">Pick another site from the switcher.</EmptyState>}
			</Page>
		);
	return <PostsScreen key={site.id} site={site} />;
}

function PostsScreen({ site }: { site: Site }) {
	const q = usePosts(site.id);
	const qc = useQueryClient();
	const navigate = useNavigate();
	const search = useSearch({ from: "/_app/sites/$slug/posts/" });
	const all = q.data?.posts ?? [];
	const byTab = useMemo(() => {
		const out: Record<TabId, PostSummary[]> = { held: [], live: [], progress: [], off: [] };
		for (const p of all) out[tabOfState(p.state)].push(p);
		return out;
	}, [all]);
	// Held leads; with nothing held, open on what's live.
	const tab: TabId = search.tab ?? (q.data && byTab.held.length === 0 ? "live" : "held");
	const rows = byTab[tab];

	const [cursor, setCursor] = useState<string | null>(null);
	const [releasing, setReleasing] = useState<string | null>(null);
	const [shortcutsOpen, setShortcutsOpen] = useState(false);
	const linkRefs = useRef(new Map<string, HTMLAnchorElement>());
	useEffect(() => setCursor(null), [tab]);

	const focusRow = useCallback((id: string | null) => {
		setCursor(id);
		if (id) linkRefs.current.get(id)?.focus();
	}, []);

	const setTab = (t: TabId) => void navigate({ to: "/sites/$slug/posts", params: { slug: site.slug }, search: t === "held" ? {} : { tab: t }, replace: true });
	const edit = (p: PostSummary) => void navigate({ to: "/sites/$slug/posts/$postId", params: { slug: site.slug, postId: p.id }, search: { edit: 1 } });

	const release = useCallback(
		async (p: PostSummary) => {
			if (releasing) return;
			const i = rows.findIndex((r) => r.id === p.id);
			const next = rows[i + 1] ?? rows[i - 1] ?? null;
			setReleasing(p.id);
			const ok = await releasePost(qc, site, p);
			setReleasing(null);
			if (ok && cursor === p.id) focusRow(next?.id ?? null);
		},
		[qc, site, rows, cursor, focusRow, releasing],
	);

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (ignoreKey(e)) return;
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
					if (current?.state === "held") edit(current);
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

	const counts = (t: TabId) => (q.data ? byTab[t].length : undefined);
	const narrow = useMedia("(max-width: 30rem)");
	const desktop = useMedia(DESKTOP);
	const heldCount = byTab.held.length;

	const shown = rows.find((r) => r.id === cursor) ?? rows[0] ?? null;

	const listColumn = (
		<>
			<div className="sticky top-[var(--toolbar-h)] z-20 border-b border-border bg-background/95 px-5 pb-2.5 pt-3 backdrop-blur-md">
				<div className="max-w-full overflow-x-auto [scrollbar-width:none]">
					<Segmented<TabId> size={narrow ? "sm" : "md"} label="Post state" value={tab} onChange={setTab} segments={TAB_IDS.map((id) => ({ value: id, label: TAB_LABEL[id], count: counts(id) }))} />
				</div>
				{q.data ? (
					<p className="mt-2 text-footnote text-muted-foreground">{heldCount ? `${heldCount} held for you · ${byTab.live.length} live` : `Nothing held · ${byTab.live.length} live`}</p>
				) : null}
			</div>
			<div className="px-2 py-1.5">
				{q.isPending ? (
					<SkeletonRows label="Loading posts" count={5} />
				) : q.error ? (
					<ErrorState what="posts" onRetry={() => q.refetch()} retrying={q.isFetching} />
				) : rows.length === 0 ? (
					<EmptyTab tab={tab} site={site} />
				) : (
					<ul aria-label={TAB_LABEL[tab]} className="flex flex-col gap-px">
						{rows.map((p) => (
							<PostRow
								key={p.id}
								p={p}
								site={site}
								isCursor={cursor === p.id}
								isShown={desktop && shown?.id === p.id}
								desktop={desktop}
								releasing={releasing === p.id}
								linkRef={(el) => {
									if (el) linkRefs.current.set(p.id, el);
									else linkRefs.current.delete(p.id);
								}}
								onFocus={() => setCursor(p.id)}
								onRelease={() => void release(p)}
							/>
						))}
					</ul>
				)}
				{tab === "held" && rows.length > 0 ? (
					<p className="mt-2 px-3 pb-2 text-footnote text-muted-foreground max-lg:hidden">
						Press <kbd className="font-sans font-semibold">J</kbd> and <kbd className="font-sans font-semibold">K</kbd> to move, <kbd className="font-sans font-semibold">R</kbd> to release, <kbd className="font-sans font-semibold">?</kbd> for all shortcuts.
					</p>
				) : null}
			</div>
		</>
	);

	return (
		<Page title="Posts" flush actions={<ShortcutsButton onClick={() => setShortcutsOpen(true)} />}>
			<SplitView
				listLabel={TAB_LABEL[tab]}
				detailLabel="Post"
				list={listColumn}
				detail={shown ? <PostPane key={shown.id} site={site} postId={shown.id} /> : <SplitPlaceholder>{q.isPending ? null : "Choose a post to see it here."}</SplitPlaceholder>}
			/>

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
		</Page>
	);
}

function PostRow({
	p,
	site,
	isCursor,
	isShown,
	desktop,
	releasing,
	linkRef,
	onFocus,
	onRelease,
}: {
	p: PostSummary;
	site: Site;
	isCursor: boolean;
	isShown: boolean;
	desktop: boolean;
	releasing: boolean;
	linkRef: (el: HTMLAnchorElement | null) => void;
	onFocus: () => void;
	onRelease: () => void;
}) {
	const held = p.state === "held";
	const state = POST_STATE[p.state];
	const template = p.template ? TEMPLATE_LABELS[p.template] : null;
	const reasons = p.failing.map(gateSummary);
	const glyph = templateGlyph(p.template);
	return (
		<li
			data-cursor={isCursor ? "" : undefined}
			className={cn(
				"group relative grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-start gap-x-3 rounded-lg px-3 py-2 pointer-coarse:py-2.5",
				isShown ? "bg-selection" : isCursor ? "bg-fill" : "hover:bg-fill",
			)}
		>
			<span title={template ?? "No template yet"} className="relative inline-flex h-5 w-6 items-center justify-start">
				<Tile icon={glyph.icon} tint={glyph.tint} />
			</span>
			<div className="min-w-0">
				<Link
					ref={linkRef}
					to="/sites/$slug/posts/$postId"
					params={{ slug: site.slug, postId: p.id }}
					onFocus={onFocus}
					onClick={(e) => {
						// On desktop a pointer click shows the post in the pane; Enter (a click with no pointer) still opens it.
						if (desktop && e.detail > 0) {
							e.preventDefault();
							onFocus();
						}
					}}
					className="line-clamp-2 text-body text-foreground outline-none after:absolute after:inset-0 after:content-[''] focus-visible:after:rounded-[inherit] focus-visible:after:shadow-[inset_0_0_0_3px_color-mix(in_srgb,var(--ring)_55%,transparent)]"
				>
					{p.title ?? "Untitled draft"}
				</Link>
				{/* Held: the reason is why the row is here, shown in full beside its glyph. Otherwise the template (or the state, off the live list). */}
				{held ? (
					<p className="mt-0.5 flex min-w-0 items-start gap-1 text-footnote font-medium text-warning">
						<Icon icon={Alert02Icon} size={13} strokeWidth={2} className="mt-px shrink-0" />
						<span className="min-w-0">{reasons.length ? reasons.join(", ") : "Held"}</span>
					</p>
				) : (
					<p className="mt-0.5 truncate text-footnote text-muted-foreground">{["published", "refreshed"].includes(p.state) ? (template ?? state.word) : [state.word, template].filter(Boolean).join(" · ")}</p>
				)}
			</div>
			<div className="flex flex-col items-end gap-1">
				<time dateTime={p.updatedAt} title={`Updated ${fullDate(p.updatedAt)}`} className="flex h-5 items-center tabular whitespace-nowrap text-footnote text-muted-foreground">
					{ago(p.updatedAt)}
				</time>
				{held ? (
					// A small push button, shown where the eye is: the queue shouldn't read as a wall of buttons.
					<Button
						size="sm"
						variant="secondary"
						onClick={onRelease}
						busy={releasing}
						title="Release (R)"
						className={cn("relative z-10 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100", (isCursor || isShown || releasing) && "opacity-100")}
					>
						Release
					</Button>
				) : null}
			</div>
		</li>
	);
}

function EmptyTab({ tab, site }: { tab: TabId; site: Site }) {
	const content: Record<TabId, { icon: typeof InboxCheckIcon; title: string; body: ReactNode; action?: ReactNode }> = {
		held: { icon: InboxCheckIcon, title: "Nothing is held", body: "Drafts that fail a check wait here for you to fix and release." },
		live: { icon: News01Icon, title: "Nothing is live yet", body: `Posts appear here once they publish to ${site.profile.domain}${site.profile.path}.` },
		progress: {
			icon: PencilEdit02Icon,
			title: "The writer is between posts",
			body: "It takes the next approved keyword each day.",
			action: (
				<Link to="/sites/$slug/keywords" params={{ slug: site.slug }} search={{ tab: "backlog" } as never} className={buttonClass("secondary")}>
					See the backlog
				</Link>
			),
		},
		off: { icon: Archive02Icon, title: "Nothing has come down", body: "Unpublished and dropped posts are listed here." },
	};
	const c = content[tab];
	return (
		<EmptyState icon={c.icon} title={c.title} action={c.action}>
			{c.body}
		</EmptyState>
	);
}
