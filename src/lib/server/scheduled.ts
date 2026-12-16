import { randomUUID } from "node:crypto";
import { apiError } from "@/lib/server/http";
import {
  readStoreData,
  withStoreTransaction,
  type StoredScheduledTrip,
} from "@/lib/server/store";
import {
  REMINDER_LEAD_MAX,
  REMINDER_LEAD_MIN,
  SCHEDULED_NOTE_MAX,
  SCHEDULED_TEXT_MAX,
  isScheduledTripStatus,
  sortTripsByDeparture,
  toIsoInstant,
} from "@/lib/scheduled/reminders";
import type { ScheduledTrip } from "@/types/scheduled";

const NOT_FOUND_MESSAGE = "Jadwal perjalanan tidak ditemukan.";
const FORBIDDEN_MESSAGE = "Jadwal ini bukan milikmu.";

function invalid(field: string, message: string) {
  return apiError(400, "VALIDATION_ERROR", message, field);
}

function requiredText(raw: unknown, field: string, label: string): string {
  if (typeof raw !== "string") throw invalid(field, `${label} wajib diisi.`);
  const value = raw.trim();
  if (value.length === 0) throw invalid(field, `${label} wajib diisi.`);
  if (value.length > SCHEDULED_TEXT_MAX) {
    throw invalid(field, `${label} maksimal ${SCHEDULED_TEXT_MAX} karakter.`);
  }
  return value;
}

function optionalId(raw: unknown, field: string, label: string): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") throw invalid(field, `${label} harus berupa teks.`);
  const value = raw.trim();
  if (value.length === 0) return null;
  if (value.length > SCHEDULED_TEXT_MAX) {
    throw invalid(field, `${label} maksimal ${SCHEDULED_TEXT_MAX} karakter.`);
  }
  return value;
}

export interface CreateScheduledTripInput {
  originId: string | null;
  originName: string;
  destinationId: string | null;
  destinationName: string;
  routeId: string;
  routeTitle: string;
  departureAt: string;
  reminderLeadMin: number;
  note: string;
}

/**
 * Validates a create body. Departures may be in the past so imported or tested trips are accepted;
 * only the format and the calendar date are enforced.
 */
export function parseCreateScheduledTripInput(body: Record<string, unknown>): CreateScheduledTripInput {
  const originName = requiredText(body.originName, "originName", "Lokasi asal");
  const destinationName = requiredText(body.destinationName, "destinationName", "Lokasi tujuan");
  const originId = optionalId(body.originId, "originId", "Lokasi asal");
  const destinationId = optionalId(body.destinationId, "destinationId", "Lokasi tujuan");
  const routeId = requiredText(body.routeId, "routeId", "Rute");
  const routeTitle = requiredText(body.routeTitle, "routeTitle", "Nama rute");

  const departureAt = toIsoInstant(body.departureAt);
  if (!departureAt) {
    throw invalid(
      "departureAt",
      "Waktu keberangkatan tidak valid. Gunakan ISO 8601 atau YYYY-MM-DDTHH:mm (WIB).",
    );
  }

  const lead = body.reminderLeadMin;
  if (
    typeof lead !== "number" ||
    !Number.isInteger(lead) ||
    lead < REMINDER_LEAD_MIN ||
    lead > REMINDER_LEAD_MAX
  ) {
    throw invalid(
      "reminderLeadMin",
      `Pengingat harus bilangan bulat ${REMINDER_LEAD_MIN}–${REMINDER_LEAD_MAX} menit.`,
    );
  }

  let note = "";
  if (body.note !== undefined && body.note !== null) {
    if (typeof body.note !== "string") throw invalid("note", "Catatan harus berupa teks.");
    note = body.note.trim();
    if (note.length > SCHEDULED_NOTE_MAX) {
      throw invalid("note", `Catatan maksimal ${SCHEDULED_NOTE_MAX} karakter.`);
    }
  }

  return {
    originId,
    originName,
    destinationId,
    destinationName,
    routeId,
    routeTitle,
    departureAt,
    reminderLeadMin: lead,
    note,
  };
}

export interface UpdateScheduledTripInput {
  status?: ScheduledTrip["status"];
  notifiedAt?: string | null;
}

