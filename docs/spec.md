# Spec: AEO/SEO agentic engine (v1)

Status: ready-for-agent · Written 2026-12-04 · Background and decision history: `docs/overview.md`

## Domain glossary

These are the terms used below and in the code.

- **Site:** one client website connected to the engine (BeMe, Coinfiliate, …). Every other record belongs to exactly one site.
- **Site profile:** the data that makes a site different. That covers domain, path (default `/blog`), framework, theme, calls to action, allowed outbound domains, forbidden claims/topics, time zone, daily cap and monthly budget. Everything client-specific is profile data, never code.
- **Knowledge chunk:** one retrievable piece of knowledge about a site, with a **source** (`human`, `code`, `crawl`, `agent`). Trust order: human > code > crawl > agent.
- **Keyword candidate:** a question or keyword found by research, with volume, difficulty, AI-gap score, intent and proposed template.
- **Brief:** the plan for one post: template, outline, target links, knowledge chunks to use.
- **Draft:** the writer's output as structured blocks (never HTML).
- **Post:** a draft's lifecycle record, from approval to publication and later refresh, merge or noindex.
- **Gate / check:** one of the five automatic tests a draft must pass (facts, rules, original, structure, review).
- **Held:** a post that failed a gate and waits for a person.
- **Store:** where published posts live and are rendered. In v1 that is one EmDash instance per site, behind the `ContentStore` interface.
- **Run:** one job execution, with its model usage and cost.
- **Citation:** one observation of whether an AI answer engine names or links the site for a tracked prompt.
- **Operator:** a KDI staff member who uses the admin.
- **Hookup level:** how a site shows the engine's pages: A subdomain, B path rewrite (default), C framework package (later).

## Problem Statement

KDI's clients, BeMe first and Coinfiliate next, need steady, high-quality content that ranks in search (SEO) and that AI assistants such as ChatGPT, Perplexity, Gemini and Google AI Overviews quote (AEO). Writing and maintaining that content by hand every day is too slow and too costly.

Each client runs a different web stack: BeMe is a Vite single-page app, Coinfiliate is Next.js, and future clients may use anything. KDI does not want a different system per client, and it does not want to change a client's codebase every time a page is added. BeMe also shows the crawler problem: its existing blog renders in the browser, so AI crawlers that do not run JavaScript see empty pages.

KDI needs one engine that works for any client stack and needs no client code change per post. Its pages must be fully readable by search engines and AI crawlers. Humans keep control of the topics, and the engine does the rest safely.

## Solution

A standalone, internal, multi-tenant engine (an internal SaaS) run by KDI:

- **Learns** each site from the live site, its codebase (read-only) and operator notes.
- **Researches** keywords and questions weekly and ranks candidates.
- **Lets an operator approve keywords.** This is the only manual step.
- **Writes posts daily** with AI agents (Claude Sonnet 5.5 via a model router).
- **Checks every draft** with five automatic gates. Failures go to a human queue.
- **Publishes** passing posts into that site's own EmDash instance.
- **Serves pages from the client's domain.** The client site connects once, usually with one rewrite rule (`/blog/*` → engine). Readers and crawlers get fully server-rendered pages with schema markup, a sitemap and a canonical URL on the client's own domain.
- **Measures** search performance, AI citations and sign-ups, then refreshes, merges or hides weak posts.
- **Stays safe and bounded:** per-site budgets, daily caps, a pause switch, one-click unpublish, an audit log, encrypted secrets, and crawled text treated as data only.

## User Stories

### Operator: sites and setup

