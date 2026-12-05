/**
 * Structured editing of a held draft: title and address, the answer, each section's
 * heading and text blocks, and the FAQ. Structural blocks (ranked lists, tables, figures)
 * stay as the writer made them and show as one line. Each part of the article is its own
 * card, in reading order, so the editor maps one-to-one onto the preview.
 */
import type { Block, Draft } from "@aeo/contracts";
import { Delete02Icon, PlusSignIcon } from "@hugeicons/core-free-icons";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { TextArea, TextField } from "@/components/ui/field";
import { plural } from "@/lib/format";
import { blockSummary } from "./PostPreview.tsx";
import type { FieldErrors } from "./form-errors.ts";

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const rowsFor = (text: string, min = 3, max = 10) => Math.min(max, Math.max(min, Math.ceil(text.length / 80)));

function Card({ title, children, label }: { title?: ReactNode; children: ReactNode; label?: string }) {
	return (
		<section aria-label={label} className="surface p-4 sm:p-5">
			{title ? <h3 className="mb-3 text-body font-semibold text-foreground">{title}</h3> : null}
			<div className="space-y-4">{children}</div>
		</section>
	);
}

export function PostEditor({ draft, onChange, errors }: { draft: Draft; onChange: (d: Draft) => void; errors: FieldErrors }) {
	const set = <K extends keyof Draft>(k: K, v: Draft[K]) => onChange({ ...draft, [k]: v });
	const n = words(draft.answer);
	const off = n < 40 || n > 60;
	const setBlock = (si: number, bi: number, b: Block) => set("sections", draft.sections.map((s, i) => (i === si ? { ...s, blocks: s.blocks.map((x, j) => (j === bi ? b : x)) } : s)));

	return (
		<div className="post-editor space-y-4">
			<Card label="Title and answer">
				<TextField label="Title" value={draft.title} maxLength={120} onChange={(e) => set("title", e.target.value)} error={errors["draft.title"]} />
				<TextField
					label="Address"
					value={draft.slug}
					spellCheck={false}
					autoComplete="off"
					onChange={(e) => set("slug", e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"))}
					error={errors["draft.slug"]}
					hint="Lowercase words joined by hyphens."
				/>
				<TextArea
					label="Answer"
					rows={4}
					value={draft.answer}
					onChange={(e) => set("answer", e.target.value)}
					error={errors["draft.answer"]}
					hint={<span className={off ? "tabular text-warning" : "tabular"}>{`${n} ${plural(n, "word", "words")}${off ? ". The structure check wants 40 to 60." : ""}`}</span>}
				/>
			</Card>

			{draft.sections.map((s, si) => (
				<Card key={si} label={`Section ${si + 1}`}>
					<TextField label={`Section ${si + 1} heading`} value={s.heading} onChange={(e) => set("sections", draft.sections.map((x, i) => (i === si ? { ...x, heading: e.target.value } : x)))} error={errors[`draft.sections.${si}.heading`]} />
					{s.blocks.map((b, bi) => (
						<BlockEditor key={bi} block={b} path={`draft.sections.${si}.blocks.${bi}`} errors={errors} onChange={(nb) => setBlock(si, bi, nb)} />
					))}
				</Card>
			))}

			<Card title="Questions people ask">
				{draft.faq.map((q, i) => (
					<div key={i} className="space-y-3 border-t border-separator pt-4 first:border-t-0 first:pt-0">
						<TextField label={`Question ${i + 1}`} value={q.question} onChange={(e) => set("faq", draft.faq.map((x, j) => (j === i ? { ...x, question: e.target.value } : x)))} error={errors[`draft.faq.${i}.question`]} />
						<TextArea label="Answer" rows={rowsFor(q.answer, 2, 6)} value={q.answer} onChange={(e) => set("faq", draft.faq.map((x, j) => (j === i ? { ...x, answer: e.target.value } : x)))} error={errors[`draft.faq.${i}.answer`]} />
						<Button size="sm" variant="plain" icon={Delete02Icon} className="text-danger" onClick={() => set("faq", draft.faq.filter((_, j) => j !== i))}>
							Remove question {i + 1}
						</Button>
					</div>
				))}
				<Button size="sm" variant="secondary" icon={PlusSignIcon} onClick={() => set("faq", [...draft.faq, { question: "", answer: "" }])}>
					Add a question
				</Button>
			</Card>
		</div>
	);
}

function BlockEditor({ block: b, path, errors, onChange }: { block: Block; path: string; errors: FieldErrors; onChange: (b: Block) => void }) {
	if (b.type === "paragraph") return <TextArea label="Paragraph" rows={rowsFor(b.text)} value={b.text} onChange={(e) => onChange({ ...b, text: e.target.value })} error={errors[`${path}.text`]} />;
	if (b.type === "list")
		return (
			<fieldset className="min-w-0">
				<legend className="mb-1.5 text-callout font-medium text-foreground">{b.ordered ? "Numbered list" : "List"}</legend>
				<div className="space-y-2">
					{b.items.map((item, i) => (
						<TextArea key={i} label={`Item ${i + 1}`} labelHidden rows={2} value={item} error={errors[`${path}.items.${i}`]} onChange={(e) => onChange({ ...b, items: b.items.map((x, j) => (j === i ? e.target.value : x)) })} />
					))}
				</div>
				{errors[`${path}.items`] ? <p className="mt-1.5 text-footnote text-danger">{errors[`${path}.items`]}</p> : null}
			</fieldset>
		);
	if (b.type === "steps")
		// Each step's name and text are editable (a gate can flag a sentence inside a step); the
		// number and order of steps stay as the writer made them.
		return (
			<fieldset className="min-w-0">
				<legend className="mb-1.5 text-callout font-medium text-foreground">{b.title ? `Steps: ${b.title}` : "Steps"}</legend>
				<ol className="space-y-4">
					{b.items.map((item, i) => {
						const patch = (p: Partial<typeof item>) => onChange({ ...b, items: b.items.map((x, j) => (j === i ? { ...x, ...p } : x)) });
						return (
							<li key={i} className="space-y-2">
								<TextField label={`Step ${i + 1} name`} value={item.name} maxLength={120} error={errors[`${path}.items.${i}.name`]} onChange={(e) => patch({ name: e.target.value })} />
								<TextArea label={`Step ${i + 1}`} labelHidden rows={rowsFor(item.text, 2, 6)} value={item.text} maxLength={800} error={errors[`${path}.items.${i}.text`]} onChange={(e) => patch({ text: e.target.value })} />
							</li>
						);
					})}
				</ol>
			</fieldset>
		);
	if (b.type === "callout" && b.text !== undefined)
		return <TextArea label={b.title ? `Note: ${b.title}` : "Note"} rows={rowsFor(b.text ?? "")} value={b.text ?? ""} onChange={(e) => onChange({ ...b, text: e.target.value })} error={errors[`${path}.text`]} />;
	return (
		<div>
			<p className="mb-1.5 text-callout font-medium text-foreground">Fixed block</p>
			<p className="rounded-field bg-fill px-3 py-2 text-callout text-muted-foreground">{b.type === "callout" ? `Note${b.title ? `: ${b.title}` : ""}` : blockSummary(b)}. It stays as the writer made it.</p>
		</div>
	);
}
