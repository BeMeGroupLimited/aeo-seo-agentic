/** The Settings sections. Each edits the shared working copy of the profile. */
import { CTA_PLACEMENTS, ctaIds, FRAMEWORKS, contrastRatio, type CallToAction, type Site, type SiteProfile } from "@aeo/contracts";
import { Switch } from "@base-ui/react/switch";
import { useQueryClient } from "@tanstack/react-query";
import { useId, useState, type CSSProperties } from "react";
import { CopyLine } from "../components/CopyLine.tsx";
import { ConfirmDialog } from "../components/Dialogs.tsx";
import { ChoiceField, FormRow, FormSection, ListField, NumberField, TextAreaField, TextField, type FieldErrors } from "../components/Form.tsx";
import { Icon } from "../components/Icon.tsx";
import { notify } from "../components/Toaster.tsx";
import { api } from "../lib/api.ts";
import { ago, fullDate, jobLabel } from "../lib/format.ts";
import { keys, useJobs, useSecrets } from "../lib/queries.ts";
import { cronWords, SECRET_WORD } from "../lib/words.ts";

interface Props {
	site: Site;
	work: SiteProfile;
	set: (p: SiteProfile) => void;
	errors: FieldErrors;
}

// --- Site

const FRAMEWORK_LABEL: Record<(typeof FRAMEWORKS)[number], string> = {
	vite: "Vite",
	nextjs: "Next.js",
	astro: "Astro",
	nuxt: "Nuxt",
	sveltekit: "SvelteKit",
	wordpress: "WordPress",
	webflow: "Webflow",
	static: "Static site",
	other: "Other",
};

export function SiteSection({ work, set, errors }: Props) {
	return (
		<FormSection>
			<TextField label="Name" value={work.name} onChange={(v) => set({ ...work, name: v })} error={errors.name} inputProps={{ maxLength: 120 }} />
			<TextField label="Domain" value={work.domain} onChange={(v) => set({ ...work, domain: v.trim().toLowerCase() })} error={errors.domain} inputProps={{ spellCheck: false, autoComplete: "off", inputMode: "url" }} />
			<TextField label="Blog path" value={work.path} onChange={(v) => set({ ...work, path: v.trim() })} error={errors.path} inputProps={{ spellCheck: false, autoComplete: "off" }} hint={`Posts live at ${work.domain}${work.path}/…`} />
			<ChoiceField label="Framework" value={work.framework} onChange={(v) => set({ ...work, framework: v })} options={FRAMEWORKS.map((f) => ({ value: f, label: FRAMEWORK_LABEL[f] }))} error={errors.framework} />
			<ChoiceField
				label="Hookup"
				value={work.hookupLevel}
				onChange={(v) => set({ ...work, hookupLevel: v })}
				error={errors.hookupLevel}
				options={[
					{ value: "B", label: "Path rewrite" },
					{ value: "A", label: "Subdomain" },
					{ value: "C", label: "Framework package" },
				]}
			/>
		</FormSection>
	);
}

// --- Look

const COLOURS: { key: keyof SiteProfile["theme"]["colours"]; label: string }[] = [
	{ key: "background", label: "Background" },
	{ key: "text", label: "Text" },
	{ key: "muted", label: "Secondary text" },
	{ key: "surface", label: "Surface" },
	{ key: "accent", label: "Accent" },
];

