/**
 * Keywords: the weekly approval. One job: decide on each candidate quickly.
 * Rows are calm; actions appear where the eye already is (hover, focus or the
 * keyboard cursor; always on touch). Approve and reject apply at once with an
 * undo toast and no row animation. Details open in a side panel.
 *
 * Keyboard: j/k move, a approve, r reject, e edit, u undo, x select,
 * Enter details, Esc close or clear, ? shortcuts.
 */
import { Checkbox } from "@base-ui/react/checkbox";
import { Dialog } from "@base-ui/react/dialog";
import type { Keyword, KeywordStatus, Site } from "@aeo/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useSearchParams } from "react-router";
import { Icon } from "../components/Icon.tsx";
import { notify } from "../components/Toaster.tsx";
import { api, ApiRequestError } from "../lib/api.ts";
import { INTENT_LABELS, plural, score100, TEMPLATE_LABELS } from "../lib/format.ts";
import { keys, moveKeyword, useCurrentSite, useKeywords } from "../lib/queries.ts";
import { useDocumentTitle } from "../lib/title.ts";
import { KeywordPanel } from "./KeywordPanel.tsx";

const TABS = [
	{ id: "review", status: "new", label: "To review" },
	{ id: "backlog", status: "approved", label: "Backlog" },
	{ id: "rejected", status: "rejected", label: "Rejected" },
] as const satisfies readonly { id: string; status: KeywordStatus; label: string }[];
type TabId = (typeof TABS)[number]["id"];

type Undo = { label: string; run: () => Promise<void> };

const STATUS_PLACE: Record<KeywordStatus, string> = { new: "To review", approved: "the backlog", rejected: "Rejected", used: "the writer's queue" };

export function Keywords() {
	const { site, isPending, error } = useCurrentSite();
	useDocumentTitle("Keywords", site?.profile.name);
	if (isPending) return <div className="page" aria-busy="true" />;
	if (!site) return <SiteMissing error={error} />;
	return <KeywordsScreen key={site.id} site={site} />;
}

function SiteMissing({ error }: { error: Error | null }) {
	return (
		<div className="page">
			<div className="empty">
				<p className="empty-line">{error ? "Couldn't load this site. Check that the engine is running, then reload." : "This site doesn't exist."}</p>
			</div>
		</div>
	);
}

