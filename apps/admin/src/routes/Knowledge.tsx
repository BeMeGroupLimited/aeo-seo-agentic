/**
 * Knowledge: what the engine knows about the site and where each piece came
 * from. One job: check and correct it. Counts by source filter the list;
 * search narrows it; operators add, edit and delete their own notes. The
 * brand pack lives one level deeper.
 */
import type { KnowledgeChunk, KnowledgeSource, Run, Site } from "@aeo/contracts";
import { KNOWLEDGE_SOURCES } from "@aeo/contracts";
import { keepPreviousData, useInfiniteQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { Modal } from "../components/Dialogs.tsx";
import { FieldError } from "../components/Form.tsx";
import { Tabs } from "../components/Tabs.tsx";
import { notify } from "../components/Toaster.tsx";
import { api, ApiRequestError } from "../lib/api.ts";
import { ago, fullDate, jobLabel, plural } from "../lib/format.ts";
import { keys, useBrandPack, useCurrentSite, useKnowledgeStatus } from "../lib/queries.ts";
import { useDocumentTitle } from "../lib/title.ts";
import { deferWithUndo, runLastUndo } from "../lib/undo.ts";
import { runErrorText, SOURCE_WORD } from "../lib/words.ts";
import "../styles/knowledge.css";

type Filter = "all" | KnowledgeSource;
const PAGE = 50;

export function Knowledge() {
	const { site, isPending, error } = useCurrentSite();
	useDocumentTitle("Knowledge", site?.profile.name);
	if (isPending) return <div className="page" aria-busy="true" />;
	if (!site)
		return (
			<div className="page">
				<div className="empty">
					<p className="empty-line">{error ? "Couldn't load this site. Check that the engine is running, then reload." : "This site doesn't exist."}</p>
				</div>
			</div>
		);
	return <KnowledgeScreen key={site.id} site={site} />;
}

function KnowledgeScreen({ site }: { site: Site }) {
	const qc = useQueryClient();
	const [params, setParams] = useSearchParams();
	const filter = ((KNOWLEDGE_SOURCES as readonly string[]).includes(params.get("source") ?? "") ? params.get("source") : "all") as Filter;
	const q = params.get("q") ?? "";
	const [search, setSearch] = useState(q);
	const status = useKnowledgeStatus(site.id);
	const pack = useBrandPack(site.id);
	const [noteOpen, setNoteOpen] = useState<{ chunk: KnowledgeChunk | null } | null>(null);
	const [hidden, setHidden] = useState<Set<string>>(new Set());

	// Debounced search into the URL.
	useEffect(() => {
		const t = setTimeout(() => {
			if (search.trim() === q) return;
			const next = new URLSearchParams(params);
			if (search.trim()) next.set("q", search.trim());
			else next.delete("q");
			setParams(next, { replace: true });
		}, 250);
		return () => clearTimeout(t);
	}, [search, q, params, setParams]);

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

	const counts = status.data?.counts;
	const all = counts ? counts.human + counts.code + counts.crawl + counts.agent : undefined;
	const setFilter = (f: Filter) => {
		const next = new URLSearchParams(params);
		if (f === "all") next.delete("source");
		else next.set("source", f);
		setParams(next, { replace: true });
	};

	const refreshAll = () => void qc.invalidateQueries({ queryKey: keys.knowledge(site.id) });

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
			onUndo: () =>
				setHidden((s) => {
					const n = new Set(s);
					n.delete(c.id);
					return n;
				}),
			onError: () => {
				notify("Couldn't delete the note. It's still there.");
				setHidden((s) => {
					const n = new Set(s);
					n.delete(c.id);
					return n;
				});
			},
		});
	};

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "u" || e.metaKey || e.ctrlKey || e.altKey) return;
			const t = e.target as HTMLElement | null;
			if (t?.closest("input, textarea, [role='dialog']")) return;
			runLastUndo();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);

	return (
		<div className="page knowledge-page">
			<header className="page-header">
				<h1 className="page-title">Knowledge</h1>
				<div className="page-actions">
					<Link className="btn btn-secondary" to={`/sites/${site.slug}/knowledge/brand-pack`}>
						Brand pack
						{pack.data?.brandPack?.status === "draft" ? <span className="btn-note">To approve</span> : null}
					</Link>
					<button className="btn btn-primary" type="button" onClick={() => setNoteOpen({ chunk: null })}>
						Add note
					</button>
				</div>
			</header>

			<SourcesStatus site={site} lastCrawl={status.data?.lastCrawl ?? null} lastCodeRead={status.data?.lastCodeRead ?? null} repoConnected={Boolean(status.data?.repo.connected)} loading={status.isPending} />

			<Tabs
				label="Source"
				idPrefix="kn-tab"
				value={filter}
				onChange={setFilter}
				items={[
					{ id: "all" as Filter, label: "All", count: all },
					...KNOWLEDGE_SOURCES.map((s) => ({ id: s as Filter, label: SOURCE_WORD[s], count: counts?.[s] })),
				]}
				trailing={
					<input
						className="input kn-search"
						type="search"
						placeholder="Search knowledge"
						aria-label="Search knowledge"
						value={search}
						spellCheck={false}
						onChange={(e) => setSearch(e.target.value)}
						onKeyDown={(e) => {
							if (e.key === "Escape" && search) {
								e.stopPropagation();
								setSearch("");
							}
						}}
					/>
				}
			/>

			<div id="kn-tab-panel" role="tabpanel" aria-labelledby={`kn-tab-${filter}`} aria-busy={list.isFetching ? true : undefined} data-stale={list.isPlaceholderData ? "" : undefined}>
				{list.isPending ? (
					<ul className="kn-list" aria-hidden="true">
						{[72, 54, 80, 61, 44].map((w, i) => (
							<li key={i} className="kn-row kn-skeleton">
								<span className="skeleton" style={{ width: `${w}%` }} />
								<span className="skeleton" style={{ width: "30%", marginTop: "0.5rem" }} />
							</li>
						))}
					</ul>
				) : list.error ? (
					<div className="empty">
						<p className="empty-line">Couldn't load knowledge. Check that the engine is running.</p>
						<button className="btn btn-secondary" type="button" onClick={() => list.refetch()}>
							Try again
						</button>
					</div>
				) : chunks.length === 0 ? (
					<EmptyList q={q} filter={filter} site={site} onClear={() => setSearch("")} onAddNote={() => setNoteOpen({ chunk: null })} />
				) : (
					<>
						{q && !list.isPlaceholderData ? (
							<p className="kn-found tabular">
								{total} {plural(total ?? 0, "match", "matches")} for “{q}”
							</p>
						) : null}
						<ul className="kn-list">
							{chunks.map((c) => (
								<ChunkRow key={c.id} c={c} onEdit={() => setNoteOpen({ chunk: c })} onDelete={() => remove(c)} />
							))}
						</ul>
						{list.hasNextPage ? (
							<div className="kn-more">
								<button className="btn btn-secondary" type="button" onClick={() => list.fetchNextPage()} disabled={list.isFetchingNextPage}>
									{list.isFetchingNextPage ? "Loading…" : `Show ${Math.min(PAGE, (total ?? 0) - chunks.length)} more`}
								</button>
							</div>
						) : null}
					</>
				)}
			</div>

			<NoteDialog
				site={site}
				state={noteOpen}
				onClose={() => setNoteOpen(null)}
				onSaved={(chunk, created) => {
					qc.setQueriesData<InfiniteData<{ chunks: KnowledgeChunk[]; total: number }>>({ queryKey: [...keys.knowledge(site.id), "chunks"] }, (d) =>
						d && !created ? { ...d, pages: d.pages.map((p) => ({ ...p, chunks: p.chunks.map((x) => (x.id === chunk.id ? chunk : x)) })) } : d,
					);
					refreshAll();
				}}
			/>
		</div>
	);
}

