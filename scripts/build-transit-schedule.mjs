#!/usr/bin/env node
/**
 * Builds src/lib/transit/schedule-snapshot.json from public GTFS Schedule feeds.
 *
 * Sources:
 *  - Open-KRL GTFS (CC-BY-4.0, weekday snapshots): KRL Commuter Line
 *  - TransJakarta GTFS: BRT, Transjabodetabek, Mikrotrans/JakLingko, Royaltrans, Angkutan Umum Integrasi
 *  - ModaHub (PetakPeta) GTFS (unofficial community feed): MRT Jakarta, LRT Jakarta, LRT Jabodebek
 *
 * Usage:
 *   node scripts/build-transit-schedule.mjs --dir /path/to/extracted-feeds
 *   node scripts/build-transit-schedule.mjs            # downloads and caches feeds in .cache/transit-gtfs
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUTPUT = path.join(ROOT, "src", "lib", "transit", "schedule-snapshot.json");
const FLEET_OUTPUT = path.join(ROOT, "src", "lib", "transit", "schedule-fleet.json");
const FEATURED_BUS_ROUTES = new Set([
  "1", "2", "3", "5", "6", "7", "9", "12", "13",
  "T31", "B25", "B41", "P11", "S61", "D11",
  "JAK.79", "JAK.102", "JAK.10", "JAK.107",
  "6P", "1T", "1B",
]);
const CACHE = path.join(ROOT, ".cache", "transit-gtfs");

const FEEDS = {
  krl: {
    url: "https://github.com/open-krl/pipeline/releases/latest/download/krl_gtfs_v1.zip",
    userAgent: "RADAR/1.0 (+https://github.com/open-krl)",
  },
  tj: {
    url: "https://gtfs.transjakarta.co.id/files/file_gtfs.zip",
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
  },
  mrt: {
    url: "https://modahub.petakpeta.com/gtfs/mrt-jakarta.zip",
    userAgent: "RADAR/1.0",
  },
  lrt: {
    url: "https://modahub.petakpeta.com/gtfs/lrt-jakarta.zip",
    userAgent: "RADAR/1.0",
  },
  lrtjb: {
    url: "https://modahub.petakpeta.com/gtfs/lrt-jabodebek.zip",
    userAgent: "RADAR/1.0",
  },
};

const args = process.argv.slice(2);
const dirFlag = args.indexOf("--dir");
const explicitRoot = dirFlag >= 0 ? path.resolve(args[dirFlag + 1] ?? ".") : null;
const refresh = args.includes("--refresh");

/* -------------------------------------------------------------------------- */
/*  CSV + GTFS helpers                                                        */
/* -------------------------------------------------------------------------- */

function parseCsv(text) {
  const clean = text.replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch !== "\r") {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  const headers = (rows.shift() ?? []).map((header) => header.trim());
  const objects = [];
  for (const raw of rows) {
    if (raw.length === 1 && raw[0].trim() === "") continue;
    const entry = {};
    headers.forEach((header, index) => {
      entry[header] = (raw[index] ?? "").trim();
    });
    objects.push(entry);
  }
  return objects;
}

function readFeed(feedRoot, feedId) {
  const dir = explicitRoot ? path.join(explicitRoot, feedId) : path.join(CACHE, feedId);
  if (!explicitRoot) ensureFeed(feedId, dir);
  const read = (name) => {
    const file = path.join(dir, name);
    if (!existsSync(file)) return [];
    return parseCsv(readFileSync(file, "utf8"));
  };
  return {
    id: feedId,
    routes: read("routes.txt"),
    trips: read("trips.txt"),
    stops: read("stops.txt"),
    stopTimes: read("stop_times.txt"),
    shapes: read("shapes.txt"),
    calendar: read("calendar.txt"),
    frequencies: read("frequencies.txt"),
  };
}

function ensureFeed(feedId, dir) {
  mkdirSync(CACHE, { recursive: true });
  const zipPath = path.join(CACHE, `${feedId}.zip`);
  if (refresh || !existsSync(zipPath)) {
    console.log(`[transit] downloading ${feedId} GTFS…`);
    execFileSync(
      "curl",
      [
        "-fsSL",
        "--max-time",
        "90",
        "-A",
        FEEDS[feedId].userAgent,
        "-o",
        zipPath,
        FEEDS[feedId].url,
      ],
      { stdio: "inherit" },
    );
  }
  if (!existsSync(path.join(dir, "routes.txt"))) {
    mkdirSync(dir, { recursive: true });
    execFileSync("unzip", ["-o", "-q", zipPath, "-d", dir], { stdio: "inherit" });
  }
}