1. As an operator, I want to add a site by entering its URL, so that onboarding a client starts from one input.
2. As an operator, I want the engine to crawl the site on setup, so that the knowledge base is seeded without manual copying.
3. As an operator, I want the engine to draft a brand pack from the crawl (positioning, audience, competitors, voice, claims), so that I edit instead of writing from scratch.
4. As an operator, I want to edit and approve the brand pack, so that human-written facts override anything crawled.
5. As an operator, I want to connect the site's GitHub repository read-only, so that the engine knows what the product really does.
6. As an operator, I want setup to block until a repository is connected when the site has one, so that posts never promise features that do not exist.
7. As an operator, I want to onboard a site without a repository by using the crawl and a CMS export, so that no-code clients are not shut out.
8. As an operator, I want to set the site's path (default `/blog`), so that each site chooses where posts live.
9. As an operator, I want to set the site's theme (logo, colours, fonts, header and footer links), so that the blog looks native without custom code.
10. As an operator, I want to set the site's calls to action and target pages, so that every post drives a real conversion.
11. As an operator, I want to set the allowed outbound domains, so that posts never link anywhere unapproved.
12. As an operator, I want to set forbidden claims and topics per site, so that legal and brand risks are blocked automatically.
13. As an operator, I want to set the site's time zone, daily post cap and monthly budget, so that the engine runs at a controlled pace and cost.
14. As an operator, I want to connect Search Console and GA4 for the site, so that the engine can measure results.
15. As an operator, I want the setup screen to show the exact one-time hookup snippet for the site's framework or host, so that the client's developer can connect in minutes.
16. As an operator, I want a "verify hookup" action that fetches a test page through the client's domain, so that I know the rewrite, canonical and sitemap work before going live.
17. As an operator, I want a new site to start paused, so that nothing publishes until I switch it on.

### Operator: knowledge

18. As an operator, I want to add facts and notes to a site's knowledge in the admin, so that I can correct or extend what the engine knows.
19. As an operator, I want to see each knowledge chunk's source and date, so that I can trust or fix it.
20. As an operator, I want the engine to re-crawl weekly and re-read code on each merge to the main branch, so that knowledge stays current.
21. As an operator, I want agent learnings stored separately and never used as evidence for claims, so that guesses never become "facts" in posts.

### Operator: research and approval

22. As an operator, I want 15 to 25 ranked keyword candidates per site each week, so that I have a focused list to approve.
23. As an operator, I want each candidate to show the question, intent, volume, difficulty, AI-gap score and proposed template, so that I can judge it quickly.
24. As an operator, I want to approve, reject or edit a candidate in one click, so that the weekly approval takes under five minutes.
25. As an operator, I want a Slack notification when a new batch is ready, so that I do not need to remember to check.
26. As an operator, I want approved keywords to form a backlog that the daily writer consumes, so that writing never waits on me.
27. As an operator, I want rejected keywords remembered, so that research does not propose them again.

### Operator: content, checks and control

28. As an operator, I want drafts that fail a gate to appear in a held queue with the failing gate and reasons, so that I can fix or drop them.
29. As an operator, I want to edit a held post and release it, so that good content is not lost to a fixable issue.
30. As an operator, I want a daily summary of what went live, what was held and what it cost, so that I can review without logging in daily.
31. As an operator, I want one-click unpublish for any post, so that I can remove a bad page immediately.
32. As an operator, I want a pause switch per site, so that I can stop all publishing for a client instantly.
33. As an operator, I want merge and noindex actions from the feedback loop to show in the digest with an undo, so that destructive changes are reversible.
34. As an operator, I want an audit log of every publish, unpublish, merge and noindex with its run, so that I can always explain why a page changed.
35. As an operator, I want to see each site's spend against its budget, so that costs never surprise me.
36. As an operator, I want the engine to stop model calls for a site when its budget is reached and alert me, so that a runaway job cannot overspend.

### Operator: measurement

37. As an operator, I want per-post impressions, clicks, position and CTR from Search Console, so that I can see what ranks.
38. As an operator, I want weekly AI-citation results for 30 to 50 tracked prompts per site, so that I can see AEO progress.
39. As an operator, I want sign-ups attributed to posts through tracking tags, so that content is tied to business results.
40. As an operator, I want questions where competitors are cited and we are not to rise in research priority, so that effort goes where AEO gaps are.

