import { promises as fs } from "node:fs";
import path from "node:path";
import {
  MAX_TRANSACTION_ATTEMPTS,
  isBlobBackend,
  isBlobConflict,
  readDocument,
  retryDelayMs,
  wait,
  writeDocument,
  type DocumentLocation,
} from "@/lib/server/documentStore";
import { getDataDir } from "@/lib/server/store";

/**
 * File-backed Web Push subscription store.
 *
 * Kept separate from `store.ts` because push alerts are delivered by a webhook
 * that has no session: the subscription record carries everything the
 * dispatcher needs (endpoint, keys, radius and the saved home/work points).
 */
export interface PushPoint {
  label: string;
  lat: number;
  lng: number;
}

export interface PushSeenEntry {
  alertId: string;
  at: string;
}

export interface PushKeys {
  p256dh: string;
  auth: string;
}

export interface PushSubscriptionInput {
  endpoint: string;
  keys: PushKeys;
}

export interface PushSubscriptionRecord {
  userId: string;
  endpoint: string;
  keys: PushKeys;
  userAgent: string;
  createdAt: string;
  updatedAt: string;
  lastNotifiedAt: string | null;
  radiusKm: number;
  /** Home/work points snapshot taken from the signed session at subscribe time. */
  points: PushPoint[];
  seen: PushSeenEntry[];
}

export interface UpsertPushSubscriptionInput {
  userId: string;
  subscription: PushSubscriptionInput;
  userAgent?: string;
  radiusKm?: number;
  points?: PushPoint[];
  now?: Date;
}

export interface NotificationEntry {
  endpoint: string;
  alertIds: string[];
  at: string;
}

interface PushData {
  version: 1;
  subscriptions: PushSubscriptionRecord[];
}

export const DEFAULT_RADIUS_KM = 5;
export const MAX_SEEN_ENTRIES = 40;
export const SEEN_RETENTION_MS = 12 * 60 * 60 * 1000;
export const PRUNE_AFTER_DAYS = 60;

const MAX_ENDPOINT_LENGTH = 2048;
const MIN_ENDPOINT_LENGTH = 20;
const MIN_P256DH_LENGTH = 40;
const MAX_P256DH_LENGTH = 200;
const MIN_AUTH_LENGTH = 10;
const MAX_AUTH_LENGTH = 100;
const MAX_USER_AGENT_LENGTH = 300;
const MAX_POINTS = 4;
const BASE64URL_PATTERN = /^[A-Za-z0-9_\-+/]+={0,2}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Resolved lazily on every call so tests and local runs can point at a temp file. */
export function getPushFilePath(): string {
  const override = process.env.RADAR_PUSH_FILE?.trim();
  if (override) return path.resolve(override);
  return path.join(getDataDir(), "radar-push.json");
}

/* -------------------------------------------------------------------------- */
/*  Validation                                                                */
/* -------------------------------------------------------------------------- */

/**
 * Push endpoints are HTTPS URLs served by the browser vendor's push service.
 * Rejecting IP literals and local hostnames keeps the server from being turned
 * into an SSRF probe via a forged subscription.
 */
export function isValidPushEndpoint(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const endpoint = value.trim();
  if (endpoint.length < MIN_ENDPOINT_LENGTH || endpoint.length > MAX_ENDPOINT_LENGTH) return false;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  if (host.length === 0 || host.length > 253 || !host.includes(".")) return false;
  if (host.includes(":")) return false;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return false;
  if (/(^|\.)(localhost|local|internal|test|example|invalid)$/.test(host)) return false;
  return true;
}

function isValidKey(value: unknown, min: number, max: number): value is string {
  if (typeof value !== "string") return false;
  const key = value.trim();
  return key.length >= min && key.length <= max && BASE64URL_PATTERN.test(key);
}

export type PushSubscriptionValidation =
  | { ok: true; value: PushSubscriptionInput }
  | { ok: false; message: string };

