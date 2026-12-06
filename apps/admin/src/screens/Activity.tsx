/**
 * Activity: what the engine did and who changed what, newest first.
 *
 * The inbox layout of the owner's references: a list column split by muted day labels, and
 * on desktop the selected run or audit entry in full beside it. Every run row leads with
 * its job's tinted glyph (the same glyph as on Overview), so a scan reads "write, check,
 * research" before any text; a failure adds a red mark on the glyph, a status word and its
 * cause in red. The raw engine message, timestamps, model use and the run id live in the
 * detail pane. j/k or the arrow keys move the selection. On phones the list stands alone
 * and a run expands in place.
 */
import type { AuditEntry, Run, RunStatus, Site } from "@aeo/contracts";
import {
	Alert02Icon,
	BookOpen01Icon,
	Clock01Icon,
	CpuIcon,
	News01Icon,
	Search01Icon,
	SentIcon,
	Settings02Icon,
	UnfoldMoreIcon,
	ViewOffSlashIcon,
} from "@hugeicons/core-free-icons";
import { useInfiniteQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, buttonClass, Spinner } from "@/components/ui/button";
import { CopyLine } from "@/components/ui/copy-line";
import { Icon, type IconSvgElement } from "@/components/ui/icon";
import { Menu, MenuLabel, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@/components/ui/menu";
import { Page } from "@/components/ui/page";
import { Segmented } from "@/components/ui/segmented";
import { SplitPlaceholder, SplitView } from "@/components/ui/split";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { Tile, type Tint } from "@/components/ui/tile";
import { api } from "@/lib/api";
import { fullDate, jobLabel, money, plural, runStatus } from "@/lib/format";
import { jobGlyph } from "@/lib/glyphs";
import { FADE } from "@/lib/motion";
import { keys, runsRefetchInterval, useCurrentSite, useJobs, usePosts } from "@/lib/queries";
import { useDocumentTitle } from "@/lib/title";
import { DESKTOP, useMedia } from "@/lib/use-media";
import { cn } from "@/lib/utils";
import { actorWord, auditWords, duration, runErrorText, TRIGGER_WORD } from "@/lib/words";
import { describeRun } from "@/lib/run-story";

const route = getRouteApi("/_app/sites/$slug/activity");
const PAGE = 50;

export function Activity() {
	const { site, isPending, error } = useCurrentSite();
	useDocumentTitle("Activity", site?.profile.name);
	if (isPending) return <Page title="Activity" busy>{null}</Page>;
	if (!site)
		return (
			<Page title="Activity">
				{error ? <ErrorState what="this site" /> : <EmptyState title="This site doesn't exist">Pick another site from the sidebar.</EmptyState>}
			</Page>
		);
	return <ActivityScreen key={site.id} site={site} />;
}

function ActivityScreen({ site }: { site: Site }) {
	const search = route.useSearch();
	const navigate = route.useNavigate();
	const tab = search.tab === "audit" ? "audit" : "runs";
	const job = search.job ?? "";
	const status = search.status ?? "";
	const set = (next: { tab?: "audit"; job?: string; status?: RunStatus }) => void navigate({ search: next, replace: true });

	const controls = (
		<div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-background px-5 py-2.5 lg:sticky lg:top-[var(--toolbar-h)] lg:z-10">
			<Segmented
				label="Activity"
				size="sm"
				value={tab}
				onChange={(v) => set(v === "audit" ? { tab: "audit" } : {})}
				segments={[
					{ value: "runs", label: "Runs" },
					{ value: "audit", label: "Audit log" },
				]}
			/>
			{tab === "runs" ? (
				<div className="flex flex-wrap items-center gap-1.5">
					<JobFilter site={site} job={job} onChange={(v) => set({ ...(v ? { job: v } : {}), ...(status ? { status } : {}) })} />
					<StatusFilter status={status} onChange={(v) => set({ ...(job ? { job } : {}), ...(v ? { status: v } : {}) })} />
				</div>
			) : null}
		</div>
	);

	return (
		<Page title="Activity" subtitle={<span className="max-xl:hidden">What ran, and what changed.</span>} flush>
			{tab === "runs" ? (
				<Runs site={site} job={job} status={status} controls={controls} onStatus={(v) => set({ ...(job ? { job } : {}), status: v })} onClear={() => set({})} />
			) : (
				<Audit site={site} controls={controls} />
			)}
		</Page>
	);
}

/* ---------- filters: Apple pop-up buttons ---------- */

function PopUp({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }) {
	const current = options.find((o) => o.value === value) ?? options[0];
	return (
		<Menu>
			<MenuTrigger aria-label={`${label}: ${current?.label ?? ""}`} className={cn(buttonClass("secondary", "sm"), "gap-1 pe-2 data-[popup-open]:bg-fill", value && "border-transparent bg-selection text-link shadow-none hover:bg-selection")}>
				{current?.label}
				<Icon icon={UnfoldMoreIcon} size={13} strokeWidth={2} className="text-muted-foreground" />
			</MenuTrigger>
			<MenuPopup align="end">
				<MenuLabel>{label}</MenuLabel>
				<MenuRadioGroup value={value} onValueChange={(v) => onChange(String(v))}>
					{options.map((o) => (
						<MenuRadioItem key={o.value || "all"} value={o.value}>
							{o.label}
						</MenuRadioItem>
					))}
				</MenuRadioGroup>
			</MenuPopup>
		</Menu>
	);
}

function JobFilter({ site, job, onChange }: { site: Site; job: string; onChange: (v: string) => void }) {
	const jobs = useJobs(site.id);
	const names = [...new Set([...(jobs.data?.jobs.map((j) => j.name) ?? []), ...(job ? [job] : [])])].sort((a, b) => jobLabel(a).localeCompare(jobLabel(b)));
	return <PopUp label="Job" value={job} onChange={onChange} options={[{ value: "", label: "All jobs" }, ...names.map((n) => ({ value: n, label: jobLabel(n) }))]} />;
}

const STATUS_OPTIONS: { value: string; label: string }[] = [
	{ value: "", label: "Any status" },
	{ value: "failed", label: "Failed" },
	{ value: "refused", label: "Refused" },
	{ value: "running", label: "Running" },
	{ value: "queued", label: "Queued" },
	{ value: "succeeded", label: "Succeeded" },
];

function StatusFilter({ status, onChange }: { status: string; onChange: (v: RunStatus | "") => void }) {
	return <PopUp label="Status" value={status} onChange={(v) => onChange(v as RunStatus | "")} options={STATUS_OPTIONS} />;
}

/* ---------- day grouping ---------- */

const locale = typeof navigator === "undefined" ? "en" : navigator.language || "en";
const timeFmt = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" });
const dayFmt = new Intl.DateTimeFormat(locale, { weekday: "long", month: "long", day: "numeric" });
const dayYearFmt = new Intl.DateTimeFormat(locale, { month: "long", day: "numeric", year: "numeric" });
const rel = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
const num = new Intl.NumberFormat(locale);

const dayKey = (iso: string) => {
	const d = new Date(iso);
	return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};

function dayLabel(iso: string): string {
	const d = new Date(iso);
	const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
	const diff = Math.round((start(d) - start(new Date())) / 86_400_000);
	if (diff === 0 || diff === -1) {
		const w = rel.format(diff, "day");
		return w.charAt(0).toUpperCase() + w.slice(1);
	}
	return d.getFullYear() === new Date().getFullYear() ? dayFmt.format(d) : dayYearFmt.format(d);
}

function byDay<T>(items: T[], at: (t: T) => string): { key: string; label: string; items: T[] }[] {
	const out: { key: string; label: string; items: T[] }[] = [];
	for (const it of items) {
		const k = dayKey(at(it));
		const last = out[out.length - 1];
		if (last && last.key === k) last.items.push(it);
		else out.push({ key: k, label: dayLabel(at(it)), items: [it] });
	}
	return out;
}

function Time({ iso }: { iso: string }) {
	return (
		<time dateTime={iso} title={fullDate(iso)} className="tabular text-footnote text-muted-foreground">
			{timeFmt.format(new Date(iso))}
		</time>
	);
}

/** A muted day label between groups, like a mail client's date breaks. */
function DayHeader({ label, summary }: { label: string; summary?: ReactNode }) {
	return (
		<div className="flex items-baseline justify-between gap-3 px-5 pb-1 pt-3">
			<h2 className="text-footnote font-medium text-muted-foreground">{label}</h2>
			{summary}
		</div>
	);
}

/**
 * Desktop selection over a flat list of ids: the chosen one, or the first. j/k and the
 * arrow keys move it, scrolling the row into view.
 */
function useSelection(ids: string[], desktop: boolean, listRef: React.RefObject<HTMLElement | null>) {
	const [picked, setPicked] = useState<string | null>(null);
	const current = picked && ids.includes(picked) ? picked : desktop ? (ids[0] ?? null) : null;
	useEffect(() => {
		if (!desktop) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.metaKey || e.ctrlKey || e.altKey) return;
			if ((e.target as HTMLElement | null)?.closest("input, textarea, select, [role='dialog'], [role='menu'], [role='tablist']")) return;
			const step = e.key === "j" || e.key === "ArrowDown" ? 1 : e.key === "k" || e.key === "ArrowUp" ? -1 : 0;
			if (!step || ids.length === 0) return;
			e.preventDefault();
			const at = Math.max(0, current ? ids.indexOf(current) : 0);
			const next = ids[Math.min(ids.length - 1, Math.max(0, at + step))];
			if (!next) return;
			setPicked(next);
			listRef.current?.querySelector<HTMLElement>(`[data-row="${next}"]`)?.scrollIntoView({ block: "nearest" });
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [desktop, ids, current, listRef]);
	return [current, setPicked] as const;
}

/* ---------- runs ---------- */

const runAt = (r: Run) => r.finishedAt ?? r.startedAt ?? r.createdAt;
const isFailure = (r: Pick<Run, "status">) => r.status === "failed" || r.status === "refused";

function Runs({ site, job, status, controls, onStatus, onClear }: { site: Site; job: string; status: string; controls: ReactNode; onStatus: (s: RunStatus) => void; onClear: () => void }) {
	const q = useInfiniteQuery({
		queryKey: keys.activityRuns(site.id, job),
		queryFn: ({ pageParam }) => api.runsPage(site.id, { limit: PAGE, job: job || undefined, before: pageParam || undefined }),
		initialPageParam: "",
		getNextPageParam: (last) => (last.runs.length === PAGE ? last.runs[last.runs.length - 1]!.createdAt : undefined),
		staleTime: 2_000,
		refetchInterval: (query) => runsRefetchInterval(query.state.data?.pages[0]?.runs),
	});
	const all = useMemo(() => q.data?.pages.flatMap((p) => p.runs) ?? [], [q.data]);
	// Routine indexing runs (one per knowledge change) bury the runs that matter, so the full list
	// hides them; picking "Embed knowledge" in the job filter shows them.
	const runs = useMemo(() => all.filter((r) => (job || r.job !== "knowledge-embed") && (!status || r.status === status)), [all, job, status]);
	const dayAgo = Date.now() - 86_400_000;
	const recentFailures = all.filter((r) => isFailure(r) && Date.parse(runAt(r)) > dayAgo).length;
	const desktop = useMedia(DESKTOP);
	const listRef = useRef<HTMLDivElement>(null);
	const ids = useMemo(() => runs.map((r) => r.id), [runs]);
	const [selectedId, select] = useSelection(ids, desktop, listRef);
	const selected = runs.find((r) => r.id === selectedId);

	let body: ReactNode;
	if (q.isPending) body = <SkeletonRows label="Loading runs" count={8} />;
	else if (q.error) body = <ErrorState what="runs" onRetry={() => q.refetch()} retrying={q.isFetching} />;
	else if (runs.length === 0)
		body =
			job || status ? (
				<EmptyState icon={Clock01Icon} title="No runs match these filters" action={<Button onClick={onClear}>Show all runs</Button>}>
					Nothing {[status ? STATUS_OPTIONS.find((o) => o.value === status)?.label.toLowerCase() : null, job ? jobLabel(job).toLowerCase() : null].filter(Boolean).join(" ")} in the runs loaded so far. Pick another filter, or show every run.
				</EmptyState>
			) : (
				<EmptyState icon={Clock01Icon} title="No runs yet">
					Scheduled jobs start once the site is live. Start one now with Run job on the Overview.
				</EmptyState>
			);
	else
		body = (
			<div ref={listRef} className="pb-6">
				{recentFailures > 0 && status !== "failed" ? (
					<div role="status" className="mx-5 mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 rounded-lg bg-danger-fill py-1.5 pe-1.5 ps-2.5">
						<Icon icon={Alert02Icon} size={15} strokeWidth={2} className="text-danger" />
						<p className="min-w-0 flex-1 text-callout font-medium text-foreground">
							{recentFailures} {plural(recentFailures, "run", "runs")} didn't finish in the last 24 hours.
						</p>
						<Button size="sm" variant="plain" onClick={() => onStatus("failed")} className="text-danger hover:bg-danger-fill">
							Show failed runs
						</Button>
					</div>
				) : null}
				{byDay(runs, runAt).map((day) => (
					<section key={day.key} aria-label={day.label}>
						<DayHeader label={day.label} summary={<DaySummary runs={day.items} />} />
						<ul aria-label={`Runs, ${day.label}`} className="px-2">
							{day.items.map((r) => (
								<RunRow key={r.id} run={r} mode={desktop ? "select" : "expand"} selected={desktop && r.id === selectedId} onSelect={() => select(r.id)} />
							))}
						</ul>
					</section>
				))}
				{q.hasNextPage ? (
					<div className="flex justify-center pt-4">
						<Button size="sm" onClick={() => q.fetchNextPage()} busy={q.isFetchingNextPage}>
							{q.isFetchingNextPage ? "Loading" : "Show older runs"}
						</Button>
					</div>
				) : all.length > 0 ? (
					<p className="pt-4 text-center text-footnote text-muted-foreground">That's every run for this site.</p>
				) : null}
			</div>
		);

	return (
		<SplitView
			listLabel="Runs"
			detailLabel="Run"
			list={
				<>
					{controls}
					{body}
				</>
			}
			detail={selected ? <RunPane key={selected.id} run={selected} /> : <SplitPlaceholder>{q.isPending ? "Loading runs…" : "Pick a run to see what happened."}</SplitPlaceholder>}
		/>
	);
}

/** The day's count and spend, from the runs shown. */
function DaySummary({ runs }: { runs: Run[] }) {
	const cost = runs.reduce((sum, r) => sum + r.costUsd, 0);
	const failed = runs.filter(isFailure).length;
	return (
		<p className="tabular text-footnote text-muted-foreground">
			{runs.length} {plural(runs.length, "run", "runs")}
			{failed ? <span className="text-danger">, {failed} failed</span> : null}
			{cost > 0 ? `, ${money(cost)}` : null}
		</p>
	);
}

/** The job's glyph, with a small mark in the corner when the run needs a look. */
function RunGlyph({ run, size = "sm" }: { run: Run; size?: "sm" | "md" }) {
	const g = jobGlyph(run.job);
	const mark = isFailure(run) ? (
		<span className={cn("absolute -bottom-1 -end-1 inline-flex size-3.5 items-center justify-center rounded-full ring-2 ring-background", run.status === "failed" ? "bg-danger" : "bg-warning")}>
			<span className="h-[7px] w-[2px] rounded-full bg-white" />
		</span>
	) : run.status === "running" ? (
		<span className="absolute -bottom-1 -end-1 inline-flex size-3.5 items-center justify-center rounded-full bg-background text-link">
			<Spinner className="size-3" />
		</span>
	) : run.status === "queued" ? (
		<span className="absolute -bottom-1 -end-1 inline-flex size-3.5 items-center justify-center rounded-full bg-background text-muted-foreground">
			<Icon icon={Clock01Icon} size={11} strokeWidth={2.25} />
		</span>
	) : null;
	return (
		<span aria-hidden="true" className="relative inline-flex shrink-0">
			<Tile icon={g.icon} tint={isFailure(run) ? "gray" : g.tint} size={size} />
			{mark}
		</span>
	);
}

function RunRow({ run, mode, selected, onSelect }: { run: Run; mode: "select" | "expand"; selected: boolean; onSelect: () => void }) {
	const [open, setOpen] = useState(false);
	const s = runStatus(run);
	const err = runErrorText(run);
	const d = duration(run);
	const detailId = useId();
	const posts = usePosts(run.siteId);
	const story = describeRun(run, (id) => posts.data?.posts.find((p) => p.id === id)?.title ?? undefined);
	const meta = [TRIGGER_WORD[run.trigger], d === "0 s" ? null : d, run.costUsd > 0 ? money(run.costUsd) : null].filter(Boolean).join(" · ");
	const press = mode === "select" ? { "aria-current": selected ? ("true" as const) : undefined, onClick: onSelect } : { "aria-expanded": open, "aria-controls": detailId, onClick: () => setOpen((o) => !o) };
	return (
		<li data-row={run.id}>
			<button
				type="button"
				{...press}
				className={cn(
					"flex w-full items-start gap-3 rounded-lg px-3 py-2 text-start outline-none transition-colors duration-100 focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:py-2.5",
					selected ? "bg-selection" : "hover:bg-fill",
					mode === "expand" && open && "bg-fill",
				)}
			>
				<span className="flex h-5 shrink-0 items-center">
					<RunGlyph run={run} />
				</span>
				<span className="min-w-0 flex-1">
					<span className="flex items-center gap-2">
						<span className="truncate text-body font-medium text-foreground">{jobLabel(run.job)}</span>
						{run.status !== "succeeded" ? <Status tone={s.tone}>{s.word}</Status> : <span className="sr-only">{s.word}</span>}
					</span>
					{err ? (
						<span className={cn("mt-0.5 block text-callout text-danger", mode === "select" && "truncate")}>{err}</span>
					) : story ? (
						<span className={cn("mt-0.5 block text-callout", story.tone === "warning" ? "text-warning" : "text-foreground/80", mode === "select" && "truncate")} title={story.text}>
							{story.text}
						</span>
					) : null}
					<span className="mt-0.5 block truncate text-footnote text-muted-foreground">{meta}</span>
				</span>
				<span className="flex h-5 shrink-0 items-center">
					<Time iso={runAt(run)} />
				</span>
			</button>
			{mode === "expand" ? (
				<AnimatePresence initial={false}>
					{open ? (
						<motion.div id={detailId} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.1 } }} transition={FADE} className="px-2.5 pb-3 pt-1">
							<RunFacts run={run} />
						</motion.div>
					) : null}
				</AnimatePresence>
			) : null}
		</li>
	);
}

