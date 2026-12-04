# The SEO + AEO engine

This document tells what we are building, and why. It also tells the problems we found and the decisions we made. Part 1 is for everyone. Part 2 is for developers.

---

# Part 1: The story

## 1. What we want

BeMe and Coinfiliate are clients of KDI. Both need more people to find them.

Today, people find things in two ways:

- They search on Google. To appear high in the results is **SEO** (search engine optimization).
- They ask an AI assistant, for example ChatGPT, Perplexity or Gemini. To be named in the AI's answer is **AEO** (answer engine optimization).

Both need the same thing: many good pages that answer the questions people ask. To write these pages by hand each day is slow and costly.

So we will build an **engine**. The engine uses AI agents to do this work every day. An AI agent is a program that uses an AI model to do a task by itself.

## 2. What the engine does

The engine does seven steps, again and again:

1. **Learn.** It reads the client's website, the client's code and our notes. It keeps this as its knowledge.
2. **Research.** Each week, it finds 15 to 25 questions that people ask about the client's topic.
3. **Approve.** A person looks at the list and picks the good questions. This is the only step that a person does.
4. **Write.** Each day, it writes pages that answer the approved questions.
5. **Check.** It tests each page five ways before the page can go live.
6. **Publish.** It puts the good pages on the client's website.
7. **Measure.** It looks at the results. Then it improves old pages and plans new ones.

## 3. The challenge

The idea is simple. The difficult part is that **each client has a different website**.

- BeMe uses Vite (a tool for web apps).
- Coinfiliate uses Next.js (a different tool).
- Future clients can use Astro, TanStack, WordPress or something else.

We do not want to build a new engine for each client. We also do not want to change a client's code each time we add a page. That is too slow, and it is risky.

We found one more problem. BeMe already has a blog. But its pages load with JavaScript in the browser. Many AI crawlers do not run JavaScript. So these crawlers see empty pages. If an AI cannot read a page, it cannot name the page in an answer.

So the real question was: **how do we make one engine that works with any website, and that search engines and AI can read?**

## 4. What we decided, and why

We asked many questions, one at a time. Here are the answers.

### Decision 1: We build our own engine

- **We decided:** build our own system. Buy only the data and the AI models.
- **Why:** ready-made SEO tools only write text. They cannot use our knowledge, publish to any website, or track AI answers. They also charge for each site.
- **For now:** it is an internal KDI tool. We do not sell it yet.

### Decision 2: It is separate from BeMe

- **We decided:** the engine is its own system. It does not run inside BeMe's systems.
- **Why:** it serves many clients. One client's data must not live in another client's system. A problem in BeMe must not stop the other clients.

### Decision 3: A person approves the keywords only

- **We decided:** a person approves the questions (keywords) each week. After that, the engine writes and publishes by itself.
- **Why:** this saves the most time. The person controls the topics, so the pages stay on target.
- **The risk:** no person reads each page before it goes live. So we added strong automatic checks (Decision 9). A page that fails a check goes to a person.

### Decision 4: New pages never change the client's code

- **We decided:** each site connects to the engine **one time**. After that, the engine adds pages with no code change.
- **How:** the site adds **one rule** that sends one path, for example `example.com/blog`, to the engine. The engine makes the pages. The reader sees them on the client's own domain.
- **Each site picks its own path.** The default is `/blog`.
- **Other ways to connect:**
  - If a site cannot add the rule, it can use a subdomain, for example `blog.example.com`. This is easier, but it helps SEO less.
  - Later, we can make a small package for sites that want to show pages inside their own app.
  - If a client already has a content system (a CMS), the engine can send the pages into it.

### Decision 5: The engine works with any framework

- **We decided:** the engine does not depend on the client's framework.
- **Why:** the engine sends finished pages. The client's framework only passes them to the reader. So it works with Next.js, Vite, Astro, TanStack and others.
- **Note:** this also fixes BeMe's empty-page problem. The engine sends full pages that crawlers can read.

