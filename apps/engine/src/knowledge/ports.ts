import { defaultEmbedder, type Embedder } from "./embedder.ts";
import { createPlaywrightRenderer, type Renderer } from "./renderer.ts";

/**
 * The knowledge module's external ports. Production uses the defaults (read
 * from the environment); tests swap them with `configureKnowledge`.
 */
export interface KnowledgePorts {
	embedder: Embedder;
	/** Headless renderer for JS-only pages; null when none is configured. */
	renderer: () => Renderer | null;
	/** HTTP client for crawling and the GitHub API. */
	fetch: typeof fetch;
	/** GitHub REST API base (tests point it at a fake). */
	githubApi: string;
	/** Crawler user agent; the robots.txt token is the part before the slash. */
	userAgent: string;
	env: NodeJS.ProcessEnv;
}

export const CRAWLER_TOKEN = "AeoKnowledgeBot";

function defaults(): KnowledgePorts {
	return {
		embedder: defaultEmbedder(),
		renderer: () => (process.env.RENDERER_WS_URL ? createPlaywrightRenderer({ wsEndpoint: process.env.RENDERER_WS_URL }) : null),
		fetch: globalThis.fetch,
		githubApi: "https://api.github.com",
		userAgent: `${CRAWLER_TOKEN}/1.0 (site knowledge crawler; reads only pages its robots.txt allows)`,
		env: process.env,
	};
}

let current: KnowledgePorts | null = null;

export function knowledgePorts(): KnowledgePorts {
	return (current ??= defaults());
}

/** Override some ports (tests). Call `resetKnowledgePorts()` to go back to the defaults. */
export function configureKnowledge(overrides: Partial<KnowledgePorts>): void {
	current = { ...knowledgePorts(), ...overrides };
}

export function resetKnowledgePorts(): void {
	current = null;
}