### Client stakeholder

41. As a client stakeholder, I want a read-only weekly report (posts published, rankings, citations, sign-ups), so that I see the value without operating the engine.
42. As a client stakeholder, I want posts on my own domain, in my brand's look, so that the content builds my site's authority.
43. As a client stakeholder, I want to export all my posts at any time, so that I am never locked in.

### Client developer

44. As a client developer, I want to connect my site with one rewrite rule on my host or framework, so that integration takes minutes and touches no app logic.
45. As a client developer, I want new posts to never require a commit, build or deploy on my side, so that my release process is unaffected.
46. As a client developer, I want clear robots.txt and sitemap lines to add, so that search engines and AI crawlers find the posts.
47. As a client developer on a client-only app (for example Vite), I want the rewrite to deliver fully server-rendered HTML, so that crawlers that do not run JavaScript can read it.

### Readers and crawlers

48. As a reader, I want posts to load fast on the client's domain and match its look, so that the experience feels native.
49. As a reader, I want each answer page to give a direct 40 to 60 word answer first, so that I get what I came for immediately.
50. As an AI crawler, I want fully rendered HTML with schema markup and a canonical URL, so that I can understand and cite the page.
51. As a search engine, I want a sitemap of all live posts on the client's domain, so that new posts are discovered quickly.

### Engine and developer (system)

52. As the engine, I want every agent output validated against a schema with one retry, so that malformed output never reaches publishing.
53. As the engine, I want every factual claim in a draft mapped to supporting knowledge chunks, so that unsupported claims fail the facts gate.
54. As the engine, I want to treat crawled and third-party text strictly as data, so that injected instructions cannot steer an agent.
55. As the engine, I want every job idempotent with retry and backoff, so that restarts and failures never duplicate posts.
56. As the engine, I want a nightly linking job that adds links from older posts to new ones, so that topical authority builds over time.
57. As the engine, I want a weekly refresh job that rewrites titles of low-CTR posts, refreshes declining posts and merges or noindexes dead ones, so that the site's content stays strong.
58. As a developer, I want all client-specific behaviour driven by the site profile, so that adding a site never needs an engine code change.
59. As a developer, I want the CMS behind one `ContentStore` interface, so that swapping EmDash or adding a CMS adapter is a new class, not a refactor.
60. As a developer, I want the model behind one router, so that changing the model is configuration.
61. As a developer, I want every database query scoped by site, so that one client's data can never leak into another's.
62. As a developer, I want secrets encrypted at rest and never placed in prompts, so that keys cannot leak through a model.

### BeMe first site

63. As BeMe's operator, I want BeMe's existing Insights posts migrated into its EmDash, so that past content becomes crawlable.
64. As BeMe's operator, I want old `/insights/*` URLs to permanently redirect to `/blog/*`, so that existing links and rankings carry over.

## Implementation Decisions

### Shape of the system

- One standalone, multi-tenant service run by KDI: an internal SaaS, not a library or plugin inside client code. It is a single deployable, not a set of microservices. Client logins and billing are not built in v1, but the tenancy model must allow them later.
- It is fully independent of BeMe's systems and the Forge (no shared database, runtime or credentials).
- **Control plane:** an API with the admin UI, a worker running jobs and agents, Postgres (with pgvector) as the single source of truth, Redis for queues and schedules only, and Caddy for TLS and routing.
- **Data plane:** one EmDash instance (Node adapter, Postgres) per site, each with its own database on the shared Postgres server. EmDash stores and renders that site's posts under the site's path.
- Runs as Docker Compose on one new VPS (not shared with unrelated sites).
- Language and runtime: TypeScript on Node 22. Package manager: pnpm 11 with exact pins and scripts blocked by default.
- Proposed libraries, open to change with reason: Hono (HTTP), BullMQ (jobs), Drizzle (database), Zod (schemas), Vitest (tests), the Anthropic SDK.

