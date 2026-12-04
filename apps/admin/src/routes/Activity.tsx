/**
 * Activity: what the engine did and who changed what, newest first. Runs say
 * what went wrong in a plain sentence; the raw engine message is one click
 * deeper. The audit log names the post and the run behind each change.
 */
import { RUN_STATUSES, type AuditEntry, type Run, type RunStatus, type Site } from "@aeo/contracts";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useId, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Choice } from "../components/Form.tsx";
import { Tabs } from "../components/Tabs.tsx";
import { api } from "../lib/api.ts";
import { ago, fullDate, jobLabel, money, runStatus } from "../lib/format.ts";
import { keys, runsRefetchInterval, useCurrentSite, useJobs, usePosts } from "../lib/queries.ts";
import { useDocumentTitle } from "../lib/title.ts";
import { actorWord, auditWords, duration, runErrorText, TRIGGER_WORD } from "../lib/words.ts";
import "../styles/activity.css";

type TabId = "runs" | "audit";
const PAGE = 50;

export function Activity() {
	const { site, isPending } = useCurrentSite();
	useDocumentTitle("Activity", site?.profile.name);
	if (isPending) return <div className="page" aria-busy="true" />;
	if (!site) return <div className="page" />;
	return <ActivityScreen key={site.id} site={site} />;
}

function ActivityScreen({ site }: { site: Site }) {
	const [params, setParams] = useSearchParams();
	const tab: TabId = params.get("tab") === "audit" ? "audit" : "runs";
	const job = params.get("job") ?? "";
	const status = (RUN_STATUSES as readonly string[]).includes(params.get("status") ?? "") ? (params.get("status") as RunStatus) : "";
	const setParam = (k: string, v: string) => {
		const next = new URLSearchParams(params);
		if (v) next.set(k, v);
		else next.delete(k);
		setParams(next, { replace: true });
	};

	return (
		<div className="page activity-page">
			<header className="page-header kw-header">
				<h1 className="page-title">Activity</h1>
			</header>
			<Tabs
				label="Activity"
				idPrefix="act-tab"
				value={tab}
				onChange={(id) => setParams(id === "runs" ? {} : { tab: id }, { replace: true })}
				items={[
					{ id: "runs" as TabId, label: "Runs" },
					{ id: "audit" as TabId, label: "Audit log" },
				]}
				trailing={tab === "runs" ? <RunFilters site={site} job={job} status={status} onJob={(v) => setParam("job", v)} onStatus={(v) => setParam("status", v)} /> : null}
			/>
			<div id="act-tab-panel" role="tabpanel" aria-labelledby={`act-tab-${tab}`}>
				{tab === "runs" ? <Runs site={site} job={job} status={status} onClear={() => setParams({}, { replace: true })} /> : <Audit site={site} />}
			</div>
		</div>
	);
}

function FilterSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
	return <Choice label={label} value={value} onChange={onChange} options={options} className="act-filter" align="end" />;
}

const STATUS_FILTER: { value: string; label: string }[] = [
	{ value: "", label: "Any status" },
	{ value: "failed", label: "Failed" },
	{ value: "refused", label: "Refused" },
	{ value: "running", label: "Running" },
	{ value: "queued", label: "Queued" },
	{ value: "succeeded", label: "Succeeded" },
];

function RunFilters({ site, job, status, onJob, onStatus }: { site: Site; job: string; status: string; onJob: (v: string) => void; onStatus: (v: string) => void }) {
	const jobs = useJobs(site.id);
	const names = [...new Set([...(jobs.data?.jobs.map((j) => j.name) ?? []), ...(job ? [job] : [])])].sort((a, b) => jobLabel(a).localeCompare(jobLabel(b)));
	return (
		<div className="act-filters">
			<FilterSelect label="Job" value={job} onChange={onJob} options={[{ value: "", label: "All jobs" }, ...names.map((n) => ({ value: n, label: jobLabel(n) }))]} />
			<FilterSelect label="Status" value={status} onChange={onStatus} options={STATUS_FILTER} />
		</div>
	);
}

