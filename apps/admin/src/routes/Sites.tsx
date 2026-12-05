/**
 * Sites: every client site at a glance (publishing, spend against budget,
 * blog), and Add site. Adding asks for the URL only; the engine starts
 * learning the site at once and the new site's Overview shows the progress.
 */
import { slugFromDomain, type Site, type SiteListResponse } from "@aeo/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState, type FormEvent } from "react";
import { SiteTile } from "../components/SiteTile.tsx";
import { Link, useNavigate } from "react-router";
import { Modal } from "../components/Dialogs.tsx";
import { FieldError } from "../components/Form.tsx";
import { api, ApiRequestError } from "../lib/api.ts";
import { money, moneyWhole } from "../lib/format.ts";
import { keys, useSites, useStoreStatus } from "../lib/queries.ts";
import { useDocumentTitle } from "../lib/title.ts";
import "../styles/activity.css";

export function Sites() {
	useDocumentTitle("Sites");
	const q = useSites();
	const [adding, setAdding] = useState(false);
	const sites = q.data?.sites ?? [];

	return (
		<div className="page sites-page">
			<header className="page-header">
				<h1 className="page-title">Sites</h1>
				<div className="page-actions">
					<button className="btn btn-primary" type="button" onClick={() => setAdding(true)}>
						Add site
					</button>
				</div>
			</header>

			{q.isPending ? (
				<div className="list" aria-busy="true" aria-label="Loading sites">
					{[0, 1].map((i) => (
						<div key={i} className="list-row list-skeleton" aria-hidden="true">
							<div>
								<span className="skeleton" style={{ width: "30%" }} />
							</div>
						</div>
					))}
				</div>
			) : q.error ? (
				<div className="empty">
					<p className="empty-line">Couldn't load your sites. Check that the engine is running.</p>
					<button className="btn btn-secondary" type="button" onClick={() => q.refetch()}>
						Try again
					</button>
				</div>
			) : sites.length === 0 ? (
				<div className="empty">
					<p className="empty-line">
						<strong>No sites yet.</strong> Add a client's website and the engine starts learning it.
					</p>
					<button className="btn btn-secondary" type="button" onClick={() => setAdding(true)}>
						Add site
					</button>
				</div>
			) : (
				<div className="list sites-list" role="table" aria-label="Sites">
					<div className="list-row list-head" role="row">
						<div role="columnheader">Site</div>
						<div role="columnheader">Publishing</div>
						<div role="columnheader" className="sites-col-spend">
							Spend this month
						</div>
						<div role="columnheader">Blog</div>
					</div>
					{sites.map((s) => (
						<SiteRow key={s.id} site={s} />
					))}
				</div>
			)}

			<AddSite open={adding} onOpenChange={setAdding} sites={sites} />
		</div>
	);
}

function SiteRow({ site }: { site: Site }) {
	const spend = useQuery({ queryKey: keys.spend(site.id), queryFn: () => api.spend(site.id), staleTime: 30_000 });
	const store = useStoreStatus(site.id);
	const blog = store.data?.status;
	return (
		<div className="list-row" role="row">
			<div role="cell" className="list-main sites-main">
				<SiteTile site={site} />
				<div className="sites-name">
					<Link to={`/sites/${site.slug}`} className="list-open">
						<span className="list-title">{site.profile.name}</span>
					</Link>
					<span className="list-sub">{site.profile.domain}</span>
				</div>
			</div>
			<div role="cell">
				<span className="status" data-tone={site.profile.paused ? "neutral" : "success"}>
					{site.profile.paused ? "Paused" : "Live"}
				</span>
			</div>
			<div role="cell" className="sites-col-spend tabular">
				{spend.data ? (
					<span data-tone={spend.data.budgetReached ? "danger" : undefined} className="sites-spend">
						{money(spend.data.monthToDateUsd)} <span className="sites-of">of {moneyWhole(spend.data.monthlyBudgetUsd)}</span>
					</span>
				) : spend.error ? (
					<span className="kw-missing">Unknown</span>
				) : (
					<span className="skeleton" style={{ width: "5rem" }} />
				)}
			</div>
			<div role="cell">
				{blog === "connected" ? (
					<span className="status" data-tone="success">
						Connected
					</span>
				) : blog === "not_provisioned" ? (
					<span className="status">Not set up</span>
				) : blog === "unreachable" ? (
					<span className="status" data-tone="danger" title={store.data?.detail ?? undefined}>
						Unreachable
					</span>
				) : store.error ? (
					<span className="kw-missing">Unknown</span>
				) : (
					<span className="skeleton" style={{ width: "5rem" }} />
				)}
			</div>
		</div>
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
	const id = useId();

	const submit = async (e: FormEvent) => {
		e.preventDefault();
		const domain = domainFrom(url);
		if (!domain) {
			setError({ text: "Enter the site's address, like coinfiliate.com." });
			inputRef.current?.focus();
			return;
		}
		const existing = sites.find((s) => s.profile.domain === domain);
		if (existing) {
			setError({ text: `${domain} is already a site.`, existing });
			return;
		}
		setBusy(true);
		try {
			const res = await api.createSite({ slug: slugFromDomain(domain), profile: { name: nameFrom(domain), domain }, onboard: true });
			qc.setQueryData<SiteListResponse>(keys.sites, (d) => (d ? { sites: [...d.sites, res.site] } : { sites: [res.site] }));
			void qc.invalidateQueries({ queryKey: keys.sites });
			onOpenChange(false);
			setUrl("");
			navigate(`/sites/${res.site.slug}`);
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
		<Modal
			open={open}
			onOpenChange={(o) => {
				onOpenChange(o);
				if (!o) setError(null);
			}}
			title="Add site"
		>
			<form className="dialog-form" onSubmit={submit} noValidate>
				<div className="field">
					<label className="field-label" htmlFor={id}>
						Website
					</label>
					<input
						ref={inputRef}
						id={id}
						className="input"
						type="url"
						inputMode="url"
						autoComplete="off"
						spellCheck={false}
						placeholder="coinfiliate.com"
						value={url}
						autoFocus={!("ontouchstart" in window)}
						aria-invalid={error ? true : undefined}
						aria-describedby={error ? `${id}-error` : undefined}
						onChange={(e) => {
							setUrl(e.target.value);
							setError(null);
						}}
					/>
					{error ? (
						<FieldError id={`${id}-error`}>
							{error.text}{" "}
							{error.existing ? (
								<Link to={`/sites/${error.existing.slug}`} onClick={() => onOpenChange(false)}>
									Open it
								</Link>
							) : null}
						</FieldError>
					) : null}
				</div>
				<div className="dialog-actions">
					<button className="btn btn-secondary" type="button" onClick={() => onOpenChange(false)}>
						Cancel
					</button>
					<button className="btn btn-primary" type="submit" disabled={busy}>
						{busy ? "Adding…" : "Add site"}
					</button>
				</div>
			</form>
		</Modal>
	);
}
