// Small helpers for the public HTTP seam. Plain fetch, except rawGet, which
// uses node:http so a test can send a forged Host header or an unnormalised
// path exactly as written.
import http from "node:http";

import type { SpikeSite } from "./spike-config.js";

export interface TextResponse {
	status: number;
	contentType: string;
	body: string;
}

export async function get(url: string, headers: Record<string, string> = {}): Promise<TextResponse> {
	const response = await fetch(url, { headers, redirect: "manual" });
	return {
		status: response.status,
		contentType: response.headers.get("content-type") ?? "",
		body: await response.text(),
	};
}

export function rawGet(url: string, headers: Record<string, string> = {}, rawPath?: string): Promise<TextResponse> {
	const target = new URL(url);
	return new Promise((resolve, reject) => {
		const request = http.request(
			{
				host: target.hostname,
				port: target.port,
				method: "GET",
				path: rawPath ?? `${target.pathname}${target.search}`,
				headers,
				setHost: !Object.keys(headers).some((name) => name.toLowerCase() === "host"),
			},
			(response) => {
				let body = "";
				response.setEncoding("utf8");
				response.on("data", (chunk: string) => {
					body += chunk;
				});
				response.on("end", () =>
					resolve({
						status: response.statusCode ?? 0,
						contentType: String(response.headers["content-type"] ?? ""),
						body,
					}),
				);
			},
		);
		request.on("error", reject);
		request.end();
	});
}

export interface ApiResult {
	status: number;
	/** The parsed EmDash envelope ({ success, data | error }), or the raw text. */
	json: any;
}

/** Call a site's EmDash REST API with a bearer token. */
export async function api(
	site: SpikeSite,
	token: string,
	method: string,
	path: string,
	body?: unknown,
): Promise<ApiResult> {
	const response = await fetch(`${site.apiBase}${path}`, {
		method,
		headers: {
			Authorization: `Bearer ${token}`,
			...(body === undefined ? {} : { "Content-Type": "application/json" }),
		},
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	const text = await response.text();
	let json: unknown = text;
	try {
		json = JSON.parse(text);
	} catch {
		// Non-JSON body (for example a proxy 404); keep the text.
	}
	return { status: response.status, json };
}

export function canonicalOf(html: string): string | undefined {
	return /<link\b[^>]*\brel="canonical"[^>]*\bhref="([^"]+)"/.exec(html)?.[1];
}

export function ogUrlOf(html: string): string | undefined {
	return /<meta\b[^>]*\bproperty="og:url"[^>]*\bcontent="([^"]+)"/.exec(html)?.[1];
}

export function jsonLdOf(html: string): any[] {
	const blocks = [...html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)];
	return blocks.map((match) => JSON.parse(match[1]));
}

/** Every node in every JSON-LD block, flattening @graph. */
export function jsonLdNodes(html: string): any[] {
	return jsonLdOf(html).flatMap((block) => (Array.isArray(block["@graph"]) ? block["@graph"] : [block]));
}

/** Root-relative href/src values in the page (links and assets on the client domain). */
export function rootRelativeUrls(html: string): string[] {
	return [...html.matchAll(/\b(?:href|src)="(\/[^"]*)"/g)].map((match) => match[1]);
}

export function sitemapLocs(xml: string): string[] {
	return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) =>
		match[1].replaceAll("&amp;", "&").replaceAll("&lt;", "<").replaceAll("&gt;", ">"),
	);
}

/** Map a public client-domain URL to this machine's client proxy (stands in for DNS). */
export function viaClientProxy(site: SpikeSite, publicUrl: string): string {
	if (!publicUrl.startsWith(`${site.origin}/`)) {
		throw new Error(`${publicUrl} is not on ${site.origin}`);
	}
	return `${site.clientUrl}${publicUrl.slice(site.origin.length)}`;
}

/** All post URLs in a site's sitemap, following the sitemap index through the client proxy. */
export async function sitemapPostUrls(site: SpikeSite, headers: Record<string, string> = {}): Promise<{
	indexLocs: string[];
	postLocs: string[];
}> {
	const index = await get(`${site.clientUrl}/blog/sitemap.xml`, headers);
	if (index.status !== 200) throw new Error(`sitemap.xml returned ${index.status}`);
	const indexLocs = sitemapLocs(index.body);
	const postLocs: string[] = [];
	for (const loc of indexLocs) {
		const child = await get(viaClientProxy(site, loc), headers);
		if (child.status === 200) postLocs.push(...sitemapLocs(child.body));
	}
	return { indexLocs, postLocs };
}

/** Portable Text body with one paragraph. */
export function paragraph(text: string): unknown[] {
	return [
		{
			_type: "block",
			_key: "p1",
			style: "normal",
			markDefs: [],
			children: [{ _type: "span", _key: "s1", text, marks: [] }],
		},
	];
}