### Decision 6: We use a CMS as the base, one for each site

- **We decided:** each client site gets its own copy of **EmDash**. EmDash is an open-source CMS from Cloudflare. A CMS is a system that stores and shows pages.
- **Why:** this gives each site a real place to store pages. People can read, fix or remove any page. EmDash also has tools that let AI agents add pages.
- **We also looked at:** Payload, Storyblok and Ghost.
- **The risk:** EmDash is new. So the first task is a test. If EmDash fails the test, we use Payload instead. The engine talks to the CMS through one fixed interface, so a change of CMS is easy.

### Decision 7: The engine must know the client well

- **We decided:** the knowledge comes from four sources. When two sources do not agree, the higher one wins:
  - First: facts that a person writes
  - Second: the client's code
  - Third: the client's live website
  - Last: what the agents learn over time
- **We decided:** the engine must read the client's code when the client has code. Read access only.
- **Why:** the code shows what the product really does. A website can say more than the product does. Pages must not promise features that do not exist.

### Decision 8: Many kinds of content

- **We decided:** the engine makes new pages each day. It also updates old pages, and it makes short answer pages.
- **Six page types:** direct answer, comparison, how-to guide, glossary entry, "best of" list, and facts and numbers.
- **Why:** AI assistants like clear, short, current answers. Updated pages also rank better.

### Decision 9: Five checks before a page goes live

Each page must pass all five:

1. **Facts.** Each claim must come from the knowledge.
2. **Rules.** No claims or topics that the client forbids.
3. **Original.** The page must not repeat another page on the site.
4. **Structure.** Correct headings, links and markup for search engines.
5. **Review.** A second AI reads the page and gives it a score.

If the page passes, it goes live. If it fails, a person looks at it.

We also added a daily page limit, a pause switch for each site, a one-click remove, and a daily summary.

### Decision 10: We measure three things

- **Search:** how often the pages appear and get clicks on Google.
- **AI answers:** how often ChatGPT, Perplexity, Gemini and Google's AI answers name the client.
- **Sign-ups:** how many visitors from the pages sign up.

### Decision 11: Safety and cost

- Text from other websites is only data. The agents never obey it.
- Pages can link only to websites that the client approves.
- Passwords and keys stay encrypted. The AI never sees them.
- Each site has a monthly budget, about 100 to 150 US dollars. The engine stops at the limit.
- All agents use one AI model, Claude Sonnet 5.5. We can change the model in one place.

### Decision 12: BeMe first, then Coinfiliate

- **We decided:** BeMe goes live first. Coinfiliate comes next.
- **Why:** we already have access to BeMe. We still need access to the Coinfiliate website and code.

## 5. The architecture

### What kind of product is this?

It is an **internal SaaS**. SaaS means software that runs on our server and that many customers use. Here, the customers are KDI's clients.

- KDI runs **one engine** for **all clients**.
- Each client's data stays separate. One client can never see another client's data.
- KDI staff use the engine. The clients do not log in. A client can get a weekly report.
- If we want to sell it later, we add client logins and billing. The core does not change.

### The picture

```text
            THE ENGINE  (one server, run by KDI, for all clients)
 ┌──────────────────────────────────────────────────────────────┐
 │                                                              │
 │   Admin screen ····· a person approves the keywords          │
 │   Worker ··········· the AI agents: research, write, check   │
 │   Database ········· knowledge, keywords, pages, results     │
 │                                                              │
 │   ┌─────────────┐   ┌──────────────────┐   ┌─────────────┐   │
 │   │ EmDash      │   │ EmDash           │   │ EmDash      │   │
 │   │ for BeMe    │   │ for Coinfiliate  │   │ for site 3  │   │
 │   └──────┬──────┘   └────────┬─────────┘   └──────┬──────┘   │
 └──────────┼───────────────────┼────────────────────┼──────────┘
            │ one rule          │ one rule           │ one rule
            │                   │                    │
     bemeapp.ai/blog    coinfiliate site/blog    site-3.com/blog
            ▲                   ▲                    ▲
            └─────── readers, Google, AI assistants ─┘
```

