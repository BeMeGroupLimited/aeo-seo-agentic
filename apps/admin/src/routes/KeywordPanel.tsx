/**
 * Keyword details in a right-side panel: why it ranks (the AI-gap breakdown),
 * the model's one-line reason, the results that were checked and where the
 * question was found. Opens instantly (it is opened from the keyboard many
 * times a session); Esc closes it and returns focus to the row.
 */
import { Select } from "@base-ui/react/select";
import { KEYWORD_TEMPLATES, type Keyword, type KeywordTemplate, type Site } from "@aeo/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Icon } from "../components/Icon.tsx";
import { notify } from "../components/Toaster.tsx";
import { api } from "../lib/api.ts";
import { INTENT_LABELS, score100, TEMPLATE_LABELS } from "../lib/format.ts";
import { keys } from "../lib/queries.ts";

interface Props {
	site: Site;
	k: Keyword;
	onClose: () => void;
	onApprove: () => void;
	onReject: () => void;
	onEdit: () => void;
}

const STATUS_WORD: Record<Keyword["status"], string> = { new: "To review", approved: "In the backlog", rejected: "Rejected", used: "Taken by the writer" };

export function KeywordPanel({ site, k, onClose, onApprove, onReject, onEdit }: Props) {
	const titleRef = useRef<HTMLHeadingElement>(null);
	const qc = useQueryClient();
	const b = k.scoreBreakdown;
	const gap = score100(k.aiGap);
	const rank = score100(k.score);

	useEffect(() => {
		// Keep keyboard focus on the list when the panel follows j/k; focus the panel only when opened from a click.
		if (!document.activeElement?.closest(".kw-open")) titleRef.current?.focus();
	}, [k.id]);

	const setTemplate = async (template: KeywordTemplate) => {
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
		<aside className="panel" aria-labelledby="panel-title" onKeyDown={(e) => e.key === "Escape" && onClose()}>
			<div className="panel-head">
				<span className="panel-status">{STATUS_WORD[k.status]}</span>
				<button className="icon-btn" type="button" onClick={onClose} aria-label="Close details">
					<Icon name="cross" />
				</button>
			</div>

			<div className="panel-body">
				<h2 id="panel-title" className="panel-title" ref={titleRef} tabIndex={-1}>
					{k.question}
				</h2>

				{k.status !== "used" ? (
					<div className="panel-actions">
						{k.status !== "approved" ? (
							<button className="btn btn-primary" type="button" onClick={onApprove}>
								Approve
							</button>
						) : null}
						{k.status !== "rejected" ? (
							<button className="btn btn-secondary" type="button" onClick={onReject}>
								Reject
							</button>
						) : null}
						<button className="btn btn-quiet" type="button" onClick={onEdit}>
							Edit question
						</button>
					</div>
				) : null}

				<dl className="panel-facts">
					<div className="panel-fact">
						<dt>Template</dt>
						<dd>
							{k.status === "used" ? (
								k.template ? TEMPLATE_LABELS[k.template] : "Not set"
							) : (
								<Select.Root value={k.template ?? null} onValueChange={(v) => v && v !== k.template && void setTemplate(v as KeywordTemplate)}>
									<Select.Trigger className="select-trigger" aria-label="Template">
										<Select.Value placeholder="Choose">{(v: KeywordTemplate | null) => (v ? TEMPLATE_LABELS[v] : "Choose")}</Select.Value>
										<Select.Icon>
											<Icon name="selector" />
										</Select.Icon>
									</Select.Trigger>
									<Select.Portal>
										<Select.Positioner className="positioner" sideOffset={4}>
											<Select.Popup className="popup">
												<Select.List>
													{KEYWORD_TEMPLATES.map((t) => (
														<Select.Item key={t} value={t} className="popup-item">
															<Select.ItemText className="popup-item-text">{TEMPLATE_LABELS[t]}</Select.ItemText>
															<Select.ItemIndicator className="popup-item-check">
																<Icon name="check" />
															</Select.ItemIndicator>
														</Select.Item>
													))}
												</Select.List>
											</Select.Popup>
										</Select.Positioner>
									</Select.Portal>
								</Select.Root>
							)}
						</dd>
					</div>
					<div className="panel-fact">
						<dt>Intent</dt>
						<dd>{k.intent ? INTENT_LABELS[k.intent] : "Not set"}</dd>
					</div>
				</dl>

				<section className="panel-section" aria-labelledby="why-title">
					<h3 id="why-title" className="panel-section-title">
						Why it ranks
					</h3>
					{b ? (
						<>
							<div className="panel-scores">
								<div>
									<div className="panel-score tabular">{gap}</div>
									<div className="panel-score-label">AI gap</div>
								</div>
								<div>
									<div className="panel-score panel-score-quiet tabular">{rank}</div>
									<div className="panel-score-label">Rank score</div>
								</div>
							</div>
							{b.note ? <p className="panel-note">{b.note}</p> : null}
							<ul className="breakdown">
								{components.map((c) => (
									<li key={c.label} className="breakdown-item">
										<div className="breakdown-line">
											<span>{c.label}</span>
											<span className="tabular">{Math.round(c.value * 100)}</span>
										</div>
										<div className="meter" aria-hidden="true">
											<div className="meter-fill" style={{ transform: `scaleX(${c.value})` }} />
										</div>
									</li>
								))}
								{b.components.competitorsWeAreNotBoost > 0 ? (
									<li className="breakdown-item">
										<div className="breakdown-line">
											<span>Boost: competitors cited, we are not</span>
											<span className="tabular">+{Math.round(b.components.competitorsWeAreNotBoost * 100)}</span>
										</div>
									</li>
								) : null}
							</ul>
						</>
					) : (
						<p className="panel-muted">No breakdown was stored for this keyword. Rank score {rank ?? "not set"}.</p>
					)}
				</section>

				{b && b.inputs.results.length > 0 ? (
					<section className="panel-section" aria-labelledby="results-title">
						<h3 id="results-title" className="panel-section-title">
							Results checked
						</h3>
						<ul className="plain-list">
							{b.inputs.results.map((r, i) => (
								<li key={`${r.url}-${i}`} className="plain-item">
									<a href={r.url} target="_blank" rel="noreferrer noopener" className="plain-link">
										{r.domain}
									</a>
									<span className="plain-tags">{[r.own ? "Ours" : null, r.competitor ? "Competitor" : null, r.strongAnswer ? "Strong answer" : null].filter(Boolean).join(" · ")}</span>
								</li>
							))}
						</ul>
					</section>
				) : null}

				{k.sources.length > 0 ? (
					<section className="panel-section" aria-labelledby="sources-title">
						<h3 id="sources-title" className="panel-section-title">
							Found in
						</h3>
						<ul className="plain-list">
							{k.sources.map((s) => (
								<li key={s.url} className="plain-item">
									<a href={s.url} target="_blank" rel="noreferrer noopener" className="plain-link">
										{s.title ?? hostOf(s.url)}
									</a>
									<span className="plain-tags">{SOURCE_WORD[s.kind]}</span>
								</li>
							))}
						</ul>
					</section>
				) : null}
			</div>
		</aside>
	);
}

const SOURCE_WORD: Record<Keyword["sources"][number]["kind"], string> = {
	paa: "People also ask",
	reddit: "Reddit",
	forum: "Forum",
	competitor: "Competitor",
	search: "Search result",
	other: "Other",
};

function hostOf(url: string) {
	try {
		return new URL(url).hostname.replace(/^www\./, "");
	} catch {
		return url;
	}
}
