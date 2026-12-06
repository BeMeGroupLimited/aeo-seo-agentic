/**
 * One keyword's details, laid out like an inspector pane: the question and the decision
 * (approve, reject, edit), then its properties as label-value rows (status, template,
 * intent, score, AI gap), why it ranks, the results that were checked and where the
 * question was found.
 *
 * Shown in a column beside the list on desktop (non-modal, so J and K keep moving
 * through the list and the details follow) and in a bottom sheet on phones.
 * It opens without animation: it is opened from the keyboard many times a session.
 */
import { KEYWORD_TEMPLATES, type Keyword, type KeywordTemplate, type Site } from "@aeo/contracts";
import { ArrowDown01Icon, Cancel01Icon, LinkSquare02Icon } from "@hugeicons/core-free-icons";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, type ReactNode } from "react";
import { Button, IconButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@/components/ui/menu";
import { SignalMeter } from "@/components/ui/meter";
import { Status } from "@/components/ui/status";
import { notify } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { INTENT_LABELS, score100, TEMPLATE_LABELS, type Tone } from "@/lib/format";
import { keys } from "@/lib/queries";

const STATUS: Record<Keyword["status"], { word: string; tone: Tone }> = {
	new: { word: "To review", tone: "neutral" },
	approved: { word: "In the backlog", tone: "success" },
	rejected: { word: "Rejected", tone: "danger" },
	used: { word: "Taken by the writer", tone: "neutral" },
};

const SOURCE_WORD: Record<Keyword["sources"][number]["kind"], string> = {
	paa: "People also ask",
	reddit: "Reddit",
	forum: "Forum",
	competitor: "Competitor",
	search: "Search result",
	other: "Other",
};

export interface DetailProps {
	site: Site;
	k: Keyword;
	/** Shown as a close button (phones). The desktop pane is always open, so it has none. */
	onClose?: () => void;
	onApprove: () => void;
	onReject: () => void;
	onEdit: () => void;
}

export function KeywordDetail({ site, k, onClose, onApprove, onReject, onEdit }: DetailProps) {
	const qc = useQueryClient();
	const titleRef = useRef<HTMLHeadingElement>(null);
	const b = k.scoreBreakdown;
	const gap = score100(k.aiGap);
	const rank = score100(k.score);
	const status = STATUS[k.status];

	useEffect(() => {
		// When the details follow J and K, focus stays on the list. Opened by a click, focus lands here.
		if (!document.activeElement?.closest("[data-kw-open]")) titleRef.current?.focus({ preventScroll: true });
	}, [k.id]);

	const setTemplate = async (template: KeywordTemplate) => {
		if (template === k.template) return;
		try {
			const res = await api.editKeyword(site.id, k.id, { template });
			qc.setQueryData<{ keywords: Keyword[] } & Record<string, unknown>>(keys.keywords(site.id, k.status), (d) =>
				d ? { ...d, keywords: d.keywords.map((x) => (x.id === k.id ? res.keyword : x)) } : d,
			);
			notify(`Template set to ${TEMPLATE_LABELS[template]}`);
		} catch {
			notify("Couldn't change the template. Try again.");
		}
	};

	const components = b
		? [
				{ label: "Weak answers in the results", value: b.components.weakAnswers },
				{ label: "Competitors cited", value: b.components.competitorPresence },
				{ label: `Not covered on ${site.profile.domain}`, value: b.components.notCoveredByUs },
				{ label: "Asked in several places", value: b.components.demand },
				{ label: "Fit with the product", value: b.components.fit },
			]
		: [];

	return (
		<div className="flex flex-col gap-5">
			<div>
				<div className="mb-2 flex items-start justify-between gap-3">
					<h2 ref={titleRef} tabIndex={-1} className="min-w-0 pt-0.5 font-display text-title text-foreground outline-none">
						{k.question}
					</h2>
					{onClose ? <IconButton icon={Cancel01Icon} label="Close details" onClick={onClose} className="-me-1.5 -mt-0.5" /> : null}
				</div>
				{k.status !== "used" ? (
					<div className="mt-3 flex flex-wrap gap-1.5">
						{k.status !== "approved" ? (
							<Button size="sm" variant="primary" onClick={onApprove}>
								Approve
							</Button>
						) : null}
						{k.status !== "rejected" ? (
							<Button size="sm" onClick={onReject}>
								Reject
							</Button>
						) : null}
						<Button size="sm" variant="plain" onClick={onEdit}>
							Edit question
						</Button>
					</div>
				) : null}
			</div>

			<dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-0.5 text-callout">
				<Prop label="Status">
					<Status tone={status.tone}>{status.word}</Status>
				</Prop>
				<Prop label="Template">
					{k.status === "used" ? (
						<span className="text-foreground">{k.template ? TEMPLATE_LABELS[k.template] : "Not set"}</span>
					) : (
						<Menu>
							<MenuTrigger aria-label={`Template: ${k.template ? TEMPLATE_LABELS[k.template] : "not set"}. Change`} className="-ms-1.5 inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-callout text-foreground outline-none transition-colors hover:bg-fill data-[popup-open]:bg-fill pointer-coarse:h-10">
								{k.template ? TEMPLATE_LABELS[k.template] : "Choose"}
								<Icon icon={ArrowDown01Icon} size={13} strokeWidth={2} className="text-muted-foreground" />
							</MenuTrigger>
							<MenuPopup align="start" className="min-w-40">
								<MenuRadioGroup value={k.template ?? ""} onValueChange={(v) => void setTemplate(v as KeywordTemplate)}>
									{KEYWORD_TEMPLATES.map((t) => (
										<MenuRadioItem key={t} value={t}>
											{TEMPLATE_LABELS[t]}
										</MenuRadioItem>
									))}
								</MenuRadioGroup>
							</MenuPopup>
						</Menu>
					)}
				</Prop>
				<Prop label="Intent">
					<span className="text-foreground">{k.intent ? INTENT_LABELS[k.intent] : "Not set"}</span>
				</Prop>
				<Prop label="Score">
					<SignalMeter value={rank} label="Score" className="[&>span:last-child]:font-semibold [&>span:last-child]:text-foreground" />
				</Prop>
				<Prop label="AI gap">
					<SignalMeter value={gap} label="AI gap" className="[&>span:last-child]:text-foreground" />
				</Prop>
			</dl>

			<section aria-labelledby="kw-why" className="border-t border-separator pt-4">
				<h3 id="kw-why" className="mb-2 text-callout font-semibold text-foreground">
					Why it ranks
				</h3>
				{b ? (
					<>
						{b.note ? <p className="text-callout text-muted-foreground">{b.note}</p> : null}
						<ul className="mt-3 flex flex-col gap-2.5">
							{components.map((c) => (
								<li key={c.label}>
									<div className="mb-1 flex items-baseline justify-between gap-3 text-footnote">
										<span className="text-foreground">{c.label}</span>
										<span className="tabular text-muted-foreground">{Math.round(c.value * 100)}</span>
									</div>
									<div aria-hidden="true" className="h-1 overflow-hidden rounded-full bg-fill">
										<div className="h-full origin-left rounded-full bg-[color-mix(in_srgb,var(--tint-blue)_70%,transparent)] rtl:origin-right" style={{ transform: `scaleX(${c.value})` }} />
									</div>
								</li>
							))}
							{b.components.competitorsWeAreNotBoost > 0 ? (
								<li className="flex items-baseline justify-between gap-3 text-footnote">
									<span className="text-foreground">Boost: competitors cited, we are not</span>
									<span className="tabular text-muted-foreground">+{Math.round(b.components.competitorsWeAreNotBoost * 100)}</span>
								</li>
							) : null}
						</ul>
					</>
				) : (
					<p className="text-callout text-muted-foreground">No breakdown was stored for this keyword. Rank score {rank ?? "not set"}.</p>
				)}
			</section>

			{b && b.inputs.results.length > 0 ? (
				<LinkList
					id="kw-results"
					title="Results checked"
					items={b.inputs.results.map((r, i) => ({
						key: `${r.url}-${i}`,
						url: r.url,
						text: r.domain,
						tags: [r.own ? "Ours" : null, r.competitor ? "Competitor" : null, r.strongAnswer ? "Strong answer" : null].filter((t): t is string => Boolean(t)),
					}))}
				/>
			) : null}

			{k.sources.length > 0 ? (
				<LinkList id="kw-sources" title="Found in" items={k.sources.map((s) => ({ key: s.url, url: s.url, text: s.title ?? hostOf(s.url), tags: [SOURCE_WORD[s.kind]] }))} />
			) : null}
		</div>
	);
}

/** One property row: label on the leading side, value after it, like an inspector. */
function Prop({ label, children }: { label: string; children: ReactNode }) {
	return (
		<>
			<dt className="py-1 text-muted-foreground">{label}</dt>
			<dd className="flex min-h-8 min-w-0 items-center">{children}</dd>
		</>
	);
}

function LinkList({ id, title, items }: { id: string; title: string; items: { key: string; url: string; text: string; tags: string[] }[] }) {
	return (
		<section aria-labelledby={id} className="border-t border-separator pt-4">
			<h3 id={id} className="mb-1.5 text-callout font-semibold text-foreground">
				{title}
			</h3>
			<ul className="-mx-2 flex flex-col">
				{items.map((it) => (
					<li key={it.key}>
						<a href={it.url} target="_blank" rel="noreferrer noopener" className="flex min-h-9 items-center gap-2.5 rounded-md px-2 py-1.5 outline-none transition-colors hover:bg-fill focus-visible:bg-fill pointer-coarse:min-h-11">
							<span className="min-w-0 flex-1">
								<span className="block truncate text-callout text-link">{it.text}</span>
								{it.tags.length ? <span className="block truncate text-footnote text-muted-foreground">{it.tags.join(" · ")}</span> : null}
							</span>
							<Icon icon={LinkSquare02Icon} size={14} className="shrink-0 text-muted-foreground" />
							<span className="sr-only">(opens in a new tab)</span>
						</a>
					</li>
				))}
			</ul>
		</section>
	);
}

function hostOf(url: string) {
	try {
		return new URL(url).hostname.replace(/^www\./, "");
	} catch {
		return url;
	}
}