### How a page gets to a reader

1. The worker writes a page and checks it.
2. The worker puts the page into that client's EmDash.
3. A reader, Google or an AI assistant opens `example.com/blog/a-page`.
4. The client's website sends this request to the engine (the one rule).
5. EmDash sends back the finished page.
6. The reader sees the page on the client's own domain.

The client's code does not change for steps 1 to 6.

### Why a separate engine, and not code inside each client's website

We looked at the other way: put the engine into each client's code. We did not choose it, for these reasons:

1. **Most of the work is the same for each client.** The agents, the knowledge, the checks and the schedule are about 90% of the work. Only the last step, to show the page, depends on the client. With a separate engine, we build the 90% one time.
2. **Client websites cannot run this work.** The agents work for minutes at a time, on a schedule. Many websites have no server for this, or they stop long tasks. BeMe's website, for example, has no server of its own.
3. **Each page would need a new release.** If pages live in the client's code, each new page needs a build and a release. Daily pages would mean daily releases. A bad release can stop the client's whole website.
4. **We would need to write to each client's code each day.** The client's team owns that code and has its own review process. A fix to the engine would need a change in each client's code.
5. **Problems would spread.** A bug in the engine could stop a client's website. The AI keys would sit in each client's system.
6. **One control panel.** A separate engine gives one place to approve keywords, watch costs and fix problems for all clients.

What we give up:

- The pages do not live in the client's own code history. To reduce this, each client can export all their pages from EmDash at any time.
- We run one more server.

If a client wants pages to render inside their own app, we can give them a small package later. The rendering then happens in the client's app. The work behind the pages stays in the engine.

## 6. What is still open

- **The EmDash test.** EmDash must work on a path like `/blog`. It must also support search markup and a sitemap.
- **Coinfiliate access.** We need the website address, the code and the analytics tool.
- **A name and a code repository** for the engine.

## 7. The plan

1. **Now:** test EmDash. Build the engine. Put BeMe live.
2. **Next:** put Coinfiliate live. Make the package for Next.js.
3. **Later:** add CMS connectors, more frameworks and more languages.

---

# Part 2: How it works (for developers)

The tools, numbers and times in this part are proposals. Change them if you have a better reason.

## The parts

| Part | What it does |
|---|---|
| Client site | Keeps its own stack. One rule sends `/blog/*` to the engine. |
| Caddy | Receives the traffic. Sends each site's traffic to that site's EmDash. |
| EmDash (one per site) | Stores and shows the pages. Each site has its own container and database. |
| API + admin | The admin screen, keyword approval, the content API and webhooks. Login needs a one-time code (TOTP). |
| Worker | Runs the scheduled jobs and the AI agents. Publishes the pages. |
| Postgres | The main database: sites, knowledge, keywords, pages, checks, results and costs. |
| Redis | Holds the job queues. It is not the main record. |
| Outside services | Claude (AI model), DataForSEO (search data), Google Search Console, Google Analytics 4, GitHub. |

All parts of the engine run with Docker Compose on one server.

**Tools:** TypeScript, Node 22, Hono, BullMQ, Redis, Postgres 16 with pgvector, Drizzle, the Anthropic SDK, EmDash, Caddy and Docker Compose.

```text
engine/
├─ apps/
│  ├─ api       REST + admin screen
│  ├─ worker    agents + jobs
│  └─ admin     keyword approval
├─ packages/
│  ├─ core      types, schemas
│  ├─ agents    prompts, tools
│  ├─ stores    EmDash, CMS
│  ├─ sources   Search Console, GA4, search data
│  └─ next      package for Next.js (later)
└─ infra/       compose, Caddy
```

## The life of a page

A page moves through these states:

`candidate → approved → briefed → drafted → checked → published`