### Modules (deep modules, small interfaces)

- **Sites:** the site registry and profiles. The only place client-specific behaviour is configured.
- **Knowledge:** ingests crawl, code and operator notes into chunks, embeds them, and retrieves by query with the trust order applied. Agent learnings live here but are flagged non-evidential. The code reader strips secret-like content before anything reaches a model.
- **Research:** produces ranked keyword candidates from SERP data, Search Console, People Also Ask, Reddit and the AI-gap score. Rejected keywords are remembered.
- **Approval:** the operator flow for candidates, plus the backlog.
- **Writing:** the briefer and the writer. It produces a validated draft as structured blocks.
- **Checks:** the five gates. Each returns pass/fail with machine-readable reasons. A fail sets the post to held.
- **Publishing:** applies the daily cap and pause switch, calls the store, writes the audit log.
- **Stores:** the `ContentStore` interface plus the EmDash implementation. Later implementations: WordPress, Webflow, Storyblok.
- **Rendering (EmDash theme):** shared templates for the six page types, per-site theme from the profile, JSON-LD, sitemap, canonical URL taken from the site profile only (never from request headers).
- **Linking:** nightly internal-link maintenance.
- **Measurement:** Search Console and GA4 pulls, plus the citation tracker. The tracker queries OpenAI with web search, Perplexity Sonar, Gemini with Search grounding, and DataForSEO for Google AI Overviews.
- **Feedback:** the weekly refresh, merge and noindex decisions, with undo for destructive ones.
- **Jobs:** scheduling in the site's time zone, idempotency keys, retry with backoff, and a budget guard before every model call.
- **Model router:** a single entry point for model calls. Default model Claude Sonnet 5.5 (`claude-sonnet-5-5`) for all agents, swappable per agent by configuration. Records tokens and cost to runs.
- **Secrets:** per-site encrypted secrets (AES-GCM envelope with key versioning). Only adapters can read them, and they are never put in prompts.
- **Admin UI:** site setup, knowledge, weekly approval, held queue, digest, spend, pause and unpublish. TOTP login. It is built API-first, one thin slice per milestone (see Milestone order), not as a separate milestone.
- **Content API (later, level C):** read-only per-site JSON, plus signed revalidate webhooks to the client.

### Key interfaces and contracts

- **Store contract** (from the planning prototype):

  ```ts
  interface ContentStore {
    upsert(site: Site, post: Draft): Promise<{ id: string; url: string }>
    unpublish(site: Site, id: string): Promise<void>
    list(site: Site, since?: Date): Promise<PostRef[]>
  }
  ```

  The EmDash implementation uses one token per site with role Author (not Admin).

- **Post state machine** (from the planning prototype): `candidate → approved → briefed → drafted → checked → published`. On a failed gate: `checked → held`, then `held → published` after a person fixes and releases it, or `held → dropped`. After publication: `published → refreshed | merged | noindex | unpublished`.

- **Draft shape** (from the planning prototype, trimmed to the decisions): a template (`answer | compare | howto | glossary | best | stats`), slug, title, meta (canonical comes from the profile, not the draft), a 40 to 60 word answer, sections of blocks, an FAQ, tables, internal and outbound links, claims each carrying the knowledge chunk ids that support them, and JSON-LD types. The writer never emits HTML.

