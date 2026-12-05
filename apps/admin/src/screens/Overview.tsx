/**
 * Overview of one site. Its job: show the one next thing to do, then whether today,
 * money and runs are healthy. The next step is the focal point (a card with the count,
 * what it is and the button that does it). Live/Paused and Run job sit by the title.
 * A new site shows its onboarding (crawl, code read, brand pack) until the pack is approved.
 */
import type { Run, SetupBlocker, Site, SiteListResponse } from "@aeo/contracts";
import { Alert02Icon, ArrowDown01Icon, BookOpen01Icon, Cancel01Icon, Clock01Icon, News01Icon, Search01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { useGSAP } from "@gsap/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import gsap from "gsap";
import { useRef, useState, type ReactNode } from "react";
import { Button, buttonClass, IconButton } from "@/components/ui/button";
import { CopyLine } from "@/components/ui/copy-line";
import { Group, Row } from "@/components/ui/group";
import { Icon } from "@/components/ui/icon";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "@/components/ui/menu";
import { Page } from "@/components/ui/page";
import { Segmented } from "@/components/ui/segmented";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { Tile, type Tint } from "@/components/ui/tile";
import { notify } from "@/components/ui/toast";
import { api, ApiRequestError } from "@/lib/api";
import { ago, fullDate, jobLabel, money, moneyWhole, monthName, plural, runStatus, viewUrl } from "@/lib/format";
import { keys, runsRefetchInterval, useCurrentSite, useKeywordCounts, useKnowledgeStatus, usePosts, useStoreStatus } from "@/lib/queries";
import { useDocumentTitle } from "@/lib/title";
import { cn } from "@/lib/utils";
import { runErrorText } from "@/lib/words";

gsap.registerPlugin(useGSAP);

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
	if (isPending)
		return (
			<Page title="Overview" busy>
				<div className="skeleton h-40 rounded-group" />
			</Page>
		);
	if (!site)
		return (
			<Page title="Overview">
				{error ? <ErrorState what="this site" /> : <EmptyState title="This site doesn't exist" action={<Link to="/sites" className={buttonClass("primary")}>Go to all sites</Link>} />}
			</Page>
		);
	return <OverviewScreen key={site.id} site={site} />;
}

function OverviewScreen({ site }: { site: Site }) {
	const [blockers, setBlockers] = useState<SetupBlocker[] | null>(null);
	return (
		<Page
			title={site.profile.name}
			subtitle={
				<>
					<a href={viewUrl(site, `https://${site.profile.domain}${site.profile.path}`)} target="_blank" rel="noreferrer noopener" className="text-link underline-offset-4 hover:underline">
						{site.profile.domain}
						{site.profile.path}
					</a>
					<BlogWord site={site} />
				</>
			}
			actions={
				<>
					<PublishingControl site={site} onBlocked={setBlockers} />
					<RunJobMenu site={site} />
				</>
			}
		>
			<div className="flex flex-col gap-7">
				{blockers ? <Blockers site={site} blockers={blockers} onDismiss={() => setBlockers(null)} /> : null}
				<BlogNotice site={site} />
				<Onboarding site={site} />
				<NextStep site={site} />
				<div className="grid gap-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
					<div className="flex flex-col gap-7">
						<Today site={site} />
						<Spend site={site} />
					</div>
					<RecentRuns site={site} />
				</div>
			</div>
		</Page>
	);
}

/* ------------------------------------------------------------------ header */

function PublishingControl({ site, onBlocked }: { site: Site; onBlocked: (b: SetupBlocker[] | null) => void }) {
	const qc = useQueryClient();
	const paused = site.profile.paused;
	const setPausedInCache = (value: boolean) =>
		qc.setQueryData<SiteListResponse>(keys.sites, (d) => (d ? { sites: d.sites.map((s) => (s.id === site.id ? { ...s, profile: { ...s.profile, paused: value } } : s)) } : d));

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
		<Segmented
			label="Publishing"
			value={paused ? "paused" : "live"}
			onChange={(v) => void change(v)}
			segments={[
				{ value: "live", label: "Live" },
				{ value: "paused", label: "Paused" },
			]}
		/>
	);
}

const BLOCKER_TEXT: Record<SetupBlocker, string> = {
	repo_not_connected: "Connect the site's code repository in Settings.",
	code_read_pending: "Run Code read once, successfully, so posts only describe features that exist.",
};

