"use client";

import {
  CalendarClock,
  Check,
  CircleAlert,
  LoaderCircle,
  MoveRight,
  Route as RouteIcon,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { authHrefWithNext } from "@/components/auth/safeNext";
import { useSignedIn } from "@/components/auth/SignedInProvider";
import { BrowserNotificationButton } from "@/components/scheduled/BrowserNotificationButton";
import {
  mergeScheduledTrips,
  readLocalTrips,
  removeLocalTrip,
  subscribeToScheduledChanges,
  updateLocalTrip,
} from "@/lib/client/scheduled";
import {
  formatDepartureWib,
  formatReminderLead,
  parseInstant,
} from "@/lib/scheduled/reminders";
import type { ScheduledTrip, ScheduledTripView } from "@/types/scheduled";

const LOAD_ERROR = "Gagal memuat jadwal dari server. Jadwal di perangkat ini tetap ditampilkan.";
const UPDATE_ERROR = "Gagal memperbarui jadwal. Coba beberapa saat lagi.";
const DELETE_ERROR = "Gagal menghapus jadwal. Coba beberapa saat lagi.";

const smallButton =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-line bg-card px-3.5 text-[12.5px] font-bold text-ink transition-colors duration-150 hover:border-moss/40 hover:bg-mint/50 disabled:cursor-not-allowed disabled:opacity-55";

function departureMs(trip: ScheduledTrip): number {
  return parseInstant(trip.departureAt) ?? Number.NEGATIVE_INFINITY;
}

function statusLabel(trip: ScheduledTrip, isPast: boolean): string {
  if (trip.status === "done") return "Selesai";
  if (trip.status === "cancelled") return "Dibatalkan";
  return isPast ? "Terlewat" : "Akan datang";
}

function statusChipClass(trip: ScheduledTrip, isPast: boolean): string {
  if (trip.status === "done") {
    return "inline-flex h-6 shrink-0 items-center rounded-full bg-mint px-2.5 text-[11px] font-bold text-forest";
  }
  if (trip.status === "cancelled") {
    return "inline-flex h-6 shrink-0 items-center rounded-full bg-[#fde3d7] px-2.5 text-[11px] font-bold text-[#b4421c]";
  }
  if (isPast) {
    return "inline-flex h-6 shrink-0 items-center rounded-full border border-line bg-sand px-2.5 text-[11px] font-bold text-muted";
  }
  return "inline-flex h-6 shrink-0 items-center rounded-full bg-[#fcefd3] px-2.5 text-[11px] font-bold text-[#845608]";
}

function TripCard({
  trip,
  isPast,
  busy,
  onStatus,
  onDelete,
}: {
  trip: ScheduledTripView;
  isPast: boolean;
  busy: boolean;
  onStatus: (trip: ScheduledTripView, status: "done" | "cancelled") => void;
  onDelete: (trip: ScheduledTripView) => void;
}) {
  const canClose = trip.status === "upcoming" && !isPast;
  return (
    <article
      data-testid="scheduled-trip-card"
      data-source={trip.source}
      data-status={trip.status}
      className="rounded-[20px] border border-line bg-card p-4 shadow-soft sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="rk-eyebrow text-[10px] text-muted">{trip.routeTitle}</p>
          <h3 className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[16px] font-extrabold leading-snug tracking-[-0.015em] text-ink">
            <span>{trip.originName}</span>
            <MoveRight className="size-3.5 shrink-0 text-coral" strokeWidth={2.4} aria-hidden="true" />
            <span>{trip.destinationName}</span>
          </h3>
        </div>
        <span className={statusChipClass(trip, isPast)}>{statusLabel(trip, isPast)}</span>
      </div>

      <dl className="mt-3 grid gap-2 sm:grid-cols-2">
        <div className="rounded-[14px] border border-line/70 bg-sand px-3 py-2">
          <dt className="rk-eyebrow text-[9.5px] text-muted">Keberangkatan</dt>
          <dd className="mt-1 text-[13px] font-bold text-ink">{formatDepartureWib(trip.departureAt)}</dd>
        </div>
        <div className="rounded-[14px] border border-line/70 bg-sand px-3 py-2">
          <dt className="rk-eyebrow text-[9.5px] text-muted">Pengingat</dt>
          <dd className="mt-1 text-[13px] font-bold text-ink">
            {formatReminderLead(trip.reminderLeadMin)}
          </dd>
        </div>
      </dl>

      {trip.note ? (
        <p className="mt-3 rounded-[14px] border border-line/80 bg-sand px-3.5 py-2.5 text-[12.5px] leading-relaxed text-ink/80">
          {trip.note}
        </p>
      ) : null}

      <div className="mt-3.5 flex flex-wrap items-center gap-2">
        <Link href="/routes" data-testid="scheduled-open-route" className={smallButton}>
          <RouteIcon className="size-3.5 shrink-0" strokeWidth={2.4} aria-hidden="true" />
          Buka rute
        </Link>
        {canClose ? (
          <>
            <button
              type="button"
              data-testid="scheduled-mark-done"
              disabled={busy}
              onClick={() => onStatus(trip, "done")}
              className={smallButton}
            >
              <Check className="size-3.5 shrink-0" strokeWidth={2.5} aria-hidden="true" />
              Tandai selesai
            </button>
            <button
              type="button"
              data-testid="scheduled-cancel"
              disabled={busy}
              onClick={() => onStatus(trip, "cancelled")}
              className={smallButton}
            >
              <X className="size-3.5 shrink-0" strokeWidth={2.5} aria-hidden="true" />
              Batalkan
            </button>
          </>
        ) : null}
        <button
          type="button"
          data-testid="scheduled-delete"
          disabled={busy}
          onClick={() => onDelete(trip)}
          className={`${smallButton} text-[#b4421c]`}
        >
          <Trash2 className="size-3.5 shrink-0" strokeWidth={2.4} aria-hidden="true" />
          Hapus
        </button>
      </div>

      <p className="mt-3 text-[11.5px] leading-relaxed text-muted">
        {trip.source === "server"
          ? "Tersimpan di akunmu."
          : "Tersimpan di browser ini saja."}
      </p>
    </article>
  );
}

export function ScheduledTripsView() {
  const accountSignedIn = useSignedIn();
  const [localTrips, setLocalTrips] = useState<ScheduledTrip[]>([]);
  const [serverTrips, setServerTrips] = useState<ScheduledTrip[]>([]);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const signedIn = accountSignedIn && !sessionExpired;

  const loadServer = useCallback(async () => {
    if (!accountSignedIn) {
      setServerTrips([]);
      setLoading(false);
      return;
    }
    try {
      const response = await fetch("/api/scheduled", { cache: "no-store" });
      if (response.status === 401) {
        setSessionExpired(true);
        setServerTrips([]);
        setError(null);
        return;
      }
      if (!response.ok) throw new Error("load failed");
      const body = (await response.json()) as { trips?: ScheduledTrip[] };
      setServerTrips(Array.isArray(body.trips) ? body.trips : []);
      setError(null);
    } catch {
      setError(LOAD_ERROR);
    } finally {
      setLoading(false);
    }
  }, [accountSignedIn]);

  useEffect(() => {
    setLocalTrips(readLocalTrips());
    void loadServer();
    const unsubscribe = subscribeToScheduledChanges(() => {
      setLocalTrips(readLocalTrips());
      void loadServer();
    });
    return unsubscribe;
  }, [loadServer]);

  const trips = mergeScheduledTrips(localTrips, serverTrips);
  const nowMs = Date.now();
  const upcoming = trips.filter((trip) => trip.status === "upcoming" && departureMs(trip) >= nowMs);
  const past = trips.filter((trip) => !(trip.status === "upcoming" && departureMs(trip) >= nowMs));

  async function handleStatus(trip: ScheduledTripView, status: "done" | "cancelled") {
    if (busyId) return;
    setBusyId(trip.id);
    setNotice(null);
    try {
      if (trip.source === "server") {
        const response = await fetch(`/api/scheduled/${encodeURIComponent(trip.id)}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ status }),
        });
        if (!response.ok) throw new Error("patch failed");
        const body = (await response.json()) as { trip?: ScheduledTrip };
        if (!body.trip) throw new Error("patch failed");
        const updated = body.trip;
        setServerTrips((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      } else {
        if (!updateLocalTrip(trip.id, { status })) throw new Error("local update failed");
        setLocalTrips(readLocalTrips());
      }
    } catch {
      setNotice(UPDATE_ERROR);
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(trip: ScheduledTripView) {
    if (busyId) return;
    setBusyId(trip.id);
    setNotice(null);
    try {
      if (trip.source === "server") {
        const response = await fetch(`/api/scheduled/${encodeURIComponent(trip.id)}`, {
          method: "DELETE",
        });
        if (!response.ok) throw new Error("delete failed");
        setServerTrips((current) => current.filter((item) => item.id !== trip.id));
      } else {
        if (!removeLocalTrip(trip.id)) throw new Error("local delete failed");
        setLocalTrips(readLocalTrips());
      }
    } catch {
      setNotice(DELETE_ERROR);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div
      data-testid="scheduled-trips-view"
      className="mx-auto w-full max-w-[760px] px-3 py-6 sm:px-6 sm:py-10 lg:px-8"
    >
      <header className="rounded-[22px] border border-line bg-card p-4 shadow-soft sm:p-6">
        <p className="rk-eyebrow text-[10px] text-moss">Pengingat perjalanan</p>
        <h1 className="mt-2 text-[24px] font-extrabold leading-tight tracking-[-0.03em] text-ink sm:text-[28px]">
          Jadwal perjalanan
        </h1>
        <p className="mt-2 text-[13.5px] leading-relaxed text-muted">
          Jadwalkan rute pilihanmu, lalu RuteKita menampilkan pengingat sebelum waktu keberangkatan.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <BrowserNotificationButton />
          <Link
            href="/routes"
            data-testid="scheduled-plan-route"
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-forest px-3.5 text-[12.5px] font-bold text-paper transition-colors hover:bg-moss"
          >
            <CalendarClock className="size-3.5 shrink-0" strokeWidth={2.4} aria-hidden="true" />
            Cari rute
          </Link>
        </div>
        <p className="mt-3 text-[11.5px] leading-relaxed text-muted">
          Pengingat hanya muncul selama aplikasi terbuka di browser ini. Belum ada push server,
          email, atau SMS.
        </p>
        {signedIn === false ? (
          <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
            Kamu belum masuk, jadi jadwal hanya tersimpan di browser ini.{" "}
            <Link
              href={authHrefWithNext("/signin", "/scheduled")}
              className="font-bold text-forest underline decoration-moss/40 underline-offset-2"
            >
              Masuk
            </Link>{" "}
            untuk menyimpan jadwal di akunmu.
          </p>
        ) : null}
      </header>

      {error ? (
        <p
          data-testid="scheduled-error"
          role="alert"
          className="mt-4 flex items-start gap-2 rounded-[16px] border border-coral/50 bg-[#fff4ee] px-3.5 py-3 text-[13px] font-medium leading-relaxed text-ink"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-[#b4421c]" strokeWidth={2.4} aria-hidden="true" />
          {error}
        </p>
      ) : null}

      {notice ? (
        <p
          data-testid="scheduled-notice"
          role="alert"
          className="mt-4 flex items-start gap-2 rounded-[16px] border border-coral/50 bg-[#fff4ee] px-3.5 py-3 text-[13px] font-medium leading-relaxed text-ink"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-[#b4421c]" strokeWidth={2.4} aria-hidden="true" />
          {notice}
        </p>
      ) : null}

      {loading && trips.length === 0 ? (
        <p
          data-testid="scheduled-loading"
          className="mt-6 flex items-center gap-2 text-[13px] font-medium text-muted"
        >
          <LoaderCircle className="size-4 animate-spin" strokeWidth={2.4} aria-hidden="true" />
          Memuat jadwal…
        </p>
      ) : null}

      {!loading && trips.length === 0 ? (
        <section
          data-testid="scheduled-empty"
          className="mt-6 rounded-[22px] border border-dashed border-line bg-card/70 p-6 text-center"
        >
          <p className="text-[15px] font-extrabold text-ink">Belum ada jadwal perjalanan</p>
          <p className="mx-auto mt-1.5 max-w-[46ch] text-[13px] leading-relaxed text-muted">
            Buka planner rute, pilih salah satu opsi rute, lalu tekan “Jadwalkan” untuk menyimpan
            waktu keberangkatan dan pengingat.
          </p>
          <Link
            href="/routes"
            className="mt-4 inline-flex h-10 items-center justify-center rounded-full bg-forest px-4 text-[13px] font-bold text-paper transition-colors hover:bg-moss"
          >
            Buka planner rute
          </Link>
        </section>
      ) : null}

      {upcoming.length > 0 ? (
        <section className="mt-6" aria-labelledby="scheduled-upcoming-heading">
          <h2
            id="scheduled-upcoming-heading"
            className="rk-eyebrow text-[10px] text-muted"
          >
            Akan datang ({upcoming.length})
          </h2>
          <div className="mt-2.5 flex flex-col gap-3">
            {upcoming.map((trip) => (
              <TripCard
                key={trip.id}
                trip={trip}
                isPast={false}
                busy={busyId === trip.id}
                onStatus={(target, status) => void handleStatus(target, status)}
                onDelete={(target) => void handleDelete(target)}
              />
            ))}
          </div>
        </section>
      ) : null}

      {past.length > 0 ? (
        <section className="mt-6" aria-labelledby="scheduled-past-heading">
          <h2 id="scheduled-past-heading" className="rk-eyebrow text-[10px] text-muted">
            Selesai / terlewat ({past.length})
          </h2>
          <div className="mt-2.5 flex flex-col gap-3">
            {past.map((trip) => (
              <TripCard
                key={trip.id}
                trip={trip}
                isPast
                busy={busyId === trip.id}
                onStatus={(target, status) => void handleStatus(target, status)}
                onDelete={(target) => void handleDelete(target)}
              />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
