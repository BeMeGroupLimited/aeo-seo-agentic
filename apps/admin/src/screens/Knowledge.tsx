/**
 * Knowledge: what the engine knows about the site and where each piece came from. Its one
 * job is to trust or fix that knowledge.
 *
 * - The sources sit in a compact list beside the knowledge, in trust order (notes, code,
 *   website, agent), like the mailbox list in Mail: each shows its count, and pressing one
 *   filters the list. The order itself teaches the trust ranking.
 * - Every row wears its source's small tinted glyph, so origin reads before the text does.
 * - "Add note" is the one filled button: a note outranks everything the engine reads.
 * - Notes are edited in a sheet that keeps the list in view; deleting acts at once with Undo.
 */
import type { BrandPack, KnowledgeChunk, KnowledgeStatusResponse, Run, Site } from "@aeo/contracts";
import { Add01Icon, ArrowDown01Icon, ArrowRight01Icon, Cancel01Icon, Delete02Icon, Globe02Icon, MoreHorizontalIcon, PencilEdit02Icon, Search01Icon, CodeIcon, Settings02Icon, StickyNote01Icon } from "@hugeicons/core-free-icons";
import { keepPreviousData, useInfiniteQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useId, useState, type ReactNode } from "react";
import { Button, buttonClass, IconButton } from "@/components/ui/button";
import { Group, RowLink } from "@/components/ui/group";
import { Icon } from "@/components/ui/icon";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "@/components/ui/menu";
import { Page } from "@/components/ui/page";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { Tile } from "@/components/ui/tile";
import { notify } from "@/components/ui/toast";
import { api, ApiRequestError } from "@/lib/api";
import { ago, fullDate, jobLabel, plural } from "@/lib/format";
import { keys, useBrandPack, useCurrentSite, useKnowledgeStatus } from "@/lib/queries";
import { useDocumentTitle } from "@/lib/title";
import { deferWithUndo, runLastUndo } from "@/lib/undo";
import { cn } from "@/lib/utils";
import { runErrorText } from "@/lib/words";
import { NoteSheet } from "./knowledge/NoteSheet.tsx";
import { FILTERS, isFilter, SOURCE_META, type Filter } from "./knowledge/sources.ts";

const PAGE = 50;

export function Knowledge() {
	const { site, isPending, error } = useCurrentSite();
	useDocumentTitle("Knowledge", site?.profile.name);
	if (isPending) return <Page title="Knowledge" busy>{null}</Page>;
	if (!site)
		return (
			<Page title="Knowledge">
				{error ? <ErrorState what="this site" /> : <EmptyState title="This site doesn't exist">Pick another site from the switcher.</EmptyState>}
			</Page>
		);
	return <KnowledgeScreen key={site.id} site={site} />;
}

