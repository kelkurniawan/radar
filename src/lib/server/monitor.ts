import { randomUUID } from "node:crypto";
import { COMMUTER_LOCATIONS } from "@/lib/engine/locations";
import { apiError } from "@/lib/server/http";
import { getNewsFeed } from "@/lib/server/newsFeeds";
import { getPetabencanaFeed } from "@/lib/server/petabencana";
import { getTomtomTraffic } from "@/lib/server/tomtomTraffic";
import {
  readStoreData,
  withStoreTransaction,
  type StoredMonitorReport,
  type StoredUser,
} from "@/lib/server/store";
import type {
  MonitorAutoAlert,
  MonitorReport,
  MonitorReportType,
  MonitorSeverity,
  MonitorSnapshot,
  MonitorWazeFeedStatus,
} from "@/types/monitor";

export const MONITOR_DISCLAIMER =
  "Laporan pengguna adalah klaim komunitas yang belum diverifikasi. Peringatan otomatis berasal dari sumber pihak ketiga (Waze for Cities, TomTom Traffic, PetaBencana.id, dan berita daring) dan dapat terlambat atau tidak lengkap; lokasi peringatan berita adalah perkiraan dari kata kunci judul. Selalu utamakan keselamatan di jalan.";

export const REPORT_TTL_MS = 3 * 60 * 60 * 1000;
const PRUNE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_ACTIVE_REPORTS_PER_USER = 5;
const DESCRIPTION_MIN = 5;
const DESCRIPTION_MAX = 300;
const LANDMARK_MAX = 120;

const WAZE_CACHE_TTL_MS = 120_000;
const WAZE_ERROR_TTL_MS = 30_000;
const WAZE_FETCH_TIMEOUT_MS = 8000;
const WAZE_MAX_RESPONSE_CHARS = 2_000_000;
const WAZE_MAX_ALERTS = 150;

/** Generous Jabodetabek bounding box for automatic feed filtering. */
const MONITOR_BBOX = { north: -5.9, south: -7.0, east: 107.55, west: 106.25 } as const;

const REPORT_TYPES: readonly MonitorReportType[] = [
  "macet",
  "banjir",
  "kecelakaan",
  "penutupan",
  "gangguan-transit",
  "lainnya",
];
const SEVERITIES: readonly MonitorSeverity[] = ["low", "medium", "high"];

const LOCATION_BY_ID = new Map(COMMUTER_LOCATIONS.map((location) => [location.id, location]));

function isReportType(value: unknown): value is MonitorReportType {
  return typeof value === "string" && (REPORT_TYPES as readonly string[]).includes(value);
}

function isSeverity(value: unknown): value is MonitorSeverity {
  return typeof value === "string" && (SEVERITIES as readonly string[]).includes(value);
}

export interface ParsedMonitorReportInput {
  type: MonitorReportType;
  severity: MonitorSeverity;
  locationId: string;
  locationName: string;
  region: string;
  lat: number;
  lng: number;
  landmark: string;
  description: string;
}

export function parseMonitorReportInput(body: Record<string, unknown>): ParsedMonitorReportInput {
  if (!isReportType(body.type)) {
    throw apiError(400, "INVALID_TYPE", "Pilih jenis laporan yang tersedia.", "type");
  }
  if (!isSeverity(body.severity)) {
    throw apiError(400, "INVALID_SEVERITY", "Pilih tingkat keparahan yang tersedia.", "severity");
  }
  if (typeof body.locationId !== "string") {
    throw apiError(400, "INVALID_LOCATION", "Pilih lokasi dari daftar yang tersedia.", "locationId");
  }
  const location = LOCATION_BY_ID.get(body.locationId.trim());
  if (!location) {
    throw apiError(400, "INVALID_LOCATION", "Pilih lokasi dari daftar yang tersedia.", "locationId");
  }

  let landmark = "";
  if (body.landmark !== undefined && body.landmark !== null) {
    if (typeof body.landmark !== "string") {
      throw apiError(400, "INVALID_LANDMARK", "Patokan lokasi harus berupa teks.", "landmark");
    }
    landmark = body.landmark.trim();
    if (landmark.length > LANDMARK_MAX) {
      throw apiError(400, "INVALID_LANDMARK", `Patokan lokasi maksimal ${LANDMARK_MAX} karakter.`, "landmark");
    }
  }

  if (typeof body.description !== "string") {
    throw apiError(
      400,
      "INVALID_DESCRIPTION",
      `Deskripsi wajib diisi (${DESCRIPTION_MIN}–${DESCRIPTION_MAX} karakter).`,
      "description",
    );
  }
  const description = body.description.trim();
  if (description.length < DESCRIPTION_MIN || description.length > DESCRIPTION_MAX) {
    throw apiError(
      400,
      "INVALID_DESCRIPTION",
      `Deskripsi harus ${DESCRIPTION_MIN}–${DESCRIPTION_MAX} karakter.`,
      "description",
    );
  }

  return {
    type: body.type,
    severity: body.severity,
    locationId: location.id,
    locationName: location.name,
    region: location.region,
    lat: location.lat,
    lng: location.lng,
    landmark,
    description,
  };
}