/** Validates a browser PushSubscription before it is persisted. */
export function validatePushSubscription(raw: unknown): PushSubscriptionValidation {
  if (!isRecord(raw)) return { ok: false, message: "Langganan notifikasi tidak valid." };
  const endpoint = raw.endpoint;
  if (!isValidPushEndpoint(endpoint)) {
    return { ok: false, message: "Endpoint langganan notifikasi tidak valid." };
  }
  const keys = raw.keys;
  if (!isRecord(keys)) return { ok: false, message: "Kunci langganan notifikasi tidak valid." };
  if (!isValidKey(keys.p256dh, MIN_P256DH_LENGTH, MAX_P256DH_LENGTH)) {
    return { ok: false, message: "Kunci langganan notifikasi tidak valid." };
  }
  if (!isValidKey(keys.auth, MIN_AUTH_LENGTH, MAX_AUTH_LENGTH)) {
    return { ok: false, message: "Kunci langganan notifikasi tidak valid." };
  }
  return {
    ok: true,
    value: {
      endpoint: endpoint.trim(),
      keys: { p256dh: keys.p256dh.trim(), auth: keys.auth.trim() },
    },
  };
}

export function clampRadiusKm(raw: unknown): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return DEFAULT_RADIUS_KM;
  return Math.min(25, Math.max(1, Math.round(raw)));
}

function sanitizePoint(raw: unknown): PushPoint | null {
  if (!isRecord(raw)) return null;
  const { label, lat, lng } = raw;
  if (typeof label !== "string") return null;
  const trimmed = label.trim();
  if (trimmed.length === 0 || trimmed.length > 120) return null;
  if (typeof lat !== "number" || !Number.isFinite(lat) || Math.abs(lat) > 90) return null;
  if (typeof lng !== "number" || !Number.isFinite(lng) || Math.abs(lng) > 180) return null;
  return { label: trimmed, lat, lng };
}

function sanitizePoints(raw: unknown): PushPoint[] {
  if (!Array.isArray(raw)) return [];
  const points: PushPoint[] = [];
  for (const item of raw) {
    const point = sanitizePoint(item);
    if (point) points.push(point);
    if (points.length >= MAX_POINTS) break;
  }
  return points;
}

function sanitizeSeen(raw: unknown): PushSeenEntry[] {
  if (!Array.isArray(raw)) return [];
  const seen: PushSeenEntry[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const { alertId, at } = item;
    if (typeof alertId !== "string" || alertId.length === 0 || alertId.length > 200) continue;
    if (typeof at !== "string" || !Number.isFinite(Date.parse(at))) continue;
    seen.push({ alertId, at });
  }
  return capSeen(seen);
}

/** Keeps the newest `MAX_SEEN_ENTRIES` entries, one per alert id. */
function capSeen(seen: PushSeenEntry[]): PushSeenEntry[] {
  const byId = new Map<string, PushSeenEntry>();
  for (const entry of seen) {
    const previous = byId.get(entry.alertId);
    if (!previous || Date.parse(entry.at) > Date.parse(previous.at)) byId.set(entry.alertId, entry);
  }
  return [...byId.values()]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, MAX_SEEN_ENTRIES);
}

function sanitizeRecord(raw: unknown): PushSubscriptionRecord | null {
  if (!isRecord(raw)) return null;
  const { userId, endpoint, userAgent } = raw;
  if (typeof userId !== "string" || userId.length === 0 || userId.length > 200) return null;
  if (!isValidPushEndpoint(endpoint)) return null;
  const keys = isRecord(raw.keys) ? raw.keys : null;
  if (!keys) return null;
  if (!isValidKey(keys.p256dh, MIN_P256DH_LENGTH, MAX_P256DH_LENGTH)) return null;
  if (!isValidKey(keys.auth, MIN_AUTH_LENGTH, MAX_AUTH_LENGTH)) return null;
  const nowIso = new Date().toISOString();
  const createdAt =
    typeof raw.createdAt === "string" && Number.isFinite(Date.parse(raw.createdAt))
      ? raw.createdAt
      : nowIso;
  const updatedAt =
    typeof raw.updatedAt === "string" && Number.isFinite(Date.parse(raw.updatedAt))
      ? raw.updatedAt
      : createdAt;
  return {
    userId,
    endpoint: endpoint.trim(),
    keys: { p256dh: keys.p256dh.trim(), auth: keys.auth.trim() },
    userAgent:
      typeof userAgent === "string" ? userAgent.slice(0, MAX_USER_AGENT_LENGTH) : "",
    createdAt,
    updatedAt,
    lastNotifiedAt:
      typeof raw.lastNotifiedAt === "string" && Number.isFinite(Date.parse(raw.lastNotifiedAt))
        ? raw.lastNotifiedAt
        : null,
    radiusKm: clampRadiusKm(raw.radiusKm),
    points: sanitizePoints(raw.points),
    seen: sanitizeSeen(raw.seen),
  };
}

