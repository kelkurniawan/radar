import type {
  MonitorAutoAlert,
  MonitorFeedStatus,
  MonitorReportType,
  MonitorSeverity,
} from "@/types/monitor";

/**
 * PetaBencana.id citizen reports (keyless public API, CC BY-NC 4.0 /
 * CC BY 4.0 with attribution). Reports come from residents via the
 * PetaBencana bot channels and carry a real point location, time, and photo.
 */
const REPORTS_URL = "https://api.petabencana.id/reports?geoformat=geojson&timeperiod=21600";
const PETABENCANA_CACHE_TTL_MS = 120_000;
const PETABENCANA_ERROR_TTL_MS = 30_000;
const PETABENCANA_FETCH_TIMEOUT_MS = 8_000;
const PETABENCANA_MAX_RESPONSE_CHARS = 2_000_000;
const MAX_PETABENCANA_ALERTS = 60;
const MAX_NARRATIVE_CHARS = 260;
const USER_AGENT = "RuteKita/1.0 (Jabodetabek commuter live monitor)";

/** Generous Jabodetabek bounding box, identical to the Waze feed filter. */
const JABODETABEK_BBOX = { north: -5.9, south: -7.0, east: 107.55, west: 106.25 } as const;

const DISASTER_LABELS: Record<string, string> = {
  flood: "banjir",
  earthquake: "gempa bumi",
  fire: "kebakaran",
  haze: "kabut asap",
  wind: "angin kencang",
  volcano: "aktivitas gunung api",
};

export type PetabencanaFetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface PetabencanaOptions {
  now?: Date;
  fetchImpl?: PetabencanaFetch;
}

export interface PetabencanaFeedResult {
  alerts: MonitorAutoAlert[];
  status: MonitorFeedStatus;
}

interface CacheEntry {
  fetchedAtMs: number;
  ok: boolean;
  alerts: MonitorAutoAlert[];
  lastFetchedAt: string | null;
  message: string;
}

const globalPetabencana = globalThis as typeof globalThis & {
  __rutekitaPetabencanaCache?: CacheEntry;
};

export function resetPetabencanaCacheForTests(): void {
  globalPetabencana.__rutekitaPetabencanaCache = undefined;
}

/* -------------------------------------------------------------------------- */
/*  Parsing                                                                   */
/* -------------------------------------------------------------------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function stringProp(properties: Record<string, unknown>, key: string): string {
  const value = properties[key];
  return typeof value === "string" ? value.trim() : "";
}

function numberProp(properties: Record<string, unknown>, key: string): number | null {
  const value = properties[key];
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function inJabodetabek(lat: number, lng: number): boolean {
  return (
    lat >= JABODETABEK_BBOX.south &&
    lat <= JABODETABEK_BBOX.north &&
    lng >= JABODETABEK_BBOX.west &&
    lng <= JABODETABEK_BBOX.east
  );
}

/** "KOTA TANGERANG" -> "Kota Tangerang"; already mixed-case names stay untouched. */
function smartTitle(raw: string): string {
  const value = raw.trim();
  if (!value) return "";
  if (value !== value.toUpperCase()) return value;
  return value
    .split(/\s+/)
    .map((word) => {
      if (word === "DKI") return "DKI";
      if (word === "RI" || word === "NKRI") return word;
      return word.charAt(0) + word.slice(1).toLowerCase();
    })
    .join(" ");
}

function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  const cut = value.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

