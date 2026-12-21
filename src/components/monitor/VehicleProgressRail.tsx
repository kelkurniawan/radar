"use client";

import { useMemo } from "react";
import { ChevronRight } from "lucide-react";
import {
  getVehicleSnapshots,
  vehicleVisibleFor,
  type SoftLayerVisibility,
  type SoftVehicleSnapshot,
} from "@/lib/softmap/network";
import { SoftVehicleIcon } from "@/components/softmap/icons";

export interface VehicleProgressRailProps {
  clockMs: number;
  layers: SoftLayerVisibility;
  selectedVehicleId: string | null;
  onSelectVehicle: (id: string | null) => void;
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

function networkRank(network: string): number {
  const index = NETWORK_ORDER.indexOf(network);
  return index === -1 ? NETWORK_ORDER.length : index;
}

interface VehicleGroup {
  network: string;
  label: string;
  color: string;
  vehicles: SoftVehicleSnapshot[];
}

/**
 * Public-transport vehicles grouped by operator network (KRL, MRT, LRT, TransJakarta,
 * and the bus feeders). Trip progress is estimated from GTFS schedules.
 */
export function VehicleProgressRail({
  clockMs,
  layers,
  selectedVehicleId,
  onSelectVehicle,
}: VehicleProgressRailProps) {
  const vehicles = useMemo(
    () => getVehicleSnapshots(clockMs).filter((vehicle) => vehicleVisibleFor(vehicle, layers)),
    [clockMs, layers],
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
    </section>
  );
}
