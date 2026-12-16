"use client";

import { CalendarClock, CircleAlert, CircleCheck, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useSignedIn } from "@/components/auth/SignedInProvider";
import { addLocalTrip, notifyScheduledChanged } from "@/lib/client/scheduled";
import { formatDuration, formatRupiah } from "@/lib/format";
import {
  REMINDER_LEAD_OPTIONS,
  SCHEDULED_NOTE_MAX,
  formatDepartureWib,
  formatReminderLead,
  nextHalfHourSlotWib,
  wibInputToIso,
} from "@/lib/scheduled/reminders";
import type { ScheduledTrip } from "@/types/scheduled";

export interface ScheduleTripButtonProps {
  originName: string;
  destinationName: string;
  originId?: string | null;
  destinationId?: string | null;
  routeId: string;
  routeTitle: string;
  estimatedFareIdr?: number;
  durationMin?: number;
}

type SaveState =
  | { tone: "idle" }
  | { tone: "saving" }
  | { tone: "error"; message: string }
  | { tone: "saved"; where: "server" | "local"; trip: ScheduledTrip };

const INVALID_DEPARTURE = "Pilih tanggal dan jam keberangkatan yang valid.";
const SAVE_FAILED = "Jadwal tidak bisa disimpan. Periksa isianmu lalu coba lagi.";

const fieldClass =
  "h-11 w-full rounded-[14px] border border-line bg-sand px-3 text-[14px] font-medium text-ink outline-none transition-[border-color,box-shadow] duration-150 focus:border-moss focus:ring-2 focus:ring-mint";

const textareaClass =
  "min-h-[72px] w-full resize-y rounded-[14px] border border-line bg-sand px-3 py-2.5 text-[14px] font-medium leading-relaxed text-ink outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-muted/70 focus:border-moss focus:ring-2 focus:ring-mint";

const labelClass = "text-[12.5px] font-bold text-ink";

const ghostButtonClass =
  "inline-flex h-10 items-center justify-center rounded-full border border-line bg-card px-4 text-[13px] font-bold text-ink transition-colors hover:border-moss/40 hover:bg-mint/50 disabled:cursor-not-allowed disabled:opacity-55";

const primaryButtonClass =
  "inline-flex h-10 items-center justify-center rounded-full bg-forest px-4 text-[13px] font-bold text-paper shadow-[0_12px_24px_-16px_rgba(21,63,53,0.9)] transition-colors hover:bg-moss disabled:cursor-not-allowed disabled:opacity-55";