/** The selected run, in full. */
function RunPane({ run }: { run: Run }) {
	const s = runStatus(run);
	const err = runErrorText(run);
	const posts = usePosts(run.siteId);
	const story = err ? null : describeRun(run, (id) => posts.data?.posts.find((p) => p.id === id)?.title ?? undefined);
	return (
		<article aria-label="Selected run" className="max-w-[46rem] px-8 pb-16 pt-6">
			<div className="flex items-center gap-3">
				<RunGlyph run={run} size="md" />
				<div className="min-w-0 flex-1">
					<h2 className="text-title text-foreground">{jobLabel(run.job)}</h2>
					<p className="text-footnote text-muted-foreground">
						{TRIGGER_WORD[run.trigger]} · <time dateTime={runAt(run)}>{fullDate(runAt(run))}</time>
					</p>
				</div>
				<Status tone={s.tone}>{s.word}</Status>
			</div>
			{story ? <p className={cn("mt-5 text-body", story.tone === "warning" ? "text-warning" : "text-foreground")}>{story.text}.</p> : null}
			{err ? (
				<div className="mt-5 flex items-start gap-2.5 rounded-lg bg-danger-fill px-3 py-2.5">
					<Icon icon={Alert02Icon} size={16} strokeWidth={2} className="mt-px shrink-0 text-danger" />
					<p className="text-callout text-foreground">{err}</p>
				</div>
			) : null}
			<div className="mt-6">
				<RunFacts run={run} wide />
			</div>
		</article>
	);
}

