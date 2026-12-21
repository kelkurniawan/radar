import { createHash, timingSafeEqual } from "node:crypto";
import { sendNotification, setVapidDetails, WebPushError } from "web-push";
import {
  DEFAULT_RADIUS_KM,
  PRUNE_AFTER_DAYS,
  SEEN_RETENTION_MS,
  listPushSubscriptions,
  pruneSubscriptions,
  recordNotifications,
  removePushSubscription,
  type NotificationEntry,
  type PushSubscriptionRecord,
} from "@/lib/server/pushStore";
import { getTomtomTraffic, type TomtomFetch } from "@/lib/server/tomtomTraffic";
import type { MonitorAutoAlert, MonitorReportType, MonitorSeverity } from "@/types/monitor";

/* -------------------------------------------------------------------------- */
/*  VAPID configuration                                                       */
/* -------------------------------------------------------------------------- */

const DEFAULT_VAPID_SUBJECT = "mailto:halo@rutekita.id";
const MAX_NOTIFICATIONS_PER_USER = 3;
const MAX_ALERT_AGE_MS = 6 * 60 * 60 * 1000;
const MAX_NEARBY_ALERTS = 40;
const PUSH_TTL_SECONDS = 3600;
const DISPATCH_THROTTLE_MS = 5 * 60 * 1000;
const MAX_TITLE_LENGTH = 120;
const MAX_BODY_LENGTH = 140;
const EARTH_RADIUS_KM = 6371;

function envValue(name: string): string | null {
  const value = process.env[name]?.trim();
  return value ? value : null;
}

/** Public VAPID key; the `NEXT_PUBLIC_` alias keeps older deployment envs working. */
export function getPushPublicKey(): string | null {
  return envValue("VAPID_PUBLIC_KEY") ?? envValue("NEXT_PUBLIC_VAPID_PUBLIC_KEY");
}

function getPushPrivateKey(): string | null {
  return envValue("VAPID_PRIVATE_KEY");
}

function getVapidSubject(): string {
  return envValue("VAPID_SUBJECT") ?? DEFAULT_VAPID_SUBJECT;
}

export function isPushConfigured(): boolean {
  return getPushPublicKey() !== null && getPushPrivateKey() !== null;
}

const globalPush = globalThis as typeof globalThis & {
  __radarVapidSignature?: string;
  __radarPushLastDispatchMs?: number;
  __radarPushInflight?: boolean;
};

/**
 * Configures web-push lazily. The signature only stores a hash so keys never sit
 * in a readable module-level string, while env changes still trigger reconfiguration.
 */
function ensureVapidConfigured(): boolean {
  const publicKey = getPushPublicKey();
  const privateKey = getPushPrivateKey();
  if (!publicKey || !privateKey) return false;
  const subject = getVapidSubject();
  const signature = createHash("sha256")
    .update(`${subject}\n${publicKey}\n${privateKey}`)
    .digest("hex");
  if (globalPush.__radarVapidSignature !== signature) {
    try {
      setVapidDetails(subject, publicKey, privateKey);
    } catch {
      // Malformed keys: stay unconfigured instead of throwing to the caller.
      return false;
    }
    globalPush.__radarVapidSignature = signature;
  }
  return true;
}

/* -------------------------------------------------------------------------- */
/*  Delivery                                                                  */
/* -------------------------------------------------------------------------- */

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
  alertId?: string;
}

export interface SendPushResult {
  sent: number;
  /** Endpoints the push service reported as gone (404/410); callers should delete them. */
  removed: string[];
}

