"use client";

import {
  memo,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import type { CommuterLocation, RouteOption } from "@/types/commute";
import {
  DEFAULT_FIT,
  buildDirectArc,
  buildRouteGeometry,
  computeFit,
  fitScale,
  projectToCore,
  toViewFraction,
  type FitPadding,
  type MapFit,
  type Point,
  type RouteGeometry,
} from "./mapGeometry";
import {
  BAY_WAVE_PATHS,
  BOUNDARY_PATHS,
  COASTLINE_PATH,
  COMPASS,
  HILL_CONTOUR_PATHS,
  ISLAND_PATHS,
  LAND_PATH,
  RAIL_PATHS,
  REGION_SHAPES,
  RIDGE_PATHS,
  RIVER_PATHS,
  ROAD_PATHS,
  SCHEMATIC_LABELS,
  STATION_POINTS,
  SWELL_PATHS,
} from "./jabodetabekSchematic";
import { MapLegend, MapModeBadge, RouteSummaryCard } from "./MapOverlays";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/** px reserved above the core rectangle for the status badge + its note. */
const TOP_PADDING = 80;
/** px reserved left/right so edge markers + labels never clip. */
const SIDE_PADDING = 16;
/** Extra clearance between the summary card and the core rectangle. */
const CARD_CLEARANCE = 30;
const FALLBACK_CARD_HEIGHT = 104;
/** The summary card is inset 12px (mobile) / 16px (sm+) from the bottom edge. */
const CARD_BOTTOM_INSET = 16;

/** Destination pin, tip at (0, 0), head centred at (0, -35) with r = 19. */
const PIN_PATH =
  "M 0 0 C -5.4 -8.2 -19 -17.5 -19 -35 A 19 19 0 0 1 19 -35 C 19 -17.5 5.4 -8.2 0 0 Z";

const MAP_CSS = `
.rk-map-draw {
  stroke-dasharray: var(--rk-len, 1200);
  stroke-dashoffset: var(--rk-len, 1200);
  animation: rk-map-draw 950ms cubic-bezier(0.25, 0.8, 0.3, 1) 140ms both;
}
.rk-map-flow { animation: rk-map-flow 1.5s linear infinite; }
.rk-map-flow-direct { animation: rk-map-flow-direct 1.3s linear infinite; }
.rk-map-pulse {
  opacity: 0;
  transform-box: fill-box;
  transform-origin: center;
  animation: rk-map-pulse 2.8s ease-out infinite;
}
@keyframes rk-map-draw {
  from { stroke-dashoffset: var(--rk-len, 1200); }
  to { stroke-dashoffset: 0; }
}
@keyframes rk-map-flow {
  from { stroke-dashoffset: 0; }
  to { stroke-dashoffset: -25; }
}
@keyframes rk-map-flow-direct {
  from { stroke-dashoffset: 0; }
  to { stroke-dashoffset: -18; }
}
@keyframes rk-map-pulse {
  0% { transform: scale(0.85); opacity: 0.5; }
  70% { transform: scale(2.1); opacity: 0; }
  100% { transform: scale(2.1); opacity: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .rk-map-draw { animation: none; stroke-dasharray: none; stroke-dashoffset: 0; }
  .rk-map-flow, .rk-map-flow-direct, .rk-map-pulse { animation: none; }
  .rk-map-pulse { opacity: 0; }
}
`;

export interface FallbackMapProps {
  origin: CommuterLocation;
  destination: CommuterLocation;
  route: RouteOption | null;
  /** "no-key" = demo mode, "unavailable" = Google Maps failed and we degraded. */
  mode?: "no-key" | "unavailable";
}

function roundView(value: number): number {
  return Math.round(value * 100) / 100;
}

function fitsEqual(a: MapFit, b: MapFit): boolean {
  return (
    a.vx === b.vx &&
    a.vy === b.vy &&
    a.vw === b.vw &&
    a.vh === b.vh &&
    a.width === b.width &&
    a.height === b.height &&
    a.measured === b.measured
  );
}

/**
 * Offline schematic of Jabodetabek rendered as inline SVG. Doubles as the
 * default demo experience (no API key) and the degradation target when
 * Google Maps cannot load.
 */
export function FallbackMap({ origin, destination, route, mode = "no-key" }: FallbackMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<MapFit>(DEFAULT_FIT);
  const [cardPx, setCardPx] = useState(FALLBACK_CARD_HEIGHT);

  const reactId = useId();
  const uid = useMemo(() => reactId.replace(/[^a-zA-Z0-9_-]/g, ""), [reactId]);
  const ids = useMemo(
    () => ({
      sea: `rk-sea-${uid}`,
      land: `rk-land-${uid}`,
      glow: `rk-glow-${uid}`,
      dots: `rk-dots-${uid}`,
      shadow: `rk-shadow-${uid}`,
      route: `rk-route-${uid}`,
    }),
    [uid],
  );

  // Fit the core rectangle into the padded viewport and re-fit whenever the
  // container or the summary card changes size.
  useIsomorphicLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const update = () => {
      const width = container.clientWidth;
      const height = container.clientHeight;
      const measuredCard = cardRef.current?.offsetHeight ?? 0;
      const cardHeight = measuredCard > 0 ? measuredCard : FALLBACK_CARD_HEIGHT;
      const padding: FitPadding = {
        top: TOP_PADDING,
        right: SIDE_PADDING,
        left: SIDE_PADDING,
        bottom: cardHeight + CARD_BOTTOM_INSET + CARD_CLEARANCE,
      };
      const next = computeFit(width, height, padding);
      setFit((previous) => (fitsEqual(previous, next) ? previous : next));
      setCardPx((previous) => (previous === cardHeight ? previous : cardHeight));
    };

    update();

    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", update);
      return () => window.removeEventListener("resize", update);
    }

    const observer = new ResizeObserver(update);
    observer.observe(container);
    if (cardRef.current) observer.observe(cardRef.current);
    return () => observer.disconnect();
  }, []);

  const originPoint = useMemo(() => projectToCore(origin.lat, origin.lng), [origin.lat, origin.lng]);
  const destinationPoint = useMemo(
    () => projectToCore(destination.lat, destination.lng),
    [destination.lat, destination.lng],
  );

  const geometry = useMemo<RouteGeometry | null>(
    () => buildRouteGeometry(route?.path, originPoint, destinationPoint),
    [route?.path, originPoint, destinationPoint],
  );
  const directArc = useMemo(
    () => (geometry ? null : buildDirectArc(originPoint, destinationPoint)),
    [geometry, originPoint, destinationPoint],
  );

  const viewBox = `${roundView(fit.vx)} ${roundView(fit.vy)} ${roundView(fit.vw)} ${roundView(fit.vh)}`;
  const routeKey = route ? `route-${route.id}` : "direct";
  const svgLabel = route
    ? `Schematic map of Jabodetabek showing the route from ${origin.name} to ${destination.name}: ${route.title}`
    : `Schematic map of Jabodetabek showing a direct connection from ${origin.name} to ${destination.name}. Choose a route to preview it.`;

  // Core-space y above which detail would sit behind the status badge band.
  // Used to hide northern sea labels / islands / compass in short containers.
  const decorScale = fit.measured ? fitScale(fit) : 0.36;
  const safeAboveY = fit.measured
    ? fit.vy + (TOP_PADDING + 8) / Math.max(decorScale, 0.01)
    : Number.NEGATIVE_INFINITY;
  const bottomSafe = fit.height - CARD_BOTTOM_INSET - cardPx - 2;

  return (
    <div
      ref={containerRef}
      data-testid="fallback-map"
      className="absolute inset-0 select-none overflow-hidden bg-[#F1EBDD] font-sans text-[#12211B]"
    >
      <svg
        role="img"
        aria-label={svgLabel}
        viewBox={viewBox}
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 block h-full w-full"
      >
        <style>{MAP_CSS}</style>
        <defs>
          <linearGradient id={ids.sea} gradientUnits="userSpaceOnUse" x1="0" y1="-1150" x2="0" y2="100">
            <stop offset="0" stopColor="#B9D4CF" />
            <stop offset="0.45" stopColor="#CFE3DF" />
            <stop offset="1" stopColor="#DFECE8" />
          </linearGradient>
          <radialGradient id={ids.glow} gradientUnits="userSpaceOnUse" cx="470" cy="250" r="640">
            <stop offset="0" stopColor="#FFF9EC" stopOpacity="0.72" />
            <stop offset="0.55" stopColor="#FFF9EC" stopOpacity="0.26" />
            <stop offset="1" stopColor="#FFF9EC" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={ids.route} gradientUnits="userSpaceOnUse" x1="140" y1="40" x2="840" y2="640">
            <stop offset="0" stopColor="#F4794A" />
            <stop offset="1" stopColor="#EE5B28" />
          </linearGradient>
          <pattern
            id={ids.dots}
            width="22"
            height="22"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(28)"
          >
            <circle cx="2" cy="2" r="1" fill="#8A7C63" fillOpacity="0.15" />
          </pattern>
          <filter id={ids.shadow} x="-80%" y="-80%" width="260%" height="260%">
            <feDropShadow dx="0" dy="3" stdDeviation="3.2" floodColor="#12211B" floodOpacity="0.3" />
          </filter>
          <clipPath id={ids.land} clipPathUnits="userSpaceOnUse">
            <path d={LAND_PATH} />
          </clipPath>
        </defs>

        <SchematicBackdrop
          seaId={ids.sea}
          landId={ids.land}
          glowId={ids.glow}
          dotsId={ids.dots}
          safeAboveY={safeAboveY}
        />

        {/* Route / direct connection */}
        {geometry ? (
          <g key={routeKey}>
            <path
              d={geometry.path}
              fill="none"
              stroke="#153F35"
              strokeOpacity={0.1}
              strokeWidth={18}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d={geometry.path}
              fill="none"
              stroke="#FFFDF9"
              strokeWidth={11}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              className="rk-map-draw"
              style={{ "--rk-len": Math.ceil(geometry.length + 30) } as CSSProperties}
              d={geometry.path}
              fill="none"
              stroke={`url(#${ids.route})`}
              strokeWidth={6}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              className="rk-map-flow"
              d={geometry.path}
              fill="none"
              stroke="#FFE3D5"
              strokeOpacity={0.92}
              strokeWidth={2.2}
              strokeLinecap="round"
              strokeDasharray="1 24"
            />
            {geometry.dots.map((dot, index) => (
              <g key={`dot-${index}`}>
                <circle cx={dot.x} cy={dot.y} r={6.8} fill="#FFFDF9" />
                <circle cx={dot.x} cy={dot.y} r={3.6} fill="#F26B3A" />
              </g>
            ))}
          </g>
        ) : directArc ? (
          <g key={routeKey}>
            <path
              d={directArc}
              fill="none"
              stroke="#153F35"
              strokeOpacity={0.08}
              strokeWidth={16}
              strokeLinecap="round"
            />
            <path
              d={directArc}
              fill="none"
              stroke="#FFFDF9"
              strokeOpacity={0.88}
              strokeWidth={9}
              strokeLinecap="round"
            />
            <path
              className="rk-map-flow-direct"
              d={directArc}
              fill="none"
              stroke="#F26B3A"
              strokeOpacity={0.95}
              strokeWidth={4.6}
              strokeLinecap="round"
              strokeDasharray="5 13"
            />
          </g>
        ) : null}

        {/* Origin marker (deep forest dot) */}
        <circle
          className="rk-map-pulse"
          cx={originPoint.x}
          cy={originPoint.y}
          r={19}
          fill="none"
          stroke="#153F35"
          strokeWidth={3}
        />
        <g filter={`url(#${ids.shadow})`}>
          <circle cx={originPoint.x} cy={originPoint.y} r={19} fill="#FFFDF9" />
          <circle cx={originPoint.x} cy={originPoint.y} r={12.5} fill="#153F35" />
          <circle cx={originPoint.x} cy={originPoint.y} r={4} fill="#FFFDF9" fillOpacity={0.95} />
        </g>

        {/* Destination marker (coral pin, tip on the exact point) */}
        <g
          transform={`translate(${destinationPoint.x} ${destinationPoint.y})`}
          filter={`url(#${ids.shadow})`}
        >
          <path d={PIN_PATH} fill="#F26B3A" stroke="#FFFDF9" strokeWidth={4.2} strokeLinejoin="round" />
          <circle cx={0} cy={-35} r={6.3} fill="#FFFDF9" />
        </g>
      </svg>

      {/* HTML overlays: crisp endpoint labels, status badge, legend, summary card */}
      <div className="pointer-events-none absolute inset-0 z-10">
        <EndpointLabels
          fit={fit}
          originPoint={originPoint}
          destinationPoint={destinationPoint}
          originName={origin.name}
          destinationName={destination.name}
          bottomSafe={bottomSafe}
        />

        <div data-overlay="badge" className="absolute left-3 top-3 sm:left-4 sm:top-4">
          <MapModeBadge variant={mode === "unavailable" ? "unavailable" : "schematic"} />
        </div>

        <div data-overlay="legend" className="absolute right-3 top-3 hidden sm:right-4 sm:top-4 sm:block">
          <MapLegend />
        </div>

        <div data-overlay="card" className="absolute inset-x-3 bottom-3 sm:inset-x-4 sm:bottom-4">
          <div ref={cardRef} className="pointer-events-auto">
            <RouteSummaryCard origin={origin} destination={destination} route={route} />
          </div>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Static schematic backdrop                                                 */
/* -------------------------------------------------------------------------- */

interface BackdropProps {
  seaId: string;
  landId: string;
  glowId: string;
  dotsId: string;
  /** Core-space y above which decorations would sit behind the status badge. */
  safeAboveY: number;
}

/** Top edge (core units) of the Kepulauan Seribu cluster + its caption. */
const ISLAND_CLUSTER_TOP = -274;
/** Top edge (core units) of the compass "N" caption. */
const COMPASS_TOP = COMPASS.cy - COMPASS.radius - 24;

export const SchematicBackdrop = memo(function SchematicBackdrop({
  seaId,
  landId,
  glowId,
  dotsId,
  safeAboveY,
}: BackdropProps) {
  const showIslands = ISLAND_CLUSTER_TOP > safeAboveY;
  const showCompass = COMPASS_TOP > safeAboveY;

  return (
    <g>
      {/* Open sea */}
      <rect x={-4200} y={-4200} width={8400} height={8400} fill={`url(#${seaId})`} />

      {/* Swells + bay wave ticks */}
      {SWELL_PATHS.map((swell, index) => (
        <path
          key={`swell-${index}`}
          d={swell.d}
          fill="none"
          stroke="#FFFFFF"
          strokeOpacity={swell.opacity}
          strokeWidth={swell.width}
          strokeLinecap="round"
        />
      ))}
      {BAY_WAVE_PATHS.map((d, index) => (
        <path
          key={`bay-wave-${index}`}
          d={d}
          fill="none"
          stroke="#FFFFFF"
          strokeOpacity={0.62}
          strokeWidth={2}
          strokeLinecap="round"
        />
      ))}

      {/* Islands far north (only visible in tall containers) */}
      {showIslands
        ? ISLAND_PATHS.map((d, index) => (
            <path
              key={`island-${index}`}
              d={d}
              fill="#ECE5D5"
              stroke="#C9BFA9"
              strokeWidth={1.6}
              strokeLinejoin="round"
            />
          ))
        : null}

      {/* Shore foam lines in the water, just off the coast */}
      <path
        d={COASTLINE_PATH}
        transform="translate(0 -15)"
        fill="none"
        stroke="#FFFFFF"
        strokeOpacity={0.26}
        strokeWidth={1.8}
        strokeLinecap="round"
      />
      <path
        d={COASTLINE_PATH}
        transform="translate(0 -7)"
        fill="none"
        stroke="#FFFFFF"
        strokeOpacity={0.5}
        strokeWidth={2.4}
        strokeLinecap="round"
      />

      {/* Land + everything clipped to it */}
      <path d={LAND_PATH} fill="#F1EBDD" />
      <g clipPath={`url(#${landId})`}>
        {REGION_SHAPES.map((region) => (
          <path key={region.key} d={region.path} fill={region.fill} />
        ))}

        {/* Paper grain + warm focal glow */}
        <rect x={-1800} y={-520} width={4200} height={3300} fill={`url(#${dotsId})`} />
        <rect x={-1800} y={-520} width={4200} height={3300} fill={`url(#${glowId})`} />

        {/* Rivers */}
        <g fill="none" stroke="#9FC6C0" strokeLinecap="round" strokeLinejoin="round">
          {RIVER_PATHS.map((river, index) => (
            <path
              key={`river-${index}`}
              d={river.d}
              strokeOpacity={river.opacity}
              strokeWidth={river.width}
            />
          ))}
        </g>

        {/* Hill contours in Bogor */}
        <g fill="none" stroke="#C5BAA2" strokeOpacity={0.72} strokeWidth={1.8}>
          {HILL_CONTOUR_PATHS.map((d, index) => (
            <path key={`contour-${index}`} d={d} />
          ))}
        </g>

        {/* Southern hill ridges (bleed beneath the core) */}
        {RIDGE_PATHS.map((ridge, index) => (
          <path key={`ridge-${index}`} d={ridge.d} fill={ridge.fill} />
        ))}

        {/* Toll roads */}
        <g fill="none" stroke="#C4B499" strokeOpacity={0.62} strokeLinecap="round" strokeLinejoin="round">
          {ROAD_PATHS.map((road, index) => (
            <path key={`road-${index}`} d={road.d} strokeWidth={road.width} />
          ))}
        </g>

        {/* Rail lines */}
        <g
          fill="none"
          stroke="#153F35"
          strokeOpacity={0.17}
          strokeWidth={2.1}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {RAIL_PATHS.map((d, index) => (
            <path key={`rail-${index}`} d={d} />
          ))}
        </g>
        {STATION_POINTS.map((station, index) => (
          <circle
            key={`station-${index}`}
            cx={station.x}
            cy={station.y}
            r={4.4}
            fill="#F6F2EA"
            fillOpacity={0.95}
            stroke="#153F35"
            strokeOpacity={0.36}
            strokeWidth={1.8}
          />
        ))}
      </g>

      {/* Coastline edge */}
      <path
        d={COASTLINE_PATH}
        fill="none"
        stroke="#D5C8AF"
        strokeOpacity={0.95}
        strokeWidth={2.2}
        strokeLinecap="round"
      />

      {/* Region boundaries: soft highlight underlay, then hairline */}
      <g
        fill="none"
        stroke="#FBF8F1"
        strokeOpacity={0.62}
        strokeWidth={5.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {BOUNDARY_PATHS.map((d, index) => (
          <path key={`boundary-under-${index}`} d={d} />
        ))}
      </g>
      <g
        fill="none"
        stroke="#CDC2AC"
        strokeOpacity={0.95}
        strokeWidth={1.7}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {BOUNDARY_PATHS.map((d, index) => (
          <path key={`boundary-${index}`} d={d} />
        ))}
      </g>

      {/* Labels */}
      {SCHEMATIC_LABELS.map((label) => {
        // Sea captions north of the core are dropped when they would tuck
        // under the status badge in short containers.
        if (label.y < 0 && label.y - label.size * 0.9 < safeAboveY) return null;
        const isRegion = label.tone === "region";
        return (
          <text
            key={label.text}
            x={label.x}
            y={label.y}
            textAnchor={label.anchor ?? "middle"}
            fontSize={label.size}
            fontWeight={isRegion ? 600 : 500}
            letterSpacing={label.letterSpacing}
            className={isRegion ? undefined : "font-mono"}
            fill={isRegion ? "#54635C" : "#3F6E66"}
            fillOpacity={isRegion ? 0.74 : label.tone === "bay" ? 0.62 : 0.46}
            stroke={isRegion ? "#F3EEE1" : undefined}
            strokeOpacity={isRegion ? 0.85 : undefined}
            strokeWidth={isRegion ? 7 : undefined}
            strokeLinejoin="round"
            paintOrder="stroke"
          >
            {label.text}
          </text>
        );
      })}

      {/* Compass rose in the northern sea */}
      {showCompass ? (
        <g>
          <circle
            cx={COMPASS.cx}
            cy={COMPASS.cy}
            r={COMPASS.radius}
            fill="#FFFDF9"
            fillOpacity={0.38}
            stroke="#3F6E66"
            strokeOpacity={0.4}
            strokeWidth={1.5}
          />
          <path
            d={`M ${COMPASS.cx} ${COMPASS.cy - COMPASS.radius + 5} L ${COMPASS.cx + 5.5} ${COMPASS.cy + 1} L ${COMPASS.cx} ${COMPASS.cy - 4} L ${COMPASS.cx - 5.5} ${COMPASS.cy + 1} Z`}
            fill="#153F35"
            fillOpacity={0.6}
          />
          <path
            d={`M ${COMPASS.cx} ${COMPASS.cy + COMPASS.radius - 5} L ${COMPASS.cx + 5.5} ${COMPASS.cy + 1} L ${COMPASS.cx} ${COMPASS.cy - 4} L ${COMPASS.cx - 5.5} ${COMPASS.cy + 1} Z`}
            fill="#3F6E66"
            fillOpacity={0.22}
          />
          <text
            x={COMPASS.cx}
            y={COMPASS.cy - COMPASS.radius - 10}
            textAnchor="middle"
            className="font-mono"
            fontSize={13}
            fontWeight={500}
            letterSpacing={2}
            fill="#3F6E66"
            fillOpacity={0.7}
          >
            N
          </text>
        </g>
      ) : null}
    </g>
  );
});

/* -------------------------------------------------------------------------- */
/*  Endpoint labels (HTML, clamped so they never clip)                        */
/* -------------------------------------------------------------------------- */

type LabelSide = "above" | "below";
type LabelAlign = "left" | "center" | "right";

function labelAlign(fx: number): LabelAlign {
  if (fx < 0.3) return "left";
  if (fx > 0.7) return "right";
  return "center";
}

function labelStyles(
  fx: number,
  fy: number,
  side: LabelSide,
  gap: number,
  align: LabelAlign,
): { wrapper: CSSProperties; inner: CSSProperties } {
  const inner: CSSProperties = {
    position: "absolute",
    ...(side === "above" ? { bottom: gap } : { top: gap }),
  };
  if (align === "center") {
    inner.left = 0;
    inner.transform = "translateX(-50%)";
  } else if (align === "left") {
    inner.left = -10;
  } else {
    inner.right = -10;
  }
  return {
    wrapper: { position: "absolute", left: `${fx * 100}%`, top: `${fy * 100}%`, width: 0, height: 0 },
    inner,
  };
}

function EndpointPill({
  kind,
  name,
  wrapperStyle,
  innerStyle,
}: {
  kind: "origin" | "destination";
  name: string;
  wrapperStyle: CSSProperties;
  innerStyle: CSSProperties;
}) {
  const isOrigin = kind === "origin";
  return (
    <div aria-hidden="true" data-endpoint={kind} style={wrapperStyle} className="pointer-events-none">
      <span
        style={innerStyle}
        className={[
          "inline-flex max-w-[190px] items-center gap-1.5 whitespace-nowrap rounded-full border border-[#E4DDD1]/80 bg-[#FFFDF9]/[0.96]",
          "py-1 pl-2 pr-2.5 shadow-[0_6px_18px_-8px_rgba(18,33,27,0.55)] backdrop-blur-sm",
        ].join(" ")}
      >
        <span
          className={[
            "h-1.5 w-1.5 shrink-0 rounded-full",
            isOrigin ? "bg-[#153F35]" : "bg-[#F26B3A]",
          ].join(" ")}
        />
        <span
          className={[
            "shrink-0 font-mono text-[9px] font-medium uppercase leading-none tracking-[0.12em]",
            isOrigin ? "text-[#5F6E67]" : "text-[#B94A1C]",
          ].join(" ")}
        >
          {isOrigin ? "From" : "To"}
        </span>
        <span className="block min-w-0 max-w-[118px] truncate text-[11.5px] font-semibold leading-none tracking-[-0.01em] text-[#12211B]">
          {name}
        </span>
      </span>
    </div>
  );
}

interface EndpointLabelsProps {
  fit: MapFit;
  originPoint: Point;
  destinationPoint: Point;
  originName: string;
  destinationName: string;
  /** Viewport y (px) above which endpoint pills must stay so the summary card never covers them. */
  bottomSafe: number;
}

const LABEL_HEIGHT = 28;
const TOP_SAFE = 72;

function clampLabelSide(
  side: LabelSide,
  yPx: number,
  gapAbove: number,
  gapBelow: number,
  safeBottom: number,
): LabelSide {
  const fitsAbove = yPx - gapAbove - LABEL_HEIGHT >= TOP_SAFE;
  const fitsBelow = yPx + gapBelow + LABEL_HEIGHT <= safeBottom;
  if (side === "above") return fitsAbove || !fitsBelow ? "above" : "below";
  return fitsBelow || !fitsAbove ? "below" : "above";
}

function EndpointLabels({
  fit,
  originPoint,
  destinationPoint,
  originName,
  destinationName,
  bottomSafe,
}: EndpointLabelsProps) {
  const origin = toViewFraction(originPoint, fit);
  const destination = toViewFraction(destinationPoint, fit);

  const measured = fit.measured && fit.width > 0 && fit.height > 0;
  const width = measured ? fit.width : 360;
  const height = measured ? fit.height : 380;
  const scale = fitScale(fit);
  const safeBottom =
    bottomSafe > 0 ? bottomSafe : height - (FALLBACK_CARD_HEIGHT + CARD_BOTTOM_INSET + 8);

  const originPxY = origin.fy * height;
  const destinationPxY = destination.fy * height;
  const pointsAreClose =
    Math.hypot((destination.fx - origin.fx) * width, (destination.fy - origin.fy) * height) < 78;

  const originRingPx = 20 * scale;
  const destinationPinPx = 56 * scale;
  const originGapAbove = Math.max(20, originRingPx + 8);
  const originGapBelow = Math.max(16, originRingPx + 6);
  const destinationGapAbove = Math.max(26, destinationPinPx + 8);
  const destinationGapBelow = 14;

  const preferredOrigin: LabelSide =
    pointsAreClose || originPxY < 104 ? "below" : "above";
  const preferredDestination: LabelSide = destinationPxY < 112 ? "below" : "above";

  let originSide = clampLabelSide(
    preferredOrigin,
    originPxY,
    originGapAbove,
    originGapBelow,
    safeBottom,
  );
  let destinationSide = clampLabelSide(
    preferredDestination,
    destinationPxY,
    destinationGapAbove,
    destinationGapBelow,
    safeBottom,
  );

  if (pointsAreClose && originSide === destinationSide) {
    const altOrigin: LabelSide = originSide === "below" ? "above" : "below";
    const altOriginFits =
      altOrigin === "above"
        ? originPxY - originGapAbove - LABEL_HEIGHT >= TOP_SAFE
        : originPxY + originGapBelow + LABEL_HEIGHT <= safeBottom;
    if (altOriginFits) {
      originSide = altOrigin;
    } else {
      const altDestination: LabelSide = destinationSide === "below" ? "above" : "below";
      const altDestinationFits =
        altDestination === "above"
          ? destinationPxY - destinationGapAbove - LABEL_HEIGHT >= TOP_SAFE
          : destinationPxY + destinationGapBelow + LABEL_HEIGHT <= safeBottom;
      if (altDestinationFits) destinationSide = altDestination;
    }
  }

  const originGap = originSide === "above" ? originGapAbove : originGapBelow;
  const destinationGap =
    destinationSide === "above" ? destinationGapAbove : destinationGapBelow;

  const originLayout = labelStyles(
    origin.fx,
    origin.fy,
    originSide,
    originGap,
    labelAlign(origin.fx),
  );
  const destinationLayout = labelStyles(
    destination.fx,
    destination.fy,
    destinationSide,
    destinationGap,
    labelAlign(destination.fx),
  );

  return (
    <>
      <EndpointPill
        kind="origin"
        name={originName}
        wrapperStyle={originLayout.wrapper}
        innerStyle={originLayout.inner}
      />
      <EndpointPill
        kind="destination"
        name={destinationName}
        wrapperStyle={destinationLayout.wrapper}
        innerStyle={destinationLayout.inner}
      />
    </>
  );
}
