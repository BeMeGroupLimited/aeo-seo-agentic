/**
 * Activity: what the engine did and who changed what, newest first, in one list split by
 * muted day labels, like a mail client's message column. Each run leads with a small glyph
 * for its state, so a failure stands out in a scan; its cause reads as a plain sentence in
 * red under the job, and the raw engine message is one click deeper. The audit log names
 * the post and the run behind each change.
 */
import type { AuditEntry, Run, RunStatus, Site } from "@aeo/contracts";
import { Alert02Icon, Clock01Icon, CpuIcon, Tick02Icon, UnfoldMoreIcon } from "@hugeicons/core-free-icons";
import { useInfiniteQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { AnimatePresence, motion } from "motion/react";
import { useId, useMemo, useState, type ReactNode } from "react";
import { Button, buttonClass, Spinner } from "@/components/ui/button";
import { CopyLine } from "@/components/ui/copy-line";
import { Group } from "@/components/ui/group";
import { Icon, type IconSvgElement } from "@/components/ui/icon";
import { Menu, MenuLabel, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@/components/ui/menu";
import { Page } from "@/components/ui/page";
import { Segmented } from "@/components/ui/segmented";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { api } from "@/lib/api";
import { fullDate, jobLabel, money, plural, runStatus } from "@/lib/format";
import { FADE } from "@/lib/motion";
import { keys, runsRefetchInterval, useCurrentSite, useJobs, usePosts } from "@/lib/queries";
import { useDocumentTitle } from "@/lib/title";
import { cn } from "@/lib/utils";
import { actorWord, auditWords, duration, runErrorText, TRIGGER_WORD } from "@/lib/words";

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

	return (
		<Page title="Activity" subtitle="What ran, and what changed." width="default">
			<div className="mb-4 flex flex-wrap items-center justify-between gap-3">
				<Segmented
					label="Activity"
					value={tab}
					onChange={(v) => set(v === "audit" ? { tab: "audit" } : {})}
					segments={[
						{ value: "runs", label: "Runs" },
						{ value: "audit", label: "Audit log" },
					]}
				/>
				{tab === "runs" ? (
					<div className="flex flex-wrap items-center gap-2">
						<JobFilter site={site} job={job} onChange={(v) => set({ ...(v ? { job: v } : {}), ...(status ? { status } : {}) })} />
						<StatusFilter status={status} onChange={(v) => set({ ...(job ? { job } : {}), ...(v ? { status: v } : {}) })} />
					</div>
				) : null}
			</div>
			{tab === "runs" ? <Runs site={site} job={job} status={status} onStatus={(v) => set({ ...(job ? { job } : {}), status: v })} onClear={() => set({})} /> : <Audit site={site} />}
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

/* ---------- runs ---------- */

const runAt = (r: Run) => r.finishedAt ?? r.startedAt ?? r.createdAt;

function Runs({ site, job, status, onStatus, onClear }: { site: Site; job: string; status: string; onStatus: (s: RunStatus) => void; onClear: () => void }) {
	const q = useInfiniteQuery({
		queryKey: keys.activityRuns(site.id, job),
		queryFn: ({ pageParam }) => api.runsPage(site.id, { limit: PAGE, job: job || undefined, before: pageParam || undefined }),
		initialPageParam: "",
		getNextPageParam: (last) => (last.runs.length === PAGE ? last.runs[last.runs.length - 1]!.createdAt : undefined),
		staleTime: 2_000,
		refetchInterval: (query) => runsRefetchInterval(query.state.data?.pages[0]?.runs),
	});
	const all = q.data?.pages.flatMap((p) => p.runs) ?? [];
	const runs = all.filter((r) => !status || r.status === status);
	const dayAgo = Date.now() - 86_400_000;
	const recentFailures = all.filter((r) => (r.status === "failed" || r.status === "refused") && Date.parse(runAt(r)) > dayAgo).length;

	if (q.isPending)
		return (
			<Group>
				<SkeletonRows label="Loading runs" count={6} />
			</Group>
		);
	if (q.error)
		return (
			<Group>
				<ErrorState what="runs" onRetry={() => q.refetch()} retrying={q.isFetching} />
			</Group>
		);
	if (runs.length === 0)
		return (
			<Group>
				{job || status ? (
					<EmptyState icon={Clock01Icon} title="No runs match these filters" action={<Button onClick={onClear}>Show all runs</Button>}>
						Nothing {[status ? STATUS_OPTIONS.find((o) => o.value === status)?.label.toLowerCase() : null, job ? jobLabel(job).toLowerCase() : null].filter(Boolean).join(" ")} in the runs loaded so far. Pick another filter, or show every run.
					</EmptyState>
				) : (
					<EmptyState icon={Clock01Icon} title="No runs yet">
						Scheduled jobs start once the site is live. Start one now with Run job on the Overview.
					</EmptyState>
				)}
			</Group>
		);

	return (
		<div className="space-y-4">
			{recentFailures > 0 && status !== "failed" ? (
				<div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-[color-mix(in_srgb,var(--danger)_22%,transparent)] bg-danger-fill py-1.5 pe-1.5 ps-3">
					<Icon icon={Alert02Icon} size={16} strokeWidth={2} className="text-danger" />
					<p className="min-w-0 flex-1 text-callout font-medium text-foreground">
						{recentFailures} {plural(recentFailures, "run", "runs")} didn't finish in the last 24 hours.
					</p>
					<Button size="sm" variant="plain" onClick={() => onStatus("failed")} className="text-danger hover:bg-danger-fill">
						Show failed runs
					</Button>
				</div>
			) : null}
			<div className="surface overflow-hidden">
				{byDay(runs, runAt).map((day) => (
					<section key={day.key} aria-label={day.label}>
						<DayHeader label={day.label} summary={<DaySummary runs={day.items} />} />
						<ul aria-label={`Runs, ${day.label}`}>
							{day.items.map((r) => (
								<RunRow key={r.id} run={r} />
							))}
						</ul>
					</section>
				))}
			</div>
			{q.hasNextPage ? (
				<div className="flex justify-center">
					<Button onClick={() => q.fetchNextPage()} busy={q.isFetchingNextPage}>
						{q.isFetchingNextPage ? "Loading" : "Show older runs"}
					</Button>
				</div>
			) : all.length > 0 ? (
				<p className="text-center text-footnote text-muted-foreground">That's every run for this site.</p>
			) : null}
		</div>
	);
}

/** A muted day label inside the list, on the sidebar's grey, like a mail client's date breaks. */
function DayHeader({ label, summary }: { label: string; summary?: ReactNode }) {
	return (
		<div className="flex items-baseline justify-between gap-3 border-b border-separator bg-sidebar px-3.5 pb-1.5 pt-2.5 [section+section_&]:border-t">
			<h2 className="text-callout font-medium text-muted-foreground">{label}</h2>
			{summary}
		</div>
	);
}

/** The day's count and spend, from the runs shown. */
function DaySummary({ runs }: { runs: Run[] }) {
	const cost = runs.reduce((sum, r) => sum + r.costUsd, 0);
	const failed = runs.filter((r) => r.status === "failed" || r.status === "refused").length;
	return (
		<p className="tabular text-footnote text-muted-foreground">
			{runs.length} {plural(runs.length, "run", "runs")}
			{failed ? <span className="text-danger">, {failed} failed</span> : null}
			{cost > 0 ? `, ${money(cost)}` : null}
		</p>
	);
}

const STATE_GLYPH: Record<RunStatus, { icon?: IconSvgElement; box: string }> = {
	succeeded: { icon: Tick02Icon, box: "text-success" },
	failed: { icon: Alert02Icon, box: "text-danger" },
	refused: { icon: Alert02Icon, box: "text-warning" },
	running: { box: "text-link" },
	queued: { icon: Clock01Icon, box: "text-muted-foreground" },
};

function StateGlyph({ status }: { status: RunStatus }) {
	const g = STATE_GLYPH[status];
	return (
		<span aria-hidden="true" className={cn("inline-flex size-5 shrink-0 items-center justify-center", g.box)}>
		{g.icon ? <Icon icon={g.icon} size={16} strokeWidth={2} /> : <Spinner className="size-3.5" />}
		</span>
	);
}

const rowHairline = "relative before:pointer-events-none before:absolute before:end-0 before:start-[2.75rem] before:top-0 before:h-px before:bg-separator first:before:hidden";

function RunRow({ run }: { run: Run }) {
	const [open, setOpen] = useState(false);
	const s = runStatus(run);
	const err = runErrorText(run);
	const d = duration(run);
	const detailId = useId();
	const meta = [TRIGGER_WORD[run.trigger], d, run.costUsd > 0 ? money(run.costUsd) : null].filter(Boolean).join(" · ");
	return (
		<li className={rowHairline}>
			<button
				type="button"
				aria-expanded={open}
				aria-controls={detailId}
				onClick={() => setOpen((o) => !o)}
				className={cn("flex w-full items-start gap-2.5 px-3.5 py-2.5 text-start outline-none transition-colors duration-100 hover:bg-fill focus-visible:bg-fill active:bg-fill-hover pointer-coarse:py-3", open && "bg-fill")}
			>
				<StateGlyph status={run.status} />
				<span className="min-w-0 flex-1">
					<span className="flex items-center gap-2">
					<span className="truncate text-body font-medium text-foreground">{jobLabel(run.job)}</span>
					{run.status !== "succeeded" ? <Status tone={s.tone}>{s.word}</Status> : <span className="sr-only">{s.word}</span>}
					</span>
					{err ? <span className="mt-0.5 block text-callout text-danger">{err}</span> : null}
					<span className="mt-0.5 block truncate text-callout text-muted-foreground">{meta}</span>
					</span>
					<span className="shrink-0 pt-px">
					<Time iso={runAt(run)} />
				</span>
			</button>
			<AnimatePresence initial={false}>
				{open ? (
					<motion.div id={detailId} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.1 } }} transition={FADE} className="bg-fill px-3.5 pb-3 ps-11 pt-0.5">
						<RunDetail run={run} />
					</motion.div>
				) : null}
			</AnimatePresence>
		</li>
	);
}