/* -------------------------------------------------------------------------- */
/*  File IO                                                                   */
/* -------------------------------------------------------------------------- */

function emptyPushData(): PushData {
  return { version: 1, subscriptions: [] };
}

function parsePushData(raw: string): PushData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Push store file is not valid JSON.");
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.subscriptions)) {
    throw new Error("Push store file has an unexpected shape.");
  }
  const subscriptions: PushSubscriptionRecord[] = [];
  for (const item of parsed.subscriptions) {
    const record = sanitizeRecord(item);
    if (record) subscriptions.push(record);
  }
  return { version: 1, subscriptions };
}

const globalPush = globalThis as typeof globalThis & {
  __radarPushQueue?: { tail: Promise<void> };
  __radarPushCorruptLogged?: boolean;
  __radarPushCorruptBackupPending?: boolean;
};

function logCorruptOnce(): void {
  if (globalPush.__radarPushCorruptLogged) return;
  globalPush.__radarPushCorruptLogged = true;
  if (process.env.NODE_ENV !== "production") {
    console.warn("[push] push store file is unreadable; starting from an empty subscription list.");
  }
}

function pushLocation(): DocumentLocation {
  return {
    filePath: getPushFilePath(),
    blobPathname: process.env.RADAR_PUSH_BLOB_PATH?.trim() || "radar/push.json",
  };
}

function parsePushSnapshot(text: string | null): PushData {
  if (text === null) return emptyPushData();
  try {
    return parsePushData(text);
  } catch {
    logCorruptOnce();
    // Preserve the unreadable file before the next file-backend write replaces it.
    globalPush.__radarPushCorruptBackupPending = true;
    return emptyPushData();
  }
}

/** Reads the push document (file or Blob). Missing -> empty. Corrupt -> empty plus a one-time warning. */
export async function readPushData(): Promise<PushData> {
  const snapshot = await readDocument(pushLocation());
  return parsePushSnapshot(snapshot.text);
}

async function writePushData(data: PushData, etag: string | null): Promise<void> {
  const location = pushLocation();
  if (globalPush.__radarPushCorruptBackupPending) {
    globalPush.__radarPushCorruptBackupPending = false;
    if (!isBlobBackend()) {
      await fs.copyFile(location.filePath, `${location.filePath}.corrupt`).catch(() => undefined);
    }
  }
  await writeDocument(location, `${JSON.stringify(data, null, 2)}\n`, etag);
}

/** Runs `mutate` exclusively against the latest document; Blob ETag conflicts retry. */
async function withPushTransaction<T>(mutate: (data: PushData) => T | Promise<T>): Promise<T> {
  if (!globalPush.__radarPushQueue) globalPush.__radarPushQueue = { tail: Promise.resolve() };
  const state = globalPush.__radarPushQueue;
  const previous = state.tail.catch(() => undefined);
  let release: () => void = () => undefined;
  state.tail = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  try {
    for (let attempt = 0; attempt < MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
      const snapshot = await readDocument(pushLocation());
      const data = parsePushSnapshot(snapshot.text);
      const result = await mutate(data);
      try {
        await writePushData(data, snapshot.etag);
        return result;
      } catch (error) {
        if (!isBlobConflict(error) || attempt === MAX_TRANSACTION_ATTEMPTS - 1) throw error;
        await wait(retryDelayMs(attempt));
      }
    }
    throw new Error("Push store transaction attempts exhausted.");
  } finally {
    release();
  }
}

/* -------------------------------------------------------------------------- */
/*  Queries and mutations                                                     */
/* -------------------------------------------------------------------------- */

export async function listPushSubscriptions(): Promise<PushSubscriptionRecord[]> {
  return (await readPushData()).subscriptions;
}

export async function subscriptionsForUser(userId: string): Promise<PushSubscriptionRecord[]> {
  return (await readPushData()).subscriptions.filter((record) => record.userId === userId);
}

