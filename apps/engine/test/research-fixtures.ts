import type { Keyword } from "@aeo/contracts";
import { createServer, type Server } from "node:http";
import { DISCOVER_MARKER, GAP_MARKER } from "../src/research/prompts.ts";
import type { TestEngine } from "./harness.ts";

/** Distinct words, so two generated questions never look like duplicates of each other. */
const WORDS = (
	"invoices payroll taxes budgets forecasts contracts onboarding inventory shipping returns refunds subscriptions coupons loyalty " +
	"referrals analytics dashboards reporting compliance audits security backups hosting domains email newsletters webinars podcasts " +
	"hiring training mentoring scheduling meetings travel expenses procurement vendors warranties recycling packaging pricing quotes " +
	"estimates deposits leases insurance licensing patents trademarks branding logos fonts colours photography"
).split(" ");

export interface FakeQuestion {
	question: string;
	intent?: string;
	template?: string;
	fit?: number;
	sources?: { url: string; title: string; kind: string }[];
}

/** `n` unrelated questions, each with two sources on different domains. */
export function questions(n: number, offset = 0): FakeQuestion[] {
	return Array.from({ length: n }, (_, i) => {
		const a = WORDS[(offset + i * 2) % WORDS.length]!;
		const b = WORDS[(offset + i * 2 + 1) % WORDS.length]!;
		return {
			question: `What is the best way to handle ${a} and ${b}?`,
			intent: "informational",
			template: "answer",
			// Distinct fits, so scores differ and ranking is observable.
			fit: 0.5 + (((offset + i) * 13) % 37) / 100,
			sources: [
				{ url: `https://www.reddit.com/r/smallbusiness/comments/${a}-${b}`, title: `${a} thread`, kind: "reddit" },
				{ url: `https://forum.example.org/t/${a}-${b}`, title: `${a} forum`, kind: "forum" },
			],
		};
	});
}

export interface GapSpec {
	/** Strong pages answering exactly this question. */
	strong?: number;
	/** Strong pages on a broader topic (not exact). */
	broad?: number;
	competitors?: number;
	/** Forum threads where people ask it. */
	asking?: number;
	own?: boolean;
	note?: string;
}

/** Script the researcher: discovery returns `found` (one list per call), the web check answers per question via `gap`. */
export function scriptResearch(t: TestEngine, site: { profile: { domain: string } }, found: FakeQuestion[] | FakeQuestion[][], gap: (question: string) => GapSpec = () => ({})) {
	const rounds = found.length > 0 && Array.isArray(found[0]) ? (found as FakeQuestion[][]) : [found as FakeQuestion[]];
	t.model.script({ agent: "researcher", when: DISCOVER_MARKER }, rounds.map((qs) => ({ questions: qs })));
	t.model.script({ agent: "researcher", when: GAP_MARKER }, (req) => {
		const first = req.messages[0]!.content;
		const text = typeof first === "string" ? first : JSON.stringify(first);
		const lines = [...text.matchAll(/^(\d+)\. (.+)$/gm)].map((m) => ({ id: Number(m[1]), question: m[2]!.trim() }));
		return {
			assessments: lines.map(({ id, question }) => {
				const g = gap(question);
				const results = [
					...Array.from({ length: g.strong ?? 1 }, (_, i) => ({ url: `https://publisher${i}.example.net/answer`, strongAnswer: true, exact: true, competitor: false, asking: false })),
					...Array.from({ length: g.broad ?? 0 }, (_, i) => ({ url: `https://guide${i}.example.net/guide`, strongAnswer: true, exact: false, competitor: false, asking: false })),
					...Array.from({ length: g.competitors ?? 1 }, (_, i) => ({ url: `https://rival${i}.example.com/faq`, strongAnswer: false, exact: false, competitor: true, asking: false })),
					...Array.from({ length: g.asking ?? 0 }, (_, i) => ({ url: `https://community${i}.example.org/t/${id}`, strongAnswer: false, exact: true, competitor: false, asking: true })),
					...(g.own ? [{ url: `https://${site.profile.domain}/blog/ours`, strongAnswer: true, exact: true, competitor: false, asking: false }] : []),
				];
				return { id, note: g.note ?? "an opening", results };
			}),
		};
	});
}

export function byQuestion(list: Keyword[], text: string): Keyword | undefined {
	return list.find((k) => k.question.toLowerCase().includes(text.toLowerCase()));
}

/** A fake Slack incoming webhook on one of this agent's host ports (18140-18159). */
export async function fakeWebhook(opts: { status?: number } = {}): Promise<{ url: string; bodies: unknown[]; close(): Promise<void> }> {
	const bodies: unknown[] = [];
	const server: Server = createServer((req, res) => {
		let data = "";
		req.on("data", (c) => (data += c));
		req.on("end", () => {
			bodies.push(JSON.parse(data));
			res.statusCode = opts.status ?? 200;
			res.end("ok");
		});
	});
	for (let port = 18140; port <= 18159; port++) {
		const ok = await new Promise<boolean>((resolve) => {
			server.once("error", () => resolve(false));
			server.listen(port, "127.0.0.1", () => resolve(true));
		});
		if (ok) return { url: `http://127.0.0.1:${port}/services/T0/B0/xyz`, bodies, close: () => new Promise((r) => server.close(() => r())) };
	}
	throw new Error("no free port in 18140-18159");
}