export function parseUpdateScheduledTripInput(body: Record<string, unknown>): UpdateScheduledTripInput {
  const input: UpdateScheduledTripInput = {};

  if (body.status !== undefined) {
    if (!isScheduledTripStatus(body.status)) {
      throw invalid("status", "Status harus 'upcoming', 'done', atau 'cancelled'.");
    }
    input.status = body.status;
  }

  if (body.notifiedAt !== undefined) {
    if (body.notifiedAt === null) {
      input.notifiedAt = null;
    } else {
      const notifiedAt = toIsoInstant(body.notifiedAt);
      if (!notifiedAt) throw invalid("notifiedAt", "notifiedAt harus berupa waktu ISO 8601 yang valid.");
      input.notifiedAt = notifiedAt;
    }
  }

  if (input.status === undefined && input.notifiedAt === undefined) {
    throw apiError(400, "INVALID_REQUEST", "Tidak ada perubahan yang dikirim.", "request");
  }

  return input;
}

function toPublicTrip(trip: StoredScheduledTrip): ScheduledTrip {
  return {
    id: trip.id,
    userId: trip.userId,
    originId: trip.originId ?? null,
    originName: trip.originName,
    destinationId: trip.destinationId ?? null,
    destinationName: trip.destinationName,
    routeId: trip.routeId,
    routeTitle: trip.routeTitle,
    departureAt: trip.departureAt,
    reminderLeadMin: trip.reminderLeadMin,
    note: trip.note ?? "",
    status: trip.status,
    createdAt: trip.createdAt,
    notifiedAt: trip.notifiedAt ?? null,
  };
}

export async function listScheduledTrips(userId: string): Promise<ScheduledTrip[]> {
  const data = await readStoreData();
  const mine = data.scheduledTrips.filter((trip) => trip.userId === userId);
  return sortTripsByDeparture(mine).map(toPublicTrip);
}

export async function createScheduledTrip(
  userId: string,
  body: Record<string, unknown>,
  now: Date = new Date(),
): Promise<ScheduledTrip> {
  const input = parseCreateScheduledTripInput(body);
  return withStoreTransaction((data) => {
    const owner = data.users.find((user) => user.id === userId);
    if (!owner) throw apiError(401, "UNAUTHENTICATED", "Sesi tidak valid. Silakan masuk kembali.");
    const trip: StoredScheduledTrip = {
      id: randomUUID(),
      userId,
      originId: input.originId,
      originName: input.originName,
      destinationId: input.destinationId,
      destinationName: input.destinationName,
      routeId: input.routeId,
      routeTitle: input.routeTitle,
      departureAt: input.departureAt,
      reminderLeadMin: input.reminderLeadMin,
      note: input.note,
      status: "upcoming",
      createdAt: now.toISOString(),
      notifiedAt: null,
    };
    data.scheduledTrips.push(trip);
    return toPublicTrip(trip);
  });
}

export async function updateScheduledTrip(
  userId: string,
  tripId: string,
  body: Record<string, unknown>,
): Promise<ScheduledTrip> {
  const input = parseUpdateScheduledTripInput(body);
  return withStoreTransaction((data) => {
    const trip = data.scheduledTrips.find((candidate) => candidate.id === tripId);
    if (!trip) throw apiError(404, "TRIP_NOT_FOUND", NOT_FOUND_MESSAGE);
    if (trip.userId !== userId) throw apiError(403, "FORBIDDEN", FORBIDDEN_MESSAGE);
    if (input.status !== undefined) trip.status = input.status;
    if (input.notifiedAt !== undefined) trip.notifiedAt = input.notifiedAt;
    return toPublicTrip(trip);
  });
}

export async function deleteScheduledTrip(userId: string, tripId: string): Promise<void> {
  await withStoreTransaction((data) => {
    const index = data.scheduledTrips.findIndex((candidate) => candidate.id === tripId);
    if (index === -1) throw apiError(404, "TRIP_NOT_FOUND", NOT_FOUND_MESSAGE);
    if (data.scheduledTrips[index].userId !== userId) {
      throw apiError(403, "FORBIDDEN", FORBIDDEN_MESSAGE);
    }
    data.scheduledTrips.splice(index, 1);
  });
}
