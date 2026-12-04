# Demo script

For the BeMe team, the Coinfiliate team and KDI's founders. Rehearsed end to end in the admin UI on 4 December 2026 (screens in `docs/screens/demo/`). Everything runs on one machine; `http://127.0.0.1:18310/blog` stands in for `https://bemeapp.ai/blog`.

## What the audience should leave with

- BeMe's blog lives on bemeapp.ai's own domain, in BeMe's look, with no change to BeMe's app per post.
- Crawlers that do not run JavaScript (GPTBot, ClaudeBot, PerplexityBot) get the full page: text, canonical URL, schema markup and a sitemap.
- A person approves topics; the engine writes, checks with five gates and publishes. Anything that fails a gate waits for a person.
- Pause, unpublish and the audit log are always there.
- A second client (Coinfiliate) is data plus one command, not code.

## Before the demo

**Prerequisites:** Podman (or Docker) with Compose, pnpm 11 (it brings Node 22), about 4 GB of free RAM, and `ANTHROPIC_API_KEY` in the repo's git-ignored root `.env` (only research and writing call Claude).

**Start (one command):**

```sh
pnpm install
pnpm mvp:up        # builds if needed, starts everything, migrates; prints the URLs
pnpm mvp:status    # BeMe: "paused, store connected"
```

**Sign in:** `http://127.0.0.1:18300/`, email `operator@kdi.local`, then the 6-digit code from your authenticator app (the code submits itself). No app at hand: `pnpm mvp:code` prints the current code. To add the operator to an authenticator app again, `pnpm mvp:otpauth` prints the `otpauth://` URI; it is a secret, so show it only on your own screen. For a demo without codes, `pnpm mvp:admin` and open `http://127.0.0.1:18301/` for "Continue as dev operator".

**The state the demo starts from** (left running after the rehearsal):