function KeywordsScreen({ site }: { site: Site }) {
	const qc = useQueryClient();
	const [params, setParams] = useSearchParams();
	const tab: TabId = (TABS.find((t) => t.id === params.get("tab"))?.id ?? "review") as TabId;
	const status = TABS.find((t) => t.id === tab)!.status;
	const list = useKeywords(site.id, status);
	const countsSource = useKeywords(site.id, "new");
	const counts = list.data?.counts ?? countsSource.data?.counts;
	const rows = list.data?.keywords ?? [];

	const [cursor, setCursor] = useState<string | null>(null);
	const [selected, setSelected] = useState<Set<string>>(new Set());
	const [editing, setEditing] = useState<string | null>(null);
	const [panelId, setPanelId] = useState<string | null>(null);
	const [shortcutsOpen, setShortcutsOpen] = useState(false);
	const undoStack = useRef<Undo[]>([]);
	const rowRefs = useRef(new Map<string, HTMLButtonElement>());
	const tableRef = useRef<HTMLDivElement>(null);

	const panelKeyword = rows.find((k) => k.id === panelId) ?? null;

	// Reset per tab.
	useEffect(() => {
		setCursor(null);
		setSelected(new Set());
		setEditing(null);
		setPanelId(null);
	}, [tab]);

	const focusRow = useCallback((id: string | null) => {
		setCursor(id);
		if (id) requestAnimationFrame(() => rowRefs.current.get(id)?.focus({ preventScroll: false }));
	}, []);

	// --- actions

	const pushUndo = (u: Undo) => {
		undoStack.current.push(u);
		if (undoStack.current.length > 20) undoStack.current.shift();
	};

	const undo = useCallback(async () => {
		const u = undoStack.current.pop();
		if (!u) return;
		await u.run();
		notify(u.label);
	}, []);

	/** Put keywords back to the status they had. */
	const restore = useCallback(
		async (items: Keyword[]) => {
			for (const k of items) {
				const now = qc.getQueryData<{ keywords: Keyword[] }>(keys.keywords(site.id, "approved"))?.keywords.find((x) => x.id === k.id)
					?? qc.getQueryData<{ keywords: Keyword[] }>(keys.keywords(site.id, "rejected"))?.keywords.find((x) => x.id === k.id)
					?? qc.getQueryData<{ keywords: Keyword[] }>(keys.keywords(site.id, "new"))?.keywords.find((x) => x.id === k.id);
				if (now) moveKeyword(qc, site.id, now, k.status);
			}
			try {
				await Promise.all(
					items.map((k) => (k.status === "new" ? api.reopen(site.id, k.id) : k.status === "approved" ? api.approve(site.id, k.id) : api.reject(site.id, k.id))),
				);
			} catch {
				notify("Couldn't undo. Reload and check the keyword.");
			}
			void qc.invalidateQueries({ queryKey: keys.keywordsAll(site.id) });
		},
		[qc, site.id],
	);

	const decide = useCallback(
		async (items: Keyword[], to: "approved" | "rejected") => {
			const changing = items.filter((k) => k.status !== to && k.status !== "used");
			if (changing.length === 0) return;
			// Move the cursor to the row that takes the first changed row's place.
			const ids = new Set(changing.map((k) => k.id));
			const firstIndex = rows.findIndex((k) => ids.has(k.id));
			const remaining = rows.filter((k) => !ids.has(k.id));
			const nextCursor = cursor && !ids.has(cursor) ? cursor : (remaining[Math.min(firstIndex, remaining.length - 1)]?.id ?? null);

			for (const k of changing) moveKeyword(qc, site.id, k, to);
			setSelected(new Set());
			if (panelId && ids.has(panelId)) setPanelId(nextCursor);
			if (cursor || panelId) focusRow(nextCursor);

			const verb = to === "approved" ? "Approved" : "Rejected";
			const label = changing.length === 1 ? `${verb} “${clip(changing[0]!.question)}”` : `${verb} ${changing.length} keywords`;
			pushUndo({ label: changing.length === 1 ? `“${clip(changing[0]!.question)}” is back in ${STATUS_PLACE[changing[0]!.status]}` : `${changing.length} keywords are back where they were`, run: () => restore(changing) });
			notify(label, { undo: () => void undo() });

			try {
				if (changing.length === 1) {
					const k = changing[0]!;
					await (to === "approved" ? api.approve(site.id, k.id) : api.reject(site.id, k.id));
				} else {
					const res = await api.bulk(site.id, to === "approved" ? "approve" : "reject", changing.map((k) => k.id));
					if (res.failed.length) notify(`${res.failed.length} ${plural(res.failed.length, "keyword was", "keywords were")} already taken by the writer and stayed as they were.`);
				}
			} catch (err) {
				notify(err instanceof ApiRequestError && err.status === 409 ? "The writer already took this keyword, so it can't change." : "Couldn't save that. Check your connection and try again.");
			} finally {
				void qc.invalidateQueries({ queryKey: keys.keywordsAll(site.id) });
			}
		},
		[rows, cursor, panelId, qc, site.id, focusRow, restore, undo],
	);

	const saveQuestion = useCallback(
		async (k: Keyword, question: string): Promise<string | null> => {
			const q = question.trim();
			if (q === k.question) {
				setEditing(null);
				return null;
			}
			if (q.length < 5 || q.length > 300) return "Questions need 5 to 300 characters.";
			try {
				const res = await api.editKeyword(site.id, k.id, { question: q });
				qc.setQueryData<{ keywords: Keyword[] } & Record<string, unknown>>(keys.keywords(site.id, k.status), (d) =>
					d ? { ...d, keywords: d.keywords.map((x) => (x.id === k.id ? res.keyword : x)) } : d,
				);
				setEditing(null);
				focusRow(k.id);
				pushUndo({
					label: "Question restored",
					run: async () => {
						await api.editKeyword(site.id, k.id, { question: k.question });
						await qc.invalidateQueries({ queryKey: keys.keywordsAll(site.id) });
					},
				});
				notify("Question updated", { undo: () => void undo() });
				return null;
			} catch (err) {
				if (err instanceof ApiRequestError && err.status === 409) return "Another keyword already asks this question.";
				return "Couldn't save. Check your connection and try again.";
			}
		},
		[qc, site.id, focusRow, undo],
	);

	const runResearch = async () => {
		try {
			await api.runJob(site.id, "research");
			notify("Research started. New keywords land here when it finishes.");
			void qc.invalidateQueries({ queryKey: keys.runs(site.id) });
		} catch (err) {
			notify(err instanceof ApiRequestError && err.code === "budget_exceeded" ? "This month's budget is used up, so research can't run." : "Couldn't start research. Try again.");
		}
	};

	// --- keyboard

	const cursorIndex = rows.findIndex((k) => k.id === cursor);
	const current = cursorIndex >= 0 ? rows[cursorIndex]! : null;

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.metaKey || e.ctrlKey || e.altKey) return;
			const t = e.target as HTMLElement | null;
			if (t && (t.closest("input, textarea, select, [contenteditable='true']") || t.closest("[role='dialog']") || t.closest("[role='menu']"))) return;
			const key = e.key;
			const move = (delta: number) => {
				if (rows.length === 0) return;
				const i = cursorIndex < 0 ? (delta > 0 ? 0 : rows.length - 1) : Math.min(rows.length - 1, Math.max(0, cursorIndex + delta));
				focusRow(rows[i]!.id);
				if (panelId) setPanelId(rows[i]!.id);
			};
			const targets = () => (selected.size > 0 ? rows.filter((k) => selected.has(k.id)) : current ? [current] : []);
			switch (key) {
				case "j":
				case "ArrowDown":
					e.preventDefault();
					move(1);
					break;
				case "k":
				case "ArrowUp":
					e.preventDefault();
					move(-1);
					break;
				case "a":
					if (status !== "approved") void decide(targets(), "approved");
					break;
				case "r":
					if (status !== "rejected") void decide(targets(), "rejected");
					break;
				case "e":
					if (current) {
						e.preventDefault();
						setEditing(current.id);
					}
					break;
				case "x":
					if (current) {
						setSelected((s) => {
							const n = new Set(s);
							if (n.has(current.id)) n.delete(current.id);
							else n.add(current.id);
							return n;
						});
					}
					break;
				case "u":
					void undo();
					break;
				case "Enter":
					if (current && t?.closest(".kw-open")) {
						e.preventDefault();
						setPanelId(current.id);
					}
					break;
				case "Escape":
					if (panelId) {
						setPanelId(null);
						focusRow(cursor);
					} else if (selected.size) setSelected(new Set());
					break;
				case "?":
					setShortcutsOpen(true);
					break;
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [rows, cursorIndex, current, cursor, selected, status, panelId, decide, focusRow, undo]);

	const selecting = selected.size > 0;
	const allSelected = selecting && rows.every((k) => selected.has(k.id));
	const toggle = (id: string, on: boolean) =>
		setSelected((s) => {
			const n = new Set(s);
			if (on) n.add(id);
			else n.delete(id);
			return n;
		});

	const tabCounts: Record<TabId, number | undefined> = { review: counts?.new, backlog: counts?.approved, rejected: counts?.rejected };

	return (
		<div className="page kw-page" data-panel-open={panelKeyword ? "" : undefined}>
			<header className="page-header kw-header">
				<h1 className="page-title">Keywords</h1>
				<div className="page-actions">
					<button className="icon-btn kw-shortcuts-btn" data-size="regular" type="button" aria-label="Keyboard shortcuts" onClick={() => setShortcutsOpen(true)}>
						<span className="kbd-glyph" aria-hidden="true">
							?
						</span>
					</button>
				</div>
			</header>

			<div className="tabs" role="tablist" aria-label="Keyword status">
				{TABS.map((t) => (
					<button
						key={t.id}
						type="button"
						role="tab"
						id={`tab-${t.id}`}
						aria-selected={tab === t.id}
						aria-controls="kw-panel"
						tabIndex={tab === t.id ? 0 : -1}
						className="tab"
						onClick={() => setParams(t.id === "review" ? {} : { tab: t.id }, { replace: true })}
						onKeyDown={(e) => tabArrows(e, tab, (id) => setParams(id === "review" ? {} : { tab: id }, { replace: true }))}
					>
						{t.label}
						{tabCounts[t.id] !== undefined ? <span className="tab-count">{tabCounts[t.id]}</span> : null}
					</button>
				))}
			</div>

			<div id="kw-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} ref={tableRef}>
				{list.isPending ? (
					<SkeletonRows />
				) : list.error ? (
					<div className="empty">
						<p className="empty-line">Couldn't load keywords. Check that the engine is running.</p>
						<button className="btn btn-secondary" type="button" onClick={() => list.refetch()}>
							Try again
						</button>
					</div>
				) : rows.length === 0 ? (
					<EmptyTab tab={tab} onResearch={runResearch} />
				) : (
					<div className="kw-table" role="table" aria-label={TABS.find((t) => t.id === tab)!.label} data-selecting={selecting ? "" : undefined}>
						<div className="kw-row kw-head" role="row">
							<div className="kw-check" role="columnheader">
								<Checkbox.Root
									className="checkbox"
									checked={allSelected}
									indeterminate={selecting && !allSelected}
									onCheckedChange={(on) => setSelected(on ? new Set(rows.map((k) => k.id)) : new Set())}
									aria-label="Select all"
								>
									<Checkbox.Indicator>
										<Icon name="check" />
									</Checkbox.Indicator>
								</Checkbox.Root>
							</div>
							<div role="columnheader">Question</div>
							<div role="columnheader" className="kw-col-template">
								Template
							</div>
							<div role="columnheader" className="kw-col-intent">
								Intent
							</div>
							<div role="columnheader" className="kw-col-gap">
								AI gap
							</div>
							<div role="columnheader" className="kw-col-actions">
								<span className="visually-hidden">Actions</span>
							</div>
						</div>
						{rows.map((k) => (
							<KeywordRow
								key={k.id}
								k={k}
								status={status}
								isCursor={cursor === k.id}
								isOpen={panelId === k.id}
								isSelected={selected.has(k.id)}
								isEditing={editing === k.id}
								buttonRef={(el) => {
									if (el) rowRefs.current.set(k.id, el);
									else rowRefs.current.delete(k.id);
								}}
								onFocus={() => setCursor(k.id)}
								onOpen={() => {
									setCursor(k.id);
									setPanelId(k.id);
								}}
								onToggle={(on) => toggle(k.id, on)}
								onApprove={() => decide([k], "approved")}
								onReject={() => decide([k], "rejected")}
								onSave={(q) => saveQuestion(k, q)}
								onCancelEdit={() => {
									setEditing(null);
									focusRow(k.id);
								}}
							/>
						))}
					</div>
				)}
			</div>

			{selecting ? (
				<BulkBar
					count={selected.size}
					status={status}
					onApprove={() => decide(rows.filter((k) => selected.has(k.id)), "approved")}
					onReject={() => decide(rows.filter((k) => selected.has(k.id)), "rejected")}
					onClear={() => setSelected(new Set())}
				/>
			) : null}

			{panelKeyword ? (
				<KeywordPanel
					site={site}
					k={panelKeyword}
					onClose={() => {
						setPanelId(null);
						focusRow(panelKeyword.id);
					}}
					onApprove={() => decide([panelKeyword], "approved")}
					onReject={() => decide([panelKeyword], "rejected")}
					onEdit={() => {
						setEditing(panelKeyword.id);
						setPanelId(null);
					}}
				/>
			) : null}

			<ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
		</div>
	);
}

