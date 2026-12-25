"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Info } from "lucide-react";
import { ErrorBanner } from "@/components/ErrorBanner";
import { Hero } from "@/components/Hero";
import { MapPlaceholder } from "@/components/MapPlaceholder";
import { RouteList } from "@/components/RouteList";
import { SearchPanel, type InvalidField } from "@/components/SearchPanel";
import {
  defaultSelectionId,
  departureTimeFor,
  type DepartureKey,
  type SortKey,
} from "@/components/commuteMeta";
import { MapPanel } from "@/components/map/MapPanel";
import type {
  ApiErrorBody,
  CommuterLocation,
  QuickSample,
  RouteOption,
  RoutePlaceInput,
  RouteSearchRequest,
  RouteSearchResponse,
} from "@/types/commute";

export interface CommuterAppProps {
  initialResult: RouteSearchResponse;
  locations: readonly CommuterLocation[];
  samples: readonly QuickSample[];
  guideNotice?: string | null;
  initialRouteId?: string | null;
}

interface FieldState {
  text: string;
  selected: CommuterLocation | null;
}

function fieldFromLocation(location: CommuterLocation | undefined): FieldState {
  return location ? { text: location.name, selected: location } : { text: "", selected: null };
}

function isFilled(field: FieldState): boolean {
  return Boolean(field.selected) || field.text.trim().length > 0;
}

function fieldKey(field: FieldState): string {
  return field.selected?.id ?? field.text.trim().toLowerCase();
}

/** True when the current fields could produce a request (both filled and not the same point). */
function isResolvable(origin: FieldState, destination: FieldState): boolean {
  if (!isFilled(origin) || !isFilled(destination)) return false;
  return fieldKey(origin) !== fieldKey(destination);
}

function isLivePlace(location: CommuterLocation): boolean {
  return (
    location.source === "osm" ||
    location.source === "tomtom" ||
    location.id.startsWith("geo:")
  );
}

function toPlaceInput(location: CommuterLocation): RoutePlaceInput {
  return {
    id: location.id,
    name: location.name,
    area: location.area,
    region: location.region,
    province: location.province,
    category: location.category,
    lat: location.lat,
    lng: location.lng,
    description: location.description,
    address: location.address,
  };
}

function isSearchResponse(payload: unknown): payload is RouteSearchResponse {
  if (typeof payload !== "object" || payload === null) return false;
  const candidate = payload as Partial<Record<keyof RouteSearchResponse, unknown>>;
  return (
    Array.isArray(candidate.options) &&
    typeof candidate.origin === "object" &&
    candidate.origin !== null &&
    typeof candidate.destination === "object" &&
    candidate.destination !== null &&
    typeof candidate.metrics === "object" &&
    candidate.metrics !== null
  );
}

function readApiError(payload: unknown): ApiErrorBody["error"] | null {
  if (typeof payload !== "object" || payload === null) return null;
  const candidate = (payload as { error?: unknown }).error;
  if (typeof candidate !== "object" || candidate === null) return null;
  const { code, message, field } = candidate as {
    code?: unknown;
    message?: unknown;
    field?: unknown;
  };
  if (typeof code !== "string" || typeof message !== "string" || message.trim().length === 0) {
    return null;
  }
  const validField =
    field === "origin" || field === "destination" || field === "departureTime" || field === "request"
      ? field
      : undefined;
  return { code, message, field: validField };
}

