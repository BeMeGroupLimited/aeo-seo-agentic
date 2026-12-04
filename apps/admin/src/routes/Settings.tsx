/**
 * Settings: the site profile, one section per page. Edits across sections
 * collect in one working copy, so moving between sections keeps them; one
 * save bar (only while something is unsaved) saves them all. Changes are
 * checked against SiteProfilePatchSchema first, and the engine's own refusals
 * (such as theme contrast) show beside the field they're about.
 *
 * Secrets are write-only and save on their own (Replace, Remove).
 */
import { SiteProfilePatchSchema, themeIssues, type RepoConnectRequest, type Site, type SiteListResponse, type SiteProfile } from "@aeo/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Navigate, NavLink, useNavigate, useParams } from "react-router";
import { detailsToErrors, issuesToErrors, SaveBar, type FieldErrors } from "../components/Form.tsx";
import { notify } from "../components/Toaster.tsx";
import { api, ApiRequestError } from "../lib/api.ts";
import { keys, useCurrentSite } from "../lib/queries.ts";
import { useDocumentTitle } from "../lib/title.ts";
import { CtaSection, LimitsSection, LookSection, NotificationsSection, RepoSection, RulesSection, SiteSection } from "./SettingsSections.tsx";
import "../styles/settings.css";

export const SECTIONS = [
	{ id: "site", label: "Site", fields: ["name", "domain", "path", "framework", "hookupLevel"] },
	{ id: "look", label: "Look", fields: ["theme"] },
	{ id: "calls-to-action", label: "Calls to action", fields: ["callsToAction"] },
	{ id: "rules", label: "Rules", fields: ["forbiddenClaims", "forbiddenTopics", "allowedOutboundDomains", "gates"] },
	{ id: "limits", label: "Schedule and limits", fields: ["timeZone", "dailyCap", "monthlyBudgetUsd", "crawlMaxPages"] },
	{ id: "repository", label: "Code repository", fields: ["repo"] },
	{ id: "notifications", label: "Notifications", fields: [] },
] as const;
type SectionId = (typeof SECTIONS)[number]["id"];

export function Settings() {
	const { site, isPending } = useCurrentSite();
	const { section } = useParams();
	const current = SECTIONS.find((s) => s.id === section);
	useDocumentTitle(current ? `Settings, ${current.label}` : "Settings", site?.profile.name);
	if (isPending) return <div className="page" aria-busy="true" />;
	if (!site) return <div className="page" />;
	if (!current) return <Navigate to={`/sites/${site.slug}/settings/site`} replace />;
	return <SettingsScreen key={site.id} site={site} section={current.id} />;
}

const PATCH_KEYS = ["name", "domain", "path", "framework", "hookupLevel", "theme", "callsToAction", "allowedOutboundDomains", "forbiddenClaims", "forbiddenTopics", "timeZone", "dailyCap", "monthlyBudgetUsd", "crawlMaxPages", "gates"] as const;

const cleanList = (xs: string[]) => xs.map((x) => x.trim()).filter(Boolean);

/** What the operator changed, as a profile patch (lists trimmed, blanks dropped). */
function patchOf(base: SiteProfile, work: SiteProfile): Record<string, unknown> {
	const w: SiteProfile = {
		...work,
		allowedOutboundDomains: cleanList(work.allowedOutboundDomains),
		forbiddenClaims: cleanList(work.forbiddenClaims),
		forbiddenTopics: cleanList(work.forbiddenTopics),
	};
	const patch: Record<string, unknown> = {};
	for (const k of PATCH_KEYS) if (JSON.stringify(base[k]) !== JSON.stringify(w[k])) patch[k] = w[k];
	return patch;
}

const repoChanged = (a: SiteProfile["repo"], b: SiteProfile["repo"]) => a.provider !== b.provider || (a.url ?? "") !== (b.url ?? "") || (a.path ?? "") !== (b.path ?? "");

function repoRequest(r: SiteProfile["repo"]): RepoConnectRequest {
	if (r.provider === "github") return { provider: "github", url: (r.url ?? "").trim() };
	if (r.provider === "local") return { provider: "local", path: (r.path ?? "").trim() };
	return { provider: "none" };
}

function sectionOf(path: string): SectionId {
	const top = path.split(".")[0];
	return (SECTIONS.find((s) => (s.fields as readonly string[]).includes(top ?? ""))?.id ?? "site") as SectionId;
}