function tabArrows(e: ReactKeyboardEvent, tab: TabId, go: (id: TabId) => void) {
	if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
	e.preventDefault();
	const i = TABS.findIndex((t) => t.id === tab);
	const next = TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length]!;
	go(next.id);
	requestAnimationFrame(() => document.getElementById(`tab-${next.id}`)?.focus());
}

const clip = (s: string, n = 48) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

interface RowProps {
	k: Keyword;
	status: KeywordStatus;
	isCursor: boolean;
	isOpen: boolean;
	isSelected: boolean;
	isEditing: boolean;
	buttonRef: (el: HTMLButtonElement | null) => void;
	onFocus: () => void;
	onOpen: () => void;
	onToggle: (on: boolean) => void;
	onApprove: () => void;
	onReject: () => void;
	onSave: (question: string) => Promise<string | null>;
	onCancelEdit: () => void;
}

function KeywordRow(p: RowProps) {
	const { k } = p;
	const gap = score100(k.aiGap);
	const meta = [k.template ? TEMPLATE_LABELS[k.template] : null, k.intent ? INTENT_LABELS[k.intent] : null].filter(Boolean).join(" · ");
	return (
		<div
			className="kw-row"
			role="row"
			data-cursor={p.isCursor ? "" : undefined}
			data-open={p.isOpen ? "" : undefined}
			data-selected={p.isSelected ? "" : undefined}
		>
			<div className="kw-check" role="cell">
				<Checkbox.Root className="checkbox" checked={p.isSelected} onCheckedChange={(on) => p.onToggle(on)} aria-label={`Select “${k.question}”`}>
					<Checkbox.Indicator>
						<Icon name="check" />
					</Checkbox.Indicator>
				</Checkbox.Root>
			</div>
			<div className="kw-question" role="cell">
				{p.isEditing ? (
					<QuestionEditor initial={k.question} onSave={p.onSave} onCancel={p.onCancelEdit} />
				) : (
					<button ref={p.buttonRef} className="kw-open" type="button" onFocus={p.onFocus} onClick={p.onOpen} aria-haspopup="dialog">
						<span className="kw-question-text">{k.question}</span>
						{meta ? <span className="kw-meta">{meta}</span> : null}
					</button>
				)}
			</div>
			<div className="kw-col-template" role="cell">
				{k.template ? TEMPLATE_LABELS[k.template] : <Missing />}
			</div>
			<div className="kw-col-intent" role="cell">
				{k.intent ? INTENT_LABELS[k.intent] : <Missing />}
			</div>
			<div className="kw-col-gap tabular" role="cell">
				{gap === null ? (
					<Missing />
				) : (
					<span className="gap">
						<span className="gap-track" aria-hidden="true">
							<span className="gap-fill" style={{ transform: `scaleX(${Math.max(0, Math.min(1, gap / 100))})` }} />
						</span>
						<span>{gap}</span>
					</span>
				)}
			</div>
			<div className="kw-col-actions" role="cell">
				{p.status !== "approved" ? (
					<button className="icon-btn kw-action" data-kind="approve" type="button" onClick={p.onApprove} aria-label={`Approve “${k.question}”`} title="Approve (A)">
						<Icon name="check" />
					</button>
				) : null}
				{p.status !== "rejected" ? (
					<button className="icon-btn kw-action" data-kind="reject" type="button" onClick={p.onReject} aria-label={`Reject “${k.question}”`} title="Reject (R)">
						<Icon name="cross" />
					</button>
				) : null}
			</div>
		</div>
	);
}

