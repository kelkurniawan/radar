import path from "node:path";
import {
  MAX_TRANSACTION_ATTEMPTS,
  isBlobConflict,
  readDocument,
  retryDelayMs,
  wait,
  writeDocument,
  type DocumentLocation,
} from "@/lib/server/documentStore";
import { normalizeBirthDate, normalizePhone, normalizeUserCode } from "@/lib/server/identity";
import type { ScheduledTrip } from "@/types/scheduled";

export interface StoredUser {
  id: string;
  /** Unique human-readable account code (RDR-XXXXXX). */
  userCode: string;
  name: string;
  email: string;
  passwordHash: string;
  /** Normalised Indonesian mobile number (+628…), when shared. */
  phone?: string;
  /** Birth date as YYYY-MM-DD, when shared. */
  birthDate?: string;
  homeArea: string;
  home?: StoredProfilePlace | null;
  work?: StoredProfilePlace | null;
  alertRadiusKm?: number;
  createdAt: string;
}

export interface StoredPasswordResetToken {
  id: string;
  userId: string;
  /** SHA-256 of the e-mailed token; the raw token is never stored. */
  tokenHash: string;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
}

export interface StoredProfilePlace {
  label: string;
  lat: number;
  lng: number;
}

export type StoredMonitorReportStatus = "active" | "resolved";

export interface StoredMonitorReport {
  id: string;
  reporterId: string;
  type: string;
  severity: string;
  locationId: string;
  locationName: string;
  region: string;
  lat: number;
  lng: number;
  landmark: string;
  description: string;
  status: StoredMonitorReportStatus;
  createdAt: string;
  expiresAt: string;
  resolvedAt: string | null;
}

export type StoredScheduledTrip = ScheduledTrip;

export interface StoredGuideRating {
  id: string;
  placeSlug: string;
  userId: string;
  rating: number;
  text: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoreData {
  users: StoredUser[];
  monitorReports: StoredMonitorReport[];
  scheduledTrips: StoredScheduledTrip[];
  guideRatings: StoredGuideRating[];
  passwordResetTokens: StoredPasswordResetToken[];
}

/** Thrown when the data file exists but cannot be trusted. Never overwritten automatically. */
export class StoreCorruptError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StoreCorruptError";
  }
}

/** Resolved lazily on every call so tests and local runs can point at a temp file. */
export function getDataFilePath(): string {
  const override = (process.env.RADAR_DATA_FILE ?? process.env.RUTEKITA_DATA_FILE)?.trim();
  if (override) return path.resolve(override);
  return path.join(process.cwd(), ".data", "radar-store.json");
}

export function getDataDir(): string {
  return path.dirname(getDataFilePath());
}

