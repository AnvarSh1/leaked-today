# Leaked Today

A minimal, open source aggregator of data leaks reported worldwide.
One narrow column: *"Your data was probably leaked N times today."*, then a list
of organisation, people affected, data types, country, status and number of sources.

It runs on **Cloudflare Workers** (static assets + Cron Trigger + KV) and needs no LLM.

## What it does

- Every 30 minutes a Cron Trigger fetches the sources below.
- Each report becomes an *incident*. Reports about the same organisation within
  3 days are merged (see [Deduplication](#deduplication)); **every source link is kept**.
- The Worker renders the page as HTML from KV. Fonts and CSS are static assets.
- It stores **metadata only**: organisation name, counts, names of data categories,
  country, headline and links. It never stores leaked data, descriptions, screenshots
  or leak-site (`.onion`) links.

### Status labels

| Label | Meaning |
|---|---|
| **confirmed** | Verified breach in Have I Been Pwned, or a news headline saying the organisation confirmed/disclosed it |
| **reported** | Covered by a news outlet; not independently verified |
| **unverified claim** | Only an attacker's claim from a ransomware leak site. May be false. Always marked "unverified attacker claim" next to its source link |

"Today" means *first reported today (UTC)*: HIBP's *added* date, Ransomware.live's
*discovered* date, or an article's publish date. It is not when the breach happened.

## Sources and their terms

I read the terms of each source on 2026-12-24. **Re-check them before you launch;
terms change.** None of this is legal advice.

| Source | What we use | Terms that matter |
|---|---|---|
| [Have I Been Pwned](https://haveibeenpwned.com/API/v3) `GET /api/v3/breaches` | Breach list: name, domain, date added, count, data class names | Free, no key. Data is **CC BY 4.0**: you must show clear attribution with a link to haveibeenpwned.com wherever the data appears (the footer does). Must send an accurate `User-Agent` (set `USER_AGENT`). No impersonation, no misrepresenting the source. We skip fabricated, spam-list and *sensitive* breaches and drop descriptions. |
| [Ransomware.live](https://www.ransomware.live/api) **Pro API** `GET /victims/recent` | Victim name, country, discovery date, claiming group, permalink | **Free API key required**, [terms](https://www.ransomware.live/t&c). Non-commercial use incl. open source is allowed **with attribution** ("Source: Ransomware.live" with a link; in the footer and on every row). **Commercial use is prohibited without written approval.** **You may not stand up your own API or feed that re-serves the data**, so this project deliberately exposes **no JSON endpoint**, only the HTML page. Poll at most every 30 minutes (the data is cached 30 minutes). **One API key per organisation.** The free keyless v1/v2 API is *personal use only* and "subject to additional restrictions", so it is **not used**: without a key the source is skipped. |
| [BleepingComputer](https://www.bleepingcomputer.com/feed/) RSS | Headline + link | Public feed. Their [terms](https://www.bleepingcomputer.com/terms-of-use/) reserve copyright and forbid republishing text/images, so we keep only headline and link and send readers to them. |
| [Security.NL](https://www.security.nl/rss/headlines.xml) RSS | Headline + link | Public feed. I found no published feed terms and no `robots.txt`. Same headline-and-link-only approach. Consider asking them. |
| [The Record](https://therecord.media/feed), [SecurityWeek](https://www.securityweek.com/feed/), [DataBreaches.net](https://databreaches.net/feed/) RSS | Headline + link | Public feeds. I did **not** find a terms page I could read for The Record and SecurityWeek (404), and DataBreaches.net's about page returned 403. Their robots.txt allows crawling. Headline-and-link-only. **Review or remove them in `src/sources/rss.ts` (`FEEDS`).** |
| TechCrunch | **Not used** | Terms of Service forbid scrapers/robots extracting data. |

Rules the code follows for every source: identify itself with a User-Agent, fetch
no more often than needed (HIBP every 6 h, others 25–30 min), cap each request at
20 s, and let one failing source not affect the others.

## Deduplication

`src/dedupe.ts`. Two reports are the same incident when the organisation matches
**and** their first-reported dates are within 3 days (`MERGE_WINDOW_DAYS`).

- Organisation key: lower-case, accents and punctuation removed, legal suffixes
  (Inc, Ltd, GmbH, B.V., ...) and a leading "The" dropped: `Acme Corp.` = `ACME, Inc`.
- A domain also matches: `lancerinsurance.com` matches "Lancer Insurance".
- News headlines are first matched against organisations already known from HIBP
  and Ransomware.live (whole-word match); otherwise the organisation is extracted from
  the headline with fixed patterns (English and Dutch).
- Merge result: earliest date, strongest status, largest people count, union of data
  types, name spelling from the most authoritative source (HIBP, then Ransomware.live,
  then news), and all distinct source URLs. Merging is idempotent.

## Where an LLM would really help (not used yet)

1. **Organisation extraction from headlines.** The pattern matcher is precise but misses
   many headlines and sometimes picks the wrong party (a vendor instead of the victim).
   A small model reading title + summary and returning `{organisation, is_new_incident}` is the
   single biggest quality win.
2. **Telling new incidents from follow-ups** (settlements, lawsuits, analysis of old breaches).
   Today a keyword list does this.
3. **Matching aliases** ("Meta" vs "Facebook", subsidiaries vs parents) which string keys cannot.
4. **Data types and counts** stated only in article text (we read headlines only).

Cloudflare Workers AI is the natural fit. Keep the model's output strictly structured
and validated, and keep it out of the dedup key path so merges stay deterministic.

## Setup on Cloudflare

You connect the repository yourself; nothing here deploys automatically.

1. **Get a Ransomware.live API key** (free): <https://www.ransomware.live/my>. Read their
   terms first (see table above).
2. In the Cloudflare dashboard: **Workers & Pages → Create → Import a repository**, and pick this repo.
   Build command: none (leave empty). Deploy command: `npx wrangler deploy`.
3. `wrangler.jsonc` already declares everything:
   - `assets` serving `./public`, with the Worker running first for `/`;
   - a Cron Trigger `*/30 * * * *`;
   - a KV binding `LEAKS`. It has no `id`, so Wrangler **creates the namespace on first deploy**.
     If your setup does not auto-provision, run `npx wrangler kv namespace create LEAKS` and add the
     returned `"id"` to the `kv_namespaces` entry.
4. **Add the secret**: Worker → Settings → Variables and Secrets → add secret
   `RANSOMWARE_LIVE_API_KEY`. (CLI: `npx wrangler secret put RANSOMWARE_LIVE_API_KEY`.)
   Without it the Ransomware.live source is skipped and everything else still works.
5. `USER_AGENT` is preset in `wrangler.jsonc` (`vars`) and points at this repository. If you fork,
   change it to identify your deployment (a contact URL or address is ideal). HIBP asks for an accurate user agent.
6. **Update the credit link** `REPO_URL` in `src/render.ts` if you fork.
7. Open the site. The first visit triggers a first fetch; after that the cron keeps it fresh.
   Add a custom domain under Worker → Settings → Domains & Routes if you like.

Cron Triggers run on the deployed Worker only. Retention defaults to 14 days
(`RETENTION_DAYS`); the page shows today and the two days before.

### Local development

```sh
npm install
npm test            # parsing + deduplication tests
npm run typecheck
echo 'RANSOMWARE_LIVE_API_KEY=your-key' > .dev.vars   # optional, never commit
npm run dev         # http://localhost:8787, first visit fetches sources
# trigger the cron locally:
curl "http://localhost:8787/cdn-cgi/handler/scheduled?cron=*/30+*+*+*+*"
```

## Project layout

```
src/index.ts            Worker: renders "/" from KV; cron handler
src/ingest.ts           runs each source (with per-source throttling) and merges
src/sources/hibp.ts     Have I Been Pwned parser
src/sources/ransomware.ts  Ransomware.live parser
src/sources/rss.ts      RSS/Atom parser, headline detection, organisation extraction, FEEDS list
src/dedupe.ts           organisation matching and merging
src/render.ts           HTML page
public/                 CSS, Inter (self-hosted, SIL OFL), favicon
test/                   vitest tests
```

## Limitations

- Headline-based news detection is heuristic: expect misses and the occasional wrong organisation.
- "People affected" and "data types" are often unknown; the page says so instead of guessing.
- Counts of "today" follow UTC and first-report dates, so a late-reported old breach counts as today.
- Ransomware.live claims are not evidence of a breach, and a listed victim may dispute it.

## Credit

Licensed under the [MIT License](LICENSE). The MIT license only requires keeping the
copyright notice in copies of the code. **Separately, and only as a request:** if you host your own
instance, please keep a visible credit (the "leaked today" link in the footer, or similar) so people
can find the project. Required attribution to the *data sources* (Have I Been Pwned, Ransomware.live)
is a different matter: those are conditions of their terms and the footer must keep them.

Inter is © The Inter Project Authors, SIL Open Font License 1.1 (`public/inter-LICENSE.txt`).