/** Last crawl and code read, each with Run now. Quiet: it's context, not the job. */
function SourcesStatus({ site, lastCrawl, lastCodeRead, repoConnected, loading }: { site: Site; lastCrawl: Run | null; lastCodeRead: Run | null; repoConnected: boolean; loading: boolean }) {
	const qc = useQueryClient();
	const [started, setStarted] = useState<Set<string>>(new Set());
	const run = async (job: "crawl" | "code-read") => {
		setStarted((s) => new Set(s).add(job));
		try {
			await api.runJob(site.id, job);
			notify(`${jobLabel(job)} started. New knowledge shows here when it finishes.`);
			void qc.invalidateQueries({ queryKey: keys.knowledgeStatus(site.id) });
			void qc.invalidateQueries({ queryKey: keys.runs(site.id) });
		} catch (err) {
			notify(err instanceof ApiRequestError && err.code === "budget_exceeded" ? "This month's budget is used up, so that can't run." : `Couldn't start ${jobLabel(job).toLowerCase()}. Try again.`);
		} finally {
			setTimeout(() => setStarted((s) => {
				const n = new Set(s);
				n.delete(job);
				return n;
			}), 1500);
		}
	};
	const line = (job: "crawl" | "code-read", r: Run | null) => {
		const label = job === "crawl" ? "Crawl" : "Code read";
		const at = r ? (r.finishedAt ?? r.startedAt ?? r.createdAt) : null;
		let text: string;
		if (!r) text = job === "code-read" && !repoConnected ? "No repository connected" : "Not run yet";
		else if (r.status === "running" || r.status === "queued") text = "Running now";
		else if (r.status === "failed" || r.status === "refused") text = `Failed ${ago(at!)}`;
		else text = ago(at!);
		const canRun = job === "crawl" || repoConnected;
		return (
			<div className="kn-source" key={job}>
				<span className="kn-source-label">{label}</span>
				<span className="kn-source-value" title={r && (r.status === "failed" || r.status === "refused") ? (runErrorText(r) ?? undefined) : at ? fullDate(at) : undefined}>
					{text}
				</span>
				{canRun ? (
					<button className="btn btn-quiet row-action" type="button" onClick={() => run(job)} disabled={started.has(job) || r?.status === "running" || r?.status === "queued"}>
						Run now
					</button>
				) : (
					<Link className="btn btn-quiet row-action" to={`/sites/${site.slug}/settings/repository`}>
						Connect repository
					</Link>
				)}
			</div>
		);
	};
	if (loading) return <div className="kn-sources" aria-busy="true" />;
	return (
		<div className="kn-sources" aria-label="Sources">
			{line("crawl", lastCrawl)}
			{line("code-read", lastCodeRead)}
		</div>
	);
}

