/**
 * One post. Held: why it was held (the five checks, failing ones expanded),
 * the draft as readers would see it, and Edit, Release, Drop. Live: the same
 * page with View on site and Unpublish (confirmed, since only a new publish
 * brings it back).
 *
 * Keyboard: e edit, r release, Esc leaves editing, u undo, ? shortcuts.
 */
import { GATES, HeldEditRequestSchema, type CheckRecord, type Draft, type GateResult, type PostDetail, type Site } from "@aeo/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { ConfirmDialog, ShortcutsButton, ShortcutsDialog } from "../components/Dialogs.tsx";
import { errorsFrom, SaveBar, type FieldErrors } from "../components/Form.tsx";
import { Icon } from "../components/Icon.tsx";
import { PostPreview } from "../components/PostPreview.tsx";
import { notify } from "../components/Toaster.tsx";
import { api, ApiRequestError } from "../lib/api.ts";
import { ago, fullDate, TEMPLATE_LABELS, viewUrl } from "../lib/format.ts";
import { keys, useCurrentSite, usePost } from "../lib/queries.ts";
import { useDocumentTitle } from "../lib/title.ts";
import { runLastUndo } from "../lib/undo.ts";
import { factsByClaim, GATE_LABEL, gateShort, POST_STATE, reasonText } from "../lib/words.ts";
import { clip, dropPost, releasePost, unpublishPost } from "./post-actions.ts";
import { PostEditor } from "./PostEditor.tsx";
import "../styles/posts.css";

export function PostPage() {
	const { site, isPending } = useCurrentSite();
	const { postId = "" } = useParams();
	if (isPending) return <div className="page" aria-busy="true" />;
	if (!site) return <Missing text="This site doesn't exist." />;
	return <PostScreen key={postId} site={site} postId={postId} />;
}

function Missing({ text, back }: { text: string; back?: string }) {
	return (
		<div className="page">
			<div className="empty">
				<p className="empty-line">{text}</p>
				{back ? (
					<Link className="btn btn-secondary" to={back}>
						Back to posts
					</Link>
				) : null}
			</div>
		</div>
	);
}

