import type { Incident, Status } from "../types";
import { daysBetween, orgKey, orgWords, parseCount, safeUrl, utcDate } from "../normalize";
import { makeId } from "../dedupe";

export interface FeedItem {
  title: string;
  link: string;
  /** ISO timestamp, if the feed gave a parsable date. */
  published?: string;
  /** Used only for keyword matching; never stored. */
  summary: string;
}

export interface FeedConfig {
  id: string;
  name: string;
  url: string;
}

/**
 * Feeds we read. Each is the outlet's own public RSS feed. We keep only the
 * outlet name, the headline and the link (see README for the terms review).
 */
export const FEEDS: FeedConfig[] = [
  { id: "bleepingcomputer", name: "BleepingComputer", url: "https://www.bleepingcomputer.com/feed/" },
  { id: "securitynl", name: "Security.NL", url: "https://www.security.nl/rss/headlines.xml" },
  { id: "therecord", name: "The Record", url: "https://therecord.media/feed" },
  { id: "securityweek", name: "SecurityWeek", url: "https://www.securityweek.com/feed/" },
  { id: "databreaches", name: "DataBreaches.net", url: "https://databreaches.net/feed/" },
];

// ---------------------------------------------------------------- XML parsing

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try {
        return String.fromCodePoint(code);
      } catch {
        return m;
      }
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

