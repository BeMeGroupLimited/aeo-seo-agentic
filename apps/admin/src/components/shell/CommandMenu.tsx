/**
 * Search (⌘K): jump to a page, a site, a keyword or a post by typing. It searches what the
 * admin already has (destinations, the site list, this site's keywords and posts), so
 * results are instant. Arrow keys move, Enter opens, Escape closes.
 */
import { Dialog as D } from "@base-ui/react/dialog";
import type { Site } from "@aeo/contracts";
import { News01Icon, Search01Icon } from "@hugeicons/core-free-icons";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon, type IconSvgElement } from "@/components/ui/icon";
import { Kbd } from "@/components/ui/kbd";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { keys, usePosts } from "@/lib/queries";
import { cn } from "@/lib/utils";

export interface CommandTarget {
	label: string;
	detail?: string;
	icon: IconSvgElement;
	go: () => void;
}

interface Section {
	title: string;
	items: CommandTarget[];
}

export function CommandMenu({ open, onOpenChange, site, sites, pages }: { open: boolean; onOpenChange: (open: boolean) => void; site: Site | undefined; sites: Site[]; pages: CommandTarget[] }) {
	const navigate = useNavigate();
	const [query, setQuery] = useState("");
	const [active, setActive] = useState(0);
	const listRef = useRef<HTMLDivElement>(null);
	const on = Boolean(site) && open;
	const toReview = useQuery({ queryKey: keys.keywords(site?.id ?? "none", "new"), queryFn: () => api.keywords(site!.id, "new"), enabled: on, staleTime: 15_000 });
	const backlog = useQuery({ queryKey: keys.keywords(site?.id ?? "none", "approved"), queryFn: () => api.keywords(site!.id, "approved"), enabled: on, staleTime: 15_000 });
	const posts = usePosts(site?.id);

	useEffect(() => {
		if (open) {
			setQuery("");
			setActive(0);
		}
	}, [open]);

	const sections = useMemo<Section[]>(() => {
		const q = query.trim().toLowerCase();
		const hit = (s: string | null | undefined) => !q || (s ?? "").toLowerCase().includes(q);
		const close = (fn: () => void) => () => {
			onOpenChange(false);
			fn();
		};
		const out: Section[] = [];
		const pageHits = pages.filter((p) => hit(p.label)).map((p) => ({ ...p, go: close(p.go) }));
		if (pageHits.length) out.push({ title: "Pages", items: pageHits });
		const siteHits = sites
			.filter((s) => hit(s.profile.name) || hit(s.profile.domain))
			.map((s) => ({ label: s.profile.name, detail: s.profile.domain, icon: Search01Icon, go: close(() => void navigate({ to: "/sites/$slug", params: { slug: s.slug } })) }));
		if (q && siteHits.length) out.push({ title: "Sites", items: siteHits.slice(0, 5) });
		if (site && q) {
			const kw = [
				...(toReview.data?.keywords ?? []).map((k) => ({ k, tab: undefined as string | undefined, where: "To review" })),
				...(backlog.data?.keywords ?? []).map((k) => ({ k, tab: "backlog", where: "Backlog" })),
			]
				.filter(({ k }) => hit(k.question))
				.slice(0, 6)
				.map(({ k, tab, where }) => ({
					label: k.question,
					detail: where,
					icon: Search01Icon,
					go: close(() => void navigate({ to: "/sites/$slug/keywords", params: { slug: site.slug }, search: (tab ? { tab } : {}) as never })),
				}));
			if (kw.length) out.push({ title: "Keywords", items: kw });
			const ps = (posts.data?.posts ?? [])
				.filter((p) => hit(p.title) || hit(p.slug))
				.slice(0, 6)
				.map((p) => ({
					label: p.title ?? p.slug ?? "Untitled post",
					detail: p.state.charAt(0).toUpperCase() + p.state.slice(1),
					icon: News01Icon,
					go: close(() => void navigate({ to: "/sites/$slug/posts/$postId", params: { slug: site.slug, postId: p.id } })),
				}));
			if (ps.length) out.push({ title: "Posts", items: ps });
		}
		return out;
	}, [query, pages, sites, site, toReview.data, backlog.data, posts.data, navigate, onOpenChange]);

	const flat = sections.flatMap((s) => s.items);
	useEffect(() => setActive(0), [query]);
	useEffect(() => {
		listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
	}, [active]);

	let index = -1;
	return (
		<D.Root open={open} onOpenChange={onOpenChange}>
			<D.Portal>
				<D.Backdrop className="fixed inset-0 z-[80] bg-scrim transition-opacity duration-150 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
				<D.Popup
					aria-label="Search"
					className="fixed left-1/2 top-[12vh] z-[81] flex max-h-[70vh] w-[min(calc(100vw-2rem),36rem)] -translate-x-1/2 flex-col overflow-hidden rounded-[var(--radius-shell)] bg-elevated shadow-sheet outline-none transition-[opacity,scale] duration-150 ease-out data-[ending-style]:scale-[0.99] data-[ending-style]:opacity-0 data-[starting-style]:scale-[0.98] data-[starting-style]:opacity-0"
				>
					<div className="flex items-center gap-2.5 border-b border-separator px-4">
						<Icon icon={Search01Icon} size={17} className="shrink-0 text-muted-foreground" />
						<input
							autoFocus
							value={query}
							onChange={(e) => setQuery(e.target.value)}
							onKeyDown={(e) => {
								if (e.key === "ArrowDown") {
									e.preventDefault();
									setActive((a) => Math.min(flat.length - 1, a + 1));
								} else if (e.key === "ArrowUp") {
									e.preventDefault();
									setActive((a) => Math.max(0, a - 1));
								} else if (e.key === "Enter") {
									e.preventDefault();
									flat[active]?.go();
								}
							}}
							placeholder="Search pages, keywords, posts and sites"
							aria-label="Search"
							aria-controls="command-results"
							aria-activedescendant={flat.length ? `command-${active}` : undefined}
							className="h-12 min-w-0 flex-1 bg-transparent text-body text-foreground outline-none placeholder:text-muted-foreground"
						/>
						<Kbd>Esc</Kbd>
					</div>
					<div ref={listRef} id="command-results" role="listbox" aria-label="Results" className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5">
						{sections.length === 0 ? (
							<p className="px-3 py-8 text-center text-callout text-muted-foreground">No results for “{query.trim()}”.</p>
						) : (
							sections.map((sec) => (
								<div key={sec.title} role="group" aria-label={sec.title} className="pb-1">
									<p className="px-3 pb-1 pt-2 text-footnote font-medium text-muted-foreground">{sec.title}</p>
									{sec.items.map((it) => {
										index += 1;
										const i = index;
										return (
											<button
												key={`${sec.title}-${i}`}
												id={`command-${i}`}
												data-index={i}
												type="button"
												role="option"
												aria-selected={i === active}
												onMouseMove={() => setActive(i)}
												onClick={it.go}
												className={cn("flex w-full items-center gap-3 rounded-[10px] px-3 py-2 text-start outline-none", i === active && "bg-fill-hover")}
											>
												<Icon icon={it.icon} size={16} className="shrink-0 text-muted-foreground" />
												<span className="min-w-0 flex-1 truncate text-body text-foreground">{it.label}</span>
												{it.detail ? <span className="shrink-0 text-footnote text-muted-foreground">{it.detail}</span> : null}
											</button>
										);
									})}
								</div>
							))
						)}
					</div>
				</D.Popup>
			</D.Portal>
		</D.Root>
	);
}
