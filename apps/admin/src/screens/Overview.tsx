/**
 * Overview of one site. Its job: show the one next thing to do, then whether today,
 * money and runs are healthy. The next step is the focal point (a card with the count,
 * what it is and the button that does it). Live/Paused and Run job sit by the title.
 * A new site shows its onboarding (crawl, code read, brand pack) until the pack is approved.
 */
import type { Run, SetupBlocker, Site, SiteListResponse } from "@aeo/contracts";
import { Alert02Icon, ArrowDown01Icon, ArrowRight01Icon, BookOpen01Icon, Cancel01Icon, Clock01Icon, News01Icon, Search01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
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
import { EmptyState, ErrorState, SkeletonRows } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { Tile, type Tint } from "@/components/ui/tile";
import { notify } from "@/components/ui/toast";
import { api, ApiRequestError } from "@/lib/api";
import { ago, fullDate, jobLabel, money, moneyWhole, monthName, plural, runStatus, viewUrl } from "@/lib/format";
import { keys, runsRefetchInterval, useCurrentSite, useKeywordCounts, useKeywords, useKnowledgeStatus, usePosts, useStoreStatus } from "@/lib/queries";
import { useDocumentTitle } from "@/lib/title";
import { cn } from "@/lib/utils";
import { duration, runErrorText, TRIGGER_WORD } from "@/lib/words";
import { describeRun, when } from "@/lib/run-story";
import { jobGlyph } from "@/lib/glyphs";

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
				{/* Cards in one row share their top and bottom edges. */}
				<div className="grid gap-7 xl:grid-cols-[minmax(0,1fr)_22rem]">
					<div className="flex min-w-0 flex-col gap-7">
						<NextStep site={site} />
						<Pipeline site={site} />
					</div>
					<Spend site={site} />
				</div>
				<div className="grid gap-7 xl:grid-cols-[minmax(0,1fr)_22rem]">
					<RecentRuns site={site} />
					<RunsCalendar site={site} />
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

	// Going live publishes to a client's site, so it takes one deliberate press of a labelled
	// button; a segmented control would also switch on a stray arrow key.
	const [busy, setBusy] = useState(false);
	const press = async () => {
		setBusy(true);
		try {
			await change(paused ? "live" : "paused");
		} finally {
			setBusy(false);
		}
	};
	return (
		<div className="flex items-center gap-2">
			<Status tone={paused ? "neutral" : "success"}>{paused ? "Paused" : "Live"}</Status>
			<Button size="md" variant={paused ? "primary" : "secondary"} busy={busy} onClick={() => void press()}>
				{paused ? "Go live" : "Pause"}
			</Button>
		</div>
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
			<section aria-label="Up next" aria-busy="true" className="shell">
				<div className="skeleton mx-4 mb-2.5 mt-2 h-3.5 w-16" />
				<div className="surface px-4 py-5">
					<div className="skeleton h-8 w-56" />
					<div className="skeleton mt-3 h-3.5 w-72" />
				</div>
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
		<section aria-labelledby="next-title" className="shell">
			<h2 id="next-title" className="px-4 pb-2 pt-1.5 text-callout font-semibold text-foreground">
				Up next
			</h2>
			<div className="surface flex flex-col gap-4 px-4 py-5 sm:flex-row sm:items-center">
			<Tile icon={icon} tint={tint} size="lg" className="max-sm:hidden" />
			<div className="min-w-0 flex-1">
				<p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
					<CountUp value={figure} className="font-display text-figure text-foreground" />
					<span className="text-title text-foreground">{label}</span>
				</p>
				<p className="mt-1 max-w-[60ch] text-callout text-muted-foreground">{why}</p>
			</div>
			<div className="shrink-0">{action}</div>
		</div>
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

/**
 * Where content is right now, card on card: one inner card per stage with its count and the
 * actual item at the front of it (the top question, the next post), so the number has a face.
 */
function Pipeline({ site }: { site: Site }) {
	const counts = useKeywordCounts(site.id);
	const toReview = useKeywords(site.id, "new");
	const backlog = useKeywords(site.id, "approved");
	const posts = usePosts(site.id);
	const digest = useQuery({ queryKey: keys.digest(site.id), queryFn: () => api.digest(site.id), staleTime: 30_000, refetchInterval: 60_000 });
	const newest = (states: string[]) =>
		[...(posts.data?.posts ?? [])].filter((p) => states.includes(p.state)).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
	const writing = newest(["briefed", "drafted", "checked"]);
	const held = newest(["held"]);
	const live = newest(["published", "refreshed"]);
	const stages: { label: string; n: number | undefined; to: string; search?: Record<string, string>; front?: string | null; empty: string; tone?: "warning" }[] = [
		{ label: "To review", n: counts?.new, to: "/sites/$slug/keywords", front: toReview.data?.keywords[0]?.question, empty: "Research runs on Mondays" },
		{ label: "Backlog", n: counts?.approved, to: "/sites/$slug/keywords", search: { tab: "backlog" }, front: backlog.data?.keywords[0]?.question, empty: `The writer takes ${site.profile.dailyCap} a day` },
		{ label: "Being written", n: posts.data ? writing.length : undefined, to: "/sites/$slug/posts", search: { tab: "drafts" }, front: writing[0]?.title, empty: "Nothing in progress" },
		{ label: "Held", n: posts.data ? held.length : undefined, to: "/sites/$slug/posts", search: { tab: "held" }, front: held[0]?.title, empty: "Every check passed", tone: "warning" },
		{ label: "Live", n: posts.data ? live.length : undefined, to: "/sites/$slug/posts", search: { tab: "live" }, front: live[0]?.title, empty: "Nothing published yet" },
	];
	const d = digest.data?.digest;
	return (
		<section aria-labelledby="pipeline-title" className="shell">
			<div className="flex items-baseline justify-between gap-3 px-4 pb-2 pt-1.5">
				<h2 id="pipeline-title" className="text-callout font-semibold text-foreground">
					Pipeline
				</h2>
				{d ? (
					<span className="truncate text-footnote text-muted-foreground">
						Today: {d.published.length} published, {d.held.length} held, {money(d.costUsd)} spent
					</span>
				) : null}
			</div>
			{/* Phones swipe the stages sideways; wider screens show all five. */}
			<ol className="flex snap-x gap-1.5 overflow-x-auto [scrollbar-width:none] sm:grid sm:grid-cols-5 sm:overflow-visible">
				{stages.map((st) => (
					<li key={st.label} className="min-w-[9.5rem] shrink-0 snap-start sm:min-w-0">
						<Link
							to={st.to as "/sites/$slug/keywords"}
							params={{ slug: site.slug }}
							search={st.search as never}
							className="surface flex h-full flex-col gap-1 px-4 py-3 outline-none transition-colors hover:bg-card-hover focus-visible:bg-card-hover"
						>
							<span className="text-footnote text-muted-foreground">{st.label}</span>
							{st.n === undefined ? (
								<span className="skeleton mt-1 h-6 w-8" />
							) : (
								<span className={cn("font-display text-[1.375rem] font-semibold leading-tight tracking-[-0.02em] tabular", st.tone === "warning" && st.n > 0 ? "text-warning" : "text-foreground")}>{st.n}</span>
							)}
							<span className="mt-0.5 line-clamp-2 text-footnote text-muted-foreground">{st.n ? (st.front ?? "") : st.empty}</span>
						</Link>
					</li>
				))}
			</ol>
		</section>
	);
}

/**
 * Did jobs fail recently? The last 14 days as two calendar weeks, like a month view in
 * Calendar: each day shows how many jobs ran, on a green wash, or red when one failed.
 * Readable whether the data is sparse or busy. The cells settle in once per visit (GSAP).
 */
function RunsCalendar({ site }: { site: Site }) {
	const q = useQuery({ queryKey: ["sites", site.id, "runs-chart"], queryFn: () => api.runsPage(site.id, { limit: 200 }), staleTime: 60_000 });
	const ref = useRef<HTMLOListElement>(null);
	const days = Array.from({ length: 14 }, (_, i) => {
		const d = new Date();
		d.setHours(0, 0, 0, 0);
		d.setDate(d.getDate() - (13 - i));
		return d;
	});
	const buckets = days.map((d) => {
		const next = new Date(d);
		next.setDate(d.getDate() + 1);
		const runs = (q.data?.runs ?? []).filter((r) => r.job !== "knowledge-embed" && Date.parse(r.createdAt) >= d.getTime() && Date.parse(r.createdAt) < next.getTime());
		return { day: d, total: runs.length, failed: runs.filter((r) => r.status === "failed" || r.status === "refused").length };
	});
	const max = Math.max(1, ...buckets.map((b) => b.total));
	const lastFailure = (q.data?.runs ?? []).find((r) => r.status === "failed" || r.status === "refused");
	const since = days[0]!.getTime();
	const byJob = Object.entries(
		(q.data?.runs ?? [])
			.filter((r) => r.job !== "knowledge-embed" && Date.parse(r.createdAt) >= since)
			.reduce<Record<string, number>>((acc, r) => ({ ...acc, [r.job]: (acc[r.job] ?? 0) + 1 }), {}),
	)
		.sort((a, b) => b[1] - a[1])
		.slice(0, 4);
	const failed = buckets.reduce((n, b) => n + b.failed, 0);
	const total = buckets.reduce((n, b) => n + b.total, 0);
	const weekday = new Intl.DateTimeFormat(undefined, { weekday: "narrow" });
	const full = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "short", day: "numeric" });
	useGSAP(
		() => {
			if (!q.data || !ref.current) return;
			const mm = gsap.matchMedia();
			mm.add("(prefers-reduced-motion: no-preference)", () => {
				gsap.from(ref.current!.children, { opacity: 0, scale: 0.9, duration: 0.35, ease: "power2.out", stagger: 0.02 });
			});
			return () => mm.revert();
		},
		{ dependencies: [Boolean(q.data)], scope: ref },
	);
	return (
		<Group
			title="Runs, last 14 days"
			titleId="runs-cal-title"
			className="flex flex-col"
			bodyClassName="flex flex-1 flex-col"
			action={
				q.data ? (
					<span className="text-footnote text-muted-foreground">
						{total} runs
						{failed ? (
							<>
								, <span className="text-danger">{failed} failed</span>
							</>
						) : null}
					</span>
				) : undefined
			}
		>
			{q.isPending ? (
				<div className="skeleton m-4 flex-1" aria-busy="true" />
			) : q.error ? (
				<ErrorState what="runs" onRetry={() => q.refetch()} retrying={q.isFetching} />
			) : (
				<>
				<div className="p-4">
					<div aria-hidden="true" className="mb-1.5 grid grid-cols-7 gap-1.5 text-center text-caption text-muted-foreground">
						{days.slice(0, 7).map((d) => (
							<span key={d.toISOString()}>{weekday.format(d)}</span>
						))}
					</div>
					<ol ref={ref} className="grid grid-cols-7 gap-1.5">
						{buckets.map((b, i) => {
							const today = i === buckets.length - 1;
							const wash = b.total ? `color-mix(in srgb, var(--tint-green) ${Math.round(14 + (b.total / max) * 36)}%, transparent)` : undefined;
							const label = `${full.format(b.day)}: ${b.total ? `${b.total} ${b.total === 1 ? "run" : "runs"}` : "no runs"}${b.failed ? `, ${b.failed} failed` : ""}`;
							return (
								<li
									key={b.day.toISOString()}
									title={label}
									aria-label={label}
									style={{ background: wash }}
									className={cn(
										"relative flex aspect-square flex-col items-center justify-center rounded-lg text-footnote font-semibold tabular",
										b.total ? "text-foreground" : "bg-fill text-muted-foreground/60",
										today && "ring-1 ring-foreground/40 ring-offset-1 ring-offset-card",
									)}
								>
									{b.total || <span className="text-caption font-normal">{b.day.getDate()}</span>}
									{/* A red dot marks a day with a failed run; the count stays the day's total. */}
									{b.failed ? <span aria-hidden="true" className="absolute end-1 top-1 size-1.5 rounded-full bg-danger" /> : null}
								</li>
							);
						})}
					</ol>
				</div>
				{byJob.length ? (
					<ul className="flex-1 space-y-1.5 border-t border-separator px-4 py-3" aria-label="Runs by job">
						{byJob.map(([job, n]) => {
							const g = jobGlyph(job);
							return (
								<li key={job} className="flex items-center gap-2.5 text-footnote">
									<Tile icon={g.icon} tint={g.tint} />
									<span className="min-w-0 flex-1 truncate text-foreground">{jobLabel(job)}</span>
									<span className="text-muted-foreground tabular">{n}</span>
								</li>
							);
						})}
					</ul>
				) : (
					<div className="flex-1" />
				)}
				<div className="flex items-center gap-2 border-t border-separator px-4 py-2.5 text-footnote">
					{lastFailure ? (
						<>
							<span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-danger" />
							<span className="min-w-0 flex-1 truncate text-muted-foreground">
								Last failure: <span className="text-foreground">{jobLabel(lastFailure.job)}</span>, {ago(lastFailure.finishedAt ?? lastFailure.createdAt)}
							</span>
							<Link to="/sites/$slug/activity" params={{ slug: site.slug }} search={{ status: "failed" } as never} className="-me-1.5 -my-0.5 shrink-0 rounded-md px-1.5 py-0.5 text-muted-foreground transition-colors hover:bg-fill hover:text-foreground">
								Show failed runs
							</Link>
						</>
					) : (
						<span className="text-muted-foreground">No failed runs in the last 200.</span>
					)}
				</div>
				</>
			)}
		</Group>
	);
}

