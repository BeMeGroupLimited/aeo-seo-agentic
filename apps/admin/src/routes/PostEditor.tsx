/**
 * Structured editing of a held draft: title, the answer, each section's
 * heading and text blocks, and the FAQ. Structural blocks (steps, ranked
 * lists, tables, figures) stay as the writer made them and show as one line.
 * The draft is validated against HeldEditRequestSchema before it is sent.
 */
import type { Block, Draft } from "@aeo/contracts";
import { useId } from "react";
import { FieldError, FormRow, TextArea, TextField, type FieldErrors } from "../components/Form.tsx";
import { blockSummary } from "../components/PostPreview.tsx";

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

export function PostEditor({ draft, onChange, errors }: { draft: Draft; onChange: (d: Draft) => void; errors: FieldErrors }) {
	const set = <K extends keyof Draft>(k: K, v: Draft[K]) => onChange({ ...draft, [k]: v });
	const n = words(draft.answer);
	const answerId = useId();
	const setBlock = (si: number, bi: number, b: Block) =>
		set(
			"sections",
			draft.sections.map((s, i) => (i === si ? { ...s, blocks: s.blocks.map((x, j) => (j === bi ? b : x)) } : s)),
		);

	return (
		<div className="post-editor">
			<div className="form-grid">
				<TextField label="Title" value={draft.title} onChange={(v) => set("title", v)} error={errors["draft.title"]} inputProps={{ maxLength: 120 }} />
				<TextField
					label="Address"
					value={draft.slug}
					onChange={(v) => set("slug", v.toLowerCase().replace(/[^a-z0-9-]/g, "-"))}
					error={errors["draft.slug"]}
					inputProps={{ spellCheck: false, autoComplete: "off" }}
				/>
				<FormRow
					label="Answer"
					htmlFor={answerId}
					error={errors["draft.answer"]}
					hint={
						<span className="tabular" data-tone={n < 40 || n > 60 ? "warning" : undefined}>
							{n} words{n < 40 || n > 60 ? ", the structure check wants 40 to 60" : ""}
						</span>
					}
				>
					{({ describedBy, invalid }) => <TextArea id={answerId} rows={4} value={draft.answer} onChange={(e) => set("answer", e.target.value)} aria-describedby={describedBy} aria-invalid={invalid} />}
				</FormRow>
			</div>

			{draft.sections.map((s, si) => (
				<section key={si} className="editor-section" aria-label={`Section ${si + 1}`}>
					<div className="form-grid">
						<TextField
							label={`Section ${si + 1}`}
							value={s.heading}
							onChange={(v) => set("sections", draft.sections.map((x, i) => (i === si ? { ...x, heading: v } : x)))}
							error={errors[`draft.sections.${si}.heading`]}
						/>
						{s.blocks.map((b, bi) => (
							<BlockEditor key={bi} block={b} path={`draft.sections.${si}.blocks.${bi}`} errors={errors} onChange={(nb) => setBlock(si, bi, nb)} />
						))}
					</div>
				</section>
			))}

			<section className="editor-section" aria-labelledby="faq-title">
				<h3 className="editor-title" id="faq-title">
					Questions people ask
				</h3>
				<div className="form-grid">
					{draft.faq.map((q, i) => (
						<div key={i} className="faq-pair">
							<TextField label={`Question ${i + 1}`} value={q.question} onChange={(v) => set("faq", draft.faq.map((x, j) => (j === i ? { ...x, question: v } : x)))} error={errors[`draft.faq.${i}.question`]} />
							<FaqAnswer
								value={q.answer}
								error={errors[`draft.faq.${i}.answer`]}
								onChange={(v) => set("faq", draft.faq.map((x, j) => (j === i ? { ...x, answer: v } : x)))}
								onRemove={() => set("faq", draft.faq.filter((_, j) => j !== i))}
								index={i}
							/>
						</div>
					))}
					<div className="form-row">
						<span />
						<div className="form-control">
							<button className="btn btn-quiet btn-add" type="button" onClick={() => set("faq", [...draft.faq, { question: "", answer: "" }])}>
								Add a question
							</button>
						</div>
					</div>
				</div>
			</section>
		</div>
	);
}