function emptyStore(): StoreData {
  return {
    users: [],
    monitorReports: [],
    scheduledTrips: [],
    guideRatings: [],
    passwordResetTokens: [],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function assertRecords(value: unknown[], label: string, fields: string[]): void {
  for (const item of value) {
    if (!isRecord(item)) throw new StoreCorruptError(`Store file has an invalid ${label} record.`);
    for (const field of fields) {
      if (typeof item[field] !== "string") {
        throw new StoreCorruptError(`Store file has an invalid ${label} record.`);
      }
    }
  }
}

function parseStore(raw: string): StoreData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new StoreCorruptError("Store file is not valid JSON.");
  }
  if (
    !isRecord(parsed) ||
    !Array.isArray(parsed.users) ||
    (parsed.monitorReports !== undefined && !Array.isArray(parsed.monitorReports)) ||
    (parsed.scheduledTrips !== undefined && !Array.isArray(parsed.scheduledTrips))
  ) {
    throw new StoreCorruptError("Store file has an unexpected shape.");
  }
  assertRecords(parsed.users, "user", ["id", "name", "email", "passwordHash", "homeArea", "createdAt"]);
  const rawMonitorReports = parsed.monitorReports === undefined ? [] : parsed.monitorReports;
  if (!Array.isArray(rawMonitorReports)) {
    throw new StoreCorruptError("Store file has an invalid monitor report collection.");
  }
  assertRecords(rawMonitorReports, "monitor report", [
    "id",
    "reporterId",
    "type",
    "severity",
    "locationId",
    "locationName",
    "region",
    "landmark",
    "description",
    "status",
    "createdAt",
    "expiresAt",
  ]);
  for (const report of rawMonitorReports as Array<Record<string, unknown>>) {
    if (
      typeof report.lat !== "number" ||
      !Number.isFinite(report.lat) ||
      typeof report.lng !== "number" ||
      !Number.isFinite(report.lng)
    ) {
      throw new StoreCorruptError("Store file has an invalid monitor report record.");
    }
    if (report.resolvedAt !== null && typeof report.resolvedAt !== "string") {
      throw new StoreCorruptError("Store file has an invalid monitor report record.");
    }
    if (report.status !== "active" && report.status !== "resolved") {
      throw new StoreCorruptError("Store file has an invalid monitor report record.");
    }
  }
  // Store files written before scheduled trips existed simply have no collection; default to [].
  const rawScheduledTrips = parsed.scheduledTrips === undefined ? [] : parsed.scheduledTrips;
  if (!Array.isArray(rawScheduledTrips)) {
    throw new StoreCorruptError("Store file has an invalid scheduled trip collection.");
  }
  assertRecords(rawScheduledTrips, "scheduled trip", [
    "id",
    "userId",
    "originName",
    "destinationName",
    "routeId",
    "routeTitle",
    "departureAt",
    "status",
    "createdAt",
  ]);
  for (const trip of rawScheduledTrips as Array<Record<string, unknown>>) {
    if (
      typeof trip.reminderLeadMin !== "number" ||
      !Number.isInteger(trip.reminderLeadMin) ||
      trip.reminderLeadMin < 5 ||
      trip.reminderLeadMin > 1440
    ) {
      throw new StoreCorruptError("Store file has an invalid scheduled trip record.");
    }
    if (!Number.isFinite(Date.parse(trip.departureAt as string))) {
      throw new StoreCorruptError("Store file has an invalid scheduled trip record.");
    }
    if (!Number.isFinite(Date.parse(trip.createdAt as string))) {
      throw new StoreCorruptError("Store file has an invalid scheduled trip record.");
    }
    if (trip.status !== "upcoming" && trip.status !== "done" && trip.status !== "cancelled") {
      throw new StoreCorruptError("Store file has an invalid scheduled trip record.");
    }
    if (typeof trip.note !== "string") trip.note = "";
    if (typeof trip.originId !== "string") trip.originId = null;
    if (typeof trip.destinationId !== "string") trip.destinationId = null;
    if (typeof trip.notifiedAt !== "string") trip.notifiedAt = null;
  }
  // Unknown top-level keys from older store files (for example removed feature collections) are ignored.
  const rawGuideRatings = parsed.guideRatings === undefined ? [] : parsed.guideRatings;
  if (!Array.isArray(rawGuideRatings)) {
    throw new StoreCorruptError("Store file has an invalid guide rating collection.");
  }
  assertRecords(rawGuideRatings, "guide rating", [
    "id",
    "placeSlug",
    "userId",
    "text",
    "createdAt",
    "updatedAt",
  ]);
  for (const rating of rawGuideRatings as Array<Record<string, unknown>>) {
    if (
      typeof rating.rating !== "number" ||
      !Number.isInteger(rating.rating) ||
      rating.rating < 1 ||
      rating.rating > 5 ||
      !Number.isFinite(Date.parse(rating.createdAt as string)) ||
      !Number.isFinite(Date.parse(rating.updatedAt as string))
    ) {
      throw new StoreCorruptError("Store file has an invalid guide rating record.");
    }
  }
  const users = (parsed.users as Array<Record<string, unknown>>).map((user) => {
    const id = user.id as string;
    const home = parseStoredPlace(user.home);
    const work = parseStoredPlace(user.work);
    const radius = user.alertRadiusKm;
    const phone = normalizePhone(user.phone);
    const birthDate = normalizeBirthDate(user.birthDate);
    return {
      ...(user as unknown as StoredUser),
      userCode: normalizeUserCode(user.userCode, id),
      phone: phone ?? undefined,
      birthDate: birthDate ?? undefined,
      home,
      work,
      alertRadiusKm:
        typeof radius === "number" && Number.isFinite(radius) && radius >= 1 && radius <= 25
          ? Math.round(radius)
          : 5,
    } satisfies StoredUser;
  });

  const rawResetTokens = parsed.passwordResetTokens === undefined ? [] : parsed.passwordResetTokens;
  if (!Array.isArray(rawResetTokens)) {
    throw new StoreCorruptError("Store file has an invalid password reset collection.");
  }
  const passwordResetTokens: StoredPasswordResetToken[] = [];
  for (const item of rawResetTokens) {
    if (!isRecord(item)) continue;
    const { id, userId, tokenHash, createdAt, expiresAt, usedAt } = item;
    if (
      typeof id !== "string" ||
      typeof userId !== "string" ||
      typeof tokenHash !== "string" ||
      typeof createdAt !== "string" ||
      typeof expiresAt !== "string" ||
      !Number.isFinite(Date.parse(createdAt)) ||
      !Number.isFinite(Date.parse(expiresAt))
    ) {
      continue;
    }
    passwordResetTokens.push({
      id,
      userId,
      tokenHash,
      createdAt,
      expiresAt,
      usedAt: typeof usedAt === "string" ? usedAt : null,
    });
  }

  return {
    users,
    monitorReports: rawMonitorReports as StoredMonitorReport[],
    scheduledTrips: rawScheduledTrips as StoredScheduledTrip[],
    guideRatings: rawGuideRatings as StoredGuideRating[],
    passwordResetTokens,
  };
}

