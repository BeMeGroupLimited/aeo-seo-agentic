/**
 * A draft as readers will see it: rendered from its blocks on the site's own colours and
 * fonts, on a sheet of "paper" with a reading measure, an article type scale and room to
 * breathe. Links are inert, because it is a preview. The client's font files live on the
 * client's domain, so faces fall back to the system stack here.
 */
import { contrastRatio, ctaIds, type Block, type Draft, type Site } from "@aeo/contracts";
import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";

const family = (name: string) => (/^[A-Za-z0-9 _-]+$/.test(name) && !/^(system-ui|sans-serif|serif)$/.test(name) ? `"${name}"` : "system-ui");

/** Text on the site's colours, mixed from its own text colour so hairlines match any theme. */
const C = {
	text: "text-[var(--r-text)]",
	muted: "text-[var(--r-muted)]",
	hair: "border-[color-mix(in_srgb,var(--r-text)_12%,transparent)]",
	surface: "bg-[var(--r-surface)]",
	heading: "[font-family:var(--r-heading)] [font-weight:var(--r-heading-weight)]",
};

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
		"--r-heading": `${family(f.heading)}, var(--font-display)`,
		"--r-body": `${family(f.body)}, var(--font-sans)`,
		"--r-heading-weight": f.headingWeight,
		"--r-on-accent": contrastRatio("#ffffff", c.accent) >= contrastRatio(c.text, c.accent) ? "#ffffff" : c.text,
		background: c.background,
	} as CSSProperties;

	return (
		<article aria-label="Preview of the post" style={style} className={cn("overflow-hidden rounded-group border border-border px-5 py-9 [font-family:var(--r-body)] sm:px-12 sm:py-14 xl:px-16", C.text)}>
			<div className="mx-auto max-w-[40rem]">
				<h1 className={cn("text-balance text-[clamp(1.875rem,1.35rem+1.6vw,2.625rem)] leading-[1.12] tracking-[-0.022em]", C.heading)}>{draft.title}</h1>

				<section aria-label="Answer" className={cn("mt-8 rounded-[16px] px-6 py-5", C.surface)}>
					<p className="text-pretty text-[1.1875rem] leading-[1.6]">{draft.answer}</p>
				</section>

				{draft.sections.map((s, i) => (
					<section key={i} className="mt-11">
						<H2>{s.heading}</H2>
						{s.blocks.map((b, j) => (
							<BlockView key={j} block={b} draft={draft} ctaLabel={(id) => ctaOf(id)?.label ?? id} />
						))}
					</section>
				))}

				{draft.faq.length ? (
					<section className="mt-11">
						<H2>Questions people ask</H2>
						<dl className={cn("border-t", C.hair)}>
							{draft.faq.map((q, i) => (
								<div key={i} className={cn("border-b py-5", C.hair)}>
									<dt className="text-[1.0625rem] font-semibold leading-snug">{q.question}</dt>
									<dd className={cn("mt-2 text-[1.0625rem] leading-[1.65]", C.muted)}>{q.answer}</dd>
								</div>
							))}
						</dl>
					</section>
				) : null}

				{draft.sources.length ? (
					<section className="mt-11">
						<h2 className={cn("mb-3 text-[0.9375rem] font-semibold", C.muted)}>Sources</h2>
						<ol className={cn("list-decimal space-y-2 ps-5 text-[0.9375rem] leading-normal marker:text-[var(--r-muted)]")}>
							{draft.sources.map((s, i) => (
								<li key={i} className="ps-1">
									<span className="text-[var(--r-accent)]">{s.title}</span>
									{s.publisher ? <span className={C.muted}>, {s.publisher}</span> : null}
									<span className={cn("block truncate text-[0.8125rem]", C.muted)}>{s.url}</span>
								</li>
							))}
						</ol>
					</section>
				) : null}

				{closing ? (
					<aside className={cn("mt-12 rounded-[20px] px-7 py-7 text-center", C.surface)}>
						{closing.title ? <p className={cn("text-[1.375rem] leading-tight tracking-[-0.014em]", C.heading)}>{closing.title}</p> : null}
						{closing.text ? <p className={cn("mx-auto mt-2 max-w-[32rem] text-[1rem] leading-relaxed", C.muted)}>{closing.text}</p> : null}
						<CtaButton className="mt-5">{closing.label}</CtaButton>
					</aside>
				) : null}
			</div>
		</article>
	);
}

function H2({ children }: { children: ReactNode }) {
	return <h2 className={cn("mb-4 text-balance text-[1.5rem] leading-[1.25] tracking-[-0.016em]", C.heading)}>{children}</h2>;
}

function P({ children }: { children: ReactNode }) {
	return <p className="mb-5 text-pretty text-[1.0625rem] leading-[1.7]">{children}</p>;
}

function CtaButton({ children, className }: { children: ReactNode; className?: string }) {
	return <span className={cn("inline-flex h-11 items-center rounded-full bg-[var(--r-accent)] px-6 text-[0.9375rem] font-semibold text-[var(--r-on-accent)]", className)}>{children}</span>;
}

function List({ ordered, items }: { ordered?: boolean; items: ReactNode[] }) {
	const Tag = ordered ? "ol" : "ul";
	return (
		<Tag className={cn("mb-5 space-y-2 ps-6 text-[1.0625rem] leading-[1.65] marker:text-[var(--r-accent)]", ordered ? "list-decimal marker:font-semibold" : "list-disc")}>
			{items.map((t, i) => (
				<li key={i} className="ps-1.5">
					{t}
				</li>
			))}
		</Tag>
	);
}