function Blockers({ site, blockers, onDismiss }: { site: Site; blockers: SetupBlocker[]; onDismiss: () => void }) {
	const qc = useQueryClient();
	const list = blockers.length ? blockers : (["code_read_pending"] as SetupBlocker[]);
	const canRunCodeRead = site.profile.repo.connected && list.includes("code_read_pending");
	return (
		<div role="alert" className="surface px-4 py-3.5">
			<div className="flex items-start gap-3">
				<Icon icon={Alert02Icon} size={18} className="mt-px shrink-0 text-warning" />
				<div className="min-w-0 flex-1">
					<p className="text-body font-semibold text-foreground">{site.profile.name} can't go live yet</p>
					<ul className="mt-1 list-disc space-y-0.5 ps-4 text-callout text-muted-foreground">
						{list.map((b) => (
							<li key={b}>{BLOCKER_TEXT[b] ?? b}</li>
						))}
					</ul>
					{canRunCodeRead ? (
						<Button
							className="mt-3"
							size="sm"
							variant="primary"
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
						</Button>
					) : null}
				</div>
				<IconButton icon={Cancel01Icon} label="Dismiss" onClick={onDismiss} />
			</div>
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
			notify(err instanceof ApiRequestError && err.code === "budget_exceeded" ? "This month's budget is used up, so that job can't run." : `Couldn't start ${jobLabel(job).toLowerCase()}. Try again.`);
		}
	};
	return (
		<Menu>
			{/* The chevron says "this opens a menu", not decoration. */}
			<MenuTrigger disabled={jobs.isPending || items.length === 0} className={buttonClass("secondary", "md", "data-[popup-open]:bg-fill-hover")}>
				Run job
				<Icon icon={ArrowDown01Icon} size={16} strokeWidth={2} className="-me-1 text-muted-foreground" />
			</MenuTrigger>
			<MenuPopup align="end">
				{items.map((r) => (
					<MenuItem key={r.job} detail={r.detail} onClick={() => void run(r.job)}>
						{jobLabel(r.job)}
					</MenuItem>
				))}
			</MenuPopup>
		</Menu>
	);
}

/** "Blog connected" after the domain; quiet unless something is wrong (then BlogNotice explains). */
function BlogWord({ site }: { site: Site }) {
	const q = useStoreStatus(site.id);
	if (!q.data) return null;
	if (q.data.status === "connected") return <Status tone="success">Blog connected</Status>;
	if (q.data.status === "unreachable") return <Status tone="danger">Blog unreachable</Status>;
	return <Status>Blog not set up</Status>;
}

/** One plain notice when the blog store isn't usable, with the exact fix. */
function BlogNotice({ site }: { site: Site }) {
	const q = useStoreStatus(site.id);
	if (!q.data || q.data.status === "connected") return null;
	if (q.data.status === "not_provisioned")
		return (
			<div className="surface px-4 py-3.5">
				<p className="text-body font-semibold text-foreground">Set up the blog before posts can publish</p>
				<p className="mb-2.5 mt-0.5 text-callout text-muted-foreground">Run this once in the engine's checkout:</p>
				<CopyLine text={`pnpm site:provision ${site.profile.domain}`} label="Copy the command" />
			</div>
		);
	return (
		<div role="status" className="surface flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3.5">
			<Icon icon={Alert02Icon} size={18} className="shrink-0 self-start text-danger sm:self-center" />
			<div className="min-w-0 flex-1">
				<p className="text-body font-semibold text-foreground">The blog isn't answering, so nothing can publish</p>
				{q.data.detail ? <p className="mt-0.5 break-words font-mono text-footnote text-muted-foreground">{q.data.detail}</p> : null}
			</div>
			<Button size="sm" onClick={() => q.refetch()} busy={q.isFetching}>
				Check again
			</Button>
		</div>
	);
}

/* --------------------------------------------------------------- onboarding */

function Onboarding({ site }: { site: Site }) {
	const q = useKnowledgeStatus(site.id);
	const s = q.data;
	if (!s || s.brandPack === "approved") return null;
	const steps: { key: string; label: string; run: Run | null; done: boolean }[] = [
		{ key: "crawl", label: "Read the website", run: s.lastCrawl, done: s.lastCrawl?.status === "succeeded" },
		...(site.profile.repo.provider !== "none" || s.lastCodeRead ? [{ key: "code-read", label: "Read the code", run: s.lastCodeRead, done: s.lastCodeRead?.status === "succeeded" }] : []),
		{ key: "brand-pack", label: "Draft the brand pack", run: s.lastBrandPack, done: s.brandPack === "draft" },
	];
	const done = steps.filter((x) => x.done).length;
	return (
		<Group title={`Getting to know ${site.profile.name}`} titleId="onboarding-title" footer={`${done} of ${steps.length} done. Each step shows here as it finishes.`}>
			{steps.map((st, i) => (
				<OnboardingStep key={st.key} index={i + 1} label={st.label} run={st.run} done={st.done} />
			))}
		</Group>
	);
}