- If a check fails: `checked → held → fixed by a person → published`
- Later, after we measure: the page is `refreshed`, `merged` with a better page, or hidden from search (`noindex`).

## The data

Each row belongs to one site (`site_id`). Each query filters by site. This keeps the clients apart.

| Table | What it keeps |
|---|---|
| `sites` | Domain, path (default `/blog`), framework, settings, budget |
| `kb_chunks` | Small pieces of knowledge, their source and a vector for search |
| `keywords` | Questions, search volume, AI gap score, page type, status |
| `posts` | Pages, their state and content |
| `checks` | The result of each check, with reasons |
| `metrics` | Daily impressions, clicks and position |
| `citations` | Which AI named the client, for which question |
| `runs` | Each job: AI tokens and cost |
| `secrets` | Encrypted keys for each site |

## The agents

| Agent | Gets | Gives |
|---|---|---|
| Researcher | Knowledge, search data, common questions | A ranked list of questions |
| Briefer | One question and the knowledge | A plan for the page |
| Writer | The plan and the knowledge | The page as structured data (JSON) |
| Fact checker | The page and the knowledge | A source for each claim |
| Reviewer | The page and a scoring guide | A score and reasons |
| Linker | A new page and the old pages | New links from old pages |
| Refresher | Search results over time and a page | An updated page, or a merge |

The writer never writes HTML. It writes structured data. The CMS turns this data into a page. Each agent output must match a fixed format. If it does not match, the agent tries one more time. Then the job stops.

```json
{
  "template": "answer",
  "slug": "what-is-a-digital-twin",
  "title": "What is a digital twin?",
  "answer": "40 to 60 words",
  "sections": [{ "h2": "…", "blocks": [] }],
  "faq": [{ "q": "…", "a": "…" }],
  "links": { "internal": [], "outbound": [] },
  "claims": [{ "text": "…", "chunk_ids": [] }],
  "jsonld": ["Article", "FAQPage"]
}
```

## The checks in detail

| Check | How | Pass when |
|---|---|---|
| Facts | Find a knowledge piece for each claim. An AI confirms that the piece supports the claim. | All claims have support |
| Rules | An AI compares the page with the client's forbidden list | No match |
| Original | Compare the page with the site's other pages | Similarity below 0.88 |
| Structure | Validate the markup, the answer length, the headings and the links | At least 3 links to the site's own pages. Links to other sites only if approved |
| Review | A second AI scores the page with a guide | Score 8 of 10 or more |

## One door to any CMS

The engine talks to a CMS through one interface. To support a new CMS, we add one new class. We do not change the engine.

```ts
interface ContentStore {
  upsert(site: Site, post: Draft): Promise<{ id: string; url: string }>
  unpublish(site: Site, id: string): Promise<void>
  list(site: Site, since?: Date): Promise<PostRef[]>
}
```

The first class is for EmDash. Each site has its own EmDash token with limited rights (role Author).

## How to connect a site

Each site does this one time. Change `engine` to the engine's address and `site` to the site's id.

**Vercel** (`vercel.json`). Put this rule before any rule that catches all paths.

```json
{ "rewrites": [
  { "source": "/blog/:path*",
    "destination": "https://engine/s/site/blog/:path*" }
] }
```

**Next.js** (`next.config.ts`)

```ts
async rewrites() {
  return { beforeFiles: [
    { source: "/blog/:path*",
      destination: "https://engine/s/site/blog/:path*" },
  ] };
}
```

**Netlify** (`_redirects`)

```text
/blog/*  https://engine/s/site/blog/:splat  200!
```

**Nginx**

```nginx
location /blog/ {
  proxy_pass https://engine/s/site/blog/;
  proxy_set_header X-Forwarded-Host $host;
}
```

**Cloudflare** (a Worker on the route `example.com/blog/*`)

```js
export default {
  fetch(req) {
    const u = new URL(req.url);
    return fetch("https://engine/s/site" + u.pathname + u.search, req);
  },
};
```

