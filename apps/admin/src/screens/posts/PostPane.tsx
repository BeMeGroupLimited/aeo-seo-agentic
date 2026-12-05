/**
 * The Posts list's details pane (desktop): the selected post read-only, with its actions
 * at the top. Held: why it was held, then the checks and the reader preview; Release is
 * the one filled action, Edit and Drop beside it. Live: View on site and Unpublish
 * (confirmed, it changes the client's public site). Open goes to the full post page,
 * where editing happens.
 */
import type { Site } from "@aeo/contracts";
import { Delete02Icon, LinkSquare02Icon, PencilEdit02Icon } from "@hugeicons/core-free-icons";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { ApiRequestError } from "@/lib/api";
import { ago, fullDate, TEMPLATE_LABELS, viewUrl } from "@/lib/format";
import { usePost } from "@/lib/queries";
import { POST_STATE } from "@/lib/words";
import { clip, dropPost, releasePost, unpublishPost } from "./actions.ts";
import { ChecksList, HeldReasons } from "./Checks.tsx";
import { PostPreview } from "./PostPreview.tsx";

export function PostPane({ site, postId }: { site: Site; postId: string }) {
	const q = usePost(site.id, postId);
	const qc = useQueryClient();
	const navigate = useNavigate();
	const [releasing, setReleasing] = useState(false);
	const [confirmUnpublish, setConfirmUnpublish] = useState(false);
	const [unpublishing, setUnpublishing] = useState(false);

	if (q.isPending)
		return (
			<div aria-busy="true" className="space-y-4 px-8 py-7">
				<div className="skeleton h-6 w-2/3" />
				<div className="skeleton h-4 w-40" />
				<div className="skeleton mt-6 h-64 rounded-group" />
			</div>
		);
	if (q.error)
		return q.error instanceof ApiRequestError && q.error.status === 404 ? (
			<EmptyState title="This post doesn't exist">It may have been dropped, or the link is from another site.</EmptyState>
		) : (
			<ErrorState what="this post" onRetry={() => q.refetch()} retrying={q.isFetching} />
		);

	const detail = q.data;
	const post = detail.post;
	const held = post.state === "held";
	const live = post.state === "published" || post.state === "refreshed";
	const template = detail.draft?.template ?? detail.brief?.template ?? null;
	const state = POST_STATE[post.state];
	const url = post.url ? viewUrl(site, post.url) : null;

	return (
		<article aria-label={post.title ?? "Untitled draft"}>
			<header className="sticky top-0 z-10 border-b border-border bg-background/95 px-8 py-4 backdrop-blur-md">
				<div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
					<div className="min-w-0 max-w-[40rem]">
						<h2 className="font-display text-title text-foreground">{post.title ?? "Untitled draft"}</h2>
						<p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-callout text-muted-foreground">
							<Status tone={state.tone}>{state.word}</Status>
							{template ? <span>{TEMPLATE_LABELS[template]}</span> : null}
							<span aria-hidden="true">·</span>
							<span>
								Updated{" "}
								<time dateTime={post.updatedAt} title={fullDate(post.updatedAt)}>
									{ago(post.updatedAt)}
								</time>
							</span>
						</p>
					</div>
					<div className="flex flex-wrap items-center gap-1.5">
						<Link to="/sites/$slug/posts/$postId" params={{ slug: site.slug, postId: post.id }} className={buttonClass("plain", "sm")}>
							Open
						</Link>
						{held ? (
							<>
								<Button size="sm" variant="destructive" icon={Delete02Icon} onClick={() => dropPost(qc, site, post)}>
									Drop
								</Button>
								{detail.draft ? (
									<Button size="sm" icon={PencilEdit02Icon} title="Edit (E)" onClick={() => void navigate({ to: "/sites/$slug/posts/$postId", params: { slug: site.slug, postId: post.id }, search: { edit: 1 } })}>
										Edit
									</Button>
								) : null}
								<Button
									size="sm"
									variant="primary"
									busy={releasing}
									title="Release (R)"
									onClick={async () => {
										setReleasing(true);
										await releasePost(qc, site, post);
										setReleasing(false);
									}}
								>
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
						) : null}
					</div>
				</div>
			</header>

			<div className="space-y-6 px-8 pb-12 pt-6">
				{held ? <HeldReasons failing={detail.failing} draft={detail.draft} /> : null}
				<ChecksList siteId={site.id} checks={detail.checks} failing={detail.failing} state={post.state} />
				<section aria-labelledby="pane-preview-title">
					<div className="mb-2 flex min-h-6 items-baseline justify-between gap-3">
						<h3 id="pane-preview-title" className="text-callout font-semibold text-foreground">
							Reader preview
						</h3>
						{url && post.url ? (
							<a href={url} target="_blank" rel="noreferrer noopener" className="min-w-0 truncate text-footnote text-link hover:underline">
								{post.url.replace(/^https:\/\//, "")}
							</a>
						) : null}
					</div>
					{detail.draft ? (
						<PostPreview draft={detail.draft} site={site} />
					) : (
						<div className="surface">
							<EmptyState title="No draft yet">{detail.brief ? `The writer has a brief (“${detail.brief.workingTitle}”) and writes it next.` : "The writer hasn't started this post yet."}</EmptyState>
						</div>
					)}
				</section>
			</div>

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
		</article>
	);
}
