"use client";

import { useEffect, useRef, useState } from "react";
import type { Map as MapLibreMap, Marker as MapLibreMarker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { LoaderCircle } from "lucide-react";
import { CATEGORY_ACCENT } from "@/content/guidebook/taxonomy";
import type { GuideCategory } from "@/types/guidebook";

export const GUIDE_MAP_STYLE_URL = "/map/soft-style.json";
export const GUIDE_MAP_WORKER_URL = "/maplibre-gl-worker.mjs";
const LOAD_TIMEOUT_MS = 10000;

export interface GuideMapPlace {
  slug: string;
  name: string;
  lat: number;
  lng: number;
  category: GuideCategory;
}

type MapStatus = "loading" | "ready" | "failed";

export interface GuideMapProps {
  places: GuideMapPlace[];
  selectedSlug?: string | null;
  onSelect?: (slug: string) => void;
  className?: string;
  lang?: "id" | "en";
}

const SCHEMATIC_BOUNDS = { minLat: -7.05, maxLat: -5.8, minLng: 106.15, maxLng: 107.55 };

function schematicPosition(lat: number, lng: number): { left: string; top: string } {
  const x = (lng - SCHEMATIC_BOUNDS.minLng) / (SCHEMATIC_BOUNDS.maxLng - SCHEMATIC_BOUNDS.minLng);
  const y = (SCHEMATIC_BOUNDS.maxLat - lat) / (SCHEMATIC_BOUNDS.maxLat - SCHEMATIC_BOUNDS.minLat);
  const clamp = (value: number) => Math.min(96, Math.max(4, value * 100));
  return { left: `${clamp(x)}%`, top: `${clamp(y)}%` };
}

function GuideSchematicMap({
  places,
  selectedSlug,
  onSelect,
  lang = "id",
}: {
  places: GuideMapPlace[];
  selectedSlug?: string | null;
  onSelect?: (slug: string) => void;
  lang?: "id" | "en";
}) {
  return (
    <div
      data-testid="guide-map-schematic"
      data-status="schematic"
      className="relative h-full w-full overflow-hidden bg-[#eef3ee]"
      style={{
        backgroundImage:
          "linear-gradient(rgba(21,63,53,0.07) 1px, transparent 1px), linear-gradient(90deg, rgba(21,63,53,0.07) 1px, transparent 1px)",
        backgroundSize: "42px 42px",
      }}
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_55%_45%,rgba(62,142,120,0.14),transparent_60%)]" />
      {places.map((place) => {
        const accent = CATEGORY_ACCENT[place.category];
        const selected = selectedSlug === place.slug;
        return (
          <button
            key={place.slug}
            type="button"
            data-testid="guide-marker"
            data-slug={place.slug}
            aria-label={place.name}
            aria-pressed={selected}
            onClick={() => onSelect?.(place.slug)}
            title={place.name}
            className={[
              "absolute z-10 inline-flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white text-[10px] font-black text-white shadow-md transition-transform duration-150 hover:scale-110",
              selected ? "size-8 ring-2 ring-forest" : "size-6",
            ].join(" ")}
            style={{ ...schematicPosition(place.lat, place.lng), backgroundColor: accent.color }}
          >
            {place.name.slice(0, 1).toUpperCase()}
          </button>
        );
      })}
      <p className="absolute bottom-2 left-2 rounded-full bg-card/90 px-2.5 py-1 text-[10px] font-semibold text-muted">
        {lang === "en"
          ? "Schematic view — map tiles unavailable"
          : "Tampilan skematis — tile peta tidak tersedia"}
      </p>
    </div>
  );
}

