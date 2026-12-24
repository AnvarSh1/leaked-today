import { describe, expect, it } from "vitest";
import { extractOrg, itemsToIncidents, looksLikeIncident, parseFeed, titleMentions } from "../src/sources/rss";
import type { Incident } from "../src/types";

const RSS = `<?xml version="1.0"?><rss version="2.0"><channel><title>Feed</title>
<item><title><![CDATA[Acme confirms data breach affecting 2 million customers]]></title>
<link>https://news.example/acme?channel=rss&amp;x=1</link><pubDate>Thu, 24 Dec 2026 12:09:00 +0100</pubDate>
<description>Body text &lt;b&gt;here&lt;/b&gt;</description></item>
<item><title>Tom &amp; Jerry&#39;s hacked</title><link>javascript:alert(1)</link></item>
</channel></rss>`;

const ATOM = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Datalek bij Voorbeeld BV</title>
<link href="https://nieuws.example/1"/><updated>2026-12-24T10:00:00Z</updated><summary>x</summary></entry></feed>`;

describe("parseFeed", () => {
  it("reads RSS with CDATA, entities and dates; drops items with unsafe links", () => {
    const items = parseFeed(RSS);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      title: "Acme confirms data breach affecting 2 million customers",
      link: "https://news.example/acme?channel=rss&x=1",
      published: "2026-12-24T11:09:00.000Z",
    });
    expect(items[0].summary).toBe("Body text here");
  });
  it("reads Atom entries", () => {
    expect(parseFeed(ATOM)).toEqual([
      { title: "Datalek bij Voorbeeld BV", link: "https://nieuws.example/1", published: "2026-12-24T10:00:00.000Z", summary: "x" },
    ]);
  });
});

describe("looksLikeIncident", () => {
  it("accepts breach headlines in English and Dutch", () => {
    expect(looksLikeIncident("Acme confirms data breach")).toBe(true);
    expect(looksLikeIncident("Datalek bij gemeente")).toBe(true);
  });
  it("rejects follow-ups about old incidents", () => {
    expect(looksLikeIncident("MoneyGram schikt datalek na social engineering")).toBe(false);
    expect(looksLikeIncident("Acme agrees to $5 million settlement after 2024 cyberattack")).toBe(false);
  });
  it("rejects vulnerability and unrelated stories", () => {
    expect(looksLikeIncident("Microsoft patches zero-day exploited in the wild")).toBe(false);
    expect(looksLikeIncident("New phone launches next week")).toBe(false);
  });
});

describe("extractOrg", () => {
  const cases: [string, string | undefined][] = [
    ["Acme confirms data breach affecting 2 million customers", "Acme"],
    ["Northwind Traders hit by ransomware attack", "Northwind Traders"],
    ["Contoso hacked, customer records stolen", "Contoso"],
    ["Data breach at Fabrikam exposes patient records", "Fabrikam"],
    ["Ransomware attack on University of Example disrupts classes", "University of Example"],
    ["Hackers steal data from Globex Corporation after phishing", "Globex Corporation"],
    ["Datalek bij Voorbeeld BV treft klanten", "Voorbeeld BV"],
    ["Roompot getroffen door datalek: 'gegevens gasten gestolen'", "Roompot"],
    ["Microsoft waarschuwt voor hack van Ivanti-platform", undefined],
    ["Hackers breach unnamed company", undefined],
    ["New ransomware strain spreads", undefined],
  ];
  it.each(cases)("%s", (title, expected) => {
    expect(extractOrg(title)).toBe(expected);
  });
});

describe("titleMentions", () => {
  it("matches whole words only and ignores legal suffixes", () => {
    expect(titleMentions("Lancer Insurance confirms cyberattack", "Lancer Insurance Co.")).toBe(true);
    expect(titleMentions("Acmeville hit by hackers", "Acme")).toBe(false);
    expect(titleMentions("Big breach", "Big")).toBe(false); // too short to be safe
  });
});

describe("itemsToIncidents", () => {
  const known: Incident[] = [
    { id: "k1", org: "Lancer Insurance", key: "lancerinsurance", date: "2026-12-22", dataTypes: [], status: "unverified",
      country: "US", sources: [{ kind: "ransomware", name: "Ransomware.live", url: "https://www.ransomware.live/id/1", claim: true }] },
  ];
  const feed = { name: "Example News" };
  const items = [
    { title: "Lancer Insurance confirms cyberattack", link: "https://n.example/1", published: "2026-12-24T09:00:00Z", summary: "" },
    { title: "Acme confirms data breach affecting 2 million customers", link: "https://n.example/2", published: "2026-12-24T09:00:00Z", summary: "" },
    { title: "Hackers breach unnamed company", link: "https://n.example/3", published: "2026-12-24T09:00:00Z", summary: "" },
    { title: "Acme old story: data breach", link: "https://n.example/4", published: "2026-10-01T09:00:00Z", summary: "" },
  ];

  it("attaches headlines to known organisations, extracts new ones, drops the rest", () => {
    const out = itemsToIncidents(items, feed, known, "2026-12-24", 7);
    expect(out).toHaveLength(2);
    // attached to the known organisation, keeping its key and first-reported date
    expect(out[0]).toMatchObject({ org: "Lancer Insurance", key: "lancerinsurance", date: "2026-12-22", status: "confirmed" });
    expect(out[0].sources[0]).toMatchObject({ kind: "news", name: "Example News", title: "Lancer Insurance confirms cyberattack" });
    // new organisation from the headline, with the people count parsed
    expect(out[1]).toMatchObject({ org: "Acme", date: "2026-12-24", people: 2_000_000, status: "confirmed" });
  });
});