function clean(raw: string): string {
  let s = raw.trim();
  const cdata = /^<!\[CDATA\[([\s\S]*?)\]\]>$/.exec(s);
  if (cdata) s = cdata[1];
  else s = decodeEntities(s);
  return s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function tag(block: string, name: string): string | undefined {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i").exec(block);
  return m ? clean(m[1]) : undefined;
}

/** Minimal RSS 2.0 / Atom reader (Workers have no DOMParser). */
export function parseFeed(xml: string): FeedItem[] {
  const items: FeedItem[] = [];
  const blocks = xml.match(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi) ?? [];
  for (const b of blocks) {
    const title = tag(b, "title");
    let link = tag(b, "link");
    if (!link) link = /<link[^>]*\shref=["']([^"']+)["']/i.exec(b)?.[1];
    const date = tag(b, "pubDate") ?? tag(b, "published") ?? tag(b, "updated") ?? tag(b, "dc:date");
    const t = date ? Date.parse(date) : NaN;
    const url = safeUrl(link ? decodeEntities(link) : undefined);
    if (!title || !url) continue;
    items.push({
      title,
      link: url,
      published: Number.isNaN(t) ? undefined : new Date(t).toISOString(),
      summary: tag(b, "description") ?? tag(b, "summary") ?? "",
    });
  }
  return items;
}

// ---------------------------------------------------------- incident detection

const BREACH_RE =
  /\b(data breach|breach(?:ed|es)?|data leak|leak(?:ed|s)?|hack(?:ed|ers?)?|cyber ?attack|ransomware|data theft|stolen|exposed|extortion)\b|datalek|gelekt|gehackt|cyberaanval|ransomware|gestolen|buitgemaakt/i;
const VULN_ONLY_RE = /\b(cve-\d|vulnerabilit|patch(?:es|ed)?\b|zero-day|exploit)/i;
const STRONG_RE = /\b(breach|leak|stolen|data theft)|datalek|gelekt|gestolen/i;
const CONFIRM_RE = /\b(confirm(?:s|ed)?|discloses?|disclosed|notif(?:y|ies|ied)|admits?)\b|bevestig/i;

/** Follow-up stories about old incidents (settlements, fines, arrests) are not new leaks. */
const FOLLOWUP_RE = /\b(settle[sd]?|settlement|fined?|lawsuit|sued|sentenced|arrest(?:ed|s)?|pleads?|jailed|charged|class action)\b|schikt|schikking|boete|veroordeeld|aangehouden|gearresteerd/i;

/** Is this headline about an incident at an organisation (rather than a vulnerability, policy, etc.)? */
export function looksLikeIncident(title: string, summary = ""): boolean {
  const text = `${title} ${summary}`;
  if (!BREACH_RE.test(title) || FOLLOWUP_RE.test(title)) return false;
  if (VULN_ONLY_RE.test(title) && !STRONG_RE.test(title)) return false;
  return true;
}

const ORG = String.raw`([A-Z0-9][\w&.'’\-]*(?:\s+(?:[A-Z0-9&][\w&.'’\-]*|of|and|de|van|het|den|der|for|the|&)){0,5})`;
// The organisation ends at punctuation, a possessive, the end of the title, or the
// next lowercase word (organisation names are capitalised; connectors like "of" are consumed above).
const STOP = String.raw`(?=\s*(?:[:,;–—|(]|\s-\s|['’]s\b|$)|\s+[a-z])`;

const PATTERNS: RegExp[] = [
  // "Acme confirms data breach", "Acme hit by ransomware attack", "Acme suffers cyberattack"
  new RegExp(
    String.raw`^${ORG}\s+(?:confirms?|confirmed|discloses?|disclosed|reveals?|warns|says|admits|notifies|investigat\w+|suffers?|suffered|hit by|hit with|reports?|alerts?|probes?|struck by|targeted by)\b.*?\b(?:data breach|breach|cyber ?attack|ransomware|data leak|data theft|hack|security incident|incident|leak)\b`,
  ),
  // "Acme hacked", "Acme breached"
  new RegExp(String.raw`^${ORG}\s+(?:was |got |gets |gets |is |has been )?(?:hacked|breached)\b`),
  // "Data breach at Acme", "Ransomware attack on Acme", "Cyberattack hits Acme"
  new RegExp(
    String.raw`\b(?:data breach|breach|hack|cyber ?attack|ransomware attack|ransomware|attack|data leak|leak|incident)\s+(?:at|on|of|hits?|impacts?|affects?|exposes?|disrupts?)\s+${ORG}${STOP}`,
  ),
  // "Hackers breach Acme", "Hackers steal data from Acme", "Attackers claim Acme"
  new RegExp(
    String.raw`\b(?:hackers?|attackers?|threat actors?|ransomware gang|extortion gang|cybercriminals?)\s+(?:breach(?:ed)?|hit|hits|steal[s]?|stole|claims?|leaks?|target(?:s|ed)?|hacks?)\s+(?:[a-z]+\s+(?:[a-z]+\s+)?(?:from|of|at)\s+)?${ORG}${STOP}`,
  ),
  // Dutch: "Datalek bij Acme", "Acme getroffen door datalek", "Acme schikt datalek"
  new RegExp(String.raw`\b(?:datalek|hack|cyberaanval|ransomware-aanval|ransomwareaanval)\s+(?:bij|op)\s+${ORG}${STOP}`),
  new RegExp(String.raw`^${ORG}\s+(?:getroffen door|bevestigt|meldt|heeft last van)\s+(?:een\s+)?(?:datalek|hack|cyberaanval|ransomware)`),
  new RegExp(String.raw`\bhackers?\s+(?:stelen|stalen|kraken|hacken)\s+(?:\w+\s+){0,3}?(?:van|bij)\s+${ORG}${STOP}`),
];

const BAD_START =
  /^(?:hackers?|attackers?|threat actors?|researchers?|cybercriminals?|criminals?|police|an?|the|new|major|massive|another|how|why|what|when|this|these|that|critical|data|breach|ransomware|hack|cyber|security|malware|phishing|scam|users?|customers?|millions?|thousands?|dutch|german)\b/i;

function sanitizeOrg(raw: string): string | undefined {
  const org = raw
    .replace(/['’]s$/, "")
    .replace(/(?:\s+(?:of|and|de|van|het|den|der|for|the|&))+$/, "")
    .replace(/[\s.,;:-]+$/, "")
    .trim();
  if (org.length < 2 || org.length > 50) return undefined;
  if (org.split(/\s+/).length > 6) return undefined;
  if (BAD_START.test(org)) return undefined;
  if (orgKey(org).length < 3) return undefined;
  return org;
}

/** Best-effort organisation extraction from a headline using fixed patterns (no LLM). */
export function extractOrg(title: string): string | undefined {
  // Patterns are case-sensitive (organisations are capitalised), so also try the
  // title with its first letter lowered for patterns that start with a keyword
  // such as "Data breach at ..." or "Hackers steal ...".
  const variants = [title, title.charAt(0).toLowerCase() + title.slice(1)];
  for (const re of PATTERNS) {
    for (const t of variants) {
      const m = re.exec(t);
      const org = m ? sanitizeOrg(m[1]) : undefined;
      if (org) return org;
    }
  }
  return undefined;
}

/** Does the headline mention this organisation by name (whole words)? */
export function titleMentions(title: string, org: string): boolean {
  const words = orgWords(org);
  if (words.join("").length < 4) return false;
  const hay = ` ${orgWords(title).join(" ")} `;
  return hay.includes(` ${words.join(" ")} `);
}

/**
 * Turns feed items into incidents. Headlines that mention an already-known
 * organisation (from `known`) are attached to it; otherwise the organisation
 * is extracted from the headline. Headlines we cannot attribute are dropped.
 */
export function itemsToIncidents(
  items: FeedItem[],
  feed: Pick<FeedConfig, "name">,
  known: Incident[],
  today: string,
  windowDays: number,
): Incident[] {
  const out: Incident[] = [];
  for (const it of items) {
    const date = utcDate(it.published);
    if (!date || daysBetween(date, today) > windowDays || date > today) continue;
    if (!looksLikeIncident(it.title, it.summary)) continue;

    const status: Status = CONFIRM_RE.test(it.title) ? "confirmed" : "reported";
    const source = { kind: "news" as const, name: feed.name, url: it.link, title: it.title };
    const people = parseCount(it.title);

    // 1. Attach to an organisation we already know from other sources.
    const match = known.find((k) => titleMentions(it.title, k.org));
    if (match) {
      out.push({ ...match, id: match.id, date: match.date, people, dataTypes: [], country: undefined, status, sources: [source] });
      continue;
    }
    // 2. Otherwise extract the organisation from the headline.
    const org = extractOrg(it.title);
    if (!org) continue;
    const key = orgKey(org);
    out.push({ id: makeId(key, date), org, key, date, people, dataTypes: [], status, sources: [source] });
  }
  return out;
}