function refOf(c: KnowledgeChunk): { text: string; href?: string } | null {
	if (!c.sourceRef || c.sourceRef === "note") return null;
	if (c.sourceRef === "brand-pack") return { text: "Brand pack" };
	if (/^https?:\/\//.test(c.sourceRef)) {
		try {
			const u = new URL(c.sourceRef);
			return { text: `${u.hostname.replace(/^www\./, "")}${u.pathname === "/" ? "" : u.pathname}`, href: c.sourceRef };
		} catch {
			return { text: c.sourceRef };
		}
	}
	return { text: c.sourceRef };
}

function ChunkRow({ c, onEdit, onDelete }: { c: KnowledgeChunk; onEdit: () => void; onDelete: () => void }) {
	const [open, setOpen] = useState(false);
	const ref = refOf(c);
	const date = c.fetchedAt ?? c.updatedAt;
	const title = typeof c.meta.title === "string" && c.source === "human" ? c.meta.title : null;
	const bodyId = useId();
	return (
		<li className="kn-row" data-open={open ? "" : undefined}>
			<button className="kn-open" type="button" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen((o) => !o)}>
				{title ? <span className="kn-note-title">{title}</span> : null}
				<span className="kn-text" id={bodyId}>
					{c.text}
				</span>
			</button>
			<div className="kn-meta">
				<span className="kn-source-word">{SOURCE_WORD[c.source]}</span>
				{ref ? (
					ref.href ? (
						<a className="kn-ref" href={ref.href} target="_blank" rel="noreferrer noopener" title={c.sourceRef ?? undefined}>
							{ref.text}
						</a>
					) : (
						<span className="kn-ref" title={c.sourceRef ?? undefined}>
							{ref.text}
						</span>
					)
				) : null}
				<time className="tabular" dateTime={date} title={fullDate(date)}>
					{ago(date)}
				</time>
				{!c.evidential ? <span>Not used as evidence</span> : null}
				{c.source === "human" && c.sourceRef === "note" ? (
					<span className="kn-actions">
						<button className="btn btn-quiet row-action" type="button" onClick={onEdit}>
							Edit
						</button>
						<button className="btn btn-quiet row-action" type="button" onClick={onDelete}>
							Delete
						</button>
					</span>
				) : null}
			</div>
		</li>
	);
}

