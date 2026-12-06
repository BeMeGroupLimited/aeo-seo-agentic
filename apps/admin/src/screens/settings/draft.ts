/**
 * The Settings working copy. Edits across sections collect in one copy per site, kept
 * outside React so moving between sections (and, on phones, back to the section list)
 * keeps them. One save sends them all: the profile patch, then the repository change.
 */
import { SiteProfilePatchSchema, themeIssues, type RepoConnectRequest, type Site, type SiteListResponse, type SiteProfile } from "@aeo/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { notify } from "@/components/ui/toast";
import { api, ApiRequestError } from "@/lib/api";
import { keys } from "@/lib/queries";
import { detailsToErrors, issuesToErrors, sentence, type FieldErrors } from "./form.tsx";
import { SECTIONS, type SectionId } from "./sections-meta.ts";

interface Draft {
	base: SiteProfile;
	work: SiteProfile;
	errors: FieldErrors;
	/** What the save bar says when a save was refused ("Fix 2 fields in Look"). */
	problem: string | null;
}

const drafts = new Map<string, Draft>();
const listeners = new Set<() => void>();
let version = 0;
const emit = () => {
	version++;
	listeners.forEach((l) => l());
};

function update(siteId: string, next: Partial<Draft>) {
	const d = drafts.get(siteId);
	if (!d) return;
	drafts.set(siteId, { ...d, ...next });
	emit();
}

const PATCH_KEYS = ["name", "domain", "icon", "path", "framework", "hookupLevel", "theme", "callsToAction", "allowedOutboundDomains", "forbiddenClaims", "forbiddenTopics", "timeZone", "dailyCap", "monthlyBudgetUsd", "crawlMaxPages", "gates"] as const;
const cleanList = (xs: string[]) => xs.map((x) => x.trim()).filter(Boolean);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What the operator changed, as a profile patch (lists trimmed, blanks dropped). */
function patchOf(base: SiteProfile, work: SiteProfile): Record<string, unknown> {
	const w: SiteProfile = { ...work, allowedOutboundDomains: cleanList(work.allowedOutboundDomains), forbiddenClaims: cleanList(work.forbiddenClaims), forbiddenTopics: cleanList(work.forbiddenTopics) };
	const patch: Record<string, unknown> = {};
	for (const k of PATCH_KEYS) if (!same(base[k], w[k])) patch[k] = w[k];
	return patch;
}

const repoChanged = (a: SiteProfile["repo"], b: SiteProfile["repo"]) => a.provider !== b.provider || (a.url ?? "") !== (b.url ?? "") || (a.path ?? "") !== (b.path ?? "");

function repoRequest(r: SiteProfile["repo"]): RepoConnectRequest {
	if (r.provider === "github") return { provider: "github", url: (r.url ?? "").trim() };
	if (r.provider === "local") return { provider: "local", path: (r.path ?? "").trim() };
	return { provider: "none" };
}

export function sectionOf(path: string): SectionId {
	const top = path.split(".")[0] ?? "";
	return SECTIONS.find((s) => (s.fields as readonly string[]).includes(top))?.id ?? "site";
}

const COLOUR_WORD: Record<string, string> = { text: "Text", muted: "Secondary text", background: "the background", surface: "the surface", accent: "Accent" };

/** "muted on surface has contrast 1.97:1, below the 4.5:1 …" → a sentence that says what to change. */
export function themeIssueText(message: string): string {
	const m = /^(\w+) on (\w+) has contrast ([\d.]+):1, below the ([\d.]+):1/.exec(message);
	if (m) return `${COLOUR_WORD[m[1]!] ?? m[1]} on ${COLOUR_WORD[m[2]!]?.toLowerCase() ?? m[2]} is ${m[3]}:1; it needs ${m[4]}:1. Make one of them darker or lighter.`;
	if (/button labels/.test(message)) return "Neither white nor the text colour is readable on this accent, so buttons would be unreadable. Pick a darker or lighter accent.";
	return sentence(message);
}