/**
 * What the run did: engine message (mono), times, model use and cost, attempts, run id.
 * Used in the desktop pane and in the phone's inline expand.
 */
function RunFacts({ run, wide }: { run: Run; wide?: boolean }) {
	const lines: { term: string; value: ReactNode; mono?: boolean }[] = [];
	if (run.errorCode) lines.push({ term: "Code", value: run.errorCode, mono: true });
	lines.push({ term: "Started", value: run.startedAt ? fullDate(run.startedAt) : "Not started" });
	if (run.finishedAt) lines.push({ term: "Finished", value: fullDate(run.finishedAt) });
	const d = duration(run);
	if (d) lines.push({ term: "Took", value: d });
	lines.push({ term: "Attempts", value: run.attempts });
	if (run.costUsd > 0) lines.push({ term: "Cost", value: money(run.costUsd) });
	const tokens = run.inputTokens + run.outputTokens + run.cacheReadTokens + run.cacheWriteTokens;
	return (
		<div className="space-y-5">
			{run.error ? (
				<div>
					<p className="mb-1.5 text-footnote font-medium text-muted-foreground">Engine message</p>
					<pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-card-nested px-3 py-2.5 font-mono text-footnote leading-relaxed text-foreground">{run.error}</pre>
				</div>
			) : null}
			<dl className={cn("divide-y divide-separator overflow-hidden rounded-group bg-card-nested", !wide && "bg-card")}>
				{lines.map((l) => (
					<div key={l.term} className="flex min-h-10 items-center gap-4 px-3.5 py-2 text-callout">
						<dt className="w-24 shrink-0 text-muted-foreground">{l.term}</dt>
						<dd className={cn("min-w-0 flex-1 tabular text-foreground", l.mono && "font-mono text-footnote")}>{l.value}</dd>
					</div>
				))}
			</dl>
			{tokens > 0 ? <ModelUse run={run} total={tokens} /> : null}
			<div>
				<p className="mb-1.5 text-footnote font-medium text-muted-foreground">Run ID</p>
				<CopyLine text={run.id} label="Copy run ID" />
			</div>
		</div>
	);
}