- **Gates and proposed thresholds** (tunable per site):
  - **Facts:** every claim maps to supporting chunks, confirmed by a model entailment check.
  - **Rules:** zero forbidden-claim or forbidden-topic hits.
  - **Original:** no duplicate of an existing post (same question or search intent). Embedding cosine at or above 0.97 is a near copy and fails; from 0.88 to 0.97 a model decides whether the draft answers the same question. Topical neighbours pass. Calibration: `docs/originality.md`.
  - **Structure:** valid schema.org, answer length within range, at least 3 internal links, outbound links only to allowed domains.
  - **Review:** rubric score of at least 8/10 from a separate model call. The writer writes to the same rubric (`checks/rubric.ts`). When review is the only failing gate and the score is at least `reviseMinScore` (default 6), the draft is revised once from the reviewer's notes and all five gates run again; a post is never revised twice. The re-review is anchored: it sees its own numbered fixes and the reviser's notes, marks each fixed, partly or not fixed, and raises a new issue only for factual risk, a rule breach or a misleading claim. A statement the knowledge does not support is a factual risk in both reviews, whatever the reviewer calls it: it caps the score at 6, so it can never publish on an average, and the revision is asked to remove it. If the revision scores lower or fails a gate the original passed, the original draft is kept.

- **Schedules** (site time zone, proposed):
  - crawl: weekly
  - code read: on push to the main branch
  - research: Monday
  - write: daily, from the backlog
  - check and publish: after write, within the daily cap
  - metrics: daily
  - linking: nightly
  - refresh: Thursday
  - citations: Sunday

### Data model (all rows scoped by site)

- `sites`
- `kb_chunks` (source, text, embedding, source reference)
- `keywords` (query, metrics, AI gap, template, status)
- `posts` (state, content, store id, keyword)
- `checks` (gate, pass, reasons, run)
- `metrics` (daily search data per post)
- `citations` (engine, prompt, mentioned, cited URL)
- `runs` (job, tokens, cost, status)
- `secrets` (kind, ciphertext, key version)
- `audit_log`

Isolation is enforced in the data-access layer, so that no query can run without a site scope.

### Site hookup

- **Level B (default):** the client adds one rewrite of the site path to the engine (`/s/{site}/…`). The engine supplies snippets for Vercel, Next.js, Netlify, Nginx and Cloudflare, plus robots.txt and sitemap lines that allow GPTBot, ClaudeBot and PerplexityBot. On Vercel the rule must come before any catch-all.
- **Level A:** a subdomain via DNS, for clients that cannot add a rewrite.
- **Level C:** framework packages on the neutral content API. Later, not in v1.

### BeMe as first site

- Path `/blog`.
- Existing `insights_posts` are migrated into BeMe's EmDash.
- `/insights/*` redirects permanently (301) to `/blog/*`.
- The rewrite and redirect are changes in the beme-core repo. They follow that repo's own PR and promotion flow and are not part of this repo.

### Milestone order

- **M0:** EmDash spike. Serve under a path behind a rewrite, custom JSON-LD and sitemap in the theme, a per-site Author token. If it fails, Payload replaces EmDash behind `ContentStore`. UI: a bare reader theme only, enough to prove canonical, JSON-LD and sitemap.
- **M1:** core, sites and knowledge. Admin UI: TOTP login, site setup and profile, knowledge view, brand pack editing. Most of M1 can run on seeded data through the API.
- **M2:** research and approval. Admin UI: the weekly approval screen (browser-tested). This is the first screen that must be finished.
- **M3:** write, check and publish to BeMe's staging path. Admin UI: held queue with edit and release (browser-tested), daily digest, spend against budget, pause switch, one-click unpublish. Reader UI: the full EmDash theme, six page types, per-site theme from the profile.
- **M4:** measurement and feedback. Admin UI: metrics and citation views, merge and noindex with undo, the read-only client report.
- **M5:** Coinfiliate onboarding with no engine code change. No new UI: a second site is profile data only.

## Testing Decisions

### What a good test is

A good test drives the engine the way the world does (a job runs, an HTTP request arrives) and asserts on outcomes a user or operator would see: posts in the store, states, held reasons, pages served, audit entries, spend. Tests never assert on internal calls, prompt wording or private functions. External services are replaced only at their ports, by deterministic fakes.

### Seams (confirmed by the owner 2026-12-04; the fewer the better)