export function LookSection({ site, work, set, errors }: Props) {
	const t = work.theme;
	const setTheme = (theme: SiteProfile["theme"]) => set({ ...work, theme });
	return (
		<>
			<LookPreview profile={work} />
			<FormSection title="Colours" id="look-colours">
				{COLOURS.map((c) => (
					<ColourRow key={c.key} label={c.label} value={t.colours[c.key]} error={errors[`theme.colours.${c.key}`]} onChange={(v) => setTheme({ ...t, colours: { ...t.colours, [c.key]: v } })} />
				))}
			</FormSection>
			<FormSection title="Logo and blog" id="look-logo">
				<TextField label="Wordmark" value={t.logo?.text ?? ""} onChange={(v) => setTheme({ ...t, logo: { ...(t.logo ?? {}), text: v || undefined } })} error={errors["theme.logo.text"]} inputProps={{ placeholder: site.profile.name, maxLength: 40 }} />
				<TextField
					label="Logo image"
					value={t.logo?.src ?? ""}
					onChange={(v) => setTheme({ ...t, logo: { ...(t.logo ?? {}), src: v.trim() || undefined } })}
					error={errors["theme.logo.src"]}
					inputProps={{ spellCheck: false, autoComplete: "off", placeholder: "/brand/logo.svg" }}
				/>
				<TextField label="Blog title" value={t.blog.title} onChange={(v) => setTheme({ ...t, blog: { ...t.blog, title: v } })} error={errors["theme.blog.title"]} inputProps={{ maxLength: 60 }} />
				<TextAreaField label="Blog description" value={t.blog.description ?? ""} onChange={(v) => setTheme({ ...t, blog: { ...t.blog, description: v || null } })} error={errors["theme.blog.description"]} rows={2} maxLength={200} />
			</FormSection>
			<FormSection title="Fonts" id="look-fonts">
				<TextField label="Headings" value={t.fonts.heading} onChange={(v) => setTheme({ ...t, fonts: { ...t.fonts, heading: v } })} error={errors["theme.fonts.heading"]} inputProps={{ spellCheck: false }} />
				<ChoiceField
					label="Heading weight"
					value={String(t.fonts.headingWeight)}
					onChange={(v) => setTheme({ ...t, fonts: { ...t.fonts, headingWeight: Number(v) } })}
					options={["400", "500", "600", "700", "800"].map((w) => ({ value: w, label: w }))}
					error={errors["theme.fonts.headingWeight"]}
				/>
				<TextField label="Body" value={t.fonts.body} onChange={(v) => setTheme({ ...t, fonts: { ...t.fonts, body: v } })} error={errors["theme.fonts.body"]} inputProps={{ spellCheck: false }} />
				<TextField
					label="Font stylesheet"
					value={t.fonts.cssUrl ?? ""}
					onChange={(v) => setTheme({ ...t, fonts: { ...t.fonts, cssUrl: v.trim() || null } })}
					error={errors["theme.fonts.cssUrl"]}
					inputProps={{ spellCheck: false, autoComplete: "off", placeholder: "https://fonts.googleapis.com/css2?family=…" }}
				/>
				{t.fonts.faces.length ? (
					<div className="form-row">
						<span className="form-label">Font files</span>
						<div className="form-control">
							<p className="form-static">{t.fonts.faces.map((f) => `${f.family} ${f.weight}`).join(", ")}</p>
						</div>
					</div>
				) : null}
			</FormSection>
		</>
	);
}

