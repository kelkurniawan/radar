import { COMMUTER_LOCATIONS } from "@/lib/engine/locations";
import type { Region } from "@/types/commute";
import type {
  MonitorAutoAlert,
  MonitorFeedStatus,
  MonitorReportType,
  MonitorSeverity,
} from "@/types/monitor";

/**
 * Indonesian news RSS feeds (public, keyless). Headlines are keyword-matched to
 * Jabodetabek incidents; the marker position is approximated from the place or
 * city named in the headline, so every alert is flagged locationApproximate.
 */
export interface NewsFeedSource {
  id: string;
  label: string;
  url: string;
}

export const NEWS_FEEDS: readonly NewsFeedSource[] = [
  { id: "detik", label: "Detik", url: "https://news.detik.com/rss" },
  { id: "cnnindonesia", label: "CNN Indonesia", url: "https://www.cnnindonesia.com/rss" },
  { id: "antaranews", label: "Antara", url: "https://www.antaranews.com/rss/terkini.xml" },
  { id: "tribunjakarta", label: "Tribun Jakarta", url: "https://jakarta.tribunnews.com/rss" },
  { id: "wartakota", label: "Warta Kota", url: "https://wartakota.tribunnews.com/rss" },
  { id: "cnbcindonesia", label: "CNBC Indonesia", url: "https://www.cnbcindonesia.com/rss" },
];

const NEWS_CACHE_TTL_MS = 120_000;
const NEWS_ERROR_TTL_MS = 30_000;
const NEWS_FETCH_TIMEOUT_MS = 8_000;
const NEWS_MAX_RESPONSE_CHARS = 2_000_000;
const NEWS_MAX_ALERTS = 40;
const NEWS_MAX_AGE_MS = 12 * 60 * 60 * 1000;
const NEWS_FUTURE_TOLERANCE_MS = 2 * 60 * 60 * 1000;
const NEWS_TITLE_MAX = 150;
const NEWS_SNIPPET_MAX = 220;
// Tribun's RSS endpoints reject non-browser user agents with 403; keep an honest Mozilla-compatible crawler id.
const USER_AGENT = "Mozilla/5.0 (compatible; RuteKita/1.0; +https://rutekita.local)";

export type NewsFetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface NewsFeedOptions {
  now?: Date;
  fetchImpl?: NewsFetch;
  feeds?: readonly NewsFeedSource[];
}

export interface NewsFeedResult {
  alerts: MonitorAutoAlert[];
  status: MonitorFeedStatus;
}

/* -------------------------------------------------------------------------- */
/*  Text helpers                                                              */
/* -------------------------------------------------------------------------- */

function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  const cut = value.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  rsquo: "’",
  lsquo: "‘",
  ldquo: "“",
  rdquo: "”",
  mdash: "—",
  ndash: "–",
  hellip: "…",
};

function decodeXmlEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    const lower = entity.toLowerCase();
    if (lower.startsWith("#x") || lower.startsWith("#")) {
      const code = lower.startsWith("#x")
        ? Number.parseInt(lower.slice(2), 16)
        : Number.parseInt(lower.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return match;
      try {
        return String.fromCodePoint(code);
      } catch {
        return match;
      }
    }
    return NAMED_ENTITIES[lower] ?? match;
  });
}

