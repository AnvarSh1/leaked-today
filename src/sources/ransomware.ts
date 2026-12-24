import type { Incident } from "../types";
import { addDays, countryCode, domainKey, orgKey, safeUrl, utcDate } from "../normalize";
import { makeId } from "../dedupe";

export const RANSOMWARE_URL = "https://api-pro.ransomware.live/victims/recent";

/** Accepts a bare array or an object wrapping one (e.g. {"victims": [...]}). */
export function unwrapList(json: unknown): unknown {
  if (Array.isArray(json) || !json || typeof json !== "object") return json;
  return Object.values(json as Record<string, unknown>).find(Array.isArray) ?? json;
}

/**
 * Converts Ransomware.live "recent victims" into incidents.
 *
 * These are *claims made by attackers* on their leak sites and are always
 * labelled unverified. We keep the victim name, country and the claiming group,
 * and link to the Ransomware.live permalink. We never store or link to the
 * leak site itself (.onion), screenshots, or AI-written descriptions.
 */
export function parseRansomware(json: unknown, today: string, windowDays: number): Incident[] {
  json = unwrapList(json);
  if (!Array.isArray(json)) return [];
  const cutoff = addDays(today, -windowDays);
  const out: Incident[] = [];
  for (const v of json) {
    if (!v || typeof v !== "object") continue;
    const r = v as Record<string, unknown>;
    const name = String(r.victim ?? r.name ?? "").trim();
    const date = utcDate((r.discovered ?? r.attackdate) as string);
    if (!name || !date || date < cutoff || date > today) continue;
    const key = orgKey(name);
    if (!key) continue;
    const group = typeof r.group === "string" && r.group ? r.group : "unknown group";
    out.push({
      id: makeId(key, date),
      org: name,
      key,
      domainKey: domainKey(typeof r.domain === "string" ? r.domain : undefined),
      date,
      dataTypes: [],
      country: countryCode(r.country),
      status: "unverified",
      sources: [
        {
          kind: "ransomware",
          name: "Ransomware.live",
          url: safeUrl(r.url) ?? "https://www.ransomware.live/",
          note: `claimed by ${group}`,
          claim: true,
        },
      ],
    });
  }
  return out;
}