function ColourRow({ label, value, onChange, error }: { label: string; value: string; onChange: (v: string) => void; error?: string }) {
	const id = useId();
	const [text, setText] = useState(value);
	const shown = text.toLowerCase() === value.toLowerCase() || !/^#[0-9a-f]{6}$/i.test(text) ? text : value;
	return (
		<FormRow label={label} htmlFor={id} error={error}>
			{({ describedBy, invalid }) => (
				<span className="colour">
					<input
						type="color"
						className="colour-swatch"
						value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#000000"}
						aria-label={`${label} colour picker`}
						onChange={(e) => {
							setText(e.target.value);
							onChange(e.target.value);
						}}
					/>
					<input
						id={id}
						className="input colour-hex tabular"
						value={shown === value ? value : text}
						spellCheck={false}
						autoComplete="off"
						maxLength={7}
						aria-describedby={describedBy}
						aria-invalid={invalid}
						onChange={(e) => {
							const v = e.target.value.startsWith("#") ? e.target.value : `#${e.target.value}`;
							setText(v);
							if (/^#[0-9a-f]{6}$/i.test(v)) onChange(v.toLowerCase());
						}}
						onBlur={() => setText(value)}
					/>
				</span>
			)}
		</FormRow>
	);
}

/** A small version of the blog's header, in the site's own colours, wordmark and fonts. */
function LookPreview({ profile }: { profile: SiteProfile }) {
	const t = profile.theme;
	const c = t.colours;
	const ids = ctaIds(profile.callsToAction);
	const cta = t.headerCta ? profile.callsToAction[ids.indexOf(t.headerCta)] : undefined;
	const onAccent = contrastRatio("#ffffff", c.accent) >= contrastRatio(c.text, c.accent) ? "#ffffff" : c.text;
	const logoSrc = t.logo?.src ? (t.logo.src.startsWith("/") ? `https://${profile.domain}${t.logo.src}` : t.logo.src) : t.logoUrl;
	const [logoFailed, setLogoFailed] = useState(false);
	const family = (f: string) => (/^[A-Za-z0-9 _-]+$/.test(f) && f !== "system-ui" ? `"${f}", var(--font-sans)` : "var(--font-sans)");
	const style = { "--p-bg": c.background, "--p-text": c.text, "--p-muted": c.muted, "--p-accent": c.accent, "--p-surface": c.surface, "--p-on-accent": onAccent, "--p-heading": family(t.fonts.heading), "--p-body": family(t.fonts.body), "--p-weight": t.fonts.headingWeight } as CSSProperties;
	return (
		<figure className="look-preview" style={style} aria-label="Preview of the blog header">
			<div className="look-bar">
				{logoSrc && !logoFailed ? (
					<img className="look-logo" src={logoSrc} alt={t.logo?.text ?? profile.name} height={20} referrerPolicy="no-referrer" onError={() => setLogoFailed(true)} />
				) : (
					<span className="look-wordmark">{t.logo?.text ?? profile.name}</span>
				)}
				<span className="look-links">
					{t.headerLinks.slice(0, 4).map((l) => (
						<span key={l.label}>{l.label}</span>
					))}
				</span>
				{cta ? <span className="look-cta">{cta.label}</span> : null}
			</div>
			<div className="look-intro">
				<p className="look-title">{t.blog.title}</p>
				{t.blog.description ? <p className="look-desc">{t.blog.description}</p> : null}
				<p className="look-answer">The answer to each post sits on the surface colour, first thing on the page.</p>
			</div>
		</figure>
	);
}

// --- Calls to action

const PLACEMENT_LABEL: Record<(typeof CTA_PLACEMENTS)[number], string> = { top: "Top of the post", inline: "Inside the post", end: "End of the post", sidebar: "Sidebar" };

export function CtaSection({ work, set, errors }: Props) {
	const ctas = work.callsToAction;
	const ids = ctaIds(ctas);
	const setCta = (i: number, c: CallToAction) => set({ ...work, callsToAction: ctas.map((x, j) => (j === i ? c : x)) });
	const header = work.theme.headerCta;
	return (
		<>
			<FormSection>
				<ChoiceField
					label="Header button"
					value={header && ids.includes(header) ? header : ""}
					onChange={(v) => set({ ...work, theme: { ...work.theme, headerCta: v || null } })}
					options={[{ value: "", label: "None" }, ...ctas.map((c, i) => ({ value: ids[i]!, label: c.label || `Call to action ${i + 1}` }))]}
				/>
			</FormSection>
			{ctas.map((c, i) => (
				<FormSection
					key={i}
					title={c.label || `Call to action ${i + 1}`}
					id={`cta-${i}`}
					actions={
						<button className="btn btn-quiet row-action" type="button" onClick={() => set({ ...work, callsToAction: ctas.filter((_, j) => j !== i), theme: header === ids[i] ? { ...work.theme, headerCta: null } : work.theme })}>
							Remove
						</button>
					}
				>
					<TextField label="Button label" value={c.label} onChange={(v) => setCta(i, { ...c, label: v })} error={errors[`callsToAction.${i}.label`]} inputProps={{ maxLength: 80 }} />
					<TextField label="Link" value={c.url} onChange={(v) => setCta(i, { ...c, url: v.trim() })} error={errors[`callsToAction.${i}.url`]} inputProps={{ spellCheck: false, autoComplete: "off", inputMode: "url" }} />
					<ChoiceField label="Placement" value={c.placement} onChange={(v) => setCta(i, { ...c, placement: v })} options={CTA_PLACEMENTS.map((p) => ({ value: p, label: PLACEMENT_LABEL[p] }))} />
					<TextField label="Panel heading" value={c.title ?? ""} onChange={(v) => setCta(i, { ...c, title: v || undefined })} error={errors[`callsToAction.${i}.title`]} inputProps={{ maxLength: 90 }} />
					<TextAreaField label="Panel text" value={c.text ?? ""} onChange={(v) => setCta(i, { ...c, text: v || undefined })} error={errors[`callsToAction.${i}.text`]} rows={2} maxLength={200} />
				</FormSection>
			))}
			<div className="form-section">
				<button className="btn btn-secondary" type="button" onClick={() => set({ ...work, callsToAction: [...ctas, { label: "", url: `https://${work.domain}/`, placement: "end" }] })}>
					Add call to action
				</button>
			</div>
		</>
	);
}

// --- Rules

export function RulesSection({ work, set, errors }: Props) {
	const g = work.gates;
	const setGates = (next: Partial<SiteProfile["gates"]>) => set({ ...work, gates: { ...g, ...next } });
	return (
		<>
			<FormSection title="What posts may say" id="rules-say">
				<ListField label="Forbidden claims" items={work.forbiddenClaims} onChange={(v) => set({ ...work, forbiddenClaims: v })} errors={errors} path="forbiddenClaims" addLabel="Add a forbidden claim" multiline />
				<ListField label="Forbidden topics" items={work.forbiddenTopics} onChange={(v) => set({ ...work, forbiddenTopics: v })} errors={errors} path="forbiddenTopics" addLabel="Add a forbidden topic" multiline />
				<ListField label="Allowed outbound domains" items={work.allowedOutboundDomains} onChange={(v) => set({ ...work, allowedOutboundDomains: v.map((x) => x.toLowerCase()) })} errors={errors} path="allowedOutboundDomains" addLabel="Add a domain" placeholder="example.com" short />
			</FormSection>
			<FormSection title="Checks" id="rules-checks">
				<NumberField label="Review score to pass" value={g.reviewMinScore} onChange={(v) => setGates({ reviewMinScore: v })} error={errors["gates.reviewMinScore"]} min={0} max={10} step={0.5} suffix="out of 10" />
				<NumberField label="Similarity limit" value={Math.round(g.originalMaxSimilarity * 100)} onChange={(v) => setGates({ originalMaxSimilarity: v / 100 })} error={errors["gates.originalMaxSimilarity"]} min={0} max={100} step={1} suffix="% similar, at most" />
				<NumberField label="Answer, fewest words" value={g.answerMinWords} onChange={(v) => setGates({ answerMinWords: v })} error={errors["gates.answerMinWords"]} min={1} max={500} />
				<NumberField label="Answer, most words" value={g.answerMaxWords} onChange={(v) => setGates({ answerMaxWords: v })} error={errors["gates.answerMaxWords"]} min={1} max={500} />
				<NumberField label="Links to the site" value={g.minInternalLinks} onChange={(v) => setGates({ minInternalLinks: v })} error={errors["gates.minInternalLinks"]} min={0} max={50} suffix="at least" />
				<SwitchRow label="Check each claim with a model" checked={g.factsEntailment} onChange={(v) => setGates({ factsEntailment: v })} />
				<SwitchRow label="Check rules with a model" checked={g.rulesModelCheck} onChange={(v) => setGates({ rulesModelCheck: v })} />
			</FormSection>
		</>
	);
}

function SwitchRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
	const id = useId();
	return (
		<div className="form-row">
			<label className="form-label" htmlFor={id}>
				{label}
			</label>
			<div className="form-control">
				<Switch.Root id={id} className="switch" checked={checked} onCheckedChange={onChange}>
					<Switch.Thumb className="switch-thumb" />
				</Switch.Root>
			</div>
		</div>
	);
}

