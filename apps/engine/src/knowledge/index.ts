/**
 * Knowledge module: ingests crawl, code and operator notes into knowledge
 * chunks, embeds them and retrieves by query with the trust order
 * human > code > crawl > agent. Agent learnings are stored with
 * evidential=false and are never evidence for claims. The code reader strips
 * secret-like content before anything reaches a model.
 *
 * Public interface (for other modules; `scope` is a job's `ctx.db`):
 *
 *   retrieve(scope, query, { k?, evidenceOnly?, sources?, minSimilarity? }) → RetrievedChunk[]
 *       Best first. Score = cosine similarity + trust boost (human .06, code .04,
 *       crawl .02, agent 0); ties go to the more trusted source. With
 *       `evidenceOnly: true` agent chunks are never returned (facts gate, writer).
 *   similarity(scope, text, against[]) → number[]
 *       Cosine similarity of `text` to each of `against` (originality gate).
 *   embed(texts, kind?) → number[][]   unit vectors from the configured embedder
 *   cosine(a, b) → number
 *   addAgentLearning(scope, text, sourceRef?) → chunk   stored non-evidential
 *
 * Jobs: crawl (weekly), code-read (push to main via POST /api/webhooks/github/:siteId,
 * or run now), brand-pack (on demand / onboarding), knowledge-embed (after notes).
 * HTTP: registerKnowledgeRoutes (src/knowledge/http.ts) under /api/sites/:id/knowledge.
 * Setup rule: assertSetupComplete(db, site) blocks resume until code-read succeeded
 * for a site with a repository (error code setup_incomplete).
 *
 * Ports (src/knowledge/ports.ts), from the environment by default:
 *   EMBEDDER=local|hash (local: bge-small-en-v1.5 in-process, weights cached in
 *   EMBEDDINGS_CACHE_DIR, default ~/.cache/aeo-engine/models; hash under Vitest),
 *   RENDERER_WS_URL (Playwright run-server in the renderer sidecar; unset = no rendering),
 *   KNOWLEDGE_LOCAL_REPO_ROOT (local repos must be under it). Tests call configureKnowledge().
 */
import type { KnowledgeChunk } from "@aeo/contracts";
import type { SiteScope } from "../db/scoped.ts";
import type { JobDefinition } from "../jobs/types.ts";
import { brandPackJob } from "./brand-pack.ts";
import { codeReadJob } from "./code-read.ts";
import { crawlJob } from "./crawl.ts";
import { embedJob } from "./setup.ts";

export { approveBrandPack, editBrandPack, getBrandPack, stripForeignLinks } from "./brand-pack.ts";
export { chunkBlocks, estimateTokens, type Chunk } from "./chunk.ts";
export { classifyFile } from "./code-read.ts";
export { cosine, createHashEmbedder, createLocalEmbedder, EMBEDDING_DIMENSIONS, type Embedder } from "./embedder.ts";
export { extractPage } from "./html.ts";
export { registerKnowledgeRoutes, type KnowledgeRouteDeps } from "./http.ts";
export { configureKnowledge, knowledgePorts, resetKnowledgePorts, type KnowledgePorts } from "./ports.ts";
export { createPlaywrightRenderer, type Renderer } from "./renderer.ts";
export { embed, embedPending, retrieve, similarity, TRUST_BOOST, TRUST_RANK, type RetrievedChunk, type RetrieveOptions } from "./retrieve.ts";
export { parseRobots } from "./robots.ts";
export { scrubSecrets } from "./scrub.ts";
export { assertSetupComplete, enqueueOnboarding, setupBlockers, SetupIncompleteError } from "./setup.ts";

/** Store an agent learning. It is never evidence: `retrieve(..., { evidenceOnly: true })` skips it. */
export function addAgentLearning(scope: SiteScope, text: string, sourceRef: string | null = null): Promise<KnowledgeChunk> {
	return scope.kbChunks.create({ source: "agent", text, sourceRef, evidential: false });
}

export const jobs: JobDefinition[] = [crawlJob, codeReadJob, brandPackJob, embedJob] as unknown as JobDefinition[];