function FaqAnswer({ value, error, onChange, onRemove, index }: { value: string; error?: string; onChange: (v: string) => void; onRemove: () => void; index: number }) {
	const id = useId();
	return (
		<FormRow label="Answer" htmlFor={id} error={error}>
			{({ describedBy, invalid }) => (
				<>
					<TextArea id={id} rows={3} value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={describedBy} aria-invalid={invalid} />
					<button className="btn btn-quiet btn-add" type="button" onClick={onRemove}>
						Remove question {index + 1}
					</button>
				</>
			)}
		</FormRow>
	);
}

function BlockEditor({ block: b, path, errors, onChange }: { block: Block; path: string; errors: FieldErrors; onChange: (b: Block) => void }) {
	const id = useId();
	if (b.type === "paragraph")
		return (
			<FormRow label="Paragraph" htmlFor={id} error={errors[`${path}.text`]}>
				{({ describedBy, invalid }) => <TextArea id={id} rows={Math.min(8, Math.max(3, Math.ceil(b.text.length / 90)))} value={b.text} onChange={(e) => onChange({ ...b, text: e.target.value })} aria-describedby={describedBy} aria-invalid={invalid} />}
			</FormRow>
		);
	if (b.type === "list")
		return (
			<FormRow label={b.ordered ? "Numbered list" : "List"} as="group" error={errors[`${path}.items`]}>
				{() => (
					<ul className="list-field-items">
						{b.items.map((item, i) => {
							const err = errors[`${path}.items.${i}`];
							return (
								<li key={i} className="list-field-item">
									<TextArea rows={2} aria-label={`Item ${i + 1}`} value={item} aria-invalid={err ? true : undefined} onChange={(e) => onChange({ ...b, items: b.items.map((x, j) => (j === i ? e.target.value : x)) })} />
									{err ? <FieldError id={`${id}-${i}`}>{err}</FieldError> : null}
								</li>
							);
						})}
					</ul>
				)}
			</FormRow>
		);
	if (b.type === "steps")
		// Each step's name and text are editable (a gate can flag a sentence inside a step); the
		// number and order of steps stay as the writer made them.
		return (
			<FormRow label={b.title ? `Steps: ${b.title}` : "Steps"} as="group" error={errors[`${path}.items`]}>
				{() => (
					<ol className="list-field-items">
						{b.items.map((item, i) => {
							const set = (patch: Partial<typeof item>) => onChange({ ...b, items: b.items.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
							const nameErr = errors[`${path}.items.${i}.name`];
							const textErr = errors[`${path}.items.${i}.text`];
							return (
								<li key={i} className="list-field-item step-field">
									<input className="input" aria-label={`Step ${i + 1} name`} value={item.name} maxLength={120} aria-invalid={nameErr ? true : undefined} onChange={(e) => set({ name: e.target.value })} />
									{nameErr ? <FieldError id={`${id}-${i}-name`}>{nameErr}</FieldError> : null}
									<TextArea rows={2} aria-label={`Step ${i + 1}`} value={item.text} maxLength={800} aria-invalid={textErr ? true : undefined} onChange={(e) => set({ text: e.target.value })} />
									{textErr ? <FieldError id={`${id}-${i}-text`}>{textErr}</FieldError> : null}
								</li>
							);
						})}
					</ol>
				)}
			</FormRow>
		);
	if (b.type === "callout" && b.text !== undefined)
		return (
			<FormRow label={b.title ? `Note: ${b.title}` : "Note"} htmlFor={id} error={errors[`${path}.text`]}>
				{({ describedBy, invalid }) => <TextArea id={id} rows={3} value={b.text ?? ""} onChange={(e) => onChange({ ...b, text: e.target.value })} aria-describedby={describedBy} aria-invalid={invalid} />}
			</FormRow>
		);
	return (
		<div className="form-row">
			<span className="form-label">Block</span>
			<div className="form-control">
				<p className="block-fixed">{b.type === "callout" ? `Note${b.title ? `: ${b.title}` : ""}` : blockSummary(b)}</p>
			</div>
		</div>
	);
}
