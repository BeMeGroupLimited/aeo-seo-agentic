/**
 * Overview of one site. Its job: show the one next thing to do, then whether
 * today, money and runs are healthy. Header: name, domain and blog status,
 * Live/Paused, Run job. A new site shows its onboarding (crawl, code read,
 * brand pack) until the brand pack is approved.
 */
import { Menu } from "@base-ui/react/menu";
import { Toggle } from "@base-ui/react/toggle";
import { ToggleGroup } from "@base-ui/react/toggle-group";
import type { Run, SetupBlocker, Site, SiteListResponse } from "@aeo/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { Icon } from "../components/Icon.tsx";
import { notify } from "../components/Toaster.tsx";
import { api, ApiRequestError } from "../lib/api.ts";
import { ago, fullDate, jobLabel, money, moneyWhole, monthName, plural, runStatus, viewUrl } from "../lib/format.ts";
import { keys, runsRefetchInterval, useCurrentSite, useKeywordCounts, useKnowledgeStatus, usePosts, useStoreStatus } from "../lib/queries.ts";
import { runErrorText } from "../lib/words.ts";
import { CopyLine } from "../components/CopyLine.tsx";
import { SiteTile } from "../components/SiteTile.tsx";
import { useDocumentTitle } from "../lib/title.ts";

/** Jobs an operator may start by hand with no input, in menu order. */
const RUNNABLE: { job: string; detail: string }[] = [
	{ job: "research", detail: "Find new keyword candidates" },
	{ job: "write", detail: "Write the next post from the backlog" },
	{ job: "crawl", detail: "Read the live site again" },
	{ job: "code-read", detail: "Read the code repository again" },
	{ job: "linking", detail: "Link older posts to new ones" },
];

export function Overview() {
	const { site, isPending, error } = useCurrentSite();
	useDocumentTitle("Overview", site?.profile.name);
	if (isPending) return <div className="page" aria-busy="true" />;
	if (!site)
		return (
			<div className="page">
				<div className="empty">
					<p className="empty-line">{error ? "Couldn't load this site. Check that the engine is running, then reload." : "This site doesn't exist."}</p>
				</div>
			</div>
		);
	return <OverviewScreen key={site.id} site={site} />;
}

function OverviewScreen({ site }: { site: Site }) {
	const [blockers, setBlockers] = useState<SetupBlocker[] | null>(null);
	return (
		<div className="page overview">
			<header className="page-header">
				<div className="overview-id">
					<SiteTile site={site} size="large" />
					<div>
						<h1 className="page-title">{site.profile.name}</h1>
						<p className="page-subtitle overview-sub">
							<a href={viewUrl(site, `https://${site.profile.domain}${site.profile.path}`)} target="_blank" rel="noreferrer noopener">
								{site.profile.domain}
								{site.profile.path}
							</a>
							<BlogWord site={site} />
						</p>
					</div>
				</div>
				<div className="page-actions">
					<PublishingControl site={site} onBlocked={setBlockers} />
					<RunJobMenu site={site} />
				</div>
			</header>

			{blockers ? <Blockers site={site} blockers={blockers} onDismiss={() => setBlockers(null)} /> : null}

			<BlogNotice site={site} />
			<Onboarding site={site} />

			<NextAction site={site} />

			<div className="overview-grid">
				<Today site={site} />
				<SpendBlock site={site} />
			</div>
			<RecentRuns site={site} />
		</div>
	);
}

