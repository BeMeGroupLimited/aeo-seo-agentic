import type { Site } from "@aeo/contracts";
import { lstat, open, readdir, realpath } from "node:fs/promises";
import path from "node:path";
import { EngineError } from "../errors.ts";
import type { SiteSecrets } from "../secrets/index.ts";
import { knowledgePorts } from "./ports.ts";

/** Read-only view of a site's code repository. */
export interface RepoSource {
	/** Commit sha (GitHub) or `local`. */
	ref: string;
	label: string;
	list(): Promise<{ path: string; size: number }[]>;
	read(file: string, maxBytes: number): Promise<Buffer>;
}

export class RepoError extends EngineError {
	constructor(code: string, message: string, retryable = false) {
		super(code, message, { httpStatus: 400, retryable });
	}
}

/** Directories never walked (dependencies, build output, VCS, caches). */
export const SKIP_DIRS = new Set([
	"node_modules", ".git", ".hg", ".svn", "dist", "build", "out", ".next", ".nuxt", ".svelte-kit", ".astro", ".output", ".vercel", ".netlify",
	".turbo", ".cache", "coverage", "vendor", "tmp", "temp", ".idea", ".vscode", "test-results", "playwright-report", "storybook-static", "__snapshots__",
	".venv", "venv", "__pycache__", "target", ".gradle", "Pods", ".expo", "android", "ios",
]);
const MAX_ENTRIES = 30_000;

export function createLocalRepoSource(root: string, env: NodeJS.ProcessEnv): RepoSource {
	return {
		ref: "local",
		label: `local:${root}`,
		async list() {
			if (env.NODE_ENV === "production") throw new RepoError("local_repo_refused", "a local repository path is for development only and is refused in production");
			let real: string;
			try {
				real = await realpath(root);
			} catch {
				throw new RepoError("repo_not_found", `local repository ${root} does not exist on the worker`);
			}
			const allowedRoot = env.KNOWLEDGE_LOCAL_REPO_ROOT;
			if (allowedRoot) {
				const base = await realpath(allowedRoot).catch(() => path.resolve(allowedRoot));
				if (real !== base && !real.startsWith(base + path.sep)) throw new RepoError("local_repo_refused", `local repositories must be under ${allowedRoot}`);
			}
			const out: { path: string; size: number }[] = [];
			const walk = async (dir: string, rel: string, depth: number) => {
				if (depth > 12 || out.length >= MAX_ENTRIES) return;
				const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
				for (const e of entries) {
					if (out.length >= MAX_ENTRIES) return;
					const relPath = rel ? `${rel}/${e.name}` : e.name;
					// Symlinks are never followed: they could point outside the checkout.
					if (e.isSymbolicLink()) continue;
					if (e.isDirectory()) {
						if (!SKIP_DIRS.has(e.name)) await walk(path.join(dir, e.name), relPath, depth + 1);
					} else if (e.isFile()) {
						const st = await lstat(path.join(dir, e.name)).catch(() => null);
						if (st) out.push({ path: relPath, size: st.size });
					}
				}
			};
			await walk(real, "", 0);
			return out;
		},
		async read(file, maxBytes) {
			const real = await realpath(root);
			const full = path.resolve(real, file);
			if (!full.startsWith(real + path.sep)) throw new RepoError("repo_path_escape", "file is outside the repository");
			const fh = await open(full, "r");
			try {
				const buf = Buffer.alloc(maxBytes);
				const { bytesRead } = await fh.read(buf, 0, maxBytes, 0);
				return buf.subarray(0, bytesRead);
			} finally {
				await fh.close();
			}
		},
	};
}

/** https://github.com/<owner>/<repo>(.git) → owner, repo */
export function parseGithubUrl(url: string): { owner: string; repo: string } {
	const m = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(url);
	if (!m) throw new RepoError("repo_url_invalid", "GitHub repository URL must look like https://github.com/<owner>/<repo>");
	return { owner: m[1]!, repo: m[2]! };
}

/** GitHub over the REST API with the site's read-only token (secret `github-token`). */
export async function createGithubRepoSource(url: string, secrets: SiteSecrets): Promise<RepoSource> {
	const { owner, repo } = parseGithubUrl(url);
	const token = await secrets.reveal("github-token");
	if (!token) throw new RepoError("repo_token_missing", "store a read-only GitHub token first (PUT /api/sites/:id/secrets/github-token)");
	const { fetch, githubApi } = knowledgePorts();
	const api = async (p: string) => {
		const res = await fetch(`${githubApi}/repos/${owner}/${repo}${p}`, {
			headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "aeo-knowledge" },
			signal: AbortSignal.timeout(30_000),
		});
		if (res.status === 401 || res.status === 403) throw new RepoError("repo_forbidden", `GitHub refused the token (${res.status})`);
		if (res.status === 404) throw new RepoError("repo_not_found", "GitHub repository not found (or the token cannot see it)");
		if (!res.ok) throw new RepoError("repo_unavailable", `GitHub API ${res.status}`, res.status >= 500 || res.status === 429);
		return res.json() as Promise<Record<string, unknown>>;
	};
	const info = await api("");
	const branch = String(info.default_branch ?? "main");
	const head = await api(`/branches/${encodeURIComponent(branch)}`);
	const sha = String((head.commit as { sha?: string } | undefined)?.sha ?? "");
	if (!/^[0-9a-f]{40}$/.test(sha)) throw new RepoError("repo_unavailable", "could not read the default branch head");
	const tree = (await api(`/git/trees/${sha}?recursive=1`)) as { tree?: { path: string; type: string; size?: number; sha: string }[]; truncated?: boolean };
	const blobs = new Map<string, string>();
	const files = (tree.tree ?? [])
		.filter((e) => e.type === "blob")
		.filter((e) => !e.path.split("/").some((part) => SKIP_DIRS.has(part)))
		.map((e) => {
			blobs.set(e.path, e.sha);
			return { path: e.path, size: e.size ?? 0 };
		});
	return {
		ref: sha,
		label: `github:${owner}/${repo}@${branch}`,
		async list() {
			return files;
		},
		async read(file, maxBytes) {
			const blob = blobs.get(file);
			if (!blob) throw new RepoError("repo_path_escape", "file is not in the repository tree");
			const res = (await api(`/git/blobs/${blob}`)) as { content?: string; encoding?: string };
			const buf = res.encoding === "base64" ? Buffer.from(res.content ?? "", "base64") : Buffer.from(res.content ?? "", "utf8");
			return buf.subarray(0, maxBytes);
		},
	};
}

export async function repoSourceFor(site: Site, secrets: SiteSecrets): Promise<RepoSource> {
	const repo = site.profile.repo;
	if (repo.provider === "none") throw new RepoError("repo_not_configured", "the site has no repository");
	if (!repo.connected) throw new RepoError("repo_not_connected", "connect the repository first (PUT /api/sites/:id/knowledge/repo)");
	if (repo.provider === "local") {
		if (!repo.path) throw new RepoError("repo_not_configured", "the local repository has no path");
		return createLocalRepoSource(repo.path, knowledgePorts().env);
	}
	if (!repo.url) throw new RepoError("repo_not_configured", "the GitHub repository has no URL");
	return createGithubRepoSource(repo.url, secrets);
}
