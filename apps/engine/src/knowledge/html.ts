import { HTMLElement, NodeType, parse, type Node } from "node-html-parser";

/**
 * Readable-text extraction from a page. Crawled HTML is untrusted data: it is
 * parsed, never executed (rendering happens only in the sidecar browser), and
 * its text is stored as data.
 */
export type Block = { kind: "heading"; level: number; text: string } | { kind: "text"; text: string };

export interface ExtractedPage {
	title: string;
	description: string;
	/** Absolute canonical URL, if the page declares one. */
	canonical: string | null;
	/** Main content as headings and paragraphs, in document order. */
	blocks: Block[];
	/** Absolute http(s) link targets (all origins; the crawler filters). */
	links: string[];
	/** Characters of readable text in `blocks`. */
	textLength: number;
	/** True when the page asks not to be indexed (meta robots noindex). */
	noindex: boolean;
}

const SKIP = new Set(["script", "style", "noscript", "template", "svg", "canvas", "iframe", "object", "embed", "form", "button", "select", "nav", "aside", "dialog"]);
const PAGE_CHROME = new Set(["header", "footer"]);
const BLOCK = new Set([
	"p", "div", "section", "article", "main", "li", "ul", "ol", "dl", "dt", "dd", "table", "thead", "tbody", "tr", "td", "th",
	"blockquote", "pre", "figure", "figcaption", "br", "hr", "header", "footer", "address", "details", "summary", "caption",
]);
const HEADING = /^h([1-6])$/;

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

function absolute(href: string | undefined, base: string): string | null {
	if (!href) return null;
	try {
		const u = new URL(href.trim(), base);
		if (u.protocol !== "http:" && u.protocol !== "https:") return null;
		u.hash = "";
		return u.toString();
	} catch {
		return null;
	}
}

export function extractPage(html: string, url: string): ExtractedPage {
	const doc = parse(html, { comment: false, blockTextElements: { script: false, noscript: false, style: false, pre: true } });
	const meta = (name: string) =>
		doc.querySelector(`meta[name="${name}"]`)?.getAttribute("content") ?? doc.querySelector(`meta[property="${name}"]`)?.getAttribute("content") ?? "";
	const title = clean(doc.querySelector("title")?.text ?? "") || clean(meta("og:title"));
	const description = clean(meta("description") || meta("og:description"));
	const canonical = absolute(doc.querySelector('link[rel="canonical"]')?.getAttribute("href"), url);
	const noindex = /\bnoindex\b/i.test(meta("robots"));

	const links: string[] = [];
	for (const a of doc.querySelectorAll("a[href]")) {
		const abs = absolute(a.getAttribute("href"), url);
		if (abs) links.push(abs);
	}

	const root = doc.querySelector("main") ?? doc.querySelector("article") ?? doc.querySelector('[role="main"]') ?? doc.querySelector("body") ?? doc;
	const rootIsBody = root.tagName?.toLowerCase() === "body" || root === doc;

	const blocks: Block[] = [];
	let buffer = "";
	const flush = () => {
		const t = clean(buffer);
		buffer = "";
		if (t) blocks.push({ kind: "text", text: t });
	};
	const walk = (node: Node) => {
		if (node.nodeType === NodeType.TEXT_NODE) {
			buffer += ` ${node.text}`;
			return;
		}
		if (!(node instanceof HTMLElement)) return;
		const tag = node.tagName?.toLowerCase() ?? "";
		if (SKIP.has(tag)) return;
		if (node.getAttribute("aria-hidden") === "true" || node.getAttribute("hidden") !== undefined) return;
		if (rootIsBody && PAGE_CHROME.has(tag)) return;
		const h = HEADING.exec(tag);
		if (h) {
			flush();
			const text = clean(node.text);
			if (text) blocks.push({ kind: "heading", level: Number(h[1]), text });
			return;
		}
		const isBlock = BLOCK.has(tag);
		if (isBlock) flush();
		for (const child of node.childNodes) walk(child);
		if (isBlock) flush();
	};
	walk(root);
	flush();

	// Drop exact repeats within a page (SPA shells repeat menus and cards).
	const seen = new Set<string>();
	const unique = blocks.filter((b) => {
		const key = `${b.kind}:${b.text.toLowerCase()}`;
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
	const textLength = unique.reduce((n, b) => n + b.text.length, 0);
	return { title, description, canonical, blocks: unique, links, textLength, noindex };
}
