"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ChevronDown, ChevronRight, MapPin, Search } from "lucide-react";
import {
  vehicleVisibleFor,
  type FleetLineState,
  type SoftLayerVisibility,
  type SoftTransitLine,
  type SoftVehicleSnapshot,
} from "@/lib/softmap/network";
import { SoftVehicleIcon } from "@/components/softmap/icons";

export interface VehicleProgressRailProps {
  clockMs: number;
  layers: SoftLayerVisibility;
  /** Scheduled vehicles fetched for the current minute from /api/softmap/network. */
  vehicleSnapshots: readonly SoftVehicleSnapshot[];
  selectedVehicleId: string | null;
  onSelectVehicle: (id: string | null) => void;
  selectedLineId?: string | null;
  onSelectLine?: (line: SoftTransitLine | null) => void;
}

const NETWORK_ORDER: readonly string[] = [
  "KRL",
  "MRT",
  "LRT",
  "TransJakarta",
  "Transjabodetabek",
  "JakLingko",
  "Royaltrans",
  "Bus Integrasi",
];

const NETWORK_LABELS: Record<string, string> = {
  KRL: "KRL Commuterline",
  MRT: "MRT Jakarta",
  LRT: "LRT Jabodebek",
  TransJakarta: "TransJakarta",
  Transjabodetabek: "Transjabodetabek",
  JakLingko: "JakLingko",
  Royaltrans: "Royaltrans",
  "Bus Integrasi": "Bus Integrasi",
};

const DEFAULT_OPEN_NETWORKS = ["KRL", "MRT", "LRT"];

const WIB_TIME = new Intl.DateTimeFormat("id-ID", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Jakarta",
});

const LINE_COLLATOR = new Intl.Collator("id", { numeric: true, sensitivity: "base" });

function networkRank(network: string): number {
  const index = NETWORK_ORDER.indexOf(network);
  return index === -1 ? NETWORK_ORDER.length : index;
}

function departureLabel(iso: string): string {
  return `Berangkat ${WIB_TIME.format(new Date(iso))}`;
}

/** "Koridor 1 — Blok M – Kota" becomes "Blok M – Kota"; the badge already shows "1". */
function lineSubtitle(line: FleetLineState["line"]): string {
  for (const prefix of [`Koridor ${line.shortName} — `, `${line.shortName} — `]) {
    if (line.name.startsWith(prefix)) return line.name.slice(prefix.length);
  }
  return line.name;
}

interface VehicleGroup {
  network: string;
  label: string;
  color: string;
  vehicles: SoftVehicleSnapshot[];
}

interface FleetNetwork {
  network: string;
  label: string;
  lines: FleetLineState[];
  activeLines: number;
  activeVehicles: number;
}

function buildFleetNetworks(fleet: FleetLineState[], query: string): FleetNetwork[] {
  const normalized = query.trim().toLowerCase();
  const buckets = new Map<string, FleetLineState[]>();

  for (const state of fleet) {
    const line = state.line;
    if (normalized) {
      const haystack = `${line.shortName} ${line.name} ${NETWORK_LABELS[line.network] ?? line.network}`;
      if (!haystack.toLowerCase().includes(normalized)) continue;
    }
    const bucket = buckets.get(line.network);
    if (bucket) bucket.push(state);
    else buckets.set(line.network, [state]);
  }

  return [...buckets.entries()]
    .sort(([a], [b]) => networkRank(a) - networkRank(b) || a.localeCompare(b))
    .map(([network, lines]) => {
      const sorted = [...lines].sort(
        (a, b) =>
          LINE_COLLATOR.compare(a.line.shortName, b.line.shortName) ||
          LINE_COLLATOR.compare(a.line.name, b.line.name),
      );
      return {
        network,
        label: NETWORK_LABELS[network] ?? network,
        lines: sorted,
        activeLines: sorted.filter((state) => state.vehicleCount > 0).length,
        activeVehicles: sorted.reduce((sum, state) => sum + state.vehicleCount, 0),
      };
    });
}