/** Sends one payload to every record. Never throws; per-subscription failures are isolated. */
export async function sendPushToSubscriptions(
  records: readonly PushSubscriptionRecord[],
  payload: PushPayload,
  ttlSeconds: number = PUSH_TTL_SECONDS,
): Promise<SendPushResult> {
  const result: SendPushResult = { sent: 0, removed: [] };
  if (records.length === 0) return result;
  if (!ensureVapidConfigured()) return result;
  const body = JSON.stringify(payload);
  await Promise.all(
    records.map(async (record) => {
      try {
        await sendNotification(
          { endpoint: record.endpoint, keys: record.keys },
          body,
          { TTL: ttlSeconds },
        );
        result.sent += 1;
      } catch (error) {
        const status =
          error instanceof WebPushError
            ? error.statusCode
            : typeof (error as { statusCode?: unknown }).statusCode === "number"
              ? (error as { statusCode: number }).statusCode
              : null;
        if (status === 404 || status === 410) {
          result.removed.push(record.endpoint);
        } else {
          // Never log endpoints or keys; the status alone is enough to trace.
          console.error("[push] delivery failed:", status ?? "unknown");
        }
      }
    }),
  );
  return result;
}

/* -------------------------------------------------------------------------- */
/*  Pure geo + selection helpers (exported for tests)                         */
/* -------------------------------------------------------------------------- */

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface AlertPoint extends GeoPoint {
  label?: string;
}

export interface NearbyAlert {
  alert: MonitorAutoAlert;
  point: AlertPoint;
  distanceKm: number;
}

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/** Great-circle distance in kilometres. */
export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Filters alerts to those within `radiusKm` of at least one point, drops alerts
 * older than 6 hours (or with an unparseable timestamp), and returns the 40
 * nearest, each paired with its closest point.
 */
export function alertsNearPoints(
  alerts: readonly MonitorAutoAlert[],
  points: readonly AlertPoint[],
  radiusKm: number,
  now: Date = new Date(),
): NearbyAlert[] {
  if (!Number.isFinite(radiusKm) || radiusKm <= 0 || points.length === 0) return [];
  const cutoff = now.getTime() - MAX_ALERT_AGE_MS;
  const nearby: NearbyAlert[] = [];
  for (const alert of alerts) {
    const occurred = Date.parse(alert.occurredAt);
    if (!Number.isFinite(occurred) || occurred < cutoff) continue;
    if (!Number.isFinite(alert.lat) || !Number.isFinite(alert.lng)) continue;
    let best: { point: AlertPoint; distanceKm: number } | null = null;
    for (const point of points) {
      const distanceKm = haversineKm(alert, point);
      if (!best || distanceKm < best.distanceKm) best = { point, distanceKm };
    }
    if (best && best.distanceKm <= radiusKm) {
      nearby.push({ alert, point: best.point, distanceKm: best.distanceKm });
    }
  }
  return nearby
    .sort(
      (a, b) =>
        a.distanceKm - b.distanceKm || b.alert.occurredAt.localeCompare(a.alert.occurredAt),
    )
    .slice(0, MAX_NEARBY_ALERTS);
}

/**
 * Drops candidates already notified in the last 12 hours, removes duplicate
 * alert ids, and keeps the nearest `limit` (max 3 per dispatch per user).
 */
export function selectAlertsToNotify(
  candidates: readonly NearbyAlert[],
  seen: readonly { alertId: string; at: string }[],
  now: Date = new Date(),
  limit: number = MAX_NOTIFICATIONS_PER_USER,
): NearbyAlert[] {
  const cutoff = now.getTime() - SEEN_RETENTION_MS;
  const blocked = new Set<string>();
  for (const entry of seen) {
    const at = Date.parse(entry.at);
    if (Number.isFinite(at) && at >= cutoff) blocked.add(entry.alertId);
  }
  const picked: NearbyAlert[] = [];
  const ids = new Set<string>();
  for (const candidate of candidates) {
    const id = candidate.alert.id;
    if (blocked.has(id) || ids.has(id)) continue;
    ids.add(id);
    picked.push(candidate);
    if (picked.length >= limit) break;
  }
  return picked;
}

/* -------------------------------------------------------------------------- */
/*  Notification copy                                                         */
/* -------------------------------------------------------------------------- */

