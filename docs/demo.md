# Demo script (first draft)

Status: draft, 2026-12-04. For the BeMe team, the Coinfiliate team and the founders. Everything runs on one machine; `http://127.0.0.1:18310/blog` stands in for `https://bemeapp.ai/blog`.

Steps marked **[admin UI in progress]** depend on admin screens that are still being built. Until they land, the same step works through the API call shown, and the result is the same.

## What the audience should leave with

- BeMe's blog lives on bemeapp.ai's own domain, in BeMe's look, with no change to BeMe's app per post.
- Crawlers that do not run JavaScript (GPTBot, ClaudeBot, PerplexityBot) get the full page: text, canonical URL, schema markup and a sitemap.
- A person approves topics; the engine writes, checks with five gates, and publishes. Anything that fails a gate waits for a person.
- Pause and one-click unpublish are always there.
- A second client (Coinfiliate) is data, not code.

## Before the demo

Prerequisites: Podman (or Docker) with Compose, pnpm 11 (it brings Node 22), about 4 GB of free RAM, and an Anthropic API key for live writing.

```sh
pnpm install
pnpm demo:assets                                # once: BeMe's public logo and fonts for the stand-in
echo 'LOCAL_REPO_DIR=/path/to/beme-core' >> infra/mvp/.env   # after the first mvp:up; BeMe's code checkout, read-only
ANTHROPIC_API_KEY=… pnpm mvp:up                 # builds, starts, migrates, creates the operator
ANTHROPIC_API_KEY=… pnpm mvp:seed-beme          # BeMe: site, EmDash, repository, onboarding (crawl → code-read → brand-pack); stays paused
pnpm mvp:status                                 # everything green? BeMe "store connected"
```

The first `pnpm mvp:up` prints the operator's `otpauth://` URI: add it to an authenticator app. `pnpm mvp:code` prints the current code if you have no app at hand. For a demo without codes, `pnpm mvp:admin` and use `http://127.0.0.1:18301/` with one-click dev login.

What the first live run on 4 December 2026 showed (BeMe, real Claude, US$1.49 in all): onboarding about US$0.43, a small research pass US$0.50, each write with its five gates US$0.09 to US$0.19. Of three writes, the reviewer held two (6.5 and 7.5 out of 10, each with a specific critique), and the facts gate held two because claims cited ids that were not knowledge chunks (fixed since). So expect the held queue to have something in it; that is a good thing to show. The published example (`/blog/best-ai-chatbot-for-onlyfans-creators`) went live by an operator release from the held queue.

Run the onboarding at least an hour before: it crawls bemeapp.ai, reads the code and drafts the brand pack (a few US cents of model spend). Research and a first write are also best done beforehand, so the live part only shows one fresh write.

## Click path

1. **Sign in.** Open `http://127.0.0.1:18300/`, enter `operator@kdi.local` and the 6-digit code. **[admin UI in progress]** API: `POST /api/auth/login`.
2. **BeMe overview.** Sites → BeMe. Show: domain bemeapp.ai, path `/blog`, paused, the store "connected", spend against the US$150 budget, the daily cap. **[admin UI in progress]** API: `GET /api/sites`, `GET /api/sites/:id/store/status`, `GET /api/sites/:id/spend`.
3. **What the engine knows.** Knowledge: chunks from the crawl, the code (read-only, secrets stripped) and the operator's own facts, each with its source; the brand pack draft to edit and approve. Add one fact live. **[admin UI in progress]** API: `GET /api/sites/:id/knowledge/chunks`, `POST /api/sites/:id/knowledge/notes`, `GET/PUT /api/sites/:id/knowledge/brand-pack`.
4. **Run research.** Jobs → research → Run now. It takes a few minutes and returns 15 to 25 ranked questions. Do this before the demo and show the result. **[admin UI in progress]** API: `POST /api/sites/:id/jobs/research/run`.
5. **Approve keywords.** The weekly approval screen: question, intent, volume, difficulty, AI-gap score, proposed template. Approve two or three in one click each, reject one. **[admin UI in progress]** API: `GET /api/sites/:id/keywords?status=new`, `POST /api/sites/:id/keywords/:keywordId/approve`.
6. **Resume BeMe.** The pause switch: nothing publishes while paused. Resume it now. **[admin UI in progress]** API: `POST /api/sites/:id/resume`.
7. **Run write.** Jobs → write → Run now. In about a minute the post goes approved → briefed → drafted → checked, and either published or held. **[admin UI in progress]** API: `POST /api/sites/:id/jobs/write/run`, then `GET /api/sites/:id/runs/:runId`.
8. **Held queue or published post.**
   - Held: open it, show the failing gate and its reasons (for example "the answer has 72 words; it must have 40 to 60"), edit, release. The release re-runs the deterministic gates and publishes. **[admin UI in progress]** API: `GET /api/sites/:id/posts?state=held`, `PUT …/posts/:postId/draft`, `POST …/posts/:postId/release`.
   - Published: open it, show all five gates passed, the review score, the claims each mapped to knowledge chunks, the audit row with its run. API: `GET /api/sites/:id/posts/:postId`, `GET /api/sites/:id/audit`.