function KnowledgeScreen({ site }: { site: Site }) {
	const qc = useQueryClient();
	const navigate = useNavigate();
	const params = useSearch({ strict: false }) as { source?: string; q?: string };
	const filter: Filter = isFilter(params.source) ? params.source : "all";
	const q = typeof params.q === "string" ? params.q : "";
	const [search, setSearch] = useState(q);
	const status = useKnowledgeStatus(site.id);
	const pack = useBrandPack(site.id);
	const [note, setNote] = useState<{ chunk: KnowledgeChunk | null } | null>(null);
	const [hidden, setHidden] = useState<Set<string>>(new Set());

	const setSearchParams = (next: { source?: Filter; q?: string }) =>
		void navigate({
			to: ".",
			replace: true,
			search: (prev: Record<string, unknown>) => {
				const out: Record<string, unknown> = { ...prev, ...next };
				if (!out.source || out.source === "all") delete out.source;
				if (!out.q) delete out.q;
				return out;
			},
		});

	// Search follows typing after a short pause, and lives in the URL so it survives reloads.
	useEffect(() => {
		const t = setTimeout(() => {
			if (search.trim() !== q) setSearchParams({ q: search.trim() || undefined });
		}, 250);
		return () => clearTimeout(t);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [search, q]);

	const list = useInfiniteQuery({
		queryKey: keys.chunks(site.id, filter, q),
		queryFn: ({ pageParam }) => api.chunks(site.id, { source: filter === "all" ? undefined : filter, q: q || undefined, limit: PAGE, offset: pageParam }),
		initialPageParam: 0,
		getNextPageParam: (last, pages) => {
			const loaded = pages.reduce((n, p) => n + p.chunks.length, 0);
			return loaded < last.total ? loaded : undefined;
		},
		placeholderData: keepPreviousData,
		staleTime: 15_000,
	});
	const chunks = (list.data?.pages.flatMap((p) => p.chunks) ?? []).filter((c) => !hidden.has(c.id));
	const total = list.data?.pages[0]?.total;
	const refreshAll = () => void qc.invalidateQueries({ queryKey: keys.knowledge(site.id) });

	const unhide = (id: string) =>
		setHidden((s) => {
			const n = new Set(s);
			n.delete(id);
			return n;
		});
	const remove = (c: KnowledgeChunk) => {
		setHidden((s) => new Set(s).add(c.id));
		deferWithUndo({
			key: `note-${c.id}`,
			label: "Note deleted",
			undoneLabel: "Note restored",
			commit: async (keepalive) => {
				await api.deleteNote(site.id, c.id, keepalive);
				if (!keepalive) refreshAll();
			},
			onUndo: () => unhide(c.id),
			onError: () => {
				notify("Couldn't delete the note. It's still there.");
				unhide(c.id);
			},
		});
	};

	// `u` undoes the last delete, as everywhere in the admin.
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "u" || e.metaKey || e.ctrlKey || e.altKey) return;
			if ((e.target as HTMLElement | null)?.closest("input, textarea, [role='dialog']")) return;
			runLastUndo();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);


	return (
		<Page
			title="Knowledge"
			subtitle={<span className="max-sm:hidden">What the engine knows about {site.profile.name}, and where each piece came from.</span>}
			width="wide"
			actions={
				<>
					<ReadAgainMenu site={site} status={status.data} />
					<Button variant="primary" icon={Add01Icon} onClick={() => setNote({ chunk: null })}>
						Add note
					</Button>
				</>
			}
		>
			<div className="grid gap-6 lg:grid-cols-[13.5rem_minmax(0,1fr)] lg:gap-8">
				<aside className="min-w-0 lg:sticky lg:top-20 lg:self-start">
					<BrandPackRow site={site} pack={pack.data?.brandPack ?? null} loading={pack.isPending} />
					<SourceList status={status.data} statusError={Boolean(status.error)} filter={filter} onFilter={(f) => setSearchParams({ source: f })} />
				</aside>

				<div className="min-w-0">
					<div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
						<SearchField value={search} onChange={setSearch} />
						<p className="text-footnote text-muted-foreground tabular" aria-live="polite">
							{list.isPending || total === undefined
								? null
								: q
									? `${total} ${plural(total, "match", "matches")} for “${q}”${filter === "all" ? "" : ` in ${SOURCE_META[filter].label}`}`
									: `${total} in ${filter === "all" ? "all sources" : SOURCE_META[filter].label}`}
						</p>
					</div>

					<Group bodyClassName={cn("transition-opacity duration-150", list.isPlaceholderData && "opacity-60")}>
						{list.isPending ? (
							<SkeletonRows count={6} label="Loading knowledge" />
						) : list.error ? (
							<ErrorState what="knowledge" onRetry={() => list.refetch()} retrying={list.isFetching} />
						) : chunks.length === 0 ? (
							<EmptyList q={q} filter={filter} site={site} onClear={() => setSearch("")} onAddNote={() => setNote({ chunk: null })} />
						) : (
							<ul aria-label="Knowledge" aria-busy={list.isFetching || undefined}>
								{chunks.map((c) => (
									<ChunkRow key={c.id} c={c} q={q} site={site} onEdit={() => setNote({ chunk: c })} onDelete={() => remove(c)} />
								))}
							</ul>
						)}
					</Group>
					{list.hasNextPage && chunks.length > 0 ? (
						<div className="mt-4 flex justify-center">
							<Button size="sm" onClick={() => list.fetchNextPage()} busy={list.isFetchingNextPage}>
								{list.isFetchingNextPage ? "Loading" : `Show ${Math.min(PAGE, (total ?? 0) - chunks.length)} more`}
							</Button>
						</div>
					) : null}
				</div>
			</div>

			<NoteSheet
				site={site}
				state={note}
				onClose={() => setNote(null)}
				onSaved={(chunk, created) => {
					qc.setQueriesData<InfiniteData<{ chunks: KnowledgeChunk[]; total: number }>>({ queryKey: [...keys.knowledge(site.id), "chunks"] }, (d) =>
						d && !created ? { ...d, pages: d.pages.map((p) => ({ ...p, chunks: p.chunks.map((x) => (x.id === chunk.id ? chunk : x)) })) } : d,
					);
					refreshAll();
				}}
			/>
		</Page>
	);
}