function Missing() {
	return (
		<span className="kw-missing" aria-label="Not set">
			–
		</span>
	);
}

function QuestionEditor({ initial, onSave, onCancel }: { initial: string; onSave: (q: string) => Promise<string | null>; onCancel: () => void }) {
	const [value, setValue] = useState(initial);
	const [error, setError] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);
	const ref = useRef<HTMLInputElement>(null);
	useEffect(() => {
		ref.current?.focus();
		ref.current?.select();
	}, []);
	const save = async () => {
		if (saving) return;
		setSaving(true);
		const err = await onSave(value);
		setSaving(false);
		if (err) setError(err);
	};
	return (
		<div className="kw-editor">
			<input
				ref={ref}
				className="input kw-edit-input"
				value={value}
				aria-label="Question"
				aria-invalid={error ? true : undefined}
				aria-describedby={error ? "kw-edit-error" : undefined}
				onChange={(e) => {
					setValue(e.target.value);
					setError(null);
				}}
				onKeyDown={(e) => {
					if (e.key === "Enter") {
						e.preventDefault();
						void save();
					} else if (e.key === "Escape") {
						e.preventDefault();
						e.stopPropagation();
						onCancel();
					}
				}}
				onBlur={() => {
					if (value.trim() === initial) onCancel();
					else void save();
				}}
			/>
			{error ? (
				<p className="field-error" id="kw-edit-error">
					{error}
				</p>
			) : null}
		</div>
	);
}

