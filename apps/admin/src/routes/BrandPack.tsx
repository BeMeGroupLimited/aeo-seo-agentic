/**
 * The brand pack: what the engine drafted from the crawl and the code, for an
 * operator to correct and approve. Approving turns it into human knowledge
 * (highest trust). The suggested forbidden claims and topics are offered to
 * Settings, Rules in one click afterwards; nothing is applied silently.
 */
import { BrandPackContentSchema, type BrandPack, type BrandPackApproveResponse, type BrandPackContent, type Site, type SiteListResponse } from "@aeo/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { errorsFrom, FormSection, ListField, SaveBar, TextAreaField, type FieldErrors } from "../components/Form.tsx";
import { Icon } from "../components/Icon.tsx";
import { notify } from "../components/Toaster.tsx";
import { api } from "../lib/api.ts";
import { ago, fullDate, plural } from "../lib/format.ts";
import { keys, useBrandPack, useCurrentSite } from "../lib/queries.ts";
import { useDocumentTitle } from "../lib/title.ts";
import { offerUndo } from "../lib/undo.ts";
import { actorWord } from "../lib/words.ts";
import "../styles/knowledge.css";

export function BrandPackPage() {
	const { site, isPending } = useCurrentSite();
	useDocumentTitle("Brand pack", site?.profile.name);
	if (isPending) return <div className="page" aria-busy="true" />;
	if (!site) return <div className="page" />;
	return <BrandPackScreen key={site.id} site={site} />;
}

const clean = (c: BrandPackContent): BrandPackContent => ({
	...c,
	audience: c.audience.map((s) => s.trim()).filter(Boolean),
	voice: { tone: c.voice.tone.map((s) => s.trim()).filter(Boolean), do: c.voice.do.map((s) => s.trim()).filter(Boolean), dont: c.voice.dont.map((s) => s.trim()).filter(Boolean) },
	approvedClaims: c.approvedClaims.filter((x) => x.claim.trim()).map((x) => ({ ...x, claim: x.claim.trim() })),
	suggestedForbiddenClaims: c.suggestedForbiddenClaims.map((s) => s.trim()).filter(Boolean),
	suggestedForbiddenTopics: c.suggestedForbiddenTopics.map((s) => s.trim()).filter(Boolean),
});

