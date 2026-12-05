/**
 * The app shell, like a macOS sidebar app (Mail, Notes).
 * - Desktop: a faint grey sidebar with the site switcher on top, the site's destinations in
 *   two quiet groups (monochrome glyphs, 13px labels) and the account at the foot. The
 *   current destination gets a grey pill that glides between rows, and a darker glyph.
 * - Phone: a tab bar for the four destinations used most, plus "More", a sheet with the
 *   rest (Activity, Settings, sites, account).
 */
import type { Site } from "@aeo/contracts";
import {
	Activity01Icon,
	BookOpen01Icon,
	DashboardSquare01Icon,
	Globe02Icon,
	Logout01Icon,
	Menu01Icon,
	News01Icon,
	Search01Icon,
	Settings02Icon,
	UnfoldMoreIcon,
} from "@hugeicons/core-free-icons";
import { useQueryClient } from "@tanstack/react-query";
import { Link, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { LayoutGroup, motion } from "motion/react";
import { useEffect, useState, type ReactNode } from "react";
import { BottomSheet } from "@/components/motion/bottom-sheet";
import { Icon, type IconSvgElement } from "@/components/ui/icon";
import { Menu, MenuItem, MenuLabel, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { Toaster } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { SPRING_TRAVEL } from "@/lib/motion";
import { useCurrentSite, useKeywordCounts, usePosts, useSession } from "@/lib/queries";
import { setAppearance, useAppearance, type Appearance } from "@/lib/theme";
import { cn } from "@/lib/utils";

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

export function Shell() {
	const { site, sites } = useCurrentSite();
	const location = useLocation();
	const [more, setMore] = useState(false);
	useEffect(() => setMore(false), [location.pathname]);
	useEffect(() => {
		if (site) localStorage.setItem("kdi.lastSite", site.slug);
	}, [site]);
	const active = currentKey(location.pathname, site?.slug);

	return (
		<div className="min-h-dvh lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
			<a href="#main" className="fixed left-3 top-3 z-[100] -translate-y-20 rounded-lg bg-primary px-3 py-1.5 text-callout font-medium text-primary-foreground focus:translate-y-0">
				Skip to content
			</a>
			<aside aria-label="Sidebar" className="sticky top-0 hidden h-dvh flex-col border-e border-border bg-sidebar lg:flex">
				<SidebarContents site={site} sites={sites} active={active} />
			</aside>

			<main id="main" tabIndex={-1} className="min-w-0 outline-none">
				<Outlet />
			</main>

			<TabBar site={site} active={active} onMore={() => setMore(true)} />
			<BottomSheet open={more} onOpenChange={setMore} title="More" snapPoints={["auto"]}>
				<SidebarContents site={site} sites={sites} active={active} inSheet />
			</BottomSheet>
			<Toaster />
		</div>
	);
}

function SidebarContents({ site, sites, active, inSheet }: { site: Site | undefined; sites: Site[]; active: string; inSheet?: boolean }) {
	const counts = useKeywordCounts(site?.id);
	const posts = usePosts(site?.id);
	const held = posts.data?.posts.filter((p) => p.state === "held").length;
	const badge: Record<string, { n?: number; label: string }> = {
		keywords: { n: counts?.new, label: "to review" },
		posts: { n: held, label: "held" },
	};
	const row = (d: Destination) => (
		<li key={d.key}>
			<NavRow to={`/sites/$slug${d.path}`} params={{ slug: site!.slug }} label={d.label} icon={d.icon} current={active === d.key} count={badge[d.key]?.n} countLabel={badge[d.key]?.label} />
		</li>
	);
	return (
		<div className={cn("flex min-h-0 flex-1 flex-col", inSheet ? "gap-3 pt-1" : "px-2.5 pb-2.5")}>
			{/* On desktop the switcher sits in a band exactly as tall as the page toolbar, so the top hairline runs straight across both panes. */}
			<div className={cn(!inSheet && "-mx-2.5 flex h-14 items-center border-b border-border px-2.5")}>
				<SiteSwitcher site={site} sites={sites} />
			</div>
			<nav aria-label={site ? site.profile.name : "All sites"} className={cn("min-h-0 flex-1 overflow-y-auto", !inSheet && "mt-3")}>
				<LayoutGroup id={inSheet ? "nav-sheet" : "nav-side"}>
					{site ? (
						<>
							<ul className="flex flex-col gap-px">{DESTINATIONS.filter((d) => d.group === "work").map(row)}</ul>
							<p className="mb-1 mt-5 px-2 text-footnote font-medium text-muted-foreground">Site</p>
							<ul className="flex flex-col gap-px">{DESTINATIONS.filter((d) => d.group === "site").map(row)}</ul>
						</>
					) : (
						<ul className="flex flex-col gap-px">
							<li>
								<NavRow to="/sites" label="Sites" icon={Globe02Icon} current={active === "sites"} />
							</li>
						</ul>
					)}
				</LayoutGroup>
			</nav>
			<AccountMenu />
		</div>
	);
}

function NavRow({ to, params, label, icon, current, count, countLabel }: { to: string; params?: Record<string, string>; label: string; icon: IconSvgElement; current: boolean; count?: number; countLabel?: string }) {
	return (
		<Link
			to={to}
			params={params}
			// Overview's path is a prefix of every site page; match it exactly so only one row is current.
			activeOptions={{ exact: to === "/sites/$slug", includeSearch: false }}
			aria-current={current ? "page" : undefined}
			className={cn(
				"relative flex h-8 items-center gap-2.5 rounded-lg px-2 text-callout text-foreground outline-none transition-colors duration-100 pointer-coarse:h-11",
				current ? "font-medium" : "hover:bg-fill",
			)}
		>
			{current ? <motion.span layoutId="nav-current" transition={SPRING_TRAVEL} className="absolute inset-0 rounded-lg bg-fill-hover" aria-hidden="true" /> : null}
			<Icon icon={icon} size={16} strokeWidth={current ? 2 : 1.75} className={cn("relative shrink-0", current ? "text-foreground" : "text-muted-foreground")} />
			<span className="relative min-w-0 flex-1 truncate">{label}</span>
			{count ? (
				<span className="relative tabular text-footnote text-muted-foreground" aria-label={`${count} ${countLabel ?? ""}`.trim()}>
					{count}
				</span>
			) : null}
		</Link>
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
				className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1 text-start outline-none transition-colors hover:bg-fill data-[popup-open]:bg-fill-hover"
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

function AccountMenu() {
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
			<MenuTrigger aria-label={`Account: ${email}`} className="mt-2 flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-start outline-none transition-colors hover:bg-fill data-[popup-open]:bg-fill-hover">
				<span aria-hidden="true" className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-fill-strong text-caption font-semibold uppercase text-muted-foreground">
					{email.charAt(0)}
				</span>
				<span className="min-w-0 flex-1 truncate text-callout text-foreground">{email}</span>
				<Icon icon={UnfoldMoreIcon} size={14} className="text-muted-foreground" />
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