function SkeletonRows() {
	return (
		<div className="kw-table" aria-busy="true" aria-label="Loading keywords">
			{Array.from({ length: 6 }, (_, i) => (
				<div key={i} className="kw-row kw-skeleton" aria-hidden="true">
					<div className="kw-check" />
					<div>
						<span className="skeleton" style={{ width: `${[62, 48, 70, 55, 40, 66][i]}%` }} />
					</div>
					<div className="kw-col-template">
						<span className="skeleton" style={{ width: "4rem" }} />
					</div>
					<div className="kw-col-intent">
						<span className="skeleton" style={{ width: "5.5rem" }} />
					</div>
					<div className="kw-col-gap">
						<span className="skeleton" style={{ width: "1.5rem", marginLeft: "auto" }} />
					</div>
					<div className="kw-col-actions" />
				</div>
			))}
		</div>
	);
}

function EmptyTab({ tab, onResearch }: { tab: TabId; onResearch: () => void }) {
	if (tab === "review")
		return (
			<div className="empty">
				<p className="empty-line">
					<strong>Nothing to review.</strong> New keywords arrive after each research run.
				</p>
				<button className="btn btn-primary" type="button" onClick={onResearch}>
					Run research
				</button>
			</div>
		);
	return (
		<div className="empty">
			<p className="empty-line">{tab === "backlog" ? "No approved keywords waiting for the writer." : "No rejected keywords."}</p>
		</div>
	);
}