/** Where the run's tokens went, as one proportional bar with a legend: real counts only. */
function ModelUse({ run, total }: { run: Run; total: number }) {
	// Shades of the text colour, darkest for what costs most: colour is saved for states.
	const parts: { label: string; n: number; shade: number }[] = [
		{ label: "Input", n: run.inputTokens, shade: 85 },
		{ label: "Output", n: run.outputTokens, shade: 60 },
		{ label: "Cache read", n: run.cacheReadTokens, shade: 38 },
		{ label: "Cache write", n: run.cacheWriteTokens, shade: 22 },
	];
	const shown = parts.filter((p) => p.n > 0);
	return (
		<div>
			<p className="mb-1.5 text-footnote font-medium text-muted-foreground">
				Model use: {num.format(total)} tokens{run.webSearches ? `, ${run.webSearches} web ${plural(run.webSearches, "search", "searches")}` : ""}
			</p>
			<div className="flex h-2 overflow-hidden rounded-full bg-fill" role="img" aria-label={shown.map((p) => `${p.label} ${num.format(p.n)}`).join(", ")}>
				{shown.map((p) => (
					<span key={p.label} style={{ flex: p.n, background: `color-mix(in srgb, var(--foreground) ${p.shade}%, transparent)` }} />
				))}
			</div>
			<ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-footnote text-muted-foreground">
				{shown.map((p) => (
					<li key={p.label} className="inline-flex items-center gap-1.5">
						<span aria-hidden="true" className="size-2 rounded-full" style={{ background: `color-mix(in srgb, var(--foreground) ${p.shade}%, transparent)` }} />
						{p.label} <span className="tabular text-foreground">{num.format(p.n)}</span>
					</li>
				))}
			</ul>
		</div>
	);
}

