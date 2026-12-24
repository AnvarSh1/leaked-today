/**
 * How sure we are that an incident is real.
 *  - confirmed:  listed (and verified) by Have I Been Pwned
 *  - reported:   covered by a news outlet; not independently verified by us
 *  - unverified: only an attacker's claim (ransomware leak site listing)
 */
export type Status = "confirmed" | "reported" | "unverified";

export type SourceKind = "hibp" | "ransomware" | "news";

/** One attribution link. We store links and short labels only, never leaked data. */
export interface SourceRef {
  kind: SourceKind;
  /** Human readable publisher, e.g. "BleepingComputer". */
  name: string;
  /** Public http(s) URL of the page we attribute. Never a leak-site / onion URL. */
  url: string;
  /** Headline of a news article (the outlet's own title, not its body text). */
  title?: string;
  /** Extra context, e.g. the ransomware group that made the claim. */
  note?: string;
  /** True when this source is an attacker's own claim (never verified by us). */
  claim?: boolean;
}

export interface Incident {
  /** Stable id, derived from the organisation key and first reported date. */
  id: string;
  /** Display name of the organisation. */
  org: string;
  /** Normalised organisation key used for deduplication. */
  key: string;
  /** Normalised domain label (e.g. "example" for example.com), if known. */
  domainKey?: string;
  /** First reported date (UTC, YYYY-MM-DD). This is what "today" refers to. */
  date: string;
  /** People / accounts affected, when a source states it. */
  people?: number;
  /** Categories of data involved, e.g. "Email addresses". Names only. */
  dataTypes: string[];
  /** ISO 3166-1 alpha-2 country code, when known. */
  country?: string;
  status: Status;
  sources: SourceRef[];
}

export interface Store {
  version: 1;
  updatedAt: string;
  incidents: Incident[];
  /** ISO timestamp of the last successful fetch per source id. */
  lastFetched: Record<string, string>;
}

export interface Env {
  LEAKS: KVNamespace;
  ASSETS: Fetcher;
  /** Secret. Ransomware.live Pro API key (free). Without it the source is skipped. */
  RANSOMWARE_LIVE_API_KEY?: string;
  /** Optional. Identifies this deployment to upstream services. */
  USER_AGENT?: string;
  /** Days of history kept (default 14). */
  RETENTION_DAYS?: string;
}
