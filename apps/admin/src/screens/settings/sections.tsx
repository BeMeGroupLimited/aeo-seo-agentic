/** The Settings sections. Each edits the shared working copy of the site profile. */
import { CTA_PLACEMENTS, contrastRatio, ctaIds, FRAMEWORKS, type CallToAction, type Site, type SiteProfile } from "@aeo/contracts";
import { Add01Icon, Megaphone01Icon } from "@hugeicons/core-free-icons";
import { useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState, type CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import { CopyLine } from "@/components/ui/copy-line";
import { ConfirmDialog } from "@/components/ui/dialog";
import { fieldClass } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import { SiteAvatar } from "@/components/ui/site-avatar";
import { ErrorState, SkeletonRows } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { notify } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { toIconDataUrl } from "@/lib/image";
import { ago, fullDate, jobLabel } from "@/lib/format";
import { keys, useJobs, useSecrets } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { cronWords, SECRET_WORD } from "@/lib/words";
import { FieldError, FieldRow, FormGroup, inputClass, ListRow, NumberRow, SelectRow, SwitchRow, TextAreaRow, TextRow, ValueRow, type FieldErrors } from "./form.tsx";

export interface SectionProps {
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

export function SiteSection({ work, set, errors }: SectionProps) {
	return (
		<>
			<FormGroup>
				<IconRow work={work} set={set} error={errors.icon} />
				<TextRow label="Name" value={work.name} onChange={(v) => set({ ...work, name: v })} error={errors.name} inputProps={{ maxLength: 120 }} />
				<TextRow label="Domain" value={work.domain} onChange={(v) => set({ ...work, domain: v.trim().toLowerCase() })} error={errors.domain} inputProps={{ spellCheck: false, autoComplete: "off", inputMode: "url", placeholder: "example.com" }} />
				<TextRow label="Blog path" value={work.path} onChange={(v) => set({ ...work, path: v.trim() })} error={errors.path} inputProps={{ spellCheck: false, autoComplete: "off", placeholder: "/blog" }} hint={`Posts live at ${work.domain}${work.path}/…`} />
			</FormGroup>
			<FormGroup title="How the site shows posts" id="site-hookup">
				<SelectRow label="Framework" value={work.framework} onChange={(v) => set({ ...work, framework: v })} options={FRAMEWORKS.map((f) => ({ value: f, label: FRAMEWORK_LABEL[f] }))} error={errors.framework} />
				<SelectRow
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
			</FormGroup>
		</>
	);
}

/**
 * The site's icon in the admin. Upload crops and resizes in the browser (lib/image.ts); the
 * favicon option checks the site really serves one before using it. Saved with the rest of
 * the section through the save bar.
 */
function IconRow({ work, set, error }: { work: SiteProfile; set: (w: SiteProfile) => void; error?: string }) {
	const fileRef = useRef<HTMLInputElement>(null);
	const [problem, setProblem] = useState<string | null>(null);
	const [checking, setChecking] = useState(false);
	const pick = async (file: File | undefined) => {
		if (!file) return;
		try {
			set({ ...work, icon: await toIconDataUrl(file) });
			setProblem(null);
		} catch (err) {
			setProblem(err instanceof Error ? err.message : "That image couldn't be used. Try a PNG or JPEG.");
		}
	};
	const useFavicon = async () => {
		const url = `https://${work.domain}/favicon.ico`;
		setChecking(true);
		const ok = await new Promise<boolean>((resolve) => {
			const img = new Image();
			img.onload = () => resolve(img.naturalWidth > 0);
			img.onerror = () => resolve(false);
			img.src = url;
		});
		setChecking(false);
		if (ok) {
			set({ ...work, icon: url });
			setProblem(null);
		} else setProblem(`${work.domain} doesn't serve an icon at /favicon.ico. Upload an image instead.`);
	};
	return (
		<FieldRow label="Site icon" group align="start" error={problem ?? error} hint="Shown beside the site in the admin, not on the blog. Uploads are cropped to a square.">
			{({ describedBy }) => (
				<div className="flex flex-wrap items-center gap-2">
					<SiteAvatar name={work.name || "?"} icon={work.icon} size={32} className="me-1" />
					<input
						ref={fileRef}
						type="file"
						accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
						className="sr-only"
						tabIndex={-1}
						aria-hidden="true"
						onChange={(e) => {
							void pick(e.target.files?.[0]);
							e.target.value = "";
						}}
					/>
					<Button size="sm" onClick={() => fileRef.current?.click()} aria-describedby={describedBy}>
						Upload image
					</Button>
					<Button size="sm" variant="plain" busy={checking} onClick={() => void useFavicon()}>
						Use the site's favicon
					</Button>
					{work.icon ? (
						<Button size="sm" variant="plain" onClick={() => set({ ...work, icon: null })}>
							Remove
						</Button>
					) : null}
				</div>
			)}
		</FieldRow>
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

export function LookSection({ site, work, set, errors }: SectionProps) {
	const t = work.theme;
	const setTheme = (theme: SiteProfile["theme"]) => set({ ...work, theme });
	return (
		<>
			<LookPreview profile={work} />
			<FormGroup title="Colours" id="look-colours" footer="Text must stay readable on the background and the surface. The blog applies the same check.">
				{COLOURS.map((c) => (
					<ColourRow key={c.key} label={c.label} value={t.colours[c.key]} error={errors[`theme.colours.${c.key}`]} onChange={(v) => setTheme({ ...t, colours: { ...t.colours, [c.key]: v } })} />
				))}
			</FormGroup>
			<FormGroup title="Logo and blog" id="look-logo">
				<TextRow label="Wordmark" value={t.logo?.text ?? ""} onChange={(v) => setTheme({ ...t, logo: { ...(t.logo ?? {}), text: v || undefined } })} error={errors["theme.logo.text"]} inputProps={{ placeholder: site.profile.name, maxLength: 40 }} />
				<TextRow
					label="Logo image"
					value={t.logo?.src ?? ""}
					onChange={(v) => setTheme({ ...t, logo: { ...(t.logo ?? {}), src: v.trim() || undefined } })}
					error={errors["theme.logo.src"]}
					inputProps={{ spellCheck: false, autoComplete: "off", placeholder: "/brand/logo.svg" }}
				/>
				<TextRow label="Blog title" value={t.blog.title} onChange={(v) => setTheme({ ...t, blog: { ...t.blog, title: v } })} error={errors["theme.blog.title"]} inputProps={{ maxLength: 60 }} />
				<TextAreaRow label="Blog description" value={t.blog.description ?? ""} onChange={(v) => setTheme({ ...t, blog: { ...t.blog, description: v || null } })} error={errors["theme.blog.description"]} maxLength={200} />
			</FormGroup>
			<FormGroup title="Fonts" id="look-fonts">
				<TextRow label="Headings" value={t.fonts.heading} onChange={(v) => setTheme({ ...t, fonts: { ...t.fonts, heading: v } })} error={errors["theme.fonts.heading"]} inputProps={{ spellCheck: false }} />
				<SelectRow
					label="Heading weight"
					value={String(t.fonts.headingWeight)}
					onChange={(v) => setTheme({ ...t, fonts: { ...t.fonts, headingWeight: Number(v) } })}
					options={["400", "500", "600", "700", "800"].map((w) => ({ value: w, label: w }))}
					error={errors["theme.fonts.headingWeight"]}
				/>
				<TextRow label="Body" value={t.fonts.body} onChange={(v) => setTheme({ ...t, fonts: { ...t.fonts, body: v } })} error={errors["theme.fonts.body"]} inputProps={{ spellCheck: false }} />
				<TextRow
					label="Font stylesheet"
					value={t.fonts.cssUrl ?? ""}
					onChange={(v) => setTheme({ ...t, fonts: { ...t.fonts, cssUrl: v.trim() || null } })}
					error={errors["theme.fonts.cssUrl"]}
					inputProps={{ spellCheck: false, autoComplete: "off", placeholder: "https://fonts.googleapis.com/css2?family=…" }}
				/>
				{t.fonts.faces.length ? <ValueRow label="Font files">{t.fonts.faces.map((f) => `${f.family} ${f.weight}`).join(", ")}</ValueRow> : null}
			</FormGroup>
		</>
	);
}

const HEX = /^#[0-9a-f]{6}$/i;

function ColourRow({ label, value, onChange, error }: { label: string; value: string; onChange: (v: string) => void; error?: string }) {
	const [text, setText] = useState(value);
	const shown = text.toLowerCase() === value.toLowerCase() || !HEX.test(text) ? text : value;
	return (
		<FieldRow label={label} error={error}>
			{({ id, describedBy, invalid }) => (
				<div className="flex items-center gap-3">
					<input
						type="color"
						aria-label={`${label} colour picker`}
						value={HEX.test(value) ? value : "#000000"}
						onChange={(e) => {
							setText(e.target.value);
							onChange(e.target.value);
						}}
						className="size-6 shrink-0 cursor-pointer appearance-none rounded-full border border-border bg-transparent p-0 shadow-[inset_0_0_0_1px_rgb(0_0_0/0.06)] [&::-moz-color-swatch]:rounded-full [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-full [&::-webkit-color-swatch]:border-0"
					/>
					<input
						id={id}
						className={cn(inputClass, "w-28 font-mono text-footnote uppercase tabular")}
						value={shown === value ? value : text}
						spellCheck={false}
						autoComplete="off"
						maxLength={7}
						aria-describedby={describedBy}
						aria-invalid={invalid}
						onChange={(e) => {
							const v = e.target.value.startsWith("#") ? e.target.value : `#${e.target.value}`;
							setText(v);
							if (HEX.test(v)) onChange(v.toLowerCase());
						}}
						onBlur={() => setText(value)}
					/>
				</div>
			)}
		</FieldRow>
	);
}

/** The blog's header at small scale, in the site's own colours, wordmark and fonts. Updates as the fields change. */
function LookPreview({ profile }: { profile: SiteProfile }) {
	const t = profile.theme;
	const c = t.colours;
	const ids = ctaIds(profile.callsToAction);
	const cta = t.headerCta ? profile.callsToAction[ids.indexOf(t.headerCta)] : undefined;
	const onAccent = contrastRatio("#ffffff", c.accent) >= contrastRatio(c.text, c.accent) ? "#ffffff" : c.text;
	const logoSrc = t.logo?.src ? (t.logo.src.startsWith("/") ? `https://${profile.domain}${t.logo.src}` : t.logo.src) : t.logoUrl;
	const [failed, setFailed] = useState<string | null>(null);
	const family = (f: string) => (/^[A-Za-z0-9 _-]+$/.test(f) && f !== "system-ui" ? `"${f}", var(--font-sans)` : "var(--font-sans)");
	const style = { background: c.background, color: c.text } as CSSProperties;
	return (
		<figure aria-label="Preview of the blog header" className="overflow-hidden rounded-group shadow-[0_0_0_1px_var(--border)]" style={style}>
			<div className="flex items-center gap-5 px-5 py-3.5" style={{ borderBottom: `1px solid color-mix(in srgb, ${c.text} 10%, transparent)` }}>
				{logoSrc && failed !== logoSrc ? (
					<img src={logoSrc} alt={t.logo?.text ?? profile.name} height={22} width={Math.round(((t.logo?.width ?? 120) / (t.logo?.height ?? 30)) * 22)} className="h-[22px] w-auto" referrerPolicy="no-referrer" onError={() => setFailed(logoSrc)} />
				) : (
					<span className="text-headline" style={{ fontFamily: family(t.fonts.heading), fontWeight: t.fonts.headingWeight }}>
						{t.logo?.text ?? profile.name}
					</span>
				)}
				<span className="hidden min-w-0 flex-1 gap-4 overflow-hidden text-footnote whitespace-nowrap sm:flex" style={{ color: c.muted, fontFamily: family(t.fonts.body) }}>
					{t.headerLinks.slice(0, 4).map((l) => (
						<span key={l.label}>{l.label}</span>
					))}
				</span>
				{cta ? (
					<span className="ms-auto shrink-0 rounded-full px-3.5 py-1.5 text-footnote font-semibold" style={{ background: c.accent, color: onAccent }}>
						{cta.label}
					</span>
				) : null}
			</div>
			<div className="px-5 pb-5 pt-5" style={{ fontFamily: family(t.fonts.body) }}>
				<p className="text-[1.375rem] leading-tight tracking-[-0.02em]" style={{ fontFamily: family(t.fonts.heading), fontWeight: t.fonts.headingWeight }}>
					{t.blog.title}
				</p>
				{t.blog.description ? (
					<p className="mt-1.5 max-w-[52ch] text-callout" style={{ color: c.muted }}>
						{t.blog.description}
					</p>
				) : null}
				<p className="mt-4 rounded-lg px-3.5 py-2.5 text-callout" style={{ background: c.surface, color: c.text }}>
					Each post opens with its answer on the surface colour, like this.
				</p>
			</div>
			<figcaption className="sr-only">Preview of the blog header in the site's colours and fonts</figcaption>
		</figure>
	);
}

// --- Calls to action

const PLACEMENT_LABEL: Record<(typeof CTA_PLACEMENTS)[number], string> = { top: "Top of the post", inline: "Inside the post", end: "End of the post", sidebar: "Sidebar" };

export function CtaSection({ work, set, errors }: SectionProps) {
	const ctas = work.callsToAction;
	const ids = ctaIds(ctas);
	const setCta = (i: number, c: CallToAction) => set({ ...work, callsToAction: ctas.map((x, j) => (j === i ? c : x)) });
	const header = work.theme.headerCta;
	const add = () => set({ ...work, callsToAction: [...ctas, { label: "", url: `https://${work.domain}/`, placement: "end" }] });
	return (
		<>
			<FormGroup footer="The header button shows on every blog page, beside the site's own links.">
				<SelectRow
					label="Header button"
					value={header && ids.includes(header) ? header : ""}
					onChange={(v) => set({ ...work, theme: { ...work.theme, headerCta: v || null } })}
					options={[{ value: "", label: "None" }, ...ctas.map((c, i) => ({ value: ids[i]!, label: c.label || `Call to action ${i + 1}` }))]}
				/>
			</FormGroup>
			{ctas.length === 0 ? (
				<div className="flex flex-col items-center surface px-6 py-10 text-center">
					<span aria-hidden="true" className="mb-3 inline-flex size-10 items-center justify-center rounded-[10px] border border-border bg-card text-muted-foreground shadow-control">
						<Icon icon={Megaphone01Icon} size={26} />
					</span>
					<p className="text-body font-semibold text-foreground">No calls to action yet</p>
					<p className="mt-1 max-w-[40ch] text-callout text-muted-foreground">Posts end without a button until you add one. Point it at the page that matters most, like sign-up.</p>
					<Button variant="primary" icon={Add01Icon} className="mt-4" onClick={add}>
						Add call to action
					</Button>
				</div>
			) : (
				<>
					{ctas.map((c, i) => (
						<FormGroup
							key={i}
							title={c.label || `Call to action ${i + 1}`}
							id={`cta-${i}`}
							action={
								<Button
									variant="plain"
									size="sm"
									className="text-danger"
									aria-label={`Remove ${c.label || `call to action ${i + 1}`}`}
									onClick={() => set({ ...work, callsToAction: ctas.filter((_, j) => j !== i), theme: header === ids[i] ? { ...work.theme, headerCta: null } : work.theme })}
								>
									Remove
								</Button>
							}
						>
							<TextRow label="Button label" value={c.label} onChange={(v) => setCta(i, { ...c, label: v })} error={errors[`callsToAction.${i}.label`]} inputProps={{ maxLength: 80, placeholder: "Start free" }} />
							<TextRow label="Link" value={c.url} onChange={(v) => setCta(i, { ...c, url: v.trim() })} error={errors[`callsToAction.${i}.url`]} inputProps={{ spellCheck: false, autoComplete: "off", inputMode: "url" }} />
							<SelectRow label="Placement" value={c.placement} onChange={(v) => setCta(i, { ...c, placement: v })} options={CTA_PLACEMENTS.map((p) => ({ value: p, label: PLACEMENT_LABEL[p] }))} />
							<TextRow label="Panel heading" value={c.title ?? ""} onChange={(v) => setCta(i, { ...c, title: v || undefined })} error={errors[`callsToAction.${i}.title`]} inputProps={{ maxLength: 90 }} />
							<TextAreaRow label="Panel text" value={c.text ?? ""} onChange={(v) => setCta(i, { ...c, text: v || undefined })} error={errors[`callsToAction.${i}.text`]} maxLength={200} />
						</FormGroup>
					))}
					<div>
						<Button icon={Add01Icon} onClick={add}>
							Add call to action
						</Button>
					</div>
				</>
			)}
		</>
	);
}

// --- Rules

export function RulesSection({ work, set, errors }: SectionProps) {
	const g = work.gates;
	const setGates = (next: Partial<SiteProfile["gates"]>) => set({ ...work, gates: { ...g, ...next } });
	return (
		<>
			<FormGroup title="What posts may say" id="rules-say" footer="A post that breaks one of these is held for you instead of publishing.">
				<ListRow label="Forbidden claims" items={work.forbiddenClaims} onChange={(v) => set({ ...work, forbiddenClaims: v })} errors={errors} path="forbiddenClaims" addLabel="Add a forbidden claim" multiline />
				<ListRow label="Forbidden topics" items={work.forbiddenTopics} onChange={(v) => set({ ...work, forbiddenTopics: v })} errors={errors} path="forbiddenTopics" addLabel="Add a forbidden topic" multiline />
				<ListRow label="Allowed outbound domains" items={work.allowedOutboundDomains} onChange={(v) => set({ ...work, allowedOutboundDomains: v.map((x) => x.toLowerCase()) })} errors={errors} path="allowedOutboundDomains" addLabel="Add a domain" placeholder="example.com" />
			</FormGroup>
			<FormGroup title="Checks" id="rules-checks">
				<NumberRow label="Review score to pass" value={g.reviewMinScore} onChange={(v) => setGates({ reviewMinScore: v })} error={errors["gates.reviewMinScore"]} min={0} max={10} step={0.5} suffix="out of 10" />
				<NumberRow label="Similarity limit" value={Math.round(g.originalMaxSimilarity * 100)} onChange={(v) => setGates({ originalMaxSimilarity: v / 100 })} error={errors["gates.originalMaxSimilarity"]} min={0} max={100} step={1} suffix="% similar, at most" />
				<NumberRow label="Answer, fewest words" value={g.answerMinWords} onChange={(v) => setGates({ answerMinWords: v })} error={errors["gates.answerMinWords"]} min={1} max={500} />
				<NumberRow label="Answer, most words" value={g.answerMaxWords} onChange={(v) => setGates({ answerMaxWords: v })} error={errors["gates.answerMaxWords"]} min={1} max={500} />
				<NumberRow label="Links to the site" value={g.minInternalLinks} onChange={(v) => setGates({ minInternalLinks: v })} error={errors["gates.minInternalLinks"]} min={0} max={50} suffix="at least" />
				<SwitchRow label="Check each claim with a model" detail="Confirms every claim against the knowledge it cites." checked={g.factsEntailment} onChange={(v) => setGates({ factsEntailment: v })} />
				<SwitchRow label="Check rules with a model" detail="Catches forbidden claims worded differently." checked={g.rulesModelCheck} onChange={(v) => setGates({ rulesModelCheck: v })} />
			</FormGroup>
		</>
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

export function LimitsSection({ site, work, set, errors }: SectionProps) {
	const jobs = useJobs(site.id);
	const scheduled = (jobs.data?.jobs ?? []).filter((j) => j.schedule);
	const zones = ZONES.includes(work.timeZone) ? ZONES : [work.timeZone, ...ZONES];
	return (
		<>
			<FormGroup footer="Model calls stop for the rest of the month once the budget is reached.">
				<SelectRow label="Time zone" value={work.timeZone} onChange={(v) => set({ ...work, timeZone: v })} options={zones.map((z) => ({ value: z, label: z.replaceAll("_", " ") }))} error={errors.timeZone} />
				<NumberRow label="Posts a day" value={work.dailyCap} onChange={(v) => set({ ...work, dailyCap: v })} error={errors.dailyCap} min={0} max={50} suffix="at most" />
				<NumberRow label="Monthly budget" value={work.monthlyBudgetUsd} onChange={(v) => set({ ...work, monthlyBudgetUsd: v })} error={errors.monthlyBudgetUsd} min={0} max={10000} step={10} suffix="US dollars" />
				<NumberRow label="Pages per crawl" value={work.crawlMaxPages} onChange={(v) => set({ ...work, crawlMaxPages: v })} error={errors.crawlMaxPages} min={1} max={500} suffix="at most" />
			</FormGroup>
			<FormGroup title="Schedule" id="limits-schedule" footer={`Times are in ${site.profile.timeZone.replaceAll("_", " ")}.`}>
				{jobs.isPending ? (
					<SkeletonRows count={4} lines={1} label="Loading the schedule" />
				) : jobs.error ? (
					<ErrorState what="the schedule" onRetry={() => jobs.refetch()} retrying={jobs.isFetching} />
				) : scheduled.length === 0 ? (
					<p className="px-3.5 py-3 text-callout text-muted-foreground">No jobs run on a schedule. Each one runs when started.</p>
				) : (
					<dl>
						{scheduled.map((j) => (
							<div key={j.name} className="relative flex min-h-10 items-center justify-between gap-4 px-3.5 py-2 before:pointer-events-none before:absolute before:end-0 before:start-3.5 before:top-0 before:h-px before:bg-separator first:before:hidden">
								<dt className="text-callout text-foreground">{jobLabel(j.name)}</dt>
								<dd className="text-callout text-muted-foreground tabular">{cronWords(j.schedule)}</dd>
							</div>
						))}
					</dl>
				)}
			</FormGroup>
		</>
	);
}

// --- Code repository

export function RepoSection({ site, work, set, errors }: SectionProps) {
	const r = work.repo;
	const providerOptions = [
		{ value: "github" as const, label: "GitHub" },
		{ value: "none" as const, label: "No repository" },
		...(r.provider === "local" || site.profile.repo.provider === "local" ? [{ value: "local" as const, label: "Local checkout" }] : []),
	];
	const webhookUrl = `${window.location.origin}/api/webhooks/github/${site.id}`;
	const connected = site.profile.repo.connected;
	return (
		<>
			<FormGroup footer="Read-only. Posts only describe features the code shows, so a site with a repository can't go live until it's connected and read once.">
				<ValueRow label="Status">
					<Status tone={connected ? "success" : "neutral"}>{connected ? "Connected" : "Not connected"}</Status>
					{connected && site.profile.repo.url ? <span className="ms-2.5 text-callout">{site.profile.repo.url.replace(/^https:\/\/github\.com\//, "")}</span> : null}
				</ValueRow>
				<SelectRow label="Repository" value={r.provider} onChange={(v) => set({ ...work, repo: { ...r, provider: v } })} options={providerOptions} />
				{r.provider === "github" ? (
					<TextRow label="GitHub address" value={r.url ?? ""} onChange={(v) => set({ ...work, repo: { ...r, url: v || null } })} error={errors["repo.url"]} inputProps={{ spellCheck: false, autoComplete: "off", placeholder: "https://github.com/owner/repo", inputMode: "url" }} />
				) : null}
				{r.provider === "local" ? <TextRow label="Checkout path" value={r.path ?? ""} onChange={(v) => set({ ...work, repo: { ...r, path: v || null } })} error={errors["repo.path"]} inputProps={{ spellCheck: false, autoComplete: "off", placeholder: "/repos/site" }} /> : null}
			</FormGroup>
			{r.provider === "github" ? (
				<FormGroup title="Access" id="repo-access" footer="Add the webhook to the repository on GitHub, with the same secret, so the engine reads the code again on every merge.">
					<SecretRow site={site} kind="github-token" label="Read-only token" />
					<SecretRow site={site} kind="github-webhook" label="Webhook secret" />
					<FieldRow label="Webhook address">{() => <CopyLine text={webhookUrl} label="Copy the webhook address" />}</FieldRow>
				</FormGroup>
			) : null}
		</>
	);
}

// --- Notifications

export function NotificationsSection({ site }: { site: Site }) {
	return (
		<FormGroup footer="The engine posts there when a new batch of keywords is ready to review.">
			<SecretRow site={site} kind="slack-webhook" label="Slack webhook" placeholder="https://hooks.slack.com/services/…" />
		</FormGroup>
	);
}

// --- secrets: write-only, saved on their own

function SecretRow({ site, kind, label, placeholder }: { site: Site; kind: string; label: string; placeholder?: string }) {
	const q = useSecrets(site.id);
	const qc = useQueryClient();
	const current = q.data?.secrets.find((s) => s.kind === kind);
	const [editing, setEditing] = useState(false);
	const [value, setValue] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [confirm, setConfirm] = useState(false);
	const [removing, setRemoving] = useState(false);
	const id = useId();
	const word = SECRET_WORD[kind] ?? label.toLowerCase();
	const refresh = () => void qc.invalidateQueries({ queryKey: keys.secrets(site.id) });
	const close = () => {
		setEditing(false);
		setValue("");
		setError(null);
	};

	const save = async () => {
		if (!value.trim()) {
			setError(`Paste the ${word} first.`);
			return;
		}
		setBusy(true);
		try {
			await api.putSecret(site.id, kind, value.trim());
			close();
			refresh();
			notify(`${label} saved`);
		} catch {
			setError("Couldn't save it. Check your connection and try again.");
		} finally {
			setBusy(false);
		}
	};

	return (
		<div className="relative px-3.5 py-2.5 before:pointer-events-none before:absolute before:end-0 before:start-3.5 before:top-0 before:h-px before:bg-separator first:before:hidden">
			<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
				<label htmlFor={editing ? id : undefined} className="min-w-0 flex-1 text-callout text-foreground">
					{label}
				</label>
				{q.isPending ? (
					<span className="skeleton h-5 w-20" aria-label="Loading" />
				) : q.error ? (
					<span className="text-footnote text-muted-foreground">Couldn't check</span>
				) : current ? (
					<span title={fullDate(current.updatedAt)}>
						<Status tone="success">Set {ago(current.updatedAt)}</Status>
					</span>
				) : (
					<Status>Not set</Status>
				)}
				{!editing ? (
					<div className="flex items-center gap-1">
						<Button variant="plain" size="sm" onClick={() => setEditing(true)} disabled={q.isPending} aria-label={`${current ? "Replace" : "Add"} ${word}`}>
							{current ? "Replace" : "Add"}
						</Button>
						{current ? (
							<Button variant="plain" size="sm" className="text-danger" onClick={() => setConfirm(true)} aria-label={`Remove ${word}`}>
								Remove
							</Button>
						) : null}
					</div>
				) : null}
			</div>
			{editing ? (
				<form
					className="mt-3 flex flex-wrap items-start gap-2"
					onSubmit={(e) => {
						e.preventDefault();
						void save();
					}}
				>
					<div className="min-w-[14rem] flex-1">
						<input
							id={id}
							type="password"
							autoComplete="off"
							spellCheck={false}
							placeholder={placeholder ?? "Paste the value"}
							value={value}
							autoFocus
							aria-invalid={error ? true : undefined}
							aria-describedby={error ? `${id}-err` : undefined}
							className={cn(fieldClass, "h-8 text-callout pointer-coarse:h-11")}
							onChange={(e) => {
								setValue(e.target.value);
								setError(null);
							}}
							onKeyDown={(e) => {
								if (e.key === "Escape") {
									e.stopPropagation();
									close();
								}
							}}
						/>
						{error ? <FieldError id={`${id}-err`}>{error}</FieldError> : <p className="mt-1.5 text-footnote text-muted-foreground">Stored encrypted. It's never shown again, here or anywhere.</p>}
					</div>
					<Button type="submit" variant="primary" busy={busy}>
						Save
					</Button>
					<Button variant="secondary" onClick={close} disabled={busy}>
						Cancel
					</Button>
				</form>
			) : null}
			<ConfirmDialog
				open={confirm}
				onOpenChange={setConfirm}
				title={`Remove the ${word}?`}
				confirmLabel={`Remove ${word}`}
				busy={removing}
				onConfirm={async () => {
					setRemoving(true);
					try {
						await api.deleteSecret(site.id, kind);
						refresh();
						setConfirm(false);
						notify(`${label} removed`);
					} catch {
						notify("Couldn't remove it. Try again.");
					} finally {
						setRemoving(false);
					}
				}}
			>
				The engine stops using it at once. To use it again, paste the value in again; it isn't stored anywhere else.
			</ConfirmDialog>
		</div>
	);
}
