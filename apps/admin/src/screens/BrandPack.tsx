/**
 * The brand pack: what the engine drafted from the website and the code, for an operator
 * to correct and approve. Approving turns it into human knowledge, the highest trust.
 *
 * It reads like a document, not a form: the positioning is a paragraph you edit in place,
 * lists look like lists, tone words are tokens, Do and Don't sit side by side. A contents
 * list keeps the long page navigable on wide screens. Unsaved changes gather in one
 * floating bar; Approve is the one filled button while the pack is a draft.
 */
import { BrandPackContentSchema, type BrandPack as Pack, type BrandPackApproveResponse, type BrandPackContent, type Site, type SiteListResponse } from "@aeo/contracts";
import { Cancel01Icon, Link01Icon, StickyNote01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Group } from "@/components/ui/group";
import { Icon } from "@/components/ui/icon";
import { Page } from "@/components/ui/page";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { notify } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { ago, fullDate, plural } from "@/lib/format";
import { EXIT, SPRING_SMALL } from "@/lib/motion";
import { keys, useBrandPack, useCurrentSite } from "@/lib/queries";
import { useDocumentTitle } from "@/lib/title";
import { offerUndo } from "@/lib/undo";
import { cn } from "@/lib/utils";
import { actorWord } from "@/lib/words";
import { AddRow, enterAdds, focusLast, GrowingText, issuesToErrors, ListEditor, RemoveButton, SectionTitle, TokenEditor, type FieldErrors } from "./knowledge/editing.tsx";

export function BrandPack() {
	const { site, isPending, error } = useCurrentSite();
	useDocumentTitle("Brand pack", site?.profile.name);
	if (isPending) return <Page title="Brand pack" busy>{null}</Page>;
	if (!site)
		return (
			<Page title="Brand pack">
				{error ? <ErrorState what="this site" /> : <EmptyState title="This site doesn't exist">Pick another site from the switcher.</EmptyState>}
			</Page>
		);
	return <BrandPackScreen key={site.id} site={site} />;
}

const clean = (c: BrandPackContent): BrandPackContent => ({
	...c,
	positioning: c.positioning.trim(),
	audience: c.audience.map((s) => s.trim()).filter(Boolean),
	competitors: c.competitors.filter((x) => x.name.trim() || x.note.trim()).map((x) => ({ name: x.name.trim(), note: x.note.trim() })),
	voice: { tone: c.voice.tone.map((s) => s.trim()).filter(Boolean), do: c.voice.do.map((s) => s.trim()).filter(Boolean), dont: c.voice.dont.map((s) => s.trim()).filter(Boolean) },
	approvedClaims: c.approvedClaims.filter((x) => x.claim.trim()).map((x) => ({ ...x, claim: x.claim.trim() })),
	suggestedForbiddenClaims: c.suggestedForbiddenClaims.map((s) => s.trim()).filter(Boolean),
	suggestedForbiddenTopics: c.suggestedForbiddenTopics.map((s) => s.trim()).filter(Boolean),
});

const SECTIONS = [
	{ id: "bp-positioning", label: "Positioning" },
	{ id: "bp-audience", label: "Audience" },
	{ id: "bp-competitors", label: "Competitors" },
	{ id: "bp-voice", label: "Voice" },
	{ id: "bp-claims", label: "Claims" },
	{ id: "bp-rules", label: "Suggested rules" },
] as const;