function EmptyList({ q, filter, site, onClear, onAddNote }: { q: string; filter: Filter; site: Site; onClear: () => void; onAddNote: () => void }) {
	if (q)
		return (
			<div className="empty">
				<p className="empty-line">Nothing matches “{q}”.</p>
				<button className="btn btn-secondary" type="button" onClick={onClear}>
					Clear search
				</button>
			</div>
		);
	const text: Record<Filter, string> = {
		all: `Nothing learned yet. A crawl reads ${site.profile.domain} and fills this in.`,
		human: "No notes yet. Notes you add outrank everything the engine reads.",
		code: "Nothing from the code yet. Connect the repository, then run a code read.",
		crawl: `Nothing from the website yet. Run a crawl to read ${site.profile.domain}.`,
		agent: "No agent learnings yet. They're kept apart and never used as evidence.",
	};
	return (
		<div className="empty">
			<p className="empty-line">{text[filter]}</p>
			{filter === "human" ? (
				<button className="btn btn-secondary" type="button" onClick={onAddNote}>
					Add note
				</button>
			) : null}
		</div>
	);
}

function NoteDialog({ site, state, onClose, onSaved }: { site: Site; state: { chunk: KnowledgeChunk | null } | null; onClose: () => void; onSaved: (c: KnowledgeChunk, created: boolean) => void }) {
	const editing = state?.chunk ?? null;
	const [title, setTitle] = useState("");
	const [text, setText] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const textRef = useRef<HTMLTextAreaElement>(null);
	const titleId = useId();
	const textId = useId();

	useEffect(() => {
		if (!state) return;
		setTitle(typeof state.chunk?.meta.title === "string" ? state.chunk.meta.title : "");
		setText(state.chunk?.text ?? "");
		setError(null);
	}, [state]);

	const submit = async (e?: FormEvent) => {
		e?.preventDefault();
		if (!text.trim()) {
			setError("Write the note first.");
			textRef.current?.focus();
			return;
		}
		setBusy(true);
		try {
			const body = { text: text.trim(), ...(title.trim() ? { title: title.trim() } : {}) };
			const res = editing ? await api.editNote(site.id, editing.id, body) : await api.addNote(site.id, body);
			onSaved(res.chunk, !editing);
			notify(editing ? "Note saved" : "Note added. Writers use it from the next post.");
			onClose();
		} catch {
			setError("Couldn't save the note. Check your connection and try again.");
		} finally {
			setBusy(false);
		}
	};

	return (
		<Modal open={state !== null} onOpenChange={(o) => !o && onClose()} title={editing ? "Edit note" : "Add note"} wide>
			<form className="dialog-form" onSubmit={submit} noValidate>
				<div className="field">
					<label className="field-label" htmlFor={titleId}>
						Title
					</label>
					<input id={titleId} className="input" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder="Optional" />
				</div>
				<div className="field">
					<label className="field-label" htmlFor={textId}>
						Note
					</label>
					<textarea
						ref={textRef}
						id={textId}
						className="input textarea"
						rows={6}
						maxLength={4000}
						value={text}
						autoFocus={!("ontouchstart" in window)}
						aria-invalid={error ? true : undefined}
						aria-describedby={error ? `${textId}-error` : undefined}
						onChange={(e) => {
							setText(e.target.value);
							setError(null);
						}}
						onKeyDown={(e) => {
							if ((e.metaKey || e.ctrlKey) && e.key === "Enter") void submit();
						}}
					/>
					{error ? <FieldError id={`${textId}-error`}>{error}</FieldError> : null}
				</div>
				<div className="dialog-actions">
					<button className="btn btn-secondary" type="button" onClick={onClose}>
						Cancel
					</button>
					<button className="btn btn-primary" type="submit" disabled={busy}>
						{busy ? "Saving…" : editing ? "Save note" : "Add note"}
					</button>
				</div>
			</form>
		</Modal>
	);
}