function Runs({ site, job, status, onClear }: { site: Site; job: string; status: string; onClear: () => void }) {
	const q = useInfiniteQuery({
		queryKey: keys.activityRuns(site.id, job),
		queryFn: ({ pageParam }) => api.runsPage(site.id, { limit: PAGE, job: job || undefined, before: pageParam || undefined }),
		initialPageParam: "",
		getNextPageParam: (last) => (last.runs.length === PAGE ? last.runs[last.runs.length - 1]!.createdAt : undefined),
		staleTime: 2_000,
		refetchInterval: (query) => runsRefetchInterval(query.state.data?.pages[0]?.runs),
	});
	const runs = (q.data?.pages.flatMap((p) => p.runs) ?? []).filter((r) => !status || r.status === status);

	if (q.isPending) return <Skeleton />;
	if (q.error)
		return (
			<div className="empty">
				<p className="empty-line">Couldn't load runs. Check that the engine is running.</p>
				<button className="btn btn-secondary" type="button" onClick={() => q.refetch()}>
					Try again
				</button>
			</div>
		);
	if (runs.length === 0)
		return (
			<div className="empty">
				<p className="empty-line">{job || status ? "No runs match these filters." : "No runs yet. Scheduled jobs start once the site is live."}</p>
				{job || status ? (
					<button className="btn btn-secondary" type="button" onClick={onClear}>
						Show all runs
					</button>
				) : null}
			</div>
		);
	return (
		<>
			<div className="list act-runs" role="table" aria-label="Runs">
				<div className="list-row list-head" role="row">
					<div role="columnheader">Job</div>
					<div role="columnheader" className="act-col-trigger">
						Trigger
					</div>
					<div role="columnheader">Status</div>
					<div role="columnheader" className="list-col-end act-col-num">
						Duration
					</div>
					<div role="columnheader" className="list-col-end act-col-num">
						Cost
					</div>
					<div role="columnheader" className="list-col-end">
						When
					</div>
				</div>
				{runs.map((r) => (
					<RunRow key={r.id} run={r} />
				))}
			</div>
			{q.hasNextPage ? (
				<div className="kn-more">
					<button className="btn btn-secondary" type="button" onClick={() => q.fetchNextPage()} disabled={q.isFetchingNextPage}>
						{q.isFetchingNextPage ? "Loading…" : "Show older runs"}
					</button>
				</div>
			) : null}
		</>
	);
}