/** The brand pack, one level deeper. A draft waiting for approval says so, because it's the next thing to do. */
function BrandPackRow({ site, pack, loading }: { site: Site; pack: BrandPack | null; loading: boolean }) {
	const draft = pack?.status === "draft";
	const detail = loading ? { text: "\u00a0" } : !pack ? { text: "Not drafted yet" } : draft ? { text: "Draft. Review, then approve", tone: "text-warning" } : { text: "Approved", tone: "text-success" };
	return (
		<Link
			to="/sites/$slug/knowledge/brand-pack"
			params={{ slug: site.slug }}
			className="mb-5 flex items-center gap-2.5 rounded-lg border border-border bg-card px-2.5 py-2 shadow-control outline-none transition-colors hover:bg-fill"
		>
			<Tile icon={StickyNote01Icon} tint="orange" />
			<span className="min-w-0 flex-1">
				<span className="block truncate text-callout font-medium text-foreground">{draft ? "Brand pack to review" : "Brand pack"}</span>
				<span className={cn("block truncate text-footnote", detail.tone ?? "text-muted-foreground")}>{detail.text}</span>
			</span>
			<Icon icon={ArrowRight01Icon} size={14} strokeWidth={2} className="shrink-0 text-muted-foreground/60 rtl:-scale-x-100" />
		</Link>
	);
}

/** One line on how fresh a read source is: "Read 2 days ago", "Running now", "Failed …". */
function freshness(r: Run | null, fallback: string): { text: string; tone?: "danger"; title?: string } {
	if (!r) return { text: fallback };
	const at = r.finishedAt ?? r.startedAt ?? r.createdAt;
	if (r.status === "running" || r.status === "queued") return { text: "Reading now" };
	if (r.status === "failed" || r.status === "refused") return { text: `Failed ${ago(at)}`, tone: "danger", title: runErrorText(r) ?? undefined };
	return { text: `Read ${ago(at)}`, title: fullDate(at) };
}

