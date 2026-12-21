"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowRight,
  CheckCircle2,
  LoaderCircle,
  Send,
  ShieldAlert,
  UserPlus,
  X,
} from "lucide-react";
import {
  errorBannerClass,
  fieldClass,
  hintClass,
  labelClass,
  primaryButtonClass,
  secondaryButtonClass,
  selectClass,
  successBannerClass,
  textareaClass,
} from "@/components/auth/formStyles";
import { COMMUTER_LOCATIONS } from "@/lib/engine/locations";
import type { PublicUser } from "@/types/auth";
import type { MonitorReport, MonitorReportType, MonitorSeverity } from "@/types/monitor";
import { SEVERITY_LABELS, TYPE_OPTIONS } from "./monitorMeta";

const REGION_ORDER = ["Jakarta", "Bogor", "Depok", "Tangerang", "Bekasi"] as const;
const LOCATIONS_BY_REGION = REGION_ORDER.map((region) => ({
  region,
  locations: COMMUTER_LOCATIONS.filter((location) => location.region === region),
}));

async function readApiError(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as { error?: { message?: string } };
    if (typeof body.error?.message === "string" && body.error.message.trim()) return body.error.message;
  } catch {
    // ignore non-JSON error bodies
  }
  return fallback;
}

export interface ReportDialogProps {
  open: boolean;
  onClose: () => void;
  user: PublicUser | null;
  onCreated: (report: MonitorReport) => void;
}

/**
 * Report composer opened from the map action. Uses a native modal dialog so focus
 * stays inside, Escape closes it, and the map stays visible behind the backdrop.
 */
