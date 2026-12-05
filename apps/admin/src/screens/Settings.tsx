/**
 * Settings: the site profile, in sections, the way System Settings is laid out.
 * - Desktop: the section list sits beside the open section; the list stays put while
 *   the form scrolls.
 * - Phone: the list is its own page; a section pushes in with "‹ Settings" to go back.
 * Edits across sections collect in one working copy (draft.ts). One save bar, shown only
 * while something is unsaved, saves them all, and says what to fix when a save is refused.
 * Secrets are write-only and save on their own (Add, Replace, Remove).
 */
import type { Site } from "@aeo/contracts";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { Link, Navigate, useParams } from "@tanstack/react-router";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Page } from "@/components/ui/page";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { Tile } from "@/components/ui/tile";
import { moneyWhole, plural } from "@/lib/format";
import { EXIT, SPRING_SMALL } from "@/lib/motion";
import { useCurrentSite, useSecrets, useSites } from "@/lib/queries";
import { useDocumentTitle } from "@/lib/title";
import { DESKTOP, useMedia } from "@/lib/use-media";
import { cn } from "@/lib/utils";
import { sectionsWithErrors, useSettingsDraft } from "./settings/draft.ts";
import type { FieldErrors } from "./settings/form.tsx";
import { CtaSection, LimitsSection, LookSection, NotificationsSection, RepoSection, RulesSection, SiteSection } from "./settings/sections.tsx";
import { isSectionId, SECTIONS, type SectionId } from "./settings/sections-meta.ts";

export function Settings() {
	const { site, isPending, error } = useCurrentSite();
	const sites = useSites();
	const params = useParams({ strict: false }) as { section?: string };
	const desktop = useMedia(DESKTOP);
	const section = isSectionId(params.section) ? params.section : null;
	const label = SECTIONS.find((s) => s.id === section)?.label;
	useDocumentTitle(label ? `Settings, ${label}` : "Settings", site?.profile.name);

	if (isPending)
		return (
			<Page title="Settings" busy>
				<div className="overflow-hidden surface">
					<SkeletonRows count={6} label="Loading settings" />
				</div>
			</Page>
		);
	if (!site)
		return (
			<Page title="Settings">
				{error ? (
					<div className="surface">
						<ErrorState what="this site's settings" onRetry={() => sites.refetch()} retrying={sites.isFetching} />
					</div>
				) : (
					<EmptyState title="This site doesn't exist">Pick another site from the switcher in the sidebar.</EmptyState>
				)}
			</Page>
		);
	if (params.section && !section) return <Navigate to="/sites/$slug/settings" params={{ slug: site.slug }} replace />;
	if (desktop && !section) return <Navigate to="/sites/$slug/settings/$section" params={{ slug: site.slug, section: "site" }} replace />;
	return <SettingsScreen site={site} section={section} desktop={desktop} />;
}

function SettingsScreen({ site, section, desktop }: { site: Site; section: SectionId | null; desktop: boolean }) {
	const draft = useSettingsDraft(site, section);
	const props = { site, work: draft.work, set: draft.set, errors: draft.errors };
	const meta = SECTIONS.find((s) => s.id === section);

	const body = section ? (
		<div data-settings-body className="flex min-w-0 flex-col gap-7">
			{section === "site" ? <SiteSection {...props} /> : null}
			{section === "look" ? <LookSection {...props} /> : null}
			{section === "calls-to-action" ? <CtaSection {...props} /> : null}
			{section === "rules" ? <RulesSection {...props} /> : null}
			{section === "limits" ? <LimitsSection {...props} /> : null}
			{section === "repository" ? <RepoSection {...props} /> : null}
			{section === "notifications" ? <NotificationsSection site={site} /> : null}
		</div>
	) : null;

	const bar = <SaveBar dirty={draft.dirty} saving={draft.saving} problem={draft.problem} onSave={() => void draft.save()} onDiscard={draft.discard} />;

	if (desktop && meta)
		return (
			<Page title="Settings" width="wide">
				<div className="grid grid-cols-[13.5rem_minmax(0,1fr)] items-start gap-8">
					<nav aria-label="Settings sections" className="sticky top-20">
						<SectionList site={site} current={section} errors={draft.errors} work={draft.work} />
					</nav>
					<div className="min-w-0 max-w-[46rem] pb-24">
						<div className="mb-5 flex items-center gap-2.5">
							<Tile icon={meta.icon} tint={meta.tint} />
							<h2 className="font-display text-title text-foreground">{meta.label}</h2>
						</div>
						{body}
					</div>
				</div>
				{bar}
			</Page>
		);

	if (meta)
		return (
			<Page title={meta.label} back={{ label: "Settings", to: "/sites/$slug/settings", params: { slug: site.slug } }} width="text">
				<div className="pb-24">{body}</div>
				{bar}
			</Page>
		);

	return (
		<Page title="Settings" width="text">
			<nav aria-label="Settings sections">
				<SectionList site={site} current={null} errors={draft.errors} work={draft.work} />
			</nav>
			{bar}
		</Page>
	);
}