/** The sources as a compact list in trust order, Mail-style: glyph, name, count; the chosen one gets the grey pill. */
function SourceList({ status, statusError, filter, onFilter }: { status: KnowledgeStatusResponse | undefined; statusError: boolean; filter: Filter; onFilter: (f: Filter) => void }) {
	const counts = status?.counts;
	const all = counts ? counts.human + counts.code + counts.crawl + counts.agent : undefined;
	const lines: Record<Filter, { text: string; tone?: "danger"; title?: string }> = {
		all: status?.pendingEmbeddings ? { text: `${status.pendingEmbeddings} still being indexed` } : { text: "Ranked by trust, top to bottom" },
		human: { text: "Outranks everything" },
		code: status ? freshness(status.lastCodeRead, status.repo.connected ? "Not read yet" : "No repository connected") : { text: "" },
		crawl: status ? freshness(status.lastCrawl, "Not read yet") : { text: "" },
		agent: { text: "Not used as evidence" },
	};
	return (
		<div>
			<p className="mb-1 px-2 text-footnote font-medium text-muted-foreground max-lg:sr-only">Sources</p>
			<div role="group" aria-label="Filter by source" className="flex gap-1.5 overflow-x-auto [scrollbar-width:none] max-lg:-mx-5 max-lg:px-5 lg:flex-col lg:gap-px">
				{FILTERS.map((f) => {
					const m = SOURCE_META[f];
					const n = f === "all" ? all : counts?.[f];
					const on = filter === f;
					const line = lines[f];
					return (
						<button
							key={f}
							type="button"
							aria-pressed={on}
							aria-label={`${m.label}${n !== undefined ? `, ${n}` : ""}. ${line.text}`}
							title={line.title ?? line.text}
							onClick={() => onFilter(f)}
							className={cn(
								"flex h-8 shrink-0 items-center gap-2 rounded-lg px-2 text-start text-callout outline-none transition-colors duration-100 pointer-coarse:h-10",
								on ? "bg-fill-hover font-medium text-foreground" : "text-foreground hover:bg-fill max-lg:border max-lg:border-border",
								"max-lg:pe-2.5",
							)}
						>
							<Tile icon={m.icon} tint={m.tint} className="size-5 rounded-[5px] [&_svg]:size-3" />
							<span className="min-w-0 flex-1 truncate">{m.label}</span>
							<span className="tabular text-footnote font-normal text-muted-foreground">{n ?? (statusError ? "–" : "")}</span>
						</button>
					);
				})}
			</div>
			<dl className="mt-4 space-y-1.5 px-2 text-footnote max-lg:hidden">
				{(["code", "crawl"] as const).map((f) => (
					<div key={f} className="flex justify-between gap-2">
						<dt className="text-muted-foreground">{SOURCE_META[f].label}</dt>
						<dd className={cn("truncate text-end", lines[f].tone === "danger" ? "text-danger" : "text-muted-foreground")} title={lines[f].title}>
							{lines[f].text}
						</dd>
					</div>
				))}
				{status?.pendingEmbeddings ? (
					<div className="flex justify-between gap-2">
						<dt className="text-muted-foreground">Indexing</dt>
						<dd className="text-muted-foreground tabular">{status.pendingEmbeddings}</dd>
					</div>
				) : null}
			</dl>
			{statusError ? <p className="mt-2 px-2 text-footnote text-danger">Couldn't load the source counts. The list still works.</p> : null}
		</div>
	);
}

/** Read a source again: crawl the live site, or re-read the code (or connect a repository first). */
function ReadAgainMenu({ site, status }: { site: Site; status: KnowledgeStatusResponse | undefined }) {
	const qc = useQueryClient();
	const navigate = useNavigate();
	const busy = (r: Run | null | undefined) => r?.status === "running" || r?.status === "queued";
	const run = async (job: "crawl" | "code-read") => {
		try {
			await api.runJob(site.id, job);
			notify(`${jobLabel(job)} started. New knowledge shows here when it finishes.`);
			void qc.invalidateQueries({ queryKey: keys.knowledgeStatus(site.id) });
			void qc.invalidateQueries({ queryKey: keys.runs(site.id) });
		} catch (err) {
			notify(err instanceof ApiRequestError && err.code === "budget_exceeded" ? "This month's budget is used up, so that can't run." : `Couldn't start ${jobLabel(job).toLowerCase()}. Try again.`);
		}
	};
	const crawl = status ? freshness(status.lastCrawl, "Not read yet") : null;
	const code = status ? freshness(status.lastCodeRead, "Not read yet") : null;
	return (
		<Menu>
			<MenuTrigger className={buttonClass("secondary")} disabled={!status}>
				Read again
				<Icon icon={ArrowDown01Icon} size={15} strokeWidth={2} className="-me-1 text-muted-foreground" />
			</MenuTrigger>
			<MenuPopup align="end">
				<MenuItem icon={Globe02Icon} detail={crawl?.text} disabled={busy(status?.lastCrawl)} onClick={() => void run("crawl")}>
					Crawl {site.profile.domain}
				</MenuItem>
				{status?.repo.connected ? (
					<MenuItem icon={CodeIcon} detail={code?.text} disabled={busy(status.lastCodeRead)} onClick={() => void run("code-read")}>
						Read the code
					</MenuItem>
				) : (
					<MenuItem icon={Settings02Icon} detail="Needed before the code can be read" onClick={() => void navigate({ to: "/sites/$slug/settings/$section", params: { slug: site.slug, section: "repository" } })}>
						Connect the repository
					</MenuItem>
				)}
			</MenuPopup>
		</Menu>
	);
}

/** A compact search field: the glass at the start, a clear button at the end. */
function SearchField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
	const id = useId();
	return (
		<div className="relative w-full max-w-sm flex-1">
			<label htmlFor={id} className="sr-only">
				Search knowledge
			</label>
			<Icon icon={Search01Icon} size={15} className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
			<input
				id={id}
				type="search"
				value={value}
				spellCheck={false}
				placeholder="Search knowledge"
				onChange={(e) => onChange(e.target.value)}
				onKeyDown={(e) => {
					if (e.key === "Escape" && value) {
						e.stopPropagation();
						onChange("");
					}
				}}
				className="h-8 w-full rounded-lg border border-field-border bg-card pe-8 ps-8 text-callout text-foreground shadow-control outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-muted-foreground focus:border-primary focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--ring)_20%,transparent)] focus-visible:outline-none pointer-coarse:h-11 [&::-webkit-search-cancel-button]:hidden"
			/>
			{value ? (
				<button type="button" aria-label="Clear search" onClick={() => onChange("")} className="absolute end-1 top-1/2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-fill hover:text-foreground pointer-coarse:size-9">
					<span className="inline-flex size-4 items-center justify-center rounded-full bg-muted-foreground/60 text-card">
						<Icon icon={Cancel01Icon} size={10} strokeWidth={3} />
					</span>
				</button>
			) : null}
		</div>
	);
}