Then add these lines to `robots.txt`:

```text
Sitemap: https://example.com/blog/sitemap.xml
User-agent: GPTBot
Allow: /blog/
```

Add the same `Allow` rule for ClaudeBot and PerplexityBot.

Important: the page's main address (canonical URL) comes from the site settings, not from the request. This stops a false address from going into the page.

## The content API (later)

This is for sites that want to show the pages inside their own app.

```text
GET  /v1/sites/{site}/posts?updated_since=…
GET  /v1/sites/{site}/posts/{slug}

POST https://example.com/api/revalidate   (the engine tells the site that a page changed)
     X-Engine-Signature: sha256=<signature of the body>
```

## The schedule

All times use the site's time zone.

| Job | When | What it does |
|---|---|---|
| `kb.crawl` | Sunday 00:00 | Reads the live site |
| `kb.code` | When code changes | Reads the client's code (read only) |
| `research` | Monday 02:00 | Finds 15 to 25 questions |
| `write` | Each day 06:00 | Writes pages from the approved list |
| `check → publish` | After `write` | Checks and publishes, up to the daily limit |
| `metrics` | Each day 05:00 | Gets search and sign-up results |
| `link` | Each day 01:00 | Adds links from old pages to new pages |
| `refresh` | Thursday 03:00 | Updates, merges or hides weak pages |
| `citations` | Sunday 04:00 | Asks AI assistants 30 to 50 questions |

Each job can run again safely. A failed job tries again later. Before each AI call, the engine checks the site's budget.

## How we measure

| What | From |
|---|---|
| Search | Google Search Console API |
| Sign-ups | Google Analytics 4, with a tag on each link |
| ChatGPT | OpenAI API with web search |
| Perplexity | Sonar API |
| Gemini | Gemini API with Google Search |
| Google AI answers | DataForSEO search data |

The AI services can answer a bit differently in their apps. So we use these numbers to see trends.

## Threats and controls

| Threat | Example | Control |
|---|---|---|
| A false sender | A fake webhook or a fake login | Signed webhooks. A one-time code for login. |
| Changed content | Text on a website tells an agent what to do | The agents treat that text as data. Only approved links. The facts check. |
| No record | No one knows why a page went live | A log entry for each page that goes live |
| Leaked secrets | A key or a password gets to the AI | Keys are encrypted. A scan removes secrets before the AI reads code. |
| Too much use | A cost spike or too many jobs | A budget limit, rate limits and job limits |
| Too much access | One site's key opens another site | One EmDash and one key for each site, with limited rights |

## Milestones

| | Step | Done when |
|---|---|---|
| M0 | EmDash test | EmDash works on `/blog` behind a rule, with search markup, a sitemap and a limited key |
| M1 | Base and knowledge | The engine reads a site, its code and our notes, and can search this knowledge |
| M2 | Research and approval | Weekly questions appear, and a person approves them in the admin screen |
| M3 | Write, check, publish | A page goes live on BeMe's test path after all five checks |
| M4 | Measure and improve | Results come in, and the engine updates a real page |
| M5 | Second site | Coinfiliate connects with no change to the engine's code |

---

# Words we use

| Word | Meaning |
|---|---|
| SEO | Work that helps a page appear high in search results |
| AEO | Work that helps an AI assistant name a site in its answer |
| AI agent | A program that uses an AI model to do a task by itself |
| Keyword | A word or question that people type or ask |
| CMS | A system that stores and shows website pages |
| EmDash | An open-source CMS from Cloudflare |
| Framework | The tool a website is built with, for example Next.js or Vite |
| Crawler | A program that reads websites for a search engine or an AI |
| Rewrite rule | A rule that sends one part of a website to another server, and keeps the same address |
| Subdomain | A name in front of the domain, for example `blog.example.com` |
| Knowledge base | The facts the engine keeps about each client |
| Canonical URL | The one main address of a page |
| Schema markup | Hidden labels that tell search engines what a page contains |
