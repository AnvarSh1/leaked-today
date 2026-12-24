/** Helpers for normalising organisation names, dates, counts and URLs. */

const LEGAL_SUFFIXES = new Set([
  "inc", "incorporated", "llc", "llp", "lp", "ltd", "limited", "corp", "corporation",
  "co", "company", "plc", "gmbh", "ag", "sa", "sas", "sarl", "bv", "nv", "srl", "spa",
  "ab", "oy", "as", "aps", "pty", "pte", "kk", "sl", "ltda",
]);

function fold(s: string): string {
  return s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** Lower-cased words of an organisation name without punctuation or legal suffixes. */
export function orgWords(name: string): string[] {
  const words = fold(name)
    .replace(/\([^)]*\)/g, " ")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter(Boolean);
  while (words.length > 1 && LEGAL_SUFFIXES.has(words[words.length - 1])) words.pop();
  if (words.length > 1 && words[0] === "the") words.shift();
  return words;
}

/** Key used to decide whether two reports are about the same organisation. */
export function orgKey(name: string): string {
  return orgWords(name).join("");
}

/** "https://www.Example.co.uk/path" -> "example". Returns undefined if unusable. */
export function domainKey(domain: string | undefined | null): string | undefined {
  if (!domain) return undefined;
  let host = domain.trim().toLowerCase();
  host = host.replace(/^[a-z]+:\/\//, "").split(/[/?#]/)[0].replace(/^www\./, "");
  const parts = host.split(".").filter(Boolean);
  if (parts.length < 2) return undefined;
  const secondLevel = new Set(["co", "com", "org", "net", "gov", "ac", "edu"]);
  const label =
    parts.length >= 3 && secondLevel.has(parts[parts.length - 2])
      ? parts[parts.length - 3]
      : parts[parts.length - 2];
  const key = label.replace(/[^a-z0-9]/g, "");
  return key.length >= 3 ? key : undefined;
}

/** UTC calendar date (YYYY-MM-DD) of a timestamp, or undefined if unparsable. */
export function utcDate(input: string | number | Date | undefined | null): string | undefined {
  if (input === undefined || input === null || input === "") return undefined;
  const d = input instanceof Date ? input : new Date(input);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  return Math.abs(Date.parse(a + "T00:00:00Z") - Date.parse(b + "T00:00:00Z")) / 86_400_000;
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(date + "T00:00:00Z") + days * 86_400_000).toISOString().slice(0, 10);
}

/** Only plain http(s) URLs may be stored or rendered as links. */
export function safeUrl(url: unknown): string | undefined {
  if (typeof url !== "string") return undefined;
  try {
    const u = new URL(url.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return undefined;
    if (u.hostname.endsWith(".onion")) return undefined; // never link to leak sites
    return u.toString();
  } catch {
    return undefined;
  }
}

/** Two-letter uppercase country code, or undefined. */
export function countryCode(c: unknown): string | undefined {
  if (typeof c !== "string") return undefined;
  const v = c.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(v) ? v : undefined;
}

const MULTIPLIERS: Record<string, number> = {
  thousand: 1e3, k: 1e3, duizend: 1e3,
  million: 1e6, m: 1e6, mln: 1e6, miljoen: 1e6,
  billion: 1e9, bn: 1e9, miljard: 1e9,
};

/**
 * Pulls an affected-people count out of a headline such as
 * "37 million customers" or "1,2 miljoen klanten". Conservative: returns
 * undefined unless the number is followed by a multiplier and a people-word.
 */
export function parseCount(text: string): number | undefined {
  const re =
    /(\d{1,3}(?:[.,]\d{1,3})?)\s*(thousand|million|billion|miljoen|miljard|duizend|mln|bn|k|m)\b\s+(?:\w+\s+)?(?:people|users|customers|accounts|records|patients|members|employees|individuals|clients|klanten|gebruikers|accounts|mensen|patiënten|medewerkers)/i;
  const m = re.exec(text);
  if (!m) return undefined;
  const n = parseFloat(m[1].replace(",", "."));
  const mult = MULTIPLIERS[m[2].toLowerCase()];
  return Number.isFinite(n) && mult ? Math.round(n * mult) : undefined;
}

/** FNV-1a hash as 8 hex chars; small, deterministic id material. */
export function shortHash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}