function toPublicReport(
  stored: StoredMonitorReport,
  users: Map<string, StoredUser>,
  viewerId: string | null,
): MonitorReport {
  const type = isReportType(stored.type) ? stored.type : "lainnya";
  const severity = isSeverity(stored.severity) ? stored.severity : "medium";
  return {
    id: stored.id,
    type,
    severity,
    locationId: stored.locationId,
    locationName: stored.locationName,
    region: stored.region,
    lat: stored.lat,
    lng: stored.lng,
    landmark: stored.landmark,
    description: stored.description,
    status: stored.status,
    createdAt: stored.createdAt,
    expiresAt: stored.expiresAt,
    resolvedAt: stored.resolvedAt,
    reporterName: users.get(stored.reporterId)?.name ?? "Pengguna RuteKita",
    isOwner: viewerId !== null && stored.reporterId === viewerId,
  };
}

function pruneOldReports(reports: StoredMonitorReport[], now: Date): StoredMonitorReport[] {
  const cutoff = now.getTime() - PRUNE_AFTER_MS;
  return reports.filter((report) => {
    const created = new Date(report.createdAt).getTime();
    return !Number.isFinite(created) || created >= cutoff;
  });
}

export async function createMonitorReport(
  viewerId: string,
  body: Record<string, unknown>,
  now: Date = new Date(),
): Promise<MonitorReport> {
  const input = parseMonitorReportInput(body);
  return withStoreTransaction((data) => {
    const reporter = data.users.find((user) => user.id === viewerId);
    if (!reporter) throw apiError(401, "UNAUTHENTICATED", "Sesi tidak valid. Silakan masuk kembali.");

    data.monitorReports = pruneOldReports(data.monitorReports, now);
    const nowMs = now.getTime();
    const activeForUser = data.monitorReports.filter(
      (report) =>
        report.reporterId === viewerId &&
        report.status === "active" &&
        new Date(report.expiresAt).getTime() > nowMs,
    );
    if (activeForUser.length >= MAX_ACTIVE_REPORTS_PER_USER) {
      throw apiError(
        409,
        "TOO_MANY_REPORTS",
        `Kamu sudah punya ${MAX_ACTIVE_REPORTS_PER_USER} laporan aktif. Tandai selesai atau tunggu kedaluwarsa.`,
      );
    }
    const duplicate = activeForUser.some(
      (report) => report.locationId === input.locationId && report.type === input.type,
    );
    if (duplicate) {
      throw apiError(
        409,
        "DUPLICATE_REPORT",
        "Kamu sudah punya laporan aktif dengan jenis yang sama di lokasi ini.",
      );
    }

    const stored: StoredMonitorReport = {
      id: randomUUID(),
      reporterId: viewerId,
      type: input.type,
      severity: input.severity,
      locationId: input.locationId,
      locationName: input.locationName,
      region: input.region,
      lat: input.lat,
      lng: input.lng,
      landmark: input.landmark,
      description: input.description,
      status: "active",
      createdAt: now.toISOString(),
      expiresAt: new Date(nowMs + REPORT_TTL_MS).toISOString(),
      resolvedAt: null,
    };
    data.monitorReports.push(stored);
    const users = new Map(data.users.map((user) => [user.id, user]));
    return toPublicReport(stored, users, viewerId);
  });
}

