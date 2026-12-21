"use client";

import { BellRing, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSignedIn } from "@/components/auth/SignedInProvider";
import {
  markNotified,
  mergeScheduledTrips,
  readBrowserNotificationState,
  readLocalTrips,
  readNotifiedIds,
  requestBrowserNotificationPermission,
  showBrowserNotification,
  subscribeToScheduledChanges,
  type BrowserNotificationState,
} from "@/lib/client/scheduled";
import { dueReminders, formatDepartureWib, parseInstant } from "@/lib/scheduled/reminders";
import type { ScheduledTrip, ScheduledTripView } from "@/types/scheduled";

const POLL_INTERVAL_MS = 25_000;
const MAX_TOASTS = 3;

function departureMs(trip: ScheduledTrip): number {
  return parseInstant(trip.departureAt) ?? Number.NEGATIVE_INFINITY;
}

/**
 * Global in-app reminders. It polls local + server trips, announces each trip once (ids are kept in
 * localStorage so a reload or a second tab never repeats it) and mirrors the announcement as a Web
 * Notification when the user granted permission.
 */
export function ReminderCenter() {
  const signedIn = useSignedIn();
  const [toasts, setToasts] = useState<ScheduledTripView[]>([]);
  const [permission, setPermission] = useState<BrowserNotificationState | null>(null);
  const [permissionPromptDismissed, setPermissionPromptDismissed] = useState(false);
  const [hasUpcoming, setHasUpcoming] = useState(false);
  const busyRef = useRef(false);
  const rerunRef = useRef(false);
  const checkRef = useRef<() => void>(() => undefined);

  const runCheck = useCallback(async () => {
    if (busyRef.current) {
      rerunRef.current = true;
      return;
    }
    busyRef.current = true;
    try {
      const local = readLocalTrips();
      let server: ScheduledTrip[] = [];
      if (signedIn) {
        try {
          const response = await fetch("/api/scheduled", { cache: "no-store" });
          if (response.ok) {
            const body = (await response.json()) as { trips?: ScheduledTrip[] };
            if (Array.isArray(body.trips)) server = body.trips;
          }
        } catch {
          // Offline or unreachable: reminders for trips stored in this browser still work.
        }
      }

      const trips = mergeScheduledTrips(local, server);
      const nowMs = Date.now();
      const due = dueReminders(trips, nowMs, readNotifiedIds());
      if (due.length > 0) {
        markNotified(due.map((trip) => trip.id));
        for (const trip of due) {
          showBrowserNotification(
            "Pengingat jadwal RADAR",
            `${trip.originName} → ${trip.destinationName} · ${formatDepartureWib(trip.departureAt)}`,
            `radar-trip-${trip.id}`,
          );
          if (trip.source === "server") {
            void fetch(`/api/scheduled/${encodeURIComponent(trip.id)}`, {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ notifiedAt: new Date(nowMs).toISOString() }),
            }).catch(() => undefined);
          }
        }
        setToasts((current) => {
          const byId = new Map(current.map((item) => [item.id, item]));
          for (const trip of due) byId.set(trip.id, trip);
          return [...byId.values()].slice(-MAX_TOASTS);
        });
      }

      setHasUpcoming(
        trips.some((trip) => trip.status === "upcoming" && departureMs(trip) > nowMs),
      );
      setPermission(readBrowserNotificationState());
    } finally {
      busyRef.current = false;
      if (rerunRef.current) {
        rerunRef.current = false;
        queueMicrotask(() => checkRef.current());
      }
    }
  }, [signedIn]);

  useEffect(() => {
    checkRef.current = () => {
      void runCheck();
    };
  }, [runCheck]);

  useEffect(() => {
    checkRef.current();
    const timer = window.setInterval(() => checkRef.current(), POLL_INTERVAL_MS);
    const unsubscribe = subscribeToScheduledChanges(() => checkRef.current());
    return () => {
      window.clearInterval(timer);
      unsubscribe();
    };
  }, []);

  async function handleEnableNotifications() {
    setPermission(await requestBrowserNotificationPermission());
  }

  function dismiss(id: string) {
    setToasts((current) => current.filter((trip) => trip.id !== id));
  }

  const showPermissionPrompt =
    permission === "default" && hasUpcoming && !permissionPromptDismissed;

  if (!showPermissionPrompt && toasts.length === 0) return null;

  return (
    <div
      data-testid="reminder-center"
      aria-live="polite"
      style={{ bottom: "calc(72px + env(safe-area-inset-bottom, 0px))" }}
      className="pointer-events-none fixed inset-x-0 z-40 mx-auto flex w-full max-w-[420px] flex-col gap-2 px-3"
    >
      {showPermissionPrompt ? (
        <div
          data-testid="reminder-permission"
          className="pointer-events-auto flex flex-wrap items-center justify-between gap-2 rounded-[16px] border border-line bg-card/95 px-3 py-2 shadow-soft backdrop-blur-md"
        >
          <p className="min-w-0 text-[12px] leading-relaxed text-muted">
            Ingin pengingat juga muncul sebagai notifikasi browser?
          </p>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              data-testid="reminder-permission-dismiss"
              aria-label="Tutup tawaran notifikasi"
              onClick={() => setPermissionPromptDismissed(true)}
              className="inline-flex size-8 items-center justify-center rounded-full text-muted transition-colors duration-150 hover:bg-sand hover:text-ink"
            >
              <X className="size-3.5" strokeWidth={2.4} aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="reminder-notification-enable"
              onClick={() => void handleEnableNotifications()}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-full border border-line bg-card px-3 text-[12px] font-bold text-forest transition-colors duration-150 hover:border-moss/40 hover:bg-mint/60"
            >
              <BellRing className="size-3.5 shrink-0" strokeWidth={2.4} aria-hidden="true" />
              Aktifkan notifikasi browser
            </button>
          </div>
        </div>
      ) : null}

      {toasts.map((trip) => (
        <div
          key={trip.id}
          data-testid="reminder-toast"
          className="pointer-events-auto rounded-[18px] border border-line bg-card p-3 shadow-panel"
        >
          <div className="flex items-start gap-2.5">
            <span
              aria-hidden="true"
              className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-mint text-forest"
            >
              <BellRing className="size-3.5" strokeWidth={2.4} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="rk-eyebrow text-[10px] text-moss">Pengingat jadwal</p>
              <p className="mt-0.5 text-[13.5px] font-extrabold leading-snug text-ink">
                {trip.originName} → {trip.destinationName}
              </p>
              <p className="mt-0.5 text-[12px] leading-relaxed text-muted">
                {trip.routeTitle} · {formatDepartureWib(trip.departureAt)}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Link
                  href="/scheduled"
                  data-testid="reminder-toast-view"
                  onClick={() => dismiss(trip.id)}
                  className="inline-flex h-8 items-center justify-center rounded-full bg-forest px-3 text-[12px] font-bold text-paper transition-colors hover:bg-moss"
                >
                  Lihat jadwal
                </Link>
                <button
                  type="button"
                  data-testid="reminder-toast-dismiss"
                  onClick={() => dismiss(trip.id)}
                  className="inline-flex h-8 items-center justify-center gap-1 rounded-full border border-line bg-card px-3 text-[12px] font-bold text-ink transition-colors hover:border-moss/40 hover:bg-mint/50"
                >
                  <X className="size-3.5 shrink-0" strokeWidth={2.4} aria-hidden="true" />
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
