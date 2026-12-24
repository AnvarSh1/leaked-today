import type { Incident, Status, Store } from "./types";
import { addDays } from "./normalize";

const DAYS_SHOWN = 3;
/** Keep this credit link visible if you host your own copy (see README). */
const REPO_URL = "https://github.com/anvarsh1/leaked-today";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const STATUS_LABEL: Record<Status, string> = {
  confirmed: "confirmed",
  reported: "reported",
  unverified: "unverified claim",
};
const STATUS_RANK: Record<Status, number> = { confirmed: 0, reported: 1, unverified: 2 };

export function formatPeople(n?: number): string {
  if (!n) return "people affected unknown";
  if (n >= 1e9) return `${+(n / 1e9).toFixed(1)}B people`;
  if (n >= 1e6) return `${+(n / 1e6).toFixed(1)}M people`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}K people`;
  return `${n} people`;
}

let regionNames: Intl.DisplayNames | undefined;
function countryName(code?: string): string {
  if (!code) return "country unknown";
  try {
    regionNames ??= new Intl.DisplayNames(["en"], { type: "region" });
    return regionNames.of(code) ?? code;
  } catch {
    return code;
  }
}

function sourceLine(s: Incident["sources"][number]): string {
  const bits = [`<a href="${esc(s.url)}" rel="noopener nofollow" target="_blank">${esc(s.name)}</a>`];
  if (s.title) bits.push(`<span class="muted">${esc(s.title)}</span>`);
  if (s.note) bits.push(`<span class="muted">${esc(s.note)}</span>`);
  if (s.claim) bits.push(`<span class="tag">unverified attacker claim</span>`);
  return `<li>${bits.join(" · ")}</li>`;
}

function row(i: Incident): string {
  const types = i.dataTypes.length ? i.dataTypes.join(", ") : "data types unknown";
  const n = i.sources.length;
  return `<li class="row">
<div class="top"><span class="org">${esc(i.org)}</span><span class="status ${i.status}">${STATUS_LABEL[i.status]}</span></div>
<div class="meta">${esc(formatPeople(i.people))} · ${esc(types)} · ${esc(countryName(i.country))}</div>
<details><summary>${n} ${n === 1 ? "source" : "sources"}</summary><ul class="sources">${i.sources.map(sourceLine).join("")}</ul></details>
</li>`;
}

function sorted(list: Incident[]): Incident[] {
  return [...list].sort(
    (a, b) =>
      STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
      (b.people ?? 0) - (a.people ?? 0) ||
      b.sources.length - a.sources.length ||
      a.org.localeCompare(b.org),
  );
}

export function countToday(incidents: Incident[], today: string): number {
  return incidents.filter((i) => i.date === today).length;
}

const SITE_NAME = "Leaked Today";
const DESCRIPTION = "An open source aggregator of data leaks reported worldwide. Attacker claims are labelled unverified.";

export function renderPage(store: Store | null, now = new Date(), origin = ""): string {
  const today = now.toISOString().slice(0, 10);
  const incidents = store?.incidents ?? [];
  const n = countToday(incidents, today);
  const dateLabel = new Intl.DateTimeFormat("en-GB", { dateStyle: "full", timeZone: "UTC" }).format(now);

  const sections: string[] = [];
  for (let d = 0; d < DAYS_SHOWN; d++) {
    const day = addDays(today, -d);
    const list = sorted(incidents.filter((i) => i.date === day));
    if (!list.length && d > 0) continue;
    const heading = d === 0 ? "Today" : d === 1 ? "Yesterday" : day;
    sections.push(
      `<section><h2>${heading} <span class="muted">${list.length}</span></h2>` +
        (list.length ? `<ul class="list">${list.map(row).join("")}</ul>` : `<p class="muted">Nothing reported yet. Check back soon.</p>`) +
        `</section>`,
    );
  }

  const title = `Leaked today: ${n} data leak${n === 1 ? "" : "s"} reported`;
  const pageUrl = `${origin}/`;
  const imageUrl = `${origin}/og-image.png`;

  const updated = store ? new Date(store.updatedAt).toISOString().replace("T", " ").slice(0, 16) + " UTC" : "not yet";

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(DESCRIPTION)}">
<meta name="robots" content="index, follow, max-image-preview:large">
<meta name="theme-color" content="#ffffff">
<link rel="canonical" href="${esc(pageUrl)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${SITE_NAME}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(DESCRIPTION)}">
<meta property="og:url" content="${esc(pageUrl)}">
<meta property="og:image" content="${esc(imageUrl)}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Your data was probably leaked today.">
<meta property="og:locale" content="en_GB">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(DESCRIPTION)}">
<meta name="twitter:image" content="${esc(imageUrl)}">
<meta name="twitter:image:alt" content="Your data was probably leaked today.">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preload" href="/inter-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/style.css">
</head>
<body>
<main>
<p class="label">leaked today</p>
<h1>Your data was probably leaked <span class="n">${n}</span> ${n === 1 ? "time" : "times"} today.</h1>
<p class="date">${esc(dateLabel)} · UTC</p>
${sections.join("\n")}
<footer>
<p>Counts organisations first reported today (UTC), merged across sources. Status: <b>confirmed</b> by the organisation or Have I Been Pwned, <b>reported</b> by the press, <b>unverified claim</b> made by attackers and possibly false.</p>
<p>Sources: <a href="https://haveibeenpwned.com" rel="noopener">Have I Been Pwned</a> (CC BY 4.0), <a href="https://www.ransomware.live" rel="noopener">Ransomware.live</a>, BleepingComputer, Security.NL, The Record, SecurityWeek, DataBreaches.net. Headlines belong to their publishers. This site stores names, counts and links only, never leaked data.</p>
<p class="muted">Updated ${esc(updated)} · <a href="${REPO_URL}" rel="noopener">leaked today</a>, open source (MIT)</p>
</footer>
</main>
</body>
</html>`;
}