function cleanText(raw: string): string {
  let value = raw.trim();
  const cdata = value.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
  if (cdata) value = cdata[1];
  value = value.replace(/<[^>]*>/g, " ");
  value = decodeXmlEntities(value);
  return collapseWhitespace(value);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function containsPhrase(haystack: string, phrase: string): boolean {
  const pattern = new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(phrase)}(?=$|[^a-z0-9])`, "i");
  return pattern.test(haystack);
}

function fnv1a(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/* -------------------------------------------------------------------------- */
/*  RSS parsing                                                               */
/* -------------------------------------------------------------------------- */

export interface RawRssItem {
  title: string;
  link: string;
  pubDate: string;
  description: string;
}

function tagContent(block: string, tag: string): string {
  const match = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return match ? match[1] : "";
}

export function parseRssItems(xml: string): RawRssItem[] {
  const items: RawRssItem[] = [];
  const blocks = xml.match(/<item(?:\s[^>]*)?>[\s\S]*?<\/item>/gi) ?? [];
  for (const block of blocks) {
    const title = cleanText(tagContent(block, "title"));
    const link = cleanText(tagContent(block, "link")) || cleanText(tagContent(block, "guid"));
    const pubDate = cleanText(tagContent(block, "pubDate"));
    const description = cleanText(tagContent(block, "description"));
    if (!title || !/^https?:\/\//i.test(link)) continue;
    items.push({ title, link, pubDate, description });
  }
  return items;
}

/* -------------------------------------------------------------------------- */
/*  Classification                                                            */
/* -------------------------------------------------------------------------- */

const TYPE_RULES: ReadonlyArray<{ type: MonitorReportType; pattern: RegExp }> = [
  {
    type: "banjir",
    pattern:
      /\b(banjir|kebanjiran|terendam|rendam|merendam|genangan|menggenang|luapan|banjir bandang|air bah|ketinggian air|limpasan)\b/i,
  },
  {
    type: "kecelakaan",
    pattern: /\b(kecelakaan|tabrakan|tertabrak|ditabrak|beruntun|bertabrakan|menabrak)\b/i,
  },
  {
    type: "penutupan",
    pattern:
      /\b(ditutup|penutupan|tutup sementara|dialihkan|rekayasa (?:lalu lintas|lalin)|longsor|pohon tumbang|ambruk|roboh|unjuk rasa|demo|mogok)\b/i,
  },
  {
    type: "gangguan-transit",
    pattern:
      /\b(krl|commuter line|commuterline|mrt|lrt|transjakarta|trans jakarta|jaklingko|kereta api|kereta|stasiun|halte|angkot|bus|busway|bandara|soekarno-hatta|soetta|whoosh)\b/i,
  },
  {
    type: "macet",
    pattern:
      /\b(macet|kemacetan|padat merayap|tersendat|menumpuk|antrean|mengular|arus lalu lintas|volume kendaraan|lalu lintas)\b/i,
  },
];

const HIGH_SEVERITY =
  /\b(tewas|tewaskan|meninggal|korban jiwa|nyawa|parah|luka berat|fatal|bandang|tertimbun|hanyut|terseret|hilang|meluas|siaga 1|siaga i)\b/i;

export function classifyNewsType(headline: string): MonitorReportType | null {
  for (const rule of TYPE_RULES) {
    if (rule.pattern.test(headline)) return rule.type;
  }
  return null;
}

interface AreaKeyword {
  keyword: string;
  label: string;
  region: Region;
  lat?: number;
  lng?: number;
}

/** Ordered specific-first: sub-city and "Kota X" phrases win over bare city names. */
const AREA_KEYWORDS: readonly AreaKeyword[] = [
  { keyword: "jakarta selatan", label: "Jakarta Selatan", region: "Jakarta", lat: -6.2615, lng: 106.8106 },
  { keyword: "jakarta pusat", label: "Jakarta Pusat", region: "Jakarta", lat: -6.1862, lng: 106.834 },
  { keyword: "jakarta barat", label: "Jakarta Barat", region: "Jakarta", lat: -6.1683, lng: 106.7588 },
  { keyword: "jakarta timur", label: "Jakarta Timur", region: "Jakarta", lat: -6.225, lng: 106.9004 },
  { keyword: "jakarta utara", label: "Jakarta Utara", region: "Jakarta", lat: -6.1384, lng: 106.863 },
  { keyword: "tangerang selatan", label: "Tangerang Selatan", region: "Tangerang", lat: -6.2886, lng: 106.7179 },
  { keyword: "kota tangerang", label: "Tangerang", region: "Tangerang", lat: -6.1783, lng: 106.6319 },
  { keyword: "kabupaten tangerang", label: "Tangerang", region: "Tangerang", lat: -6.1783, lng: 106.6319 },
  { keyword: "kota bekasi", label: "Bekasi", region: "Bekasi", lat: -6.2383, lng: 106.9756 },
  { keyword: "kabupaten bekasi", label: "Bekasi", region: "Bekasi", lat: -6.2383, lng: 106.9756 },
  { keyword: "kota bogor", label: "Bogor", region: "Bogor", lat: -6.5971, lng: 106.806 },
  { keyword: "kabupaten bogor", label: "Bogor", region: "Bogor", lat: -6.5971, lng: 106.806 },
  { keyword: "kota depok", label: "Depok", region: "Depok", lat: -6.4025, lng: 106.7942 },
  { keyword: "setiabudi", label: "Setiabudi", region: "Jakarta" },
  { keyword: "pondok indah", label: "Pondok Indah", region: "Jakarta" },
  { keyword: "tanjung duren", label: "Tanjung Duren", region: "Jakarta" },
  { keyword: "sawah besar", label: "Sawah Besar", region: "Jakarta" },
  { keyword: "kebayoran baru", label: "Kebayoran Baru", region: "Jakarta" },
  { keyword: "pulo gadung", label: "Pulo Gadung", region: "Jakarta" },
  { keyword: "tb simatupang", label: "TB Simatupang", region: "Jakarta" },
  { keyword: "cawang", label: "Cawang", region: "Jakarta" },
  { keyword: "matraman", label: "Matraman", region: "Jakarta" },
  { keyword: "grogol", label: "Grogol", region: "Jakarta" },
  { keyword: "pluit", label: "Pluit", region: "Jakarta" },
  { keyword: "kemayoran", label: "Kemayoran", region: "Jakarta" },
  { keyword: "cilincing", label: "Cilincing", region: "Jakarta" },
  { keyword: "pademangan", label: "Pademangan", region: "Jakarta" },
  { keyword: "rawamangun", label: "Rawamangun", region: "Jakarta" },
  { keyword: "cililitan", label: "Cililitan", region: "Jakarta" },
  { keyword: "senen", label: "Senen", region: "Jakarta" },
  { keyword: "cibubur", label: "Cibubur", region: "Jakarta" },
  { keyword: "pik", label: "PIK", region: "Jakarta", lat: -6.109, lng: 106.741 },
  { keyword: "gbk", label: "GBK", region: "Jakarta", lat: -6.2186, lng: 106.8025 },
  { keyword: "ciputat", label: "Ciputat", region: "Tangerang" },
  { keyword: "pamulang", label: "Pamulang", region: "Tangerang" },
  { keyword: "curug", label: "Curug", region: "Tangerang" },
  { keyword: "balaraja", label: "Balaraja", region: "Tangerang" },
  { keyword: "bsd", label: "BSD", region: "Tangerang", lat: -6.302, lng: 106.652 },
  { keyword: "cikarang", label: "Cikarang", region: "Bekasi" },
  { keyword: "cibitung", label: "Cibitung", region: "Bekasi" },
  { keyword: "tambun", label: "Tambun", region: "Bekasi" },
  { keyword: "cimanggis", label: "Cimanggis", region: "Depok" },
  { keyword: "citeureup", label: "Citeureup", region: "Bogor" },
  { keyword: "jakarta", label: "Jakarta", region: "Jakarta", lat: -6.2088, lng: 106.8456 },
  { keyword: "bogor", label: "Bogor", region: "Bogor", lat: -6.5971, lng: 106.806 },
  { keyword: "depok", label: "Depok", region: "Depok", lat: -6.4025, lng: 106.7942 },
  { keyword: "tangerang", label: "Tangerang", region: "Tangerang", lat: -6.1783, lng: 106.6319 },
  { keyword: "bekasi", label: "Bekasi", region: "Bekasi", lat: -6.2383, lng: 106.9756 },
  { keyword: "jabodetabek", label: "Jabodetabek", region: "Jakarta" },
];

/** Aliases that name an administrative area rather than a specific hub. */
const GENERIC_LOCATION_PHRASES = new Set([
  "kota bogor",
  "kota bekasi",
  "kota tangerang",
  "tangerang selatan",
  "tangsel",
  "bangka",
  "port",
]);

interface CuratedCandidate {
  phrase: string;
  name: string;
  region: Region;
  lat: number;
  lng: number;
}

const CURATED_CANDIDATES: readonly CuratedCandidate[] = (() => {
  const seen = new Set<string>();
  const candidates: CuratedCandidate[] = [];
  for (const location of COMMUTER_LOCATIONS) {
    for (const phrase of [location.name, ...location.aliases]) {
      const normalized = phrase.trim().toLowerCase();
      if (normalized.length < 4 || seen.has(normalized) || GENERIC_LOCATION_PHRASES.has(normalized)) {
        continue;
      }
      seen.add(normalized);
      candidates.push({
        phrase: normalized,
        name: location.name,
        region: location.region,
        lat: location.lat,
        lng: location.lng,
      });
    }
  }
  return candidates.sort((a, b) => b.phrase.length - a.phrase.length);
})();

const REGION_CENTROIDS: Record<Region, { lat: number; lng: number }> = (() => {
  const sums: Record<Region, { lat: number; lng: number; count: number }> = {
    Jakarta: { lat: 0, lng: 0, count: 0 },
    Bogor: { lat: 0, lng: 0, count: 0 },
    Depok: { lat: 0, lng: 0, count: 0 },
    Tangerang: { lat: 0, lng: 0, count: 0 },
    Bekasi: { lat: 0, lng: 0, count: 0 },
  };
  for (const location of COMMUTER_LOCATIONS) {
    const bucket = sums[location.region];
    bucket.lat += location.lat;
    bucket.lng += location.lng;
    bucket.count += 1;
  }
  const entries = (Object.keys(sums) as Region[]).map((region) => {
    const bucket = sums[region];
    const centroid =
      bucket.count > 0
        ? { lat: bucket.lat / bucket.count, lng: bucket.lng / bucket.count }
        : { lat: -6.2088, lng: 106.8456 };
    return [region, centroid] as const;
  });
  return Object.fromEntries(entries) as Record<Region, { lat: number; lng: number }>;
})();

export interface ApproxLocation {
  street: string;
  city: string;
  lat: number;
  lng: number;
}

/** Infers an approximate Jabodetabek location from place names in free text. */
export function approximateLocation(text: string): ApproxLocation | null {
  if (!text.trim()) return null;
  for (const candidate of CURATED_CANDIDATES) {
    if (containsPhrase(text, candidate.phrase)) {
      return {
        street: candidate.name,
        city: candidate.region,
        lat: candidate.lat,
        lng: candidate.lng,
      };
    }
  }
  // Indonesian headlines usually put the specific locale last
  // ("Kecelakaan di Tol Jakarta-Cikampek, Bekasi"), so prefer the latest
  // matching area phrase, breaking ties toward the longer phrase.
  let bestArea: { area: AreaKeyword; index: number } | null = null;
  for (const area of AREA_KEYWORDS) {
    const pattern = new RegExp(
      `(?:^|[^a-z0-9])${escapeRegExp(area.keyword)}(?=$|[^a-z0-9])`,
      "i",
    );
    const match = pattern.exec(text);
    if (!match) continue;
    const better =
      !bestArea ||
      match.index > bestArea.index ||
      (match.index === bestArea.index && area.keyword.length > bestArea.area.keyword.length);
    if (better) bestArea = { area, index: match.index };
  }
  if (bestArea) {
    const { area } = bestArea;
    const centroid = REGION_CENTROIDS[area.region];
    return {
      street: "",
      city: area.label,
      lat: area.lat ?? centroid.lat,
      lng: area.lng ?? centroid.lng,
    };
  }
  return null;
}

function normalizeTitle(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/**
 * Converts one RSS item into a monitor alert when its headline names both a
 * Jabodetabek place and an incident type. Returns null otherwise.
 */
export function newsItemToAlert(
  item: RawRssItem,
  feed: NewsFeedSource,
  nowMs: number,
): MonitorAutoAlert | null {
  const publishedMs = Date.parse(item.pubDate);
  if (!Number.isFinite(publishedMs)) return null;
  if (nowMs - publishedMs > NEWS_MAX_AGE_MS) return null;
  if (publishedMs - nowMs > NEWS_FUTURE_TOLERANCE_MS) return null;

  const type = classifyNewsType(item.title);
  if (!type) return null;

  const location =
    approximateLocation(item.title) ??
    approximateLocation(`${item.title} ${truncate(item.description, 200)}`);
  if (!location) return null;

  const title = truncate(item.title, NEWS_TITLE_MAX);
  const rawSnippet = truncate(item.description, NEWS_SNIPPET_MAX);
  const description =
    normalizeTitle(rawSnippet) === normalizeTitle(title)
      ? ""
      : rawSnippet;
  const severity: MonitorSeverity = HIGH_SEVERITY.test(item.title) ? "high" : "medium";

  return {
    id: `news-${fnv1a(item.link.toLowerCase())}`,
    source: "news",
    type,
    severity,
    lat: location.lat,
    lng: location.lng,
    city: location.city,
    street: location.street,
    title,
    description,
    sourceLabel: feed.label,
    url: item.link,
    occurredAt: new Date(publishedMs).toISOString(),
    locationApproximate: true,
  };
}

/* -------------------------------------------------------------------------- */
/*  Fetching + caching                                                        */
/* -------------------------------------------------------------------------- */

interface CacheEntry {
  fetchedAtMs: number;
  ok: boolean;
  alerts: MonitorAutoAlert[];
  lastFetchedAt: string | null;
  message: string;
}

const globalNews = globalThis as typeof globalThis & {
  __rutekitaNewsFeedCache?: CacheEntry;
};

export function resetNewsFeedCacheForTests(): void {
  globalNews.__rutekitaNewsFeedCache = undefined;
}

function statusFromEntry(entry: CacheEntry): MonitorFeedStatus {
  return {
    status: entry.ok ? "active" : "error",
    configured: true,
    lastFetchedAt: entry.lastFetchedAt,
    count: entry.alerts.length,
    message: entry.message,
  };
}

async function fetchFeedItems(
  feed: NewsFeedSource,
  fetchImpl: NewsFetch,
): Promise<RawRssItem[]> {
  const response = await fetchImpl(feed.url, {
    headers: {
      Accept: "application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.5",
      "User-Agent": USER_AGENT,
    },
    signal: AbortSignal.timeout(NEWS_FETCH_TIMEOUT_MS),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const text = await response.text();
  if (text.length > NEWS_MAX_RESPONSE_CHARS) throw new Error("Feed response too large.");
  const items = parseRssItems(text);
  if (items.length === 0 && !/<rss[\s>]/i.test(text) && !/<rdf:RDF[\s>]/i.test(text)) {
    throw new Error("Response is not an RSS feed.");
  }
  return items;
}

/** Reads the public news RSS feeds. Never throws; partial failures are reported in the status message. */
export async function getNewsFeed(options: NewsFeedOptions = {}): Promise<NewsFeedResult> {
  const now = options.now ?? new Date();
  const nowMs = now.getTime();
  const feeds = options.feeds ?? NEWS_FEEDS;
  const cached = globalNews.__rutekitaNewsFeedCache;

  if (cached && nowMs >= cached.fetchedAtMs) {
    const ttl = cached.ok ? NEWS_CACHE_TTL_MS : NEWS_ERROR_TTL_MS;
    if (nowMs - cached.fetchedAtMs < ttl) {
      return { alerts: cached.alerts, status: statusFromEntry(cached) };
    }
  }

  const fetchImpl = options.fetchImpl ?? ((input: string, init?: RequestInit) => fetch(input, init));

  try {
    const settled = await Promise.allSettled(
      feeds.map(async (feed) => ({ feed, items: await fetchFeedItems(feed, fetchImpl) })),
    );

    const failedLabels: string[] = [];
    const alerts: MonitorAutoAlert[] = [];
    const seenIds = new Set<string>();
    const seenTitles = new Set<string>();
    let okFeeds = 0;

    settled.forEach((result, index) => {
      const feed = feeds[index];
      if (result.status === "rejected") {
        failedLabels.push(feed.label);
        return;
      }
      okFeeds += 1;
      for (const item of result.value.items) {
        const alert = newsItemToAlert(item, feed, nowMs);
        if (!alert) continue;
        const titleKey = normalizeTitle(alert.title ?? "").slice(0, 80);
        if (seenIds.has(alert.id) || (titleKey && seenTitles.has(titleKey))) continue;
        seenIds.add(alert.id);
        if (titleKey) seenTitles.add(titleKey);
        alerts.push(alert);
      }
    });

    const sorted = alerts
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || a.id.localeCompare(b.id))
      .slice(0, NEWS_MAX_ALERTS);

    if (okFeeds === 0) {
      const previousAlerts = cached?.alerts ?? [];
      const lastFetchedAt = cached?.lastFetchedAt ?? null;
      const stale = previousAlerts.length > 0 || lastFetchedAt !== null;
      const entry: CacheEntry = {
        fetchedAtMs: nowMs,
        ok: false,
        alerts: previousAlerts,
        lastFetchedAt,
        message: stale
          ? "Gagal memperbarui feed berita; menampilkan data terakhir yang tersedia."
          : "Feed berita gagal dimuat. Coba lagi nanti.",
      };
      globalNews.__rutekitaNewsFeedCache = entry;
      return { alerts: entry.alerts, status: statusFromEntry(entry) };
    }

    const failureNote = failedLabels.length > 0 ? ` (${failedLabels.join(", ")} gagal)` : "";
    const entry: CacheEntry = {
      fetchedAtMs: nowMs,
      ok: true,
      alerts: sorted,
      lastFetchedAt: now.toISOString(),
      message: `Feed berita aktif — ${okFeeds}/${feeds.length} media${failureNote}, ${sorted.length} peringatan Jabodetabek.`,
    };
    globalNews.__rutekitaNewsFeedCache = entry;
    return { alerts: sorted, status: statusFromEntry(entry) };
  } catch {
    const previousAlerts = cached?.alerts ?? [];
    const lastFetchedAt = cached?.lastFetchedAt ?? null;
    const stale = previousAlerts.length > 0 || lastFetchedAt !== null;
    const entry: CacheEntry = {
      fetchedAtMs: nowMs,
      ok: false,
      alerts: previousAlerts,
      lastFetchedAt,
      message: stale
        ? "Gagal memperbarui feed berita; menampilkan data terakhir yang tersedia."
        : "Feed berita gagal dimuat. Coba lagi nanti.",
    };
    globalNews.__rutekitaNewsFeedCache = entry;
    return { alerts: entry.alerts, status: statusFromEntry(entry) };
  }
}