/** Replaces the record with the same endpoint and keeps the newest 40 `seen` entries. */
export async function upsertPushSubscription(
  input: UpsertPushSubscriptionInput,
): Promise<PushSubscriptionRecord> {
  const { userId, subscription } = input;
  const nowIso = (input.now ?? new Date()).toISOString();
  const points = sanitizePoints(input.points ?? []);
  const radiusKm = clampRadiusKm(input.radiusKm);
  return withPushTransaction((data) => {
    const existing = data.subscriptions.find(
      (record) => record.userId === userId && record.endpoint === subscription.endpoint,
    );
    if (existing) {
      existing.keys = { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth };
      existing.userAgent = (input.userAgent ?? "").slice(0, MAX_USER_AGENT_LENGTH);
      existing.updatedAt = nowIso;
      existing.radiusKm = radiusKm;
      // An empty points list (session without saved places) clears stale coordinates.
      existing.points = points;
      existing.seen = capSeen(existing.seen);
      return { ...existing };
    }
    const record: PushSubscriptionRecord = {
      userId,
      endpoint: subscription.endpoint,
      keys: { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth },
      userAgent: (input.userAgent ?? "").slice(0, MAX_USER_AGENT_LENGTH),
      createdAt: nowIso,
      updatedAt: nowIso,
      lastNotifiedAt: null,
      radiusKm,
      points,
      seen: [],
    };
    data.subscriptions.push(record);
    return { ...record };
  });
}

export async function removePushSubscription(userId: string, endpoint: string): Promise<boolean> {
  return withPushTransaction((data) => {
    const before = data.subscriptions.length;
    data.subscriptions = data.subscriptions.filter(
      (record) => !(record.userId === userId && record.endpoint === endpoint),
    );
    return data.subscriptions.length !== before;
  });
}

/** Marks alerts as delivered for each endpoint so the dispatcher never repeats them. */
export async function recordNotifications(
  entries: NotificationEntry[],
  now: Date = new Date(),
): Promise<void> {
  if (entries.length === 0) return;
  const cutoff = now.getTime() - SEEN_RETENTION_MS;
  const byEndpoint = new Map<string, { at: string; additions: PushSeenEntry[] }>();
  for (const entry of entries) {
    const at = Number.isFinite(Date.parse(entry.at)) ? entry.at : now.toISOString();
    const additions = entry.alertIds
      .filter((alertId) => typeof alertId === "string" && alertId.length > 0)
      .map((alertId) => ({ alertId, at }));
    const existing = byEndpoint.get(entry.endpoint);
    if (existing) {
      existing.additions.push(...additions);
      if (Date.parse(at) > Date.parse(existing.at)) existing.at = at;
    } else {
      byEndpoint.set(entry.endpoint, { at, additions });
    }
  }
  await withPushTransaction((data) => {
    for (const [endpoint, entry] of byEndpoint) {
      const record = data.subscriptions.find((item) => item.endpoint === endpoint);
      if (!record) continue;
      const fresh = record.seen.filter((seen) => Date.parse(seen.at) >= cutoff);
      record.seen = capSeen([...fresh, ...entry.additions]);
      record.lastNotifiedAt = entry.at;
      record.updatedAt = entry.at;
    }
  });
}

/** Drops subscriptions whose owner has not refreshed (subscribe/profile change) for `maxAgeDays`. */
export async function pruneSubscriptions(
  maxAgeDays: number = PRUNE_AFTER_DAYS,
  now: Date = new Date(),
): Promise<number> {
  const cutoff = now.getTime() - maxAgeDays * 24 * 60 * 60 * 1000;
  return withPushTransaction((data) => {
    const before = data.subscriptions.length;
    data.subscriptions = data.subscriptions.filter((record) => {
      const updated = Date.parse(record.updatedAt);
      return !Number.isFinite(updated) || updated >= cutoff;
    });
    return before - data.subscriptions.length;
  });
}

/** Removes every subscription registered for a user (used when an account is deleted). */
export async function removeAllSubscriptionsForUser(userId: string): Promise<number> {
  return withPushTransaction((data) => {
    const before = data.subscriptions.length;
    data.subscriptions = data.subscriptions.filter((record) => record.userId !== userId);
    return before - data.subscriptions.length;
  });
}
