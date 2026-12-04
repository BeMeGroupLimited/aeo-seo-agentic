/**
 * A draft rendered from its blocks, close to the reader page: the site's own
 * colours, the answer first, sections, the template's structural block, FAQ,
 * sources and the closing call to action. Links are inert (it's a preview).
 * Fonts fall back to the system stack; the client's font files live on the
 * client domain.
 */
import { contrastRatio, ctaIds, type Block, type Draft, type Site } from "@aeo/contracts";
import type { CSSProperties } from "react";

export function PostPreview({ draft, site }: { draft: Draft; site: Site }) {
	const c = site.profile.theme.colours;
	const f = site.profile.theme.fonts;
	const ids = ctaIds(site.profile.callsToAction);
	const ctaOf = (id: string | null) => {
		const i = id ? ids.indexOf(id) : 0;
		return site.profile.callsToAction[i < 0 ? 0 : i];
	};
	const closing = ctaOf(draft.cta);
	const style = {
		"--r-bg": c.background,
		"--r-text": c.text,
		"--r-muted": c.muted,
		"--r-accent": c.accent,
		"--r-surface": c.surface,
		"--r-heading": `${family(f.heading)}, var(--font-sans)`,
		"--r-body": `${family(f.body)}, var(--font-sans)`,
		"--r-heading-weight": f.headingWeight,
		"--r-on-accent": contrastRatio("#ffffff", c.accent) >= contrastRatio(c.text, c.accent) ? "#ffffff" : c.text,
	} as CSSProperties;

	return (
		<article className="reader" style={style} aria-label="Preview of the post">
			<h1 className="reader-title">{draft.title}</h1>
			<section className="reader-answer" aria-label="Answer">
				<p>{draft.answer}</p>
			</section>
			{draft.sections.map((s, i) => (
				<section key={i} className="reader-section">
					<h2>{s.heading}</h2>
					{s.blocks.map((b, j) => (
						<BlockView key={j} block={b} draft={draft} ctaLabel={(id) => ctaOf(id)?.label ?? id} />
					))}
				</section>
			))}
			{draft.faq.length ? (
				<section className="reader-section">
					<h2>Questions people ask</h2>
					<dl className="reader-faq">
						{draft.faq.map((q, i) => (
							<div key={i}>
								<dt>{q.question}</dt>
								<dd>{q.answer}</dd>
							</div>
						))}
					</dl>
				</section>
			) : null}
			{draft.sources.length ? (
				<section className="reader-section">
					<h2>Sources</h2>
					<ol className="reader-sources">
						{draft.sources.map((s, i) => (
							<li key={i}>
								<span className="reader-link">{s.title}</span>
								{s.publisher ? <span className="reader-muted">, {s.publisher}</span> : null}
								<span className="reader-muted reader-url">{s.url}</span>
							</li>
						))}
					</ol>
				</section>
			) : null}
			{closing ? (
				<aside className="reader-cta">
					{closing.title ? <p className="reader-cta-title">{closing.title}</p> : null}
					{closing.text ? <p className="reader-muted">{closing.text}</p> : null}
					<span className="reader-button">{closing.label}</span>
				</aside>
			) : null}
		</article>
	);
}

const family = (name: string) => (/^[A-Za-z0-9 _-]+$/.test(name) && !/^(system-ui|sans-serif|serif)$/.test(name) ? `"${name}"` : "system-ui");

