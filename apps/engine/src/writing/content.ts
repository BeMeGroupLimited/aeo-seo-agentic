/**
 * Helpers shared by writing, checks, publishing and linking: how a post's
 * brief and draft sit in `posts.content`, a draft's plain text, and how links
 * are classified against the site profile.
 */
import { BriefSchema, DraftSchema, type Brief, type Draft, type SiteProfile } from "@aeo/contracts";
import type { PostRecord } from "../db/repos/posts.ts";

/** Shape of `posts.content`. */
export interface PostContent {
	brief?: Brief;
	draft?: Draft;
	/** Links the engine removed from the writer's output, with why. */
	stripped?: { href: string; reason: string }[];
	/** Linking job: posts that now link here. */
	linking?: { inboundFrom: string[]; at: string };
	[key: string]: unknown;
}

export function briefOf(post: PostRecord): Brief | null {
	const r = BriefSchema.safeParse(post.content.brief);
	return r.success ? r.data : null;
}

export function draftOf(post: PostRecord): Draft | null {
	const r = DraftSchema.safeParse(post.content.draft);
	return r.success ? r.data : null;
}

/** Everything a reader sees, as plain text (for similarity and rule matching). */
export function draftText(d: Draft): string {
	const parts: string[] = [d.title, d.meta.description, d.answer];
	for (const s of d.sections) {
		parts.push(s.heading);
		for (const b of s.blocks) {
			if (b.type === "paragraph" || b.type === "heading" || b.type === "quote") parts.push(b.text);
			else if (b.type === "list") parts.push(...b.items);
		}
	}
	for (const f of d.faq) parts.push(f.question, f.answer);
	for (const t of d.tables) parts.push(t.caption, ...t.columns, ...t.rows.flat());
	return parts.join("\n");
}

export function wordCount(text: string): number {
	return text.trim().split(/\s+/).filter(Boolean).length;
}

export type LinkKind = "internal" | "allowed" | "disallowed" | "invalid";

function hostMatches(host: string, domain: string): boolean {
	return host === domain || host.endsWith(`.${domain}`);
}

/**
 * Classify a link for a site: `internal` (the client's own domain or a
 * root-relative path), `allowed` (an allowed outbound domain or its
 * subdomain), `disallowed`, or `invalid` (not http(s), or unparsable).
 */
export function classifyLink(href: string, profile: Pick<SiteProfile, "domain" | "allowedOutboundDomains">): LinkKind {
	if (/^\/(?!\/)/.test(href)) return "internal";
	let u: URL;
	try {
		u = new URL(href);
	} catch {
		return "invalid";
	}
	if (u.protocol !== "https:" && u.protocol !== "http:") return "invalid";
	if (u.username || u.password) return "invalid";
	const host = u.hostname.toLowerCase();
	if (host === profile.domain || host === `www.${profile.domain}`) return "internal";
	if (profile.allowedOutboundDomains.some((d) => hostMatches(host, d))) return "allowed";
	return "disallowed";
}

/** Bare URLs written into the text (the renderer does not link them, but they must still respect the allowlist). */
export function urlsInText(text: string): string[] {
	return [...text.matchAll(/\bhttps?:\/\/[^\s<>()"']+/gi)].map((m) => m[0].replace(/[.,;:!?]+$/, ""));
}

/** Absolute URL of a link on the client domain (root-relative paths get the domain). */
export function absoluteInternal(href: string, profile: Pick<SiteProfile, "domain">): string {
	return href.startsWith("/") ? `https://${profile.domain}${href}` : href;
}