export async function resolveMonitorReport(
  viewerId: string,
  reportId: string,
  body: Record<string, unknown>,
  now: Date = new Date(),
): Promise<MonitorReport> {
  if (body.action !== "resolve") {
    throw apiError(400, "INVALID_ACTION", "Aksi harus 'resolve'.", "action");
  }
  return withStoreTransaction((data) => {
    const report = data.monitorReports.find((candidate) => candidate.id === reportId);
    if (!report) throw apiError(404, "REPORT_NOT_FOUND", "Laporan tidak ditemukan.");
    if (report.reporterId !== viewerId) {
      throw apiError(403, "FORBIDDEN", "Hanya pembuat laporan yang dapat menandai selesai.");
    }
    if (report.status !== "active") {
      throw apiError(409, "REPORT_ALREADY_RESOLVED", "Laporan ini sudah ditandai selesai.");
    }
    report.status = "resolved";
    report.resolvedAt = now.toISOString();
    const users = new Map(data.users.map((user) => [user.id, user]));
    return toPublicReport(report, users, viewerId);
  });
}

/* -------------------------------------------------------------------------- */
/*  Automatic Waze feed adapter                                               */
/* -------------------------------------------------------------------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function stringProp(properties: Record<string, unknown> | undefined, key: string): string {
  const value = properties?.[key];
  return typeof value === "string" ? value.trim() : "";
}

function numberProp(properties: Record<string, unknown> | undefined, key: string): number | null {
  const value = properties?.[key];
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function inMonitorBbox(lat: number, lng: number): boolean {
  return (
    lat >= MONITOR_BBOX.south &&
    lat <= MONITOR_BBOX.north &&
    lng >= MONITOR_BBOX.west &&
    lng <= MONITOR_BBOX.east
  );
}

/** Returns [lng, lat] for a Point or the middle vertex of a LineString/MultiLineString. */
function extractCoordinates(value: unknown): [number, number] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  if (typeof value[0] === "number" && typeof value[1] === "number") {
    const lng = value[0];
    const lat = value[1];
    return Number.isFinite(lat) && Number.isFinite(lng) ? [lng, lat] : null;
  }
  if (Array.isArray(value[0])) {
    const middle = value[Math.floor(value.length / 2)];
    return extractCoordinates(middle);
  }
  return null;
}

function mapWazeType(rawType: string, subtype: string): MonitorReportType {
  const combined = `${rawType} ${subtype}`.toUpperCase();
  if (combined.includes("ACCIDENT")) return "kecelakaan";
  if (combined.includes("JAM")) return "macet";
  if (combined.includes("ROAD_CLOSED") || combined.includes("CONSTRUCTION")) return "penutupan";
  if (combined.includes("HAZARD")) {
    return combined.includes("FLOOD") ? "banjir" : "lainnya";
  }
  return "lainnya";
}

const TYPE_DESCRIPTION_LABEL: Record<MonitorReportType, string> = {
  macet: "kemacetan",
  banjir: "banjir",
  kecelakaan: "kecelakaan",
  penutupan: "penutupan jalan",
  "gangguan-transit": "gangguan transit",
  lainnya: "bahaya jalan",
};

function alertSeverity(rawType: string, subtype: string, reliability: number | null): MonitorSeverity {
  const combined = `${rawType} ${subtype}`.toUpperCase();
  if (combined.includes("MAJOR") || combined.includes("ROAD_CLOSED") || combined.includes("STANDSTILL")) {
    return "high";
  }
  if (combined.includes("MINOR")) return "low";
  if (reliability !== null) {
    if (reliability >= 8) return "high";
    if (reliability > 0 && reliability <= 3) return "low";
  }
  return "medium";
}

function jamSeverity(level: number | null): MonitorSeverity {
  if (level !== null && level >= 4) return "high";
  if (level !== null && level <= 2) return "low";
  return "medium";
}

function occurredIso(properties: Record<string, unknown> | undefined, now: Date): string {
  const millis = numberProp(properties, "pubMillis") ?? numberProp(properties, "updateMillis");
  if (millis !== null && millis > 0 && millis < 4_102_444_800_000) {
    return new Date(millis).toISOString();
  }
  return now.toISOString();
}

interface GeoFeature {
  geometry?: { type?: string; coordinates?: unknown };
  properties?: Record<string, unknown>;
}

function featuresOf(section: unknown, label: string): GeoFeature[] {
  if (!isRecord(section) || !Array.isArray(section.features)) {
    throw new Error(`Waze feed section "${label}" is not a FeatureCollection.`);
  }
  return section.features.filter((feature): feature is GeoFeature => isRecord(feature));
}

/**
 * Parses a Waze for Cities GeoJSON-RS feed (alerts + jams FeatureCollections) into monitor alerts.
 * Throws when the payload is not shaped like a Waze feed so the caller can surface an error status.
 */