function OnboardingStep({ index, label, run, done }: { index: number; label: string; run: Run | null; done: boolean }) {
	let word: string;
	let tone: "success" | "danger" | "neutral" = "neutral";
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
		<Row
			leading={
				<span aria-hidden="true" className={cn("inline-flex size-6 items-center justify-center rounded-full text-footnote font-semibold tabular", done ? "bg-success-fill text-success" : "bg-fill text-muted-foreground")}>
					{index}
				</span>
			}
			title={label}
			detail={note ?? (at && word !== "Waiting" ? <time dateTime={at} title={fullDate(at)}>{ago(at)}</time> : undefined)}
			trailing={<Status tone={tone}>{word}</Status>}
		/>
	);
}

/* ---------------------------------------------------------------- next step */

/** The one thing to do next: the brand pack, then held posts, then keywords. */
function NextStep({ site }: { site: Site }) {
	const counts = useKeywordCounts(site.id);
	const posts = usePosts(site.id);
	const status = useKnowledgeStatus(site.id);
	const qc = useQueryClient();
	if (!counts || posts.isPending)
		return (
			<section aria-label="Next step" aria-busy="true" className="surface p-5">
				<div className="skeleton h-8 w-56" />
				<div className="skeleton mt-3 h-3.5 w-72" />
			</section>
		);
	const held = posts.data?.posts.filter((p) => p.state === "held").length ?? 0;
	const pack = status.data?.brandPack;

	let figure: number;
	let label: string;
	let why: string;
	let tint: Tint;
	let icon = Search01Icon;
	let action: ReactNode;
	if (pack === "draft") {
		figure = 1;
		label = "brand pack to approve";
		why = "Posts are written from it. Check the facts and the voice, then approve.";
		tint = "indigo";
		icon = BookOpen01Icon;
		action = (
			<Link to="/sites/$slug/knowledge/brand-pack" params={{ slug: site.slug }} className={buttonClass("primary")}>
				Review brand pack
			</Link>
		);
	} else if (held > 0) {
		figure = held;
		label = plural(held, "post held by a check", "posts held by a check");
		why = "Fix what the check found and release, or drop the post.";
		tint = "pink";
		icon = News01Icon;
		action = (
			<Link to="/sites/$slug/posts" params={{ slug: site.slug }} className={buttonClass("primary")}>
				Review held posts
			</Link>
		);
	} else {
		figure = counts.new;
		label = plural(counts.new, "keyword to review", "keywords to review");
		why = counts.new > 0 ? "Approve the questions worth a post. The writer works through the backlog daily." : "Research finds new questions every Monday, or run it now.";
		tint = "orange";
		action =
			counts.new > 0 ? (
				<Link to="/sites/$slug/keywords" params={{ slug: site.slug }} className={buttonClass("primary")}>
					Review keywords
				</Link>
			) : (
				<Button
					variant="primary"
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
				</Button>
			);
	}
	return (
		<section aria-label="Next step" className="surface flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
			<Tile icon={icon} tint={tint} size="lg" className="max-sm:hidden" />
			<div className="min-w-0 flex-1">
				<p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
					<CountUp value={figure} className="font-display text-figure text-foreground" />
					<span className="text-title text-foreground">{label}</span>
				</p>
				<p className="mt-1 max-w-[60ch] text-callout text-muted-foreground">{why}</p>
			</div>
			<div className="shrink-0">{action}</div>
		</section>
	);
}

/**
 * A number that counts up once, the first time it shows (GSAP). Seen once per visit, so it
 * may move; under reduced motion it simply appears.
 */
function CountUp({ value, format = (n: number) => String(Math.round(n)), className }: { value: number; format?: (n: number) => string; className?: string }) {
	const ref = useRef<HTMLSpanElement>(null);
	useGSAP(
		() => {
			const el = ref.current;
			if (!el) return;
			const mm = gsap.matchMedia();
			mm.add("(prefers-reduced-motion: no-preference)", () => {
				const box = { n: 0 };
				gsap.to(box, { n: value, duration: 0.9, ease: "power3.out", onUpdate: () => void (el.textContent = format(box.n)) });
			});
			return () => mm.revert();
		},
		{ dependencies: [], scope: ref },
	);
	return (
		<span ref={ref} className={cn("tabular", className)}>
			{format(value)}
		</span>
	);
}

