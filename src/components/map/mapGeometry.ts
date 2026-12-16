import type { LatLng } from "@/types/commute";

/**
 * Pure geometry + projection helpers for the map panel.
 *
 * The schematic projection maps the Jabodetabek bounding box
 *   lng [106.55, 107.15] -> x [0, 1000]
 *   lat [-6.70, -6.05]   -> y [660, 0]
 * clamped to the core rectangle so every dataset point stays on the canvas.
 */

export interface Point {
  x: number;
  y: number;
}

export const CORE_WIDTH = 1000;
export const CORE_HEIGHT = 660;

export const LNG_MIN = 106.55;
export const LNG_MAX = 107.15;
export const LAT_MIN = -6.7;
export const LAT_MAX = -6.05;

export const JABODETABEK_CENTER: LatLng = { lat: -6.35, lng: 106.85 };
export const JABODETABEK_DEFAULT_ZOOM = 10;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

/** Project a WGS84 coordinate into the schematic core rectangle (clamped). */
export function projectToCore(lat: number, lng: number): Point {
  const safeLat = finiteOr(lat, (LAT_MIN + LAT_MAX) / 2);
  const safeLng = finiteOr(lng, (LNG_MIN + LNG_MAX) / 2);
  return {
    x: clamp(((safeLng - LNG_MIN) / (LNG_MAX - LNG_MIN)) * CORE_WIDTH, 0, CORE_WIDTH),
    y: clamp(((LAT_MAX - safeLat) / (LAT_MAX - LAT_MIN)) * CORE_HEIGHT, 0, CORE_HEIGHT),
  };
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/* -------------------------------------------------------------------------- */
/*  Smooth paths (Catmull-Rom converted to cubic Béziers)                      */
/* -------------------------------------------------------------------------- */

export interface SmoothPathOptions {
  closed?: boolean;
  /** 1 = standard Catmull-Rom. Lower values hug the control points tighter. */
  tension?: number;
}

function controlPoint(points: readonly Point[], index: number, closed: boolean): Point {
  const count = points.length;
  if (closed) return points[((index % count) + count) % count];
  if (index < 0) return points[0];
  if (index >= count) return points[count - 1];
  return points[index];
}

function formatPoint(point: Point): string {
  return `${round1(point.x)} ${round1(point.y)}`;
}

/** Build a smooth SVG path through every point. */
export function buildSmoothPath(points: readonly Point[], options: SmoothPathOptions = {}): string {
  const { closed = false, tension = 1 } = options;
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${formatPoint(points[0])}`;

  const k = tension / 6;
  const segments: string[] = [`M ${formatPoint(points[0])}`];
  const segmentCount = closed ? points.length : points.length - 1;

  for (let i = 0; i < segmentCount; i += 1) {
    const p0 = controlPoint(points, i - 1, closed);
    const p1 = controlPoint(points, i, closed);
    const p2 = controlPoint(points, i + 1, closed);
    const p3 = controlPoint(points, i + 2, closed);

    const c1: Point = {
      x: p1.x + (p2.x - p0.x) * k,
      y: p1.y + (p2.y - p0.y) * k,
    };
    const c2: Point = {
      x: p2.x - (p3.x - p1.x) * k,
      y: p2.y - (p3.y - p1.y) * k,
    };
    segments.push(`C ${formatPoint(c1)} ${formatPoint(c2)} ${formatPoint(p2)}`);
  }

  if (closed) segments.push("Z");
  return segments.join(" ");
}

/**
 * Gentle arc used for the "no route selected yet" direct connection.
 * The bow always lifts toward the top of the map so it never dives into the
 * bottom overlay card.
 */
export function buildDirectArc(from: Point, to: Point): string {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length < 0.5) return `M ${formatPoint(from)} L ${formatPoint(to)}`;

  const bow = clamp(length * 0.12, 10, 36);
  let nx = dy / length;
  let ny = -dx / length;
  if (ny > 0) {
    nx = -nx;
    ny = -ny;
  }
  const center = midpoint(from, to);
  const control: Point = { x: center.x + nx * bow, y: center.y + ny * bow };
  return `M ${formatPoint(from)} Q ${formatPoint(control)} ${formatPoint(to)}`;
}

/* -------------------------------------------------------------------------- */
/*  View fitting                                                              */
/* -------------------------------------------------------------------------- */

export interface FitPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface MapFit {
  /** viewBox origin + size in schematic core units. */
  vx: number;
  vy: number;
  vw: number;
  vh: number;
  /** Container size in CSS pixels (0 until measured). */
  width: number;
  height: number;
  measured: boolean;
}

export const DEFAULT_FIT: MapFit = {
  vx: 0,
  vy: 0,
  vw: CORE_WIDTH,
  vh: CORE_HEIGHT,
  width: 0,
  height: 0,
  measured: false,
};

/**
 * Compute a viewBox that keeps the full core rectangle (every dataset point)
 * inside the container's padded safe area — the schematic equivalent of
 * `map.fitBounds(bounds, { padding })`. Anything outside the core is filled
 * with the bleed geography (open sea to the north, hills to the south).
 */
export function computeFit(width: number, height: number, padding: FitPadding): MapFit {
  if (!(width > 0) || !(height > 0)) return DEFAULT_FIT;

  const safeLeft = clamp(padding.left, 0, width * 0.3);
  const safeRight = clamp(padding.right, 0, width * 0.3);
  const safeTop = clamp(padding.top, 0, height * 0.45);
  const safeBottom = clamp(padding.bottom, 0, height * 0.65);

  const availableWidth = Math.max(60, width - safeLeft - safeRight);
  const availableHeight = Math.max(60, height - safeTop - safeBottom);
  const scale = Math.min(availableWidth / CORE_WIDTH, availableHeight / CORE_HEIGHT);

  const vw = width / scale;
  const vh = height / scale;
  const centerX = safeLeft + availableWidth / 2;
  const centerY = safeTop + availableHeight / 2;

  return {
    vx: CORE_WIDTH / 2 - centerX / scale,
    vy: CORE_HEIGHT / 2 - centerY / scale,
    vw,
    vh,
    width,
    height,
    measured: true,
  };
}

/** Convert a core point into a [0..1] fraction of the rendered viewport. */
export function toViewFraction(point: Point, fit: MapFit): { fx: number; fy: number } {
  return {
    fx: (point.x - fit.vx) / fit.vw,
    fy: (point.y - fit.vy) / fit.vh,
  };
}

/** CSS pixels per schematic unit for the current fit. */
export function fitScale(fit: MapFit): number {
  if (!fit.measured || fit.vw <= 0) return 0.36;
  return fit.width / fit.vw;
}

/* -------------------------------------------------------------------------- */
/*  Route geometry                                                            */
/* -------------------------------------------------------------------------- */

export interface RouteGeometry {
  /** Ordered core-space points, snapped to the projected endpoints. */
  points: Point[];
  /** Smooth SVG path through the points. */
  path: string;
  /** Tasteful intermediate stops along the path. */
  dots: Point[];
  /** Approximate length in schematic units. */
  length: number;
}

const SNAP_DISTANCE = 10;
const MIN_POINT_GAP = 5;
const MAX_DOTS = 6;

/**
 * Convert a route's lat/lng path into smoothed core-space geometry.
 * Returns null when there is no usable path (caller draws the direct arc).
 */
export function buildRouteGeometry(
  controlPoints: readonly LatLng[] | null | undefined,
  origin: Point,
  destination: Point,
): RouteGeometry | null {
  if (!controlPoints || controlPoints.length < 2) return null;

  const projected: Point[] = [];
  for (const point of controlPoints) {
    if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) continue;
    const next = projectToCore(point.lat, point.lng);
    const previous = projected[projected.length - 1];
    if (previous && distance(previous, next) < 0.01) continue;
    projected.push(next);
  }
  if (projected.length < 2) return null;

  if (distance(projected[0], origin) > SNAP_DISTANCE) projected.unshift(origin);
  else projected[0] = origin;

  const lastIndex = projected.length - 1;
  if (distance(projected[lastIndex], destination) > SNAP_DISTANCE) projected.push(destination);
  else projected[lastIndex] = destination;

  const points: Point[] = [];
  for (const point of projected) {
    const previous = points[points.length - 1];
    if (!previous || distance(previous, point) > MIN_POINT_GAP) points.push(point);
  }
  const tail = points[points.length - 1];
  if (tail !== destination) {
    if (tail && distance(tail, destination) <= 0.01) points[points.length - 1] = destination;
    else points.push(destination);
  }
  if (points.length < 2) points.splice(0, points.length, origin, destination);

  const cumulative: number[] = [0];
  for (let i = 1; i < points.length; i += 1) {
    cumulative.push(cumulative[i - 1] + distance(points[i - 1], points[i]));
  }
  const length = cumulative[cumulative.length - 1];

  const dots: Point[] = [];
  if (points.length > 2 && length > 110) {
    const spacing = Math.max(length / 6, 46);
    const minGap = Math.max(34, spacing * 0.6);
    let lastPicked = 0;
    for (let i = 1; i < points.length - 1; i += 1) {
      const position = cumulative[i];
      if (position - lastPicked < minGap) continue;
      if (length - position < minGap) continue;
      dots.push(points[i]);
      lastPicked = position;
      if (dots.length >= MAX_DOTS) break;
    }
  }

  return {
    points,
    path: buildSmoothPath(points, { tension: 0.9 }),
    dots,
    length,
  };
}

/* -------------------------------------------------------------------------- */
/*  Shadow grouping for tappable alternate routes                             */
/* -------------------------------------------------------------------------- */

const METERS_PER_DEGREE_LAT = 111_320;
const SAMPLE_POINTS = 24;

/** Two options count as the same shadow when most of their points are this close. */
export const ROUTE_SHADOW_TOLERANCE_M = 60;
const ROUTE_SHADOW_MIN_OVERLAP = 0.8;

function metersPerDegreeLng(lat: number): number {
  return METERS_PER_DEGREE_LAT * Math.cos((lat * Math.PI) / 180);
}

/** Local equirectangular distance in meters; accurate enough at city scale. */
export function metersBetween(a: LatLng, b: LatLng): number {
  const dx = (b.lng - a.lng) * metersPerDegreeLng((a.lat + b.lat) / 2);
  const dy = (b.lat - a.lat) * METERS_PER_DEGREE_LAT;
  return Math.hypot(dx, dy);
}

function distanceToSegmentMeters(point: LatLng, a: LatLng, b: LatLng): number {
  const scale = metersPerDegreeLng((a.lat + b.lat) / 2);
  const bx = (b.lng - a.lng) * scale;
  const by = (b.lat - a.lat) * METERS_PER_DEGREE_LAT;
  const px = (point.lng - a.lng) * scale;
  const py = (point.lat - a.lat) * METERS_PER_DEGREE_LAT;
  const lengthSquared = bx * bx + by * by;
  const t = lengthSquared === 0 ? 0 : clamp((px * bx + py * by) / lengthSquared, 0, 1);
  return Math.hypot(px - t * bx, py - t * by);
}

/** Shortest distance in meters from a point to any segment of the path. */
export function distanceToPathMeters(point: LatLng, path: readonly LatLng[]): number {
  if (path.length === 0) return Number.POSITIVE_INFINITY;
  if (path.length === 1) return metersBetween(point, path[0]);
  let best = Number.POSITIVE_INFINITY;
  for (let index = 0; index < path.length - 1; index += 1) {
    best = Math.min(best, distanceToSegmentMeters(point, path[index], path[index + 1]));
  }
  return best;
}

function cumulativeMeters(path: readonly LatLng[]): number[] {
  const cumulative = [0];
  for (let index = 1; index < path.length; index += 1) {
    cumulative.push(cumulative[index - 1] + metersBetween(path[index - 1], path[index]));
  }
  return cumulative;
}

/** Point at a fraction of the path length (0 = start, 1 = end). */
export function pointAtFraction(path: readonly LatLng[], fraction: number): LatLng | null {
  if (path.length === 0) return null;
  if (path.length === 1) return { lat: path[0].lat, lng: path[0].lng };
  const cumulative = cumulativeMeters(path);
  const total = cumulative[cumulative.length - 1];
  if (!(total > 0)) return { lat: path[0].lat, lng: path[0].lng };

  const target = total * clamp(fraction, 0, 1);
  let index = 0;
  while (index < cumulative.length - 2 && cumulative[index + 1] < target) index += 1;
  const span = cumulative[index + 1] - cumulative[index];
  const t = span <= 0 ? 0 : (target - cumulative[index]) / span;
  return {
    lat: path[index].lat + (path[index + 1].lat - path[index].lat) * t,
    lng: path[index].lng + (path[index + 1].lng - path[index].lng) * t,
  };
}

/** Evenly spaced points along the path, endpoints included. */
export function samplePath(path: readonly LatLng[], count: number): LatLng[] {
  if (count <= 0 || path.length === 0) return [];
  const points: LatLng[] = [];
  for (let index = 0; index < count; index += 1) {
    const point = pointAtFraction(path, count === 1 ? 0 : index / (count - 1));
    if (point) points.push(point);
  }
  return points;
}

function shareNear(samples: readonly LatLng[], other: readonly LatLng[], toleranceMeters: number): number {
  if (samples.length === 0) return 0;
  let hits = 0;
  for (const sample of samples) {
    if (distanceToPathMeters(sample, other) <= toleranceMeters) hits += 1;
  }
  return hits / samples.length;
}

/** True when most sampled points of each path lie within the tolerance of the other. */
export function pathsNearlyIdentical(
  a: readonly LatLng[],
  b: readonly LatLng[],
  toleranceMeters: number = ROUTE_SHADOW_TOLERANCE_M,
  minOverlap: number = ROUTE_SHADOW_MIN_OVERLAP,
): boolean {
  if (a.length < 2 || b.length < 2) return false;
  const samplesA = samplePath(a, SAMPLE_POINTS);
  const samplesB = samplePath(b, SAMPLE_POINTS);
  return (
    shareNear(samplesA, b, toleranceMeters) >= minOverlap &&
    shareNear(samplesB, a, toleranceMeters) >= minOverlap
  );
}

export interface RouteGroup<T> {
  /** Id of the first option in the group; used as the shadow identity. */
  id: string;
  /** Options in the original order, the first one being the drawn shadow. */
  members: T[];
}

/**
 * Groups options whose geometry is nearly identical so the map can draw one
 * tappable shadow per group instead of ten overlapping hairlines.
 */
export function groupRouteOptions<T extends { id: string; path: readonly LatLng[] }>(
  options: readonly T[],
  toleranceMeters: number = ROUTE_SHADOW_TOLERANCE_M,
): RouteGroup<T>[] {
  const groups: RouteGroup<T>[] = [];
  for (const option of options) {
    const path = option.path ?? [];
    const group =
      path.length >= 2
        ? groups.find((candidate) =>
            pathsNearlyIdentical(candidate.members[0].path ?? [], path, toleranceMeters),
          )
        : undefined;
    if (group) group.members.push(option);
    else groups.push({ id: option.id, members: [option] });
  }
  return groups;
}

/* -------------------------------------------------------------------------- */
/*  Badge placement (screen space)                                            */
/* -------------------------------------------------------------------------- */

export interface BadgeCandidate {
  id: string;
  /** Preferred anchor first; the rest are fallbacks along the same route. */
  positions: ReadonlyArray<{ x: number; y: number }>;
}

export interface BadgeSize {
  width: number;
  height: number;
}

export interface PlacedBadge {
  id: string;
  x: number;
  y: number;
}

function boxesOverlap(
  a: { x: number; y: number },
  b: { x: number; y: number },
  size: BadgeSize,
  gap: number,
): boolean {
  return Math.abs(a.x - b.x) < size.width + gap && Math.abs(a.y - b.y) < size.height + gap;
}

/**
 * Picks an anchor per badge that stays clear of the endpoint markers and of the
 * badges already placed. Falls back to the preferred anchor nudged downward.
 */
export function resolveBadgePositions(
  candidates: readonly BadgeCandidate[],
  obstacles: ReadonlyArray<{ x: number; y: number }>,
  size: BadgeSize,
  gap = 8,
): PlacedBadge[] {
  const placed: PlacedBadge[] = [];
  for (const candidate of candidates) {
    const positions = candidate.positions;
    if (positions.length === 0) continue;
    const free = positions.find(
      (position) =>
        !obstacles.some((obstacle) => boxesOverlap(position, obstacle, size, gap)) &&
        !placed.some((other) => boxesOverlap(position, other, size, gap)),
    );
    if (free) {
      placed.push({ id: candidate.id, x: free.x, y: free.y });
      continue;
    }
    let fallback = { x: positions[0].x, y: positions[0].y };
    for (let step = 1; step <= 8; step += 1) {
      const nudged = { x: positions[0].x, y: positions[0].y + step * (size.height + gap) };
      if (!placed.some((other) => boxesOverlap(nudged, other, size, gap))) {
        fallback = nudged;
        break;
      }
    }
    placed.push({ id: candidate.id, x: fallback.x, y: fallback.y });
  }
  return placed;
}

/* -------------------------------------------------------------------------- */
/*  Fit padding                                                               */
/* -------------------------------------------------------------------------- */

/** Below this container width the summary card collapses into a single row. */
export const COMPACT_MAP_WIDTH = 640;

/** Padding that keeps a fitted route clear of the chips, badges, and bottom card. */
export function computeFitPadding(width: number, height: number): FitPadding {
  const compact = width > 0 && width < COMPACT_MAP_WIDTH;
  const safeHeight = height > 0 ? height : 480;
  const top = compact ? 76 : 96;
  const bottom = compact ? 92 : 176;
  return {
    top: Math.min(top, Math.round(safeHeight * 0.3)),
    right: compact ? 20 : 32,
    bottom: Math.min(bottom, Math.round(safeHeight * 0.45)),
    left: compact ? 20 : 32,
  };
}

/* -------------------------------------------------------------------------- */
/*  Google Maps helpers                                                       */
/* -------------------------------------------------------------------------- */

export interface BoundsLiteral {
  north: number;
  south: number;
  east: number;
  west: number;
}

function validLatLng(point: LatLng | null | undefined): LatLng | null {
  if (!point) return null;
  if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) return null;
  return { lat: point.lat, lng: point.lng };
}

function pushUnique(target: LatLng[], point: LatLng | null): void {
  if (!point) return;
  const previous = target[target.length - 1];
  if (previous && Math.abs(previous.lat - point.lat) < 1e-6 && Math.abs(previous.lng - point.lng) < 1e-6) {
    return;
  }
  target.push({ lat: point.lat, lng: point.lng });
}

/** All lat/lng coordinates that should be visible: origin, path, destination. */
export function collectRouteLatLngs(
  origin: LatLng,
  destination: LatLng,
  route: { path?: readonly LatLng[] } | null | undefined,
): LatLng[] {
  const points: LatLng[] = [];
  pushUnique(points, validLatLng(origin));
  if (route && Array.isArray(route.path)) {
    for (const point of route.path) pushUnique(points, validLatLng(point));
  }
  pushUnique(points, validLatLng(destination));
  return points;
}

/** Polyline path for Google Maps (always connected to origin + destination). */
export function buildRoutePolyline(
  origin: LatLng,
  destination: LatLng,
  route: { path?: readonly LatLng[] } | null | undefined,
): LatLng[] | null {
  if (!route || !Array.isArray(route.path) || route.path.length < 2) return null;
  const useful = route.path.filter((point) => validLatLng(point) !== null);
  if (useful.length < 2) return null;
  return collectRouteLatLngs(origin, destination, { path: useful });
}

/**
 * Bounding box for fitBounds. Degenerate boxes (single point, or two points
 * that are nearly identical) are expanded to `minSpanDeg` so the map never
 * zooms to street level.
 */
export function computeBoundsLiteral(points: readonly LatLng[], minSpanDeg = 0.02): BoundsLiteral {
  let north = -Infinity;
  let south = Infinity;
  let east = -Infinity;
  let west = Infinity;

  for (const point of points) {
    if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) continue;
    north = Math.max(north, point.lat);
    south = Math.min(south, point.lat);
    east = Math.max(east, point.lng);
    west = Math.min(west, point.lng);
  }

  if (!Number.isFinite(north) || !Number.isFinite(south) || !Number.isFinite(east) || !Number.isFinite(west)) {
    const latPad = Math.max(minSpanDeg, 0.1) / 2;
    const lngPad = Math.max(minSpanDeg, 0.1) / 2;
    return {
      north: JABODETABEK_CENTER.lat + latPad,
      south: JABODETABEK_CENTER.lat - latPad,
      east: JABODETABEK_CENTER.lng + lngPad,
      west: JABODETABEK_CENTER.lng - lngPad,
    };
  }

  const latPad = Math.max(0, (minSpanDeg - (north - south)) / 2);
  const lngPad = Math.max(0, (minSpanDeg - (east - west)) / 2);

  return {
    north: north + latPad,
    south: south - latPad,
    east: east + lngPad,
    west: west - lngPad,
  };
}
