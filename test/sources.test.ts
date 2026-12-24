import { describe, expect, it } from "vitest";
import { parseHibp } from "../src/sources/hibp";
import { parseRansomware } from "../src/sources/ransomware";

const TODAY = "2026-12-24";

describe("parseHibp", () => {
  const breaches = [
    { Name: "ExampleShop", Title: "Example Shop", Domain: "exampleshop.com", BreachDate: "2020-01-01",
      AddedDate: "2026-12-24T08:00:00Z", PwnCount: 1_234_567, DataClasses: ["Email addresses", "Passwords"],
      IsVerified: true, IsFabricated: false, IsSensitive: false, IsSpamList: false, Description: "<p>secret prose</p>" },
    { Name: "Old", Title: "Old", AddedDate: "2019-01-01T00:00:00Z", PwnCount: 5, DataClasses: [], IsVerified: true },
    { Name: "Fake", Title: "Fake", AddedDate: TODAY + "T01:00:00Z", PwnCount: 5, DataClasses: [], IsFabricated: true },
    { Name: "Adult", Title: "Adult", AddedDate: TODAY + "T01:00:00Z", PwnCount: 5, DataClasses: [], IsSensitive: true },
    { Name: "Unver", Title: "Unver Co", AddedDate: "2026-12-22T01:00:00Z", PwnCount: 0, DataClasses: ["Usernames"], IsVerified: false },
  ];

  it("maps recent real breaches and drops old, fabricated and sensitive ones", () => {
    const out = parseHibp(breaches, TODAY, 7);
    expect(out.map((i) => i.org)).toEqual(["Example Shop", "Unver Co"]);
    const [a, b] = out;
    expect(a).toMatchObject({ date: "2026-12-24", people: 1_234_567, status: "confirmed", domainKey: "exampleshop" });
    expect(a.dataTypes).toEqual(["Email addresses", "Passwords"]);
    expect(a.sources[0]).toMatchObject({ kind: "hibp", url: "https://haveibeenpwned.com/PwnedWebsites#ExampleShop" });
    expect(b.status).toBe("unverified");
    expect(b.people).toBeUndefined();
  });

  it("never keeps descriptions or other free text", () => {
    expect(JSON.stringify(parseHibp(breaches, TODAY, 7))).not.toContain("secret prose");
  });

  it("tolerates garbage input", () => {
    expect(parseHibp({ nope: 1 }, TODAY, 7)).toEqual([]);
    expect(parseHibp([null, 3, "x"], TODAY, 7)).toEqual([]);
  });
});

describe("parseRansomware", () => {
  const victims = [
    { victim: "Lancer Insurance", discovered: "2026-12-24T03:35:28+00:00", country: "US", group: "examplegroup",
      domain: "lancerinsurance.com", url: "https://www.ransomware.live/id/abc",
      claim_url: "http://xyz.onion/post", description: "[AI generated] prose", screenshot: "https://images.example/x.png" },
    { victim: "", discovered: "2026-12-24T03:35:28+00:00" },
    { victim: "Too Old", discovered: "2026-01-01T00:00:00+00:00" },
    { victim: "No Country", discovered: "2026-12-23T10:00:00+00:00", country: "", group: "g2" },
  ];

  it("labels every entry an unverified claim with attribution", () => {
    const out = parseRansomware(victims, TODAY, 7);
    expect(out.map((i) => i.org)).toEqual(["Lancer Insurance", "No Country"]);
    expect(out[0]).toMatchObject({ status: "unverified", country: "US", date: "2026-12-24", domainKey: "lancerinsurance" });
    expect(out[0].sources[0]).toMatchObject({ kind: "ransomware", claim: true, note: "claimed by examplegroup", url: "https://www.ransomware.live/id/abc" });
    expect(out[1].country).toBeUndefined();
  });

  it("accepts a response that wraps the list in an object", () => {
    expect(parseRansomware({ count: 2, victims: victims }, TODAY, 7)).toHaveLength(2);
  });

  it("never stores leak-site links, screenshots or descriptions", () => {
    const json = JSON.stringify(parseRansomware(victims, TODAY, 7));
    expect(json).not.toContain(".onion");
    expect(json).not.toContain("screenshot");
    expect(json).not.toContain("AI generated");
  });
});