function toSeconds(value) {
  if (!value) return NaN;
  const match = /^(\d{1,3}):(\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) return NaN;
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

const DAY_COLUMNS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

function todayWibStamp() {
  const wib = new Date(Date.now() + 7 * 3600 * 1000);
  const year = wib.getUTCFullYear();
  const month = String(wib.getUTCMonth() + 1).padStart(2, "0");
  const day = String(wib.getUTCDate()).padStart(2, "0");
  return `${year}${month}${day}`;
}

function buildServiceMasks(calendar) {
  const today = todayWibStamp();
  const masks = new Map();
  for (const row of calendar) {
    if (row.start_date && today < row.start_date) continue;
    if (row.end_date && today > row.end_date) continue;
    let mask = 0;
    DAY_COLUMNS.forEach((column, index) => {
      if (row[column] === "1") mask |= 1 << index;
    });
    if (mask > 0) masks.set(row.service_id, mask);
  }
  return masks;
}

/* -------------------------------------------------------------------------- */
/*  Geometry helpers                                                          */
/* -------------------------------------------------------------------------- */

const round5 = (value) => Math.round(value * 1e5) / 1e5;
const round4 = (value) => Math.round(value * 1e4) / 1e4;

function haversineKm(a, b) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLng = toRad(b[1] - a[1]);
  const lat1 = toRad(a[0]);
  const lat2 = toRad(b[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function cumulativeKm(points) {
  const cumulative = [0];
  for (let i = 1; i < points.length; i += 1) {
    cumulative.push(cumulative[i - 1] + haversineKm(points[i - 1], points[i]));
  }
  return cumulative;
}

function subsample(points, maxPoints) {
  if (points.length <= maxPoints) return points;
  const out = [];
  for (let i = 0; i < maxPoints; i += 1) {
    const index = Math.round((i * (points.length - 1)) / (maxPoints - 1));
    if (out.length === 0 || index !== Math.round(((i - 1) * (points.length - 1)) / (maxPoints - 1))) {
      out.push(points[index]);
    }
  }
  return out;
}

function simplifyRdp(points, tolerance, depth = 0) {
  if (points.length <= 2) return points;
  // Quick reject: keep RDP linear so 1100-point shapes do not explode memory.
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [first, last] = stack.pop();
    let maxDistance = 0;
    let index = -1;
    const a = points[first];
    const b = points[last];
    const abLat = b[0] - a[0];
    const abLng = b[1] - a[1];
    const abLenSq = abLat * abLat + abLng * abLng;
    for (let i = first + 1; i < last; i += 1) {
      const p = points[i];
      let t = 0;
      if (abLenSq > 0) {
        t = ((p[0] - a[0]) * abLat + (p[1] - a[1]) * abLng) / abLenSq;
        t = Math.max(0, Math.min(1, t));
      }
      const projLat = a[0] + abLat * t;
      const projLng = a[1] + abLng * t;
      const dLat = p[0] - projLat;
      const dLng = (p[1] - projLng) * 0.995;
      const dist = Math.hypot(dLat, dLng);
      if (dist > maxDistance) {
        maxDistance = dist;
        index = i;
      }
    }
    if (index >= 0 && maxDistance > tolerance) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  const out = [];
  for (let i = 0; i < points.length; i += 1) {
    if (keep[i]) out.push(points[i]);
  }
  return out;
}

function simplifyShape(points, maxPoints, tolerance) {
  if (points.length <= maxPoints) return points;
  let simplified = simplifyRdp(points, tolerance);
  let step = tolerance;
  while (simplified.length > maxPoints && step < 0.02) {
    step *= 1.8;
    simplified = simplifyRdp(points, step);
  }
  return subsample(simplified, maxPoints);
}

/** Projects each stop onto the route polyline in order and returns path fractions. */
function projectStopsOntoPath(path, stopPoints) {
  if (path.length < 2) return stopPoints.map(() => 0);
  const cumulative = cumulativeKm(path);
  const total = cumulative[cumulative.length - 1];
  if (!(total > 0)) return stopPoints.map(() => 0);
  const fractions = [];
  let minSegment = 0;
  let previousFraction = 0;
  for (const stop of stopPoints) {
    let bestDistSq = Number.POSITIVE_INFINITY;
    let bestFraction = previousFraction;
    let bestSegment = minSegment;
    for (let i = minSegment; i < path.length - 1; i += 1) {
      const a = path[i];
      const b = path[i + 1];
      const abLat = b[0] - a[0];
      const abLng = (b[1] - a[1]) * 0.995;
      const aLat = stop[0] - a[0];
      const aLng = (stop[1] - a[1]) * 0.995;
      const lenSq = abLat * abLat + abLng * abLng;
      const t = lenSq > 0 ? Math.max(0, Math.min(1, (aLat * abLat + aLng * abLng) / lenSq)) : 0;
      const dLat = aLat - abLat * t;
      const dLng = aLng - abLng * t;
      const distSq = dLat * dLat + dLng * dLng;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        const segmentKm = cumulative[i + 1] - cumulative[i];
        bestFraction = (cumulative[i] + segmentKm * t) / total;
        bestSegment = i;
      }
    }
    const fraction = Math.max(previousFraction, Math.min(1, bestFraction));
    fractions.push(fraction);
    previousFraction = fraction;
    minSegment = bestSegment;
  }
  return fractions;
}

function stopsPathGeometry(stopPoints) {
  const cumulative = cumulativeKm(stopPoints);
  const total = cumulative[cumulative.length - 1] || 1;
  return {
    path: stopPoints,
    fractions: cumulative.map((value) => value / total),
  };
}

/* -------------------------------------------------------------------------- */
/*  Colour helpers                                                            */
/* -------------------------------------------------------------------------- */

function hexToRgb(hex) {
  const value = hex.replace("#", "");
  if (value.length !== 6) return null;
  const num = Number.parseInt(value, 16);
  if (Number.isNaN(num)) return null;
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToHex(rgb) {
  return `#${rgb.map((value) => Math.round(Math.max(0, Math.min(255, value))).toString(16).padStart(2, "0")).join("")}`;
}

function mixHex(a, b, weightB) {
  const rgbA = hexToRgb(a) ?? [62, 142, 120];
  const rgbB = hexToRgb(b) ?? [255, 253, 249];
  return rgbToHex(rgbA.map((value, index) => value * (1 - weightB) + rgbB[index] * weightB));
}

function luminance(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0.5;
  const linear = rgb.map((value) => {
    const channel = value / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function softPalette(color, fallback = "#3E8E78") {
  let base = color && hexToRgb(color) ? `#${color.replace("#", "").toLowerCase()}` : fallback;
  if (luminance(base) > 0.58) base = mixHex(base, "#7A5B16", 0.52);
  if (luminance(base) > 0.58) base = mixHex(base, "#3B4A3F", 0.45);
  return {
    color: base,
    tint: mixHex(base, "#FFFDF9", 0.83),
    ink: mixHex(base, "#12211B", 0.55),
  };
}

/* -------------------------------------------------------------------------- */
/*  Route configuration                                                       */
/* -------------------------------------------------------------------------- */

const RAIL_LINES = [
  {
    feed: "krl",
    routeId: "BOGOR",
    id: "krl-bogor",
    shortName: "Bogor",
    name: "Commuter Line Bogor — Jakarta Kota ↔ Bogor",
    network: "KRL",
    mode: "krl",
    palette: { color: "#3E8E78", tint: "#DDF1EA", ink: "#1F5B4D" },
  },
  {
    feed: "krl",
    routeId: "CIKARANG",
    id: "krl-cikarang",
    shortName: "Cikarang",
    name: "Commuter Line Cikarang — Cikarang ↔ Angke",
    network: "KRL",
    mode: "krl",
    palette: { color: "#4F86B8", tint: "#E0EEF9", ink: "#2A557B" },
  },
  {
    feed: "krl",
    routeId: "RANGKASBITUNG",
    id: "krl-rangkasbitung",
    shortName: "Rangkas",
    name: "Commuter Line Rangkasbitung — Tanah Abang ↔ Rangkasbitung",
    network: "KRL",
    mode: "krl",
    palette: { color: "#7E78C2", tint: "#ECEAF8", ink: "#47427E" },
  },
  {
    feed: "krl",
    routeId: "TANGERANG",
    id: "krl-tangerang",
    shortName: "Tangerang",
    name: "Commuter Line Tangerang — Duri ↔ Tangerang",
    network: "KRL",
    mode: "krl",
    palette: { color: "#C77886", tint: "#F9E6E9", ink: "#7C3E49" },
  },
  {
    feed: "krl",
    routeId: "MERAK",
    id: "krl-merak",
    shortName: "Merak",
    name: "Commuter Line Merak — Rangkasbitung ↔ Merak",
    network: "KRL",
    mode: "krl",
    palette: { color: "#5C9EB0", tint: "#DEF0F4", ink: "#2F6070" },
  },
  {
    feed: "krl",
    routeId: "TANJUNGPRIUK",
    id: "krl-tanjungpriuk",
    shortName: "T. Priok",
    name: "Commuter Line Tanjung Priok — Jakarta Kota ↔ Tanjung Priok",
    network: "KRL",
    mode: "krl",
    palette: { color: "#B5844C", tint: "#F7EBDD", ink: "#6A4A25" },
  },
  {
    feed: "mrt",
    routeId: "MRT-M1",
    id: "mrt-jakarta",
    shortName: "Jakarta",
    name: "MRT Jakarta — Lebak Bulus ↔ Bundaran HI",
    network: "MRT",
    mode: "mrt",
    palette: { color: "#2E8B7A", tint: "#D9F0EA", ink: "#1E5C50" },
  },
  {
    feed: "lrt",
    routeId: "LRT_JAKARTA",
    id: "lrt-jakarta",
    shortName: "Jakarta",
    name: "LRT Jakarta — Kelapa Gading ↔ Manggarai",
    network: "LRT",
    mode: "lrt",
    palette: { color: "#C8634A", tint: "#FAE5DE", ink: "#7A3626" },
  },
  {
    feed: "lrtjb",
    routeId: "LRT_BLUE",
    id: "lrt-jabodebek-bekasi",
    shortName: "Bekasi",
    name: "LRT Jabodebek Lini Bekasi — Dukuh Atas ↔ Jati Mulya",
    network: "LRT",
    mode: "lrt",
    palette: { color: "#4C74B9", tint: "#E2EBF8", ink: "#2B4673" },
  },
  {
    feed: "lrtjb",
    routeId: "LRT_GREEN",
    id: "lrt-jabodebek-cibubur",
    shortName: "Cibubur",
    name: "LRT Jabodebek Lini Cibubur — Dukuh Atas ↔ Harjamukti",
    network: "LRT",
    mode: "lrt",
    palette: { color: "#5B9A6A", tint: "#E2F1E6", ink: "#2F5A39" },
  },
];

/** Every bus route in the TransJakarta GTFS feed, ordered for the Armada tab. */
const BUS_ROUTE_ORDER = [
  "BRT",
  "Transjabodetabek",
  "Royaltrans",
  "Angkutan Umum Integrasi",
  "Rusun",
  "Mikrotrans",
  "Bus Wisata",
];

const BUS_NETWORKS = {
  BRT: "TransJakarta",
  Rusun: "TransJakarta",
  "Bus Wisata": "TransJakarta",
  Transjabodetabek: "Transjabodetabek",
  Mikrotrans: "JakLingko",
  Royaltrans: "Royaltrans",
  "Angkutan Umum Integrasi": "Bus Integrasi",
};

function naturalRouteCompare(a, b) {
  const split = (value) => value.match(/\d+|\D+/g) ?? [value];
  const left = split(a || "");
  const right = split(b || "");
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    if (left[index] === undefined) return -1;
    if (right[index] === undefined) return 1;
    const leftNumber = /^\d+$/.test(left[index]);
    const rightNumber = /^\d+$/.test(right[index]);
    if (leftNumber && rightNumber) {
      const diff = Number(left[index]) - Number(right[index]);
      if (diff !== 0) return diff;
    } else if (left[index] !== right[index]) {
      return left[index].localeCompare(right[index], "id");
    }
  }
  return 0;
}

const BUS_FALLBACK_COLORS = [
  "#D4643F",
  "#3E8E78",
  "#4F86B8",
  "#B5844C",
  "#8A6DB5",
  "#C77886",
  "#5C9EB0",
  "#7E78C2",
];

/* -------------------------------------------------------------------------- */
/*  Stop name cleanup                                                         */
/* -------------------------------------------------------------------------- */

const RAIL_STOP_OVERRIDES = {
  MRT1: "Lebak Bulus",
  MRT2: "Fatmawati",
  MRT3: "Cipete Raya",
  MRT4: "Haji Nawi",
  MRT5: "Blok A",
  MRT6: "Blok M",
  MRT7: "ASEAN",
  MRT8: "Senayan",
  MRT9: "Istora",
  MRT10: "Bendungan Hilir",
  MRT11: "Setiabudi",
  MRT12: "Dukuh Atas",
  MRT13: "Bundaran HI",
  UI: "Universitas Indonesia",
  UP: "Universitas Pancasila",
  TLM: "Metland Telaga Murni",
  PSMB: "Pasar Minggu Baru",
  JAKK: "Jakarta Kota",
  TPK: "Tanjung Priok",
};

function titleCase(value) {
  return value
    .toLowerCase()
    .split(/\s+/)
    .map((word) => (word ? word[0].toUpperCase() + word.slice(1) : word))
    .join(" ");
}

function cleanStopName(feedId, stop) {
  const override = RAIL_STOP_OVERRIDES[stop.stop_id];
  if (override) return override;
  const raw = (stop.stop_name ?? stop.stop_id ?? "").trim();
  if (feedId === "krl") return titleCase(raw);
  if (feedId === "tj") return raw.replace(/^Halte\s+/i, "").trim();
  return raw;
}

/* -------------------------------------------------------------------------- */
/*  Pattern building                                                          */
/* -------------------------------------------------------------------------- */

function groupStopTimes(stopTimes) {
  const byTrip = new Map();
  for (const row of stopTimes) {
    const list = byTrip.get(row.trip_id);
    if (list) list.push(row);
    else byTrip.set(row.trip_id, [row]);
  }
  for (const list of byTrip.values()) {
    list.sort((a, b) => Number(a.stop_sequence) - Number(b.stop_sequence));
  }
  return byTrip;
}

function groupShapes(shapes) {
  const byShape = new Map();
  for (const row of shapes) {
    const list = byShape.get(row.shape_id);
    const point = [Number(row.shape_pt_lat), Number(row.shape_pt_lon)];
    if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) continue;
    const item = { sequence: Number(row.shape_pt_sequence), point };
    if (list) list.push(item);
    else byShape.set(row.shape_id, [item]);
  }
  const result = new Map();
  for (const [shapeId, list] of byShape.entries()) {
    list.sort((a, b) => a.sequence - b.sequence);
    result.set(shapeId, list.map((item) => item.point));
  }
  return result;
}

function buildPatternGroups(trips, stopTimesByTrip) {
  const groups = new Map();
  for (const trip of trips) {
    const rows = stopTimesByTrip.get(trip.trip_id);
    if (!rows || rows.length < 2) continue;
    const stopIds = rows.map((row) => row.stop_id);
    const key = `${trip.direction_id ?? ""}|${trip.shape_id ?? ""}|${stopIds.join(",")}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        trips: [],
        sampleTrip: trip,
        rows,
        stopIds,
        headsign: trip.trip_headsign ?? "",
        directionId: trip.direction_id ?? "",
        shapeId: trip.shape_id ?? "",
        isLoop: stopIds[0] === stopIds[stopIds.length - 1],
      };
      groups.set(key, group);
    }
    group.trips.push(trip);
  }
  return [...groups.values()];
}

function selectPatternGroups(groups, kind) {
  if (groups.length === 0) return [];
  if (kind === "rail") {
    const sorted = [...groups].sort(
      (a, b) =>
        b.trips.length - a.trips.length ||
        Number(a.isLoop) - Number(b.isLoop) ||
        b.stopIds.length - a.stopIds.length,
    );
    const first = sorted[0];
    const firstDestination = first.stopIds[first.stopIds.length - 1];
    const firstOrigin = first.stopIds[0];
    const otherDestination = sorted.filter((group) => group !== first && group.headsign !== first.headsign);
    const reversed = sorted.filter(
      (group) =>
        group !== first &&
        group.stopIds[group.stopIds.length - 1] !== firstDestination &&
        group.stopIds[0] !== firstOrigin,
    );
    const pool = otherDestination.length > 0 ? otherDestination : reversed;
    pool.sort(
      (a, b) => b.stopIds.length - a.stopIds.length || b.trips.length - a.trips.length,
    );
    const second = pool[0] ?? sorted[1];
    return [first, second].filter(Boolean);
  }
  const sorted = [...groups].sort(
    (a, b) =>
      Number(b.isLoop === false) - Number(a.isLoop === false) ||
      b.stopIds.length - a.stopIds.length ||
      b.trips.length - a.trips.length,
  );
  const first = sorted[0];
  const second =
    sorted.find((group) => group !== first && group.directionId !== first.directionId) ??
    sorted.find((group) => group !== first);
  return [first, second].filter(Boolean);
}

function median(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function computeProfile(group, stopTimesByTrip) {
  const count = group.stopIds.length;
  const samples = [];
  for (const trip of group.trips) {
    const tripRows = stopTimesByTrip.get(trip.trip_id) ?? (group.trips.length === 1 ? group.rows : null);
    if (!tripRows || tripRows.length !== count) continue;
    const first = tripRows[0];
    const last = tripRows[count - 1];
    const start = toSeconds(first.departure_time || first.arrival_time);
    const end = toSeconds(last.arrival_time || last.departure_time);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    const duration = end - start;
    const offsets = tripRows.map((row, index) => {
      if (index === 0) return 0;
      if (index === count - 1) return 1;
      const arrival = toSeconds(row.arrival_time);
      const departure = toSeconds(row.departure_time);
      const time = Number.isFinite(arrival) ? arrival : departure;
      if (!Number.isFinite(time)) return NaN;
      return Math.max(0, Math.min(1, (time - start) / duration));
    });
    if (offsets.every((value) => Number.isFinite(value))) samples.push(offsets);
  }
  let profile;
  if (samples.length === 0) {
    profile = Array.from({ length: count }, (_, index) => (count === 1 ? 0 : index / (count - 1)));
  } else {
    profile = Array.from({ length: count }, (_, index) =>
      median(samples.map((sample) => sample[index])),
    );
  }
  // Keep profile monotonic and normalized to [0, 1].
  profile[0] = 0;
  profile[count - 1] = 1;
  for (let i = 1; i < count; i += 1) {
    const minStep = 1e-4;
    if (profile[i] <= profile[i - 1]) profile[i] = Math.min(1, profile[i - 1] + minStep);
  }
  if (profile[count - 1] > 0) {
    const lastValue = profile[count - 1];
    for (let i = 0; i < count; i += 1) profile[i] = profile[i] / lastValue;
  }
  return profile.map(round4);
}

function buildPattern(config, group, index, context) {
  const { feedId, stopsById, shapesById, frequenciesByTrip, serviceMasks } = context;
  const stopPoints = [];
  const stopNames = [];
  for (const stopId of group.stopIds) {
    const stop = stopsById.get(stopId);
    if (!stop) continue;
    const lat = Number(stop.stop_lat);
    const lng = Number(stop.stop_lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    stopPoints.push([lat, lng]);
    stopNames.push(cleanStopName(feedId, stop));
  }
  if (stopPoints.length < 2) return null;

  let rawPath = shapesById.get(group.shapeId);
  if (rawPath && rawPath.length >= 2) {
    rawPath = simplifyShape(rawPath, config.mode === "bus" ? 90 : 70, config.mode === "bus" ? 0.00045 : 0.00035);
  }
  if (!rawPath || rawPath.length < 2) rawPath = stopPoints;

  let fractions = projectStopsOntoPath(rawPath, stopPoints);
  if (fractions[fractions.length - 1] - fractions[0] < 0.02) {
    // Fallback: build geometry directly from stops when the shape does not follow the stop order.
    const fallback = stopsPathGeometry(stopPoints);
    rawPath = fallback.path;
    fractions = fallback.fractions;
  }

  let profile = computeProfile(group, context.stopTimesByTrip);
  const span = fractions[fractions.length - 1] - fractions[0];
  if (span > 0) {
    let largestGap = 0;
    for (let i = 1; i < profile.length; i += 1) {
      largestGap = Math.max(largestGap, profile[i] - profile[i - 1]);
    }
    if (largestGap > 0.32) {
      // Some frequency trips in the TransJakarta feed carry layover-like sample times;
      // fall back to distance-proportional stopping times for a smooth estimate.
      profile = fractions.map((fraction) => round4((fraction - fractions[0]) / span));
      profile[0] = 0;
      profile[profile.length - 1] = 1;
      for (let i = 1; i < profile.length; i += 1) {
        if (profile[i] <= profile[i - 1]) profile[i] = Math.min(1, profile[i - 1] + 1e-4);
      }
      const lastValue = profile[profile.length - 1] || 1;
      for (let i = 0; i < profile.length; i += 1) profile[i] = round4(profile[i] / lastValue);
    }
  }

  const trips = [];
  const freq = [];
  const tripRows = context.stopTimesByTrip;
  // Guard against layover-like frequency templates: a vehicle cannot stay on a
  // short corridor for hours. Clamp the trip duration to a slow realistic speed.
  const pathKm = cumulativeKm(rawPath).at(-1) ?? 0;
  const maxDurationSec = Math.max(900, (pathKm / (config.mode === "bus" ? 10 : 20)) * 3600);
  for (const trip of group.trips) {
    const mask = serviceMasks.get(trip.service_id);
    if (!mask) continue;
    const rows = tripRows.get(trip.trip_id);
    if (!rows || rows.length < 2) continue;
    const start = toSeconds(rows[0].departure_time || rows[0].arrival_time);
    const end = toSeconds(rows[rows.length - 1].arrival_time || rows[rows.length - 1].departure_time);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    const duration = Math.min(end - start, maxDurationSec);
    const freqRows = frequenciesByTrip.get(trip.trip_id) ?? [];
    if (freqRows.length > 0) {
      for (const rule of freqRows) {
        const ruleStart = toSeconds(rule.start_time);
        const ruleEnd = toSeconds(rule.end_time);
        const headway = Number(rule.headway_secs);
        if (!Number.isFinite(ruleStart) || !Number.isFinite(ruleEnd) || !Number.isFinite(headway)) continue;
        if (headway <= 0 || ruleEnd < ruleStart) continue;
        freq.push([mask, ruleStart, ruleEnd, headway, duration]);
      }
    } else {
      trips.push([mask, start, end]);
    }
  }
  if (trips.length === 0 && freq.length === 0) return null;
  trips.sort((a, b) => a[1] - b[1]);

  const isLoop = group.isLoop;
  let direction;
  if (isLoop) direction = "loop";
  else if (group.directionId === "1") direction = "inbound";
  else if (group.directionId === "0") direction = "outbound";
  else direction = index === 0 ? "outbound" : "inbound";

  const pattern = {
    id: `${config.id}-p${index + 1}`,
    lineId: config.id,
    headsign: group.headsign || stopNames[stopNames.length - 1],
    direction,
    loop: isLoop ? 1 : 0,
    path: rawPath.map((point) => [round5(point[0]), round5(point[1])]),
    stops: stopNames.map((name, stopIndex) => [
      name,
      round5(stopPoints[stopIndex][0]),
      round5(stopPoints[stopIndex][1]),
      round4(Math.max(0, Math.min(1, fractions[stopIndex]))),
    ]),
    profile,
  };
  if (trips.length > 0) pattern.trips = trips;
  if (freq.length > 0) pattern.freq = freq;
  return pattern;
}

/* -------------------------------------------------------------------------- */
/*  Main build                                                                */
/* -------------------------------------------------------------------------- */

const feeds = {};
for (const feedId of Object.keys(FEEDS)) {
  console.log(`[transit] reading ${feedId} GTFS…`);
  feeds[feedId] = readFeed(null, feedId);
}

const prepared = {};
for (const [feedId, feed] of Object.entries(feeds)) {
  const stopTimesByTrip = groupStopTimes(feed.stopTimes);
  prepared[feedId] = {
    feed,
    stopTimesByTrip,
    shapesById: groupShapes(feed.shapes),
    stopsById: new Map(feed.stops.map((stop) => [stop.stop_id, stop])),
    frequenciesByTrip: (() => {
      const map = new Map();
      for (const row of feed.frequencies) {
        const list = map.get(row.trip_id);
        if (list) list.push(row);
        else map.set(row.trip_id, [row]);
      }
      return map;
    })(),
    serviceMasks: buildServiceMasks(feed.calendar),
  };
}

const lines = [];
const patterns = [];

for (const config of RAIL_LINES) {
  const data = prepared[config.feed];
  const trips = data.feed.trips.filter((trip) => trip.route_id === config.routeId);
  const groups = selectPatternGroups(buildPatternGroups(trips, data.stopTimesByTrip), "rail");
  const built = [];
  for (let index = 0; index < groups.length; index += 1) {
    const pattern = buildPattern(config, groups[index], index, {
      feed: data.feed,
      feedId: config.feed,
      stopsById: data.stopsById,
      shapesById: data.shapesById,
      frequenciesByTrip: data.frequenciesByTrip,
      serviceMasks: data.serviceMasks,
      stopTimesByTrip: data.stopTimesByTrip,
    });
    if (pattern) built.push(pattern);
  }
  if (built.length === 0) {
    console.warn(`[transit] skipped ${config.id}: no usable patterns`);
    continue;
  }
  patterns.push(...built);

  const stations = new Map();
  for (const pattern of built) {
    for (const [name, lat, lng] of pattern.stops) {
      const key = `${name}@${lat.toFixed(3)},${lng.toFixed(3)}`;
      if (!stations.has(key)) stations.set(key, [name, lat, lng]);
    }
  }
  lines.push({
    id: config.id,
    shortName: config.shortName,
    name: config.name,
    mode: config.mode,
    network: config.network,
    color: config.palette.color,
    tint: config.palette.tint,
    ink: config.palette.ink,
    path: built[0].path,
    stations: [...stations.values()],
  });
  console.log(
    `[transit] ${config.id}: ${built.length} pola, ${built.reduce((sum, p) => sum + (p.trips?.length ?? 0), 0)} jadwal, ${built.reduce((sum, p) => sum + (p.freq?.length ?? 0), 0)} aturan frekuensi`,
  );
}

const busRoutes = prepared.tj.feed.routes
  .filter((route) => BUS_NETWORKS[route.route_desc])
  .sort(
    (a, b) =>
      BUS_ROUTE_ORDER.indexOf(a.route_desc) - BUS_ROUTE_ORDER.indexOf(b.route_desc) ||
      naturalRouteCompare(a.route_short_name, b.route_short_name) ||
      String(a.route_id).localeCompare(String(b.route_id), "id"),
  );

for (let routeIndex = 0; routeIndex < busRoutes.length; routeIndex += 1) {
  const route = busRoutes[routeIndex];
  const routeId = route.route_id;
  const data = prepared.tj;
  const routeTrips = data.feed.trips.filter((trip) => trip.route_id === routeId);
  const groups = selectPatternGroups(buildPatternGroups(routeTrips, data.stopTimesByTrip), "bus");
  const lineId = `tj-${routeId.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  const network = BUS_NETWORKS[route.route_desc] ?? "TransJakarta";
  const longName = (route.route_long_name || route.route_short_name || routeId).replace(/\s+-\s+/g, " – ");
  let displayName;
  if (route.route_desc === "BRT") displayName = `Koridor ${route.route_short_name} — ${longName}`;
  else if (network === "TransJakarta") displayName = `TransJakarta ${route.route_short_name} — ${longName}`;
  else if (network === "JakLingko") displayName = `Mikrotrans ${route.route_short_name} — ${longName}`;
  else if (network === "Royaltrans") displayName = `Royaltrans ${route.route_short_name} — ${longName}`;
  else if (network === "Bus Integrasi") displayName = `Bus Integrasi ${route.route_short_name} — ${longName}`;
  else displayName = `${route.route_short_name} — ${longName}`;
  const palette = softPalette(
    route.route_color,
    BUS_FALLBACK_COLORS[routeIndex % BUS_FALLBACK_COLORS.length],
  );
  const config = {
    id: lineId,
    shortName: route.route_short_name || routeId,
    name: displayName,
    network,
    mode: "bus",
    palette,
  };
  const built = [];
  for (let index = 0; index < groups.length; index += 1) {
    const pattern = buildPattern(config, groups[index], index, {
      feed: data.feed,
      feedId: "tj",
      stopsById: data.stopsById,
      shapesById: data.shapesById,
      frequenciesByTrip: data.frequenciesByTrip,
      serviceMasks: data.serviceMasks,
      stopTimesByTrip: data.stopTimesByTrip,
    });
    if (pattern) built.push(pattern);
  }
  if (built.length === 0) {
    console.warn(`[transit] skipped bus route ${routeId}: no usable patterns`);
    continue;
  }
  patterns.push(...built);

  const stations = new Map();
  for (const pattern of built) {
    for (const [name, lat, lng] of pattern.stops) {
      const key = `${name}@${lat.toFixed(3)},${lng.toFixed(3)}`;
      if (!stations.has(key)) stations.set(key, [name, lat, lng]);
    }
  }
  lines.push({
    id: config.id,
    shortName: config.shortName,
    name: config.name,
    mode: config.mode,
    network: config.network,
    color: config.palette.color,
    tint: config.palette.tint,
    ink: config.palette.ink,
    path: built[0].path,
    stations: [...stations.values()],
  });
  console.log(
    `[transit] ${config.id}: ${built.length} pola, ${built.reduce((sum, p) => sum + (p.freq?.length ?? 0), 0)} aturan frekuensi`,
  );
}

const meta = {
  version: 1,
  generatedAt: new Date().toISOString(),
  note:
    "Jadwal GTFS publik untuk estimasi posisi armada angkutan umum. Bukan GPS resmi dan bukan data real-time operator.",
  sources: [
    {
      id: "open-krl",
      name: "Open-KRL GTFS (Commuter Line)",
      url: "https://github.com/open-krl/pipeline",
      license: "CC-BY-4.0",
      note: "Jadwal hari kerja, dikompilasi dan diverifikasi Open-KRL. Belum mencakup akhir pekan.",
    },
    {
      id: "transjakarta-gtfs",
      name: "TransJakarta GTFS",
      url: "https://gtfs.transjakarta.co.id/",
      license: "Feed publik TransJakarta",
      note: "Termasuk TransJakarta BRT, Transjabodetabek, Mikrotrans/JakLingko, Royaltrans, dan Angkutan Umum Integrasi.",
    },
    {
      id: "modahub-gtfs",
      name: "ModaHub (PetakPeta) GTFS — MRT & LRT",
      url: "https://modahub.petakpeta.com",
      license: "Tidak resmi, bukan dari operator",
      note: "Jadwal MRT Jakarta, LRT Jakarta, dan LRT Jabodebek dari komunitas; dapat berbeda dari jadwal resmi operator.",
    },
  ],
};

const allSnapshot = { ...meta, lines, patterns };
const featuredLineIds = new Set(
  lines
    .filter((line) => line.mode !== "bus" || FEATURED_BUS_ROUTES.has(line.shortName))
    .map((line) => line.id),
);
const featuredSnapshot = {
  ...meta,
  lines: lines.filter((line) => featuredLineIds.has(line.id)),
  patterns: patterns.filter((pattern) => featuredLineIds.has(pattern.lineId)),
};

mkdirSync(path.dirname(OUTPUT), { recursive: true });
writeFileSync(FLEET_OUTPUT, `${JSON.stringify(allSnapshot)}\n`, "utf8");
writeFileSync(OUTPUT, `${JSON.stringify(featuredSnapshot)}\n`, "utf8");
const fleetKb = Math.round(Buffer.byteLength(JSON.stringify(allSnapshot)) / 1024);
const mapKb = Math.round(Buffer.byteLength(JSON.stringify(featuredSnapshot)) / 1024);
console.log(
  `[transit] wrote ${path.relative(ROOT, FLEET_OUTPUT)} (${fleetKb} KB): ${lines.length} lintasan, ${patterns.length} pola`,
);
console.log(
  `[transit] wrote ${path.relative(ROOT, OUTPUT)} (${mapKb} KB): ${featuredSnapshot.lines.length} lintasan, ${featuredSnapshot.patterns.length} pola`,
);