const TYPE_LABEL: Record<MonitorReportType, string> = {
  macet: "Macet",
  kecelakaan: "Kecelakaan",
  banjir: "Banjir",
  penutupan: "Penutupan",
  "gangguan-transit": "Gangguan transit",
  lainnya: "Gangguan",
};

const SEVERITY_LABEL: Record<MonitorSeverity, string> = {
  low: "ringan",
  medium: "",
  high: "parah",
};

function formatDistanceKm(km: number): string {
  const rounded = km >= 10 ? Math.round(km) : Math.round(km * 10) / 10;
  return `${rounded.toString().replace(".", ",")} km`;
}

function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max - 1).trimEnd()}…`;
}

/** Indonesian copy, e.g. "Macet 1,8 km dari Rumah" + "Jl. Sudirman · Data lalu lintas mencatat…". */
export function buildAlertNotification(nearby: NearbyAlert): PushPayload {
  const typeLabel = TYPE_LABEL[nearby.alert.type] ?? TYPE_LABEL.lainnya;
  const severityLabel = SEVERITY_LABEL[nearby.alert.severity] ?? "";
  const where = nearby.point.label?.trim() || "lokasi tersimpan";
  const title = truncate(
    `${typeLabel}${severityLabel ? ` ${severityLabel}` : ""} ${formatDistanceKm(nearby.distanceKm)} dari ${where}`,
    MAX_TITLE_LENGTH,
  );
  const description = `${nearby.alert.street} · ${nearby.alert.description}`.trim();
  return {
    title,
    body: truncate(description, MAX_BODY_LENGTH),
    url: `/?alert=${encodeURIComponent(nearby.alert.id)}`,
    // A stable tag replaces the previous RADAR notification instead of stacking them.
    tag: "radar-alerts",
    alertId: nearby.alert.id,
  };
}

/* -------------------------------------------------------------------------- */
/*  Dispatcher                                                                */
/* -------------------------------------------------------------------------- */

export interface DispatchSummary {
  configured: boolean;
  subscriptions: number;
  users: number;
  /** Alerts queued for delivery (per user, max 3). */
  dispatched: number;
  /** Successful push writes across all endpoints. */
  sent: number;
  /** Endpoints removed because the push service reported them gone. */
  removed: number;
}

export interface DispatchOptions {
  now?: Date;
  fetchImpl?: TomtomFetch;
}

function dedupePoints(records: readonly PushSubscriptionRecord[]): AlertPoint[] {
  const points: AlertPoint[] = [];
  const seen = new Set<string>();
  for (const record of records) {
    for (const point of record.points) {
      const key = `${point.label}|${point.lat.toFixed(4)}|${point.lng.toFixed(4)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      points.push(point);
    }
  }
  return points;
}

/**
 * Fetches live TomTom alerts and pushes the nearest unseen ones to every
 * subscribed user. Uses the points saved on each subscription record because
 * the webhook has no session cookie to read home/work from.
 */
