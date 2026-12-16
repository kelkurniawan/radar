"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";
import type { CommuterLocation, RouteOption } from "@/types/commute";
import { FallbackMap } from "./FallbackMap";
import { GoogleRouteMap } from "./GoogleRouteMap";
import { RouteMapLibre } from "./RouteMapLibre";

export interface MapPanelProps {
  origin: CommuterLocation;
  destination: CommuterLocation;
  route: RouteOption | null;
  options: readonly RouteOption[];
  onSelectRoute?: (id: string) => void;
}

/**
 * Renders the route map for the selected origin / destination / route.
 *
 * - NEXT_PUBLIC_GOOGLE_MAPS_API_KEY set -> live Google Maps, with automatic
 *   degradation to the schematic map if the API fails.
 * - Key unset (default) -> soft-style MapLibre map with real road geometry,
 *   degrading to the schematic map when tiles or WebGL are unavailable.
 */
export function MapPanel({ origin, destination, route, options, onSelectRoute }: MapPanelProps) {
  // Next.js inlines NEXT_PUBLIC_* variables at build time; read it directly.
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim();
  const label = `Map showing the route from ${origin.name} to ${destination.name}`;

  return (
    <div
      data-testid="map-panel"
      role="region"
      aria-label={label}
      className={[
        "relative h-full w-full min-h-[320px] overflow-hidden rounded-[24px] bg-[#F1EBDD] font-sans text-[#12211B]",
        "shadow-[0_28px_64px_-40px_rgba(18,33,27,0.55)]",
      ].join(" ")}
    >
      {apiKey ? (
        <MapErrorBoundary
          fallback={
            <FallbackMap
              origin={origin}
              destination={destination}
              route={route}
              mode="unavailable"
            />
          }
        >
          <GoogleRouteMap
            apiKey={apiKey}
            origin={origin}
            destination={destination}
            route={route}
          />
        </MapErrorBoundary>
      ) : (
        <RouteMapLibre
          origin={origin}
          destination={destination}
          options={options}
          route={route}
          onSelectRoute={onSelectRoute}
        />
      )}

      {/* Hairline inner ring so the map edge stays crisp over any background. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-30 rounded-[24px] ring-1 ring-inset ring-[#153F35]/[0.08]"
      />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Error boundary                                                            */
/* -------------------------------------------------------------------------- */

interface MapErrorBoundaryProps {
  fallback: ReactNode;
  children: ReactNode;
}

interface MapErrorBoundaryState {
  failed: boolean;
}

/** Catches any render-time failure in the Google view and shows the fallback. */
class MapErrorBoundary extends Component<MapErrorBoundaryProps, MapErrorBoundaryState> {
  state: MapErrorBoundaryState = { failed: false };

  static getDerivedStateFromError(): MapErrorBoundaryState {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    if (process.env.NODE_ENV !== "production") {
      console.warn("[MapPanel] Google Maps view crashed; showing the schematic fallback.", error, info.componentStack);
    }
  }

  render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