/* ---------- audit log ---------- */

/** A glyph per kind of change, so the log scans by what happened. */
function auditGlyph(action: string): { icon: IconSvgElement; tint: Tint } {
	if (action === "post.published" || action === "post.released") return { icon: SentIcon, tint: "green" };
	if (action === "post.unpublished" || action === "post.noindexed") return { icon: ViewOffSlashIcon, tint: "gray" };
	if (action.startsWith("post.")) return { icon: News01Icon, tint: "pink" };
	if (action.startsWith("keyword.")) return { icon: Search01Icon, tint: "orange" };
	if (action.startsWith("knowledge.") || action.startsWith("brand-pack.")) return { icon: BookOpen01Icon, tint: "indigo" };
	if (action.startsWith("site.") || action.startsWith("secret.")) return { icon: Settings02Icon, tint: "gray" };
	return { icon: CpuIcon, tint: "gray" };
}

function Audit({ site, controls }: { site: Site; controls: ReactNode }) {
	const q = useInfiniteQuery({
		queryKey: keys.audit(site.id),
		queryFn: ({ pageParam }) => api.audit(site.id, { limit: PAGE, before: pageParam || undefined }),
		initialPageParam: "",
		getNextPageParam: (last) => (last.entries.length === PAGE ? last.entries[last.entries.length - 1]!.createdAt : undefined),
		staleTime: 10_000,
	});
	const posts = usePosts(site.id);
	const runs = useInfiniteQuery({
		queryKey: keys.activityRuns(site.id, ""),
		queryFn: ({ pageParam }) => api.runsPage(site.id, { limit: PAGE, before: pageParam || undefined }),
		initialPageParam: "",
		getNextPageParam: (last) => (last.runs.length === PAGE ? last.runs[last.runs.length - 1]!.createdAt : undefined),
		staleTime: 10_000,
	});
	const titles = useMemo(() => new Map((posts.data?.posts ?? []).map((p) => [p.id, p.title])), [posts.data]);
	const runsById = useMemo(() => new Map((runs.data?.pages.flatMap((p) => p.runs) ?? []).map((r) => [r.id, r])), [runs.data]);
	const entries = useMemo(() => q.data?.pages.flatMap((p) => p.entries) ?? [], [q.data]);
	const desktop = useMedia(DESKTOP);
	const listRef = useRef<HTMLDivElement>(null);
	const ids = useMemo(() => entries.map((e) => e.id), [entries]);
	const [selectedId, select] = useSelection(ids, desktop, listRef);
	const selected = entries.find((e) => e.id === selectedId);
	const titleOf = (e: AuditEntry) => (e.subjectType === "post" && e.subjectId ? (titles.get(e.subjectId) ?? null) : null);

	let body: ReactNode;
	if (q.isPending) body = <SkeletonRows label="Loading the audit log" count={8} />;
	else if (q.error) body = <ErrorState what="the audit log" onRetry={() => q.refetch()} retrying={q.isFetching} />;
	else if (entries.length === 0)
		body = (
			<EmptyState icon={Clock01Icon} title="Nothing recorded yet">
				Publishing, unpublishing and settings changes show up here, with who made them.
			</EmptyState>
		);
	else
		body = (
			<div ref={listRef} className="pb-6">
				{byDay(entries, (e) => e.createdAt).map((day) => (
					<section key={day.key} aria-label={day.label}>
						<DayHeader label={day.label} />
						<ul aria-label={`Audit log, ${day.label}`} className="px-2">
							{day.items.map((e) => (
								<AuditRow key={e.id} e={e} site={site} title={titleOf(e)} job={e.runId ? (runsById.get(e.runId)?.job ?? null) : null} selected={desktop && e.id === selectedId} onSelect={desktop ? () => select(e.id) : undefined} />
							))}
						</ul>
					</section>
				))}
				{q.hasNextPage ? (
					<div className="flex justify-center pt-4">
						<Button size="sm" onClick={() => q.fetchNextPage()} busy={q.isFetchingNextPage}>
							{q.isFetchingNextPage ? "Loading" : "Show older entries"}
						</Button>
					</div>
				) : null}
			</div>
		);

	return (
		<SplitView
			listLabel="Audit log"
			detailLabel="Change"
			list={
				<>
					{controls}
					{body}
				</>
			}
			detail={
				selected ? (
					<AuditPane key={selected.id} e={selected} site={site} title={titleOf(selected)} run={selected.runId ? (runsById.get(selected.runId) ?? null) : null} />
				) : (
					<SplitPlaceholder>{q.isPending ? "Loading the audit log…" : "Pick an entry to see what changed."}</SplitPlaceholder>
				)
			}
		/>
	);
}

