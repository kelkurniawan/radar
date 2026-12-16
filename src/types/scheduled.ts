export type ScheduledTripStatus = "upcoming" | "done" | "cancelled";

/**
 * One planned departure. The same shape is used by the file store, the API payloads and the
 * browser-local copy, so a trip can move between them without conversion.
 */
export interface ScheduledTrip {
  id: string;
  /** Owner id; empty for trips that only live in this browser. */
  userId: string;
  originId: string | null;
  originName: string;
  destinationId: string | null;
  destinationName: string;
  routeId: string;
  routeTitle: string;
  /** ISO 8601 instant (UTC). */
  departureAt: string;
  reminderLeadMin: number;
  note: string;
  status: ScheduledTripStatus;
  createdAt: string;
  notifiedAt: string | null;
}

export type ScheduledTripSource = "local" | "server";

/** A trip plus where it came from, so the UI knows whether to call the API or local storage. */
export type ScheduledTripView = ScheduledTrip & { source: ScheduledTripSource };

export interface ScheduledTripsResponse {
  trips: ScheduledTrip[];
}

export interface ScheduledTripResponse {
  trip: ScheduledTrip;
}