function BrandPackScreen({ site }: { site: Site }) {
	const q = useBrandPack(site.id);
	const qc = useQueryClient();
	const pack = q.data?.brandPack ?? null;
	const [work, setWork] = useState<BrandPackContent | null>(null);
	const [errors, setErrors] = useState<FieldErrors>({});
	const [saving, setSaving] = useState(false);
	const [approving, setApproving] = useState(false);
	const [offered, setOffered] = useState<BrandPackApproveResponse["offered"] | null>(null);

	useEffect(() => {
		if (pack) setWork(structuredClone(pack.content));
	}, [pack]);

	const dirty = Boolean(pack && work && JSON.stringify(work) !== JSON.stringify(pack.content));

	useEffect(() => {
		if (!dirty) return;
		const warn = (e: BeforeUnloadEvent) => e.preventDefault();
		window.addEventListener("beforeunload", warn);
		return () => window.removeEventListener("beforeunload", warn);
	}, [dirty]);

	const save = async (): Promise<Pack | null> => {
		if (!work) return null;
		const content = clean(work);
		const parsed = BrandPackContentSchema.safeParse(content);
		const found = parsed.success ? {} : issuesToErrors(parsed.error.issues);
		setErrors(found);
		if (Object.keys(found).length) {
			notify("Fix the highlighted items, then save.");
			return null;
		}
		setSaving(true);
		try {
			const res = await api.saveBrandPack(site.id, content);
			qc.setQueryData(keys.brandPack(site.id), res);
			void qc.invalidateQueries({ queryKey: keys.knowledgeStatus(site.id) });
			if (res.brandPack) setWork(structuredClone(res.brandPack.content));
			return res.brandPack;
		} catch {
			notify("Couldn't save the brand pack. Check your connection and try again.");
			return null;
		} finally {
			setSaving(false);
		}
	};

	const saveAndSay = async () => {
		const wasApproved = pack?.status === "approved";
		const saved = await save();
		if (saved) notify(wasApproved ? "Saved. The pack is a draft again until you approve it." : "Brand pack saved");
	};

	// ⌘S saves, as in any document.
	const saveRef = useRef(saveAndSay);
	saveRef.current = saveAndSay;
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
				e.preventDefault();
				if (dirty) void saveRef.current();
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [dirty]);

	const approve = async () => {
		if (dirty && !(await save())) return;
		setApproving(true);
		try {
			const res = await api.approveBrandPack(site.id);
			qc.setQueryData(keys.brandPack(site.id), { brandPack: res.brandPack });
			void qc.invalidateQueries({ queryKey: keys.knowledge(site.id) });
			if (res.offered.forbiddenClaims.length + res.offered.forbiddenTopics.length) setOffered(res.offered);
			notify(`Brand pack approved. ${res.chunksWritten} ${plural(res.chunksWritten, "fact", "facts")} added to knowledge.`);
		} catch {
			notify("Couldn't approve the brand pack. Try again.");
		} finally {
			setApproving(false);
		}
	};

	const addToRules = async () => {
		if (!offered) return;
		const before = { forbiddenClaims: site.profile.forbiddenClaims, forbiddenTopics: site.profile.forbiddenTopics };
		const patch = {
			forbiddenClaims: [...before.forbiddenClaims, ...offered.forbiddenClaims.filter((x) => !before.forbiddenClaims.includes(x))],
			forbiddenTopics: [...before.forbiddenTopics, ...offered.forbiddenTopics.filter((x) => !before.forbiddenTopics.includes(x))],
		};
		const setSite = (s: Site) => qc.setQueryData<SiteListResponse>(keys.sites, (d) => (d ? { sites: d.sites.map((x) => (x.id === s.id ? s : x)) } : d));
		try {
			const res = await api.updateSite(site.id, patch);
			setSite(res.site);
			setOffered(null);
			offerUndo("Added to Settings, Rules", async () => {
				try {
					setSite((await api.updateSite(site.id, before)).site);
					notify("Rules are back as they were");
				} catch {
					notify("Couldn't undo. Check Settings, Rules.");
				}
			});
		} catch {
			notify("Couldn't add them to Rules. Try again.");
		}
	};

	const back = { label: "Knowledge", to: "/sites/$slug/knowledge", params: { slug: site.slug } } as const;
	const subtitle = pack ? (
		pack.status === "approved" && pack.approvedAt ? (
			<>
				<Status tone="success">Approved</Status>
				<span title={fullDate(pack.approvedAt)}>
					{ago(pack.approvedAt)}
					{pack.approvedBy ? ` by ${actorWord(pack.approvedBy)}` : ""}
				</span>
			</>
		) : (
			<>
				<Status tone="warning">Draft</Status>
				<span title={fullDate(pack.updatedAt)}>
					{pack.runId ? "Written by the engine" : "Edited"} {ago(pack.updatedAt)}
				</span>
			</>
		)
	) : null;
	const actions =
		pack?.status === "draft" ? (
			<Button variant="primary" size="md" onClick={approve} busy={approving} disabled={saving} icon={Tick02Icon}>
				{dirty ? "Save and approve" : "Approve"}
			</Button>
		) : null;

	if (q.isPending)
		return (
			<Page title="Brand pack" back={back} busy>
				<div className="space-y-6" aria-hidden="true">
					<div className="skeleton h-40 rounded-group" />
					<div className="skeleton h-56 rounded-group" />
				</div>
			</Page>
		);
	if (q.error)
		return (
			<Page title="Brand pack" back={back}>
				<Group>
					<ErrorState what="the brand pack" onRetry={() => q.refetch()} retrying={q.isFetching} />
				</Group>
			</Page>
		);
	if (!pack || !work)
		return (
			<Page title="Brand pack" back={back}>
				<Group>
					<NoPack site={site} />
				</Group>
			</Page>
		);

	const set = <K extends keyof BrandPackContent>(k: K, v: BrandPackContent[K]) => setWork({ ...work, [k]: v });
	const setVoice = (k: keyof BrandPackContent["voice"], v: string[]) => setWork({ ...work, voice: { ...work.voice, [k]: v } });
	const counts: Record<string, number | undefined> = {
		"bp-audience": work.audience.length,
		"bp-competitors": work.competitors.length,
		"bp-voice": work.voice.do.length + work.voice.dont.length,
		"bp-claims": work.approvedClaims.length,
		"bp-rules": work.suggestedForbiddenClaims.length + work.suggestedForbiddenTopics.length,
	};

	return (
		<Page title="Brand pack" back={back} subtitle={subtitle} actions={actions}>
			<div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_10rem]">
				<div className="min-w-0 space-y-8">
					<AnimatePresence initial={false}>{offered ? <Offer key="offer" offered={offered} onAdd={addToRules} onDismiss={() => setOffered(null)} /> : null}</AnimatePresence>

					<Group title={<SectionTitle id="bp-positioning">Positioning</SectionTitle>} footer="What the site is, in a paragraph. Writers start every post from this.">
						<div className="px-4 py-3">
							<label htmlFor="bp-positioning-text" className="sr-only">
								What the site is
							</label>
							<GrowingText
								id="bp-positioning-text"
								value={work.positioning}
								maxLength={2000}
								aria-invalid={errors.positioning ? true : undefined}
								placeholder="BeMe is…"
								onChange={(e) => set("positioning", e.target.value)}
								className="min-h-[4.5rem] text-[0.9375rem] leading-[1.6] tracking-[-0.008em]"
							/>
							<div className="mt-2 flex justify-between gap-3 text-caption text-muted-foreground">
								<span className="text-danger">{errors.positioning ?? ""}</span>
								<span className="tabular">{work.positioning.length.toLocaleString()} / 2,000</span>
							</div>
						</div>
					</Group>

					<Group title={<SectionTitle id="bp-audience" count={work.audience.length}>Audience</SectionTitle>}>
						<ListEditor label="Audience" items={work.audience} onChange={(v) => set("audience", v)} errors={errors} path="audience" addLabel="Add an audience" placeholder="Who reads and buys" />
					</Group>

					<Group title={<SectionTitle id="bp-competitors" count={work.competitors.length}>Competitors</SectionTitle>}>
						<Competitors items={work.competitors} onChange={(v) => set("competitors", v)} errors={errors} />
					</Group>

					<div className="space-y-3">
						<h2 className="px-0.5 text-headline text-foreground">
							<SectionTitle id="bp-voice">Voice</SectionTitle>
						</h2>
						<Group title={<span className="text-callout font-semibold text-muted-foreground">Tone</span>}>
							<TokenEditor label="Tone" items={work.voice.tone} onChange={(v) => setVoice("tone", v)} errors={errors} path="voice.tone" placeholder={work.voice.tone.length ? "Add a word" : "Warm, direct, plain"} />
						</Group>
						<div className="grid gap-4 md:grid-cols-2">
							<Group title={<VoiceHead tone="do">Do</VoiceHead>}>
								<ListEditor label="Do" items={work.voice.do} onChange={(v) => setVoice("do", v)} errors={errors} path="voice.do" addLabel="Add a do" marker="none" />
							</Group>
							<Group title={<VoiceHead tone="dont">Don't</VoiceHead>}>
								<ListEditor label="Don't" items={work.voice.dont} onChange={(v) => setVoice("dont", v)} errors={errors} path="voice.dont" addLabel="Add a don't" marker="none" />
							</Group>
						</div>
					</div>

					<Group title={<SectionTitle id="bp-claims" count={work.approvedClaims.length}>Claims</SectionTitle>} footer="Writers may state these as fact. Each keeps the pages or files it came from.">
						<Claims claims={work.approvedClaims} onChange={(v) => set("approvedClaims", v)} errors={errors} />
					</Group>

					<div className="space-y-3">
						<h2 className="px-0.5 text-headline text-foreground">
							<SectionTitle id="bp-rules" count={counts["bp-rules"]}>
								Suggested rules
							</SectionTitle>
						</h2>
						<Group title={<span className="text-callout font-semibold text-muted-foreground">Forbidden claims</span>}>
							<ListEditor label="Forbidden claims" items={work.suggestedForbiddenClaims} onChange={(v) => set("suggestedForbiddenClaims", v)} errors={errors} path="suggestedForbiddenClaims" addLabel="Add a forbidden claim" />
						</Group>
						<Group title={<span className="text-callout font-semibold text-muted-foreground">Forbidden topics</span>} footer="When you approve, these are offered to Settings, Rules. Nothing is applied without you.">
							<ListEditor label="Forbidden topics" items={work.suggestedForbiddenTopics} onChange={(v) => set("suggestedForbiddenTopics", v)} errors={errors} path="suggestedForbiddenTopics" addLabel="Add a forbidden topic" />
						</Group>
					</div>
				</div>

				<nav aria-label="Brand pack sections" className="hidden xl:block">
					<ul className="sticky top-20 space-y-px border-s border-separator ps-3">
						{SECTIONS.map((s) => (
							<li key={s.id}>
								<a href={`#${s.id}`} className="flex items-baseline justify-between gap-2 rounded-md py-1 text-callout text-muted-foreground transition-colors hover:text-foreground">
									{s.label}
									{counts[s.id] !== undefined ? <span className="text-footnote tabular">{counts[s.id]}</span> : null}
								</a>
							</li>
						))}
					</ul>
				</nav>
			</div>

			<SaveBar
				show={dirty}
				saving={saving}
				onSave={saveAndSay}
				onDiscard={() => {
					setWork(structuredClone(pack.content));
					setErrors({});
				}}
				note={pack.status === "approved" ? "Saving makes the pack a draft again" : undefined}
			/>
		</Page>
	);
}