/**
 * One change. On desktop the whole row selects it (the post link lives in the pane); on
 * phones the row is plain text with the post link inline, as before.
 */
function AuditRow({ e, site, title, job, selected, onSelect }: { e: AuditEntry; site: Site; title: string | null; job: string | null; selected: boolean; onSelect?: () => void }) {
	const isPost = e.subjectType === "post" && e.subjectId;
	const g = auditGlyph(e.action);
	const who = actorWord(e.actor);
	const meta = (
		<>
			{who}
			{e.runId ? <> · {job ? `${jobLabel(job)} run` : "a run"}</> : null}
		</>
	);
	const glyph = (
		<span className="flex h-5 shrink-0 items-center">
			<Tile icon={g.icon} tint={g.tint} />
		</span>
	);
	if (onSelect)
		return (
			<li data-row={e.id}>
				<button
					type="button"
					aria-current={selected ? "true" : undefined}
					onClick={onSelect}
					className={cn("flex w-full items-start gap-3 rounded-lg px-3 py-2 text-start outline-none transition-colors duration-100 focus-visible:outline-2 focus-visible:-outline-offset-2", selected ? "bg-selection" : "hover:bg-fill")}
				>
					{glyph}
					<span className="min-w-0 flex-1">
						<span className="block truncate text-body text-foreground">
							{auditWords(e)}
							{isPost ? <span className="text-muted-foreground">{title ? ` “${title}”` : " a post"}</span> : null}
						</span>
						<span className="mt-0.5 block truncate text-footnote text-muted-foreground">{meta}</span>
					</span>
					<span className="flex h-5 shrink-0 items-center">
						<Time iso={e.createdAt} />
					</span>
				</button>
			</li>
		);
	return (
		<li data-row={e.id} className="flex items-start gap-3 rounded-lg px-3 py-2">
			{glyph}
			<div className="min-w-0 flex-1">
				<p className="text-body text-foreground">
					{auditWords(e)}
					{isPost ? (
						<>
							{" "}
							<Link to="/sites/$slug/posts/$postId" params={{ slug: site.slug, postId: e.subjectId! }} className="text-link underline-offset-2 hover:underline">
								{title ? `“${title}”` : "a post"}
							</Link>
						</>
					) : null}
				</p>
				<p className="mt-0.5 truncate text-footnote text-muted-foreground">{meta}</p>
			</div>
			<span className="flex h-5 shrink-0 items-center">
				<Time iso={e.createdAt} />
			</span>
		</li>
	);
}

