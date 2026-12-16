import { parseScheduledTrip, sortTripsByDeparture } from "@/lib/scheduled/reminders";
import type { ScheduledTrip, ScheduledTripView } from "@/types/scheduled";

export const SCHEDULED_STORAGE_KEY = "rutekita.scheduled.v1";
export const NOTIFIED_STORAGE_KEY = "rutekita.scheduled.notified.v1";
const CHANGE_EVENT = "rutekita:scheduled-changed";
const MAX_LOCAL_TRIPS = 200;
const MAX_NOTIFIED_IDS = 500;

export interface NewLocalTripInput {
  originName: string;
  destinationName: string;
  originId?: string | null;
  destinationId?: string | null;
  routeId: string;
  routeTitle: string;
  departureAt: string;
  reminderLeadMin: number;
  note?: string;
}

export type LocalTripPatch = Partial<Pick<ScheduledTrip, "status" | "notifiedAt" | "note">>;

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function emitChange(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function readJson(key: string): unknown {
  if (!isBrowser()) return null;
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): boolean {
  if (!isBrowser()) return false;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** Every record is re-validated on read; unreadable or malformed entries are dropped. */
export function readLocalTrips(): ScheduledTrip[] {
  const raw = readJson(SCHEDULED_STORAGE_KEY);
  if (!Array.isArray(raw)) return [];
  const trips: ScheduledTrip[] = [];
  for (const item of raw) {
    const trip = parseScheduledTrip(item);
    if (trip) trips.push(trip);
  }
  return trips.slice(0, MAX_LOCAL_TRIPS);
}

export function writeLocalTrips(trips: readonly ScheduledTrip[]): boolean {
  const ok = writeJson(SCHEDULED_STORAGE_KEY, trips.slice(0, MAX_LOCAL_TRIPS));
  if (ok) emitChange();
  return ok;
}

export function addLocalTrip(input: NewLocalTripInput, now: Date = new Date()): ScheduledTrip | null {
  const trip = parseScheduledTrip({
    id: newId(),
    userId: "",
    originId: input.originId ?? null,
    originName: input.originName,
    destinationId: input.destinationId ?? null,
    destinationName: input.destinationName,
    routeId: input.routeId,
    routeTitle: input.routeTitle,
    departureAt: input.departureAt,
    reminderLeadMin: input.reminderLeadMin,
    note: input.note ?? "",
    status: "upcoming",
    createdAt: now.toISOString(),
    notifiedAt: null,
  });
  if (!trip) return null;
  if (!writeLocalTrips([...readLocalTrips(), trip])) return null;
  return trip;
}

export function updateLocalTrip(id: string, patch: LocalTripPatch): ScheduledTrip | null {
  const trips = readLocalTrips();
  const index = trips.findIndex((trip) => trip.id === id);
  if (index === -1) return null;
  const updated = parseScheduledTrip({ ...trips[index], ...patch });
  if (!updated) return null;
  const next = [...trips];
  next[index] = updated;
  return writeLocalTrips(next) ? updated : null;
}

export function removeLocalTrip(id: string): boolean {
  const trips = readLocalTrips();
  const next = trips.filter((trip) => trip.id !== id);
  if (next.length === trips.length) return false;
  return writeLocalTrips(next);
}

/** Local and server trips in one list, deduplicated by id (the server copy wins). */
export function mergeScheduledTrips(
  local: readonly ScheduledTrip[],
  server: readonly ScheduledTrip[],
): ScheduledTripView[] {
  const byId = new Map<string, ScheduledTripView>();
  for (const trip of local) byId.set(trip.id, { ...trip, source: "local" });
  for (const trip of server) byId.set(trip.id, { ...trip, source: "server" });
  return sortTripsByDeparture([...byId.values()]);
}

export function readNotifiedIds(): Set<string> {
  const raw = readJson(NOTIFIED_STORAGE_KEY);
  if (!Array.isArray(raw)) return new Set();
  return new Set(raw.filter((item): item is string => typeof item === "string"));
}

export function markNotified(ids: readonly string[]): void {
  if (ids.length === 0) return;
  const merged = new Set(readNotifiedIds());
  for (const id of ids) merged.add(id);
  const list = [...merged].slice(-MAX_NOTIFIED_IDS);
  if (writeJson(NOTIFIED_STORAGE_KEY, list)) emitChange();
}

/** Lets a component that changed server-side state ask the other views to refresh. */
export function notifyScheduledChanged(): void {
  emitChange();
}

/** Fires on writes from this tab (custom event) and from other tabs (`storage`). */
export function subscribeToScheduledChanges(listener: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === SCHEDULED_STORAGE_KEY || event.key === NOTIFIED_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(CHANGE_EVENT, listener);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CHANGE_EVENT, listener);
  };
}

export type BrowserNotificationState = "unsupported" | "default" | "granted" | "denied";

export function readBrowserNotificationState(): BrowserNotificationState {
  if (typeof window === "undefined" || typeof Notification === "undefined") return "unsupported";
  return Notification.permission;
}

/** Must be called from a user gesture; resolves to the resulting permission state. */
export async function requestBrowserNotificationPermission(): Promise<BrowserNotificationState> {
  if (readBrowserNotificationState() === "unsupported") return "unsupported";
  try {
    const result = await Notification.requestPermission();
    return result ?? readBrowserNotificationState();
  } catch {
    return readBrowserNotificationState();
  }
}

export function showBrowserNotification(title: string, body: string, tag?: string): boolean {
  if (readBrowserNotificationState() !== "granted") return false;
  try {
    new Notification(title, { body, tag });
    return true;
  } catch {
    return false;
  }
}