function refOf(c: KnowledgeChunk): { text: string; href?: string; mono?: boolean; pack?: boolean } | null {
	if (!c.sourceRef) return null;
	if (c.sourceRef === "note") return { text: "Your note" };
	if (c.sourceRef === "brand-pack") return { text: "Brand pack", pack: true };
	if (/^https?:\/\//.test(c.sourceRef)) {
		try {
			const u = new URL(c.sourceRef);
			return { text: `${u.hostname.replace(/^www\./, "")}${u.pathname === "/" ? "" : u.pathname}${u.search}`, href: c.sourceRef };
		} catch {
			return { text: c.sourceRef };
		}
	}
	return { text: c.sourceRef, mono: c.source === "code" };
}

/** The search term, marked where it appears. */
function Highlight({ text, q }: { text: string; q: string }): ReactNode {
	if (!q) return text;
	const lower = text.toLowerCase();
	const needle = q.toLowerCase();
	const parts: ReactNode[] = [];
	let at = 0;
	for (let i = lower.indexOf(needle); i !== -1 && parts.length < 200; i = lower.indexOf(needle, at)) {
		if (i > at) parts.push(text.slice(at, i));
		parts.push(
			<mark key={i} className="rounded-[3px] bg-[color-mix(in_srgb,var(--tint-orange)_30%,transparent)] text-inherit">
				{text.slice(i, i + needle.length)}
			</mark>,
		);
		at = i + needle.length;
	}
	parts.push(text.slice(at));
	return parts;
}

