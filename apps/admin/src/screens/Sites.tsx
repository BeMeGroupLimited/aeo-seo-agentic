/**
 * Sites: every client site at a glance, one grouped row each (name, domain, spend against
 * budget, live or paused, and the blog only when it needs attention), and Add site.
 * Adding asks for the address only; the engine starts learning the site at once and the
 * new site's Overview shows the progress.
 */
import { slugFromDomain, type Site, type SiteListResponse } from "@aeo/contracts";
import { Dialog as D } from "@base-ui/react/dialog";
import { Add01Icon, Globe02Icon } from "@hugeicons/core-free-icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { Group, RowLink } from "@/components/ui/group";
import { Page } from "@/components/ui/page";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { api, ApiRequestError } from "@/lib/api";
import { money, moneyWhole, plural } from "@/lib/format";
import { keys, useSites, useStoreStatus } from "@/lib/queries";
import { useDocumentTitle } from "@/lib/title";
import { cn } from "@/lib/utils";

export function Sites() {
	useDocumentTitle("Sites");
	const q = useSites();
	const { add } = useSearch({ strict: false }) as { add?: number };
	const navigate = useNavigate();
	const [adding, setAddingState] = useState(add === 1);
	useEffect(() => {
		if (add === 1) setAddingState(true);
	}, [add]);
	const setAdding = (open: boolean) => {
		setAddingState(open);
		// Closing clears ?add=1, so Back doesn't reopen the dialog.
		if (!open && add === 1) void navigate({ to: "/sites", search: {}, replace: true });
	};
	const sites = q.data?.sites ?? [];
	const live = sites.filter((s) => !s.profile.paused).length;

	return (
		<Page
			title="Sites"
			subtitle={q.data && sites.length > 0 ? `${sites.length} ${plural(sites.length, "site", "sites")}, ${live} live` : undefined}
			actions={
				<Button variant="primary" size="sm" icon={Add01Icon} onClick={() => setAdding(true)}>
					Add site
				</Button>
			}
		>
			{q.isPending ? (
				<Group>
					<SkeletonRows label="Loading sites" count={3} />
				</Group>
			) : q.error ? (
				<Group>
					<ErrorState what="your sites" onRetry={() => q.refetch()} retrying={q.isFetching} />
				</Group>
			) : sites.length === 0 ? (
				<Group>
					<EmptyState icon={Globe02Icon} title="No sites yet" action={<Button variant="primary" onClick={() => setAdding(true)}>Add site</Button>}>
						Add a client's website and the engine starts learning it. Nothing publishes until you switch the site on.
					</EmptyState>
				</Group>
			) : (
				<Group footer="New sites start paused. Each site's Overview has the switch to go live.">
					{sites.map((s) => (
						<SiteRow key={s.id} site={s} />
					))}
				</Group>
			)}
			<AddSite open={adding} onOpenChange={setAdding} sites={sites} />
		</Page>
	);
}

function SiteRow({ site }: { site: Site }) {
	const spend = useQuery({ queryKey: keys.spend(site.id), queryFn: () => api.spend(site.id), staleTime: 30_000 });
	const store = useStoreStatus(site.id);
	const blog = store.data?.status;
	const spendText = spend.data ? `${money(spend.data.monthToDateUsd)} of ${moneyWhole(spend.data.monthlyBudgetUsd)} this month` : spend.error ? "Spend unknown" : null;
	return (
		<RowLink
			to="/sites/$slug"
			params={{ slug: site.slug }}
			className="min-h-14 [--row-inset:3.5rem]"
			leading={
				// The site's initial on a neutral tile: an honest placeholder, not a logo.
				<span aria-hidden="true" className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-foreground text-footnote font-semibold text-background">
					{site.profile.name.charAt(0).toUpperCase()}
				</span>
			}
			title={<span className="font-medium">{site.profile.name}</span>}
			detail={
				// Domain and spend share a line on wide screens; on a phone spend drops to its own line instead of truncating.
				<span className="tabular">
					<span className="max-sm:block max-sm:truncate">{site.profile.domain}</span>
					{spendText ? (
						<span className={cn("max-sm:block max-sm:truncate", spend.data?.budgetReached && "text-danger")}>
							<span className="max-sm:hidden"> · </span>
							{spendText}
						</span>
					) : null}
				</span>
			}
			trailing={
				<span className="flex items-center gap-1.5">
					{blog === "unreachable" ? (
						<Status tone="danger" className="max-sm:hidden">
							Blog unreachable
						</Status>
					) : blog === "not_provisioned" ? (
						<Status className="max-sm:hidden">Blog not set up</Status>
					) : null}
					<Status tone={site.profile.paused ? "neutral" : "success"}>{site.profile.paused ? "Paused" : "Live"}</Status>
				</span>
			}
		/>
	);
}