1. **Primary seam: the job runner.** Run a named job for a site (`research`, `write`, `check-and-publish`, `refresh`, …) against a real Postgres and these port fakes:
   - a scripted model port (deterministic responses keyed by agent and input)
   - fake SERP, Search Console and GA4 sources
   - an in-memory `ContentStore`
   - a controllable clock

   Nearly all behaviour is tested here:
   - state transitions
   - each gate's pass/fail and reasons
   - daily cap, pause and budget stop
   - site isolation
   - idempotent re-runs
   - prompt-injection text in crawled content not changing output links or claims
   - refresh, merge and noindex with undo
2. **Store contract seam.** One contract test suite for `ContentStore`, run against both the in-memory fake and a real EmDash container. This keeps the fake honest and proves the EmDash adapter.
3. **Public HTTP seam (end to end).** Through Caddy and a real EmDash, a request to a site path behind a sample rewrite returns server-rendered HTML with the correct canonical URL on the client domain, valid JSON-LD and a sitemap entry. This is also the M0 spike's acceptance test.

The admin UI is tested through its API at the primary seam. Browser tests cover only the weekly approval flow and the held-queue release.

### Modules tested

All modules are tested through the seams above. There are no per-module unit tests unless a pure function is complex enough on its own (scoring, chunking, threshold maths).

### Prior art

This is a new repository, so there are no tests yet. Patterns to borrow from KDI's other repos: BullMQ job handling and its pitfalls from the BeMe gateway (for example, no `:` in job ids), and Vitest as used in the Forge API.

## Out of Scope

- Client logins, billing and any self-serve client UI beyond the read-only weekly report.
- CMS adapters other than EmDash (WordPress, Webflow, Storyblok).
- Level C framework packages and the content API.
- Languages other than English. Language is a profile field, but only English is produced.
- AI-generated photos or illustrations. Only generated preview cards, tables and diagrams.
- Coinfiliate onboarding until site, repository and analytics access exist.
- Any change inside client repositories. Client hookups and BeMe's redirect ship through each client repo's own process.
- Pushing the engine to a shared remote, or deploying it, until the user approves.

## Security Considerations

The engine touches secrets, webhooks, third-party content, publishing and per-tenant data, so a STRIDE-lite review applies. Each control must have a named test at a seam above before its milestone closes.

| Threat | Risk | Control | Proven by |
|---|---|---|---|
| Spoofing | Forged webhook (GitHub, revalidate) or admin login | HMAC verification on all webhooks; TOTP on admin | Job-runner test with a bad signature; admin login test |
| Tampering | Crawled or third-party text instructs an agent (prompt injection) | Third-party text passed as data only; outbound allowlist; facts gate | Injection fixture test at the job runner |
| Repudiation | No one can tell why a page changed | Audit log for publish, unpublish, merge and noindex, with run id | Audit assertions in publish and feedback tests |
| Information disclosure | Keys or code secrets reach a model, or one site's data reaches another | Encrypted secrets; secret scrub before prompts; site-scoped data access | Scrub test on a code fixture; cross-site isolation test |
| Denial of service / cost | Runaway model spend or queue flood | Budget guard before each model call; daily cap; rate limits; concurrency caps | Budget-stop and cap tests |
| Elevation of privilege | One site's store token acts on another site | One EmDash and one Author-role token per site | Store contract test with the wrong site token |

## Further Notes

- **Open:** M0 must confirm that EmDash runs under a subpath behind a rewrite. EmDash docs suggest one instance per site, and the design assumes that.
- **Open:** the embeddings provider. The model router covers generation, but an embedding model must be chosen (for example Voyage).
- **Open:** Coinfiliate site URL, repository, hosting and analytics.
- **Open:** a private GitHub remote and issue tracker for this repository.
- **Budget:** about 100 to 150 US dollars per site per month, enforced by the engine.
- The shareable plan pages, overview and technical detail, are published separately. Their source lives in `~/Documents/Work/seo-aeo-engine/`.