function coordsFromFeature(feature: Record<string, unknown>): [number, number] | null {
  const geometry = isRecord(feature.geometry) ? feature.geometry : null;
  if (geometry && typeof geometry.type === "string" && geometry.type !== "Point") return null;
  const raw = geometry && Array.isArray(geometry.coordinates) ? geometry.coordinates : feature.coordinates;
  if (!Array.isArray(raw)) return null;
  const lng = Number(raw[0]);
  const lat = Number(raw[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return [lng, lat];
}

function rawFeatures(payload: unknown): unknown[] {
  if (!isRecord(payload)) throw new Error("Payload PetaBencana bukan objek.");
  const result = payload.result;
  if (!isRecord(result)) throw new Error("Payload PetaBencana tidak memiliki result.");
  if (Array.isArray(result.features)) return result.features;
  const objects = result.objects;
  if (isRecord(objects) && isRecord(objects.output) && Array.isArray(objects.output.geometries)) {
    return objects.output.geometries;
  }
  throw new Error("Payload PetaBencana tidak dikenali.");
}

function severityFor(disaster: string, depthCm: number | null): MonitorSeverity {
  if (disaster === "flood" && depthCm !== null) {
    if (depthCm >= 70) return "high";
    if (depthCm >= 30) return "medium";
    return "low";
  }
  if (disaster === "earthquake" || disaster === "volcano") return "high";
  return "medium";
}

function alertTypeFor(disaster: string): MonitorReportType {
  return disaster === "flood" ? "banjir" : "lainnya";
}

/**
 * Parses a PetaBencana /reports payload (GeoJSON or TopoJSON) into monitor
 * alerts. Throws when the payload is not shaped like a PetaBencana response so
 * the caller can surface an error status.
 */
export function parsePetabencanaReports(payload: unknown): MonitorAutoAlert[] {
  const features = rawFeatures(payload);
  const byId = new Map<string, MonitorAutoAlert>();

  for (const entry of features) {
    if (!isRecord(entry)) continue;
    const properties = isRecord(entry.properties) ? entry.properties : {};
    if (properties.is_training === true) continue;

    const coords = coordsFromFeature(entry);
    if (!coords) continue;
    const [lng, lat] = coords;
    if (!inJabodetabek(lat, lng)) continue;

    const createdAt = stringProp(properties, "created_at");
    const createdMs = Date.parse(createdAt);
    if (!Number.isFinite(createdMs)) continue;

    const disaster = stringProp(properties, "disaster_type").toLowerCase() || "flood";
    const reportData = isRecord(properties.report_data) ? properties.report_data : {};
    const depthCm = numberProp(reportData, "flood_depth");
    const tags = isRecord(properties.tags) ? properties.tags : {};
    const city = smartTitle(stringProp(tags, "city")) || "Jabodetabek";
    const narrative = truncate(collapseWhitespace(stringProp(properties, "text")), MAX_NARRATIVE_CHARS);
    const disasterLabel = DISASTER_LABELS[disaster] ?? "bencana";

    let description: string;
    if (disaster === "flood") {
      const depthPart =
        depthCm !== null && depthCm > 0 ? `Kedalaman air ±${Math.round(depthCm)} cm.` : "";
      const body = narrative || `Warga melaporkan banjir melalui PetaBencana.id.`;
      description = [depthPart, body].filter(Boolean).join(" ");
    } else {
      description = narrative || `Warga melaporkan ${disasterLabel} melalui PetaBencana.id.`;
    }

    const rawId = stringProp(properties, "pkey").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 60);
    const id = rawId
      ? `pb-${rawId}`
      : `pb-${Math.round(lat * 1000)}-${Math.round(lng * 1000)}-${createdMs}`;
    if (byId.has(id)) continue;

    const imageUrl = stringProp(properties, "image_url");

    byId.set(id, {
      id,
      source: "petabencana",
      type: alertTypeFor(disaster),
      severity: severityFor(disaster, depthCm),
      lat,
      lng,
      city,
      street: "",
      description,
      sourceLabel: "PetaBencana",
      occurredAt: new Date(createdMs).toISOString(),
      ...(imageUrl.startsWith("https://") ? { imageUrl } : {}),
    });
  }

  return [...byId.values()]
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || a.id.localeCompare(b.id))
    .slice(0, MAX_PETABENCANA_ALERTS);
}

/* -------------------------------------------------------------------------- */
/*  Fetching + caching                                                        */
/* -------------------------------------------------------------------------- */

function statusFromEntry(entry: CacheEntry): MonitorFeedStatus {
  return {
    status: entry.ok ? "active" : "error",
    configured: true,
    lastFetchedAt: entry.lastFetchedAt,
    count: entry.alerts.length,
    message: entry.message,
  };
}

/** Reads the public PetaBencana report feed. Never throws; failures surface as status "error". */
export async function getPetabencanaFeed(
  options: PetabencanaOptions = {},
): Promise<PetabencanaFeedResult> {
  const now = options.now ?? new Date();
  const nowMs = now.getTime();
  const cached = globalPetabencana.__rutekitaPetabencanaCache;

  if (cached && nowMs >= cached.fetchedAtMs) {
    const ttl = cached.ok ? PETABENCANA_CACHE_TTL_MS : PETABENCANA_ERROR_TTL_MS;
    if (nowMs - cached.fetchedAtMs < ttl) {
      return { alerts: cached.alerts, status: statusFromEntry(cached) };
    }
  }

  const fetchImpl = options.fetchImpl ?? ((input: string, init?: RequestInit) => fetch(input, init));

  try {
    const response = await fetchImpl(REPORTS_URL, {
      headers: { Accept: "application/json", "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(PETABENCANA_FETCH_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    if (text.length > PETABENCANA_MAX_RESPONSE_CHARS) throw new Error("Feed response too large.");
    const alerts = parsePetabencanaReports(JSON.parse(text));
    const entry: CacheEntry = {
      fetchedAtMs: nowMs,
      ok: true,
      alerts,
      lastFetchedAt: now.toISOString(),
      message: `PetaBencana aktif — ${alerts.length} laporan warga di Jabodetabek (6 jam terakhir).`,
    };
    globalPetabencana.__rutekitaPetabencanaCache = entry;
    return { alerts, status: statusFromEntry(entry) };
  } catch {
    const previous = cached?.alerts ?? [];
    const lastFetchedAt = cached?.lastFetchedAt ?? null;
    const stale = previous.length > 0 || lastFetchedAt !== null;
    const entry: CacheEntry = {
      fetchedAtMs: nowMs,
      ok: false,
      alerts: previous,
      lastFetchedAt,
      message: stale
        ? "Gagal memperbarui laporan PetaBencana; menampilkan data terakhir yang tersedia."
        : "Laporan warga PetaBencana gagal dimuat. Coba lagi nanti.",
    };
    globalPetabencana.__rutekitaPetabencanaCache = entry;
    return { alerts: previous, status: statusFromEntry(entry) };
  }
}
