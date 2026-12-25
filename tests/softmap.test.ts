import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_SOFT_LAYERS,
  MAX_VEHICLES_PER_LINE,
  SCHEDULE_STATUS_LABEL,
  TRAFFIC_CORRIDORS,
  getTrafficStates,
  trafficLevelAt,
  vehicleVisibleFor,
} from "@/lib/softmap/network";
import {
  TRANSIT_LINES,
  TRANSIT_SCHEDULE_META,
  getVehicleSnapshotById,
  getVehicleSnapshots,
} from "@/lib/softmap/schedule";
import {
  SOFT_TYPE_THEME,
  incidentGlyphSvg,
  softIncidentBadgeHtml,
  softVehicleBadgeHtml,
  vehicleGlyphSvg,
} from "@/components/softmap/icons";

function parseSoftStyle(): {
  version: number;
  sources: Record<string, { url?: string }>;
  layers: Array<{
    id: string;
    type: string;
    source?: string;
    "source-layer"?: string;
    minzoom?: number;
    layout?: Record<string, unknown>;
    paint?: Record<string, unknown>;
  }>;
} {
  const raw = readFileSync(path.join(process.cwd(), "public", "map", "soft-style.json"), "utf-8");
  return JSON.parse(raw);
}

const WEDNESDAY_1500_WIB = Date.UTC(2026, 11, 16, 8, 0);
const SATURDAY_1500_WIB = Date.UTC(2026, 11, 19, 8, 0);

describe("Pass 6 — soft map style", () => {
  it("is a valid portable MapLibre v8 style with unique layers and declared sources", () => {
    const style = parseSoftStyle();
    expect(style.version).toBe(8);
    expect(style.sources.openmaptiles?.url).toBe("https://tiles.openfreemap.org/planet");

    const ids = style.layers.map((layer) => layer.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids[0]).toBe("soft-bg");

    for (const layer of style.layers) {
      if (layer.type === "background") continue;
      expect(layer.source).toBe("openmaptiles");
      expect(layer["source-layer"]).toBeTruthy();
    }

    const extrusion = style.layers.find((layer) => layer.id === "soft-building-3d");
    expect(extrusion?.type).toBe("fill-extrusion");
    expect(extrusion?.minzoom).toBe(14);
    expect(ids).toContain("soft-water");
    expect(ids).toContain("soft-road-motorway");
    expect(ids).toContain("soft-rail");
  });

  it("labels regular roads from transportation_name above the road lines", () => {
    const style = parseSoftStyle();
    const ids = style.layers.map((layer) => layer.id);
    const labels = style.layers.filter((layer) => layer["source-layer"] === "transportation_name");
    expect(labels.map((layer) => layer.id)).toEqual([
      "soft-road-name-major",
      "soft-road-name-secondary",
      "soft-road-name-minor",
    ]);

    for (const label of labels) {
      expect(label.type).toBe("symbol");
      expect(label.layout?.["symbol-placement"]).toBe("line");
      expect(JSON.stringify(label.layout?.["text-field"])).toContain("name:latin");
      expect(JSON.stringify(label.layout?.["text-field"])).toContain("ref");
    }

    const minzoomById = new Map(labels.map((layer) => [layer.id, layer.minzoom]));
    expect(minzoomById.get("soft-road-name-major")).toBe(12);
    expect(minzoomById.get("soft-road-name-secondary")).toBe(13);
    expect(minzoomById.get("soft-road-name-minor")).toBe(14);

    // Road lines stay below the labels so overlay layers inserted before the first
    // symbol layer sit above the roads and below every label.
    const firstSymbol = ids.indexOf(style.layers.find((layer) => layer.type === "symbol")?.id ?? "");
    expect(firstSymbol).toBeGreaterThan(ids.indexOf("soft-road-motorway"));
    expect(firstSymbol).toBeGreaterThan(ids.indexOf("soft-road-minor"));
    expect(ids.indexOf("soft-road-minor-casing")).toBeLessThan(ids.indexOf("soft-road-minor"));
  });
});