function VoiceHead({ tone, children }: { tone: "do" | "dont"; children: ReactNode }) {
	return (
		<span className="flex items-center gap-2 text-callout font-semibold text-muted-foreground">
			<span aria-hidden="true" className={cn("inline-flex size-4 items-center justify-center rounded-full text-white", tone === "do" ? "bg-success" : "bg-danger")}>
				<Icon icon={tone === "do" ? Tick02Icon : Cancel01Icon} size={12} strokeWidth={3} />
			</span>
			{children}
		</span>
	);
}

function Competitors({ items, onChange, errors }: { items: BrandPackContent["competitors"]; onChange: (v: BrandPackContent["competitors"]) => void; errors: FieldErrors }) {
	const listRef = useRef<HTMLUListElement>(null);
	const add = () => {
		onChange([...items, { name: "", note: "" }]);
		requestAnimationFrame(() => listRef.current?.querySelectorAll<HTMLInputElement>("input")[items.length * 1]?.focus());
	};
	return (
		<div role="group" aria-label="Competitors">
			<ul ref={listRef}>
				{items.map((c, i) => {
					const err = errors[`competitors.${i}.name`] ?? errors[`competitors.${i}.note`];
					return (
						<li key={i} className="group/row relative flex items-start gap-3 px-3.5 py-2.5 before:absolute before:end-0 before:start-3.5 before:top-0 before:h-px before:bg-separator first:before:hidden">
							<div className="min-w-0 flex-1">
								<input
									value={c.name}
									aria-label={`Competitor ${i + 1} name`}
									aria-invalid={errors[`competitors.${i}.name`] ? true : undefined}
									placeholder="Name"
									maxLength={120}
									onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
									className="block w-full bg-transparent text-body font-medium text-foreground outline-none placeholder:font-normal placeholder:text-muted-foreground"
								/>
								<GrowingText
									value={c.note}
									aria-label={`Competitor ${i + 1} note`}
									placeholder="How they differ"
									maxLength={500}
									onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)))}
									onKeyDown={enterAdds(add)}
									className="mt-0.5 text-callout text-muted-foreground"
								/>
								{err ? <p className="mt-1 text-footnote text-danger">{err}</p> : null}
							</div>
							<RemoveButton label={`Remove competitor ${i + 1}`} onClick={() => onChange(items.filter((_, j) => j !== i))} />
						</li>
					);
				})}
			</ul>
			<AddRow label="Add a competitor" onClick={add} />
		</div>
	);
}