export function useSettingsDraft(site: Site, section: SectionId | null) {
	const qc = useQueryClient();
	const navigate = useNavigate();
	if (!drafts.has(site.id)) drafts.set(site.id, { base: site.profile, work: structuredClone(site.profile), errors: {}, problem: null });
	useSyncExternalStore(
		(cb) => {
			listeners.add(cb);
			return () => listeners.delete(cb);
		},
		() => version,
	);
	const d = drafts.get(site.id)!;
	const [saving, setSaving] = useState(false);

	// When the site changes underneath (another tab, an approve that added rules), take the new values if nothing is being edited.
	useEffect(() => {
		const cur = drafts.get(site.id);
		if (!cur || same(site.profile, cur.base)) return;
		update(site.id, { base: site.profile, work: same(cur.work, cur.base) ? structuredClone(site.profile) : cur.work });
	}, [site.id, site.profile]);

	const patch = useMemo(() => patchOf(d.base, d.work), [d.base, d.work]);
	const repoDirty = repoChanged(d.base.repo, d.work.repo);
	const dirty = Object.keys(patch).length > 0 || repoDirty;

	useEffect(() => {
		if (!dirty) return;
		const warn = (e: BeforeUnloadEvent) => e.preventDefault();
		window.addEventListener("beforeunload", warn);
		return () => window.removeEventListener("beforeunload", warn);
	}, [dirty]);

	// Theme contrast, live: the same check the engine and the blog apply.
	const themeErrors = useMemo<FieldErrors>(() => Object.fromEntries(themeIssues(d.work).map((i) => [i.path, themeIssueText(i.message)])), [d.work]);
	const errors = { ...themeErrors, ...d.errors };

	const set = (work: SiteProfile) => update(site.id, { work, ...(Object.keys(d.errors).length || d.problem ? { errors: {}, problem: null } : {}) });

	const showErrors = (found: FieldErrors) => {
		const first = Object.keys(found)[0];
		const where = first ? sectionOf(first) : section;
		const count = Object.keys(found).length;
		const label = SECTIONS.find((s) => s.id === where)?.label ?? "Settings";
		const fields = count === 1 ? "the highlighted field" : "the highlighted fields";
		update(site.id, { errors: found, problem: where && where !== section ? `Fix ${fields} in ${label}, then save.` : `Fix ${fields}, then save.` });
		if (where && where !== section) void navigate({ to: "/sites/$slug/settings/$section", params: { slug: site.slug, section: where }, replace: true });
		requestAnimationFrame(() => setTimeout(() => document.querySelector<HTMLElement>("[data-settings-body] [aria-invalid='true']")?.focus(), 60));
	};

	const save = async () => {
		const parsed = SiteProfilePatchSchema.safeParse(patch);
		if (!parsed.success) return showErrors(issuesToErrors(parsed.error.issues));
		if (Object.keys(themeErrors).length && patch.theme) return showErrors(themeErrors);
		const work = d.work;
		if (repoDirty && work.repo.provider === "github" && !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+?(?:\.git)?\/?$/.test((work.repo.url ?? "").trim()))
			return showErrors({ "repo.url": "Enter the repository's GitHub address, like https://github.com/owner/repo." });
		if (repoDirty && work.repo.provider === "local" && !(work.repo.path ?? "").trim().startsWith("/")) return showErrors({ "repo.path": "Enter an absolute path on the worker, like /repos/site." });

		setSaving(true);
		let saved: Site = site;
		try {
			if (Object.keys(patch).length) saved = (await api.updateSite(site.id, parsed.data)).site;
			if (repoDirty) saved = (await api.connectRepo(site.id, repoRequest(work.repo))).site;
			qc.setQueryData<SiteListResponse>(keys.sites, (old) => (old ? { sites: old.sites.map((s) => (s.id === saved.id ? saved : s)) } : old));
			drafts.set(saved.id, { base: saved.profile, work: structuredClone(saved.profile), errors: {}, problem: null });
			emit();
			notify("Changes saved");
			if (saved.slug !== site.slug) {
				if (section) void navigate({ to: "/sites/$slug/settings/$section", params: { slug: saved.slug, section }, replace: true });
				else void navigate({ to: "/sites/$slug/settings", params: { slug: saved.slug }, replace: true });
			}
		} catch (err) {
			if (err instanceof ApiRequestError && err.status === 400) {
				const found = detailsToErrors(err.details);
				const stripped = found ? Object.fromEntries(Object.entries(found).map(([k, v]) => [k.replace(/^profile\./, ""), k.includes("theme.colours") ? themeIssueText(v.charAt(0).toLowerCase() + v.slice(1)) : v])) : null;
				if (stripped && Object.keys(stripped).length) showErrors(stripped);
				else if (repoDirty) showErrors({ [work.repo.provider === "github" ? "repo.url" : "repo.path"]: sentence(err.message) });
				else update(site.id, { problem: `The engine refused the change: ${err.message}.` });
			} else if (err instanceof ApiRequestError && err.status === 409) {
				showErrors({ domain: "Another site already uses this domain." });
			} else update(site.id, { problem: "Couldn't save. Check your connection and try again." });
		} finally {
			setSaving(false);
		}
	};

	const discard = () => update(site.id, { work: structuredClone(d.base), errors: {}, problem: null });

	return { work: d.work, base: d.base, set, errors, dirty, saving, save, discard, problem: d.problem };
}

/** Sections with a field that has a problem. */
export function sectionsWithErrors(errors: FieldErrors): Set<SectionId> {
	const out = new Set<SectionId>();
	for (const k of Object.keys(errors)) out.add(sectionOf(k));
	return out;
}