export function ReportDialog({ open, onClose, user, onCreated }: ReportDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [type, setType] = useState<MonitorReportType>("macet");
  const [severity, setSeverity] = useState<MonitorSeverity>("medium");
  const [locationId, setLocationId] = useState("");
  const [landmark, setLandmark] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setFormError(null);
      setFormSuccess(null);
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const closeDialog = () => {
    setFormError(null);
    setFormSuccess(null);
    onClose();
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setFormError(null);
    setFormSuccess(null);
    try {
      const response = await fetch("/api/monitor/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ type, severity, locationId, landmark, description }),
      });
      if (!response.ok) {
        throw new Error(await readApiError(response, "Gagal mengirim laporan kondisi jalan."));
      }
      const body = (await response.json()) as { report?: MonitorReport };
      if (body.report) onCreated(body.report);
      setDescription("");
      setLandmark("");
      setFormSuccess("Laporan terkirim dan tampil di peta selama 3 jam.");
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : "Gagal mengirim laporan kondisi jalan.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      data-testid="monitor-report-dialog"
      aria-labelledby="monitor-report-heading"
      onCancel={(event) => {
        event.preventDefault();
        closeDialog();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) closeDialog();
      }}
      className="rk-report-dialog fixed bottom-0 left-0 right-0 top-auto m-0 max-h-[90dvh] w-full max-w-none overflow-hidden rounded-t-[24px] border-0 border-t border-line bg-card p-0 text-ink shadow-[0_-18px_44px_-24px_rgba(18,33,27,0.5)] backdrop:bg-ink/45 lg:bottom-auto lg:left-auto lg:right-4 lg:top-1/2 lg:max-h-[84dvh] lg:w-[var(--rk-panel-w)] lg:-translate-y-1/2 lg:rounded-[24px] lg:border lg:shadow-panel"
    >
      <div className="flex min-h-0 flex-col" style={{ maxHeight: "inherit" }}>
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-4 py-2 sm:px-5">
          <h2
            id="monitor-report-heading"
            className="text-[15px] font-extrabold tracking-[-0.02em] text-ink"
          >
            Laporkan kondisi di jalan
          </h2>
          <button
            type="button"
            data-testid="monitor-report-close"
            aria-label="Tutup formulir laporan"
            onClick={closeDialog}
            className="-mr-1.5 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted transition-colors duration-150 hover:bg-sand hover:text-ink"
          >
            <X className="size-4.5" strokeWidth={2.4} aria-hidden="true" />
          </button>
        </div>

        <div className="rk-scrollbar min-h-0 overflow-y-auto overscroll-contain px-4 pb-5 pt-4 sm:px-5">
          <p className="text-[12.5px] leading-relaxed text-muted">
            Bantu komuter lain dengan laporan singkat. Jangan mencantumkan data pribadi atau alamat
            rumah.
          </p>

          {user ? (
            <form
              data-testid="monitor-report-form"
              onSubmit={handleSubmit}
              className="mt-3.5 flex flex-col gap-3"
              noValidate
            >
              <p className="text-[11.5px] font-medium text-muted">
                Melapor sebagai <span className="font-bold text-ink">{user.name}</span>
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div className="flex min-w-0 flex-col gap-1.5">
                  <label htmlFor="monitor-type" className={labelClass}>
                    Jenis
                  </label>
                  <select
                    id="monitor-type"
                    data-testid="monitor-type"
                    className={selectClass}
                    value={type}
                    onChange={(event) => setType(event.target.value as MonitorReportType)}
                  >
                    {TYPE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex min-w-0 flex-col gap-1.5">
                  <label htmlFor="monitor-severity" className={labelClass}>
                    Keparahan
                  </label>
                  <select
                    id="monitor-severity"
                    data-testid="monitor-severity"
                    className={selectClass}
                    value={severity}
                    onChange={(event) => setSeverity(event.target.value as MonitorSeverity)}
                  >
                    <option value="low">{SEVERITY_LABELS.low}</option>
                    <option value="medium">{SEVERITY_LABELS.medium}</option>
                    <option value="high">{SEVERITY_LABELS.high}</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="monitor-location" className={labelClass}>
                  Lokasi
                </label>
                <select
                  id="monitor-location"
                  data-testid="monitor-location"
                  className={selectClass}
                  value={locationId}
                  onChange={(event) => setLocationId(event.target.value)}
                >
                  <option value="">Pilih lokasi…</option>
                  {LOCATIONS_BY_REGION.map((group) =>
                    group.locations.length > 0 ? (
                      <optgroup key={group.region} label={group.region}>
                        {group.locations.map((location) => (
                          <option key={location.id} value={location.id}>
                            {location.name}
                          </option>
                        ))}
                      </optgroup>
                    ) : null,
                  )}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="monitor-landmark" className={labelClass}>
                  Patokan <span className="font-medium text-muted">(opsional)</span>
                </label>
                <input
                  id="monitor-landmark"
                  data-testid="monitor-landmark"
                  type="text"
                  maxLength={120}
                  value={landmark}
                  onChange={(event) => setLandmark(event.target.value)}
                  placeholder="Contoh: dekat gerbang tol, seberang stasiun"
                  className={fieldClass}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="monitor-description" className={labelClass}>
                  Deskripsi
                </label>
                <textarea
                  id="monitor-description"
                  data-testid="monitor-description"
                  className={textareaClass}
                  minLength={5}
                  maxLength={300}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="Ceritakan kondisi yang terlihat (5–300 karakter)"
                  required
                />
                <span className={hintClass}>{description.trim().length}/300 karakter</span>
              </div>

              {formError ? (
                <div data-testid="monitor-form-error" role="alert" className={errorBannerClass}>
                  <ShieldAlert
                    className="mt-0.5 size-4 shrink-0 text-coral"
                    strokeWidth={2.3}
                    aria-hidden="true"
                  />
                  <span>{formError}</span>
                </div>
              ) : null}
              {formSuccess ? (
                <div data-testid="monitor-form-success" role="status" className={successBannerClass}>
                  <CheckCircle2
                    className="mt-0.5 size-4 shrink-0 text-moss"
                    strokeWidth={2.3}
                    aria-hidden="true"
                  />
                  <span>{formSuccess}</span>
                </div>
              ) : null}

              <button
                type="submit"
                data-testid="monitor-submit"
                disabled={submitting}
                className={`${primaryButtonClass} w-full`}
              >
                {submitting ? (
                  <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="size-4" strokeWidth={2.3} aria-hidden="true" />
                )}
                {submitting ? "Mengirim…" : "Kirim laporan"}
              </button>
            </form>
          ) : (
            <div data-testid="monitor-report-gate" className="mt-3.5 rounded-[18px] bg-sand p-4">
              <p className="text-[13px] leading-relaxed text-ink/85">
                Masuk untuk mengirim laporan komunitas. Kamu tetap bisa melihat peta, laporan
                pengguna lain, dan sumber otomatis tanpa masuk.
              </p>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <Link
                  href="/signin?next=%2F"
                  data-testid="monitor-signin-link"
                  className={`${primaryButtonClass} w-full sm:w-auto`}
                >
                  Masuk untuk melapor
                  <ArrowRight className="size-4" strokeWidth={2.4} aria-hidden="true" />
                </Link>
                <Link
                  href="/signup?next=%2F"
                  data-testid="monitor-signup-link"
                  className={`${secondaryButtonClass} h-11 w-full sm:w-auto`}
                >
                  <UserPlus className="size-4" strokeWidth={2.4} aria-hidden="true" />
                  Daftar akun baru
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}