function BulkBar(p: { count: number; status: KeywordStatus; onApprove: () => void; onReject: () => void; onClear: () => void }) {
	return (
		<div className="bulkbar" role="region" aria-label="Selected keywords">
			<span className="bulkbar-count tabular">{p.count} selected</span>
			{p.status !== "approved" ? (
				<button className="bulkbar-btn bulkbar-primary" type="button" onClick={p.onApprove}>
					Approve {p.count}
				</button>
			) : null}
			{p.status !== "rejected" ? (
				<button className="bulkbar-btn" type="button" onClick={p.onReject}>
					Reject {p.count}
				</button>
			) : null}
			<button className="bulkbar-btn" type="button" onClick={p.onClear}>
				Clear
			</button>
		</div>
	);
}

const SHORTCUTS: [string[], string][] = [
	[["J", "K"], "Next and previous keyword"],
	[["Enter"], "Open details"],
	[["A"], "Approve"],
	[["R"], "Reject"],
	[["E"], "Edit question"],
	[["X"], "Select"],
	[["U"], "Undo"],
	[["Esc"], "Close details or clear selection"],
];

function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
	return (
		<Dialog.Root open={open} onOpenChange={onOpenChange}>
			<Dialog.Portal>
				<Dialog.Backdrop className="backdrop" />
				<Dialog.Popup className="dialog">
					<div className="dialog-head">
						<Dialog.Title className="dialog-title">Keyboard shortcuts</Dialog.Title>
						<Dialog.Close className="icon-btn" aria-label="Close">
							<Icon name="cross" />
						</Dialog.Close>
					</div>
					<dl className="shortcuts">
						{SHORTCUTS.map(([ks, what]) => (
							<div key={what} className="shortcut">
								<dt>{what}</dt>
								<dd>
									{ks.map((key) => (
										<kbd key={key} className="kbd">
											{key}
										</kbd>
									))}
								</dd>
							</div>
						))}
					</dl>
				</Dialog.Popup>
			</Dialog.Portal>
		</Dialog.Root>
	);
}