function RunDetail({ run }: { run: Run }) {
	const lines: { term: string; value: ReactNode; mono?: boolean }[] = [];
	if (run.errorCode) lines.push({ term: "Code", value: run.errorCode, mono: true });
	lines.push({ term: "Started", value: run.startedAt ? fullDate(run.startedAt) : "Not started" });
	if (run.finishedAt) lines.push({ term: "Finished", value: fullDate(run.finishedAt) });
	if (run.inputTokens + run.outputTokens > 0)
		lines.push({
			term: "Model use",
			value: `${run.inputTokens.toLocaleString(locale)} tokens in, ${run.outputTokens.toLocaleString(locale)} out${run.webSearches ? `, ${run.webSearches} web ${plural(run.webSearches, "search", "searches")}` : ""}`,
		});
	lines.push({ term: "Attempts", value: run.attempts });
	return (
		<div className="max-w-3xl space-y-3 rounded-lg border border-border bg-card p-3">
		{run.error ? (
		<div>
		<p className="mb-1 text-footnote font-medium text-muted-foreground">Engine message</p>
		<pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-md bg-fill px-2.5 py-2 font-mono text-footnote leading-relaxed text-foreground">{run.error}</pre>
				</div>
			) : null}
			<dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1 text-footnote">
				{lines.map((l) => (
					<div key={l.term} className="contents">
						<dt className="text-muted-foreground">{l.term}</dt>
						<dd className={cn("tabular text-foreground", l.mono && "font-mono")}>{l.value}</dd>
					</div>
				))}
			</dl>
			<div>
				<p className="mb-1 text-footnote font-medium text-muted-foreground">Run ID</p>
				<CopyLine text={run.id} label="Copy run ID" />
			</div>
		</div>
	);
}

