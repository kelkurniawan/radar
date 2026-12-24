"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from "react";
import { Check, ChevronDown, LoaderCircle } from "lucide-react";
import { CATEGORY_ICONS } from "@/components/visuals";
import { formatAddress, hasAddressParts, parseIndonesianQuery } from "@/lib/address/indonesian";
import type { CommuterLocation } from "@/types/commute";

const MAX_MATCHES = 7;
const MAX_REMOTE = 10;
const REMOTE_DEBOUNCE_MS = 220;
const MIN_REMOTE_QUERY = 2;
const REMOTE_CACHE_MAX = 60;

interface LocationComboboxProps {
  /** Stable prefix for DOM ids, e.g. "origin" → input id "origin-input". */
  id: string;
  label: string;
  placeholder: string;
  value: string;
  selectedId: string | null;
  locations: readonly CommuterLocation[];
  tone: "origin" | "destination";
  inputTestId: string;
  invalid?: boolean;
  onChange: (text: string) => void;
  onSelect: (location: CommuterLocation) => void;
}

interface IndexedLocation {
  location: CommuterLocation;
  name: string;
  area: string;
  region: string;
  aliases: string[];
}

interface RemoteSearchState {
  query: string;
  results: CommuterLocation[];
  isSearching: boolean;
  degraded: boolean;
  attribution: string;
}

const IDLE_REMOTE: RemoteSearchState = {
  query: "",
  results: [],
  isSearching: false,
  degraded: false,
  attribution: "",
};

interface CachedRemoteLookup {
  results: CommuterLocation[];
  degraded: boolean;
  attribution: string;
}

function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Weight tuple: [exact/prefix, word-prefix, contains]. Returns 0 when the query does not match. */
function scoreField(haystack: string, query: string, weights: readonly [number, number, number]): number {
  if (!haystack) return 0;
  if (haystack === query) return weights[0];
  if (haystack.startsWith(query)) return weights[0] - 5;
  if (haystack.split(" ").some((word) => word.startsWith(query))) return weights[1];
  if (haystack.includes(query)) return weights[2];
  const tokens = query.split(" ");
  if (tokens.length > 1 && tokens.every((token) => haystack.includes(token))) return weights[2] - 4;
  return 0;
}

function matchLocations(index: readonly IndexedLocation[], rawQuery: string): CommuterLocation[] {
  const query = normalizeText(rawQuery);

  if (!query) {
    return index.slice(0, MAX_MATCHES).map((entry) => entry.location);
  }

  const scored: { location: CommuterLocation; score: number }[] = [];

  for (const entry of index) {
    let best = scoreField(entry.name, query, [110, 96, 72]);
    for (const alias of entry.aliases) {
      best = Math.max(best, scoreField(alias, query, [94, 82, 62]));
    }
    best = Math.max(best, scoreField(entry.area, query, [66, 56, 48]));
    best = Math.max(best, scoreField(entry.region, query, [52, 44, 36]));
    if (best > 0) scored.push({ location: entry.location, score: best });
  }

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      a.location.name.length - b.location.name.length ||
      a.location.name.localeCompare(b.location.name),
  );

  return scored.slice(0, MAX_MATCHES).map((item) => item.location);
}

function isRemoteLocation(location: CommuterLocation): boolean {
  return (
    location.source === "osm" ||
    location.source === "tomtom" ||
    location.id.startsWith("geo:")
  );
}

/** The OSM alternative name the user actually typed, when the place is listed under another name. */
function typedAltName(location: CommuterLocation, rawQuery: string): string | undefined {
  const tokens = normalizeText(parseIndonesianQuery(rawQuery).street)
    .split(" ")
    .filter((token) => token.length >= 2 && token !== "jalan");
  if (tokens.length === 0) return undefined;

  const name = normalizeText(location.name);
  if (tokens.every((token) => name.includes(token))) return undefined;

  return location.aliases.find((alias) => {
    const text = normalizeText(alias);
    return tokens.every((token) => text.includes(token));
  });
}

