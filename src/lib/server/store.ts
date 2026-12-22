import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { ScheduledTrip } from "@/types/scheduled";

export interface StoredUser {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  homeArea: string;
  home?: StoredProfilePlace | null;
  work?: StoredProfilePlace | null;
  alertRadiusKm?: number;
  createdAt: string;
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
  return { users: [], monitorReports: [], scheduledTrips: [], guideRatings: [] };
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
    const home = parseStoredPlace(user.home);
    const work = parseStoredPlace(user.work);
    const radius = user.alertRadiusKm;
    return {
      ...(user as unknown as StoredUser),
      home,
      work,
      alertRadiusKm:
        typeof radius === "number" && Number.isFinite(radius) && radius >= 1 && radius <= 25
          ? Math.round(radius)
          : 5,
    } satisfies StoredUser;
  });
  return {
    users,
    monitorReports: rawMonitorReports as StoredMonitorReport[],
    scheduledTrips: rawScheduledTrips as StoredScheduledTrip[],
    guideRatings: rawGuideRatings as StoredGuideRating[],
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

/** Reads the store from disk. A missing file is an empty store; a corrupt file throws. */
export async function readStoreData(): Promise<StoreData> {
  const file = getDataFilePath();
  let raw: string;
  try {
    raw = await fs.readFile(/* turbopackIgnore: true */ file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptyStore();
    throw error;
  }
  return parseStore(raw);
}

async function writeStoreData(data: StoreData): Promise<void> {
  const file = getDataFilePath();
  const dir = path.dirname(file);
  await fs.mkdir(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(file)}.${process.pid}.${randomUUID()}.tmp`);
  try {
    await fs.writeFile(tmp, `${JSON.stringify(data, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
    await fs.rename(tmp, file);
  } catch (error) {
    await fs.unlink(tmp).catch(() => undefined);
    throw error;
  }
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
 * Runs `mutate` exclusively: reads the latest file, applies the change and atomically writes it back.
 * If `mutate` throws, nothing is written (failed validations never leave partial state behind).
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
    const data = await readStoreData();
    const result = await mutate(data);
    await writeStoreData(data);
    return result;
  } finally {
    release();
  }
}