function SettingsScreen({ site, section }: { site: Site; section: SectionId }) {
	const qc = useQueryClient();
	const navigate = useNavigate();
	const [work, setWork] = useState<SiteProfile>(() => structuredClone(site.profile));
	const [errors, setErrors] = useState<FieldErrors>({});
	const [saving, setSaving] = useState(false);

	// When the site changes underneath (another tab, an approve that added rules), take the new values if nothing is being edited.
	const [base, setBase] = useState(site.profile);
	useEffect(() => {
		if (JSON.stringify(site.profile) === JSON.stringify(base)) return;
		setWork((w) => (JSON.stringify(w) === JSON.stringify(base) ? structuredClone(site.profile) : w));
		setBase(site.profile);
	}, [site.profile, base]);

	const patch = useMemo(() => patchOf(base, work), [base, work]);
	const repoDirty = repoChanged(base.repo, work.repo);
	const dirty = Object.keys(patch).length > 0 || repoDirty;

	useEffect(() => {
		if (!dirty) return;
		const warn = (e: BeforeUnloadEvent) => e.preventDefault();
		window.addEventListener("beforeunload", warn);
		return () => window.removeEventListener("beforeunload", warn);
	}, [dirty]);

	// Theme contrast, live: the same check the engine and the blog apply.
	const themeErrors = useMemo(() => Object.fromEntries(themeIssues(work).map((i) => [i.path, themeIssueText(i.message)])), [work]);
	const allErrors = { ...themeErrors, ...errors };

	const set = (next: SiteProfile) => {
		setWork(next);
		if (Object.keys(errors).length) setErrors({});
	};

	const showErrors = (found: FieldErrors) => {
		setErrors(found);
		const first = Object.keys(found)[0];
		if (!first) return;
		const where = sectionOf(first);
		if (where !== section) {
			notify(`Fix the highlighted fields in ${SECTIONS.find((s) => s.id === where)!.label}, then save.`);
			navigate(`/sites/${site.slug}/settings/${where}`);
		} else notify("Fix the highlighted fields, then save.");
		requestAnimationFrame(() => document.querySelector<HTMLElement>(".settings-body [aria-invalid='true']")?.focus());
	};

	const save = async () => {
		const parsed = SiteProfilePatchSchema.safeParse(patch);
		if (!parsed.success) return showErrors(issuesToErrors(parsed.error.issues));
		if (Object.keys(themeErrors).length && patch.theme) return showErrors(themeErrors);
		if (repoDirty && work.repo.provider === "github" && !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+?(?:\.git)?\/?$/.test((work.repo.url ?? "").trim()))
			return showErrors({ "repo.url": "Enter the repository's GitHub address, like https://github.com/owner/repo." });
		if (repoDirty && work.repo.provider === "local" && !(work.repo.path ?? "").trim().startsWith("/")) return showErrors({ "repo.path": "Enter an absolute path on the worker, like /repos/site." });

		setSaving(true);
		let saved: Site = site;
		try {
			if (Object.keys(patch).length) saved = (await api.updateSite(site.id, parsed.data)).site;
			if (repoDirty) saved = (await api.connectRepo(site.id, repoRequest(work.repo))).site;
			qc.setQueryData<SiteListResponse>(keys.sites, (d) => (d ? { sites: d.sites.map((s) => (s.id === saved.id ? saved : s)) } : d));
			setBase(saved.profile);
			setWork(structuredClone(saved.profile));
			setErrors({});
			notify("Changes saved");
			if (saved.slug !== site.slug) navigate(`/sites/${saved.slug}/settings/${section}`, { replace: true });
		} catch (err) {
			if (err instanceof ApiRequestError && err.status === 400) {
				const raw = err.details;
				const found = detailsToErrors(raw);
				const stripped = found ? Object.fromEntries(Object.entries(found).map(([k, v]) => [k.replace(/^profile\./, ""), k.includes("theme.colours") ? themeIssueText(v.charAt(0).toLowerCase() + v.slice(1)) : v])) : null;
				if (stripped && Object.keys(stripped).length) showErrors(stripped);
				else if (repoDirty) showErrors({ [work.repo.provider === "github" ? "repo.url" : "repo.path"]: sentence(err.message) });
				else notify(`The engine refused the change: ${err.message}.`);
			} else if (err instanceof ApiRequestError && err.status === 409) {
				showErrors({ domain: "Another site already uses this domain." });
			} else notify("Couldn't save. Check your connection and try again.");
		} finally {
			setSaving(false);
		}
	};

	const props = { site, work, set, errors: allErrors };

	return (
		<div className="page settings-page">
			<header className="page-header">
				<h1 className="page-title">Settings</h1>
			</header>
			<div className="settings">
				<nav className="settings-nav" aria-label="Settings sections">
					{SECTIONS.map((s) => (
						<NavLink key={s.id} to={`/sites/${site.slug}/settings/${s.id}`} className="settings-link" replace>
							{s.label}
							{(s.fields as readonly string[]).some((f) => Object.keys(allErrors).some((k) => k === f || k.startsWith(`${f}.`))) ? <span className="settings-dot" aria-label="has a problem" /> : null}
						</NavLink>
					))}
				</nav>
				<div className="settings-body">
					{section === "site" ? <SiteSection {...props} /> : null}
					{section === "look" ? <LookSection {...props} /> : null}
					{section === "calls-to-action" ? <CtaSection {...props} /> : null}
					{section === "rules" ? <RulesSection {...props} /> : null}
					{section === "limits" ? <LimitsSection {...props} /> : null}
					{section === "repository" ? <RepoSection {...props} /> : null}
					{section === "notifications" ? <NotificationsSection site={site} /> : null}
				</div>
			</div>
			{dirty ? (
				<SaveBar
					onSave={save}
					saving={saving}
					onDiscard={() => {
						setWork(structuredClone(base));
						setErrors({});
					}}
				/>
			) : null}
		</div>
	);
}

const sentence = (s: string) => {
	const t = s.charAt(0).toUpperCase() + s.slice(1);
	return /[.!?]$/.test(t) ? t : `${t}.`;
};

const COLOUR_WORD: Record<string, string> = { text: "Text", muted: "Secondary text", background: "the background", surface: "the surface", accent: "Accent" };

/** "muted on surface has contrast 1.97:1, below the 4.5:1 …" → "Secondary text on the surface is 1.97:1; it needs 4.5:1. Make one of them darker or lighter." */
function themeIssueText(message: string): string {
	const m = /^(\w+) on (\w+) has contrast ([\d.]+):1, below the ([\d.]+):1/.exec(message);
	if (m) return `${COLOUR_WORD[m[1]!] ?? m[1]} on ${COLOUR_WORD[m[2]!]?.toLowerCase() ?? m[2]} is ${m[3]}:1; it needs ${m[4]}:1. Make one of them darker or lighter.`;
	if (/button labels/.test(message)) return "Neither white nor the text colour is readable on this accent, so buttons would be unreadable. Pick a darker or lighter accent.";
	return sentence(message);
}
