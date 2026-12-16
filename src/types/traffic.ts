/** Waze for Cities traffic jam lines, drawn on our own map. */

export type WazeTrafficStatus = "not-configured" | "active" | "error";

export interface WazeJam {
  id: string;
  /** Waze jam level, 0–5 (higher = worse). */
  level: number;
  street: string | null;
  city: string | null;
  delaySec: number | null;
  speedKmh: number | null;
  /** Polyline as [lng, lat] pairs. */
  line: [number, number][];
}

export interface WazeTrafficResponse {
  status: WazeTrafficStatus;
  configured: boolean;
  /** ISO timestamp of the last successful fetch, or null when never fetched. */
  fetchedAt: string | null;
  message: string;
  jams: WazeJam[];
}