function parseStoredPlace(raw: unknown): StoredProfilePlace | null {
  if (raw === null || raw === undefined) return null;
  if (!isRecord(raw)) return null;
  const { label, lat, lng } = raw;
  if (typeof label !== "string" || label.trim().length === 0 || label.length > 120) return null;
  if (typeof lat !== "number" || !Number.isFinite(lat) || Math.abs(lat) > 90) return null;
  if (typeof lng !== "number" || !Number.isFinite(lng) || Math.abs(lng) > 180) return null;
  return { label: label.trim(), lat, lng };
}

function storeLocation(): DocumentLocation {
  return {
    filePath: getDataFilePath(),
    blobPathname: process.env.RADAR_STORE_BLOB_PATH?.trim() || "radar/store.json",
  };
}

async function readStoreSnapshot(): Promise<{ data: StoreData; etag: string | null }> {
  const snapshot = await readDocument(storeLocation());
  if (snapshot.text === null) return { data: emptyStore(), etag: snapshot.etag };
  return { data: parseStore(snapshot.text), etag: snapshot.etag };
}

/** Reads the store (file or Blob). A missing document is an empty store; corrupt content throws. */
export async function readStoreData(): Promise<StoreData> {
  return (await readStoreSnapshot()).data;
}

async function writeStoreData(data: StoreData, etag: string | null): Promise<void> {
  await writeDocument(storeLocation(), `${JSON.stringify(data, null, 2)}\n`, etag);
}

interface StoreQueueState {
  tail: Promise<void>;
}

// A single in-process queue on globalThis survives dev HMR so concurrent mutations never interleave.
const globalStore = globalThis as typeof globalThis & {
  __radarStoreQueue?: StoreQueueState;
};

function getQueue(): StoreQueueState {
  if (!globalStore.__radarStoreQueue) {
    globalStore.__radarStoreQueue = { tail: Promise.resolve() };
  }
  return globalStore.__radarStoreQueue;
}

/**
 * Runs `mutate` exclusively: reads the latest document, applies the change and writes it back.
 * On Vercel Blob the write is conditional on the ETag, so a concurrent instance causes a
 * conflict retry instead of silently losing data. A throwing `mutate` writes nothing.
 */
export async function withStoreTransaction<T>(
  mutate: (data: StoreData) => T | Promise<T>,
): Promise<T> {
  const state = getQueue();
  const previous = state.tail.catch(() => undefined);
  let release: () => void = () => undefined;
  state.tail = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  try {
    for (let attempt = 0; attempt < MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
      const { data, etag } = await readStoreSnapshot();
      const result = await mutate(data);
      try {
        await writeStoreData(data, etag);
        return result;
      } catch (error) {
        if (!isBlobConflict(error) || attempt === MAX_TRANSACTION_ATTEMPTS - 1) throw error;
        await wait(retryDelayMs(attempt));
      }
    }
    throw new Error("Store transaction attempts exhausted.");
  } finally {
    release();
  }
}
