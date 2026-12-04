# Testing the engine

Tests drive the engine through the seams in `docs/spec.md` and assert on outcomes (runs, post states, audit rows, spend, HTTP responses), never on prompts or internal calls.

## Run

```sh
pnpm --filter engine test          # starts compose project aeo-test (Postgres 18110, Redis 18111) if needed
pnpm --filter engine test:down     # stop it when you are done
```

The global setup recreates the `aeo_test` database and applies the migrations once per run. Tests never truncate tables: every test creates its own sites, so files run in parallel safely. Dev data (`aeo-dev`) is never touched.

## The harness

```ts
import { createTestEngine } from "./harness.ts";

const t = await createTestEngine({ jobs: [myJob] });   // module jobs are registered too
const site = await t.createSite({ monthlyBudgetUsd: 5 }); // unique domain, starts paused
t.model.script("writer", draftJson);                    // scripted model port
const { run } = await t.runJob({ name: "write", siteId: site.id, idempotencyKey: "day-1" });
expect(run.status).toBe("succeeded");
expect(await t.db.forSite(site.id).posts.list({ state: "drafted" })).toHaveLength(1);
await t.close();
```

What you get back:

- `runJob` the job runner (primary seam). Same key → `deduplicated: true`, no new effects.
- `db.forSite(id)` site-scoped repositories for assertions.
- `model` scripted model: `script(agent | { agent, when }, reply | [replies] | fn)`. `when` matches a substring of the first user message or a predicate. Object replies are sent as JSON; a list is used in order and the last reply repeats; `{ reply: { text, stopReason, usage } }` for full control. Default usage is 1000 in / 500 out tokens ($0.007 on Sonnet 5.5).
- `clock` manual clock (`set`, `advance`); starts 2026-12-01T00:00Z. Runs, budgets and sessions use it.
- `store` in-memory `ContentStore`; `store.get(site, id)` shows what was published.
- `request(path, { method, body, cookie, https })` calls the HTTP API in-process; `login()` returns a session cookie.
- `engine` the full engine (`secrets`, `router`, `sites`, `queue`, ...).

Jobs queued with `ctx.enqueue` are queued only if the current run succeeds, then run inline in order; `runJob` and HTTP calls return once the queue is empty.

## Store contract

`test/contracts/content-store.contract.ts` exports `defineContentStoreContract(name, factory)`. Call it with a factory returning `{ store, site, otherSite, tick, cleanup? }` to prove a new `ContentStore` (the EmDash adapter runs it against a real container).

## Writing a test

- One test per behaviour a user or operator would notice. Name it after that behaviour.
- Use fixtures in `test/fixtures.ts` (test-only jobs, `sampleDraft`).
- Put prompt-injection text in crawled fixtures and assert the output links and claims did not change.
- Keep Vitest at two workers (`vitest.config.ts`); on fedora run through `~/dev/heavy`.

## EmDash adapter (opt-in)

`test/emdash-store.test.ts` runs the store contract suite against a real EmDash, plus a wrong-site-token check and a rendered-page check. It is skipped unless `EMDASH_CONTRACT=1`:

```sh
pnpm spike:up
EMDASH_CONTRACT=1 pnpm --filter engine test test/emdash-store.test.ts
```

It mints an Author and an Admin token by SQL (as `tests/e2e/bootstrap.ts` does) and deletes every post on both spike sites before each contract test. For a copy of the stack on other ports, set `EMDASH_CONTRACT_ENV_FILE`, `EMDASH_CONTRACT_PG_PORT`, `EMDASH_CONTRACT_API` and `EMDASH_CONTRACT_CLIENT_A`/`_B` (see the file header).