function PublishingControl({ site, onBlocked }: { site: Site; onBlocked: (b: SetupBlocker[] | null) => void }) {
	const qc = useQueryClient();
	const paused = site.profile.paused;
	const setPausedInCache = (value: boolean) =>
		qc.setQueryData<SiteListResponse>(keys.sites, (d) =>
			d ? { sites: d.sites.map((s) => (s.id === site.id ? { ...s, profile: { ...s.profile, paused: value } } : s)) } : d,
		);

	const change = async (next: "live" | "paused") => {
		if ((next === "paused") === paused) return;
		onBlocked(null);
		if (next === "paused") {
			setPausedInCache(true);
			try {
				await api.pause(site.id);
				notify("Paused. Nothing publishes until you go live again.");
			} catch {
				setPausedInCache(false);
				notify("Couldn't pause. Try again.");
			}
			return;
		}
		try {
			const res = await api.resume(site.id);
			setPausedInCache(res.site.profile.paused);
			notify("Live. Posts publish within the daily cap.");
		} catch (err) {
			if (err instanceof ApiRequestError && err.code === "setup_incomplete") {
				const details = err.details as { blockers?: SetupBlocker[] } | undefined;
				onBlocked(details?.blockers ?? []);
			} else notify("Couldn't go live. Try again.");
		}
	};

	return (
		<ToggleGroup
			className="segmented"
			aria-label="Publishing"
			value={[paused ? "paused" : "live"]}
			onValueChange={(v) => {
				const next = v[0] as "live" | "paused" | undefined;
				if (next) void change(next);
			}}
		>
			<Toggle value="live" className="segment">
				<span className="segment-dot" data-tone="live" aria-hidden="true" />
				Live
			</Toggle>
			<Toggle value="paused" className="segment">
				Paused
			</Toggle>
		</ToggleGroup>
	);
}

const BLOCKER_TEXT: Record<SetupBlocker, string> = {
	repo_not_connected: "Connect the site's code repository.",
	code_read_pending: "Run Code read once, successfully, so posts only describe features that exist.",
};

function Blockers({ site, blockers, onDismiss }: { site: Site; blockers: SetupBlocker[]; onDismiss: () => void }) {
	const qc = useQueryClient();
	const canRunCodeRead = site.profile.repo.connected && blockers.includes("code_read_pending");
	return (
		<div className="notice overview-notice" role="alert">
			<div className="notice-head">
				<p className="notice-title">{site.profile.name} can't go live yet</p>
				<button className="icon-btn" type="button" onClick={onDismiss} aria-label="Dismiss">
					<Icon name="cross" />
				</button>
			</div>
			<ul>
				{(blockers.length ? blockers : (["code_read_pending"] as SetupBlocker[])).map((b) => (
					<li key={b}>{BLOCKER_TEXT[b] ?? b}</li>
				))}
			</ul>
			{canRunCodeRead ? (
				<div>
					<button
						className="btn btn-secondary"
						type="button"
						onClick={async () => {
							try {
								await api.runJob(site.id, "code-read");
								notify("Code read started.");
								void qc.invalidateQueries({ queryKey: keys.runs(site.id) });
							} catch {
								notify("Couldn't start Code read. Try again.");
							}
						}}
					>
						Run code read
					</button>
				</div>
			) : null}
		</div>
	);
}