export function parseWazeFeed(payload: unknown, now: Date = new Date()): MonitorAutoAlert[] {
  if (!isRecord(payload)) throw new Error("Waze feed payload is not an object.");
  if (payload.alerts === undefined && payload.jams === undefined) {
    throw new Error("Waze feed has neither alerts nor jams.");
  }

  const byId = new Map<string, MonitorAutoAlert>();

  if (payload.alerts !== undefined) {
    const features = featuresOf(payload.alerts, "alerts");
    features.forEach((feature, index) => {
      const geometry = feature.geometry;
      if (!geometry || (geometry.type !== "Point" && geometry.type !== "MultiPoint")) return;
      const coords = extractCoordinates(geometry.coordinates);
      if (!coords) return;
      const [lng, lat] = coords;
      if (!inMonitorBbox(lat, lng)) return;
      const properties = feature.properties ?? {};
      const rawType = stringProp(properties, "type");
      const subtype = stringProp(properties, "subtype");
      const type = mapWazeType(rawType, subtype);
      const reliability = numberProp(properties, "reliability");
      const street = stringProp(properties, "street");
      const city = stringProp(properties, "city");
      const place = street || city || "Jabodetabek";
      const where = street && city ? `${street}, ${city}` : place;
      const rawId = stringProp(properties, "uuid") || stringProp(properties, "id") || `index-${index}`;
      const id = `waze-alert-${rawId.slice(0, 80)}`;
      const description = `Waze melaporkan ${TYPE_DESCRIPTION_LABEL[type]} di ${where}.`;
      byId.set(id, {
        id,
        source: "waze-feed",
        type,
        severity: alertSeverity(rawType, subtype, reliability),
        lat,
        lng,
        city,
        street,
        description,
        sourceLabel: "Waze",
        occurredAt: occurredIso(properties, now),
      });
    });
  }

  if (payload.jams !== undefined) {
    const features = featuresOf(payload.jams, "jams");
    features.forEach((feature, index) => {
      const geometry = feature.geometry;
      if (!geometry || (geometry.type !== "Point" && geometry.type !== "LineString" && geometry.type !== "MultiLineString")) {
        return;
      }
      const coords = extractCoordinates(geometry.coordinates);
      if (!coords) return;
      const [lng, lat] = coords;
      if (!inMonitorBbox(lat, lng)) return;
      const properties = feature.properties ?? {};
      const street = stringProp(properties, "street");
      const city = stringProp(properties, "city");
      const place = street || city || "Jabodetabek";
      const where = street && city ? `${street}, ${city}` : place;
      const rawId = stringProp(properties, "uuid") || stringProp(properties, "id") || `index-${index}`;
      const id = `waze-jam-${rawId.slice(0, 80)}`;
      const level = numberProp(properties, "level");
      byId.set(id, {
        id,
        source: "waze-feed",
        type: "macet",
        severity: jamSeverity(level),
        lat,
        lng,
        city,
        street,
        description: `Waze mendeteksi kemacetan di ${where}.`,
        sourceLabel: "Waze",
        occurredAt: occurredIso(properties, now),
      });
    });
  }

  return [...byId.values()]
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || a.id.localeCompare(b.id))
    .slice(0, WAZE_MAX_ALERTS);
}

interface WazeCacheEntry {
  fetchedAtMs: number;
  ok: boolean;
  alerts: MonitorAutoAlert[];
  lastFetchedAt: string | null;
  message: string;
}

const globalMonitor = globalThis as typeof globalThis & {
  __rutekitaWazeFeedCache?: Map<string, WazeCacheEntry>;
};

function getWazeCache(): Map<string, WazeCacheEntry> {
  if (!globalMonitor.__rutekitaWazeFeedCache) {
    globalMonitor.__rutekitaWazeFeedCache = new Map();
  }
  return globalMonitor.__rutekitaWazeFeedCache;
}

export function resetMonitorWazeCacheForTests(): void {
  globalMonitor.__rutekitaWazeFeedCache = new Map();
}

function wazeNotConfigured(): MonitorWazeFeedStatus {
  return {
    status: "not-configured",
    configured: false,
    lastFetchedAt: null,
    count: 0,
    message: "Feed otomatis Waze belum dikonfigurasi. Set WAZE_FEED_URL untuk mengaktifkannya.",
  };
}

export interface WazeFeedResult {
  alerts: MonitorAutoAlert[];
  status: MonitorWazeFeedStatus;
}