function BlockView({ block: b, draft, ctaLabel }: { block: Block; draft: Draft; ctaLabel: (id: string) => string }) {
	switch (b.type) {
		case "paragraph":
			return <p>{b.text}</p>;
		case "heading":
			return <h3>{b.text}</h3>;
		case "list":
			return b.ordered ? (
				<ol className="reader-list">
					{b.items.map((t, i) => (
						<li key={i}>{t}</li>
					))}
				</ol>
			) : (
				<ul className="reader-list">
					{b.items.map((t, i) => (
						<li key={i}>{t}</li>
					))}
				</ul>
			);
		case "quote":
			return (
				<blockquote className="reader-quote">
					<p>{b.text}</p>
					{b.cite ? <footer className="reader-muted">{b.cite}</footer> : null}
				</blockquote>
			);
		case "table": {
			const t = draft.tables[b.tableIndex];
			return t ? <DataTable caption={t.caption} columns={t.columns} rows={t.rows} /> : null;
		}
		case "dataTable":
			return <DataTable caption={b.caption} columns={b.columns} rows={b.rows} rowHeaders={b.rowHeaders} />;
		case "callout":
			return (
				<aside className="reader-callout" data-tone={b.tone}>
					{b.title ? <p className="reader-callout-title">{b.title}</p> : null}
					{b.text ? <p>{b.text}</p> : null}
					{b.points ? (
						<ul className="reader-list">
							{b.points.map((p, i) => (
								<li key={i}>{p}</li>
							))}
						</ul>
					) : null}
				</aside>
			);
		case "steps":
			return (
				<ol className="reader-steps">
					{b.items.map((s, i) => (
						<li key={i}>
							<p className="reader-step-name">{s.name}</p>
							<p>{s.text}</p>
						</li>
					))}
				</ol>
			);
		case "comparison":
			return (
				<>
					<DataTable caption={b.caption} columns={["", ...b.items]} rows={b.rows.map((r) => [r.feature, ...r.values])} rowHeaders />
					{b.verdict ? <p>{b.verdict}</p> : null}
				</>
			);
		case "definition":
			return (
				<dl className="reader-definition">
					<dt>{b.term}</dt>
					<dd>{b.text}</dd>
				</dl>
			);
		case "rankedList":
			return (
				<ol className="reader-ranked">
					{b.items.map((it, i) => (
						<li key={i}>
							<p className="reader-step-name">
								{it.name}
								{it.bestFor ? <span className="reader-muted"> · Best for {it.bestFor}</span> : null}
							</p>
							<p>{it.text}</p>
						</li>
					))}
				</ol>
			);
		case "stat":
			return (
				<figure className="reader-stat">
					<p className="reader-stat-value">{b.value}</p>
					<figcaption>
						{b.label} <span className="reader-muted">({b.source.title})</span>
					</figcaption>
				</figure>
			);
		case "cta":
			return (
				<p>
					<span className="reader-button reader-button-inline">{ctaLabel(b.ctaId)}</span>
				</p>
			);
	}
}

function DataTable({ caption, columns, rows, rowHeaders }: { caption?: string; columns: string[]; rows: string[][]; rowHeaders?: boolean }) {
	return (
		<div className="reader-table-wrap" tabIndex={0} role="region" aria-label={caption ?? "Table"}>
			<table className="reader-table">
				{caption ? <caption>{caption}</caption> : null}
				<thead>
					<tr>
						{columns.map((c, i) => (
							<th key={i} scope="col">
								{c}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{rows.map((r, i) => (
						<tr key={i}>
							{r.map((cell, j) =>
								j === 0 && rowHeaders ? (
									<th key={j} scope="row">
										{cell}
									</th>
								) : (
									<td key={j}>{cell}</td>
								),
							)}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

/** One line describing a block the editor doesn't edit in place ("Ranked list, 5 items"). */
export function blockSummary(b: Block): string {
	const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
	switch (b.type) {
		case "table":
			return "Table";
		case "dataTable":
			return `Table, ${n(b.rows.length, "row", "rows")}`;
		case "steps":
			return `Steps, ${n(b.items.length, "step", "steps")}`;
		case "comparison":
			return `Comparison of ${b.items.join(", ")}`;
		case "definition":
			return `Definition of ${b.term}`;
		case "rankedList":
			return `Ranked list, ${n(b.items.length, "item", "items")}`;
		case "stat":
			return `Figure: ${b.value}`;
		case "cta":
			return "Call to action";
		case "quote":
			return "Quote";
		case "heading":
			return `Subheading: ${b.text}`;
		default:
			return b.type;
	}
}