function Spend({ site }: { site: Site }) {
	const q = useQuery({ queryKey: keys.spend(site.id), queryFn: () => api.spend(site.id), staleTime: 30_000 });
	const title = q.data ? `Spend in ${monthName(q.data.month)}` : "Spend this month";
	// A straight-line projection from the month so far; labelled as a pace, not a forecast.
	const pace = (() => {
		if (!q.data) return null;
		const now = new Date();
		const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
		return (q.data.monthToDateUsd / Math.max(1, now.getDate())) * days;
	})();
	const jobs = q.data ? [...q.data.byJob].sort((a, b) => b.costUsd - a.costUsd).slice(0, 4) : [];
	const top = Math.max(0.0001, ...jobs.map((j) => j.costUsd));
	return (
		<section aria-labelledby="spend-title" className="shell flex flex-col">
			<div className="flex items-baseline justify-between gap-3 px-4 pb-2 pt-1.5">
				<h2 id="spend-title" className="text-callout font-semibold text-foreground">
					{title}
				</h2>
				{pace !== null && q.data ? <span className="text-footnote text-muted-foreground">On pace for {moneyWhole(pace)}</span> : null}
			</div>
			{q.isPending ? (
				<div className="surface flex flex-1 items-center gap-4 p-4" aria-busy="true">
					<div className="skeleton size-16 rounded-full" />
					<div className="flex-1 space-y-3">
						<div className="skeleton h-7 w-28" />
						<div className="skeleton h-4 w-40" />
					</div>
				</div>
			) : q.error ? (
				<div className="surface">
					<ErrorState what="spend" onRetry={() => q.refetch()} retrying={q.isFetching} />
				</div>
			) : (
				<div className="flex flex-1 flex-col gap-1.5">
					<div className="surface flex flex-1 items-center gap-4 px-4 py-3">
						<BudgetRing spent={q.data.monthToDateUsd} budget={q.data.monthlyBudgetUsd} reached={q.data.budgetReached} />
						<div className="min-w-0">
							<p className="font-display text-[1.375rem] font-semibold leading-tight tracking-[-0.02em] text-foreground tabular">{money(q.data.monthToDateUsd)}</p>
							<p className="text-footnote text-muted-foreground">
								of {moneyWhole(q.data.monthlyBudgetUsd)}, {money(Math.max(0, q.data.remainingUsd))} left
							</p>
							{q.data.budgetReached ? (
								<Status tone="danger" className="mt-2">
									Budget reached. Model calls stop until next month.
								</Status>
							) : null}
							<dl className="mt-2.5 grid grid-cols-2 gap-x-4 text-footnote">
								<dt className="text-muted-foreground">Daily average</dt>
								<dt className="text-muted-foreground">Resets</dt>
								<dd className="text-foreground tabular">{money(q.data.monthToDateUsd / Math.max(1, new Date().getDate()))}</dd>
								<dd className="text-foreground">{new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1))}</dd>
							</dl>
						</div>
					</div>
					{jobs.length ? (
						<ul className="surface space-y-1.5 px-4 py-3" aria-label="Spend by job">
							{jobs.map((j) => (
								<li key={j.job}>
									<div className="flex items-baseline justify-between gap-3 text-footnote">
										<span className="truncate text-foreground">
											{jobLabel(j.job)} <span className="text-muted-foreground">· {j.runs} {j.runs === 1 ? "run" : "runs"}</span>
										</span>
										<span className="shrink-0 text-muted-foreground tabular">{money(j.costUsd)}</span>
									</div>
									<div aria-hidden="true" className="mt-1 h-1 overflow-hidden rounded-full bg-fill">
										<div className="h-full rounded-full" style={{ width: `${(j.costUsd / top) * 100}%`, background: `var(--tint-${jobGlyph(j.job).tint})` }} />
									</div>
								</li>
							))}
						</ul>
					) : null}
				</div>
			)}
		</section>
	);
}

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
		<div className="relative size-16 shrink-0" role="meter" aria-valuemin={0} aria-valuemax={budget} aria-valuenow={spent} aria-label={`${pct}% of the monthly budget spent`}>
			<svg viewBox="0 0 112 112" className="size-full -rotate-90" aria-hidden="true">
				<circle cx="56" cy="56" r={r} fill="none" stroke="var(--fill-hover)" strokeWidth="10" />
				<circle ref={arc} cx="56" cy="56" r={r} fill="none" stroke={color} strokeWidth="10" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - share)} />
			</svg>
			<span aria-hidden="true" className="absolute inset-0 flex items-center justify-center text-footnote font-semibold text-foreground tabular">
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
		select: (d) => ({ runs: d.runs.filter((r) => r.job !== "knowledge-embed").slice(0, 6) }),
	});
	const posts = usePosts(site.id);
	const titleOf = (id: string) => posts.data?.posts.find((p) => p.id === id)?.title ?? undefined;
	return (
		<Group
			title="Recent runs"
			titleId="runs-title"
			className="flex flex-col"
			bodyClassName="flex-1"
			action={
				<Link to="/sites/$slug/activity" params={{ slug: site.slug }} className="-me-1.5 -my-0.5 rounded-md px-1.5 py-0.5 text-footnote text-muted-foreground transition-colors hover:bg-fill hover:text-foreground">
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
				q.data.runs.map((r) => <RunRow key={r.id} run={r} titleOf={titleOf} />)
			)}
		</Group>
	);
}

