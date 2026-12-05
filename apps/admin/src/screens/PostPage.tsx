/**
 * One post.
 * - Held: why it was held comes first, on a warm surface, in full. Release is the one
 *   filled action; Edit and Drop sit beside it. Drop acts at once with Undo.
 * - Live: View on site and Unpublish (confirmed: it changes the client's public site and
 *   only a new publish brings it back).
 * - The draft reads as the reader's page beside a rail with the five checks (desktop), or
 *   above the checks (phone). Editing swaps the preview for the editor, card for card.
 *
 * Keyboard: e edit, r release, Esc stops editing, u undo, ? shortcuts.
 */
import { HeldEditRequestSchema, type Draft, type PostDetail, type Site } from "@aeo/contracts";
import { Delete02Icon, LinkSquare02Icon, PencilEdit02Icon } from "@hugeicons/core-free-icons";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { Page } from "@/components/ui/page";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { notify } from "@/components/ui/toast";
import { api, ApiRequestError } from "@/lib/api";
import { ago, fullDate, TEMPLATE_LABELS, viewUrl } from "@/lib/format";
import { keys, useCurrentSite, usePost } from "@/lib/queries";
import { useDocumentTitle } from "@/lib/title";
import { runLastUndo } from "@/lib/undo";
import { POST_STATE } from "@/lib/words";
import { clip, dropPost, ignoreKey, releasePost, unpublishPost } from "./posts/actions.ts";
import { ChecksList, HeldReasons } from "./posts/Checks.tsx";
import { errorsFrom, type FieldErrors } from "./posts/form-errors.ts";
import { PostEditor } from "./posts/PostEditor.tsx";
import { PostPreview } from "./posts/PostPreview.tsx";
import { SaveBar } from "./posts/SaveBar.tsx";
import { ShortcutsButton, ShortcutsDialog } from "./posts/Shortcuts.tsx";
import { tabOfState } from "./Posts.tsx";

export function PostPage() {
	const { site, isPending } = useCurrentSite();
	const { postId } = useParams({ from: "/_app/sites/$slug/posts/$postId" });
	if (isPending) return <Page title="" busy>{null}</Page>;
	if (!site)
		return (
			<Page title="Post">
				<EmptyState title="This site doesn't exist">Pick another site from the switcher.</EmptyState>
			</Page>
		);
	return <PostScreen key={postId} site={site} postId={postId} />;
}

