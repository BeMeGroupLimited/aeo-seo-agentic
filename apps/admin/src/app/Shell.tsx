/**
 * App shell: a full-height sidebar (site switcher, the site's screens, the
 * account) beside the content. Under 48rem the sidebar becomes a top bar and
 * its contents open in a sheet from the left, where the sidebar lives.
 */
import { Dialog } from "@base-ui/react/dialog";
import { Menu } from "@base-ui/react/menu";
import type { Site } from "@aeo/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { Icon } from "../components/Icon.tsx";
import { api } from "../lib/api.ts";
import { useCurrentSite, useKeywordCounts, useSession } from "../lib/queries.ts";

export function Shell() {
	const { site, sites } = useCurrentSite();
	const [sheetOpen, setSheetOpen] = useState(false);
	const location = useLocation();
	useEffect(() => setSheetOpen(false), [location.pathname]);

	return (
		<div className="shell">
			<a className="skip-link" href="#main">
				Skip to content
			</a>
			<aside className="sidebar" aria-label="Sidebar">
				<SidebarContents site={site} sites={sites} />
			</aside>

			<header className="topbar">
				<SiteSwitcher site={site} sites={sites} compact />
				<Dialog.Root open={sheetOpen} onOpenChange={setSheetOpen}>
					<Dialog.Trigger className="btn btn-quiet topbar-menu" aria-label="Open menu">
						<Icon name="menu" />
						<span>Menu</span>
					</Dialog.Trigger>
					<Dialog.Portal>
						<Dialog.Backdrop className="backdrop" />
						<Dialog.Popup className="sheet" aria-label="Menu">
							<SidebarContents site={site} sites={sites} />
						</Dialog.Popup>
					</Dialog.Portal>
				</Dialog.Root>
			</header>

			<main id="main" className="main" tabIndex={-1}>
				<Outlet />
			</main>
		</div>
	);
}

function SidebarContents({ site, sites }: { site: Site | undefined; sites: Site[] }) {
	const counts = useKeywordCounts(site?.id);
	return (
		<div className="sidebar-inner">
			<SiteSwitcher site={site} sites={sites} />
			{site ? (
				<nav className="nav" aria-label={site.profile.name}>
					<NavItem to={`/sites/${site.slug}`} end>
						Overview
					</NavItem>
					<NavItem to={`/sites/${site.slug}/keywords`} count={counts?.new}>
						Keywords
					</NavItem>
				</nav>
			) : null}
			<div className="sidebar-foot">
				<AccountMenu />
			</div>
		</div>
	);
}

function NavItem({ to, end, count, children }: { to: string; end?: boolean; count?: number; children: ReactNode }) {
	return (
		<NavLink to={to} end={end} className="nav-item">
			<span>{children}</span>
			{count ? (
				<span className="nav-count tabular" aria-label={`${count} to review`}>
					{count}
				</span>
			) : null}
		</NavLink>
	);
}

function SiteSwitcher({ site, sites, compact }: { site: Site | undefined; sites: Site[]; compact?: boolean }) {
	const navigate = useNavigate();
	const location = useLocation();
	const goTo = (s: Site) => {
		// Keep the same screen when switching sites.
		const rest = site ? location.pathname.replace(`/sites/${site.slug}`, "") : "";
		navigate(`/sites/${s.slug}${rest}`);
	};
	return (
		<Menu.Root>
			<Menu.Trigger className={compact ? "switcher switcher-compact" : "switcher"} aria-label={site ? `Site: ${site.profile.name}. Switch site` : "Choose a site"}>
				<span className="switcher-text">
					<span className="switcher-name">{site?.profile.name ?? "Choose a site"}</span>
					{site && !compact ? <span className="switcher-domain">{site.profile.domain}</span> : null}
				</span>
				<Icon name="selector" />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner className="positioner" sideOffset={6} align="start">
					<Menu.Popup className="popup">
						<Menu.RadioGroup value={site?.id ?? ""}>
							{sites.map((s) => (
								<Menu.RadioItem key={s.id} value={s.id} className="popup-item" closeOnClick onClick={() => goTo(s)}>
									<span className="popup-item-text">
										{s.profile.name}
										<span className="popup-item-detail">{s.profile.domain}</span>
									</span>
									<Menu.RadioItemIndicator className="popup-item-check" keepMounted={false}>
										<Icon name="check" />
									</Menu.RadioItemIndicator>
								</Menu.RadioItem>
							))}
						</Menu.RadioGroup>
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

function AccountMenu() {
	const session = useSession();
	const qc = useQueryClient();
	const navigate = useNavigate();
	const email = session.data?.operator.email ?? "";
	const signOut = async () => {
		await api.logout();
		qc.clear();
		navigate("/sign-in", { replace: true });
	};
	return (
		<Menu.Root>
			<Menu.Trigger className="account" aria-label={`Account: ${email}`}>
				<span className="account-email">{email}</span>
				<Icon name="selector" />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner className="positioner" side="top" sideOffset={6} align="start">
					<Menu.Popup className="popup">
						<div className="popup-label">Signed in as {email}</div>
						<Menu.Item className="popup-item" onClick={signOut}>
							Sign out
						</Menu.Item>
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}