function ChunkRow({ c, q, site, onEdit, onDelete }: { c: KnowledgeChunk; q: string; site: Site; onEdit: () => void; onDelete: () => void }) {
	const [open, setOpen] = useState(false);
	const ref = refOf(c);
	const date = c.fetchedAt ?? c.updatedAt;
	const m = SOURCE_META[c.source];
	const title = c.source === "human" && typeof c.meta.title === "string" ? c.meta.title : null;
	const isNote = c.source === "human" && c.sourceRef === "note";
	const bodyId = useId();
	return (
		<li className="relative flex gap-3 px-3.5 py-2.5 transition-colors duration-100 hover:bg-card-hover before:pointer-events-none before:absolute before:end-0 before:start-[2.875rem] before:top-0 before:h-px before:bg-separator first:before:hidden">
			<span className="pt-px" title={m.label}>
				<Tile icon={m.icon} tint={m.tint} className="size-5 rounded-[5px] [&_svg]:size-3" />
				<span className="sr-only">{m.label}</span>
			</span>
			<div className="min-w-0 flex-1">
				<button type="button" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen((o) => !o)} className="block w-full rounded-[8px] text-start outline-none focus-visible:outline-2 focus-visible:outline-offset-4">
					{title ? <span className="block text-body font-medium text-foreground">{title}</span> : null}
					<span id={bodyId} className={cn("block max-w-[80ch] whitespace-pre-line break-words text-body text-foreground", !open && "line-clamp-2")}>
						<Highlight text={c.text} q={q} />
					</span>
				</button>
				<div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-footnote text-muted-foreground">
					<span>{m.label}</span>
					{ref ? (
						<>
							<span aria-hidden="true">·</span>
							{ref.href ? (
								<a href={ref.href} target="_blank" rel="noreferrer noopener" title={c.sourceRef ?? undefined} className="min-w-0 max-w-[28rem] truncate text-link hover:underline">
									{ref.text}
								</a>
							) : ref.pack ? (
								<Link to="/sites/$slug/knowledge/brand-pack" params={{ slug: site.slug }} className="text-link hover:underline">
									{ref.text}
								</Link>
							) : (
								<span className={cn("min-w-0 max-w-[28rem] truncate", ref.mono && "font-mono text-caption")} title={c.sourceRef ?? undefined}>
									{ref.text}
								</span>
							)}
						</>
					) : null}
					<span aria-hidden="true">·</span>
					<time className="tabular" dateTime={date} title={fullDate(date)}>
						{ago(date)}
					</time>
					{!c.evidential ? <Status className="h-[1.125rem] px-1.5 text-caption">Not used as evidence</Status> : null}
					{!c.embedded ? <span>Indexing</span> : null}
				</div>
			</div>
			{isNote ? (
				<div className="-me-1.5 -my-0.5 shrink-0">
					<Menu>
						<MenuTrigger render={<IconButton icon={MoreHorizontalIcon} label={`Note actions${title ? `: ${title}` : ""}`} />} />
						<MenuPopup align="end">
							<MenuItem icon={PencilEdit02Icon} onClick={onEdit}>
								Edit note
							</MenuItem>
							<MenuItem icon={Delete02Icon} tone="danger" onClick={onDelete}>
								Delete note
							</MenuItem>
						</MenuPopup>
					</Menu>
				</div>
			) : null}
		</li>
	);
}

function EmptyList({ q, filter, site, onClear, onAddNote }: { q: string; filter: Filter; site: Site; onClear: () => void; onAddNote: () => void }) {
	if (q)
		return (
			<EmptyState icon={Search01Icon} title={`No results for “${q}”`} action={<Button onClick={onClear}>Clear search</Button>}>
				Try a shorter word, or search every source.
			</EmptyState>
		);
	const text: Record<Filter, { title: string; body: string }> = {
		all: { title: "Nothing learned yet", body: `A crawl reads ${site.profile.domain} and fills this in.` },
		human: { title: "No notes yet", body: "Notes you add outrank everything the engine reads." },
		code: { title: "Nothing from the code yet", body: "Connect the repository, then read the code." },
		crawl: { title: "Nothing from the website yet", body: `Crawl ${site.profile.domain} to read it.` },
		agent: { title: "No agent learnings yet", body: "They're kept apart and never used as evidence." },
	};
	return (
		<EmptyState icon={SOURCE_META[filter].icon} title={text[filter].title} action={filter === "human" || filter === "all" ? <Button variant={filter === "human" ? "primary" : "secondary"} icon={Add01Icon} onClick={onAddNote}>Add note</Button> : undefined}>
			{text[filter].body}
		</EmptyState>
	);
}