export async function dispatchNearbyAlerts(
  options: DispatchOptions = {},
): Promise<DispatchSummary> {
  const now = options.now ?? new Date();
  const summary: DispatchSummary = {
    configured: isPushConfigured(),
    subscriptions: 0,
    users: 0,
    dispatched: 0,
    sent: 0,
    removed: 0,
  };

  await pruneSubscriptions(PRUNE_AFTER_DAYS, now).catch(() => 0);
  const allRecords = await listPushSubscriptions();
  summary.subscriptions = allRecords.length;
  if (!summary.configured || allRecords.length === 0) return summary;

  let alerts: MonitorAutoAlert[];
  try {
    const result = await getTomtomTraffic({ now, fetchImpl: options.fetchImpl });
    alerts = result.alerts;
  } catch {
    return summary;
  }
  if (alerts.length === 0) return summary;

  const byUser = new Map<string, PushSubscriptionRecord[]>();
  for (const record of allRecords) {
    const records = byUser.get(record.userId);
    if (records) records.push(record);
    else byUser.set(record.userId, [record]);
  }

  const notifications: NotificationEntry[] = [];
  const removedOwners = new Map<string, string>();
  const at = now.toISOString();

  for (const [userId, records] of byUser) {
    const points = dedupePoints(records);
    if (points.length === 0) continue;
    summary.users += 1;
    const radiusKm = Math.max(...records.map((record) => record.radiusKm || DEFAULT_RADIUS_KM));
    const seen = records.flatMap((record) => record.seen);
    const candidates = alertsNearPoints(alerts, points, radiusKm, now);
    const selected = selectAlertsToNotify(candidates, seen, now, MAX_NOTIFICATIONS_PER_USER);
    if (selected.length === 0) continue;

    for (const nearby of selected) {
      const payload = buildAlertNotification(nearby);
      const result = await sendPushToSubscriptions(records, payload, PUSH_TTL_SECONDS);
      summary.dispatched += 1;
      summary.sent += result.sent;
      for (const endpoint of result.removed) removedOwners.set(endpoint, userId);
      const gone = new Set(result.removed);
      for (const record of records) {
        if (gone.has(record.endpoint)) continue;
        notifications.push({ endpoint: record.endpoint, alertIds: [nearby.alert.id], at });
      }
    }
  }

  if (notifications.length > 0) {
    await recordNotifications(notifications, now).catch(() => undefined);
  }
  for (const [endpoint, userId] of removedOwners) {
    const removed = await removePushSubscription(userId, endpoint).catch(() => false);
    if (removed) summary.removed += 1;
  }
  return summary;
}

/**
 * Fire-and-forget trigger for the monitor route: at most one dispatch every
 * 5 minutes per process. Never rejects, so callers can use `void maybeDispatchAlerts()`.
 */
export async function maybeDispatchAlerts(now: Date = new Date()): Promise<void> {
  if (!isPushConfigured()) return;
  const nowMs = Date.now();
  const last = globalPush.__radarPushLastDispatchMs;
  if (globalPush.__radarPushInflight) return;
  if (typeof last === "number" && nowMs - last < DISPATCH_THROTTLE_MS) return;
  globalPush.__radarPushLastDispatchMs = nowMs;
  globalPush.__radarPushInflight = true;
  try {
    await dispatchNearbyAlerts({ now });
  } catch {
    // Background trigger must never break the calling route.
  } finally {
    globalPush.__radarPushInflight = false;
  }
}

/** Clears lazily cached VAPID config and the dispatch throttle (tests only). */
export function resetPushRuntimeForTests(): void {
  globalPush.__radarVapidSignature = undefined;
  globalPush.__radarPushLastDispatchMs = undefined;
  globalPush.__radarPushInflight = undefined;
}

/* -------------------------------------------------------------------------- */
/*  Webhook auth                                                              */
/* -------------------------------------------------------------------------- */

export type WebhookSecretCheck = "ok" | "missing" | "invalid" | "unconfigured";

/** ALERT_WEBHOOK_SECRET wins; CRON_SECRET is accepted as a fallback. */
export function getAlertWebhookSecret(): string | null {
  return envValue("ALERT_WEBHOOK_SECRET") ?? envValue("CRON_SECRET");
}

/** Constant-time comparison (timingSafeEqual only when both lengths match). */
export function verifyWebhookSecret(provided: string | null | undefined): WebhookSecretCheck {
  const expected = getAlertWebhookSecret();
  if (!expected) return "unconfigured";
  if (typeof provided !== "string") return "missing";
  const candidate = provided.trim();
  if (candidate.length === 0) return "missing";
  const providedBuf = Buffer.from(candidate, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (providedBuf.length !== expectedBuf.length) return "invalid";
  return timingSafeEqual(providedBuf, expectedBuf) ? "ok" : "invalid";
}