function BrandPackScreen({ site }: { site: Site }) {
	const q = useBrandPack(site.id);
	const qc = useQueryClient();
	const pack = q.data?.brandPack ?? null;
	const [work, setWork] = useState<BrandPackContent | null>(null);
	const [errors, setErrors] = useState<FieldErrors>({});
	const [saving, setSaving] = useState(false);
	const [approving, setApproving] = useState(false);
	const [offered, setOffered] = useState<BrandPackApproveResponse["offered"] | null>(null);
	const back = `/sites/${site.slug}/knowledge`;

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

	const save = async (): Promise<BrandPack | null> => {
		if (!work) return null;
		const content = clean(work);
		const found = errorsFrom(BrandPackContentSchema, content);
		setErrors(found);
		if (Object.keys(found).length) {
			notify("Fix the highlighted fields, then save.");
			return null;
		}
		setSaving(true);
		try {
			const res = await api.saveBrandPack(site.id, content);
			qc.setQueryData(keys.brandPack(site.id), res);
			if (res.brandPack) setWork(structuredClone(res.brandPack.content));
			return res.brandPack;
		} catch {
			notify("Couldn't save the brand pack. Check your connection and try again.");
			return null;
		} finally {
			setSaving(false);
		}
	};

	const approve = async () => {
		if (dirty && !(await save())) return;
		setApproving(true);
		try {
			const res = await api.approveBrandPack(site.id);
			qc.setQueryData(keys.brandPack(site.id), { brandPack: res.brandPack });
			void qc.invalidateQueries({ queryKey: keys.knowledge(site.id) });
			const n = res.offered.forbiddenClaims.length + res.offered.forbiddenTopics.length;
			if (n) setOffered(res.offered);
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

	const header = (
		<>
			<nav className="crumbs" aria-label="Breadcrumb">
				<Link to={back}>Knowledge</Link>
			</nav>
			<header className="page-header">
				<div>
					<h1 className="page-title">Brand pack</h1>
					{pack ? (
						<p className="page-subtitle">
							{pack.status === "approved" && pack.approvedAt ? (
								<span className="status" data-tone="success" title={fullDate(pack.approvedAt)}>
									Approved {ago(pack.approvedAt)}
									{pack.approvedBy ? ` by ${actorWord(pack.approvedBy)}` : ""}
								</span>
							) : (
								<span className="status" data-tone="warning" title={fullDate(pack.updatedAt)}>
									Draft, {pack.runId ? "written by the engine" : "edited"} {ago(pack.updatedAt)}
								</span>
							)}
						</p>
					) : null}
				</div>
				{pack && pack.status === "draft" ? (
					<div className="page-actions">
						<button className="btn btn-primary" type="button" onClick={approve} disabled={approving || saving}>
							{approving ? "Approving…" : dirty ? "Save and approve" : "Approve"}
						</button>
					</div>
				) : null}
			</header>
		</>
	);

	if (q.isPending)
		return (
			<div className="page bp-page" aria-busy="true">
				{header}
			</div>
		);
	if (q.error)
		return (
			<div className="page bp-page">
				{header}
				<div className="empty">
					<p className="empty-line">Couldn't load the brand pack. Check that the engine is running.</p>
					<button className="btn btn-secondary" type="button" onClick={() => q.refetch()}>
						Try again
					</button>
				</div>
			</div>
		);
	if (!pack || !work)
		return (
			<div className="page bp-page">
				{header}
				<NoPack site={site} />
			</div>
		);

	const set = <K extends keyof BrandPackContent>(k: K, v: BrandPackContent[K]) => setWork({ ...work, [k]: v });
	const setVoice = (k: keyof BrandPackContent["voice"], v: string[]) => setWork({ ...work, voice: { ...work.voice, [k]: v } });

	return (
		<div className="page bp-page">
			{header}

			{offered ? (
				<div className="notice bp-offer" role="status">
					<p className="notice-title">Add the pack's suggested {offerWords(offered)} to Rules?</p>
					<ul>
						{[...offered.forbiddenClaims, ...offered.forbiddenTopics].slice(0, 5).map((x) => (
							<li key={x}>{x}</li>
						))}
						{offered.forbiddenClaims.length + offered.forbiddenTopics.length > 5 ? <li>and {offered.forbiddenClaims.length + offered.forbiddenTopics.length - 5} more</li> : null}
					</ul>
					<div className="notice-actions">
						<button className="btn btn-primary" type="button" onClick={addToRules}>
							Add to Rules
						</button>
						<button className="btn btn-quiet" type="button" onClick={() => setOffered(null)}>
							Not now
						</button>
					</div>
				</div>
			) : null}

			<FormSection title="Positioning" id="bp-positioning">
				<TextAreaField label="What the site is" value={work.positioning} onChange={(v) => set("positioning", v)} error={errors.positioning} rows={6} maxLength={2000} />
				<ListField label="Audience" items={work.audience} onChange={(v) => set("audience", v)} errors={errors} path="audience" addLabel="Add an audience" />
			</FormSection>

			<FormSection title="Voice" id="bp-voice">
				<ListField label="Tone" items={work.voice.tone} onChange={(v) => setVoice("tone", v)} errors={errors} path="voice.tone" addLabel="Add a tone word" short />
				<ListField label="Do" items={work.voice.do} onChange={(v) => setVoice("do", v)} errors={errors} path="voice.do" addLabel="Add a do" multiline />
				<ListField label="Don't" items={work.voice.dont} onChange={(v) => setVoice("dont", v)} errors={errors} path="voice.dont" addLabel="Add a don't" multiline />
			</FormSection>

			<FormSection title="Claims" id="bp-claims">
				<Claims claims={work.approvedClaims} onChange={(v) => set("approvedClaims", v)} errors={errors} />
			</FormSection>

			<FormSection title="Suggested rules" id="bp-rules">
				<ListField label="Forbidden claims" items={work.suggestedForbiddenClaims} onChange={(v) => set("suggestedForbiddenClaims", v)} errors={errors} path="suggestedForbiddenClaims" addLabel="Add a forbidden claim" multiline />
				<ListField label="Forbidden topics" items={work.suggestedForbiddenTopics} onChange={(v) => set("suggestedForbiddenTopics", v)} errors={errors} path="suggestedForbiddenTopics" addLabel="Add a forbidden topic" multiline />
			</FormSection>

			{dirty ? (
				<SaveBar
					saving={saving}
					onSave={async () => {
						const saved = await save();
						if (saved) notify(pack.status === "approved" ? "Saved. The pack is a draft again until you approve it." : "Brand pack saved");
					}}
					onDiscard={() => {
						setWork(structuredClone(pack.content));
						setErrors({});
					}}
				/>
			) : null}
		</div>
	);
}

/** Each claim with its sources; the claim text is editable, sources are where it came from. */
function Claims({ claims, onChange, errors }: { claims: BrandPackContent["approvedClaims"]; onChange: (v: BrandPackContent["approvedClaims"]) => void; errors: FieldErrors }) {
	return (
		<div className="form-row form-row-full" role="group" aria-label="Claims">
			<ol className="bp-claims">
				{claims.map((c, i) => {
					const err = errors[`approvedClaims.${i}.claim`];
					return (
						<li key={i} className="bp-claim">
							<div className="list-field-row">
								<textarea
									className="input textarea"
									rows={Math.min(5, Math.max(2, Math.ceil(c.claim.length / 80)))}
									aria-label={`Claim ${i + 1}`}
									value={c.claim}
									aria-invalid={err ? true : undefined}
									onChange={(e) => onChange(claims.map((x, j) => (j === i ? { ...x, claim: e.target.value } : x)))}
								/>
								<button className="icon-btn" type="button" aria-label={`Remove claim ${i + 1}`} onClick={() => onChange(claims.filter((_, j) => j !== i))}>
									<Icon name="cross" />
								</button>
							</div>
							{c.sources.length ? (
								<p className="bp-sources">
									{c.sources.flatMap((s) => s.split(",").map((x) => x.trim())).map((s, k) =>
										/^https?:\/\//.test(s) ? (
											<a key={k} href={s} target="_blank" rel="noreferrer noopener">
												{s.replace(/^https?:\/\/(www\.)?/, "")}
											</a>
										) : (
											<span key={k}>{s}</span>
										),
									)}
								</p>
							) : (
								<p className="bp-sources">No source</p>
							)}
							{err ? (
								<p className="field-error">
									<Icon name="alert" />
									{err}
								</p>
							) : null}
						</li>
					);
				})}
			</ol>
			<button className="btn btn-quiet btn-add" type="button" onClick={() => onChange([...claims, { claim: "", sources: ["note"] }])}>
				Add a claim
			</button>
		</div>
	);
}

function offerWords(o: BrandPackApproveResponse["offered"]): string {
	const part = (n: number, what: string) => (n ? `${n} forbidden ${what}${n === 1 ? "" : "s"}` : null);
	return [part(o.forbiddenClaims.length, "claim"), part(o.forbiddenTopics.length, "topic")].filter(Boolean).join(" and ");
}

function NoPack({ site }: { site: Site }) {
	const qc = useQueryClient();
	const [busy, setBusy] = useState(false);
	return (
		<div className="empty">
			<p className="empty-line">
				<strong>No brand pack yet.</strong> The engine drafts one from the crawl and the code, then you correct and approve it.
			</p>
			<button
				className="btn btn-primary"
				type="button"
				disabled={busy}
				onClick={async () => {
					setBusy(true);
					try {
						await api.runJob(site.id, "brand-pack");
						notify("Drafting the brand pack. It shows here when it's ready.");
						void qc.invalidateQueries({ queryKey: keys.runs(site.id) });
					} catch {
						notify("Couldn't start the draft. Try again.");
					} finally {
						setBusy(false);
					}
				}}
			>
				Draft brand pack
			</button>
		</div>
	);
}