export function LocationCombobox({
  id,
  label,
  placeholder,
  value,
  selectedId,
  locations,
  tone,
  inputTestId,
  invalid = false,
  onChange,
  onSelect,
}: LocationComboboxProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [remote, setRemote] = useState<RemoteSearchState>(IDLE_REMOTE);
  const inputRef = useRef<HTMLInputElement>(null);
  const skipQueryRef = useRef<string | null>(null);
  const remoteCacheRef = useRef<Map<string, CachedRemoteLookup>>(new Map());

  const inputId = `${id}-input`;
  const labelId = `${id}-label`;
  const listboxId = `${id}-listbox`;
  const optionId = (index: number) => `${id}-option-${index}`;
  const isOrigin = tone === "origin";

  const index = useMemo<IndexedLocation[]>(
    () =>
      locations.map((location) => ({
        location,
        name: normalizeText(location.name),
        area: normalizeText(location.area),
        region: normalizeText(location.region),
        aliases: location.aliases.map(normalizeText).filter(Boolean),
      })),
    [locations],
  );

  const curatedMatches = useMemo(() => matchLocations(index, value), [index, value]);

  // Live lookup across Indonesia (TomTom when enabled, OpenStreetMap fallback).
  useEffect(() => {
    const query = value.trim();
    const selectedCurated = selectedId
      ? locations.find((location) => location.id === selectedId)
      : undefined;
    const alreadySelected = Boolean(
      selectedCurated && normalizeText(selectedCurated.name) === normalizeText(query),
    );
    if (
      !isOpen ||
      query.length < MIN_REMOTE_QUERY ||
      alreadySelected ||
      query === skipQueryRef.current
    ) {
      setRemote(IDLE_REMOTE);
      return;
    }

    const cacheKey = normalizeText(query);
    const cached = remoteCacheRef.current.get(cacheKey);
    if (cached) {
      setRemote({
        query,
        results: cached.results,
        isSearching: false,
        degraded: cached.degraded,
        attribution: cached.attribution,
      });
      return;
    }

    const controller = new AbortController();
    setRemote({ query, results: [], isSearching: true, degraded: false, attribution: "" });

    const timer = setTimeout(async () => {
      try {
        const response = await fetch(
          `/api/locations/search?q=${encodeURIComponent(query)}&limit=${MAX_REMOTE}`,
          { signal: controller.signal },
        );
        if (!response.ok) throw new Error("lookup failed");
        const payload = (await response.json()) as {
          results?: CommuterLocation[];
          degraded?: boolean;
          attribution?: string;
        };
        if (controller.signal.aborted) return;
        const results = Array.isArray(payload.results) ? payload.results : [];
        const attribution = typeof payload.attribution === "string" ? payload.attribution : "";
        const store = remoteCacheRef.current;
        if (store.size >= REMOTE_CACHE_MAX) {
          const oldest = store.keys().next();
          if (!oldest.done) store.delete(oldest.value);
        }
        store.set(cacheKey, {
          results,
          degraded: payload.degraded === true,
          attribution,
        });
        setRemote({
          query,
          results,
          isSearching: false,
          degraded: payload.degraded === true,
          attribution,
        });
      } catch (error: unknown) {
        if (controller.signal.aborted) return;
        if (error instanceof DOMException && error.name === "AbortError") return;
        setRemote({ query, results: [], isSearching: false, degraded: true, attribution: "" });
      }
    }, REMOTE_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [value, isOpen, selectedId, locations]);

  const matches = useMemo(() => {
    if (value.trim().length < MIN_REMOTE_QUERY) return curatedMatches;
    const names = new Set(curatedMatches.map((location) => normalizeText(location.name)));
    const extra = remote.results.filter(
      (location) => !names.has(normalizeText(location.name)),
    );
    return [...curatedMatches, ...extra].slice(0, MAX_MATCHES + MAX_REMOTE);
  }, [curatedMatches, remote.results, value]);

  // Clamp the highlight in case the match list shrank since the last keypress.
  const safeActiveIndex =
    matches.length === 0 ? -1 : Math.min(Math.max(activeIndex, 0), matches.length - 1);
  const activeOptionId =
    isOpen && safeActiveIndex >= 0 ? optionId(safeActiveIndex) : undefined;

  const openWithSelection = () => {
    const selectedIndex = matches.findIndex((location) => location.id === selectedId);
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
    setIsOpen(true);
  };

  const selectLocation = (location: CommuterLocation | undefined) => {
    if (!location) return;
    skipQueryRef.current = location.name;
    onSelect(location);
    setIsOpen(false);
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    skipQueryRef.current = null;
    onChange(event.target.value);
    setIsOpen(true);
    setActiveIndex(0);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setActiveIndex(matches.length > 0 ? 0 : -1);
        return;
      }
      if (matches.length > 0) setActiveIndex((safeActiveIndex + 1) % matches.length);
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setActiveIndex(matches.length > 0 ? matches.length - 1 : -1);
        return;
      }
      if (matches.length > 0) {
        setActiveIndex((safeActiveIndex - 1 + matches.length) % matches.length);
      }
      return;
    }

    if (event.key === "Enter") {
      // Pick the highlighted suggestion; with the list closed (or empty) Enter submits the form.
      if (isOpen && safeActiveIndex >= 0) {
        event.preventDefault();
        selectLocation(matches[safeActiveIndex]);
      } else if (isOpen) {
        setIsOpen(false);
      }
      return;
    }

    if (event.key === "Escape") {
      if (isOpen) {
        event.preventDefault();
        event.stopPropagation();
        setIsOpen(false);
      }
      return;
    }

    if (event.key === "Tab") {
      setIsOpen(false);
    }
  };

  const shellState = isOpen
    ? "border-forest/70 bg-white ring-4 ring-moss/15"
    : invalid
      ? "border-coral/80 bg-[#fff7f2] focus-within:border-forest/70 focus-within:bg-white focus-within:ring-4 focus-within:ring-moss/15"
      : "border-line bg-sand hover:border-ink/20 focus-within:border-forest/70 focus-within:bg-white focus-within:ring-4 focus-within:ring-moss/15";

  return (
    <div className="relative min-w-0">
      <div
        className={`relative flex min-h-[62px] items-center gap-3 rounded-[16px] border px-3.5 py-2 transition-[border-color,box-shadow,background-color] duration-150 ${shellState}`}
      >
        <span
          className="relative flex h-10 w-[18px] shrink-0 items-center justify-center"
          aria-hidden="true"
        >
          <span
            className={`absolute left-1/2 w-px -translate-x-1/2 bg-ink/15 ${
              isOrigin ? "bottom-0 top-1/2" : "bottom-1/2 top-0"
            }`}
          />
          {isOrigin ? (
            <span className="relative z-10 size-[13px] rounded-full border-[3.5px] border-forest bg-card" />
          ) : (
            <span className="relative z-10 size-[11px] rotate-45 rounded-[2.5px] bg-coral" />
          )}
        </span>

        <div className="min-w-0 flex-1">
          <label
            id={labelId}
            htmlFor={inputId}
            className="rk-eyebrow block cursor-pointer text-[10px] text-muted"
          >
            {label}
          </label>
          <input
            ref={inputRef}
            id={inputId}
            data-testid={inputTestId}
            type="text"
            role="combobox"
            aria-expanded={isOpen}
            aria-controls={listboxId}
            aria-autocomplete="list"
            aria-activedescendant={activeOptionId}
            aria-labelledby={labelId}
            aria-invalid={invalid || undefined}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            enterKeyHint="search"
            placeholder={placeholder}
            value={value}
            onChange={handleChange}
            onFocus={() => {
              if (!isOpen) openWithSelection();
            }}
            onBlur={() => setIsOpen(false)}
            onClick={() => {
              if (!isOpen) openWithSelection();
            }}
            onKeyDown={handleKeyDown}
            className="mt-0.5 block w-full min-w-0 truncate border-0 bg-transparent p-0 text-[15px] font-semibold leading-6 text-ink outline-none placeholder:font-medium placeholder:text-muted"
          />
        </div>

        {remote.isSearching ? (
          <LoaderCircle
            className="size-4 shrink-0 animate-spin text-moss"
            strokeWidth={2.4}
            aria-hidden="true"
          />
        ) : (
          <ChevronDown
            className={`size-4 shrink-0 transition-transform duration-200 ${
              isOpen ? "rotate-180 text-forest" : "text-muted"
            }`}
            aria-hidden="true"
          />
        )}
      </div>

      {isOpen ? (
        <div className="absolute inset-x-0 top-[calc(100%+6px)] z-50 overflow-hidden rounded-[18px] border border-line bg-card shadow-[0_28px_60px_-28px_rgba(18,33,27,0.5)]">
          <ul
            id={listboxId}
            role="listbox"
            aria-labelledby={labelId}
            onPointerDown={(event) => event.preventDefault()}
            className="rk-scrollbar max-h-[324px] overflow-y-auto overscroll-contain p-1.5"
          >
            {matches.length === 0 ? (
              <li role="presentation" className="px-3 py-4 text-center">
                {remote.isSearching ? (
                  <span className="flex items-center justify-center gap-2 text-[13px] font-bold text-ink/85">
                    <LoaderCircle className="size-4 animate-spin text-moss" strokeWidth={2.4} aria-hidden="true" />
                    Mencari di seluruh Indonesia…
                  </span>
                ) : (
                  <>
                    <span className="block text-[13px] font-bold text-ink/85">
                      Tidak ada lokasi yang cocok
                    </span>
                    <span className="mt-1 block text-[12px] leading-relaxed text-muted">
                      {remote.degraded
                        ? "Pencarian live sedang tidak tersedia. Coba nama stasiun atau kawasan lain."
                        : "Coba nama stasiun, kawasan, jalan, atau daerah lain di Indonesia."}
                    </span>
                  </>
                )}
              </li>
            ) : (
              matches.map((location, optionIndex) => {
                const CategoryIcon = CATEGORY_ICONS[location.category] ?? CATEGORY_ICONS.landmark;
                const active = optionIndex === safeActiveIndex;
                const isSelected = location.id === selectedId;
                const isRemote = isRemoteLocation(location);
                const address = location.address;
                const addressLine = address && hasAddressParts(address) ? formatAddress(address) : "";
                const altName = isRemote ? typedAltName(location, value) : undefined;

                return (
                  <li
                    key={location.id}
                    id={optionId(optionIndex)}
                    role="option"
                    aria-selected={active}
                    data-location-id={location.id}
                    onPointerMove={() => setActiveIndex(optionIndex)}
                    onClick={() => selectLocation(location)}
                    className={`flex cursor-pointer items-center gap-2.5 rounded-[12px] px-2.5 py-2 transition-colors duration-100 ${
                      active ? "bg-mint/80" : "bg-transparent"
                    }`}
                  >
                    <span
                      className={`flex size-8 shrink-0 items-center justify-center rounded-[10px] transition-colors duration-100 ${
                        active ? "bg-forest text-paper" : "bg-mint text-forest"
                      }`}
                      aria-hidden="true"
                    >
                      <CategoryIcon className="size-4" strokeWidth={2} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="block break-words text-[13.5px] font-bold leading-snug text-ink">
                          {location.name}
                        </span>
                        {isRemote ? (
                          <span className="shrink-0 rounded-full border border-moss/30 bg-mint/60 px-1.5 py-px font-mono text-[9px] font-medium uppercase tracking-[0.08em] text-forest">
                            {location.source === "tomtom" ? "TomTom" : "OSM"}
                          </span>
                        ) : null}
                      </span>
                      <span className="mt-0.5 block break-words text-[12px] leading-snug text-muted">
                        {[location.area, location.province ?? location.region]
                          .filter((part, partIndex, all) => part && all.indexOf(part) === partIndex)
                          .join(" · ")}
                      </span>
                      {addressLine ? (
                        <span className="mt-0.5 block break-words text-[11.5px] leading-snug text-muted">
                          {addressLine}
                        </span>
                      ) : null}
                      {altName ? (
                        <span className="mt-0.5 block break-words text-[11.5px] font-medium leading-snug text-forest">
                          Nama lain di OSM: {altName}
                        </span>
                      ) : null}
                      {address?.approximate ? (
                        <span className="mt-0.5 block break-words text-[11px] font-medium leading-snug text-coral">
                          Nomor rumah tidak ditemukan — titik di jalan
                        </span>
                      ) : null}
                    </span>
                    {isSelected ? (
                      <Check
                        className="size-4 shrink-0 text-forest"
                        strokeWidth={2.75}
                        aria-hidden="true"
                      />
                    ) : null}
                  </li>
                );
              })
            )}
          </ul>
          <div
            className="flex items-center justify-between gap-2 border-t border-line/70 bg-sand px-3.5 py-1.5"
            aria-hidden="true"
          >
            <span className="rk-eyebrow truncate text-[9px] text-muted">
              ↑↓ pilih · Enter masukkan · Esc tutup
            </span>
            <span
              className="rk-eyebrow shrink-0 text-[9px] text-muted"
              title={remote.attribution || undefined}
            >
              {remote.degraded
                ? "Kurasi RADAR"
                : remote.attribution.includes("TomTom")
                  ? "© TomTom"
                  : "© OpenStreetMap"}
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