// --- Schedule and limits

const ZONES: string[] = (() => {
	try {
		return (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf("timeZone");
	} catch {
		return ["UTC"];
	}
})();

export function LimitsSection({ site, work, set, errors }: Props) {
	const jobs = useJobs(site.id);
	const scheduled = (jobs.data?.jobs ?? []).filter((j) => j.schedule);
	const zones = ZONES.includes(work.timeZone) ? ZONES : [work.timeZone, ...ZONES];
	return (
		<>
			<FormSection>
				<ChoiceField label="Time zone" value={work.timeZone} onChange={(v) => set({ ...work, timeZone: v })} options={zones.map((z) => ({ value: z, label: z.replaceAll("_", " ") }))} error={errors.timeZone} />
				<NumberField label="Posts a day" value={work.dailyCap} onChange={(v) => set({ ...work, dailyCap: v })} error={errors.dailyCap} min={0} max={50} suffix="at most" />
				<NumberField label="Monthly budget" value={work.monthlyBudgetUsd} onChange={(v) => set({ ...work, monthlyBudgetUsd: v })} error={errors.monthlyBudgetUsd} min={0} max={10000} step={10} suffix="US dollars" />
				<NumberField label="Pages per crawl" value={work.crawlMaxPages} onChange={(v) => set({ ...work, crawlMaxPages: v })} error={errors.crawlMaxPages} min={1} max={500} suffix="at most" />
			</FormSection>
			<FormSection title="Schedule" id="limits-schedule">
				{jobs.isPending ? (
					<span className="skeleton" style={{ width: "40%" }} />
				) : jobs.error ? (
					<p className="block-empty">Couldn't load the schedule.</p>
				) : (
					<dl className="schedule">
						{scheduled.map((j) => (
							<div key={j.name} className="schedule-row">
								<dt>{jobLabel(j.name)}</dt>
								<dd>{cronWords(j.schedule)}</dd>
							</div>
						))}
					</dl>
				)}
			</FormSection>
		</>
	);
}

// --- Code repository

export function RepoSection({ site, work, set, errors }: Props) {
	const r = work.repo;
	const providerOptions = [
		{ value: "github" as const, label: "GitHub" },
		{ value: "none" as const, label: "No repository" },
		...(r.provider === "local" || site.profile.repo.provider === "local" ? [{ value: "local" as const, label: "Local checkout" }] : []),
	];
	const webhookUrl = `${window.location.origin}/api/webhooks/github/${site.id}`;
	return (
		<>
			<FormSection>
				<div className="form-row">
					<span className="form-label">Status</span>
					<div className="form-control">
						<span className="status" data-tone={site.profile.repo.connected ? "success" : "neutral"}>
							{site.profile.repo.connected ? `Connected${site.profile.repo.url ? `, ${site.profile.repo.url.replace(/^https:\/\/github\.com\//, "")}` : ""}` : "Not connected"}
						</span>
					</div>
				</div>
				<ChoiceField label="Repository" value={r.provider} onChange={(v) => set({ ...work, repo: { ...r, provider: v } })} options={providerOptions} />
				{r.provider === "github" ? (
					<TextField label="GitHub address" value={r.url ?? ""} onChange={(v) => set({ ...work, repo: { ...r, url: v || null } })} error={errors["repo.url"]} inputProps={{ spellCheck: false, autoComplete: "off", placeholder: "https://github.com/owner/repo", inputMode: "url" }} />
				) : null}
				{r.provider === "local" ? <TextField label="Checkout path" value={r.path ?? ""} onChange={(v) => set({ ...work, repo: { ...r, path: v || null } })} error={errors["repo.path"]} inputProps={{ spellCheck: false, autoComplete: "off" }} /> : null}
			</FormSection>
			{r.provider === "github" ? (
				<FormSection title="Access" id="repo-access">
					<SecretRow site={site} kind="github-token" label="Read-only token" />
					<SecretRow site={site} kind="github-webhook" label="Webhook secret" />
					<div className="form-row">
						<span className="form-label">Webhook address</span>
						<div className="form-control">
							<CopyLine text={webhookUrl} />
						</div>
					</div>
				</FormSection>
			) : null}
		</>
	);
}

// --- Notifications

export function NotificationsSection({ site }: { site: Site }) {
	return (
		<FormSection>
			<SecretRow site={site} kind="slack-webhook" label="Slack webhook" note="New keyword batches post to this Slack channel." placeholder="https://hooks.slack.com/services/…" />
		</FormSection>
	);
}

// --- secrets: write-only

function SecretRow({ site, kind, label, note, placeholder }: { site: Site; kind: string; label: string; note?: string; placeholder?: string }) {
	const q = useSecrets(site.id);
	const qc = useQueryClient();
	const current = q.data?.secrets.find((s) => s.kind === kind);
	const [editing, setEditing] = useState(false);
	const [value, setValue] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [confirm, setConfirm] = useState(false);
	const id = useId();
	const refresh = () => void qc.invalidateQueries({ queryKey: keys.secrets(site.id) });

	const save = async () => {
		if (!value.trim()) {
			setError(`Paste the ${label.toLowerCase()} first.`);
			return;
		}
		setBusy(true);
		try {
			await api.putSecret(site.id, kind, value.trim());
			setValue("");
			setEditing(false);
			refresh();
			notify(`${label} saved`);
		} catch {
			setError("Couldn't save it. Check your connection and try again.");
		} finally {
			setBusy(false);
		}
	};

	return (
		<FormRow label={label} htmlFor={editing ? id : undefined} error={error ?? undefined} hint={note}>
			{({ describedBy, invalid }) =>
				editing ? (
					<form
						className="secret-edit"
						onSubmit={(e) => {
							e.preventDefault();
							void save();
						}}
					>
						<input
							id={id}
							className="input"
							type="password"
							autoComplete="off"
							spellCheck={false}
							placeholder={placeholder}
							value={value}
							autoFocus
							aria-describedby={describedBy}
							aria-invalid={invalid}
							onChange={(e) => {
								setValue(e.target.value);
								setError(null);
							}}
							onKeyDown={(e) => {
								if (e.key === "Escape") {
									e.stopPropagation();
									setEditing(false);
									setValue("");
									setError(null);
								}
							}}
						/>
						<button className="btn btn-secondary" type="submit" disabled={busy}>
							{busy ? "Saving…" : "Save"}
						</button>
						<button
							className="btn btn-quiet"
							type="button"
							onClick={() => {
								setEditing(false);
								setValue("");
								setError(null);
							}}
						>
							Cancel
						</button>
					</form>
				) : (
					<span className="secret-line">
						{q.isPending ? (
							<span className="skeleton" style={{ width: "6rem" }} />
						) : current ? (
							<span className="status" data-tone="success" title={fullDate(current.updatedAt)}>
								Set {ago(current.updatedAt)}
							</span>
						) : (
							<span className="status">Not set</span>
						)}
						<button className="btn btn-quiet row-action" type="button" onClick={() => setEditing(true)}>
							{current ? "Replace" : "Add"}
						</button>
						{current ? (
							<button className="btn btn-quiet row-action" type="button" onClick={() => setConfirm(true)}>
								Remove
							</button>
						) : null}
						<ConfirmDialog
							open={confirm}
							onOpenChange={setConfirm}
							title={`Remove the ${SECRET_WORD[kind] ?? label}?`}
							body={`The engine stops using it at once. To use it again, paste the value in again; it isn't stored anywhere else.`}
							confirmLabel={`Remove ${SECRET_WORD[kind] ?? label}`}
							onConfirm={async () => {
								try {
									await api.deleteSecret(site.id, kind);
									refresh();
									notify(`${label} removed`);
								} catch {
									notify("Couldn't remove it. Try again.");
								}
							}}
						/>
					</span>
				)
			}
		</FormRow>
	);
}