function PostScreen({ site, postId }: { site: Site; postId: string }) {
	const q = usePost(site.id, postId);
	const qc = useQueryClient();
	const navigate = useNavigate();
	const [params, setParams] = useSearchParams();
	const listHref = `/sites/${site.slug}/posts`;
	const detail = q.data;
	const post = detail?.post;
	const held = post?.state === "held";
	const live = post?.state === "published" || post?.state === "refreshed";
	useDocumentTitle(post?.title ?? "Post", site.profile.name);

	const editing = held && params.get("edit") === "1" && Boolean(detail?.draft);
	const setEditing = (on: boolean) => setParams(on ? { edit: "1" } : {}, { replace: true });

	const [work, setWork] = useState<Draft | null>(null);
	const [errors, setErrors] = useState<FieldErrors>({});
	const [saving, setSaving] = useState(false);
	const [busy, setBusy] = useState<"release" | null>(null);
	const [confirmUnpublish, setConfirmUnpublish] = useState(false);
	const [shortcutsOpen, setShortcutsOpen] = useState(false);

	// A fresh working copy each time editing starts.
	useEffect(() => {
		if (editing && detail?.draft) setWork(structuredClone(detail.draft));
		if (!editing) {
			setWork(null);
			setErrors({});
		}
	}, [editing, detail?.draft]);

	const dirty = Boolean(work && detail?.draft && JSON.stringify(work) !== JSON.stringify(detail.draft));

	useEffect(() => {
		if (!dirty) return;
		const warn = (e: BeforeUnloadEvent) => e.preventDefault();
		window.addEventListener("beforeunload", warn);
		return () => window.removeEventListener("beforeunload", warn);
	}, [dirty]);

	const save = async () => {
		if (!work) return;
		const found = errorsFrom(HeldEditRequestSchema, { draft: work });
		setErrors(found);
		if (Object.keys(found).length) {
			notify("Fix the highlighted fields, then save.");
			requestAnimationFrame(() => document.querySelector<HTMLElement>(".post-editor [aria-invalid='true']")?.focus());
			return;
		}
		setSaving(true);
		try {
			const res = await api.saveDraft(site.id, postId, { draft: work });
			qc.setQueryData<PostDetail>(keys.post(site.id, postId), res);
			void qc.invalidateQueries({ queryKey: keys.posts(site.id) });
			setEditing(false);
			notify("Draft saved. Release it when it reads right.");
		} catch (err) {
			if (err instanceof ApiRequestError && err.status === 409) setErrors({ "draft.slug": "Another post already uses this address. Change the title or the address." });
			else if (err instanceof ApiRequestError && err.status === 400) notify("The engine refused the draft. Check the highlighted fields.");
			else notify("Couldn't save. Check your connection and try again.");
		} finally {
			setSaving(false);
		}
	};

	const release = async () => {
		if (!post || busy || dirty) return;
		setBusy("release");
		const ok = await releasePost(qc, site, post);
		setBusy(null);
		if (ok) navigate(listHref);
	};

	const drop = () => {
		if (!post) return;
		dropPost(qc, site, post);
		navigate(listHref);
	};

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.metaKey || e.ctrlKey || e.altKey) return;
			const t = e.target as HTMLElement | null;
			const inField = t?.closest("input, textarea, select, [contenteditable='true']");
			if (e.key === "Escape" && editing && !dirty && !t?.closest("[role='dialog'], [role='alertdialog']")) {
				setEditing(false);
				return;
			}
			if (inField || t?.closest("[role='dialog'], [role='menu'], [role='alertdialog']")) return;
			switch (e.key) {
				case "e":
					if (held && !editing) setEditing(true);
					break;
				case "r":
					if (held && !editing) void release();
					break;
				case "u":
					runLastUndo();
					break;
				case "?":
					setShortcutsOpen(true);
					break;
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	});

	if (q.isPending) return <PostSkeleton listHref={listHref} />;
	if (q.error)
		return q.error instanceof ApiRequestError && q.error.status === 404 ? (
			<Missing text="This post doesn't exist." back={listHref} />
		) : (
			<div className="page">
				<nav className="crumbs" aria-label="Breadcrumb">
					<Link to={listHref}>Posts</Link>
				</nav>
				<div className="empty">
					<p className="empty-line">Couldn't load this post. Check that the engine is running.</p>
					<button className="btn btn-secondary" type="button" onClick={() => q.refetch()}>
						Try again
					</button>
				</div>
			</div>
		);
	if (!detail || !post) return null;

	const template = detail.draft?.template ?? detail.brief?.template ?? null;
	const state = POST_STATE[post.state];

	return (
		<div className="page post-page">
			<nav className="crumbs" aria-label="Breadcrumb">
				<Link to={`${listHref}${held ? "" : `?tab=${post.state === "published" || post.state === "refreshed" ? "live" : post.state === "unpublished" || post.state === "dropped" ? "off" : "progress"}`}`}>Posts</Link>
			</nav>
			<header className="page-header post-header">
				<div className="post-heading">
					<h1 className="page-title">{post.title ?? "Untitled draft"}</h1>
					<p className="page-subtitle post-facts">
						<span className="status" data-tone={state.tone}>
							{state.word}
						</span>
						{template ? <span>{TEMPLATE_LABELS[template]}</span> : null}
						<span>
							Updated{" "}
							<time dateTime={post.updatedAt} title={fullDate(post.updatedAt)}>
								{ago(post.updatedAt)}
							</time>
						</span>
					</p>
				</div>
				<div className="page-actions">
					{held && !editing ? (
						<>
							<ShortcutsButton onClick={() => setShortcutsOpen(true)} />
							<button className="btn btn-quiet" type="button" onClick={drop}>
								Drop
							</button>
							{detail.draft ? (
								<button className="btn btn-secondary" type="button" onClick={() => setEditing(true)} title="Edit (E)">
									Edit
								</button>
							) : null}
							<button className="btn btn-primary" type="button" onClick={release} disabled={busy !== null} title="Release (R)">
								{busy === "release" ? "Releasing…" : "Release"}
							</button>
						</>
					) : null}
					{editing ? (
						<button className="btn btn-secondary" type="button" onClick={() => setEditing(false)} disabled={dirty} title={dirty ? "Save or discard your changes first" : "Stop editing (Esc)"}>
							Done
						</button>
					) : null}
					{live ? (
						<>
							<button className="btn btn-quiet" type="button" onClick={() => setConfirmUnpublish(true)}>
								Unpublish
							</button>
							{post.url ? (
								<a className="btn btn-secondary" href={viewUrl(site, post.url)} target="_blank" rel="noreferrer noopener">
									View on site
									<Icon name="external" />
								</a>
							) : null}
						</>
					) : null}
				</div>
			</header>

			<Checks siteId={site.id} checks={detail.checks} failing={detail.failing} draft={detail.draft} state={post.state} />

			<section className="post-body" aria-labelledby="preview-title">
				<div className="post-body-head">
					<h2 className="block-title" id="preview-title">
						{editing ? "Edit the draft" : "Preview"}
					</h2>
					{!editing && post.url ? (
						<a className="post-url" href={viewUrl(site, post.url)} target="_blank" rel="noreferrer noopener">
							{post.url.replace(/^https:\/\//, "")}
						</a>
					) : null}
				</div>
				{editing && work ? (
					<PostEditor draft={work} onChange={setWork} errors={errors} />
				) : detail.draft ? (
					<PostPreview draft={detail.draft} site={site} />
				) : (
					<p className="block-empty">{detail.brief ? `The writer has a brief (“${detail.brief.workingTitle}”) but no draft yet.` : "The writer hasn't started this post yet."}</p>
				)}
			</section>

			{dirty ? (
				<SaveBar
					onSave={save}
					saving={saving}
					saveLabel="Save draft"
					onDiscard={() => {
						setWork(detail.draft ? structuredClone(detail.draft) : null);
						setErrors({});
					}}
				/>
			) : null}

			<ConfirmDialog
				open={confirmUnpublish}
				onOpenChange={setConfirmUnpublish}
				title={`Unpublish “${clip(post.title, 60)}”?`}
				body={
					<>
						It comes off {site.profile.domain}
						{site.profile.path} right away and its address stops working. It can only come back by writing and publishing it again.
					</>
				}
				confirmLabel="Unpublish post"
				onConfirm={async () => {
					await unpublishPost(qc, site, post);
				}}
			/>

			<ShortcutsDialog
				open={shortcutsOpen}
				onOpenChange={setShortcutsOpen}
				shortcuts={[
					[["E"], "Edit the draft"],
					[["R"], "Release"],
					[["Esc"], "Stop editing"],
					[["U"], "Undo"],
				]}
			/>
		</div>
	);
}

/**
 * A passed review's score, from the run that checked it: "8.1/10", or "6 → 8.1/10" when the
 * one self-revision lifted it. Nothing when the run has no score (a release skips the model checks).
 */
function ReviewScore({ siteId, runId }: { siteId: string; runId: string }) {
	const q = useQuery({ queryKey: keys.run(siteId, runId), queryFn: () => api.run(siteId, runId), staleTime: Infinity });
	const out = (q.data?.run.output ?? null) as { attempts?: { reviewScore?: number | null }[]; revision?: { kept?: string; fromScore?: number | null; toScore?: number | null } | null } | null;
	const scores = (out?.attempts ?? []).map((a) => a.reviewScore).filter((n): n is number => typeof n === "number");
	if (scores.length === 0) return null;
	const revised = out?.revision?.kept === "revised" && typeof out.revision.fromScore === "number" && typeof out.revision.toScore === "number";
	const label = revised ? `${out!.revision!.fromScore} → ${out!.revision!.toScore}/10` : `${scores[scores.length - 1]}/10`;
	return (
		<span className="check-score tabular" title={revised ? "Revised once from the reviewer's notes, then checked again" : "Review score"}>
			{label}
		</span>
	);
}

/** The five checks: one line each, failing ones expanded with their reasons. */
function Checks({ siteId, checks, failing, draft, state }: { siteId: string; checks: CheckRecord[]; failing: GateResult[]; draft: Draft | null; state: string }) {
	if (checks.length === 0)
		return (
			<section className="checks" aria-labelledby="checks-title">
				<h2 className="block-title" id="checks-title">
					Checks
				</h2>
				<p className="block-empty">{state === "approved" || state === "briefed" || state === "drafted" ? "The checks run once the draft is written." : "No checks were recorded for this post."}</p>
			</section>
		);
	const byGate = new Map(checks.map((c) => [c.gate, c]));
	const failed = new Map(failing.map((f) => [f.gate, f]));
	const overridden = state === "published" || state === "unpublished";
	return (
		<section className="checks" aria-labelledby="checks-title">
			<h2 className="block-title" id="checks-title">
				Checks
			</h2>
			<ul className="checks-list">
				{GATES.map((g) => {
					const c = byGate.get(g);
					const f = failed.get(g);
					const review = g === "review" ? (c?.reasons[0]?.detail ?? null) : null;
					return (
						<li key={g} className="check" data-failed={f ? "" : undefined}>
							<div className="check-line">
								<span className="check-gate">{GATE_LABEL[g]}</span>
								{!c ? (
									<span className="status">Not run</span>
								) : f ? (
									// A live (or since unpublished) post with a failed check went live by an operator's release.
									<span className="status" data-tone={overridden ? "warning" : "danger"} title={overridden ? "An operator released the post over this check" : undefined}>
										{overridden ? `${gateShort(f)}, released` : gateShort(f)}
									</span>
								) : (
									<span className="check-pass">
										{g === "review" && c.runId ? <ReviewScore siteId={siteId} runId={c.runId} /> : null}
										<span className="status" data-tone="success">
											Passed
										</span>
									</span>
								)}
							</div>
							{f ? (
								<div className="check-reasons">
									{g === "facts" ? (
										<ol className="claim-list">
											{factsByClaim(f.reasons, draft?.claims).map((cl, i) => (
												<li key={i}>
													{cl.text ? <p className="claim-text">“{cl.text}”</p> : null}
													<p className="claim-problems">{cl.problems.join(" ")}</p>
												</li>
											))}
										</ol>
									) : g === "review" && review ? (
										<>
											<p className="check-note">{reasonText(f.reasons[0]!)}</p>
											{typeof review.summary === "string" ? <p className="check-quote">{review.summary}</p> : null}
										</>
									) : (
										<ul className="reason-list">
											{f.reasons.map((r, i) => (
												<li key={i}>{reasonText(r)}</li>
											))}
										</ul>
									)}
								</div>
							) : null}
						</li>
					);
				})}
			</ul>
		</section>
	);
}

function PostSkeleton({ listHref }: { listHref: string }) {
	return (
		<div className="page post-page" aria-busy="true">
			<nav className="crumbs" aria-label="Breadcrumb">
				<Link to={listHref}>Posts</Link>
			</nav>
			<div className="page-header">
				<span className="skeleton" style={{ width: "60%", height: "1.75rem" }} />
			</div>
			<div className="checks">
				{[0, 1, 2, 3, 4].map((i) => (
					<span key={i} className="skeleton" style={{ width: "40%", margin: "1.25rem 0" }} />
				))}
			</div>
		</div>
	);
}
