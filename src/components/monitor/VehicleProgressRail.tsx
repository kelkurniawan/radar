"use client";

import { useMemo } from "react";
import {
  getVehicleSnapshots,
  vehicleVisibleFor,
  type SoftLayerVisibility,
} from "@/lib/softmap/network";
import { SoftVehicleIcon } from "@/components/softmap/icons";

export interface VehicleProgressRailProps {
  clockMs: number;
  layers: SoftLayerVisibility;
  selectedVehicleId: string | null;
  onSelectVehicle: (id: string | null) => void;
}

/**
 * Horizontally scrollable strip of active public-transport vehicles with trip
 * progress estimated from GTFS schedules.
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
        <div className="rk-hscroll -mx-1 mt-2.5 flex snap-x snap-mandatory gap-2 overflow-x-auto px-1 pb-1">
          {vehicles.map((vehicle) => {
            const selected = vehicle.id === selectedVehicleId;
            return (
              <button
                key={vehicle.id}
                type="button"
                data-testid="soft-vehicle-card"
                data-id={vehicle.id}
                data-line-id={vehicle.lineId}
                data-group={vehicle.group}
                aria-pressed={selected}
                aria-label={`${vehicle.label}, ${vehicle.percent} persen perjalanan, ${vehicle.statusLabel}`}
                onClick={() => onSelectVehicle(selected ? null : vehicle.id)}
                style={{
                  borderColor: selected ? vehicle.color : undefined,
                  boxShadow: selected ? `0 0 0 2px ${vehicle.color}33` : undefined,
                }}
                className={[
                  "w-[172px] shrink-0 snap-start rounded-[14px] border bg-sand/60 p-2.5 text-left transition-colors duration-150 sm:w-[188px]",
                  selected ? "bg-card" : "border-line/80 hover:bg-card",
                ].join(" ")}
              >
                <div className="flex items-center gap-2">
                  <SoftVehicleIcon
                    kind={vehicle.kind}
                    color={vehicle.color}
                    tint={vehicle.tint}
                    size={30}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11.5px] font-extrabold leading-tight text-ink">
                      {vehicle.network} {vehicle.shortName}
                    </p>
                    <p className="mt-0.5 flex items-center gap-1 truncate text-[10px] font-semibold text-ink/70">
                      <span
                        aria-hidden="true"
                        className="size-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: vehicle.color }}
                      />
                      {vehicle.statusLabel}
                    </p>
                  </div>
                </div>

                <p className="mt-1.5 truncate text-[10.5px] font-medium text-ink/70">
                  {vehicle.directionLabel}
                </p>
                <p className="mt-0.5 truncate text-[11px] font-bold text-ink">
                  {vehicle.nextStop
                    ? `→ ${vehicle.nextStop} · ±${vehicle.etaMinutes} mnt`
                    : `≈ ${vehicle.speedKmh} km/jam`}
                </p>

                <div className="mt-2 flex items-center gap-1.5">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-line/80">
                    <div
                      className="h-full rounded-full transition-[width] duration-700 ease-linear"
                      style={{ width: `${vehicle.percent}%`, backgroundColor: vehicle.color }}
                    />
                  </div>
                  <span className="font-mono text-[9.5px] font-semibold text-ink/65">
                    {vehicle.percent}%
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