9. **Open the blog.** `http://127.0.0.1:18310/blog/` (standing in for bemeapp.ai/blog), then the new post. Point out: BeMe's header, footer, fonts and orange; the 40 to 60 word answer first; the template's structure (steps, comparison table, definition, ranked list or sourced figures); the FAQ, sources and the closing call to action. Everything else on the stand-in (`/`, `/pricing`) is "BeMe's own app": only `/blog` is the engine.
10. **View it as a crawler.**

    ```sh
    curl -s -A GPTBot http://127.0.0.1:18310/blog/<slug> | grep -E 'rel="canonical"|application/ld\+json' | head
    curl -s http://127.0.0.1:18310/blog/sitemap-posts.xml
    curl -s http://127.0.0.1:18310/robots.txt
    ```

    The canonical URL is `https://bemeapp.ai/blog/<slug>` (from the site profile, never from request headers), the JSON-LD graph has BlogPosting, BreadcrumbList, FAQPage and the template's type (HowTo, DefinedTerm, ItemList), and the sitemap lists the post on bemeapp.ai. No JavaScript needed.
11. **Change the look live.** Site settings → theme → change the accent colour. Reload the blog after five seconds: the new colour, no deploy. A colour with too little contrast is refused with the reason. **[admin UI in progress]** API: `PATCH /api/sites/:id` with `{ "profile": { "theme": … } }`.
12. **Pause.** Pause BeMe: the scheduled write still drafts and checks, but nothing publishes; the audit log says why. **[admin UI in progress]** API: `POST /api/sites/:id/pause`.
13. **Unpublish.** One click on the post: the page is 404 at once and leaves the sitemap; the audit log has the unpublish with its run. **[admin UI in progress]** API: `POST /api/sites/:id/posts/:postId/unpublish`.
14. **Digest and spend.** Today's digest: what went live, what was held, what it cost. **[admin UI in progress]** API: `GET /api/sites/:id/digest`, `GET /api/sites/:id/spend`.

## How BeMe goes live for real (not in the demo)

One rewrite in beme-core's `vercel.json`, before the SPA catch-all, through beme-core's own PR flow: `/blog` and `/blog/:path*` → the engine's edge at `/s/bemeapp-ai/blog/…`. `apps/site/HOOKUP.md` has the snippet, the robots.txt lines and the `/insights/*` → `/blog/*` redirect. New posts never need a BeMe commit or deploy.

## Adding Coinfiliate later (no code change)

1. In the admin, add a site: Coinfiliate's domain, path `/blog`, framework Next.js, its theme (logo, colours, fonts, header and footer links), its calls to action, allowed outbound domains, forbidden claims and topics, time zone, daily cap and budget. It starts paused. Optionally connect its repository (read-only GitHub token) and onboard (crawl → code-read → brand-pack). **[admin UI in progress]** API: `POST /api/sites` with `{ "profile": …, "onboard": true }`.
2. `pnpm site:provision coinfiliate.<tld>`: its own EmDash database and role, its container from the same image, its Author token in the engine's encrypted secrets, its store URL, and locally a stand-in on the next port (18311).
3. Research, approve, resume, write: the same click path as BeMe.
4. Coinfiliate's developer adds one rewrite in `next.config.js` (`beforeFiles`) or `vercel.json`.

Nothing in the engine's code names a client: everything above is site-profile data and one provisioning command.

## Reset after a demo

`pnpm mvp:down` stops everything and keeps the data. `pnpm mvp:down -v` deletes it (the next `pnpm mvp:up` starts clean; run `pnpm mvp:seed-beme` again).
