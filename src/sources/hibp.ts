import type { Incident } from "../types";
import { addDays, domainKey, orgKey, safeUrl, utcDate } from "../normalize";
import { makeId } from "../dedupe";

export const HIBP_URL = "https://haveibeenpwned.com/api/v3/breaches";

/**
 * Converts the public HIBP breach catalogue into incidents.
 * Only metadata is kept: name, counts, data class *names* and a link.
 * Descriptions, logos and anything else are intentionally dropped.
 *
 * Licence: CC BY 4.0, attribution + link to haveibeenpwned.com required (see README).
 */
export function parseHibp(json: unknown, today: string, windowDays: number): Incident[] {
  if (!Array.isArray(json)) return [];
  const cutoff = addDays(today, -windowDays);
  const out: Incident[] = [];
  for (const b of json) {
    if (!b || typeof b !== "object") continue;
    const r = b as Record<string, unknown>;
    const name = typeof r.Title === "string" && r.Title ? r.Title : typeof r.Name === "string" ? r.Name : "";
    const date = utcDate(r.AddedDate as string);
    if (!name || !date || date < cutoff || date > today) continue;
    // Skip entries that are not real incidents or are sensitive to the people in them.
    if (r.IsFabricated || r.IsSpamList || r.IsSensitive) continue;

    const key = orgKey(name);
    if (!key) continue;
    const slug = encodeURIComponent(String(r.Name ?? name));
    const people = typeof r.PwnCount === "number" && r.PwnCount > 0 ? Math.round(r.PwnCount) : undefined;
    out.push({
      id: makeId(key, date),
      org: name,
      key,
      domainKey: domainKey(r.Domain as string),
      date,
      people,
      dataTypes: Array.isArray(r.DataClasses) ? r.DataClasses.filter((d): d is string => typeof d === "string") : [],
      status: r.IsVerified ? "confirmed" : "unverified",
      sources: [
        {
          kind: "hibp",
          name: "Have I Been Pwned",
          url: safeUrl(`https://haveibeenpwned.com/PwnedWebsites#${slug}`)!,
        },
      ],
    });
  }
  return out;
}
