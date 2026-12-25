import scheduleSnapshot from "@/lib/transit/schedule-snapshot.json";
import {
  createVehiclePlanner,
  type RawScheduleSnapshot,
  type SoftTransitLine,
  type SoftVehicleSnapshot,
} from "@/lib/softmap/network";

/**
 * Server-only GTFS schedule runtime. Importing this module pulls in the full
 * snapshot (lines, patterns, trips); browser code must use /api/softmap/network.
 */

const snapshot = scheduleSnapshot as unknown as RawScheduleSnapshot;

export const TRANSIT_SCHEDULE_META = {
  generatedAt: snapshot.generatedAt,
  note: snapshot.note,
  sources: snapshot.sources,
};

const planner = createVehiclePlanner(snapshot);

export const TRANSIT_LINES: readonly SoftTransitLine[] = planner.lines;

export function getVehicleSnapshots(nowMs: number): SoftVehicleSnapshot[] {
  return planner.vehiclesAt(nowMs);
}

export function getVehicleSnapshotById(id: string, nowMs: number): SoftVehicleSnapshot | null {
  return getVehicleSnapshots(nowMs).find((vehicle) => vehicle.id === id) ?? null;
}