/** Fetches and caches the optional Waze for Cities feed. Never throws; errors surface in status. */
export async function getWazeFeed(now: Date = new Date()): Promise<WazeFeedResult> {
  const url = process.env.WAZE_FEED_URL?.trim();
  if (!url) {
    return { alerts: [], status: wazeNotConfigured() };
  }
  const token = process.env.WAZE_FEED_TOKEN?.trim();
  const cacheKey = `${url}|${token ? "auth" : "anon"}`;
  const cache = getWazeCache();
  const nowMs = now.getTime();
  const cached = cache.get(cacheKey);

  if (cached && nowMs >= cached.fetchedAtMs) {
    const ttl = cached.ok ? WAZE_CACHE_TTL_MS : WAZE_ERROR_TTL_MS;
    if (nowMs - cached.fetchedAtMs < ttl) {
      return {
        alerts: cached.alerts,
        status: {
          status: cached.ok ? "active" : "error",
          configured: true,
          lastFetchedAt: cached.lastFetchedAt,
          count: cached.alerts.length,
          message: cached.message,
        },
      };
    }
  }

  try {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(WAZE_FETCH_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    if (text.length > WAZE_MAX_RESPONSE_CHARS) throw new Error("Feed response too large.");
    const parsed: unknown = JSON.parse(text);
    const alerts = parseWazeFeed(parsed, now);
    const message = `Feed Waze aktif — ${alerts.length} peringatan dalam area Jabodetabek.`;
    const entry: WazeCacheEntry = {
      fetchedAtMs: nowMs,
      ok: true,
      alerts,
      lastFetchedAt: now.toISOString(),
      message,
    };
    cache.set(cacheKey, entry);
    return {
      alerts,
      status: {
        status: "active",
        configured: true,
        lastFetchedAt: entry.lastFetchedAt,
        count: alerts.length,
        message,
      },
    };
  } catch {
    const previousAlerts = cached?.alerts ?? [];
    const lastFetchedAt = cached?.lastFetchedAt ?? null;
    const stale = previousAlerts.length > 0 || lastFetchedAt !== null;
    const message = stale
      ? "Gagal memperbarui feed Waze; menampilkan data terakhir yang tersedia."
      : "Feed Waze otomatis gagal dimuat. Periksa WAZE_FEED_URL/token lalu coba lagi nanti.";
    cache.set(cacheKey, {
      fetchedAtMs: nowMs,
      ok: false,
      alerts: previousAlerts,
      lastFetchedAt,
      message,
    });
    return {
      alerts: previousAlerts,
      status: {
        status: "error",
        configured: true,
        lastFetchedAt,
        count: previousAlerts.length,
        message,
      },
    };
  }
}

/* -------------------------------------------------------------------------- */
/*  Snapshot                                                                  */
/* -------------------------------------------------------------------------- */

export type MonitorFeedFetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface MonitorSnapshotOptions {
  fetchImpl?: MonitorFeedFetch;
}

export async function getMonitorSnapshot(
  viewerId: string | null,
  now: Date = new Date(),
  options: MonitorSnapshotOptions = {},
): Promise<MonitorSnapshot> {
  const data = await readStoreData();
  const [waze, tomtom, petabencana, news] = await Promise.all([
    getWazeFeed(now),
    getTomtomTraffic({ now, fetchImpl: options.fetchImpl }),
    getPetabencanaFeed({ now, fetchImpl: options.fetchImpl }),
    getNewsFeed({ now, fetchImpl: options.fetchImpl }),
  ]);
  const users = new Map(data.users.map((user) => [user.id, user]));
  const nowMs = now.getTime();
  const reports = data.monitorReports
    .filter(
      (report) =>
        report.status === "active" &&
        new Date(report.expiresAt).getTime() > nowMs,
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
    .map((report) => toPublicReport(report, users, viewerId));

  const autoAlerts = [...waze.alerts, ...tomtom.alerts, ...petabencana.alerts, ...news.alerts].sort(
    (a, b) => b.occurredAt.localeCompare(a.occurredAt) || a.id.localeCompare(b.id),
  );

  return {
    reports,
    autoAlerts,
    sources: {
      googleTrafficLayer: Boolean(process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim()),
      wazeEmbed: true,
      wazeFeed: waze.status,
      tomtom: tomtom.status,
      petabencana: petabencana.status,
      news: news.status,
    },
    generatedAt: now.toISOString(),
    refreshAfterSeconds: 30,
    disclaimer: MONITOR_DISCLAIMER,
  };
}