/** The selected change: who, what, when, the post it touched and the run behind it. */
function AuditPane({ e, site, title, run }: { e: AuditEntry; site: Site; title: string | null; run: Run | null }) {
	const g = auditGlyph(e.action);
	const who = actorWord(e.actor);
	const byPerson = e.actor.startsWith("operator:");
	const isPost = e.subjectType === "post" && e.subjectId;
	return (
		<article aria-label="Selected change" className="max-w-[46rem] px-8 pb-16 pt-6">
			<div className="flex items-center gap-3">
				<Tile icon={g.icon} tint={g.tint} size="md" />
				<div className="min-w-0 flex-1">
					<h2 className="text-title text-foreground">{auditWords(e)}</h2>
					<p className="text-footnote text-muted-foreground">
						<time dateTime={e.createdAt}>{fullDate(e.createdAt)}</time>
					</p>
				</div>
			</div>
			<dl className="mt-6 divide-y divide-separator overflow-hidden rounded-group bg-card-nested">
				<div className="flex min-h-11 items-center gap-4 px-3.5 py-2 text-callout">
					<dt className="w-24 shrink-0 text-muted-foreground">By</dt>
					<dd className="flex min-w-0 flex-1 items-center gap-2 text-foreground">
						<span aria-hidden="true" className={cn("inline-flex size-6 shrink-0 items-center justify-center rounded-full text-caption font-semibold uppercase", byPerson ? "bg-selection text-link" : "bg-fill-strong text-muted-foreground")}>
							{byPerson ? who.charAt(0) : <Icon icon={CpuIcon} size={13} strokeWidth={2} />}
						</span>
						<span className="truncate">{who}</span>
					</dd>
				</div>
				{isPost ? (
					<div className="flex min-h-11 items-center gap-4 px-3.5 py-2 text-callout">
						<dt className="w-24 shrink-0 text-muted-foreground">Post</dt>
						<dd className="min-w-0 flex-1">
							<Link to="/sites/$slug/posts/$postId" params={{ slug: site.slug, postId: e.subjectId! }} className="text-link underline-offset-2 hover:underline">
								{title ? `“${title}”` : "Open the post"}
							</Link>
						</dd>
					</div>
				) : e.subjectType ? (
					<div className="flex min-h-11 items-center gap-4 px-3.5 py-2 text-callout">
						<dt className="w-24 shrink-0 text-muted-foreground">Changed</dt>
						<dd className="min-w-0 flex-1 truncate text-foreground">{e.subjectType.charAt(0).toUpperCase() + e.subjectType.slice(1).replaceAll("-", " ")}</dd>
					</div>
				) : null}
				{e.runId ? (
					<div className="flex min-h-11 items-center gap-4 px-3.5 py-2 text-callout">
						<dt className="w-24 shrink-0 text-muted-foreground">Run</dt>
						<dd className="flex min-w-0 flex-1 items-center gap-2 text-foreground">
							{run ? (
								<>
									<RunGlyph run={run} />
									<span className="truncate">
										{jobLabel(run.job)} · {runStatus(run).word.toLowerCase()}, <time dateTime={runAt(run)}>{fullDate(runAt(run))}</time>
									</span>
								</>
							) : (
								<span className="text-muted-foreground">A run not in the recent list</span>
							)}
						</dd>
					</div>
				) : null}
			</dl>
			<AuditDetails detail={e.detail} />
			{e.runId ? (
				<div className="mt-5">
					<p className="mb-1.5 text-footnote font-medium text-muted-foreground">Run ID</p>
					<CopyLine text={e.runId} label="Copy run ID" />
				</div>
			) : null}
		</article>
	);
}

