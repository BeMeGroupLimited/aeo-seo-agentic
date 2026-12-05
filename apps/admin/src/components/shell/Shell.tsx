/**
 * The app shell, after the owner's sidebar reference (2026-12-06).
 * - Desktop sidebar, top to bottom: the site switcher and a collapse button; a search field
 *   (⌘K) that opens the command menu; the site's destinations as roomy rows (18px glyph,
 *   14px label) in two groups split by a divider; the Sites list with each site's initial
 *   and its live state; the account at the foot. The current row is a grey pill that glides
 *   between rows. Counts are pills; held posts are red, because they wait on a person.
 * - Collapsed, the sidebar is an icon rail: every row keeps its glyph, its pill marker and
 *   its accessible name.
 * - Phone: a tab bar for the four destinations used most, plus "More" with everything else.
 */
import type { Site } from "@aeo/contracts";
import {
	Activity01Icon,
	Add01Icon,
	BookOpen01Icon,
	DashboardSquare01Icon,
	Globe02Icon,
	Logout01Icon,
	Menu01Icon,
	News01Icon,
	Search01Icon,
	Settings02Icon,
	SidebarLeftIcon,
	UnfoldMoreIcon,
} from "@hugeicons/core-free-icons";
import { useQueryClient } from "@tanstack/react-query";
import { Link, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { LayoutGroup, motion } from "motion/react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { BottomSheet } from "@/components/motion/bottom-sheet";
import { Icon, type IconSvgElement } from "@/components/ui/icon";
import { Kbd } from "@/components/ui/kbd";
import { Menu, MenuItem, MenuLabel, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { Toaster } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { SPRING_TRAVEL } from "@/lib/motion";
import { useCurrentSite, useKeywordCounts, usePosts, useSession } from "@/lib/queries";
import { setAppearance, useAppearance, type Appearance } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { CommandMenu, type CommandTarget } from "./CommandMenu.tsx";

interface Destination {
	key: string;
	label: string;
	/** Path under /sites/$slug ("" for Overview). */
	path: "" | "/keywords" | "/posts" | "/knowledge" | "/activity" | "/settings";
	icon: IconSvgElement;
	/** In the phone tab bar (the rest live under More). */
	tab: boolean;
	group: "work" | "site";
}

export const DESTINATIONS: Destination[] = [
	{ group: "work", key: "overview", label: "Overview", path: "", icon: DashboardSquare01Icon, tab: true },
	{ group: "work", key: "keywords", label: "Keywords", path: "/keywords", icon: Search01Icon, tab: true },
	{ group: "work", key: "posts", label: "Posts", path: "/posts", icon: News01Icon, tab: true },
	{ group: "work", key: "knowledge", label: "Knowledge", path: "/knowledge", icon: BookOpen01Icon, tab: true },
	{ group: "site", key: "activity", label: "Activity", path: "/activity", icon: Activity01Icon, tab: false },
	{ group: "site", key: "settings", label: "Settings", path: "/settings", icon: Settings02Icon, tab: false },
];

/** Which destination a pathname belongs to. */
function currentKey(pathname: string, slug: string | undefined): string {
	if (!slug) return "sites";
	const rest = pathname.replace(`/sites/${slug}`, "");
	const hit = DESTINATIONS.find((d) => d.path && (rest === d.path || rest.startsWith(`${d.path}/`)));
	return hit?.key ?? "overview";
}

const COLLAPSE_KEY = "kdi.sidebar";

export function Shell() {
	const { site, sites } = useCurrentSite();
	const location = useLocation();
	const navigate = useNavigate();
	const [more, setMore] = useState(false);
	const [search, setSearch] = useState(false);
	const [collapsed, setCollapsed] = useState(() => typeof localStorage !== "undefined" && localStorage.getItem(COLLAPSE_KEY) === "1");
	useEffect(() => setMore(false), [location.pathname]);
	useEffect(() => {
		if (site) localStorage.setItem("kdi.lastSite", site.slug);
	}, [site]);
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
				e.preventDefault();
				setSearch((v) => !v);
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);
	const toggle = () =>
		setCollapsed((c) => {
			localStorage.setItem(COLLAPSE_KEY, c ? "0" : "1");
			return !c;
		});
	const active = currentKey(location.pathname, site?.slug);
	const pages = useMemo<CommandTarget[]>(
		() => [
			...(site ? DESTINATIONS.map((d) => ({ label: d.label, detail: site.profile.name, icon: d.icon, go: () => void navigate({ to: `/sites/$slug${d.path}`, params: { slug: site.slug } }) })) : []),
			{ label: "All sites", icon: Globe02Icon, go: () => void navigate({ to: "/sites" }) },
			{ label: "Add site", icon: Add01Icon, go: () => void navigate({ to: "/sites", search: { add: 1 } as never }) },
		],
		[site, navigate],
	);

	return (
		<div className={cn("min-h-dvh lg:grid", collapsed ? "lg:grid-cols-[4.5rem_minmax(0,1fr)]" : "lg:grid-cols-[16.5rem_minmax(0,1fr)]")}>
			<a href="#main" className="fixed left-3 top-3 z-[100] -translate-y-20 rounded-lg bg-primary px-3 py-1.5 text-callout font-medium text-primary-foreground focus:translate-y-0">
				Skip to content
			</a>
			<aside aria-label="Sidebar" className="sticky top-0 hidden h-dvh flex-col border-e border-border bg-sidebar lg:flex">
				<SidebarContents site={site} sites={sites} active={active} collapsed={collapsed} onToggle={toggle} onSearch={() => setSearch(true)} />
			</aside>

			<main id="main" tabIndex={-1} className="min-w-0 outline-none">
				<Outlet />
			</main>

			<TabBar site={site} active={active} onMore={() => setMore(true)} />
			<BottomSheet open={more} onOpenChange={setMore} title="More" snapPoints={["auto"]}>
				<SidebarContents site={site} sites={sites} active={active} inSheet onSearch={() => setSearch(true)} />
			</BottomSheet>
			<CommandMenu open={search} onOpenChange={setSearch} site={site} sites={sites} pages={pages} />
			<Toaster />
		</div>
	);
}

function SidebarContents({
	site,
	sites,
	active,
	inSheet,
	collapsed = false,
	onToggle,
	onSearch,
}: {
	site: Site | undefined;
	sites: Site[];
	active: string;
	inSheet?: boolean;
	collapsed?: boolean;
	onToggle?: () => void;
	onSearch: () => void;
}) {
	const counts = useKeywordCounts(site?.id);
	const posts = usePosts(site?.id);
	const held = posts.data?.posts.filter((p) => p.state === "held").length;
	const badge: Record<string, { n?: number; label: string; urgent?: boolean }> = {
		keywords: { n: counts?.new, label: "to review" },
		posts: { n: held, label: "held", urgent: true },
	};
	const row = (d: Destination) => (
		<li key={d.key}>
			<NavRow to={`/sites/$slug${d.path}`} params={{ slug: site!.slug }} label={d.label} icon={d.icon} current={active === d.key} collapsed={collapsed} count={badge[d.key]?.n} countLabel={badge[d.key]?.label} urgent={badge[d.key]?.urgent} />
		</li>
	);
	const divider = <div aria-hidden="true" className={cn("my-3 h-px bg-separator", collapsed ? "mx-2" : "mx-1")} />;
	return (
		<div className={cn("flex min-h-0 flex-1 flex-col", inSheet ? "gap-3 pt-1" : "px-3 pb-3")}>
			{/* On desktop the top band is exactly as tall as the page toolbar, so the top hairline runs straight across. */}
			<div className={cn(!inSheet && "-mx-3 flex h-14 items-center gap-1 border-b border-border px-3", collapsed && "justify-center px-0")}>
				{collapsed ? null : <SiteSwitcher site={site} sites={sites} />}
				{onToggle ? (
					<button
						type="button"
						onClick={onToggle}
						aria-expanded={!collapsed}
						aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
						title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
						className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-fill hover:text-foreground"
					>
						<Icon icon={SidebarLeftIcon} size={18} />
					</button>
				) : null}
			</div>

			<button
				type="button"
				onClick={onSearch}
				aria-label="Search"
				title="Search (⌘K)"
				className={cn(
					"flex h-10 items-center gap-2.5 rounded-xl border border-border text-start text-body text-muted-foreground outline-none transition-colors hover:bg-fill",
					!inSheet && "mt-3",
					collapsed ? "mx-auto w-10 justify-center px-0" : "w-full px-3",
				)}
			>
				<Icon icon={Search01Icon} size={17} className="shrink-0" />
				{collapsed ? null : (
					<>
						<span className="min-w-0 flex-1 truncate">Search…</span>
						<span className="flex gap-1" aria-hidden="true">
							<Kbd>⌘</Kbd>
							<Kbd>K</Kbd>
						</span>
					</>
				)}
			</button>

			<nav aria-label={site ? site.profile.name : "All sites"} className="mt-3 min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
				<LayoutGroup id={inSheet ? "nav-sheet" : "nav-side"}>
					{site ? (
						<>
							<ul className="flex flex-col gap-0.5">{DESTINATIONS.filter((d) => d.group === "work").map(row)}</ul>
							{divider}
							<ul className="flex flex-col gap-0.5">{DESTINATIONS.filter((d) => d.group === "site").map(row)}</ul>
						</>
					) : (
						<ul className="flex flex-col gap-0.5">
							<li>
								<NavRow to="/sites" label="All sites" icon={Globe02Icon} current={active === "sites"} collapsed={collapsed} />
							</li>
						</ul>
					)}
					{divider}
					<SitesList sites={sites} current={site} collapsed={collapsed} />
				</LayoutGroup>
			</nav>
			<AccountMenu collapsed={collapsed} />
		</div>
	);
}

function NavRow({
	to,
	params,
	label,
	icon,
	current,
	collapsed,
	count,
	countLabel,
	urgent,
}: {
	to: string;
	params?: Record<string, string>;
	label: string;
	icon: IconSvgElement;
	current: boolean;
	collapsed?: boolean;
	count?: number;
	countLabel?: string;
	urgent?: boolean;
}) {
	const countText = count ? `${count} ${countLabel ?? ""}`.trim() : null;
	return (
		<Link
			to={to}
			params={params}
			// Overview's path is a prefix of every site page; match it exactly so only one row is current.
			activeOptions={{ exact: to === "/sites/$slug", includeSearch: false }}
			aria-current={current ? "page" : undefined}
			aria-label={collapsed ? (countText ? `${label}, ${countText}` : label) : undefined}
			title={collapsed ? label : undefined}
			className={cn(
				"relative flex h-10 items-center gap-3 rounded-xl text-body font-medium outline-none transition-colors duration-100 pointer-coarse:h-12",
				collapsed ? "mx-auto w-10 justify-center" : "px-3",
				current ? "text-foreground" : "text-foreground/75 hover:bg-fill hover:text-foreground",
			)}
		>
			{current ? <motion.span layoutId="nav-current" transition={SPRING_TRAVEL} className="absolute inset-0 rounded-xl bg-fill-hover shadow-[inset_0_0_0_1px_var(--border)]" aria-hidden="true" /> : null}
			<Icon icon={icon} size={18} strokeWidth={current ? 2 : 1.75} className="relative shrink-0" />
			{collapsed ? (
				count ? <span aria-hidden="true" className={cn("absolute end-1 top-1 size-2 rounded-full", urgent ? "bg-danger" : "bg-foreground/60")} /> : null
			) : (
				<>
					<span className="relative min-w-0 flex-1 truncate">{label}</span>
					{count ? (
						<span
							className={cn("relative inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-caption font-semibold tabular", urgent ? "bg-danger text-white" : "bg-fill-hover text-foreground")}
							aria-label={countText ?? undefined}
						>
							{count}
						</span>
					) : null}
				</>
			)}
		</Link>
	);
}

/** Every site with its initial and whether it publishes, like the reference's team list. */
function SitesList({ sites, current, collapsed }: { sites: Site[]; current: Site | undefined; collapsed: boolean }) {
	const navigate = useNavigate();
	return (
		<section aria-label="Sites">
			{collapsed ? null : (
				<div className="mb-1 flex h-8 items-center justify-between px-3">
					<p className="text-footnote font-medium text-muted-foreground">Sites</p>
					<Link to="/sites" search={{ add: 1 } as never} aria-label="Add site" title="Add site" className="-me-1.5 inline-flex size-7 items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-fill hover:text-foreground">
						<Icon icon={Add01Icon} size={16} />
					</Link>
				</div>
			)}
			<ul className="flex flex-col gap-0.5">
				{sites.map((s) => {
					const live = !s.profile.paused;
					const here = current?.id === s.id;
					return (
						<li key={s.id}>
							{/* A plain link: the router's Link would also mark this "current" on Overview, beside the Overview row. */}
							<a
								href={`/sites/${s.slug}`}
								onClick={(e) => {
									if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
									e.preventDefault();
									void navigate({ to: "/sites/$slug", params: { slug: s.slug } });
								}}
								aria-label={`${s.profile.name}, ${live ? "live" : "paused"}`}
								title={collapsed ? `${s.profile.name} (${live ? "live" : "paused"})` : undefined}
								className={cn("relative flex h-10 items-center gap-3 rounded-xl outline-none transition-colors hover:bg-fill", collapsed ? "mx-auto w-10 justify-center" : "px-2.5")}
							>
								<span aria-hidden="true" className={cn("relative inline-flex size-7 shrink-0 items-center justify-center rounded-full text-footnote font-semibold", here ? "bg-foreground text-background" : "bg-fill-hover text-foreground")}>
									{s.profile.name.charAt(0).toUpperCase()}
									{/* The dot marks a real state: green while the site publishes. */}
									{live ? <span className="absolute -bottom-px -end-px size-2.5 rounded-full border-2 border-sidebar bg-success" /> : null}
								</span>
								{collapsed ? null : (
									<>
										<span className={cn("min-w-0 flex-1 truncate text-body", here ? "font-medium text-foreground" : "text-foreground/75")}>{s.profile.name}</span>
										<span className="text-footnote text-muted-foreground">{live ? "Live" : "Paused"}</span>
									</>
								)}
							</a>
						</li>
					);
				})}
			</ul>
		</section>
	);
}

function SiteSwitcher({ site, sites }: { site: Site | undefined; sites: Site[] }) {
	const navigate = useNavigate();
	const location = useLocation();
	const goTo = (s: Site) => {
		// Keep the same screen when switching sites; a post belongs to one site, so a post page falls back to Posts.
		const rest = site ? location.pathname.replace(`/sites/${site.slug}`, "").replace(/^\/posts\/.+$/, "/posts") : "";
		void navigate({ to: `/sites/${s.slug}${rest}` });
	};
	return (
		<Menu>
			<MenuTrigger
				aria-label={site ? `Site: ${site.profile.name}. Switch site` : "All sites. Choose a site"}
				className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 py-1 text-start outline-none transition-colors hover:bg-fill data-[popup-open]:bg-fill-hover"
			>
				{/* The site's initial on a neutral square: a placeholder, not a logo. */}
				<span aria-hidden="true" className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-foreground text-footnote font-semibold text-background">
					{site ? site.profile.name.charAt(0).toUpperCase() : <Icon icon={Globe02Icon} size={15} />}
				</span>
				<span className="min-w-0 flex-1">
					<span className="block truncate text-callout font-semibold text-foreground">{site?.profile.name ?? "All sites"}</span>
					<span className="block truncate text-footnote text-muted-foreground">{site ? site.profile.domain : `${sites.length} connected`}</span>
				</span>
				<Icon icon={UnfoldMoreIcon} size={14} className="text-muted-foreground" />
			</MenuTrigger>
			<MenuPopup>
				<MenuLabel>Switch site</MenuLabel>
				<MenuRadioGroup value={site?.id ?? ""}>
					{sites.map((s) => (
						<MenuRadioItem key={s.id} value={s.id} detail={s.profile.domain} onClick={() => goTo(s)}>
							{s.profile.name}
						</MenuRadioItem>
					))}
				</MenuRadioGroup>
				<MenuSeparator />
				<MenuItem icon={Globe02Icon} onClick={() => void navigate({ to: "/sites" })}>
					All sites
				</MenuItem>
			</MenuPopup>
		</Menu>
	);
}

const APPEARANCE: { value: Appearance; label: string }[] = [
	{ value: "dark", label: "Dark" },
	{ value: "light", label: "Light" },
	{ value: "system", label: "Match system" },
];

function AccountMenu({ collapsed }: { collapsed?: boolean }) {
	const session = useSession();
	const qc = useQueryClient();
	const navigate = useNavigate();
	const appearance = useAppearance();
	const email = session.data?.operator.email ?? "";
	const signOut = async () => {
		await api.logout();
		qc.clear();
		void navigate({ to: "/sign-in", replace: true });
	};
	return (
		<Menu>
			<MenuTrigger
				aria-label={`Account: ${email}`}
				title={collapsed ? email : undefined}
				className={cn("mt-2 flex items-center gap-2.5 rounded-xl py-2 text-start outline-none transition-colors hover:bg-fill data-[popup-open]:bg-fill-hover", collapsed ? "mx-auto w-10 justify-center" : "w-full px-2.5")}
			>
				<span aria-hidden="true" className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-fill-strong text-caption font-semibold uppercase text-muted-foreground">
					{email.charAt(0)}
				</span>
				{collapsed ? null : (
					<>
						<span className="min-w-0 flex-1 truncate text-callout text-foreground">{email}</span>
						<Icon icon={UnfoldMoreIcon} size={14} className="text-muted-foreground" />
					</>
				)}
			</MenuTrigger>
			<MenuPopup side="top">
				<MenuLabel>Appearance</MenuLabel>
				<MenuRadioGroup value={appearance} onValueChange={(v) => setAppearance(v as Appearance)}>
					{APPEARANCE.map((a) => (
						<MenuRadioItem key={a.value} value={a.value}>
							{a.label}
						</MenuRadioItem>
					))}
				</MenuRadioGroup>
				<MenuSeparator />
				<MenuItem icon={Logout01Icon} onClick={() => void signOut()}>
					Sign out
				</MenuItem>
			</MenuPopup>
		</Menu>
	);
}

/** The phone tab bar: a hairline-topped bar of glyphs and labels, clear of the home indicator. */
function TabBar({ site, active, onMore }: { site: Site | undefined; active: string; onMore: () => void }) {
	const tabs = DESTINATIONS.filter((d) => d.tab);
	const moreActive = Boolean(site) && !tabs.some((t) => t.key === active);
	return (
		<nav aria-label="Tabs" className="material-bar fixed inset-x-0 bottom-0 z-40 border-t border-border pb-[env(safe-area-inset-bottom)] lg:hidden">
			<ul className="mx-auto flex h-14 max-w-lg items-stretch">
				{site
					? tabs.map((d) => (
							<li key={d.key} className="flex-1">
								<TabItem to={`/sites/$slug${d.path}`} params={{ slug: site.slug }} label={d.label} icon={d.icon} current={active === d.key} />
							</li>
						))
					: (
							<li className="flex-1">
								<TabItem to="/sites" label="Sites" icon={Globe02Icon} current={active === "sites"} />
							</li>
						)}
				<li className="flex-1">
					<button type="button" onClick={onMore} aria-haspopup="dialog" className={cn("flex h-full w-full flex-col items-center justify-center gap-0.5 text-[0.625rem] font-medium outline-none", moreActive ? "text-foreground" : "text-muted-foreground")}>
						<Icon icon={Menu01Icon} size={21} strokeWidth={moreActive ? 2 : 1.75} />
						More
					</button>
				</li>
			</ul>
		</nav>
	);
}

function TabItem({ to, params, label, icon, current }: { to: string; params?: Record<string, string>; label: string; icon: IconSvgElement; current: boolean }): ReactNode {
	return (
		<Link to={to} params={params} activeOptions={{ exact: to === "/sites/$slug", includeSearch: false }} aria-current={current ? "page" : undefined} className={cn("flex h-full flex-col items-center justify-center gap-0.5 text-[0.625rem] font-medium outline-none", current ? "text-foreground" : "text-muted-foreground")}>
			<Icon icon={icon} size={21} strokeWidth={current ? 2 : 1.75} />
			{label}
		</Link>
	);
}