function RunJobMenu({ site }: { site: Site }) {
	const qc = useQueryClient();
	const jobs = useQuery({ queryKey: keys.jobs(site.id), queryFn: () => api.jobs(site.id), staleTime: 5 * 60_000 });
	const available = new Set(jobs.data?.jobs.map((j) => j.name));
	const items = RUNNABLE.filter((r) => available.has(r.job) && (r.job !== "code-read" || site.profile.repo.provider !== "none"));
	const run = async (job: string) => {
		try {
			await api.runJob(site.id, job);
			notify(`${jobLabel(job)} started.`);
			void qc.invalidateQueries({ queryKey: keys.runs(site.id) });
		} catch (err) {
			notify(
				err instanceof ApiRequestError && err.code === "budget_exceeded"
					? "This month's budget is used up, so that job can't run."
					: `Couldn't start ${jobLabel(job).toLowerCase()}. Try again.`,
			);
		}
	};
	return (
		<Menu.Root>
			<Menu.Trigger className="btn btn-secondary" disabled={jobs.isPending || items.length === 0}>
				Run job
				<Icon name="chevron-down" />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner className="positioner" sideOffset={6} align="end">
					<Menu.Popup className="popup">
						{items.map((r) => (
							<Menu.Item key={r.job} className="popup-item" onClick={() => void run(r.job)}>
								<span className="popup-item-text">
									{jobLabel(r.job)}
									<span className="popup-item-detail">{r.detail}</span>
								</span>
							</Menu.Item>
						))}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

function NextAction({ site }: { site: Site }) {
	const counts = useKeywordCounts(site.id);
	const posts = usePosts(site.id);
	const status = useKnowledgeStatus(site.id);
	const qc = useQueryClient();
	if (!counts || posts.isPending)
		return (
			<div className="next card" aria-busy="true">
				<span className="skeleton next-skeleton" />
			</div>
		);
	const held = posts.data?.posts.filter((p) => p.state === "held").length ?? 0;
	const pack = status.data?.brandPack;
	let figure: number;
	let label: string;
	let action: React.ReactNode;
	if (pack === "draft") {
		figure = 1;
		label = "brand pack to approve";
		action = (
			<Link className="btn btn-primary" to={`/sites/${site.slug}/knowledge/brand-pack`}>
				Review brand pack
			</Link>
		);
	} else if (held > 0) {
		figure = held;
		label = plural(held, "post held by a check", "posts held by a check");
		action = (
			<Link className="btn btn-primary" to={`/sites/${site.slug}/posts`}>
				Review held posts
			</Link>
		);
	} else {
		figure = counts.new;
		label = plural(counts.new, "keyword to review", "keywords to review");
		action =
			counts.new > 0 ? (
				<Link className="btn btn-primary" to={`/sites/${site.slug}/keywords`}>
					Review keywords
				</Link>
			) : (
				<button
					className="btn btn-secondary"
					type="button"
					onClick={async () => {
						try {
							await api.runJob(site.id, "research");
							notify("Research started. New keywords land in Keywords when it finishes.");
							void qc.invalidateQueries({ queryKey: keys.runs(site.id) });
						} catch {
							notify("Couldn't start research. Try again.");
						}
					}}
				>
					Run research
				</button>
			);
	}
	return (
		<section className="next card" aria-label="Next step">
			<div className="next-figure">
				<span className="figure tabular">{figure}</span>
				<span className="next-label">{label}</span>
			</div>
			{action}
		</section>
	);
}

/** "Blog connected" after the domain; quiet unless something is wrong (then BlogNotice explains). */
function BlogWord({ site }: { site: Site }) {
	const q = useStoreStatus(site.id);
	if (!q.data) return null;
	if (q.data.status === "connected")
		return (
			<span className="status" data-tone="success">
				Blog connected
			</span>
		);
	if (q.data.status === "unreachable")
		return (
			<span className="status" data-tone="danger">
				Blog unreachable
			</span>
		);
	return <span className="status">Blog not set up</span>;
}

/** One plain line when the blog store isn't usable, with the exact fix. */
function BlogNotice({ site }: { site: Site }) {
	const q = useStoreStatus(site.id);
	if (!q.data || q.data.status === "connected") return null;
	if (q.data.status === "not_provisioned")
		return (
			<div className="blog-notice">
				<p>Posts can't publish until the blog is set up. Run this once in the engine's checkout:</p>
				<CopyLine text={`pnpm site:provision ${site.profile.domain}`} label="Copy the command" />
			</div>
		);
	return (
		<div className="blog-notice" role="status">
			<p>
				The blog isn't answering, so nothing can publish.{" "}
				<button className="btn btn-quiet row-action" type="button" onClick={() => q.refetch()} disabled={q.isFetching}>
					{q.isFetching ? "Checking…" : "Check again"}
				</button>
			</p>
			{q.data.detail ? <p className="blog-detail">{q.data.detail}</p> : null}
		</div>
	);
}

/** Onboarding progress from the knowledge runs: crawl, code read, brand pack. Gone once the pack is approved. */
function Onboarding({ site }: { site: Site }) {
	const q = useKnowledgeStatus(site.id);
	const s = q.data;
	if (!s || s.brandPack === "approved") return null;
	const steps: { key: string; label: string; run: Run | null; done: boolean }[] = [
		{ key: "crawl", label: "Read the website", run: s.lastCrawl, done: s.lastCrawl?.status === "succeeded" },
		...(site.profile.repo.provider !== "none" || s.lastCodeRead ? [{ key: "code-read", label: "Read the code", run: s.lastCodeRead, done: s.lastCodeRead?.status === "succeeded" }] : []),
		{
			key: "brand-pack",
			label: "Draft the brand pack",
			run: s.lastBrandPack,
			done: s.brandPack === "draft",
		},
	];
	return (
		<section className="onboarding" aria-labelledby="onboarding-title">
			<h2 className="block-title" id="onboarding-title">
				Getting to know {site.profile.name}
			</h2>
			<ol className="runs">
				{steps.map((st) => (
					<OnboardingStep key={st.key} label={st.label} run={st.run} done={st.done} />
				))}
			</ol>
		</section>
	);
}

function OnboardingStep({ label, run, done }: { label: string; run: Run | null; done: boolean }) {
	let word: string;
	let tone: "success" | "danger" | "warning" | "neutral" = "neutral";
	let note: string | null = null;
	if (done) {
		word = "Done";
		tone = "success";
	} else if (!run) word = "Waiting";
	else if (run.status === "running") word = "Running";
	else if (run.status === "queued") word = "Queued";
	else if (run.status === "failed" || run.status === "refused") {
		word = "Failed";
		tone = "danger";
		note = runErrorText(run);
	} else word = "Done";
	const at = run ? (run.finishedAt ?? run.startedAt ?? run.createdAt) : null;
	return (
		<li className="run">
			<div className="run-main">
				<span className="run-job">{label}</span>
				{note ? (
					<span className="run-error" title={run?.error ?? undefined}>
						{note}
					</span>
				) : null}
			</div>
			<span className="status" data-tone={tone}>
				{word}
			</span>
			{at && word !== "Waiting" ? (
				<time className="run-time tabular" dateTime={at} title={fullDate(at)}>
					{ago(at)}
				</time>
			) : (
				<span className="run-time" />
			)}
		</li>
	);
}

/** Today's digest as quiet lines: what went live, what was held, what it cost. */
function Today({ site }: { site: Site }) {
	const q = useQuery({ queryKey: keys.digest(site.id), queryFn: () => api.digest(site.id), staleTime: 30_000, refetchInterval: 60_000 });
	return (
		<section className="block today" aria-labelledby="today-title">
			<h2 id="today-title" className="group-title">
				Today
			</h2>
			<div className="card today-card">
				{q.isPending ? (
					<span className="skeleton" style={{ width: "8rem" }} />
				) : q.error ? (
					<BlockError what="today's summary" onRetry={() => q.refetch()} />
				) : (
					<dl className="today-lines">
						<div>
							<dt>Published</dt>
							<dd className="tabular">{q.data.digest.published.length}</dd>
						</div>
						<div>
							<dt>Held</dt>
							<dd className="tabular">
								{q.data.digest.held.length ? <Link to={`/sites/${site.slug}/posts`}>{q.data.digest.held.length}</Link> : 0}
							</dd>
						</div>
						<div>
							<dt>Cost</dt>
							<dd className="tabular">{money(q.data.digest.costUsd)}</dd>
						</div>
					</dl>
				)}
			</div>
		</section>
	);
}

function SpendBlock({ site }: { site: Site }) {
	const q = useQuery({ queryKey: keys.spend(site.id), queryFn: () => api.spend(site.id), staleTime: 30_000 });
	return (
		<section className="block" aria-labelledby="spend-title">
			<h2 id="spend-title" className="group-title">
				{q.data ? `Spend in ${monthName(q.data.month)}` : "Spend this month"}
			</h2>
			<div className="card spend-card">
				{q.isPending ? (
					<div className="spend" aria-busy="true">
						<span className="skeleton" style={{ width: "6rem", height: "2rem" }} />
					</div>
				) : q.error ? (
					<BlockError what="spend" onRetry={() => q.refetch()} />
				) : (
					<div className="spend">
						<span className="figure tabular">{money(q.data.monthToDateUsd)}</span>
						<div
							className="meter"
							data-tone={q.data.budgetReached ? "danger" : undefined}
							role="meter"
							aria-valuemin={0}
							aria-valuemax={q.data.monthlyBudgetUsd}
							aria-valuenow={q.data.monthToDateUsd}
							aria-label="Spend against monthly budget"
						>
							<div className="meter-fill" style={{ transform: `scaleX(${Math.min(1, q.data.monthlyBudgetUsd ? q.data.monthToDateUsd / q.data.monthlyBudgetUsd : 0)})` }} />
						</div>
						<p className="spend-of">
							of {moneyWhole(q.data.monthlyBudgetUsd)} budget
							{q.data.budgetReached ? <span className="status" data-tone="danger">Budget reached. Model calls stop until next month.</span> : null}
						</p>
					</div>
				)}
			</div>
		</section>
	);
}

function RecentRuns({ site }: { site: Site }) {
	// Embedding runs are housekeeping; Activity lists them, Overview doesn't.
	const q = useQuery({
		queryKey: keys.runs(site.id),
		queryFn: () => api.runs(site.id, 20),
		staleTime: 2_000,
		refetchInterval: (query) => runsRefetchInterval(query.state.data?.runs),
		select: (d) => ({ runs: d.runs.filter((r) => r.job !== "knowledge-embed").slice(0, 6) }),
	});
	return (
		<section className="block recent-runs" aria-labelledby="runs-title">
			<div className="group-head">
				<h2 id="runs-title" className="group-title">
					Recent runs
				</h2>
				<Link className="group-more" to={`/sites/${site.slug}/activity`}>
					All activity
				</Link>
			</div>
			{q.isPending ? (
				<ul className="runs" aria-busy="true">
					{[0, 1, 2].map((i) => (
						<li key={i} className="run" aria-hidden="true">
							<span className="skeleton" style={{ width: "6rem" }} />
						</li>
					))}
				</ul>
			) : q.error ? (
				<BlockError what="runs" onRetry={() => q.refetch()} />
			) : q.data.runs.length === 0 ? (
				<p className="block-empty">No runs yet. Scheduled jobs start once the site is live.</p>
			) : (
				<ul className="runs">
					{q.data.runs.map((r) => (
						<RunRow key={r.id} run={r} />
					))}
				</ul>
			)}
		</section>
	);
}

function RunRow({ run }: { run: Run }) {
	const s = runStatus(run);
	const at = run.finishedAt ?? run.startedAt ?? run.createdAt;
	return (
		<li className="run">
			<div className="run-main">
				<span className="run-job">{jobLabel(run.job)}</span>
				{(run.status === "failed" || run.status === "refused") && runErrorText(run) ? (
					<span className="run-error" title={run.error ?? undefined}>
						{runErrorText(run)}
					</span>
				) : null}
			</div>
			<span className="status" data-tone={s.tone}>
				{s.word}
			</span>
			<time className="run-time tabular" dateTime={at} title={fullDate(at)}>
				{ago(at)}
			</time>
		</li>
	);
}

function BlockError({ what, onRetry }: { what: string; onRetry: () => void }) {
	return (
		<div className="block-error">
			<p>Couldn't load {what}.</p>
			<button className="btn btn-quiet" type="button" onClick={onRetry}>
				Try again
			</button>
		</div>
	);
}