describe("Pass 7 — GTFS schedule transit network", () => {
  it("ships public-transport-only lines with geometry, stations, and honest schedule metadata", () => {
    expect(TRANSIT_SCHEDULE_META.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(TRANSIT_SCHEDULE_META.note.toLowerCase()).toContain("bukan gps");
    expect(TRANSIT_SCHEDULE_META.sources.map((source) => source.id)).toEqual([
      "open-krl",
      "transjakarta-gtfs",
      "modahub-gtfs",
    ]);
    expect(TRANSIT_SCHEDULE_META.sources.find((source) => source.id === "open-krl")?.license).toBe("CC-BY-4.0");

    const ids = new Set<string>();
    const modes = new Set<string>();
    const networks = new Set<string>();
    for (const line of TRANSIT_LINES) {
      expect(ids.has(line.id)).toBe(false);
      ids.add(line.id);
      modes.add(line.mode);
      networks.add(line.network);
      expect(["krl", "mrt", "lrt", "bus"]).toContain(line.kind);
      expect(line.group).toBe(line.mode === "bus" ? "bus" : "rail");
      expect(line.path.length).toBeGreaterThanOrEqual(2);
      expect(line.stations.length).toBeGreaterThanOrEqual(2);
      expect(line.color).toMatch(/^#[0-9a-f]{6}$/i);
      expect(line.tint).toMatch(/^#[0-9a-f]{6}$/i);
      expect(line.ink).toMatch(/^#[0-9a-f]{6}$/i);
      for (const point of line.path) {
        // Covers Jabodetabek plus the KRL Merak branch to Cilegon.
        expect(point.lat).toBeGreaterThan(-6.75);
        expect(point.lat).toBeLessThan(-5.85);
        expect(point.lng).toBeGreaterThan(105.9);
        expect(point.lng).toBeLessThan(107.25);
      }
      for (const station of line.stations) {
        expect(station.name.length).toBeGreaterThan(1);
        expect(Number.isFinite(station.lat)).toBe(true);
        expect(Number.isFinite(station.lng)).toBe(true);
      }
    }

    expect(modes).toEqual(new Set(["krl", "mrt", "lrt", "bus"]));
    for (const network of [
      "KRL",
      "MRT",
      "LRT",
      "TransJakarta",
      "Transjabodetabek",
      "JakLingko",
      "Royaltrans",
      "Bus Integrasi",
    ]) {
      expect(networks.has(network)).toBe(true);
    }
    expect(ids.has("krl-bogor")).toBe(true);
    expect(ids.has("mrt-jakarta")).toBe(true);
    expect(ids.has("lrt-jabodebek-bekasi")).toBe(true);
    expect(ids.has("lrt-jabodebek-cibubur")).toBe(true);
    expect(ids.has("tj-1")).toBe(true);
    expect(ids.has("tj-t31")).toBe(true);
    expect(ids.has("tj-jak-79")).toBe(true);
    expect(TRAFFIC_CORRIDORS.length).toBeGreaterThanOrEqual(6);
  });

  it("derives deterministic, bounded schedule-based vehicles for public transport only", () => {
    const a = getVehicleSnapshots(WEDNESDAY_1500_WIB);
    const b = getVehicleSnapshots(WEDNESDAY_1500_WIB);
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThanOrEqual(10);

    const ids = new Set<string>();
    const perLine = new Map<string, number>();
    const groups = new Set<string>();
    const networks = new Set<string>();
    for (const vehicle of a) {
      expect(ids.has(vehicle.id)).toBe(false);
      ids.add(vehicle.id);
      perLine.set(vehicle.lineId, (perLine.get(vehicle.lineId) ?? 0) + 1);
      groups.add(vehicle.group);
      networks.add(vehicle.network);
      expect(["krl", "mrt", "lrt", "bus"]).toContain(vehicle.kind);
      expect(["rail", "bus"]).toContain(vehicle.group);
      expect(vehicle.source).toBe("schedule");
      expect(vehicle.statusLabel).toBe(SCHEDULE_STATUS_LABEL);
      expect(vehicle.sourceLabel.toLowerCase()).toContain("bukan gps");
      expect(vehicle.percent).toBeGreaterThanOrEqual(0);
      expect(vehicle.percent).toBeLessThanOrEqual(100);
      expect(vehicle.progress).toBeGreaterThanOrEqual(0);
      expect(vehicle.progress).toBeLessThanOrEqual(1);
      expect(Number.isFinite(vehicle.lat)).toBe(true);
      expect(Number.isFinite(vehicle.lng)).toBe(true);
      expect(Number.isFinite(vehicle.bearing)).toBe(true);
      expect(vehicle.label).toContain(vehicle.network);
      expect(vehicle.lineName.length).toBeGreaterThan(3);
      expect(vehicle.directionLabel.length).toBeGreaterThan(3);
      expect(vehicle.speedKmh).toBeGreaterThan(0);
    }
    expect([...perLine.values()].every((count) => count <= MAX_VEHICLES_PER_LINE)).toBe(true);
    expect(groups).toEqual(new Set(["rail", "bus"]));
    expect(networks.has("TransJakarta")).toBe(true);
    expect(networks.has("KRL") || networks.has("MRT") || networks.has("LRT")).toBe(true);

    // No road or ride-hailing vehicles are tracked.
    expect(a.some((vehicle) => vehicle.kind === ("car" as string) || vehicle.kind === ("motorcycle" as string))).toBe(false);
    expect(getVehicleSnapshotById("missing-vehicle", WEDNESDAY_1500_WIB)).toBeNull();
    const sample = a[0];
    expect(getVehicleSnapshotById(sample.id, WEDNESDAY_1500_WIB)).toEqual(sample);
  });

  it("moves active vehicles forward through their scheduled trip with next stop and ETA", () => {
    const initial = getVehicleSnapshots(WEDNESDAY_1500_WIB);
    const moving = initial.find((vehicle) => vehicle.progress > 0.05 && vehicle.progress < 0.85 && vehicle.nextStop);
    expect(moving).toBeTruthy();
    if (!moving) return;

    expect(moving.nextStop).toBeTruthy();
    expect(moving.etaMinutes).not.toBeNull();
    expect(moving.etaMinutes ?? 0).toBeGreaterThanOrEqual(0);

    const later = getVehicleSnapshotById(moving.id, WEDNESDAY_1500_WIB + 30_000);
    expect(later).toBeTruthy();
    if (!later) return;
    expect(later.progress).toBeGreaterThan(moving.progress);
    expect(later.etaMinutes ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(
      moving.etaMinutes ?? Number.POSITIVE_INFINITY,
    );

    // A full week later the same weekday/time yields the same deterministic snapshots.
    const nextWeek = getVehicleSnapshots(WEDNESDAY_1500_WIB + 7 * 86400_000);
    expect(nextWeek.map((vehicle) => vehicle.id)).toEqual(initial.map((vehicle) => vehicle.id));
  });

  it("respects service calendars: KRL is weekday-only while buses run on weekends", () => {
    const tuesday = getVehicleSnapshots(Date.UTC(2026, 11, 15, 8, 0));
    const saturday = getVehicleSnapshots(SATURDAY_1500_WIB);
    expect(tuesday.some((vehicle) => vehicle.network === "KRL")).toBe(true);
    expect(saturday.some((vehicle) => vehicle.network === "KRL")).toBe(false);
    expect(saturday.some((vehicle) => vehicle.group === "bus")).toBe(true);
    expect(saturday.some((vehicle) => vehicle.group === "rail")).toBe(true);
    expect(saturday.length).toBeLessThanOrEqual(TRANSIT_LINES.length * MAX_VEHICLES_PER_LINE);
  });

  it("filters vehicles by rail/bus/vehicle layer visibility", () => {
    const snapshots = getVehicleSnapshots(WEDNESDAY_1500_WIB);
    const bus = snapshots.find((vehicle) => vehicle.group === "bus");
    const rail = snapshots.find((vehicle) => vehicle.group === "rail");
    expect(bus && rail).toBeTruthy();
    if (!bus || !rail) return;

    expect(vehicleVisibleFor(bus, DEFAULT_SOFT_LAYERS)).toBe(true);
    expect(vehicleVisibleFor(bus, { ...DEFAULT_SOFT_LAYERS, bus: false })).toBe(false);
    expect(vehicleVisibleFor(bus, { ...DEFAULT_SOFT_LAYERS, rail: false })).toBe(true);
    expect(vehicleVisibleFor(rail, { ...DEFAULT_SOFT_LAYERS, rail: false })).toBe(false);
    expect(vehicleVisibleFor(rail, { ...DEFAULT_SOFT_LAYERS, bus: false })).toBe(true);
    expect(vehicleVisibleFor(rail, { ...DEFAULT_SOFT_LAYERS, vehicles: false })).toBe(false);
    expect(getVehicleSnapshots(WEDNESDAY_1500_WIB).filter((vehicle) => vehicleVisibleFor(vehicle, { ...DEFAULT_SOFT_LAYERS, vehicles: false }))).toHaveLength(0);
  });

  it("derives deterministic estimated traffic levels from Jakarta time (weekday peak vs off-peak)", () => {
    const sudirman = TRAFFIC_CORRIDORS.find((corridor) => corridor.id === "road-sudirman-thamrin");
    expect(sudirman).toBeTruthy();
    if (!sudirman) return;

    const wednesdayPeak = Date.UTC(2026, 11, 16, 0, 30); // Wed 07:30 WIB
    const wednesdayMidday = Date.UTC(2026, 11, 16, 6, 0); // Wed 13:00 WIB
    const wednesdayNight = Date.UTC(2026, 11, 16, 16, 30); // Wed 23:30 WIB

    expect(trafficLevelAt(sudirman, wednesdayPeak)).toBe("high");
    expect(trafficLevelAt(sudirman, wednesdayMidday)).toBe("medium");
    expect(trafficLevelAt(sudirman, wednesdayNight)).toBe("low");

    const peakStates = getTrafficStates(wednesdayPeak);
    expect(peakStates.some((state) => state.level === "high")).toBe(true);
    expect(peakStates.find((state) => state.id === sudirman.id)?.label).toBe("Sangat padat");
    const nightStates = getTrafficStates(wednesdayNight);
    expect(nightStates.every((state) => state.level === "low")).toBe(true);
    expect(nightStates.every((state) => state.label === "Lancar")).toBe(true);
  });
});

describe("Pass 6 — soft icons and alert signs", () => {
  it("provides a distinct soft glyph and themed badge for every vehicle kind and incident type", () => {
    const kinds = ["krl", "mrt", "lrt", "bus", "car", "motorcycle"] as const;
    const vehicleGlyphs = new Set(kinds.map((kind) => vehicleGlyphSvg(kind)));
    expect(vehicleGlyphs.size).toBe(kinds.length);
    for (const kind of kinds) {
      const html = softVehicleBadgeHtml(kind, "#3E8E78", "#DDF1EA");
      expect(html).toContain("rk-soft-badge");
      expect(html).toContain("rk-soft-glyph");
      expect(html).toContain("--rk-soft-bg:#DDF1EA");
    }

    const types = Object.keys(SOFT_TYPE_THEME) as Array<keyof typeof SOFT_TYPE_THEME>;
    expect(types.length).toBe(6);
    const incidentGlyphs = new Set(types.map((type) => incidentGlyphSvg(type)));
    expect(incidentGlyphs.size).toBe(types.length);
    const sign = softIncidentBadgeHtml("kecelakaan", "high");
    expect(sign).toContain("rk-soft-sev-pip");
    expect(sign).toContain("--rk-soft-ring:#E8663F");
    expect(sign).toContain(SOFT_TYPE_THEME.kecelakaan.ink);
  });
});