function BlockView({ block: b, draft, ctaLabel }: { block: Block; draft: Draft; ctaLabel: (id: string) => string }) {
	switch (b.type) {
		case "paragraph":
			return <P>{b.text}</P>;
		case "heading":
			return <h3 className={cn("mb-3 mt-8 text-[1.1875rem] leading-snug", C.heading)}>{b.text}</h3>;
		case "list":
			return <List ordered={b.ordered} items={b.items} />;
		case "quote":
			return (
				<figure className="my-8">
					<blockquote className={cn("text-balance text-[1.375rem] leading-[1.45] tracking-[-0.01em]", C.heading)}>“{b.text}”</blockquote>
					{b.cite ? <figcaption className={cn("mt-3 text-[0.9375rem]", C.muted)}>{b.cite}</figcaption> : null}
				</figure>
			);
		case "table": {
			const t = draft.tables[b.tableIndex];
			return t ? <DataTable caption={t.caption} columns={t.columns} rows={t.rows} /> : null;
		}
		case "dataTable":
			return <DataTable caption={b.caption} columns={b.columns} rows={b.rows} rowHeaders={b.rowHeaders} />;
		case "callout":
			return (
				<aside className={cn("mb-6 rounded-[16px] px-6 py-5", C.surface)}>
					{b.title ? <p className="mb-1.5 text-[1.0625rem] font-semibold">{b.title}</p> : null}
					{b.text ? <p className="text-[1.0625rem] leading-[1.65]">{b.text}</p> : null}
					{b.points ? <div className="mt-2 [&>*]:mb-0">{<List items={b.points} />}</div> : null}
				</aside>
			);
		case "steps":
			return (
				<ol className="mb-6 space-y-5">
					{b.items.map((s, i) => (
						<li key={i} className="flex gap-4">
							<span aria-hidden="true" className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--r-accent)] font-rounded text-[0.9375rem] font-bold text-[var(--r-on-accent)] tabular">
								{i + 1}
							</span>
							<div className="min-w-0">
								<p className="text-[1.0625rem] font-semibold leading-snug">{s.name}</p>
								<p className={cn("mt-1 text-[1.0625rem] leading-[1.65]", C.muted)}>{s.text}</p>
							</div>
						</li>
					))}
				</ol>
			);
		case "comparison":
			return (
				<>
					<DataTable caption={b.caption} columns={["", ...b.items]} rows={b.rows.map((r) => [r.feature, ...r.values])} rowHeaders />
					{b.verdict ? <P>{b.verdict}</P> : null}
				</>
			);
		case "definition":
			return (
				<dl className={cn("mb-6 rounded-[16px] px-6 py-5", C.surface)}>
					<dt className={cn("text-[1.1875rem]", C.heading)}>{b.term}</dt>
					<dd className="mt-1.5 text-[1.0625rem] leading-[1.65]">{b.text}</dd>
				</dl>
			);
		case "rankedList":
			return (
				<ol className="mb-6 space-y-6">
					{b.items.map((it, i) => (
						<li key={i} className="flex gap-4">
							<span aria-hidden="true" className="w-8 shrink-0 font-rounded text-[1.75rem] font-bold leading-none text-[var(--r-accent)] tabular">
								{i + 1}
							</span>
							<div className="min-w-0">
								<p className="text-[1.0625rem] font-semibold leading-snug">{it.name}</p>
								{it.bestFor ? <p className={cn("text-[0.9375rem]", C.muted)}>Best for {it.bestFor}</p> : null}
								<p className="mt-1.5 text-[1.0625rem] leading-[1.65]">{it.text}</p>
							</div>
						</li>
					))}
				</ol>
			);
		case "stat":
			return (
				<figure className={cn("mb-6 rounded-[16px] px-6 py-6", C.surface)}>
					<p className="font-rounded text-[2.75rem] font-bold leading-none tracking-[-0.03em] text-[var(--r-accent)]">{b.value}</p>
					<figcaption className="mt-2 text-[1rem] leading-normal">
						{b.label} <span className={C.muted}>({b.source.title})</span>
					</figcaption>
				</figure>
			);
		case "cta":
			return (
				<p className="mb-6">
					<CtaButton>{ctaLabel(b.ctaId)}</CtaButton>
				</p>
			);
	}
}

function DataTable({ caption, columns, rows, rowHeaders }: { caption?: string; columns: string[]; rows: string[][]; rowHeaders?: boolean }) {
	return (
		<div className="-mx-1 mb-6 overflow-x-auto px-1" tabIndex={0} role="region" aria-label={caption ?? "Table"}>
			<table className={cn("w-full border-collapse text-start text-[0.9375rem] leading-normal", columns.length > 2 && "min-w-[34rem]")}>
				{caption ? <caption className={cn("mb-3 text-start text-[0.9375rem] font-semibold", C.muted)}>{caption}</caption> : null}
				<thead>
					<tr className={cn("border-b-2", C.hair)}>
						{columns.map((c, i) => (
							<th key={i} scope="col" className="px-3 pb-2.5 text-start font-semibold first:ps-0">
								{c}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{rows.map((r, i) => (
						<tr key={i} className={cn("border-b", C.hair)}>
							{r.map((cell, j) =>
								j === 0 && rowHeaders ? (
									<th key={j} scope="row" className="px-3 py-3 text-start align-top font-semibold first:ps-0">
										{cell}
									</th>
								) : (
									<td key={j} className="px-3 py-3 align-top first:ps-0">
										{cell}
									</td>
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
