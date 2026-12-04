/**
 * /_styleguide: the whole design system on one page, for review in one
 * screenshot. Static copies of popups (menu, toast) sit beside live ones.
 */
import { Checkbox } from "@base-ui/react/checkbox";
import { Menu } from "@base-ui/react/menu";
import { Select } from "@base-ui/react/select";
import { Switch } from "@base-ui/react/switch";
import { Toggle } from "@base-ui/react/toggle";
import { ToggleGroup } from "@base-ui/react/toggle-group";
import { useState } from "react";
import { Icon } from "../components/Icon.tsx";
import { notify } from "../components/Toaster.tsx";
import { useDocumentTitle } from "../lib/title.ts";

const COLORS: [string, string][] = [
	["--color-canvas", "Canvas"],
	["--color-chrome", "Chrome"],
	["--color-row-hover", "Row hover"],
	["--color-row-selected", "Selected"],
	["--color-nav-current", "Nav current"],
	["--color-hairline", "Hairline"],
	["--color-border-control", "Control border"],
	["--color-text-tertiary", "Text tertiary"],
	["--color-text-secondary", "Text secondary"],
	["--color-ink", "Ink"],
	["--color-accent", "Accent"],
	["--color-selection", "Selection"],
	["--color-success", "Success"],
	["--color-warning", "Warning"],
	["--color-danger", "Danger"],
];

const TYPE: [string, string, string][] = [
	["Display 40/44 · 600", "type-display tabular", "18"],
	["Title 22/28 · 600", "type-title", "Keywords"],
	["Heading 15/20 · 600", "type-heading", "Why it ranks"],
	["Body 14/20 · 500", "type-body-strong", "Will my followers know the DM was automated?"],
	["Body 14/20 · 400", "type-body", "Answer · Informational"],
	["Secondary 13/18", "type-secondary", "Failed · 2 hours ago"],
	["Caption 12/16", "type-caption", "Signed in as operator@kdi.example"],
];

const SPACE = ["--space-1", "--space-2", "--space-3", "--space-4", "--space-5", "--space-6", "--space-8", "--space-9"];