/* ----------------------------------------------------------- today & spend */

function Today({ site }: { site: Site }) {
	const q = useQuery({ queryKey: keys.digest(site.id), queryFn: () => api.digest(site.id), staleTime: 30_000, refetchInterval: 60_000 });
	return (
		<Group title="Today" titleId="today-title">
			{q.isPending ? (
				<div className="grid grid-cols-3 gap-4 p-4" aria-busy="true">
					{[0, 1, 2].map((i) => (
						<div key={i} className="skeleton h-10" />
					))}
				</div>
			) : q.error ? (
				<ErrorState what="today's summary" onRetry={() => q.refetch()} retrying={q.isFetching} />
			) : (
				<dl className="grid grid-cols-3 divide-x divide-separator rtl:divide-x-reverse">
					<Stat label="Published" value={String(q.data.digest.published.length)} />
					<Stat
						label="Held"
						value={String(q.data.digest.held.length)}
						tone={q.data.digest.held.length ? "warning" : undefined}
						href={q.data.digest.held.length ? { to: "/sites/$slug/posts", params: { slug: site.slug } } : undefined}
					/>
					<Stat label="Cost" value={money(q.data.digest.costUsd)} />
				</dl>
			)}
		</Group>
	);
}

function Stat({ label, value, tone, href }: { label: string; value: string; tone?: "warning"; href?: { to: string; params: Record<string, string> } }) {
	const figure = <span className={cn("font-display text-[1.375rem] font-semibold leading-tight tracking-[-0.02em] tabular", tone === "warning" ? "text-warning" : "text-foreground")}>{value}</span>;
	return (
		<div className="px-4 py-3">
			<dt className="text-footnote text-muted-foreground">{label}</dt>
			<dd className="mt-0.5">
				{href ? (
					<Link to={href.to} params={href.params} className="rounded-md underline-offset-4 hover:underline" aria-label={`${value} held. Review held posts`}>
						{figure}
					</Link>
				) : (
					figure
				)}
			</dd>
		</div>
	);
}

function Spend({ site }: { site: Site }) {
	const q = useQuery({ queryKey: keys.spend(site.id), queryFn: () => api.spend(site.id), staleTime: 30_000 });
	const title = q.data ? `Spend in ${monthName(q.data.month)}` : "Spend this month";
	return (
		<Group title={title} titleId="spend-title">
			{q.isPending ? (
				<div className="flex items-center gap-5 p-4" aria-busy="true">
					<div className="skeleton size-20 rounded-full" />
					<div className="flex-1 space-y-3">
						<div className="skeleton h-7 w-28" />
						<div className="skeleton h-4 w-40" />
					</div>
				</div>
			) : q.error ? (
				<ErrorState what="spend" onRetry={() => q.refetch()} retrying={q.isFetching} />
			) : (
				<>
					<div className="flex items-center gap-5 p-4">
						<BudgetRing spent={q.data.monthToDateUsd} budget={q.data.monthlyBudgetUsd} reached={q.data.budgetReached} />
						<div className="min-w-0">
							<p className="font-display text-[1.375rem] font-semibold leading-tight tracking-[-0.02em] text-foreground tabular">{money(q.data.monthToDateUsd)}</p>
							<p className="text-callout text-muted-foreground">
								of {moneyWhole(q.data.monthlyBudgetUsd)} budget, {money(Math.max(0, q.data.remainingUsd))} left
							</p>
							{q.data.budgetReached ? (
								<Status tone="danger" className="mt-2">
									Budget reached. Model calls stop until next month.
								</Status>
							) : null}
						</div>
					</div>
					{q.data.byJob.length ? (
						<div className="border-t border-separator px-4 pb-3 pt-2.5">
							<p className="mb-1 text-footnote font-medium text-muted-foreground">Where it went</p>
							<ul className="space-y-0.5">
								{[...q.data.byJob]
									.sort((a, b) => b.costUsd - a.costUsd)
									.slice(0, 4)
									.map((j) => (
										<li key={j.job} className="flex items-baseline justify-between gap-3 text-callout">
											<span className="truncate text-foreground">{jobLabel(j.job)}</span>
											<span className="shrink-0 text-muted-foreground tabular">{money(j.costUsd)}</span>
										</li>
									))}
							</ul>
						</div>
					) : null}
				</>
			)}
		</Group>
	);
}