const DETAIL_WORD: Record<string, string> = { from: "From", to: "To", failingGates: "Failing checks", storeId: "Store ID", url: "Page", fromScore: "Score before", takenBy: "Taken by" };

/** The entry's recorded details, as the engine wrote them: field names in words, values as they are. */
function AuditDetails({ detail }: { detail: unknown }) {
	if (!detail || typeof detail !== "object" || Array.isArray(detail)) return null;
	const entries = Object.entries(detail as Record<string, unknown>).filter(([, v]) => v !== null && v !== undefined && v !== "");
	if (entries.length === 0) return null;
	const word = (k: string) => DETAIL_WORD[k] ?? (k.charAt(0).toUpperCase() + k.slice(1).replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase());
	const value = (v: unknown): ReactNode => {
		if (typeof v === "string") return /^https?:\/\//.test(v) ? (
			<a href={v} target="_blank" rel="noreferrer noopener" className="break-all text-link hover:underline">
				{v}
			</a>
		) : (
			<span className="break-words">{v.replaceAll("_", " ")}</span>
		);
		if (typeof v === "number") return <span className="tabular">{num.format(v)}</span>;
		if (typeof v === "boolean") return v ? "Yes" : "No";
		if (Array.isArray(v) && v.every((x) => typeof x !== "object")) return v.length ? v.map(String).join(", ") : "None";
		return <code className="break-all font-mono text-footnote">{JSON.stringify(v)}</code>;
	};
	return (
		<div className="mt-5">
			<p className="mb-1.5 text-footnote font-medium text-muted-foreground">Recorded details</p>
			<dl className="divide-y divide-separator overflow-hidden rounded-group bg-card-nested">
				{entries.slice(0, 10).map(([k, v]) => (
					<div key={k} className="flex min-h-10 items-center gap-4 px-3.5 py-2 text-callout">
						<dt className="w-28 shrink-0 text-muted-foreground">{word(k)}</dt>
						<dd className="min-w-0 flex-1 text-foreground">{value(v)}</dd>
					</div>
				))}
			</dl>
		</div>
	);
}