export function ScheduleTripButton({
  originName,
  destinationName,
  originId,
  destinationId,
  routeId,
  routeTitle,
  estimatedFareIdr,
  durationMin,
}: ScheduleTripButtonProps) {
  const titleId = useId();
  const datetimeRef = useRef<HTMLInputElement | null>(null);
  const signedIn = useSignedIn();
  const [open, setOpen] = useState(false);
  const [departure, setDeparture] = useState("");
  const [lead, setLead] = useState(String(REMINDER_LEAD_OPTIONS[1]));
  const [note, setNote] = useState("");
  const [state, setState] = useState<SaveState>({ tone: "idle" });

  function openDialog() {
    setDeparture(nextHalfHourSlotWib(Date.now()));
    setLead(String(REMINDER_LEAD_OPTIONS[1]));
    setNote("");
    setState({ tone: "idle" });
    setOpen(true);
  }

  function closeDialog() {
    if (state.tone === "saving") return;
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    datetimeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  function saveLocally(payload: Record<string, unknown>): void {
    const trip = addLocalTrip({
      originName,
      destinationName,
      originId: originId ?? null,
      destinationId: destinationId ?? null,
      routeId,
      routeTitle,
      departureAt: String(payload.departureAt),
      reminderLeadMin: Number(payload.reminderLeadMin),
      note: String(payload.note ?? ""),
    });
    if (!trip) {
      setState({ tone: "error", message: SAVE_FAILED });
      return;
    }
    setState({ tone: "saved", where: "local", trip });
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (state.tone === "saving") return;

    const departureAt = wibInputToIso(departure);
    if (!departureAt) {
      setState({ tone: "error", message: INVALID_DEPARTURE });
      return;
    }

    const payload = {
      originId: originId ?? null,
      originName,
      destinationId: destinationId ?? null,
      destinationName,
      routeId,
      routeTitle,
      departureAt,
      reminderLeadMin: Number(lead),
      note: note.trim(),
    };

    if (!signedIn) {
      saveLocally(payload);
      return;
    }

    setState({ tone: "saving" });

    try {
      const response = await fetch("/api/scheduled", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (response.ok) {
        const body = (await response.json()) as { trip?: ScheduledTrip };
        if (!body.trip) {
          setState({ tone: "error", message: SAVE_FAILED });
          return;
        }
        notifyScheduledChanged();
        setState({ tone: "saved", where: "server", trip: body.trip });
        return;
      }
      if (response.status === 401) {
        saveLocally(payload);
        return;
      }
      const errorBody = (await response.json().catch(() => null)) as
        | { error?: { message?: string } }
        | null;
      setState({ tone: "error", message: errorBody?.error?.message ?? SAVE_FAILED });
    } catch {
      // The request never reached the server: keep the schedule on this device instead of losing it.
      saveLocally(payload);
    }
  }

  const dialog = open ? (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-3 backdrop-blur-[2px] sm:items-center"
      onClick={(event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget) closeDialog();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="schedule-trip-dialog"
        className="rk-detail w-full max-w-[420px] rounded-[22px] border border-line bg-card p-4 shadow-panel sm:p-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="rk-eyebrow text-[10px] text-moss">Jadwal perjalanan</p>
            <h2
              id={titleId}
              className="mt-1 text-[17px] font-extrabold tracking-[-0.02em] text-ink"
            >
              {originName} → {destinationName}
            </h2>
            <p className="mt-1 text-[12px] font-medium text-muted">
              {routeTitle}
              {typeof durationMin === "number" ? ` · ${formatDuration(durationMin)}` : ""}
              {typeof estimatedFareIdr === "number" ? ` · ${formatRupiah(estimatedFareIdr)}` : ""}
            </p>
          </div>
          <button
            type="button"
            data-testid="schedule-trip-close"
            onClick={closeDialog}
            aria-label="Tutup"
            className="flex size-8 shrink-0 items-center justify-center rounded-full border border-line bg-card text-ink/70 transition-colors hover:bg-mint/60 hover:text-ink"
          >
            <X className="size-4" strokeWidth={2.4} aria-hidden="true" />
          </button>
        </div>

        {state.tone === "saved" ? (
          <div className="mt-4 flex flex-col gap-3">
            <div
              data-testid="schedule-trip-success"
              className="flex items-start gap-2.5 rounded-[16px] border border-moss/30 bg-mint/70 px-3.5 py-3 text-[13px] font-medium leading-relaxed text-ink"
            >
              <CircleCheck
                className="mt-0.5 size-4 shrink-0 text-forest"
                strokeWidth={2.4}
                aria-hidden="true"
              />
              <span>
                Jadwal tersimpan
                {state.where === "server" ? " di akunmu." : " di perangkat ini."}{" "}
                {formatDepartureWib(state.trip.departureAt)} · pengingat{" "}
                {formatReminderLead(state.trip.reminderLeadMin)}.
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                data-testid="schedule-trip-cancel"
                onClick={() => setOpen(false)}
                className={ghostButtonClass}
              >
                Tutup
              </button>
              <Link
                href="/scheduled"
                data-testid="schedule-trip-view"
                className={primaryButtonClass}
              >
                Lihat jadwal
              </Link>
            </div>
          </div>
        ) : (
          <form className="mt-4 flex flex-col gap-3" onSubmit={(event) => void handleSubmit(event)}>
            <div className="flex flex-col gap-1.5">
              <label className={labelClass} htmlFor={`${titleId}-departure`}>
                Waktu keberangkatan
              </label>
              <input
                ref={datetimeRef}
                id={`${titleId}-departure`}
                type="datetime-local"
                data-testid="schedule-trip-datetime"
                value={departure}
                onChange={(event) => setDeparture(event.target.value)}
                className={fieldClass}
                required
              />
              <p className="text-[11.5px] leading-relaxed text-muted">
                Waktu Indonesia Barat (WIB)
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className={labelClass} htmlFor={`${titleId}-lead`}>
                Pengingat
              </label>
              <select
                id={`${titleId}-lead`}
                data-testid="schedule-trip-lead"
                value={lead}
                onChange={(event) => setLead(event.target.value)}
                className={fieldClass}
              >
                {REMINDER_LEAD_OPTIONS.map((option) => (
                  <option key={option} value={String(option)}>
                    {formatReminderLead(option)}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className={labelClass} htmlFor={`${titleId}-note`}>
                Catatan (opsional)
              </label>
              <textarea
                id={`${titleId}-note`}
                data-testid="schedule-trip-note"
                value={note}
                maxLength={SCHEDULED_NOTE_MAX}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Mis. bawa kartu komuter, jemput di lobi"
                className={textareaClass}
              />
            </div>

            {state.tone === "error" ? (
              <p
                data-testid="schedule-trip-error"
                role="alert"
                className="flex items-start gap-2 rounded-[16px] border border-coral/50 bg-[#fff4ee] px-3.5 py-2.5 text-[13px] font-medium leading-relaxed text-ink"
              >
                <CircleAlert
                  className="mt-0.5 size-4 shrink-0 text-[#b4421c]"
                  strokeWidth={2.4}
                  aria-hidden="true"
                />
                {state.message}
              </p>
            ) : null}

            <div className="mt-1 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                data-testid="schedule-trip-cancel"
                onClick={closeDialog}
                disabled={state.tone === "saving"}
                className={ghostButtonClass}
              >
                Batal
              </button>
              <button
                type="submit"
                data-testid="schedule-trip-save"
                disabled={state.tone === "saving"}
                className={primaryButtonClass}
              >
                {state.tone === "saving" ? "Menyimpan…" : "Simpan jadwal"}
              </button>
            </div>

            {signedIn ? null : (
              <p className="text-[11.5px] leading-relaxed text-muted">
                Tanpa akun, jadwal disimpan di browser ini saja.
              </p>
            )}
          </form>
        )}
      </div>
    </div>
  ) : null;

  return (
    <>
      <button
        type="button"
        data-testid="schedule-trip-button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={(event) => {
          event.stopPropagation();
          openDialog();
        }}
        className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-card px-3 text-[12px] font-bold text-forest transition-colors duration-150 hover:border-moss/40 hover:bg-mint/60"
      >
        <CalendarClock className="size-3.5 shrink-0" strokeWidth={2.4} aria-hidden="true" />
        Jadwalkan
      </button>

      {/* Portalled so a transformed ancestor (route cards animate) cannot trap the fixed overlay. */}
      {dialog && typeof document !== "undefined" ? createPortal(dialog, document.body) : null}
    </>
  );
}