/** Split a claim's sources into links (pages) and plain labels (files, notes). */
function sourceChips(sources: string[]) {
	return [...new Set(sources.flatMap((s) => s.split(",").map((x) => x.trim())).filter(Boolean))];
}

function Claims({ claims, onChange, errors }: { claims: BrandPackContent["approvedClaims"]; onChange: (v: BrandPackContent["approvedClaims"]) => void; errors: FieldErrors }) {
	const listRef = useRef<HTMLOListElement>(null);
	const add = () => {
		onChange([...claims, { claim: "", sources: ["note"] }]);
		focusLast(listRef.current);
	};
	return (
		<div role="group" aria-label="Claims">
			<ol ref={listRef}>
				{claims.map((c, i) => {
					const err = errors[`approvedClaims.${i}.claim`];
					const chips = sourceChips(c.sources);
					return (
						<li key={i} className="group/row relative flex items-start gap-3 px-3.5 py-2.5 before:absolute before:end-0 before:start-11 before:top-0 before:h-px before:bg-separator first:before:hidden">
							<span aria-hidden="true" className="mt-px w-5 shrink-0 text-end text-callout font-medium text-muted-foreground tabular">
								{i + 1}
							</span>
							<div className="min-w-0 flex-1">
								<GrowingText
									value={c.claim}
									aria-label={`Claim ${i + 1}`}
									aria-invalid={err ? true : undefined}
									maxLength={500}
									placeholder="A fact writers may state"
									onChange={(e) => onChange(claims.map((x, j) => (j === i ? { ...x, claim: e.target.value } : x)))}
									className="text-body leading-[1.5]"
								/>
								<div className="mt-1.5 flex flex-wrap gap-1">
									{chips.length ? (
										chips.map((s, k) =>
											/^https?:\/\//.test(s) ? (
												<a key={k} href={s} target="_blank" rel="noreferrer noopener" title={s} className="inline-flex h-5 max-w-[18rem] items-center gap-1 rounded-md border border-border px-1.5 text-caption text-link transition-colors hover:bg-fill">
													<Icon icon={Link01Icon} size={12} strokeWidth={2} />
													<span className="truncate">{s.replace(/^https?:\/\/(www\.)?/, "")}</span>
												</a>
											) : (
												<span key={k} title={s} className={cn("inline-flex h-5 max-w-[18rem] items-center rounded-md border border-border px-1.5 text-caption text-muted-foreground", s !== "note" && "font-mono")}>
													<span className="truncate">{s === "note" ? "Your note" : s}</span>
												</span>
											),
										)
									) : (
										<span className="text-caption text-muted-foreground">No source</span>
									)}
								</div>
								{err ? <p className="mt-1.5 text-footnote text-danger">{err}</p> : null}
							</div>
							<RemoveButton label={`Remove claim ${i + 1}`} onClick={() => onChange(claims.filter((_, j) => j !== i))} />
						</li>
					);
				})}
			</ol>
			<AddRow label="Add a claim" onClick={add} />
		</div>
	);
}

