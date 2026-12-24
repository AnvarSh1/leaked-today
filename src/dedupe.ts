import type { Incident, SourceKind, Status } from "./types";
import { addDays, daysBetween, shortHash } from "./normalize";

/** Reports about the same organisation this many days apart are one incident. */
export const MERGE_WINDOW_DAYS = 3;

const STATUS_RANK: Record<Status, number> = { confirmed: 3, reported: 2, unverified: 1 };
/** Lower number = more authoritative spelling of the organisation name. */
const NAME_PRIORITY: Record<SourceKind, number> = { hibp: 0, ransomware: 1, news: 2 };

type Keyed = Pick<Incident, "key" | "domainKey">;

/** Same organisation if names match, or one's domain label matches the other's name/domain. */
export function sameOrg(a: Keyed, b: Keyed): boolean {
  if (a.key.length >= 3 && a.key === b.key) return true;
  if (a.domainKey && (a.domainKey === b.domainKey || a.domainKey === b.key)) return true;
  if (b.domainKey && b.domainKey === a.key) return true;
  return false;
}

function namePriority(i: Incident): number {
  return Math.min(...i.sources.map((s) => NAME_PRIORITY[s.kind]), 9);
}

export function makeId(key: string, date: string): string {
  return shortHash(`${key}|${date}`);
}

function mergeInto(base: Incident, extra: Incident): void {
  // Display name: prefer the most authoritative source's spelling.
  if (namePriority(extra) < namePriority(base)) {
    base.org = extra.org;
    base.key = extra.key;
  }
  base.domainKey ??= extra.domainKey;
  if (extra.date < base.date) base.date = extra.date;
  if (extra.people !== undefined) base.people = Math.max(base.people ?? 0, extra.people);
  base.country ??= extra.country;
  if (STATUS_RANK[extra.status] > STATUS_RANK[base.status]) base.status = extra.status;

  const types = new Set(base.dataTypes);
  for (const t of extra.dataTypes) types.add(t);
  base.dataTypes = [...types];

  const seen = new Set(base.sources.map((s) => s.url));
  for (const s of extra.sources) {
    if (!seen.has(s.url)) {
      base.sources.push(s);
      seen.add(s.url);
    }
  }
}

/**
 * Merges `incoming` into `existing` (by organisation, within MERGE_WINDOW_DAYS),
 * keeping every source link. Idempotent: merging the same data twice changes nothing.
 * Returns a new array; inputs are not mutated.
 */
export function mergeIncidents(existing: Incident[], incoming: Incident[]): Incident[] {
  const out: Incident[] = existing.map((i) => structuredClone(i));
  for (const inc of incoming) {
    const match = out.find((o) => sameOrg(o, inc) && daysBetween(o.date, inc.date) <= MERGE_WINDOW_DAYS);
    if (match) mergeInto(match, structuredClone(inc));
    else out.push(structuredClone(inc));
  }
  return out;
}

/** Drops incidents older than `retentionDays` before `today`. */
export function prune(incidents: Incident[], today: string, retentionDays: number): Incident[] {
  const cutoff = addDays(today, -retentionDays);
  return incidents.filter((i) => i.date >= cutoff);
}