/** The sections as Settings rows: tile, name, a one-line summary of what's set, and a marker when a field needs fixing. */
function SectionList({ site, current, errors, work }: { site: Site; current: SectionId | null; errors: FieldErrors; work: Site["profile"] }) {
	const secrets = useSecrets(site.id);
	const broken = sectionsWithErrors(errors);
	const slack = secrets.data?.secrets.some((s) => s.kind === "slack-webhook");
	const summary: Record<SectionId, string> = {
		site: `${work.domain}${work.path}`,
		look: `${work.theme.fonts.heading}, ${work.theme.colours.accent.toUpperCase()}`,
		"calls-to-action": work.callsToAction.length ? `${work.callsToAction.length} ${plural(work.callsToAction.length, "call to action", "calls to action")}` : "None yet",
		rules: `${work.forbiddenClaims.length} ${plural(work.forbiddenClaims.length, "forbidden claim", "forbidden claims")}`,
		limits: `${work.dailyCap} a day, ${moneyWhole(work.monthlyBudgetUsd)} a month`,
		repository: site.profile.repo.provider === "none" ? "No repository" : site.profile.repo.connected ? "Connected" : "Not connected",
		notifications: secrets.isPending ? " " : slack ? "Slack is set up" : "Slack not set up",
	};
	// Desktop: a compact sidebar-style list beside the open section (System Settings).
	if (current !== null)
		return (
			<ul className="flex flex-col gap-px">
				{SECTIONS.map((s) => {
					const active = current === s.id;
					return (
						<li key={s.id}>
							<Link
								to="/sites/$slug/settings/$section"
								params={{ slug: site.slug, section: s.id }}
								replace
								aria-current={active ? "page" : undefined}
								title={summary[s.id]}
								className={cn(
									"flex h-8 items-center gap-2 rounded-lg px-2 text-callout text-foreground outline-none transition-colors duration-100 pointer-coarse:h-11",
									active ? "bg-fill-hover font-medium" : "hover:bg-fill",
								)}
							>
								<Tile icon={s.icon} tint={s.tint} className="size-5 rounded-[5px] [&_svg]:size-3" />
								<span className="min-w-0 flex-1 truncate">{s.label}</span>
								{broken.has(s.id) ? <Status tone="danger" className="h-[1.125rem] px-1 text-caption">Fix</Status> : null}
							</Link>
						</li>
					);
				})}
			</ul>
		);
	// Phone: the list is its own page, as in iOS Settings, with what each section holds.
	return (
		<ul className="overflow-hidden surface">
			{SECTIONS.map((s) => (
				<li key={s.id} className="relative before:pointer-events-none before:absolute before:end-0 before:start-[2.875rem] before:top-0 before:h-px before:bg-separator first:before:hidden">
					<Link
						to="/sites/$slug/settings/$section"
						params={{ slug: site.slug, section: s.id }}
						className="flex min-h-12 items-center gap-3 px-3.5 py-2 outline-none transition-colors duration-100 hover:bg-card-hover focus-visible:bg-card-hover active:bg-fill"
					>
						<Tile icon={s.icon} tint={s.tint} />
						<span className="min-w-0 flex-1">
							<span className="block truncate text-body text-foreground">{s.label}</span>
							<span className="block truncate text-footnote text-muted-foreground">{summary[s.id]}</span>
						</span>
						{broken.has(s.id) ? <Status tone="danger">Fix</Status> : null}
						<Icon icon={ArrowRight01Icon} size={14} strokeWidth={2} className="shrink-0 text-muted-foreground/60 rtl:-scale-x-100" />
					</Link>
				</li>
			))}
		</ul>
	);
}

/**
 * The save bar: a compact dark bar at the bottom, the same surface as the toast. It exists
 * only while something is unsaved. When a save is refused it says what to fix.
 */
function SaveBar({ dirty, saving, problem, onSave, onDiscard }: { dirty: boolean; saving: boolean; problem: string | null; onSave: () => void; onDiscard: () => void }) {
	const reduce = useReducedMotion();
	// While the bar shows, focusing a field scrolls it clear of the bar (and the phone tab bar).
	useEffect(() => {
		if (!dirty) return;
		const root = document.documentElement;
		root.style.scrollPaddingBottom = "11rem";
		return () => {
			root.style.scrollPaddingBottom = "";
		};
	}, [dirty]);
	return (
		<div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] max-lg:pb-[calc(4.5rem+env(safe-area-inset-bottom))] lg:start-[15rem]">
			<AnimatePresence initial={false}>
				{dirty ? (
					<motion.div
						role="region"
						aria-label="Unsaved changes"
						initial={{ opacity: 0, y: reduce ? 0 : 16, scale: reduce ? 1 : 0.96 }}
						animate={{ opacity: 1, y: 0, scale: 1, transition: SPRING_SMALL }}
						exit={{ opacity: 0, y: reduce ? 0 : 8, transition: EXIT }}
						className="pointer-events-auto flex min-h-11 max-w-full flex-wrap items-center justify-end gap-1.5 rounded-xl bg-[#18181b] py-1.5 ps-4 pe-1.5 text-white shadow-toast dark:bg-[#2c2c30] dark:ring-1 dark:ring-white/10"
					>
						<p aria-live="polite" className={cn("me-1 min-w-0 flex-1 py-1 font-medium sm:me-2", problem ? "basis-full text-callout text-[#ff8a80] sm:basis-auto" : "text-callout text-white/90")}>
							{problem ?? "Unsaved changes"}
						</p>
						<button
							type="button"
							onClick={onDiscard}
							disabled={saving}
							className="h-8 shrink-0 rounded-lg px-3 text-callout font-medium text-white transition-[background-color,scale] duration-150 hover:bg-white/14 enabled:active:scale-[0.96] disabled:opacity-40 pointer-coarse:h-10"
						>
							Discard
						</button>
						<Button variant="primary" className="bg-white text-[#18181b] hover:bg-white/90 active:bg-white/80 dark:bg-white dark:text-[#18181b]" busy={saving} onClick={onSave}>
							{saving ? "Saving…" : (
								<>
									<span className="sm:hidden">Save</span>
									<span className="hidden sm:inline">Save changes</span>
								</>
							)}
						</Button>
					</motion.div>
				) : null}
			</AnimatePresence>
		</div>
	);
}