/** "https://www.Example.com/pricing" → "example.com"; null when it isn't a web address. */
export function domainFrom(input: string): string | null {
	const raw = input.trim();
	if (!raw) return null;
	try {
		const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
		if (u.protocol !== "https:" && u.protocol !== "http:") return null;
		const host = u.hostname.toLowerCase().replace(/^www\./, "");
		return /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host) ? host : null;
	} catch {
		return null;
	}
}

/** A starting name from the domain ("coinfiliate.com" → "Coinfiliate"); it can be renamed in Settings. */
const nameFrom = (domain: string) => {
	const label = domain.split(".")[0] ?? domain;
	return label.charAt(0).toUpperCase() + label.slice(1);
};

function AddSite({ open, onOpenChange, sites }: { open: boolean; onOpenChange: (o: boolean) => void; sites: Site[] }) {
	const qc = useQueryClient();
	const navigate = useNavigate();
	const [url, setUrl] = useState("");
	const [error, setError] = useState<{ text: string; existing?: Site } | null>(null);
	const [busy, setBusy] = useState(false);
	const inputRef = useRef<HTMLInputElement>(null);
	const domain = domainFrom(url);

	const close = (o: boolean) => {
		onOpenChange(o);
		if (!o) setError(null);
	};

	const submit = async (e: FormEvent) => {
		e.preventDefault();
		if (!domain) {
			setError({ text: "Enter the site's address, like coinfiliate.com." });
			inputRef.current?.focus();
			return;
		}
		const existing = sites.find((s) => s.profile.domain === domain);
		if (existing) {
			setError({ text: `${domain} is already a site.`, existing });
			inputRef.current?.focus();
			return;
		}
		setBusy(true);
		try {
			const res = await api.createSite({ slug: slugFromDomain(domain), profile: { name: nameFrom(domain), domain }, onboard: true });
			qc.setQueryData<SiteListResponse>(keys.sites, (d) => (d ? { sites: [...d.sites, res.site] } : { sites: [res.site] }));
			void qc.invalidateQueries({ queryKey: keys.sites });
			close(false);
			setUrl("");
			void navigate({ to: "/sites/$slug", params: { slug: res.site.slug } });
		} catch (err) {
			setError({
				text:
					err instanceof ApiRequestError && err.status === 409
						? `${domain} is already a site.`
						: err instanceof ApiRequestError && err.status === 400
							? "The engine can't use that address. Check it and try again."
							: "Couldn't add the site. Check that the engine is running, then try again.",
			});
		} finally {
			setBusy(false);
		}
	};

	return (
		<D.Root open={open} onOpenChange={close}>
			<D.Portal>
				<D.Backdrop className="fixed inset-0 z-[80] bg-scrim transition-opacity duration-200 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
				<D.Popup
					initialFocus={inputRef}
					className="fixed left-1/2 top-1/2 z-[81] w-[min(calc(100vw-2rem),28rem)] -translate-x-1/2 -translate-y-1/2 rounded-sheet bg-elevated p-5 shadow-sheet outline-none transition-[opacity,scale] duration-200 ease-out data-[ending-style]:scale-[0.99] data-[ending-style]:opacity-0 data-[starting-style]:scale-[0.98] data-[starting-style]:opacity-0 max-sm:top-auto max-sm:bottom-3 max-sm:translate-y-0"
				>
					<D.Title className="text-title text-foreground">Add a site</D.Title>
					<D.Description className="mt-1 text-callout text-muted-foreground">The engine reads the site, then drafts a brand pack for you to check. The site starts paused, so nothing publishes yet.</D.Description>
					<form className="mt-4" onSubmit={submit} noValidate>
						<TextField
							ref={inputRef}
							label="Website"
							type="url"
							inputMode="url"
							autoComplete="off"
							autoCapitalize="off"
							spellCheck={false}
							placeholder="coinfiliate.com"
							value={url}
							onChange={(e) => {
								setUrl(e.target.value);
								setError(null);
							}}
							error={
								error ? (
									<>
										{error.text}{" "}
										{error.existing ? (
											<Link to="/sites/$slug" params={{ slug: error.existing.slug }} onClick={() => close(false)} className="font-semibold text-link underline-offset-2 hover:underline">
												Open it
											</Link>
										) : null}
									</>
								) : undefined
							}
							hint={domain && !error ? `It will be added as ${nameFrom(domain)} (${domain}). You can rename it in Settings.` : undefined}
						/>
						<div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
							<D.Close render={<Button variant="secondary">Cancel</Button>} />
							<Button variant="primary" type="submit" busy={busy}>
								{busy ? "Adding" : "Add site"}
							</Button>
						</div>
					</form>
				</D.Popup>
			</D.Portal>
		</D.Root>
	);
}
