import type { Env, Incident, Store } from "./types";
import { mergeIncidents, prune } from "./dedupe";
import { emptyStore, loadStore, saveStore } from "./store";
import { HIBP_URL, parseHibp } from "./sources/hibp";
import { RANSOMWARE_URL, parseRansomware } from "./sources/ransomware";
import { FEEDS, itemsToIncidents, parseFeed } from "./sources/rss";

const MIN = 60_000;
const DEFAULT_UA = "leaked-today/1.0 (open source data-leak aggregator)";
/** Only incidents first reported within this many days are ingested from a source. */
const INGEST_WINDOW_DAYS = 7;

async function get(env: Env, url: string, headers: Record<string, string> = {}): Promise<Response> {
  const res = await fetch(url, {
    headers: { "user-agent": env.USER_AGENT || DEFAULT_UA, ...headers },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    // Include a short snippet of the reply: it says *why* (e.g. "Invalid API key" vs a block page).
    const body = (await res.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 200);
    throw new Error(`${url} -> HTTP ${res.status} ${body}`);
  }
  return res;
}

interface Job {
  id: string;
  /** Minimum time between fetches (respecting each source's terms / rate limits). */
  every: number;
  /** News jobs run last and may attach headlines to organisations found elsewhere. */
  news?: boolean;
  enabled?: (env: Env) => boolean;
  run: (env: Env, today: string, known: Incident[]) => Promise<Incident[]>;
}

const JOBS: Job[] = [
  {
    id: "hibp",
    every: 6 * 60 * MIN, // the catalogue is ~1 MB and changes a few times a week
    run: async (env, today) => parseHibp(await (await get(env, HIBP_URL)).json(), today, INGEST_WINDOW_DAYS),
  },
  {
    id: "ransomware",
    // Ransomware.live caches for 30 minutes; polling faster is against its fair use rules.
    every: 29 * MIN,
    enabled: (env) => Boolean(env.RANSOMWARE_LIVE_API_KEY),
    run: async (env, today) =>
      parseRansomware(
        await (await get(env, RANSOMWARE_URL, { "x-api-key": env.RANSOMWARE_LIVE_API_KEY!.trim() })).json(),
        today,
        INGEST_WINDOW_DAYS,
      ),
  },
  ...FEEDS.map(
    (feed): Job => ({
      id: `rss:${feed.id}`,
      every: 25 * MIN,
      news: true,
      run: async (env, today, known) =>
        itemsToIncidents(parseFeed(await (await get(env, feed.url)).text()), feed, known, today, INGEST_WINDOW_DAYS),
    }),
  ),
];

export async function runIngest(env: Env, now = new Date()): Promise<Store> {
  const today = now.toISOString().slice(0, 10);
  const store = (await loadStore(env)) ?? emptyStore();
  const retention = Number(env.RETENTION_DAYS) || 14;

  let incidents = store.incidents;
  const lastFetched = { ...store.lastFetched };

  // Non-news first, so headlines can be attached to what they found.
  for (const job of [...JOBS.filter((j) => !j.news), ...JOBS.filter((j) => j.news)]) {
    if (job.enabled && !job.enabled(env)) {
      console.warn(`source ${job.id} disabled: required secret is not set`);
      continue;
    }
    const last = lastFetched[job.id] ? Date.parse(lastFetched[job.id]) : 0;
    if (now.getTime() - last < job.every) continue;
    try {
      const recentKnown = incidents.filter((i) => i.date >= new Date(now.getTime() - 7 * 86_400_000).toISOString().slice(0, 10));
      const found = await job.run(env, today, recentKnown);
      console.log(`source ${job.id}: ${found.length} incidents`);
      incidents = mergeIncidents(incidents, found);
      lastFetched[job.id] = now.toISOString();
    } catch (err) {
      // One broken source must never take the others down. Retried next run.
      console.error(`source ${job.id} failed:`, err instanceof Error ? err.message : err);
    }
  }

  const next: Store = {
    version: 1,
    updatedAt: now.toISOString(),
    incidents: prune(incidents, today, retention),
    lastFetched,
  };
  await saveStore(env, next);
  return next;
}
