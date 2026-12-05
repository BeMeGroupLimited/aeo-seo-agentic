/**
 * Keywords: the weekly approval. One job: decide on each candidate quickly.
 *
 * The inbox layout: a list column of glyph rows (ranked; a segmented control switches To
 * review, Backlog and Rejected) beside a details pane that always shows the keyword under
 * the cursor (the first one until you move), so J and K move and the details follow.
 * Decisions apply at once (optimistic, no row animation) with an undo toast. Phones get
 * the list alone, with details in a bottom sheet.
 *
 * Keyboard: j/k (arrows) move, Enter details, a approve, r reject, e edit, x select,
 * u undo, Esc close or clear, ? shortcuts.
 */
import type { Keyword, KeywordStatus, Site } from "@aeo/contracts";
import { Search01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { BottomSheet } from "@/components/motion/bottom-sheet";
import { Button } from "@/components/ui/button";
import { Page } from "@/components/ui/page";
import { SplitPlaceholder, SplitView } from "@/components/ui/split";
import { Segmented } from "@/components/ui/segmented";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/ui/states";
import { notify } from "@/components/ui/toast";
import { api, ApiRequestError } from "@/lib/api";
import { plural } from "@/lib/format";
import { keys, moveKeyword, useCurrentSite, useKeywords } from "@/lib/queries";
import { useDocumentTitle } from "@/lib/title";
import { DESKTOP, useMedia } from "@/lib/use-media";
import { Check } from "./keywords/Check.tsx";
import { KeywordDetail } from "./keywords/KeywordDetail.tsx";
import { KeywordRow } from "./keywords/KeywordRow.tsx";
import { ShortcutsDialog } from "./keywords/Shortcuts.tsx";

const TABS = [
	{ id: "review", status: "new", label: "To review" },
	{ id: "backlog", status: "approved", label: "Backlog" },
	{ id: "rejected", status: "rejected", label: "Rejected" },
] as const satisfies readonly { id: string; status: KeywordStatus; label: string }[];
export type KeywordTab = (typeof TABS)[number]["id"];

type Undo = { label: string; run: () => Promise<void> };

const STATUS_PLACE: Record<KeywordStatus, string> = { new: "To review", approved: "the backlog", rejected: "Rejected", used: "the writer's queue" };

export function Keywords() {
	const { site, isPending, error } = useCurrentSite();
	useDocumentTitle("Keywords", site?.profile.name);
	if (isPending) return <Page title="Keywords" busy>{null}</Page>;
	if (!site)
		return (
			<Page title="Keywords">
				{error ? <ErrorState what="this site" /> : <EmptyState title="This site doesn't exist">Choose another site from the switcher.</EmptyState>}
			</Page>
		);
	return <KeywordsScreen key={site.id} site={site} />;
}

function KeywordsScreen({ site }: { site: Site }) {
	const qc = useQueryClient();
	const navigate = useNavigate();
	const search = useSearch({ strict: false }) as { tab?: string };
	const tab: KeywordTab = search.tab === "backlog" || search.tab === "rejected" ? search.tab : "review";
	const tabDef = TABS.find((t) => t.id === tab)!;
	const status = tabDef.status;
	const list = useKeywords(site.id, status);
	const countsSource = useKeywords(site.id, "new");
	const counts = list.data?.counts ?? countsSource.data?.counts;
	const rows = list.data?.keywords ?? [];
	const desktop = useMedia(DESKTOP);
	const touch = useMedia("(pointer: coarse)");
	// Touch screens have no hover to reveal the boxes, so selection is a mode, as in Mail on iPhone.
	const [selectMode, setSelectMode] = useState(false);

	const [cursor, setCursor] = useState<string | null>(null);
	const [selected, setSelected] = useState<Set<string>>(new Set());
	const [editing, setEditing] = useState<string | null>(null);
	const [panelId, setPanelId] = useState<string | null>(null);
	const [shortcutsOpen, setShortcutsOpen] = useState(false);
	const undoStack = useRef<Undo[]>([]);
	const rowRefs = useRef(new Map<string, HTMLButtonElement>());

	const panelKeyword = rows.find((k) => k.id === panelId) ?? null;

	const setTab = (id: KeywordTab) => void navigate({ to: "/sites/$slug/keywords", params: { slug: site.slug }, search: id === "review" ? {} : { tab: id }, replace: true });

	// Each tab starts fresh.
	useEffect(() => {
		setCursor(null);
		setSelected(new Set());
		setEditing(null);
		setPanelId(null);
		setSelectMode(false);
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
				const now = (["approved", "rejected", "new"] as const)
					.map((s) => qc.getQueryData<{ keywords: Keyword[] }>(keys.keywords(site.id, s))?.keywords.find((x) => x.id === k.id))
					.find(Boolean);
				if (now) moveKeyword(qc, site.id, now, k.status);
			}
			try {
				await Promise.all(items.map((k) => (k.status === "new" ? api.reopen(site.id, k.id) : k.status === "approved" ? api.approve(site.id, k.id) : api.reject(site.id, k.id))));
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
			// The cursor moves to the row that takes the first changed row's place.
			const ids = new Set(changing.map((k) => k.id));
			const firstIndex = rows.findIndex((k) => ids.has(k.id));
			const remaining = rows.filter((k) => !ids.has(k.id));
			const nextCursor = cursor && !ids.has(cursor) ? cursor : (remaining[Math.min(firstIndex, remaining.length - 1)]?.id ?? null);

			for (const k of changing) moveKeyword(qc, site.id, k, to);
			setSelected(new Set());
			if (panelId && ids.has(panelId)) setPanelId(nextCursor);
			if (cursor || panelId) focusRow(nextCursor);

			const verb = to === "approved" ? "Approved" : "Rejected";
			const first = changing[0]!;
			const label = changing.length === 1 ? `${verb} “${clip(first.question)}”` : `${verb} ${changing.length} keywords`;
			pushUndo({
				label: changing.length === 1 ? `“${clip(first.question)}” is back in ${STATUS_PLACE[first.status]}` : `${changing.length} keywords are back where they were`,
				run: () => restore(changing),
			});
			notify(label, { undo: () => void undo() });

			try {
				if (changing.length === 1) await (to === "approved" ? api.approve(site.id, first.id) : api.reject(site.id, first.id));
				else {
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
			if (q.length < 5 || q.length > 300) return "Write the question in 5 to 300 characters.";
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
				if (err instanceof ApiRequestError && err.status === 409) return "Another keyword already asks this question. Reword it.";
				return "Couldn't save. Check your connection and try again.";
			}
		},
		[qc, site.id, focusRow, undo],
	);

	const [researching, setResearching] = useState(false);
	const runResearch = async () => {
		setResearching(true);
		try {
			await api.runJob(site.id, "research");
			notify("Research started. New keywords land here when it finishes.");
			void qc.invalidateQueries({ queryKey: keys.runs(site.id) });
		} catch (err) {
			notify(err instanceof ApiRequestError && err.code === "budget_exceeded" ? "This month's budget is used up, so research can't run." : "Couldn't start research. Try again.");
		} finally {
			setResearching(false);
		}
	};

	// --- keyboard

	const cursorIndex = rows.findIndex((k) => k.id === cursor);
	const current = cursorIndex >= 0 ? rows[cursorIndex]! : null;

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.metaKey || e.ctrlKey || e.altKey) return;
			const t = e.target as HTMLElement | null;
			if (t && (t.closest("input, textarea, select, [contenteditable='true']") || t.closest("[role='dialog']") || t.closest("[role='menu']") || t.closest("[role='tablist']"))) return;
			const move = (delta: number) => {
				if (rows.length === 0) return;
				const i = cursorIndex < 0 ? (delta > 0 ? 0 : rows.length - 1) : Math.min(rows.length - 1, Math.max(0, cursorIndex + delta));
				focusRow(rows[i]!.id);
				if (panelId) setPanelId(rows[i]!.id);
			};
			const targets = () => (selected.size > 0 ? rows.filter((k) => selected.has(k.id)) : current ? [current] : []);
			switch (e.key) {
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
					if (current)
						setSelected((s) => {
							const n = new Set(s);
							if (n.has(current.id)) n.delete(current.id);
							else n.add(current.id);
							return n;
						});
					break;
				case "u":
					void undo();
					break;
				case "Enter":
					if (current && t?.closest("[data-kw-open]")) {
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
	const showChecks = selecting || selectMode;
	const allSelected = selecting && rows.every((k) => selected.has(k.id));
	const toggle = (id: string, on: boolean) =>
		setSelected((s) => {
			const n = new Set(s);
			if (on) n.add(id);
			else n.delete(id);
			return n;
		});

	const closePanel = () => {
		const id = panelId;
		setPanelId(null);
		focusRow(id);
	};
	// Desktop: the details pane always shows a keyword: the one opened, else the cursor's, else the first.
	const shown = desktop ? (rows.find((k) => k.id === (panelId ?? cursor)) ?? rows[0] ?? null) : panelKeyword;
	const detailFor = (k: Keyword, closable: boolean) => (
		<KeywordDetail
			site={site}
			k={k}
			onClose={closable ? closePanel : undefined}
			onApprove={() => void decide([k], "approved")}
			onReject={() => void decide([k], "rejected")}
			onEdit={() => {
				setEditing(k.id);
				setPanelId(null);
			}}
		/>
	);

	const listColumn = (
		<>
			<div className="sticky top-[var(--toolbar-h)] z-20 border-b border-border bg-background/95 px-5 pb-2 pt-3 backdrop-blur-md">
				<Segmented<KeywordTab>
					label="Keyword status"
					value={tab}
					onChange={setTab}
					segments={TABS.map((t) => ({ value: t.id, label: t.label, count: counts ? counts[t.status] : undefined }))}
				/>
				<div className="mt-2 flex min-h-8 items-center gap-2">
					{rows.length > 0 && (!touch || showChecks) ? (
						<Check checked={allSelected} indeterminate={selecting && !allSelected} onChange={(on) => setSelected(on ? new Set(rows.map((k) => k.id)) : new Set())} label="Select all" className="-ms-1.5" />
					) : null}
					{selecting ? (
						<div role="region" aria-label="Selected keywords" className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
							<span className="tabular pe-1 text-callout font-medium text-foreground">{selected.size} selected</span>
							<span className="ms-auto flex items-center gap-1.5">
								{status !== "approved" ? (
									<Button size="sm" variant="primary" icon={Tick02Icon} onClick={() => void decide(rows.filter((k) => selected.has(k.id)), "approved")}>
										{`Approve ${selected.size}`}
									</Button>
								) : null}
								{status !== "rejected" ? (
									<Button size="sm" onClick={() => void decide(rows.filter((k) => selected.has(k.id)), "rejected")}>
										{`Reject ${selected.size}`}
									</Button>
								) : null}
								<Button size="sm" variant="plain" onClick={() => setSelected(new Set())}>
									Clear
								</Button>
							</span>
						</div>
					) : rows.length > 0 ? (
						<span className="text-footnote text-muted-foreground">{tab === "review" ? "Ranked by score" : tab === "backlog" ? "In the order the writer takes them" : "Most recent first"}</span>
					) : null}
					{touch && rows.length > 0 ? (
						<Button
							size="sm"
							variant="plain"
							className="ms-auto shrink-0"
							onClick={() => {
								if (showChecks) setSelected(new Set());
								setSelectMode(!showChecks);
							}}
						>
							{showChecks ? "Done" : "Select"}
						</Button>
					) : null}
				</div>
			</div>

			<div className="px-2 py-1.5">
				{list.isPending ? (
					<SkeletonRows count={7} label="Loading keywords" />
				) : list.error ? (
					<ErrorState what="keywords" onRetry={() => void list.refetch()} retrying={list.isFetching} />
				) : rows.length === 0 ? (
					<EmptyTab tab={tab} onResearch={runResearch} researching={researching} />
				) : (
					<div role="table" aria-label={tabDef.label} aria-rowcount={rows.length} className="flex flex-col gap-px">
						{rows.map((k) => (
							<KeywordRow
								key={k.id}
								k={k}
								status={status}
								isCursor={cursor === k.id}
								isOpen={shown?.id === k.id}
								isSelected={selected.has(k.id)}
								selecting={showChecks}
								touch={touch}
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
								onApprove={() => void decide([k], "approved")}
								onReject={() => void decide([k], "rejected")}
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
		</>
	);

	return (
		<Page
			title="Keywords"
			flush
			actions={
				<Button size="sm" onClick={() => setShortcutsOpen(true)} className="pointer-coarse:hidden" aria-keyshortcuts="?">
					Shortcuts
				</Button>
			}
		>
			<SplitView
				listLabel={tabDef.label}
				detailLabel="Keyword"
				list={listColumn}
				detail={
					shown ? (
						<aside aria-label="Keyword details" className="max-w-[46rem] px-8 py-7">
							{detailFor(shown, false)}
						</aside>
					) : (
						<SplitPlaceholder>{list.isPending ? null : list.error ? "Keywords couldn't load." : "Nothing to show here yet."}</SplitPlaceholder>
					)
				}
			/>

			{!desktop ? (
				<BottomSheet open={Boolean(panelKeyword)} onOpenChange={(o) => !o && closePanel()} snapPoints={[0.92]} labels={{ label: "Keyword details" }}>
					<div className="pt-1">{panelKeyword ? detailFor(panelKeyword, true) : null}</div>
				</BottomSheet>
			) : null}

			<ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
		</Page>
	);
}

const clip = (s: string, n = 48) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

function EmptyTab({ tab, onResearch, researching }: { tab: KeywordTab; onResearch: () => void; researching: boolean }) {
	if (tab === "review")
		return (
			<EmptyState
				icon={Search01Icon}
				title="Nothing to review"
				action={
					<Button variant="primary" onClick={onResearch} busy={researching}>
						Run research
					</Button>
				}
			>
				New keywords arrive after each weekly research run, or when you run it now.
			</EmptyState>
		);
	if (tab === "backlog")
		return (
			<EmptyState icon={Search01Icon} title="The backlog is empty">
				Approve keywords in To review and they wait here until the writer takes them.
			</EmptyState>
		);
	return (
		<EmptyState icon={Search01Icon} title="No rejected keywords">
			Keywords you reject stay here, so research never suggests them again.
		</EmptyState>
	);
}