function RunRow({ run }: { run: Run }) {
	const [open, setOpen] = useState(false);
	const s = runStatus(run);
	const at = run.finishedAt ?? run.startedAt ?? run.createdAt;
	const err = runErrorText(run);
	const detailId = useId();
	const d = duration(run);
	return (
		<div className="list-row act-run" role="row" data-open={open ? "" : undefined}>
			<div role="cell" className="list-main">
				<button className="list-open act-open" type="button" aria-expanded={open} aria-controls={detailId} onClick={() => setOpen((o) => !o)}>
					<span className="list-title">{jobLabel(run.job)}</span>
					{err ? <span className="act-error">{err}</span> : null}
				</button>
				<span className="list-meta">{[TRIGGER_WORD[run.trigger], d, run.costUsd > 0 ? money(run.costUsd) : null].filter(Boolean).join(" · ")}</span>
				{open ? (
					<dl className="act-detail" id={detailId}>
						{run.error ? (
							<div>
								<dt>Engine message</dt>
								<dd className="act-raw">{run.error}</dd>
							</div>
						) : null}
						{run.errorCode ? (
							<div>
								<dt>Code</dt>
								<dd className="act-raw">{run.errorCode}</dd>
							</div>
						) : null}
						<div>
							<dt>Run</dt>
							<dd className="act-raw">{run.id}</dd>
						</div>
						<div>
							<dt>Started</dt>
							<dd>{run.startedAt ? fullDate(run.startedAt) : "Not started"}</dd>
						</div>
						{run.inputTokens + run.outputTokens > 0 ? (
							<div>
								<dt>Model use</dt>
								<dd className="tabular">
									{run.inputTokens.toLocaleString()} tokens in, {run.outputTokens.toLocaleString()} out
									{run.webSearches ? `, ${run.webSearches} web searches` : ""}
								</dd>
							</div>
						) : null}
						<div>
							<dt>Attempts</dt>
							<dd className="tabular">{run.attempts}</dd>
						</div>
					</dl>
				) : null}
			</div>
			<div role="cell" className="act-col-trigger">
				{TRIGGER_WORD[run.trigger]}
			</div>
			<div role="cell">
				<span className="status" data-tone={s.tone}>
					{s.word}
				</span>
			</div>
			<div role="cell" className="list-col-end act-col-num tabular">
				{d ?? <span className="kw-missing">–</span>}
			</div>
			<div role="cell" className="list-col-end act-col-num tabular">
				{run.costUsd > 0 ? money(run.costUsd) : <span className="kw-missing">–</span>}
			</div>
			<div role="cell" className="list-col-end">
				<time className="tabular" dateTime={at} title={fullDate(at)}>
					{ago(at)}
				</time>
			</div>
		</div>
	);
}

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

	if (q.isPending) return <Skeleton />;
	if (q.error)
		return (
			<div className="empty">
				<p className="empty-line">Couldn't load the audit log. Check that the engine is running.</p>
				<button className="btn btn-secondary" type="button" onClick={() => q.refetch()}>
					Try again
				</button>
			</div>
		);
	if (entries.length === 0)
		return (
			<div className="empty">
				<p className="empty-line">Nothing recorded yet. Publishing, unpublishing and settings changes show up here.</p>
			</div>
		);
	return (
		<>
			<ul className="audit">
				{entries.map((e) => (
					<AuditRow key={e.id} e={e} site={site} title={e.subjectType === "post" && e.subjectId ? (titles.get(e.subjectId) ?? null) : null} job={e.runId ? (runJobs.get(e.runId) ?? null) : null} />
				))}
			</ul>
			{q.hasNextPage ? (
				<div className="kn-more">
					<button className="btn btn-secondary" type="button" onClick={() => q.fetchNextPage()} disabled={q.isFetchingNextPage}>
						{q.isFetchingNextPage ? "Loading…" : "Show older entries"}
					</button>
				</div>
			) : null}
		</>
	);
}

function AuditRow({ e, site, title, job }: { e: AuditEntry; site: Site; title: string | null; job: string | null }) {
	const isPost = e.subjectType === "post" && e.subjectId;
	return (
		<li className="audit-row">
			<div className="audit-main">
				<p className="audit-what">
					{auditWords(e)}
					{isPost ? (
						<>
							{" "}
							<Link to={`/sites/${site.slug}/posts/${e.subjectId}`} className="audit-subject">
								{title ? `“${title}”` : "a post"}
							</Link>
						</>
					) : null}
				</p>
				<p className="audit-meta">
					{actorWord(e.actor)}
					{e.runId ? <> · {job ? `${jobLabel(job)} run` : "a run"}</> : null}
				</p>
			</div>
			<time className="audit-time tabular" dateTime={e.createdAt} title={fullDate(e.createdAt)}>
				{ago(e.createdAt)}
			</time>
		</li>
	);
}

function Skeleton() {
	return (
		<div className="list" aria-busy="true" aria-label="Loading">
			{[50, 38, 62, 44, 56].map((w, i) => (
				<div key={i} className="list-row list-skeleton" aria-hidden="true">
					<div>
						<span className="skeleton" style={{ width: `${w}%` }} />
					</div>
				</div>
			))}
		</div>
	);
}