export function Styleguide() {
	useDocumentTitle("Style guide");
	const [checked, setChecked] = useState(true);
	const [mode, setMode] = useState("live");
	return (
		<main className="sg">
			<header className="sg-header">
				<h1 className="page-title">Design system</h1>
				<p className="page-subtitle">Tokens in src/styles/tokens.css. Light theme.</p>
			</header>

			<section className="sg-section">
				<h2 className="sg-title">Colour</h2>
				<div className="sg-swatches">
					{COLORS.map(([v, name]) => (
						<div key={v} className="sg-swatch">
							<span className="sg-chip" style={{ background: `var(${v})` }} />
							<span className="sg-name">{name}</span>
							<code className="sg-token">{v.replace("--color-", "")}</code>
						</div>
					))}
				</div>
			</section>

			<section className="sg-section sg-two">
				<div>
					<h2 className="sg-title">Type · Inter Variable, cv11 ss01 ss03</h2>
					<div className="sg-type">
						{TYPE.map(([label, cls, sample]) => (
							<div key={label} className="sg-type-row">
								<span className="sg-label">{label}</span>
								<span className={cls}>{sample}</span>
							</div>
						))}
					</div>
				</div>
				<div>
					<h2 className="sg-title">Space · 8 px base</h2>
					<div className="sg-space">
						{SPACE.map((v) => (
							<div key={v} className="sg-space-row">
								<span className="sg-bar" style={{ width: `var(${v})` }} />
								<code className="sg-token">{v.replace("--", "")}</code>
							</div>
						))}
					</div>
					<h2 className="sg-title sg-mt">Shape, elevation, motion</h2>
					<div className="sg-shapes">
						<div className="sg-shape" style={{ borderRadius: "var(--radius-control)" }}>
							Control 8
						</div>
						<div className="sg-shape" style={{ borderRadius: "var(--radius-surface)" }}>
							Surface 12
						</div>
						<div className="sg-shape sg-shadow">Popover</div>
					</div>
					<p className="sg-note">Ease out cubic-bezier(0.23, 1, 0.32, 1). Press 150 ms to 0.96. Popovers 200 ms in, 150 ms out. Approve, reject and list moves: no animation.</p>
				</div>
			</section>

			<section className="sg-section">
				<h2 className="sg-title">Buttons</h2>
				<div className="sg-row">
					<button className="btn btn-primary" type="button">
						Review keywords
					</button>
					<button className="btn btn-secondary" type="button">
						Run job
						<Icon name="chevron-down" />
					</button>
					<button className="btn btn-quiet" type="button">
						Edit question
					</button>
					<button className="btn btn-primary" type="button" disabled>
						Continue
					</button>
					<button className="icon-btn" type="button" aria-label="Approve">
						<Icon name="check" />
					</button>
					<button className="icon-btn" type="button" aria-label="Reject">
						<Icon name="cross" />
					</button>
					<button className="icon-btn" data-size="regular" type="button" aria-label="Keyboard shortcuts">
						<span className="kbd-glyph" aria-hidden="true">
							?
						</span>
					</button>
				</div>
			</section>

			<section className="sg-section sg-two">
				<div className="sg-stack">
					<h2 className="sg-title">Fields</h2>
					<div className="field">
						<label className="field-label" htmlFor="sg-email">
							Email
						</label>
						<input id="sg-email" className="input" placeholder="name@kdi.example" />
					</div>
					<div className="field">
						<label className="field-label" htmlFor="sg-bad">
							Email
						</label>
						<input id="sg-bad" className="input" defaultValue="operator@" aria-invalid="true" aria-describedby="sg-bad-e" />
						<p className="field-error" id="sg-bad-e">
							<Icon name="alert" />
							Enter your work email, like name@kdi.example.
						</p>
					</div>
					<div className="field">
						<span className="field-label">Template</span>
						<Select.Root defaultValue="answer">
							<Select.Trigger className="select-trigger" aria-label="Template">
								<Select.Value>{(v: string) => (v === "answer" ? "Answer" : v === "compare" ? "Compare" : "How-to")}</Select.Value>
								<Select.Icon>
									<Icon name="selector" />
								</Select.Icon>
							</Select.Trigger>
							<Select.Portal>
								<Select.Positioner className="positioner" sideOffset={4}>
									<Select.Popup className="popup">
										<Select.List>
											{[
												["answer", "Answer"],
												["compare", "Compare"],
												["howto", "How-to"],
											].map(([v, l]) => (
												<Select.Item key={v} value={v} className="popup-item">
													<Select.ItemText className="popup-item-text">{l}</Select.ItemText>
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
					</div>
				</div>
				<div className="sg-stack">
					<h2 className="sg-title">Controls</h2>
					<label className="switch-row">
						<Switch.Root className="switch" checked={checked} onCheckedChange={setChecked}>
							<Switch.Thumb className="switch-thumb" />
						</Switch.Root>
						Send a Slack message when a batch is ready
					</label>
					<ToggleGroup className="segmented" aria-label="Publishing" value={[mode]} onValueChange={(v) => v[0] && setMode(v[0])}>
						<Toggle value="live" className="segment">
							<span className="segment-dot" data-tone="live" aria-hidden="true" />
							Live
						</Toggle>
						<Toggle value="paused" className="segment">
							Paused
						</Toggle>
					</ToggleGroup>
					<div className="tabs" role="tablist" aria-label="Example tabs">
						<button className="tab" role="tab" aria-selected="true" type="button">
							To review <span className="tab-count">18</span>
						</button>
						<button className="tab" role="tab" aria-selected="false" type="button">
							Backlog <span className="tab-count">4</span>
						</button>
						<button className="tab" role="tab" aria-selected="false" type="button">
							Rejected <span className="tab-count">2</span>
						</button>
					</div>
					<div className="sg-row">
						<span className="status" data-tone="success">
							Succeeded
						</span>
						<span className="status" data-tone="danger">
							Failed
						</span>
						<span className="status" data-tone="warning">
							Refused
						</span>
						<span className="status">Queued</span>
						<span className="kbd">J</span>
						<span className="kbd">K</span>
					</div>
					<div className="meter" style={{ maxWidth: "16rem" }}>
						<div className="meter-fill" style={{ transform: "scaleX(0.18)" }} />
					</div>
				</div>
			</section>

			<section className="sg-section">
				<h2 className="sg-title">Table rows · rest, hover, keyboard cursor, selected</h2>
				<div className="kw-table" role="table" aria-label="Example rows" data-selecting="">
					{[
						["rest", "What is an AI twin?", "Glossary", "Informational", "92"],
						["hover", "Can I control which links fans receive from an AI chatbot?", "Answer", "Informational", "100"],
						["cursor", "Will my followers know the DM was automated?", "Answer", "Informational", "100"],
						["selected", "How is DM automation different from spam bots?", "Compare", "Informational", "87"],
					].map(([state, q, t, i, g]) => (
						<div key={state} className="kw-row" role="row" data-cursor={state === "cursor" ? "" : undefined} data-selected={state === "selected" ? "" : undefined} data-demo-hover={state === "hover" ? "" : undefined}>
							<div className="kw-check" role="cell">
								<Checkbox.Root className="checkbox" defaultChecked={state === "selected"} aria-label={`Select ${q}`}>
									<Checkbox.Indicator>
										<Icon name="check" />
									</Checkbox.Indicator>
								</Checkbox.Root>
							</div>
							<div className="kw-question" role="cell">
								<span className="kw-open">
									<span className="kw-question-text">{q}</span>
									<span className="kw-meta">
										{t} · {i}
									</span>
								</span>
							</div>
							<div className="kw-col-template" role="cell">
								{t}
							</div>
							<div className="kw-col-intent" role="cell">
								{i}
							</div>
							<div className="kw-col-gap tabular" role="cell">
								{g}
							</div>
							<div className="kw-col-actions" role="cell">
								<button className="icon-btn kw-action" type="button" aria-label="Approve">
									<Icon name="check" />
								</button>
								<button className="icon-btn kw-action" type="button" aria-label="Reject">
									<Icon name="cross" />
								</button>
							</div>
						</div>
					))}
				</div>
			</section>

			<section className="sg-section sg-three">
				<div>
					<h2 className="sg-title">Menu</h2>
					<div className="popup sg-static" role="presentation">
						<div className="popup-item" data-highlighted="">
							<span className="popup-item-text">
								Research
								<span className="popup-item-detail">Find new keyword candidates</span>
							</span>
						</div>
						<div className="popup-item">
							<span className="popup-item-text">
								Write
								<span className="popup-item-detail">Write the next post from the backlog</span>
							</span>
						</div>
						<div className="popup-separator" />
						<div className="popup-item">
							<span className="popup-item-text">Sign out</span>
						</div>
					</div>
					<Menu.Root>
						<Menu.Trigger className="btn btn-secondary sg-mt">
							Open live menu
							<Icon name="chevron-down" />
						</Menu.Trigger>
						<Menu.Portal>
							<Menu.Positioner className="positioner" sideOffset={6} align="start">
								<Menu.Popup className="popup">
									<Menu.Item className="popup-item">Research</Menu.Item>
									<Menu.Item className="popup-item">Write</Menu.Item>
								</Menu.Popup>
							</Menu.Positioner>
						</Menu.Portal>
					</Menu.Root>
				</div>
				<div>
					<h2 className="sg-title">Toast</h2>
					<div className="toast sg-static-toast">
						<span className="toast-title">Approved “Will my followers know the DM…”</span>
						<button className="toast-action" type="button">
							Undo <kbd className="kbd">U</kbd>
						</button>
					</div>
					<button className="btn btn-secondary sg-mt" type="button" onClick={() => notify("Approved “What is an AI twin?”", { undo: () => notify("Undone") })}>
						Show live toast
					</button>
				</div>
				<div>
					<h2 className="sg-title">Empty state</h2>
					<div className="empty sg-empty">
						<p className="empty-line">
							<strong>Nothing to review.</strong> New keywords arrive after each research run.
						</p>
						<button className="btn btn-primary" type="button">
							Run research
						</button>
					</div>
				</div>
			</section>
		</main>
	);
}
