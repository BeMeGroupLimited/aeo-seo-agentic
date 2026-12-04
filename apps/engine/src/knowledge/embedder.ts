import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";

/**
 * Embedder port. The `kb_chunks.embedding` column is vector(384), so every
 * embedder must return 384 dimensions; a model with other dimensions needs a
 * new migration (and re-embedding happens automatically, keyed by `id`).
 */
export interface Embedder {
	/** Stored with each embedding; chunks embedded by another id are re-embedded. */
	readonly id: string;
	readonly dimensions: number;
	/** Unit-length vectors. `query` and `document` may be encoded differently (bge adds a query prefix). */
	embed(texts: string[], kind: "query" | "document"): Promise<number[][]>;
}

export const EMBEDDING_DIMENSIONS = 384;

const LOCAL_MODEL = "Xenova/bge-small-en-v1.5";
const BGE_QUERY_PREFIX = "Represent this sentence for searching relevant passages: ";

/** Where the local model's weights are cached (downloaded from Hugging Face on first use). */
export function embeddingsCacheDir(env: NodeJS.ProcessEnv = process.env): string {
	return env.EMBEDDINGS_CACHE_DIR || path.join(os.homedir(), ".cache", "aeo-engine", "models");
}

/**
 * Default embedder: bge-small-en-v1.5 (384 dims, int8 ONNX, about 34 MB) run
 * in-process with @huggingface/transformers on onnxruntime-node. Loaded on
 * first use (about 200 MB RSS idle, about 400 MB while embedding batches of
 * 8 chunks). Weights are cached in EMBEDDINGS_CACHE_DIR.
 */
export function createLocalEmbedder(opts: { cacheDir?: string; threads?: number } = {}): Embedder {
	type Extractor = (texts: string[], o: { pooling: "cls"; normalize: true }) => Promise<{ tolist(): number[][] }>;
	let loading: Promise<Extractor> | null = null;
	const load = () =>
		(loading ??= (async () => {
			const { env, pipeline } = await import("@huggingface/transformers");
			env.cacheDir = opts.cacheDir ?? embeddingsCacheDir();
			env.allowLocalModels = false;
			const extractor = await pipeline("feature-extraction", LOCAL_MODEL, {
				dtype: "q8",
				// The CPU arena keeps peak activation memory forever (measured 1.25 GB peak RSS with it, about 0.4 GB without).
				session_options: { intraOpNumThreads: opts.threads ?? 2, interOpNumThreads: 1, enableCpuMemArena: false },
			});
			return extractor as unknown as Extractor;
		})().catch((e) => {
			loading = null;
			throw e;
		}));

	return {
		id: `local:${LOCAL_MODEL}:q8`,
		dimensions: EMBEDDING_DIMENSIONS,
		async embed(texts, kind) {
			if (texts.length === 0) return [];
			const extractor = await load();
			const out: number[][] = [];
			for (let i = 0; i < texts.length; i += 8) {
				const batch = texts.slice(i, i + 8).map((t) => (kind === "query" ? BGE_QUERY_PREFIX + t : t));
				const res = await extractor(batch, { pooling: "cls", normalize: true });
				out.push(...res.tolist());
			}
			return out;
		},
	};
}

/**
 * Deterministic test embedder: hashed bag of words and word pairs. Similar
 * wording gives similar vectors, identical text gives identical vectors. It is
 * the default under Vitest and with EMBEDDER=hash; never use it in production.
 */
export function createHashEmbedder(): Embedder {
	const slot = (token: string) => {
		const h = createHash("sha1").update(token).digest();
		return { index: h.readUInt32BE(0) % EMBEDDING_DIMENSIONS, sign: h[4]! & 1 ? 1 : -1 };
	};
	const one = (text: string) => {
		const v = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
		const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
		const tokens = [...words, ...words.slice(1).map((w, i) => `${words[i]}_${w}`)];
		for (const t of tokens) {
			const { index, sign } = slot(t);
			v[index]! += sign;
		}
		const norm = Math.hypot(...v) || 1;
		return v.map((x) => x / norm);
	};
	return {
		id: "hash:v1",
		dimensions: EMBEDDING_DIMENSIONS,
		async embed(texts) {
			return texts.map(one);
		},
	};
}

export function cosine(a: readonly number[], b: readonly number[]): number {
	let dot = 0;
	let na = 0;
	let nb = 0;
	for (let i = 0; i < a.length; i++) {
		dot += a[i]! * b[i]!;
		na += a[i]! * a[i]!;
		nb += b[i]! * b[i]!;
	}
	return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** EMBEDDER=local|hash; the default is local, or hash under Vitest. */
export function defaultEmbedder(env: NodeJS.ProcessEnv = process.env): Embedder {
	const kind = env.EMBEDDER ?? (env.VITEST ? "hash" : "local");
	if (kind === "hash") return createHashEmbedder();
	if (kind === "local") return createLocalEmbedder();
	throw new Error(`unknown EMBEDDER "${kind}" (use local or hash)`);
}