function offerWords(o: BrandPackApproveResponse["offered"]): string {
	const part = (n: number, one: string, many: string) => (n ? `${n} ${plural(n, one, many)}` : null);
	return [part(o.forbiddenClaims.length, "forbidden claim", "forbidden claims"), part(o.forbiddenTopics.length, "forbidden topic", "forbidden topics")].filter(Boolean).join(" and ");
}

/** After approval: offer the pack's suggested rules to Settings, Rules. Nothing is applied silently. */
function Offer({ offered, onAdd, onDismiss }: { offered: BrandPackApproveResponse["offered"]; onAdd: () => void; onDismiss: () => void }) {
	const all = [...offered.forbiddenClaims, ...offered.forbiddenTopics];
	return (
		<motion.div role="status" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0, transition: SPRING_SMALL }} exit={{ opacity: 0, transition: EXIT }}>
			<Group>
				<div className="p-4">
					<p className="text-body font-semibold text-foreground">Add the pack's {offerWords(offered)} to Rules?</p>
					<ul className="mt-2 list-disc space-y-0.5 ps-5 text-callout text-muted-foreground">
						{all.slice(0, 5).map((x) => (
							<li key={x}>{x}</li>
						))}
						{all.length > 5 ? <li>and {all.length - 5} more</li> : null}
					</ul>
					<div className="mt-3 flex flex-wrap gap-2">
						<Button variant="primary" onClick={onAdd}>
							Add to Rules
						</Button>
						<Button variant="plain" onClick={onDismiss}>
							Not now
						</Button>
					</div>
				</div>
			</Group>
		</motion.div>
	);
}