export function CommuterApp({
  initialResult,
  locations,
  samples,
  guideNotice = null,
  initialRouteId = null,
}: CommuterAppProps) {
  const [origin, setOrigin] = useState<FieldState>(() => fieldFromLocation(initialResult.origin));
  const [destination, setDestination] = useState<FieldState>(() =>
    fieldFromLocation(initialResult.destination),
  );
  const [departureKey, setDepartureKey] = useState<DepartureKey>("now");
  const [result, setResult] = useState<RouteSearchResponse | null>(initialResult);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(() => {
    if (
      initialRouteId &&
      initialResult.options.some((option) => option.id === initialRouteId)
    ) {
      return initialRouteId;
    }
    return defaultSelectionId(initialResult.options);
  });
  const [sortKey, setSortKey] = useState<SortKey>("optimal");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invalidField, setInvalidField] = useState<InvalidField>(null);

  const abortRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);

  const locationsById = useMemo(
    () => new Map(locations.map((location) => [location.id, location])),
    [locations],
  );

  const selectedRoute = useMemo<RouteOption | null>(() => {
    if (!result) return null;
    return result.options.find((option) => option.id === selectedRouteId) ?? null;
  }, [result, selectedRouteId]);

  // Abort any in-flight request when the app unmounts and make late responses no-ops.
  useEffect(() => {
    return () => {
      requestIdRef.current += 1;
      abortRef.current?.abort();
    };
  }, []);

  const runSearch = useCallback(
    async (originField: FieldState, destinationField: FieldState, departure: DepartureKey) => {
      const fail = (field: "origin" | "destination", message: string) => {
        abortRef.current?.abort();
        abortRef.current = null;
        requestIdRef.current += 1;
        setIsLoading(false);
        setInvalidField(field);
        setError(message);
      };

      if (!isFilled(originField)) {
        fail("origin", "Tulis atau pilih titik asal dulu, ya.");
        return;
      }
      if (!isFilled(destinationField)) {
        fail("destination", "Tulis atau pilih tujuan dulu, ya.");
        return;
      }
      if (originField.selected && originField.selected.id === destinationField.selected?.id) {
        fail("destination", "Titik asal dan tujuan sama. Pilih salah satu yang berbeda.");
        return;
      }

      const body: RouteSearchRequest = {};
      if (originField.selected) {
        if (isLivePlace(originField.selected)) body.originPlace = toPlaceInput(originField.selected);
        else body.originId = originField.selected.id;
      } else {
        body.originQuery = originField.text.trim();
      }
      if (destinationField.selected) {
        if (isLivePlace(destinationField.selected)) {
          body.destinationPlace = toPlaceInput(destinationField.selected);
        } else {
          body.destinationId = destinationField.selected.id;
        }
      } else {
        body.destinationQuery = destinationField.text.trim();
      }
      const departureTime = departureTimeFor(departure);
      if (departureTime) body.departureTime = departureTime;

      setInvalidField(null);
      setError(null);

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const requestId = requestIdRef.current + 1;
      requestIdRef.current = requestId;
      setIsLoading(true);

      try {
        const response = await fetch("/api/routes/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: controller.signal,
          cache: "no-store",
        });

        let payload: unknown = null;
        try {
          payload = await response.json();
        } catch {
          payload = null;
        }

        // A newer request (or a reset) superseded this one: drop the stale response.
        if (requestId !== requestIdRef.current) return;

        if (!response.ok || !isSearchResponse(payload)) {
          const apiError = readApiError(payload);
          if (apiError?.field === "origin" || apiError?.field === "destination") {
            setInvalidField(apiError.field);
          }
          setError(apiError?.message ?? "Rute belum bisa dihitung. Coba lagi sebentar.");
          return;
        }

        setResult(payload);
        setDepartureKey(departure);
        setSelectedRouteId(defaultSelectionId(payload.options));
        setSortKey("optimal");
      } catch (caught) {
        if (requestId !== requestIdRef.current) return;
        if (caught instanceof DOMException && caught.name === "AbortError") return;
        setError("Koneksi terputus saat mencari rute. Periksa jaringan lalu coba lagi.");
      } finally {
        if (requestId === requestIdRef.current) {
          setIsLoading(false);
          if (abortRef.current === controller) abortRef.current = null;
        }
      }
    },
    [],
  );

  const clearFieldError = (field: "origin" | "destination") => {
    if (invalidField !== field) return;
    setInvalidField(null);
    setError(null);
  };

  const handleOriginChange = (text: string) => {
    setOrigin({ text, selected: null });
    clearFieldError("origin");
  };

  const handleDestinationChange = (text: string) => {
    setDestination({ text, selected: null });
    clearFieldError("destination");
  };

  const handleOriginSelect = (location: CommuterLocation) => {
    setOrigin({ text: location.name, selected: location });
    clearFieldError("origin");
  };

  const handleDestinationSelect = (location: CommuterLocation) => {
    setDestination({ text: location.name, selected: location });
    clearFieldError("destination");
  };

  const handleSwap = () => {
    setOrigin(destination);
    setDestination(origin);
    if (invalidField) {
      setInvalidField(null);
      setError(null);
    }
  };

  const handleDepartureChange = (key: DepartureKey) => {
    setDepartureKey(key);
    // Chips re-run the current search immediately, but only when the fields are usable.
    if (isResolvable(origin, destination)) {
      void runSearch(origin, destination, key);
    }
  };

  const handleSubmit = () => {
    void runSearch(origin, destination, departureKey);
  };

  const handleSampleSelect = (sample: QuickSample) => {
    const originLocation = locationsById.get(sample.originId);
    const destinationLocation = locationsById.get(sample.destinationId);
    const originField: FieldState = {
      text: originLocation?.name ?? sample.originId,
      selected: originLocation ?? null,
    };
    const destinationField: FieldState = {
      text: destinationLocation?.name ?? sample.destinationId,
      selected: destinationLocation ?? null,
    };
    setOrigin(originField);
    setDestination(destinationField);
    setInvalidField(null);
    void runSearch(originField, destinationField, departureKey);
  };

  const handleRetry = () => {
    void runSearch(origin, destination, departureKey);
  };

  return (
    <div data-testid="commuter-app" className="flex flex-1 flex-col">
      <Hero />

      {guideNotice ? (
        <section className="mx-auto w-full max-w-[1400px] px-3 sm:px-6 lg:px-8">
          <p
            data-testid="route-guide-notice"
            className="mt-3 flex items-start gap-2 rounded-[16px] border border-amber/60 bg-amber/15 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-ink/85"
          >
            <Info className="mt-0.5 size-3.5 shrink-0 text-amber" strokeWidth={2.4} aria-hidden="true" />
            <span className="min-w-0">{guideNotice}</span>
          </p>
        </section>
      ) : null}

      <section
        aria-label="Pencarian rute"
        className="mx-auto w-full max-w-[1400px] px-3 sm:px-6 lg:px-8"
      >
        <SearchPanel
          locations={locations}
          samples={samples}
          originText={origin.text}
          destinationText={destination.text}
          originSelectedId={origin.selected?.id ?? null}
          destinationSelectedId={destination.selected?.id ?? null}
          originAddress={origin.selected?.address ?? null}
          destinationAddress={destination.selected?.address ?? null}
          departureKey={departureKey}
          isLoading={isLoading}
          invalidField={invalidField}
          onOriginChange={handleOriginChange}
          onDestinationChange={handleDestinationChange}
          onOriginSelect={handleOriginSelect}
          onDestinationSelect={handleDestinationSelect}
          onSwap={handleSwap}
          onDepartureChange={handleDepartureChange}
          onSubmit={handleSubmit}
          onSampleSelect={handleSampleSelect}
        />
        {error ? <ErrorBanner message={error} isLoading={isLoading} onRetry={handleRetry} /> : null}
      </section>

      <div className="mx-auto mt-4 w-full max-w-[1400px] flex-1 px-3 pb-8 sm:mt-6 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:gap-6">
          <section aria-label="Daftar rute" className="order-2 min-w-0 lg:order-1 lg:col-span-7">
            <RouteList
              result={result}
              selectedRouteId={selectedRouteId}
              sortKey={sortKey}
              isLoading={isLoading}
              onSelectRoute={setSelectedRouteId}
              onSortChange={setSortKey}
            />
          </section>

          <aside aria-label="Peta rute" className="order-1 min-w-0 lg:order-2 lg:col-span-5">
            <div className="lg:sticky lg:top-6">
              {result ? (
                <div className="h-[380px] overflow-hidden rounded-[24px] border border-line bg-card shadow-panel sm:h-[460px] sm:rounded-[26px] lg:h-[calc(100vh-112px)] lg:min-h-[560px] lg:max-h-[820px]">
                  <MapPanel
                    origin={result.origin}
                    destination={result.destination}
                    route={selectedRoute}
                    options={result.options}
                    onSelectRoute={setSelectedRouteId}
                  />
                </div>
              ) : (
                <MapPlaceholder />
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