/**
 * Spend against budget as a ring, the way Apple shows progress toward a goal. The ring
 * answers one question: how much of this month's budget is gone. It draws in once (GSAP).
 */
function BudgetRing({ spent, budget, reached }: { spent: number; budget: number; reached: boolean }) {
	const share = budget > 0 ? Math.min(1, spent / budget) : 0;
	const r = 46;
	const c = 2 * Math.PI * r;
	const arc = useRef<SVGCircleElement>(null);
	const pct = Math.round(share * 100);
	const color = reached ? "var(--danger)" : share >= 0.8 ? "var(--warning)" : "var(--tint-blue)";
	useGSAP(
		() => {
			const el = arc.current;
			if (!el) return;
			const mm = gsap.matchMedia();
			mm.add("(prefers-reduced-motion: no-preference)", () => {
				gsap.fromTo(el, { strokeDashoffset: c }, { strokeDashoffset: c * (1 - share), duration: 1.1, ease: "power3.out" });
			});
			return () => mm.revert();
		},
		{ dependencies: [share] },
	);
	return (
		<div className="relative size-20 shrink-0" role="meter" aria-valuemin={0} aria-valuemax={budget} aria-valuenow={spent} aria-label={`${pct}% of the monthly budget spent`}>
			<svg viewBox="0 0 112 112" className="size-full -rotate-90" aria-hidden="true">
				<circle cx="56" cy="56" r={r} fill="none" stroke="var(--fill-hover)" strokeWidth="10" />
				<circle ref={arc} cx="56" cy="56" r={r} fill="none" stroke={color} strokeWidth="10" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - share)} />
			</svg>
			<span aria-hidden="true" className="absolute inset-0 flex items-center justify-center text-callout font-semibold text-foreground tabular">
				{pct}%
			</span>
		</div>
	);
}

/* --------------------------------------------------------------------- runs */

function RecentRuns({ site }: { site: Site }) {
	// Embedding runs are housekeeping; Activity lists them, Overview doesn't.
	const q = useQuery({
		queryKey: keys.runs(site.id),
		queryFn: () => api.runs(site.id, 20),
		staleTime: 2_000,
		refetchInterval: (query) => runsRefetchInterval(query.state.data?.runs),
		select: (d) => ({ runs: d.runs.filter((r) => r.job !== "knowledge-embed").slice(0, 7) }),
	});
	return (
		<Group
			title="Recent runs"
			titleId="runs-title"
			action={
				<Link to="/sites/$slug/activity" params={{ slug: site.slug }} className="-me-1.5 rounded-md px-1.5 py-0.5 text-callout text-muted-foreground transition-colors hover:bg-fill hover:text-foreground">
					All activity
				</Link>
			}
		>
			{q.isPending ? (
				<SkeletonRows count={5} label="Loading runs" />
			) : q.error ? (
				<ErrorState what="runs" onRetry={() => q.refetch()} retrying={q.isFetching} />
			) : q.data.runs.length === 0 ? (
				<EmptyState title="No runs yet">Scheduled jobs start once the site is live. Run one now from Run job.</EmptyState>
			) : (
				q.data.runs.map((r) => <RunRow key={r.id} run={r} />)
			)}
		</Group>
	);
}

function RunRow({ run }: { run: Run }) {
	const s = runStatus(run);
	const at = run.finishedAt ?? run.startedAt ?? run.createdAt;
	const failed = run.status === "failed" || run.status === "refused";
	const error = failed ? runErrorText(run) : null;
	return (
		<Row
			title={jobLabel(run.job)}
			detail={
				error ? (
					<span className="text-danger" title={run.error ?? undefined}>
						{error}
					</span>
				) : undefined
			}
			trailing={
				<>
					{/* A glyph plus the word: success stays quiet, anything else is coloured. */}
					<span className={cn("inline-flex items-center gap-1.5 text-footnote", s.tone === "success" ? "text-muted-foreground" : s.tone === "danger" ? "text-danger" : s.tone === "warning" ? "text-warning" : "text-muted-foreground")}>
						<Icon icon={run.status === "succeeded" ? Tick02Icon : failed ? Alert02Icon : Clock01Icon} size={14} strokeWidth={2} className={run.status === "succeeded" ? "text-success" : undefined} />
						{s.word}
					</span>
					<time dateTime={at} title={fullDate(at)} className="w-20 text-end text-footnote text-muted-foreground tabular">
						{ago(at)}
					</time>
				</>
			}
		/>
	);
}