/* ---------- audit log ---------- */

function Audit({ site }: { site: Site }) {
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
	const runJobs = useMemo(() => new Map((runs.data?.pages.flatMap((p) => p.runs) ?? []).map((r) => [r.id, r.job])), [runs.data]);
	const entries = q.data?.pages.flatMap((p) => p.entries) ?? [];

	if (q.isPending)
		return (
			<Group>
				<SkeletonRows label="Loading the audit log" count={6} />
			</Group>
		);
	if (q.error)
		return (
			<Group>
				<ErrorState what="the audit log" onRetry={() => q.refetch()} retrying={q.isFetching} />
			</Group>
		);
	if (entries.length === 0)
		return (
			<Group>
				<EmptyState icon={Clock01Icon} title="Nothing recorded yet">
					Publishing, unpublishing and settings changes show up here, with who made them.
				</EmptyState>
			</Group>
		);
	return (
		<div className="space-y-4">
			<div className="surface overflow-hidden">
				{byDay(entries, (e) => e.createdAt).map((day) => (
					<section key={day.key} aria-label={day.label}>
						<DayHeader label={day.label} />
						<ul aria-label={`Audit log, ${day.label}`}>
							{day.items.map((e) => (
								<AuditRow key={e.id} e={e} site={site} title={e.subjectType === "post" && e.subjectId ? (titles.get(e.subjectId) ?? null) : null} job={e.runId ? (runJobs.get(e.runId) ?? null) : null} />
							))}
						</ul>
					</section>
				))}
			</div>
			{q.hasNextPage ? (
				<div className="flex justify-center">
					<Button onClick={() => q.fetchNextPage()} busy={q.isFetchingNextPage}>
						{q.isFetchingNextPage ? "Loading" : "Show older entries"}
					</Button>
				</div>
			) : null}
		</div>
	);
}

function AuditRow({ e, site, title, job }: { e: AuditEntry; site: Site; title: string | null; job: string | null }) {
	const isPost = e.subjectType === "post" && e.subjectId;
	const who = actorWord(e.actor);
	const byPerson = e.actor.startsWith("operator:");
	return (
		<li className={cn(rowHairline, "flex items-start gap-2.5 px-3.5 py-2.5")}>
		<span aria-hidden="true" className={cn("mt-px inline-flex size-5 shrink-0 items-center justify-center rounded-full text-caption font-semibold uppercase", byPerson ? "bg-selection text-link" : "bg-fill-strong text-muted-foreground")}>
		{byPerson ? who.charAt(0) : <Icon icon={CpuIcon} size={12} strokeWidth={2} />}
			</span>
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
				<p className="mt-0.5 truncate text-callout text-muted-foreground">
				{who}
					{e.runId ? <> · {job ? `${jobLabel(job)} run` : "a run"}</> : null}
				</p>
			</div>
			<span className="shrink-0 pt-px">
			<Time iso={e.createdAt} />
			</span>
		</li>
	);
}
