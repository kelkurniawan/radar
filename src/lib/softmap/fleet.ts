import {
  getFleetStates,
  type FleetLineState,
  type RawScheduleSnapshot,
} from "./network";

let fleetSnapshot: RawScheduleSnapshot | null = null;

/**
 * Loads the full GTFS schedule snapshot in its own bundle chunk so the initial
 * map never pays for all 251 lines. Cached for the tab's lifetime.
 */
export async function loadFleetSnapshot(): Promise<RawScheduleSnapshot> {
  if (!fleetSnapshot) {
    const module = await import("@/lib/transit/schedule-fleet.json");
    fleetSnapshot = module.default as unknown as RawScheduleSnapshot;
  }
  return fleetSnapshot;
}

export async function computeFleetStates(
  nowMs: number,
  samplePerLine = 3,
): Promise<FleetLineState[]> {
  return getFleetStates(await loadFleetSnapshot(), nowMs, samplePerLine);
}