function PostScreen({ site, postId }: { site: Site; postId: string }) {
	const q = usePost(site.id, postId);
	const qc = useQueryClient();
	const navigate = useNavigate();
	const search = useSearch({ from: "/_app/sites/$slug/posts/$postId" });
	const detail = q.data;
	const post = detail?.post;
	const held = post?.state === "held";
	const live = post?.state === "published" || post?.state === "refreshed";
	useDocumentTitle(post?.title ?? "Post", site.profile.name);

	const listTab = post ? tabOfState(post.state) : "held";
	const back = { label: "Posts", to: "/sites/$slug/posts", params: { slug: site.slug }, search: listTab === "held" ? {} : { tab: listTab } } as const;
	const toList = () => void navigate({ to: "/sites/$slug/posts", params: { slug: site.slug } });

	const editing = held && search.edit === 1 && Boolean(detail?.draft);
	const setEditing = (on: boolean) => void navigate({ to: "/sites/$slug/posts/$postId", params: { slug: site.slug, postId }, search: on ? { edit: 1 } : {}, replace: true });

	const [work, setWork] = useState<Draft | null>(null);
	const [errors, setErrors] = useState<FieldErrors>({});
	const [saving, setSaving] = useState(false);
	const [releasing, setReleasing] = useState(false);
	const [confirmUnpublish, setConfirmUnpublish] = useState(false);
	const [unpublishing, setUnpublishing] = useState(false);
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
		if (!post || releasing || dirty) return;
		setReleasing(true);
		const ok = await releasePost(qc, site, post);
		setReleasing(false);
		if (ok) toList();
	};

	const drop = () => {
		if (!post) return;
		dropPost(qc, site, post);
		toList();
	};

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			const t = e.target as HTMLElement | null;
			if (e.key === "Escape" && editing && !dirty && !t?.closest("[role='dialog'], [role='alertdialog']")) {
				setEditing(false);
				return;
			}
			if (ignoreKey(e)) return;
			switch (e.key) {
				case "e":
					if (held && !editing && detail?.draft) setEditing(true);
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

	if (q.isPending)
		return (
			<Page title={<span className="skeleton inline-block h-6 w-[min(24rem,60vw)] align-middle" />} back={back} width="wide" busy>
				<div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_18rem]">
					<div className="skeleton h-[28rem] rounded-group" />
					<div className="skeleton h-64 rounded-group" />
				</div>
			</Page>
		);
	if (q.error)
		return (
			<Page title="Post" back={back}>
				{q.error instanceof ApiRequestError && q.error.status === 404 ? (
					<EmptyState title="This post doesn't exist">It may have been dropped, or the link is from another site.</EmptyState>
				) : (
					<ErrorState what="this post" onRetry={() => q.refetch()} retrying={q.isFetching} />
				)}
			</Page>
		);
	if (!detail || !post) return null;

	const template = detail.draft?.template ?? detail.brief?.template ?? null;
	const state = POST_STATE[post.state];
	const url = post.url ? viewUrl(site, post.url) : null;

	const actions = editing ? (
		<Button size="sm" variant="secondary" onClick={() => setEditing(false)} disabled={dirty} title={dirty ? "Save or discard your changes first" : "Stop editing (Esc)"}>
			Done
		</Button>
	) : held ? (
		<>
			<ShortcutsButton onClick={() => setShortcutsOpen(true)} />
			<Button size="sm" variant="destructive" icon={Delete02Icon} onClick={drop}>
				Drop
			</Button>
			{detail.draft ? (
				<Button size="sm" variant="secondary" icon={PencilEdit02Icon} onClick={() => setEditing(true)} title="Edit (E)">
					Edit
				</Button>
			) : null}
			<Button size="sm" variant="primary" onClick={() => void release()} busy={releasing} title="Release (R)">
				Release
			</Button>
		</>
	) : live ? (
		<>
			<Button size="sm" variant="destructive" onClick={() => setConfirmUnpublish(true)}>
				Unpublish
			</Button>
			{url ? (
				// The arrow says "opens the live page in a new tab".
				<a className={buttonClass("secondary", "sm")} href={url} target="_blank" rel="noreferrer noopener">
					View on site
					<Icon icon={LinkSquare02Icon} size={14} strokeWidth={1.9} />
				</a>
			) : null}
		</>
	) : null;

	return (
		<Page
			title={post.title ?? "Untitled draft"}
			back={back}
			width="wide"
			subtitle={
				<>
					<Status tone={state.tone}>{state.word}</Status>
					{template ? <span>{TEMPLATE_LABELS[template]}</span> : null}
					<span aria-hidden="true">·</span>
					<span>
						Updated{" "}
						<time dateTime={post.updatedAt} title={fullDate(post.updatedAt)}>
							{ago(post.updatedAt)}
						</time>
					</span>
				</>
			}
			actions={actions}
		>
			{held && !editing ? (
				<div className="mb-5">
					<HeldReasons failing={detail.failing} draft={detail.draft} />
				</div>
			) : null}

			<div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_18rem]">
				<div className="min-w-0 max-xl:order-2">
					<div className="mb-2 flex min-h-6 items-end justify-between gap-3 px-0.5">
						<h2 className="text-callout font-semibold text-foreground">{editing ? "Edit the draft" : "Reader preview"}</h2>
						{!editing && url && post.url ? (
							<a href={url} target="_blank" rel="noreferrer noopener" className="min-w-0 truncate text-footnote text-link hover:underline max-sm:hidden">
								{post.url.replace(/^https:\/\//, "")}
							</a>
						) : null}
					</div>
					{editing && work ? (
						<PostEditor draft={work} onChange={setWork} errors={errors} />
					) : detail.draft ? (
						<PostPreview draft={detail.draft} site={site} />
					) : (
						<div className="surface">
							<EmptyState title="No draft yet">{detail.brief ? `The writer has a brief (“${detail.brief.workingTitle}”) and writes it next.` : "The writer hasn't started this post yet."}</EmptyState>
						</div>
					)}
				</div>
				<aside aria-label="Checks" className="min-w-0 space-y-5 xl:sticky xl:top-[4.5rem] max-xl:order-1">
					{/* While editing, the reasons stay in view beside the fields they are about. */}
					{held && editing ? <HeldReasons failing={detail.failing} draft={detail.draft} compact /> : null}
					<ChecksList siteId={site.id} checks={detail.checks} failing={detail.failing} state={post.state} />
				</aside>
			</div>

			<SaveBar
				show={dirty}
				onSave={() => void save()}
				saving={saving}
				saveLabel="Save draft"
				onDiscard={() => {
					setWork(detail.draft ? structuredClone(detail.draft) : null);
					setErrors({});
				}}
			/>

			<ConfirmDialog
				open={confirmUnpublish}
				onOpenChange={setConfirmUnpublish}
				title={`Unpublish “${clip(post.title, 60)}”?`}
				confirmLabel="Unpublish post"
				busy={unpublishing}
				onConfirm={async () => {
					setUnpublishing(true);
					await unpublishPost(qc, site, post);
					setUnpublishing(false);
					setConfirmUnpublish(false);
				}}
			>
				It comes off {site.profile.domain}
				{site.profile.path} right away and its address stops working. It can only come back by writing and publishing it again.
			</ConfirmDialog>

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
		</Page>
	);
}