export function GuideMap({
  places,
  selectedSlug = null,
  onSelect,
  className = "",
  lang = "id",
}: GuideMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const maplibreRef = useRef<typeof import("maplibre-gl") | null>(null);
  const markersRef = useRef<Map<string, MapLibreMarker>>(new Map());
  const placesRef = useRef(places);
  const onSelectRef = useRef(onSelect);
  const [status, setStatus] = useState<MapStatus>("loading");
  placesRef.current = places;
  onSelectRef.current = onSelect;

  useEffect(() => {
    let cancelled = false;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (timeoutId) clearTimeout(timeoutId);
      for (const marker of markersRef.current.values()) marker.remove();
      markersRef.current.clear();
      mapRef.current?.remove();
      mapRef.current = null;
    };

    const init = async () => {
      try {
        const maplibre = await import("maplibre-gl");
        if (cancelled || !containerRef.current) return;
        maplibreRef.current = maplibre;
        maplibre.setWorkerUrl(GUIDE_MAP_WORKER_URL);
        const map = new maplibre.Map({
          container: containerRef.current,
          style: GUIDE_MAP_STYLE_URL,
          center: [106.86, -6.36],
          zoom: 9.4,
          minZoom: 7,
          maxZoom: 17,
          pitch: 0,
          bearing: 0,
          attributionControl: false,
        });
        mapRef.current = map;

        timeoutId = setTimeout(() => {
          if (!cancelled) setStatus((prev) => (prev === "ready" ? prev : "failed"));
        }, LOAD_TIMEOUT_MS);

        map.on("load", () => {
          if (cancelled) return;
          if (timeoutId) clearTimeout(timeoutId);
          map.addControl(new maplibre.NavigationControl({ showCompass: false }), "top-right");
          map.addControl(
            new maplibre.AttributionControl({ compact: true }),
            "top-right",
          );
          const points = placesRef.current;
          if (points.length === 1) {
            map.jumpTo({ center: [points[0].lng, points[0].lat], zoom: 13 });
          } else if (points.length > 1) {
            const bounds = new maplibre.LngLatBounds();
            for (const point of points) bounds.extend([point.lng, point.lat]);
            map.fitBounds(bounds, { padding: 56, maxZoom: 12.5, duration: 0 });
          }
          setStatus("ready");
        });

        map.on("error", () => {
          if (!cancelled) setStatus((prev) => (prev === "ready" ? prev : "failed"));
        });
      } catch {
        if (!cancelled) setStatus("failed");
      }
    };

    void init();

    return () => {
      cancelled = true;
      cleanup();
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const maplibre = maplibreRef.current;
    if (!map || !maplibre) return;

    for (const marker of markersRef.current.values()) marker.remove();
    markersRef.current.clear();

    for (const place of places) {
      const accent = CATEGORY_ACCENT[place.category];
      const selected = selectedSlug === place.slug;
      const element = document.createElement("button");
      element.type = "button";
      element.dataset.testid = "guide-marker";
      element.dataset.slug = place.slug;
      element.setAttribute("aria-label", place.name);
      element.setAttribute("aria-pressed", selected ? "true" : "false");
      element.className = "maplibregl-marker";
      element.style.cssText = [
        "display:inline-flex",
        "align-items:center",
        "justify-content:center",
        "width:" + (selected ? "34px" : "26px"),
        "height:" + (selected ? "34px" : "26px"),
        "border-radius:9999px",
        "border:2px solid #fff",
        "background:" + accent.color,
        "color:#fff",
        "font:800 11px/1 system-ui,sans-serif",
        "cursor:pointer",
        "box-shadow:0 4px 12px rgba(18,33,27,0.28)",
        selected ? "outline:2px solid #153f35;outline-offset:2px" : "",
      ]
        .filter(Boolean)
        .join(";");
      element.textContent = place.name.slice(0, 1).toUpperCase();
      element.addEventListener("click", () => onSelectRef.current?.(place.slug));
      const marker = new maplibre.Marker({ element, anchor: "center" })
        .setLngLat([place.lng, place.lat])
        .addTo(map);
      markersRef.current.set(place.slug, marker);
    }
  }, [places, selectedSlug, status]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || status !== "ready" || !selectedSlug) return;
    const selected = places.find((place) => place.slug === selectedSlug);
    if (selected) map.panTo([selected.lng, selected.lat], { duration: 350 });
  }, [selectedSlug, places, status]);

  if (status === "failed") {
    return (
      <div data-testid="guide-map" data-status="failed" className={`overflow-hidden ${className}`}>
        <GuideSchematicMap
          places={places}
          selectedSlug={selectedSlug}
          onSelect={onSelect}
          lang={lang}
        />
      </div>
    );
  }

  return (
    <div
      data-testid="guide-map"
      data-status={status}
      className={`relative overflow-hidden bg-sand ${className}`}
    >
      <div ref={containerRef} className="h-full w-full" />
      {status === "loading" ? (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-2 bg-sand/80 text-[12px] font-semibold text-muted">
          <LoaderCircle className="size-4 animate-spin" strokeWidth={2.2} aria-hidden="true" />
          {lang === "en" ? "Loading map…" : "Memuat peta…"}
        </div>
      ) : null}
    </div>
  );
}
