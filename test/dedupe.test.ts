import { describe, expect, it } from "vitest";
import { MERGE_WINDOW_DAYS, mergeIncidents, prune, sameOrg } from "../src/dedupe";
import { domainKey, orgKey } from "../src/normalize";
import type { Incident, SourceRef, Status } from "../src/types";

function inc(org: string, date: string, source: SourceRef, extra: Partial<Incident> = {}): Incident {
  return { id: org + date, org, key: orgKey(org), date, dataTypes: [], status: "unverified", sources: [source], ...extra };
}
const hibp = (u = "https://haveibeenpwned.com/PwnedWebsites#X"): SourceRef => ({ kind: "hibp", name: "Have I Been Pwned", url: u });
const rw = (u = "https://www.ransomware.live/id/1"): SourceRef => ({ kind: "ransomware", name: "Ransomware.live", url: u, claim: true });
const news = (u: string): SourceRef => ({ kind: "news", name: "News", url: u, title: "t" });

describe("sameOrg", () => {
  it("matches by key or by domain label", () => {
    expect(sameOrg({ key: "acme" }, { key: "acme" })).toBe(true);
    expect(sameOrg({ key: "acmeshop", domainKey: "acme" }, { key: "acme" })).toBe(true);
    expect(sameOrg({ key: "acme", domainKey: "acme" }, { key: "x", domainKey: "acme" })).toBe(true);
    expect(sameOrg({ key: "acme" }, { key: "globex" })).toBe(false);
  });
  it("never matches on very short keys", () => {
    expect(sameOrg({ key: "ab" }, { key: "ab" })).toBe(false);
  });
});

describe("mergeIncidents", () => {
  it("merges the same organisation across sources and keeps every source link", () => {
    const a = inc("Acme Corp", "2026-12-24", hibp(), { status: "confirmed", people: 100, dataTypes: ["Emails"] });
    const b = inc("ACME", "2026-12-23", rw(), { country: "NL" });
    const c = inc("Acme", "2026-12-25", news("https://n.example/acme"), { status: "reported", people: 150, dataTypes: ["Passwords", "Emails"] });
    const [m, ...rest] = mergeIncidents([], [a, b, c]);
    expect(rest).toHaveLength(0);
    expect(m.org).toBe("Acme Corp"); // HIBP spelling wins
    expect(m.date).toBe("2026-12-23"); // earliest report
    expect(m.status).toBe("confirmed"); // strongest status
    expect(m.people).toBe(150);
    expect(m.country).toBe("NL");
    expect(m.dataTypes).toEqual(["Emails", "Passwords"]);
    expect(m.sources.map((s) => s.kind)).toEqual(["hibp", "ransomware", "news"]);
  });

  it("matches a company name to its domain across sources", () => {
    const a = inc("Lancer Insurance", "2026-12-24", rw(), { domainKey: domainKey("lancerinsurance.com") });
    const b = inc("Lancer", "2026-12-24", news("https://n.example/l"), { key: "lancer", domainKey: "lancerinsurance" });
    expect(mergeIncidents([], [a, b])).toHaveLength(1);
  });

  it("keeps same-named organisations apart when reports are far apart in time", () => {
    const a = inc("Acme", "2026-12-01", hibp());
    const b = inc("Acme", `2026-12-${String(1 + MERGE_WINDOW_DAYS + 1).padStart(2, "0")}`, rw());
    expect(mergeIncidents([], [a, b])).toHaveLength(2);
  });

  it("keeps different organisations apart on the same day", () => {
    expect(mergeIncidents([], [inc("Acme", "2026-12-24", rw()), inc("Globex", "2026-12-24", rw("https://www.ransomware.live/id/2"))])).toHaveLength(2);
  });

  it("is idempotent and does not duplicate source links", () => {
    const a = inc("Acme", "2026-12-24", rw());
    const once = mergeIncidents([], [a]);
    const twice = mergeIncidents(once, [a, a]);
    expect(twice).toEqual(once);
    expect(twice[0].sources).toHaveLength(1);
  });

  it("does not mutate its inputs", () => {
    const existing = [inc("Acme", "2026-12-24", rw())];
    const snapshot = structuredClone(existing);
    mergeIncidents(existing, [inc("Acme", "2026-12-24", news("https://n.example/x"), { status: "reported" as Status })]);
    expect(existing).toEqual(snapshot);
  });

  it("a press report of an attacker claim is 'reported' but the claim stays labelled", () => {
    const [m] = mergeIncidents([], [inc("Acme", "2026-12-24", rw()), inc("Acme", "2026-12-24", news("https://n.example/a"), { status: "reported" })]);
    expect(m.status).toBe("reported");
    expect(m.sources.find((s) => s.kind === "ransomware")?.claim).toBe(true);
  });
});

describe("prune", () => {
  it("drops incidents older than the retention window", () => {
    const list = [inc("New", "2026-12-20", hibp()), inc("Old", "2026-11-01", hibp("https://x.example/o"))];
    expect(prune(list, "2026-12-24", 14).map((i) => i.org)).toEqual(["New"]);
  });
});
