// JSON-LD for reader pages. One @graph per page. Every URL comes from site
// config (siteOrigin, publicUrl), never from the request.
import type { PostView } from "./content-model";
import type { SiteProfile } from "./profile";
import { absoluteUrl, publicUrl, siteOrigin } from "./site";

type Node = Record<string, unknown>;

const iso = (date: Date | null) => (date ? date.toISOString() : undefined);

function organization(profile: SiteProfile): Node {
	const origin = siteOrigin();
	return {
		"@type": "Organization",
		"@id": `${origin}/#organization`,
		name: profile.legalName ?? profile.siteName,
		url: `${origin}/`,
		...(profile.logo.src
			? {
					logo: {
						"@type": "ImageObject",
						url: absoluteUrl(profile.logo.src),
						...(profile.logo.width ? { width: profile.logo.width } : {}),
						...(profile.logo.height ? { height: profile.logo.height } : {}),
					},
				}
			: {}),
	};
}

function blogNode(profile: SiteProfile): Node {
	return {
		"@type": "Blog",
		"@id": `${publicUrl("/")}#blog`,
		name: `${profile.siteName} ${profile.blog.title}`,
		url: publicUrl("/"),
		inLanguage: profile.language,
		publisher: { "@id": `${siteOrigin()}/#organization` },
		...(profile.blog.description ? { description: profile.blog.description } : {}),
	};
}

/** The site path (blog index) as a link target relative to an absolute URL. */
function linkTarget(href: string, pageUrl: string): string {
	return new URL(href, pageUrl).toString();
}

export function postGraph(post: PostView, profile: SiteProfile): Node[] {
	const url = publicUrl(`/${post.slug}`);
	const orgId = `${siteOrigin()}/#organization`;
	const wants = new Set(post.jsonLdTypes);
	const citations = [
		...post.sources.map((source) => ({ "@type": "CreativeWork", name: source.title, url: source.url })),
		...post.blocks.stats
			.filter((stat) => !post.sources.some((source) => source.url === stat.source.url))
			.map((stat) => ({ "@type": "CreativeWork", name: stat.source.title, url: stat.source.url })),
	];
	const unique = citations.filter((item, index) => citations.findIndex((other) => other.url === item.url) === index);

	const graph: Node[] = [
		organization(profile),
		{
			"@type": "WebPage",
			"@id": url,
			url,
			name: post.title,
			inLanguage: profile.language,
			isPartOf: { "@id": `${publicUrl("/")}#blog` },
			breadcrumb: { "@id": `${url}#breadcrumb` },
			// The direct answer is the part a voice assistant should read.
			speakable: { "@type": "SpeakableSpecification", cssSelector: [".answer"] },
		},
		{
			"@type": "BlogPosting",
			"@id": `${url}#article`,
			headline: post.title.slice(0, 110),
			description: post.seo.description ?? post.answer,
			abstract: post.answer,
			url,
			mainEntityOfPage: { "@id": url },
			isPartOf: { "@id": `${publicUrl("/")}#blog` },
			inLanguage: profile.language,
			datePublished: iso(post.publishedAt),
			dateModified: iso(post.updatedAt ?? post.publishedAt),
			author: { "@id": orgId },
			publisher: { "@id": orgId },
			...(unique.length > 0 ? { citation: unique } : {}),
		},
		blogNode(profile),
		{
			"@type": "BreadcrumbList",
			"@id": `${url}#breadcrumb`,
			itemListElement: [
				{ "@type": "ListItem", position: 1, name: profile.blog.title, item: publicUrl("/") },
				{ "@type": "ListItem", position: 2, name: post.title, item: url },
			],
		},
	];

	if (wants.has("FAQPage") && post.faq.length > 0) {
		graph.push({
			"@type": "FAQPage",
			"@id": `${url}#faq`,
			url,
			isPartOf: { "@id": url },
			mainEntity: post.faq.map((item) => ({
				"@type": "Question",
				name: item.question,
				acceptedAnswer: { "@type": "Answer", text: item.answer },
			})),
		});
	}

	const steps = post.blocks.steps[0];
	if (wants.has("HowTo") && steps) {
		graph.push({
			"@type": "HowTo",
			"@id": `${url}#howto`,
			name: post.title,
			description: post.answer,
			url,
			...(steps.totalTime ? { totalTime: steps.totalTime } : {}),
			step: steps.items.map((item, index) => ({
				"@type": "HowToStep",
				position: index + 1,
				name: item.name,
				text: item.text,
				url: `${url}#step-${index + 1}`,
			})),
		});
	}

	const definition = post.blocks.definitions[0];
	if (wants.has("DefinedTerm") && definition) {
		graph.push({
			"@type": "DefinedTerm",
			"@id": `${url}#term`,
			name: definition.term,
			description: definition.text,
			url,
			...(definition.aliases?.length ? { alternateName: definition.aliases } : {}),
			inDefinedTermSet: {
				"@type": "DefinedTermSet",
				"@id": `${publicUrl("/")}#glossary`,
				name: `${profile.siteName} glossary`,
				url: publicUrl("/"),
			},
		});
	}

	const ranking = post.blocks.rankedLists[0];
	if (wants.has("ItemList") && ranking) {
		graph.push({
			"@type": "ItemList",
			"@id": `${url}#list`,
			name: ranking.title ?? post.title,
			itemListOrder: "https://schema.org/ItemListOrderAscending",
			numberOfItems: ranking.items.length,
			itemListElement: ranking.items.map((item, index) => ({
				"@type": "ListItem",
				position: index + 1,
				name: item.name,
				url: item.url ? linkTarget(item.url, url) : `${url}#pick-${index + 1}`,
			})),
		});
	}

	return graph;
}

export function indexGraph(
	profile: SiteProfile,
	posts: Array<{ slug: string; title: string; publishedAt: Date | null }>,
): Node[] {
	const blog = blogNode(profile);
	return [
		organization(profile),
		{
			...blog,
			blogPost: posts.map((post) => ({
				"@type": "BlogPosting",
				"@id": `${publicUrl(`/${post.slug}`)}#article`,
				headline: post.title.slice(0, 110),
				url: publicUrl(`/${post.slug}`),
				datePublished: iso(post.publishedAt),
			})),
		},
		{
			"@type": "BreadcrumbList",
			itemListElement: [{ "@type": "ListItem", position: 1, name: profile.blog.title, item: publicUrl("/") }],
		},
	];
}

export function graphDocument(graph: Node[]): Node {
	return { "@context": "https://schema.org", "@graph": graph };
}