/** A run as what it did: the job, the outcome in a sentence, when it finished and what it cost. */
function RunRow({ run, titleOf }: { run: Run; titleOf: (id: string) => string | undefined }) {
	const s = runStatus(run);
	const at = run.finishedAt ?? run.startedAt ?? run.createdAt;
	const story = describeRun(run, titleOf);
	const took = (() => {
		const d = duration(run);
		return d === "0 s" ? null : d;
	})();
	const g = jobGlyph(run.job);
	return (
		<div className="relative flex min-h-14 items-start gap-3 px-4 py-2.5 before:pointer-events-none before:absolute before:inset-x-0 before:start-[3.25rem] before:top-0 before:h-px before:bg-separator first:before:hidden">
			<Tile icon={g.icon} tint={g.tint} className="mt-0.5" />
			<div className="min-w-0 flex-1">
				<p className="flex items-center gap-2 text-body text-foreground">
					<span className="truncate font-medium">{jobLabel(run.job)}</span>
					{run.status === "succeeded" ? null : <Status tone={s.tone}>{s.word}</Status>}
				</p>
				<p className={cn("truncate text-footnote", story?.tone === "danger" ? "text-danger" : story?.tone === "warning" ? "text-warning" : "text-muted-foreground")} title={story?.text}>
					{story?.text ?? TRIGGER_WORD[run.trigger]}
				</p>
			</div>
			<div className="shrink-0 text-end">
				<time dateTime={at} title={fullDate(at)} className="block text-footnote text-foreground tabular">
					{when(at)}
				</time>
				<span className="block text-footnote text-muted-foreground tabular">{[took, run.costUsd > 0 ? money(run.costUsd) : null].filter(Boolean).join(" · ") || TRIGGER_WORD[run.trigger]}</span>
			</div>
		</div>
	);
}