- BeMe, onboarded (crawl, code read, brand pack approved, its suggested rules accepted), store connected.
- 4 posts live on the blog (compare, answer, glossary, answer), 1 unpublished (the rehearsal's unpublish), nothing held.
- 14 keywords to review from one research run, an empty backlog, 6 rejected.
- **BeMe is paused.** While paused it has no schedules, so nothing runs or spends before the demo (research is scheduled for Monday 06:00, writes daily 07:00, in Hong Kong time). The demo turns it live in step 4.
- **Daily cap 5** for demo day (BeMe's normal cap is 3). The cap counts the site's calendar day in Hong Kong time; set it back to 3 in Settings, Schedule and limits, after the demo.

**The morning of the demo:** `pnpm mvp:status`, sign in once, open the blog. Have a terminal ready for step 7.

## Click path

Times are from the rehearsal (1440 x 900, Chrome). The whole path takes about 15 minutes, 3 of them waiting for the live write.

| # | Step | Time | Screen |
|---|---|---|---|
| 1 | Sign in | 3 s | `01-sign-in` |
| 2 | Overview | 1 s | `02-overview` |
| 3 | Keywords: approve 2 with the keyboard, reject 1, undo, open "Why it ranks" | 30 s of talking, 3 s of keys | `03`, `03b`, `03c` |
| 4 | Go live, Run job, Write; watch Activity | 2 to 3 min | `04`, `04b` |
| 5 | Posts, open the new post: checks and preview | 3 s | `05-post-checks` |
| 6 | View on site | 1 s | `06-blog-post`, `06b-blog-index` |
| 7 | View it as a crawler (terminal) | instant | `07-crawler-view` |
| 8 | Held post: why, edit, release | 10 s | `08`, `08b`, `08c` |
| 9 | Unpublish: the page 404s, the audit log shows it | 2 s | `09`, `09b`, `09c` |
| 10 | Pause | 1 s | `10`, `10b` |
| 11 | Settings, Look: change the accent, watch the blog, change it back | 10 s | `11`, `11b` |
| 12 | Knowledge and brand pack | 30 s | `12`, `12b` |
| 13 | Sites: how Coinfiliate is added | 30 s | `13-add-site` |

**1. Sign in.** Email and the code. Say: one login per operator, TOTP, no passwords.

**2. Overview.** BeMe, `bemeapp.ai/blog`, "Blog connected", paused, 14 keywords to review, spend against the US$150 budget. Say: this is one client; every number here is BeMe's alone.

**3. Keywords.** Press `j` to move, `a` to approve, `r` to reject, `u` to undo, `Enter` for details (`?` shows them all). Approve two, reject one, press `u`. Open one: "Why it ranks" shows the AI-gap score (weak answers in the results, competitors cited, not covered on bemeapp.ai), how often people ask it and the fit with the product, with the pages it was found on. Rows are ordered by the overall rank, not by the AI-gap column. Say: this is the only manual step, about five minutes a week; research found 25 real questions for US$1.70.

**4. Write.** Click **Live** (top right), then **Run job, Write**, then **Activity**. The list refreshes every 3 seconds: Write (about 1 minute: brief, then draft), then Check and publish (about 1 to 1.5 minutes: five gates, and at most one self-revision when only the review is short). Say what each gate does while it runs: facts (every claim maps to a knowledge chunk, then a model checks the claim follows), rules (BeMe's forbidden claims and topics), original (not a copy of an existing post), structure (40 to 60 word answer, schema, links), review (a separate model scores it against the rubric; 8 out of 10 to publish).

**5. The post.** Posts, Live, open it. All five checks passed; the review shows its score, for example "6 → 8.1/10" when the one self-revision lifted it. Below, the preview as readers see it.

**6. View on site.** Opens the stand-in for `bemeapp.ai/blog/<slug>`. Point out BeMe's header, fonts and orange, the answer first, the template's structure (steps, comparison table, definition), the FAQ and the call to action. Open `/blog/` for the index. Say: only `/blog` is the engine; the rest of bemeapp.ai is BeMe's own app.

**7. As a crawler.** In a terminal:

```sh
curl -s -A GPTBot http://127.0.0.1:18310/blog/<slug> | grep -oE '<link rel="canonical"[^>]*>'
curl -s -A GPTBot http://127.0.0.1:18310/blog/<slug> | grep -o '"@type":"[A-Za-z]*"' | sort -u
curl -s http://127.0.0.1:18310/blog/sitemap-posts.xml | grep '<loc>'
```

The canonical URL is `https://bemeapp.ai/blog/<slug>` (from the site profile, never from request headers); the JSON-LD has BlogPosting, BreadcrumbList, FAQPage and the template's type; the full text is in the HTML with no JavaScript.

**8. Held posts.** Only if the live write was held (Posts shows a count beside it). Open it: each failing check says why, for example "1 claim unsupported" with the claim and the reason, or "6 out of 10" with the reviewer's summary. **Edit**, fix the sentence (paragraphs, list items, notes and how-to steps are editable), **Save draft**, **Release**. The release re-runs the deterministic checks and publishes in about 3 seconds; the post page then shows the overridden check as "6 out of 10, released". If nothing is held, show `08-held-post-why.png` from the rehearsal and say: in the rehearsal one of five posts was held, for one sentence that went slightly beyond what BeMe's FAQ says. Do not force a hold.

**9. Unpublish.** On a live post: **Unpublish**, confirm. The page is a 404 in BeMe's look at once and leaves the sitemap. Activity, Audit log: "Asked to unpublish" by the operator and "Unpublished" by the engine, each with its run.

**10. Pause.** Overview, **Paused**. Say: a write still drafts and checks, but nothing publishes; the audit log says "Not published while paused" (`10b`). Resume when you want it to publish again.

**11. The look.** Settings, Look, Accent: type `#2563eb`, **Save changes**. Reload the blog: the header button is blue within 5 seconds, no deploy. Type `#fff7cc`: refused next to the field ("Accent on the background is 1.08:1; it needs 3:1"). Set it back to `#fd6029` and save.

**12. Knowledge.** Chunks by source (human, code, crawl), each with where it came from; the code read had secrets stripped before anything reached a model. Brand pack: positioning, audience, voice, claims with their sources, and the suggested forbidden claims and topics that went into Rules.

**13. Sites.** **Add site**, type the website, **Add site**: the site starts paused and onboarding starts. Then `pnpm site:provision <domain>` (the new site's Overview shows the command with a copy button). Do not submit it in the demo; say what happens.

## What to say, per audience

**BeMe team.** Your blog becomes crawlable: today BeMe's blog renders in the browser, so AI crawlers see an empty page; these pages are full HTML with schema and a sitemap. It is in your look (your header, footer, fonts and colours, from your profile) and on your domain. Going live is one rewrite in `vercel.json`, before the SPA catch-all, through your own PR flow (`apps/site/HOOKUP.md`, Vercel). New posts never need a commit or deploy on your side.

**Coinfiliate team.** Next.js works with one rewrite in `next.config.js`, in `beforeFiles` so it wins over any route named `blog` (`apps/site/HOOKUP.md`, Next.js):

```js
async rewrites() {
  return { beforeFiles: [
    { source: "/blog", destination: "https://<engine>/s/<site>/blog" },
    { source: "/blog/:path*", destination: "https://<engine>/s/<site>/blog/:path*" },
  ] };
}
```

Adding Coinfiliate is its URL in the admin plus `pnpm site:provision <domain>`: its own EmDash, database, token and theme. No engine code changes.

**Founders.** Real spend from the rehearsal (Claude Sonnet 5.5, all through the engine's spend tracking):

- Onboarding a site once: US$0.44 (crawl free, code read US$0.32, brand pack US$0.12).
- One research run (25 candidates, 40 web searches): US$1.70.
- One post, written and checked: about US$0.30 (about US$0.15 to write and US$0.15 to check, a self-revision included when needed; five posts in the rehearsal).
- A month at one post a day with weekly research: about US$16; at three posts a day, about US$34; plus US$0.32 for each code read after a push. The budget is US$150 a site.

Safety: five gates on every post; the held queue; the budget guard stops model calls at the monthly budget; the daily cap; pause; unpublish; an audit log of every publish and unpublish with its run. Each site has its own database, store token and data scope; one site's posts, knowledge and spend never show for another (tested at the job runner and the HTTP API).

## If something goes wrong

- **The live write is slow** (over 4 minutes): keep talking through the gates; Activity shows each run's cost and duration. Move on to steps 5 to 7 with one of the four posts already live, and come back.
- **The live write is held:** that is step 8; do it live.
- **The write fails** (no network, API error): Activity shows the error on the run. Use the posts already live and the screens in `docs/screens/demo/`. Everything except research and writing works offline.
- **Nothing to write:** the backlog is empty until step 3 approves something. Approve one and run Write again.
- **Sign-in refused:** wait for the next code (codes are single-use per 30 seconds), or `pnpm mvp:code`, or dev login (`pnpm mvp:admin`, port 18301).
- **Admin or blog not answering:** `pnpm mvp:status`, then `pnpm mvp:up` (safe to run again; it keeps the data).

## Reset and recovery

- Stop and keep the data: `pnpm mvp:down`. Start again: `pnpm mvp:up`.
- Back to an empty engine: `pnpm mvp:down -v` (deletes all data), `pnpm mvp:up`, `pnpm mvp:seed-beme`, then wait about 3 minutes for onboarding, approve the brand pack (Knowledge, Brand pack, Approve, Add to Rules), run research once, approve and write. Rebuilding the demo state this way takes about 25 minutes and about US$3 of model spend.
- Posts written in a rehearsal stay live; unpublish the ones you do not want. Keywords approved in a rehearsal sit in the backlog until a write takes them.

## How BeMe goes live for real (not in the demo)

One rewrite in beme-core's `vercel.json`, before the SPA catch-all, through beme-core's own PR flow: `/blog` and `/blog/:path*` to the engine's edge at `/s/bemeapp-ai/blog/…`. `apps/site/HOOKUP.md` has the snippet, the robots.txt lines and the `/insights/*` to `/blog/*` redirect.