/** Unsaved changes, gathered in one floating bar above the content (and above the phone tab bar). */
function SaveBar({ show, saving, onSave, onDiscard, note }: { show: boolean; saving: boolean; onSave: () => void; onDiscard: () => void; note?: string }) {
	return (
		<div className="pointer-events-none fixed inset-x-0 bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-[45] flex justify-center px-4 max-lg:bottom-[calc(8.5rem+env(safe-area-inset-bottom))] lg:ps-[15rem]">
			<AnimatePresence initial={false}>
				{show ? (
					<motion.div
						initial={{ opacity: 0, y: 12, scale: 0.98 }}
						animate={{ opacity: 1, y: 0, scale: 1, transition: SPRING_SMALL }}
						exit={{ opacity: 0, y: 8, transition: EXIT }}
						role="region"
						aria-label="Unsaved changes"
						className="pointer-events-auto flex items-center gap-2 rounded-xl bg-[#18181b] py-1.5 pe-1.5 ps-4 text-white shadow-toast dark:bg-[#2c2c30] dark:ring-1 dark:ring-white/10"
					>
						<span className="min-w-0">
							<span className="block text-callout font-medium">Unsaved changes</span>
							{note ? <span className="block text-caption text-white/65 max-sm:hidden">{note}</span> : null}
						</span>
						<Button variant="plain" size="sm" className="ms-2 text-white hover:bg-white/14" onClick={onDiscard} disabled={saving}>
							Discard
						</Button>
						<Button variant="primary" size="sm" className="bg-white text-[#18181b] hover:bg-white/90 active:bg-white/80 dark:bg-white dark:text-[#18181b]" onClick={onSave} busy={saving}>
							Save
						</Button>
					</motion.div>
				) : null}
			</AnimatePresence>
		</div>
	);
}

function NoPack({ site }: { site: Site }) {
	const qc = useQueryClient();
	const [busy, setBusy] = useState(false);
	return (
		<EmptyState
			icon={StickyNote01Icon}
			title="No brand pack yet"
			action={
				<Button
					variant="primary"
					busy={busy}
					onClick={async () => {
						setBusy(true);
						try {
							await api.runJob(site.id, "brand-pack");
							notify("Drafting the brand pack. It shows here when it's ready.");
							void qc.invalidateQueries({ queryKey: keys.runs(site.id) });
							void qc.invalidateQueries({ queryKey: keys.knowledgeStatus(site.id) });
						} catch {
							notify("Couldn't start the draft. Try again.");
						} finally {
							setBusy(false);
						}
					}}
				>
					Draft brand pack
				</Button>
			}
		>
			The engine drafts one from the website and the code. You correct it, then approve it.
		</EmptyState>
	);
}