/**
 * Public-transport vehicles grouped by operator network (KRL, MRT, LRT, TransJakarta,
 * and the bus feeders). The progress rail shows map-linked vehicles at a glance, and the
 * directory below lists every scheduled line in Jabodetabek with live counts and the
 * next departure for lines that are not running right now.
 */
export function VehicleProgressRail({
  clockMs,
  layers,
  vehicleSnapshots,
  selectedVehicleId,
  onSelectVehicle,
  selectedLineId = null,
  onSelectLine,
}: VehicleProgressRailProps) {
  const vehicles = useMemo(
    () => vehicleSnapshots.filter((vehicle) => vehicleVisibleFor(vehicle, layers)),
    [vehicleSnapshots, layers],
  );

  const groups = useMemo<VehicleGroup[]>(() => {
    const buckets = new Map<string, SoftVehicleSnapshot[]>();
    for (const vehicle of vehicles) {
      const bucket = buckets.get(vehicle.network);
      if (bucket) bucket.push(vehicle);
      else buckets.set(vehicle.network, [vehicle]);
    }
    return [...buckets.entries()]
      .sort(([a], [b]) => networkRank(a) - networkRank(b) || a.localeCompare(b))
      .map(([network, list]) => ({
        network,
        label: NETWORK_LABELS[network] ?? network,
        color: list[0]?.color ?? "#153f35",
        vehicles: [...list].sort(
          (a, b) =>
            a.shortName.localeCompare(b.shortName, "id") ||
            a.directionLabel.localeCompare(b.directionLabel, "id"),
        ),
      }));
  }, [vehicles]);

  const mapVehicleIds = useMemo(
    () => new Set(vehicles.map((vehicle) => vehicle.id)),
    [vehicles],
  );

  const [fleet, setFleet] = useState<FleetLineState[] | null>(null);
  const [fleetFailed, setFleetFailed] = useState(false);
  const [retryToken, setRetryToken] = useState(0);
  const [query, setQuery] = useState("");
  const [openNetworks, setOpenNetworks] = useState<ReadonlySet<string>>(
    () => new Set(DEFAULT_OPEN_NETWORKS),
  );
  const [openLines, setOpenLines] = useState<ReadonlySet<string>>(() => new Set());

  const minuteBucket = Math.floor(clockMs / 60_000);

  useEffect(() => {
    let cancelled = false;
    setFleetFailed(false);
    const controller = new AbortController();
    fetch(`/api/fleet?at=${minuteBucket * 60_000}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("fleet request failed");
        const payload = (await response.json()) as { lines?: FleetLineState[] };
        if (!Array.isArray(payload.lines)) throw new Error("invalid fleet payload");
        return payload.lines;
      })
      .then((states) => {
        if (!cancelled) setFleet(states);
      })
      .catch((error: unknown) => {
        if (cancelled || (error instanceof DOMException && error.name === "AbortError")) return;
        setFleetFailed(true);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [minuteBucket, retryToken]);

  const fleetNetworks = useMemo(
    () => buildFleetNetworks(fleet ?? [], query),
    [fleet, query],
  );

  const searching = query.trim().length > 0;
  const fleetLineCount = fleet?.length ?? 0;
  const fleetActiveVehicles = useMemo(
    () => (fleet ?? []).reduce((sum, state) => sum + state.vehicleCount, 0),
    [fleet],
  );

  const toggleNetwork = (network: string) => {
    setOpenNetworks((previous) => {
      const next = new Set(previous);
      if (next.has(network)) next.delete(network);
      else next.add(network);
      return next;
    });
  };

  const toggleLine = (lineId: string) => {
    setOpenLines((previous) => {
      const next = new Set(previous);
      if (next.has(lineId)) next.delete(lineId);
      else next.add(lineId);
      return next;
    });
  };

  const openLine = (lineId: string) => {
    setOpenLines((previous) => {
      if (previous.has(lineId)) return previous;
      const next = new Set(previous);
      next.add(lineId);
      return next;
    });
  };

  const lineRequestRef = useRef(0);

  const selectLine = (lineId: string | null) => {
    const requestId = ++lineRequestRef.current;
    if (!lineId) {
      onSelectLine?.(null);
      return;
    }
    fetch(`/api/fleet/line?id=${encodeURIComponent(lineId)}`)
      .then(async (response) => {
        if (!response.ok) throw new Error("line request failed");
        const payload = (await response.json()) as { line?: SoftTransitLine };
        if (!payload.line) throw new Error("invalid line payload");
        return payload.line;
      })
      .then((line) => {
        if (requestId === lineRequestRef.current) onSelectLine?.(line);
      })
      .catch(() => undefined);
  };

  const handleLineClick = (state: FleetLineState) => {
    const line = state.line;
    const wasSelected = line.id === selectedLineId;
    selectLine(wasSelected ? null : line.id);
    if (state.vehicleCount > 0) toggleLine(line.id);
  };

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const first = fleetNetworks[0]?.lines[0];
    if (!first) return;
    selectLine(first.line.id);
    if (first.vehicleCount > 0) openLine(first.line.id);
  };

  const railCount = groups.filter((group) => group.network === "KRL" || group.network === "MRT" || group.network === "LRT").length;
  const busCount = groups.length - railCount;

  return (
    <section
      data-testid="soft-vehicle-rail"
      aria-label="Kendaraan umum aktif menurut jadwal"
      className="min-w-0"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="text-[15px] font-extrabold tracking-[-0.02em] text-ink">
            Kendaraan berjalan
          </h2>
          <span className="shrink-0 rounded-full bg-mint/80 px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-[0.08em] text-forest">
            Jadwal GTFS
          </span>
        </div>
        <p className="text-[10.5px] font-medium text-muted">
          <span className="sm:hidden">{vehicles.length} armada</span>
          <span className="hidden sm:inline">
            {vehicles.length} armada aktif · posisi estimasi dari jadwal, bukan GPS resmi
          </span>
        </p>
      </div>

      {vehicles.length === 0 ? (
        <p
          data-testid="soft-vehicle-rail-empty"
          className="mt-3 rounded-[16px] border border-dashed border-line bg-sand/50 px-4 py-6 text-center text-[12.5px] font-medium text-muted"
        >
          Tidak ada armada umum aktif pada jam ini untuk lapisan yang dipilih.
        </p>
      ) : (
        <>
          <p className="mt-1.5 text-[10.5px] font-medium text-muted">
            {railCount} jaringan kereta · {busCount} jaringan bus, dikelompokkan per operator.
          </p>
          <div className="mt-3 flex flex-col gap-3.5">
            {groups.map((group) => (
              <section
                key={group.network}
                data-testid="soft-vehicle-group"
                data-network={group.network}
                aria-label={group.label}
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="flex min-w-0 items-center gap-1.5 text-[11.5px] font-extrabold text-ink">
                    <span
                      aria-hidden="true"
                      className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: group.color }}
                    />
                    <span className="truncate">{group.label}</span>
                  </h3>
                  <span className="shrink-0 font-mono text-[9.5px] font-medium text-muted">
                    {group.vehicles.length} armada
                  </span>
                </div>
                <ul className="mt-1.5 divide-y divide-line/70 overflow-hidden rounded-[14px] border border-line bg-card">
                  {group.vehicles.map((vehicle) => {
                    const selected = vehicle.id === selectedVehicleId;
                    return (
                      <li key={vehicle.id}>
                        <button
                          type="button"
                          data-testid="soft-vehicle-card"
                          data-id={vehicle.id}
                          data-line-id={vehicle.lineId}
                          data-group={vehicle.group}
                          aria-pressed={selected}
                          aria-label={`${vehicle.label}, ${vehicle.percent} persen perjalanan, ${vehicle.statusLabel}`}
                          onClick={() => onSelectVehicle(selected ? null : vehicle.id)}
                          className={[
                            "flex min-h-[58px] w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors duration-150",
                            selected ? "bg-mint/45" : "hover:bg-sand/70",
                          ].join(" ")}
                        >
                          <SoftVehicleIcon
                            kind={vehicle.kind}
                            color={vehicle.color}
                            tint={vehicle.tint}
                            size={28}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-baseline justify-between gap-2">
                              <span className="flex min-w-0 items-baseline gap-1.5">
                                <span
                                  className="inline-flex h-5 shrink-0 items-center rounded-md px-1.5 font-mono text-[10px] font-bold"
                                  style={{ backgroundColor: vehicle.tint, color: vehicle.ink }}
                                >
                                  {vehicle.shortName}
                                </span>
                                <span className="truncate text-[11px] font-semibold text-ink/70">
                                  {vehicle.directionLabel}
                                </span>
                              </span>
                              <span className="shrink-0 font-mono text-[9.5px] font-semibold text-ink/65">
                                {vehicle.percent}%
                              </span>
                            </span>
                            <span className="mt-0.5 block truncate text-[10.5px] font-medium text-ink/70">
                              {vehicle.nextStop
                                ? `Berikutnya ${vehicle.nextStop} · ±${vehicle.etaMinutes} mnt`
                                : `≈ ${vehicle.speedKmh} km/jam`}
                            </span>
                            <span className="mt-1.5 flex items-center gap-1.5">
                              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-line/80">
                                <span
                                  className="block h-full rounded-full transition-[width] duration-700 ease-linear"
                                  style={{
                                    width: `${vehicle.percent}%`,
                                    backgroundColor: vehicle.color,
                                  }}
                                />
                              </span>
                            </span>
                          </span>
                          <ChevronRight
                            className={`size-4 shrink-0 ${selected ? "text-forest" : "text-ink/30"}`}
                            strokeWidth={2.4}
                            aria-hidden="true"
                          />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}

      <section
        aria-labelledby="soft-fleet-heading"
        className="mt-6 border-t border-line/80 pt-4"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h2
            id="soft-fleet-heading"
            className="text-[15px] font-extrabold tracking-[-0.02em] text-ink"
          >
            Semua jalur Jabodetabek
          </h2>
          <span className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.08em] text-muted">
            {fleet ? `${fleetLineCount} jalur · ${fleetActiveVehicles} armada` : "Memuat jadwal"}
          </span>
        </div>

        <label className="mt-2.5 flex h-11 items-center gap-2 rounded-full border border-line bg-card px-3.5">
          <Search className="size-4 shrink-0 text-moss" strokeWidth={2.3} aria-hidden="true" />
          <span className="sr-only">Cari jalur atau operator</span>
          <input
            type="search"
            data-testid="soft-fleet-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder="Cari koridor, jalur, atau operator"
            className="min-w-0 flex-1 bg-transparent text-[12.5px] font-medium text-ink outline-none placeholder:text-muted"
          />
          {searching ? (
            <span className="hidden shrink-0 font-mono text-[9px] font-semibold uppercase tracking-[0.06em] text-muted sm:inline">
              Enter untuk lihat di peta
            </span>
          ) : null}
        </label>
        <p className="mt-1.5 px-1 text-[10.5px] font-medium text-muted">
          Ketuk jalur mana pun untuk menyorot dan memperbesar jalurnya di peta.
        </p>

        {fleetFailed ? (
          <div
            data-testid="soft-fleet-error"
            className="mt-3 rounded-[14px] border border-dashed border-line bg-sand/50 px-4 py-4 text-center"
          >
            <p className="text-[12px] font-medium text-muted">
              Daftar lengkap armada gagal dimuat.
            </p>
            <button
              type="button"
              onClick={() => setRetryToken((token) => token + 1)}
              className="mt-2 inline-flex h-9 items-center justify-center rounded-full border border-line bg-card px-4 text-[11.5px] font-bold text-forest"
            >
              Muat ulang
            </button>
          </div>
        ) : null}

        {!fleet && !fleetFailed ? (
          <div data-testid="soft-fleet-loading" className="mt-3 flex flex-col gap-2" aria-live="polite">
            <p className="text-[10.5px] font-medium text-muted">Memuat seluruh jalur KRL, MRT, LRT, dan bus…</p>
            {[0, 1, 2].map((row) => (
              <div key={row} className="h-11 animate-pulse rounded-[12px] bg-sand/70" />
            ))}
          </div>
        ) : null}

        {fleet && fleetNetworks.length === 0 ? (
          <p
            data-testid="soft-fleet-empty"
            className="mt-3 rounded-[14px] border border-dashed border-line bg-sand/50 px-4 py-5 text-center text-[12px] font-medium text-muted"
          >
            Tidak ada jalur yang cocok dengan pencarian.
          </p>
        ) : null}

        {fleet ? (
          <div className="mt-3 flex flex-col gap-2">
            {fleetNetworks.map((network) => {
              const open = searching || openNetworks.has(network.network);
              return (
                <section
                  key={network.network}
                  data-testid="soft-fleet-network"
                  data-network={network.network}
                  aria-label={network.label}
                  className="overflow-hidden rounded-[14px] border border-line bg-card"
                >
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={`fleet-network-${network.network}`}
                    onClick={() => toggleNetwork(network.network)}
                    className="flex min-h-[46px] w-full items-center gap-2 px-3 py-2 text-left transition-colors duration-150 hover:bg-sand/60"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] font-extrabold text-ink">
                        {network.label}
                      </span>
                      <span className="mt-0.5 block font-mono text-[9.5px] font-medium text-muted">
                        {network.lines.length} jalur · {network.activeLines} aktif ·{" "}
                        {network.activeVehicles} armada
                      </span>
                    </span>
                    <ChevronDown
                      className={`size-4 shrink-0 text-ink/40 transition-transform duration-150 ${open ? "rotate-180" : ""}`}
                      strokeWidth={2.4}
                      aria-hidden="true"
                    />
                  </button>

                  {open ? (
                    <ul
                      id={`fleet-network-${network.network}`}
                      className="divide-y divide-line/70 border-t border-line/70"
                    >
                      {network.lines.map((state) => {
                        const { line } = state;
                        const active = state.vehicleCount > 0;
                        const lineOpen = active && openLines.has(line.id);
                        const lineSelected = line.id === selectedLineId;
                        const status = active
                          ? `${state.vehicleCount} armada aktif`
                          : state.nextDepartureAt
                            ? departureLabel(state.nextDepartureAt)
                            : "Tidak ada jadwal hari ini";
                        const rowBody = (
                          <>
                            <span
                              className="inline-flex h-5 shrink-0 items-center rounded-md px-1.5 font-mono text-[10px] font-bold"
                              style={{ backgroundColor: line.tint, color: line.ink }}
                            >
                              {line.shortName}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[11.5px] font-semibold text-ink">
                                {lineSubtitle(line)}
                              </span>
                              <span
                                className={`mt-0.5 flex flex-wrap items-center gap-1 text-[10px] font-medium ${
                                  active ? "text-forest" : "text-muted"
                                }`}
                              >
                                <span
                                  aria-hidden="true"
                                  className={`size-1.5 shrink-0 rounded-full ${active ? "bg-forest" : "bg-line"}`}
                                />
                                {status}
                                {lineSelected ? (
                                  <span
                                    data-testid="soft-fleet-line-selected"
                                    className="inline-flex items-center gap-0.5 rounded-full bg-coral/25 px-1.5 py-px text-[9px] font-bold text-[#8a2c0d]"
                                  >
                                    <MapPin className="size-2.5" strokeWidth={2.8} aria-hidden="true" />
                                    Di peta
                                  </span>
                                ) : null}
                              </span>
                            </span>
                            {active ? (
                              <ChevronDown
                                className={`size-3.5 shrink-0 text-ink/40 transition-transform duration-150 ${lineOpen ? "rotate-180" : ""}`}
                                strokeWidth={2.4}
                                aria-hidden="true"
                              />
                            ) : null}
                          </>
                        );
                        return (
                          <li
                            key={line.id}
                            data-testid="soft-fleet-line"
                            data-active={active}
                            data-selected={lineSelected}
                          >
                            <button
                              type="button"
                              data-testid="soft-fleet-line-button"
                              aria-pressed={lineSelected}
                              aria-expanded={active ? lineOpen : undefined}
                              aria-controls={active ? `fleet-line-${line.id}` : undefined}
                              aria-label={`Tandai ${line.name} di peta, ${status}`}
                              onClick={() => handleLineClick(state)}
                              className={[
                                "flex min-h-[46px] w-full items-center gap-2 px-3 py-2 text-left transition-colors duration-150",
                                lineSelected
                                  ? "bg-[#FFF1E8] shadow-[inset_3px_0_0_#F26B3A]"
                                  : "hover:bg-sand/60",
                              ].join(" ")}
                            >
                              {rowBody}
                            </button>

                            {lineOpen ? (
                              <ul
                                id={`fleet-line-${line.id}`}
                                className="flex flex-col gap-1.5 border-t border-line/70 bg-sand/30 px-3 py-2"
                              >
                                {state.vehicles.map((vehicle) => {
                                  const onMap = mapVehicleIds.has(vehicle.id);
                                  const selected = vehicle.id === selectedVehicleId;
                                  const sampleBody = (
                                    <>
                                      <SoftVehicleIcon
                                        kind={vehicle.kind}
                                        color={vehicle.color}
                                        tint={vehicle.tint}
                                        size={24}
                                      />
                                      <span className="min-w-0 flex-1">
                                        <span className="flex items-baseline justify-between gap-2">
                                          <span className="truncate text-[10.5px] font-semibold text-ink/80">
                                            {vehicle.directionLabel}
                                          </span>
                                          <span className="shrink-0 font-mono text-[9px] font-semibold text-ink/60">
                                            {vehicle.percent}%
                                          </span>
                                        </span>
                                        <span className="mt-0.5 block truncate text-[9.5px] font-medium text-muted">
                                          {vehicle.nextStop
                                            ? `Berikutnya ${vehicle.nextStop} · ±${vehicle.etaMinutes} mnt`
                                            : onMap
                                              ? "Tampil di peta"
                                              : `≈ ${vehicle.speedKmh} km/jam`}
                                        </span>
                                        <span className="mt-1 block h-1 overflow-hidden rounded-full bg-line/80">
                                          <span
                                            className="block h-full rounded-full"
                                            style={{
                                              width: `${vehicle.percent}%`,
                                              backgroundColor: vehicle.color,
                                            }}
                                          />
                                        </span>
                                      </span>
                                      {onMap ? (
                                        <ChevronRight
                                          className={`size-3.5 shrink-0 ${selected ? "text-forest" : "text-ink/30"}`}
                                          strokeWidth={2.4}
                                          aria-hidden="true"
                                        />
                                      ) : null}
                                    </>
                                  );
                                  return (
                                    <li key={vehicle.id}>
                                      {onMap ? (
                                        <button
                                          type="button"
                                          data-testid="soft-fleet-vehicle"
                                          data-id={vehicle.id}
                                          data-map="true"
                                          aria-pressed={selected}
                                          aria-label={`Tandai ${vehicle.label} di peta`}
                                          onClick={() => onSelectVehicle(selected ? null : vehicle.id)}
                                          className={[
                                            "flex w-full items-center gap-2 rounded-[10px] px-1.5 py-1 text-left transition-colors duration-150",
                                            selected ? "bg-mint/45" : "hover:bg-sand/70",
                                          ].join(" ")}
                                        >
                                          {sampleBody}
                                        </button>
                                      ) : (
                                        <div
                                          data-testid="soft-fleet-vehicle"
                                          data-map="false"
                                          className="flex items-center gap-2 px-1.5 py-1"
                                        >
                                          {sampleBody}
                                        </div>
                                      )}
                                    </li>
                                  );
                                })}
                                {state.vehicleCount > state.vehicles.length ? (
                                  <li className="px-1.5 font-mono text-[9px] font-medium text-muted">
                                    +{state.vehicleCount - state.vehicles.length} armada lain berjalan
                                  </li>
                                ) : null}
                              </ul>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                </section>
              );
            })}
          </div>
        ) : null}
      </section>
    </section>
  );
}
