import { describe, expect, it } from "vitest";
import { domainKey, orgKey, parseCount, safeUrl, utcDate } from "../src/normalize";

describe("orgKey", () => {
  it("ignores case, punctuation, accents and legal suffixes", () => {
    expect(orgKey("Acme Corp.")).toBe("acme");
    expect(orgKey("ACME, Inc")).toBe("acme");
    expect(orgKey("Café Müller GmbH")).toBe("cafemuller");
    expect(orgKey("The Example Company")).toBe("example");
    expect(orgKey("Lancer Insurance")).toBe("lancerinsurance");
  });
  it("keeps a lone word even if it looks like a suffix", () => {
    expect(orgKey("Company")).toBe("company");
  });
});

describe("domainKey", () => {
  it("extracts the registrable label", () => {
    expect(domainKey("https://www.Example.com/path")).toBe("example");
    expect(domainKey("shop.example.co.uk")).toBe("example");
    expect(domainKey("lancerinsurance.com")).toBe("lancerinsurance");
  });
  it("returns undefined for junk or very short labels", () => {
    expect(domainKey("")).toBeUndefined();
    expect(domainKey("localhost")).toBeUndefined();
    expect(domainKey("a.io")).toBeUndefined();
  });
});

describe("parseCount", () => {
  it("reads counts with multipliers followed by a people word", () => {
    expect(parseCount("Hackers steal data of 37 million customers")).toBe(37_000_000);
    expect(parseCount("1.5 million users affected")).toBe(1_500_000);
    expect(parseCount("Datalek treft 1,2 miljoen klanten")).toBe(1_200_000);
  });
  it("ignores numbers that are not counts of people", () => {
    expect(parseCount("Hack costs 37 million dollars")).toBeUndefined();
    expect(parseCount("Breach at Acme")).toBeUndefined();
  });
});

describe("safeUrl / utcDate", () => {
  it("accepts only http(s), never onion leak sites", () => {
    expect(safeUrl("https://example.com/a")).toBe("https://example.com/a");
    expect(safeUrl("javascript:alert(1)")).toBeUndefined();
    expect(safeUrl("http://abcdefghijklmnop.onion/post")).toBeUndefined();
    expect(safeUrl(42)).toBeUndefined();
  });
  it("converts timestamps to UTC dates", () => {
    expect(utcDate("2026-12-24T23:30:00-05:00")).toBe("2026-12-25");
    expect(utcDate("nonsense")).toBeUndefined();
  });
});
