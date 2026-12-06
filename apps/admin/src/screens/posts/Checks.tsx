/**
 * Why a post is held, and the five checks.
 * - HeldReasons: the failing checks in full, in a hairline panel with a small warning glyph
 *   at the top of a held post. It is the reason the operator is here, so it reads first.
 * - ChecksList: all five checks as a compact property list, each with its result in words.
 */
import { GATES, type CheckRecord, type Draft, type GateResult, type PostState } from "@aeo/contracts";
import { Alert02Icon, CancelCircleIcon, CheckmarkCircle02Icon, Clock01Icon } from "@hugeicons/core-free-icons";
import { useQuery } from "@tanstack/react-query";
import { Group } from "@/components/ui/group";
import { Icon } from "@/components/ui/icon";
import { Status } from "@/components/ui/status";
import { api } from "@/lib/api";
import { keys } from "@/lib/queries";
import { factsByClaim, GATE_LABEL, gateShort, reasonText } from "@/lib/words";

export function HeldReasons({ failing, draft, compact }: { failing: GateResult[]; draft: Draft | null; compact?: boolean }) {
	const title = failing.length === 1 ? `Held by the ${GATE_LABEL[failing[0]!.gate].toLowerCase()} check` : failing.length ? `Held by ${failing.length} checks` : "Held for review";
	return (
		<section aria-labelledby="held-title" className={compact ? "surface p-3.5" : "surface p-4"}>
			<div className="flex items-start gap-2.5">
				<Icon icon={Alert02Icon} size={16} strokeWidth={1.9} className="mt-0.5 shrink-0 text-warning" />
				<div className="min-w-0 max-w-[68ch] flex-1">
					<h2 id="held-title" className="text-body font-semibold text-foreground">
						{title}
					</h2>
					<p className="mt-0.5 text-callout text-muted-foreground">{compact ? "Fix these in the draft, then save." : "Fix the draft and release it, or drop it."}</p>
					{failing.length ? (
						<ul className="mt-3 space-y-3 border-t border-separator pt-3">
							{failing.map((f) => (
								<li key={f.gate}>
									<p className="text-callout font-medium text-warning">
										{GATE_LABEL[f.gate]} · {gateShort(f)}
									</p>
									<Reasons result={f} draft={draft} />
								</li>
							))}
						</ul>
					) : null}
				</div>
			</div>
		</section>
	);
}

function Reasons({ result: f, draft }: { result: GateResult; draft: Draft | null }) {
	if (f.gate === "facts")
		return (
			<ol className="mt-1.5 space-y-2">
				{factsByClaim(f.reasons, draft?.claims).map((cl, i) => (
					<li key={i} className="text-callout">
						{cl.text ? <p className="text-foreground">“{cl.text}”</p> : null}
						<p className="text-muted-foreground">{cl.problems.join(" ")}</p>
					</li>
				))}
			</ol>
		);
	const summary = f.gate === "review" ? f.reasons[0]?.detail?.summary : null;
	return (
		<>
			<ul className="mt-1 space-y-0.5">
				{f.reasons.map((r, i) => (
					<li key={i} className="text-callout text-foreground">
						{reasonText(r)}
					</li>
				))}
			</ul>
			{typeof summary === "string" ? <p className="mt-2 text-callout text-muted-foreground">The reviewer: “{summary}”</p> : null}
		</>
	);
}

export function ChecksList({ siteId, checks, failing, state }: { siteId: string; checks: CheckRecord[]; failing: GateResult[]; state: PostState }) {
	if (checks.length === 0)
		return (
			<Group title="Checks" titleId="checks-title">
				<p className="px-3.5 py-3 text-callout text-muted-foreground">{state === "approved" || state === "briefed" || state === "drafted" ? "The checks run once the draft is written." : "No checks were recorded for this post."}</p>
			</Group>
		);
	const byGate = new Map(checks.map((c) => [c.gate, c]));
	const failed = new Map(failing.map((f) => [f.gate, f]));
	// A live (or since unpublished) post with a failed check went live by an operator's release.
	const overridden = state === "published" || state === "refreshed" || state === "unpublished";
	return (
		<Group title="Checks" titleId="checks-title">
			<ul>
				{GATES.map((g) => {
					const c = byGate.get(g);
					const f = failed.get(g);
					return (
						<li key={g} className="relative flex min-h-10 items-center gap-2.5 px-3.5 py-2 before:absolute before:inset-x-0 before:start-10 before:top-0 before:h-px before:bg-separator first:before:hidden">
							<Icon icon={!c ? Clock01Icon : f ? CancelCircleIcon : CheckmarkCircle02Icon} size={16} strokeWidth={1.9} className={!c ? "text-muted-foreground" : f ? "text-warning" : "text-success"} />
							<span className="min-w-0 flex-1 text-callout text-foreground">{GATE_LABEL[g]}</span>
							{!c ? (
								<Status>Not run</Status>
							) : f ? (
								<Status tone="warning">{overridden ? `${gateShort(f)}, released` : gateShort(f)}</Status>
							) : (
								<span className="flex items-center gap-2">
									{g === "review" && c.runId ? <ReviewScore siteId={siteId} runId={c.runId} /> : null}
									{/* Passing is the normal case: the green tick carries it, the word stays quiet. */}
									<span className="text-footnote text-muted-foreground">Passed</span>
								</span>
							)}
						</li>
					);
				})}
			</ul>
		</Group>
	);
}

/**
 * A passed review's score from the run that checked it: "8.1/10", or "6 → 8.1/10" when the
 * one self-revision lifted it. Nothing when the run has no score (a release skips the model checks).
 */
function ReviewScore({ siteId, runId }: { siteId: string; runId: string }) {
	const q = useQuery({ queryKey: keys.run(siteId, runId), queryFn: () => api.run(siteId, runId), staleTime: Infinity });
	const out = (q.data?.run.output ?? null) as { attempts?: { reviewScore?: number | null }[]; revision?: { kept?: string; fromScore?: number | null; toScore?: number | null } | null } | null;
	const scores = (out?.attempts ?? []).map((a) => a.reviewScore).filter((n): n is number => typeof n === "number");
	if (scores.length === 0) return null;
	const rev = out?.revision;
	const revised = rev?.kept === "revised" && typeof rev.fromScore === "number" && typeof rev.toScore === "number";
	const label = revised ? `${rev.fromScore} → ${rev.toScore}/10` : `${scores[scores.length - 1]}/10`;
	return (
		<span className="tabular text-footnote text-muted-foreground" title={revised ? "Revised once from the reviewer's notes, then checked again" : "Review score"}>
			{label}
		</span>
	);
}
