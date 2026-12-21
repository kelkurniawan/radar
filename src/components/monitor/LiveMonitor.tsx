"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { animate, stagger } from "animejs";
import {
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Info,
  LoaderCircle,
  MapPin,
  RefreshCw,
  Send,
  ShieldAlert,
  UserPlus,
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
import { formatClockWib, formatDateWib } from "@/lib/format";
import type { PublicUser } from "@/types/auth";
import type {
  MonitorAutoAlert,
  MonitorReport,
  MonitorReportType,
  MonitorSeverity,
  MonitorSnapshot,
  SocialAccount,
} from "@/types/monitor";
import {
  DEFAULT_SOFT_LAYERS,
  TRANSIT_SCHEDULE_META,
  type SoftLayerVisibility,
} from "@/lib/softmap/network";
import { SoftIncidentIcon } from "@/components/softmap/icons";
import { MonitorMapPanel } from "./MonitorMapPanel";
import { SocialFeedPanel } from "./SocialFeedPanel";
import { VehicleProgressRail } from "./VehicleProgressRail";
import {
  ALERT_KIND_LABELS,
  SEVERITY_LABELS,
  SOURCE_LABELS,
  TYPE_LABELS,
  TYPE_OPTIONS,
  formatRelativeTime,
  markerColor,
  prefersReducedMotion,
  severityAccent,
} from "./monitorMeta";

const REGION_ORDER = ["Jakarta", "Bogor", "Depok", "Tangerang", "Bekasi"] as const;
const LOCATIONS_BY_REGION = REGION_ORDER.map((region) => ({
  region,
  locations: COMMUTER_LOCATIONS.filter((location) => location.region === region),
}));

type SourceFilter = "all" | "manual" | "waze-feed" | "tomtom" | "petabencana" | "news";
type TypeFilter = "all" | MonitorReportType;
type LoadMode = "initial" | "refresh" | "silent";

async function readApiError(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as { error?: { message?: string } };
    if (typeof body.error?.message === "string" && body.error.message.trim()) return body.error.message;
  } catch {
    // ignore non-JSON error bodies
  }
  return fallback;
}

export interface LiveMonitorProps {
  initialSnapshot: MonitorSnapshot | null;
  user: PublicUser | null;
  socialAccounts?: readonly SocialAccount[];
}

export function LiveMonitor({ initialSnapshot, user, socialAccounts = [] }: LiveMonitorProps) {
  const [snapshot, setSnapshot] = useState<MonitorSnapshot | null>(initialSnapshot);
  const [loading, setLoading] = useState(initialSnapshot === null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const [layers, setLayers] = useState<SoftLayerVisibility>(DEFAULT_SOFT_LAYERS);
  const [clockMs, setClockMs] = useState<number>(() =>
    initialSnapshot ? new Date(initialSnapshot.generatedAt).getTime() : 0,
  );

  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");

  const seqRef = useRef(0);
  const mapWrapRef = useRef<HTMLDivElement>(null);

  // One-second clock keeps progress bars and vehicle positions moving without refetching.
  useEffect(() => {
    setClockMs(Date.now());
    const timer = window.setInterval(() => setClockMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const toggleLayer = useCallback((key: keyof SoftLayerVisibility) => {
    setLayers((previous) => ({ ...previous, [key]: !previous[key] }));
  }, []);

  const selectIncident = useCallback((id: string | null) => {
    setSelectedId(id);
    if (id) setSelectedVehicleId(null);
  }, []);

  const selectVehicle = useCallback((id: string | null) => {
    setSelectedVehicleId(id);
    if (id) setSelectedId(null);
  }, []);

  const focusMapOnMobile = useCallback(() => {
    if (typeof window === "undefined") return;
    if (!window.matchMedia("(max-width: 1023px)").matches) return;
    mapWrapRef.current?.scrollIntoView({
      behavior: prefersReducedMotion() ? "auto" : "smooth",
      block: "start",
    });
  }, []);

  const selectIncidentFromList = useCallback(
    (id: string) => {
      selectIncident(id);
      focusMapOnMobile();
    },
    [focusMapOnMobile, selectIncident],
  );

  const load = useCallback(async (mode: LoadMode) => {
    const seq = ++seqRef.current;
    if (mode === "initial") setLoading(true);
    if (mode === "refresh") setRefreshing(true);
    setError(null);
    try {
      const response = await fetch("/api/monitor", {
        cache: "no-store",
        credentials: "same-origin",
      });
      if (!response.ok) {
        throw new Error(await readApiError(response, "Gagal memuat data live monitor."));
      }
      const body = (await response.json()) as { snapshot?: MonitorSnapshot };
      if (!body.snapshot || !Array.isArray(body.snapshot.reports) || !Array.isArray(body.snapshot.autoAlerts)) {
        throw new Error("Respons live monitor tidak valid.");
      }
      if (seq === seqRef.current) setSnapshot(body.snapshot);
    } catch (caught) {
      if (seq === seqRef.current) {
        setError(caught instanceof Error ? caught.message : "Gagal memuat data live monitor.");
      }
    } finally {
      if (seq === seqRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    if (initialSnapshot === null) void load("initial");
  }, [initialSnapshot, load]);

  const refreshSeconds = snapshot?.refreshAfterSeconds ?? 30;
  useEffect(() => {
    if (refreshSeconds <= 0) return;
    const timer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void load("silent");
    }, Math.max(10, refreshSeconds) * 1000);
    return () => window.clearInterval(timer);
  }, [refreshSeconds, load]);

  const nowMs = useMemo(() => {
    if (clockMs > 0) return clockMs;
    return snapshot ? new Date(snapshot.generatedAt).getTime() : 0;
  }, [clockMs, snapshot]);

  const filteredReports = useMemo(() => {
    if (!snapshot || (sourceFilter !== "all" && sourceFilter !== "manual")) return [];
    return snapshot.reports.filter((report) => typeFilter === "all" || report.type === typeFilter);
  }, [snapshot, sourceFilter, typeFilter]);

  const filteredAlerts = useMemo(() => {
    if (!snapshot || sourceFilter === "manual") return [];
    return snapshot.autoAlerts.filter(
      (alert) =>
        (sourceFilter === "all" || alert.source === sourceFilter) &&
        (typeFilter === "all" || alert.type === typeFilter),
    );
  }, [snapshot, sourceFilter, typeFilter]);

  /* ----------------------------- Report form ----------------------------- */

  const [type, setType] = useState<MonitorReportType>("macet");
  const [severity, setSeverity] = useState<MonitorSeverity>("medium");
  const [locationId, setLocationId] = useState("");
  const [landmark, setLandmark] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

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
      if (body.report) {
        const created = body.report;
        setSnapshot((previous) =>
          previous
            ? { ...previous, reports: [created, ...previous.reports.filter((item) => item.id !== created.id)] }
            : previous,
        );
      }
      setDescription("");
      setLandmark("");
      setFormSuccess("Laporan terkirim dan tampil di peta selama 3 jam.");
      void load("silent");
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : "Gagal mengirim laporan kondisi jalan.");
    } finally {
      setSubmitting(false);
    }
  };

  /* ------------------------------- Resolve ------------------------------- */

  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const handleResolve = async (reportId: string) => {
    if (resolvingId) return;
    setResolvingId(reportId);
    setActionError(null);
    setActionSuccess(null);
    try {
      const response = await fetch(`/api/monitor/reports/${encodeURIComponent(reportId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ action: "resolve" }),
      });
      if (!response.ok) {
        throw new Error(await readApiError(response, "Gagal menandai laporan selesai."));
      }
      setSnapshot((previous) =>
        previous ? { ...previous, reports: previous.reports.filter((item) => item.id !== reportId) } : previous,
      );
      if (selectedId === reportId) setSelectedId(null);
      setActionSuccess("Laporan ditandai selesai dan dihapus dari peta aktif.");
      void load("silent");
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : "Gagal menandai laporan selesai.");
    } finally {
      setResolvingId(null);
    }
  };

  const totalFiltered = filteredReports.length + filteredAlerts.length;
  const wazeFeed = snapshot?.sources.wazeFeed;
  const tomtomFeed = snapshot?.sources?.tomtom;
  const petabencanaFeed = snapshot?.sources.petabencana;
  const newsFeed = snapshot?.sources.news;
  const tomtomActive = tomtomFeed?.status === "active";

  // Stagger the visible incident cards with Anime.js whenever the filtered set changes.
  const cardsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const container = cardsRef.current;
    if (!container || prefersReducedMotion()) return;
    const cards = container.querySelectorAll<HTMLElement>('[data-anim="monitor-card"]');
    if (cards.length === 0) return;
    const animation = animate(cards, {
      opacity: [0, 1],
      translateY: [12, 0],
      duration: 420,
      delay: stagger(35, { start: 30 }),
      ease: "outQuad",
    });
    return () => {
      animation.pause();
    };
  }, [filteredReports, filteredAlerts]);

  return (
    <div
      data-testid="live-monitor"
      className="mx-auto flex w-full max-w-[1400px] flex-1 flex-col px-3 pb-6 pt-3 sm:px-6 sm:pb-8 sm:pt-5 lg:px-8"
    >
      <div className="rk-rise flex flex-col gap-2.5 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-[72ch]">
          <p className="rk-eyebrow text-[10px] text-moss">RuteKita Live · Jabodetabek</p>
          <h1 className="mt-1.5 text-[22px] font-extrabold leading-[1.12] tracking-[-0.03em] text-ink sm:text-[30px] lg:text-[34px]">
            Aksi di rute &amp; progres kendaraan, saat ini
          </h1>
          <p className="mt-2 hidden text-[13.5px] leading-relaxed text-muted sm:block">
            Laporan komunitas, kondisi lalu lintas, jaringan KRL/MRT/LRT dan bus umum
            (TransJakarta, Transjabodetabek, JakLingko), posisi armada menurut jadwal GTFS, plus
            laporan warga PetaBencana.id, berita insiden Jabodetabek, insiden TomTom Traffic, dan
            feed akun resmi X dalam satu peta halus. Posisi armada adalah estimasi jadwal, bukan GPS
            resmi.
          </p>
        </div>
        <div className="rk-hscroll -mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-0.5 lg:flex-wrap lg:justify-end">
          <span className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-line bg-card px-3 text-[11.5px] font-bold text-ink sm:h-9 sm:text-[12px]">
            <span className="size-1.5 rounded-full bg-coral" aria-hidden="true" />
            {snapshot?.reports.length ?? 0} laporan aktif
          </span>
          <span className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-line bg-card px-3 text-[11.5px] font-bold text-ink sm:h-9 sm:text-[12px]">
            <span className="size-1.5 rounded-full bg-moss" aria-hidden="true" />
            {snapshot?.autoAlerts.length ?? 0} peringatan otomatis
          </span>
          {snapshot ? (
            <span className="inline-flex h-8 shrink-0 items-center rounded-full border border-line bg-sand px-3 font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-ink/70 sm:h-9 sm:text-[10.5px]">
              Diperbarui {formatClockWib(snapshot.generatedAt)}
            </span>
          ) : null}
        </div>
      </div>

      <div className="mt-3 flex flex-col gap-4 lg:mt-5 lg:grid lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:items-start lg:gap-5">
        <div
          ref={mapWrapRef}
          className="order-1 min-w-0 scroll-mt-16 lg:sticky lg:top-[76px] lg:col-start-1 lg:row-span-2 lg:row-start-1"
        >
          <div className="h-[calc(100dvh-450px)] min-h-[320px] max-h-[620px] lg:h-[560px] lg:max-h-none xl:h-[600px]">
            <MonitorMapPanel
              reports={filteredReports}
              autoAlerts={filteredAlerts}
              selectedId={selectedId}
              onSelect={selectIncident}
              nowMs={nowMs}
              selectedVehicleId={selectedVehicleId}
              onSelectVehicle={selectVehicle}
              layers={layers}
              onToggleLayer={toggleLayer}
              tomtomActive={tomtomActive}
            />
          </div>
          <div className="mt-3">
            <VehicleProgressRail
              clockMs={nowMs}
              layers={layers}
              selectedVehicleId={selectedVehicleId}
              onSelectVehicle={selectVehicle}
            />
          </div>
          <p className="mt-2 px-1 text-[11px] leading-relaxed text-muted sm:text-[11.5px]">
            Ketuk lencana insiden atau ikon armada untuk detail. Posisi armada dihitung dari jadwal
            GTFS dan merupakan estimasi, bukan GPS resmi operator. Kondisi lalu lintas adalah
            estimasi berbasis jam sibuk WIB, kecuali saat lapisan arus TomTom aktif (data live
            © TomTom). Peta dasar gratis dari OpenFreeMap (OpenMapTiles, OpenStreetMap contributors)
            dengan gaya RuteKita Soft; gunakan tombol 2D/3D untuk kemiringan. Tautan Buka Waze
            membuka peta resmi Waze di tab baru.
          </p>
        </div>

        <div className="order-3 flex min-w-0 flex-col gap-4 lg:col-start-2 lg:row-start-2">
          <section
            aria-labelledby="monitor-report-heading"
            className="order-1 rounded-[24px] border border-line bg-card p-4 shadow-panel sm:p-5"
          >
            <h2
              id="monitor-report-heading"
              className="text-[15px] font-extrabold tracking-[-0.02em] text-ink"
            >
              Laporkan kondisi di jalan
            </h2>
            <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
              Bantu komuter lain dengan laporan singkat. Jangan mencantumkan data pribadi atau
              alamat rumah.
            </p>

            {user ? (
              <form
                data-testid="monitor-report-form"
                onSubmit={handleSubmit}
                className="mt-4 flex flex-col gap-3"
                noValidate
              >
                <p className="text-[11.5px] font-medium text-muted">
                  Melapor sebagai <span className="font-bold text-ink">{user.name}</span>
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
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
                  <div className="flex flex-col gap-1.5">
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
                    <ShieldAlert className="mt-0.5 size-4 shrink-0 text-coral" strokeWidth={2.3} aria-hidden="true" />
                    <span>{formError}</span>
                  </div>
                ) : null}
                {formSuccess ? (
                  <div data-testid="monitor-form-success" role="status" className={successBannerClass}>
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-moss" strokeWidth={2.3} aria-hidden="true" />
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
              <div data-testid="monitor-report-gate" className="mt-4 rounded-[18px] bg-sand p-4">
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
          </section>

          <section
            aria-labelledby="monitor-sources-heading"
            className="order-2 rounded-[24px] border border-line bg-card p-4 shadow-soft sm:p-5"
          >
            <h2
              id="monitor-sources-heading"
              className="text-[15px] font-extrabold tracking-[-0.02em] text-ink"
            >
              Sumber pemantauan
            </h2>
            <ul className="mt-3 flex flex-col gap-2.5">
              <SourceRow
                testId="monitor-source-schedule"
                label="Jadwal transportasi umum (GTFS)"
                status="Aktif"
                tone="ok"
                description="Rute, stasiun, dan posisi armada KRL, MRT, LRT, TransJakarta, Transjabodetabek, JakLingko, Royaltrans, dan Bus Integrasi diperkirakan dari jadwal GTFS pada waktu WIB saat ini — bukan GPS langsung. Sumber: Open-KRL (CC-BY-4.0, jadwal hari kerja), GTFS TransJakarta, dan ModaHub/PetakPeta untuk MRT & LRT (tidak resmi)."
                extra={`Jadwal diperbarui ${formatDateWib(TRANSIT_SCHEDULE_META.generatedAt)} · ${TRANSIT_SCHEDULE_META.sources.length} sumber`}
              />
              <SourceRow
                label="Estimasi lalu lintas & peta halus"
                status="Aktif"
                tone="ok"
                description="Gaya peta RuteKita Soft dan lapisan lalu lintas adalah estimasi berbasis jam sibuk WIB, bukan sensor lapangan atau data resmi operator. Saat TomTom aktif, garis estimasi diganti ubin arus lalu lintas TomTom langsung di peta."
              />
              <SourceRow
                label="Lalu lintas Google Maps"
                status={snapshot?.sources.googleTrafficLayer ? "Aktif" : "Perlu konfigurasi"}
                tone={snapshot?.sources.googleTrafficLayer ? "ok" : "warn"}
                description={
                  snapshot?.sources.googleTrafficLayer
                    ? "Lapisan lalu lintas langsung Google Maps aktif di peta RuteKita."
                    : "Opsional. Set NEXT_PUBLIC_GOOGLE_MAPS_API_KEY untuk memakai peta dan lapisan lalu lintas Google Maps."
                }
              />
              <SourceRow
                testId="monitor-source-waze-map"
                label="Peta Waze"
                status="Tersedia"
                tone="ok"
                description="Peta Waze interaktif dapat dibuka lewat tautan Buka Waze di panel peta (tab baru)."
              />
              <SourceRow
                testId="monitor-source-waze-feed"
                dataStatus={wazeFeed?.status ?? "not-configured"}
                label="Feed insiden Waze otomatis"
                status={
                  wazeFeed?.status === "active"
                    ? "Aktif"
                    : wazeFeed?.status === "error"
                      ? "Gagal dimuat"
                      : "Belum dikonfigurasi"
                }
                tone={wazeFeed?.status === "active" ? "ok" : wazeFeed?.status === "error" ? "error" : "warn"}
                description={
                  wazeFeed?.message ??
                  "Set WAZE_FEED_URL (dan WAZE_FEED_TOKEN bila diperlukan) untuk menarik peringatan otomatis."
                }
                extra={
                  wazeFeed?.lastFetchedAt
                    ? `Terakhir diambil ${formatClockWib(wazeFeed.lastFetchedAt)}`
                    : undefined
                }
              />
              <SourceRow
                testId="monitor-source-tomtom"
                dataStatus={tomtomFeed?.status ?? "not-configured"}
                label="Feed lalu lintas TomTom"
                status={
                  tomtomFeed?.status === "active"
                    ? "Aktif"
                    : tomtomFeed?.status === "error"
                      ? "Gagal dimuat"
                      : "Belum dikonfigurasi"
                }
                tone={
                  tomtomFeed?.status === "active"
                    ? "ok"
                    : tomtomFeed?.status === "error"
                      ? "error"
                      : "warn"
                }
                description={
                  tomtomFeed?.message ??
                  "Opsional. Set TOMTOM_API_KEY dari paket gratis TomTom (tanpa kartu kredit) untuk insiden jalan dan arus lalu lintas langsung di peta."
                }
                extra={
                  tomtomFeed?.configured
                    ? `Atribusi: © TomTom${
                        tomtomFeed.lastFetchedAt
                          ? ` · terakhir diambil ${formatClockWib(tomtomFeed.lastFetchedAt)}`
                          : ""
                      }`
                    : undefined
                }
              />
              <SourceRow
                testId="monitor-source-petabencana"
                dataStatus={petabencanaFeed?.status ?? "unknown"}
                label="Laporan warga PetaBencana.id"
                status={
                  petabencanaFeed?.status === "active"
                    ? "Aktif"
                    : petabencanaFeed?.status === "error"
                      ? "Gagal dimuat"
                      : "Belum tersedia"
                }
                tone={
                  petabencanaFeed?.status === "active"
                    ? "ok"
                    : petabencanaFeed?.status === "error"
                      ? "error"
                      : "warn"
                }
                description={
                  petabencanaFeed?.message ??
                  "Laporan bencana & banjir warga Jakarta dari API publik PetaBencana.id (tanpa kunci)."
                }
                extra={`Atribusi: PetaBencana.id (CC BY-NC 4.0 / CC BY 4.0) · titik & waktu dari pelapor${
                  petabencanaFeed?.lastFetchedAt
                    ? ` · terakhir diambil ${formatClockWib(petabencanaFeed.lastFetchedAt)}`
                    : ""
                }`}
              />
              <SourceRow
                testId="monitor-source-news"
                dataStatus={newsFeed?.status ?? "unknown"}
                label="Berita insiden (RSS media)"
                status={
                  newsFeed?.status === "active"
                    ? "Aktif"
                    : newsFeed?.status === "error"
                      ? "Gagal dimuat"
                      : "Belum tersedia"
                }
                tone={newsFeed?.status === "active" ? "ok" : newsFeed?.status === "error" ? "error" : "warn"}
                description={
                  newsFeed?.message ??
                  "Judul berita dari RSS publik Detik, CNN Indonesia, Antara, Tribun Jakarta, Warta Kota, dan CNBC Indonesia yang cocok dengan insiden Jabodetabek. Lokasi adalah perkiraan dari kata kunci judul; klik untuk membaca sumber aslinya."
                }
                extra={
                  newsFeed?.lastFetchedAt
                    ? `Terakhir diambil ${formatClockWib(newsFeed.lastFetchedAt)}`
                    : undefined
                }
              />
            </ul>
          </section>

          <SocialFeedPanel accounts={socialAccounts} />
        </div>

      <section
        aria-labelledby="monitor-feed-heading"
        className="order-2 min-w-0 lg:col-start-2 lg:row-start-1 lg:mt-0"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
          <div>
            <p className="rk-eyebrow text-[10px] text-moss">Daftar kejadian</p>
            <h2
              id="monitor-feed-heading"
              className="mt-1 text-[20px] font-extrabold tracking-[-0.025em] text-ink"
            >
              Laporan &amp; peringatan aktif
            </h2>
          </div>
          <div className="grid grid-cols-2 items-end gap-2 sm:flex sm:flex-wrap">
            <label className="flex min-w-0 flex-col gap-1">
              <span className={hintClass}>Sumber</span>
              <select
                data-testid="monitor-filter-source"
                className={`${selectClass} h-10 w-full min-w-0 sm:w-auto sm:min-w-[150px]`}
                value={sourceFilter}
                onChange={(event) => setSourceFilter(event.target.value as SourceFilter)}
              >
                <option value="all">Semua sumber</option>
                <option value="manual">{SOURCE_LABELS.manual}</option>
                <option value="waze-feed">{SOURCE_LABELS["waze-feed"]}</option>
                <option value="tomtom">{SOURCE_LABELS.tomtom}</option>
                <option value="petabencana">{SOURCE_LABELS.petabencana}</option>
                <option value="news">{SOURCE_LABELS.news}</option>
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-1">
              <span className={hintClass}>Jenis</span>
              <select
                data-testid="monitor-filter-type"
                className={`${selectClass} h-10 w-full min-w-0 sm:w-auto sm:min-w-[150px]`}
                value={typeFilter}
                onChange={(event) => setTypeFilter(event.target.value as TypeFilter)}
              >
                <option value="all">Semua jenis</option>
                {TYPE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              data-testid="monitor-refresh"
              onClick={() => void load("refresh")}
              disabled={refreshing}
              className={`${secondaryButtonClass} col-span-2 w-full sm:col-span-1 sm:w-auto`}
            >
              <RefreshCw
                className={`size-3.5 ${refreshing ? "motion-safe:animate-spin" : ""}`}
                strokeWidth={2.3}
                aria-hidden="true"
              />
              {refreshing ? "Memuat…" : "Muat ulang"}
            </button>
          </div>
        </div>

        {error ? (
          <div data-testid="monitor-error" role="alert" className={`mt-4 ${errorBannerClass}`}>
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-coral" strokeWidth={2.3} aria-hidden="true" />
            <span className="min-w-0 flex-1">{error}</span>
            <button
              type="button"
              data-testid="monitor-retry"
              onClick={() => void load(snapshot ? "refresh" : "initial")}
              className="shrink-0 rounded-full border border-line bg-card px-3 py-1 text-[12px] font-bold text-ink"
            >
              Coba lagi
            </button>
          </div>
        ) : null}

        {actionError ? (
          <div role="alert" className={`mt-4 ${errorBannerClass}`}>
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-coral" strokeWidth={2.3} aria-hidden="true" />
            <span>{actionError}</span>
          </div>
        ) : null}
        {actionSuccess ? (
          <div role="status" className={`mt-4 ${successBannerClass}`}>
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-moss" strokeWidth={2.3} aria-hidden="true" />
            <span>{actionSuccess}</span>
          </div>
        ) : null}

        {loading && !snapshot ? (
          <div
            data-testid="monitor-loading"
            className="mt-4 flex items-center gap-2 rounded-[24px] border border-line bg-card px-4 py-5 text-[13px] font-medium text-muted"
          >
            <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" />
            Memuat data live monitor…
          </div>
        ) : snapshot ? (
          totalFiltered === 0 ? (
            <div
              data-testid="monitor-empty"
              className="mt-4 rounded-[24px] border border-dashed border-line bg-card/70 px-4 py-8 text-center"
            >
              <p className="text-[14px] font-bold text-ink">Belum ada kejadian untuk filter ini</p>
              <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
                Coba ganti filter sumber atau jenis, muat ulang, atau kirim laporan baru bila
                melihat gangguan di sekitarmu.
              </p>
            </div>
          ) : (
            <div ref={cardsRef} className="mt-4 flex flex-col gap-6">
              {filteredReports.length > 0 ? (
                <div>
                  <h3 className="text-[13px] font-extrabold uppercase tracking-[0.08em] text-ink/70">
                    Laporan komunitas ({filteredReports.length})
                  </h3>
                  <div className="mt-2.5 grid gap-3 md:grid-cols-2 lg:grid-cols-1">
                    {filteredReports.map((report) => (
                      <ReportCard
                        key={report.id}
                        report={report}
                        nowMs={nowMs}
                        selected={selectedId === report.id}
                        resolving={resolvingId === report.id}
                        onSelect={() => selectIncidentFromList(report.id)}
                        onResolve={() => void handleResolve(report.id)}
                      />
                    ))}
                  </div>
                </div>
              ) : null}

              {filteredAlerts.length > 0 ? (
                <div>
                  <h3 className="text-[13px] font-extrabold uppercase tracking-[0.08em] text-ink/70">
                    Peringatan otomatis ({filteredAlerts.length})
                  </h3>
                  <div className="mt-2.5 grid gap-3 md:grid-cols-2 lg:grid-cols-1">
                    {filteredAlerts.map((alert) => (
                      <AutoAlertCard
                        key={alert.id}
                        alert={alert}
                        nowMs={nowMs}
                        selected={selectedId === alert.id}
                        onSelect={() => selectIncidentFromList(alert.id)}
                      />
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          )
        ) : null}

        {snapshot?.disclaimer ? (
          <div className="mt-6 flex items-start gap-2.5 rounded-[18px] border border-line bg-sand px-3.5 py-3">
            <Info className="mt-0.5 size-4 shrink-0 text-moss" strokeWidth={2.3} aria-hidden="true" />
            <p className="min-w-0 text-[11.5px] leading-relaxed text-ink/75">{snapshot.disclaimer}</p>
          </div>
        ) : null}
      </section>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Small pieces                                                              */
/* -------------------------------------------------------------------------- */

interface SourceRowProps {
  label: string;
  status: string;
  tone: "ok" | "warn" | "error";
  description: string;
  extra?: string;
  testId?: string;
  dataStatus?: string;
}

function SourceRow({ label, status, tone, description, extra, testId, dataStatus }: SourceRowProps) {
  const toneClass =
    tone === "ok"
      ? "border-moss/30 bg-mint/70 text-forest"
      : tone === "error"
        ? "border-coral/40 bg-[#fff4ee] text-[#8a2c0d]"
        : "border-line bg-sand text-ink/75";
  return (
    <li
      data-testid={testId}
      data-status={dataStatus}
      className="rounded-[16px] border border-line/80 bg-sand/60 px-3.5 py-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[12.5px] font-bold text-ink">{label}</span>
        <span
          className={`inline-flex h-6 items-center rounded-full border px-2 text-[10.5px] font-bold uppercase tracking-[0.05em] ${toneClass}`}
        >
          {status}
        </span>
      </div>
      <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink/75">{description}</p>
      {extra ? <p className="mt-1 font-mono text-[10px] text-muted">{extra}</p> : null}
    </li>
  );
}

function Chip({ children, color }: { children: ReactNode; color?: string }) {
  return (
    <span
      className="inline-flex h-6 items-center rounded-full px-2 text-[10.5px] font-bold uppercase tracking-[0.05em] text-paper"
      style={{ backgroundColor: color ?? "#153F35" }}
    >
      {children}
    </span>
  );
}

function SeverityChip({ severity }: { severity: MonitorSeverity }) {
  return (
    <span
      className="inline-flex h-6 items-center rounded-full border px-2 text-[10.5px] font-bold"
      style={{ borderColor: `${severityAccent(severity)}55`, color: severityAccent(severity) }}
    >
      {SEVERITY_LABELS[severity]}
    </span>
  );
}

interface ReportCardProps {
  report: MonitorReport;
  nowMs: number;
  selected: boolean;
  resolving: boolean;
  onSelect: () => void;
  onResolve: () => void;
}

function ReportCard({ report, nowMs, selected, resolving, onSelect, onResolve }: ReportCardProps) {
  return (
    <article
      data-testid="monitor-alert-card"
      data-kind="report"
      data-id={report.id}
      data-anim="monitor-card"
      className={[
        "flex min-w-0 flex-col rounded-[24px] border bg-card p-4 shadow-soft transition-colors duration-150",
        selected ? "border-moss/60 ring-2 ring-mint" : "border-line",
      ].join(" ")}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <SoftIncidentIcon type={report.type} severity={report.severity} size={30} />
        <Chip color={markerColor(report)}>{TYPE_LABELS[report.type]}</Chip>
        <SeverityChip severity={report.severity} />
        <span className="inline-flex h-6 items-center rounded-full border border-line bg-sand px-2 text-[10.5px] font-bold text-ink/70">
          Komunitas
        </span>
      </div>
      <button
        type="button"
        onClick={onSelect}
        className="mt-2.5 flex items-start gap-1.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
      >
        <MapPin className="mt-0.5 size-4 shrink-0 text-moss" strokeWidth={2.3} aria-hidden="true" />
        <span className="min-w-0">
          <span className="block text-[14px] font-extrabold leading-snug tracking-[-0.015em] text-ink">
            {report.locationName}
          </span>
          <span className="mt-0.5 block text-[11.5px] font-medium text-muted">{report.region}</span>
        </span>
      </button>
      {report.landmark ? (
        <p className="mt-2 text-[12px] font-semibold text-ink/80">Patokan: {report.landmark}</p>
      ) : null}
      <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink/80">{report.description}</p>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-3">
        <span className="text-[11px] font-medium text-muted">
          {report.reporterName} · {formatRelativeTime(report.createdAt, nowMs)}
        </span>
        <div className="flex items-center gap-1.5">
          {report.isOwner ? (
            <button
              type="button"
              data-testid="monitor-resolve"
              onClick={onResolve}
              disabled={resolving}
              className="inline-flex h-8 items-center justify-center rounded-full border border-line bg-card px-3 text-[11.5px] font-bold text-ink transition-colors duration-150 hover:bg-mint/50 disabled:cursor-not-allowed disabled:opacity-55"
            >
              {resolving ? "Menandai…" : "Tandai selesai"}
            </button>
          ) : null}
          <button
            type="button"
            onClick={onSelect}
            className="inline-flex h-8 items-center justify-center rounded-full bg-mint/70 px-3 text-[11.5px] font-bold text-forest transition-colors duration-150 hover:bg-mint"
          >
            Lihat di peta
          </button>
        </div>
      </div>
    </article>
  );
}

interface AutoAlertCardProps {
  alert: MonitorAutoAlert;
  nowMs: number;
  selected: boolean;
  onSelect: () => void;
}

function AutoAlertCard({ alert, nowMs, selected, onSelect }: AutoAlertCardProps) {
  const [imageBroken, setImageBroken] = useState(false);
  const place = alert.street || alert.city || "Jabodetabek";
  const subtitle = [alert.city, alert.street && alert.city ? alert.street : ""].filter(Boolean).join(" · ");
  const kindLabel = ALERT_KIND_LABELS[alert.source] ?? "Otomatis";
  const showImage = Boolean(alert.imageUrl) && !imageBroken;
  return (
    <article
      data-testid="monitor-alert-card"
      data-kind="auto"
      data-id={alert.id}
      data-source={alert.source}
      data-anim="monitor-card"
      className={[
        "flex min-w-0 flex-col rounded-[24px] border bg-card p-4 shadow-soft transition-colors duration-150",
        selected ? "border-moss/60 ring-2 ring-mint" : "border-line",
      ].join(" ")}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <SoftIncidentIcon type={alert.type} severity={alert.severity} size={30} />
        <Chip color={markerColor(alert)}>{TYPE_LABELS[alert.type]}</Chip>
        <SeverityChip severity={alert.severity} />
        <span
          data-testid="alert-source-chip"
          className="inline-flex h-6 items-center rounded-full border border-line bg-sand px-2 text-[10.5px] font-bold text-ink/70"
        >
          {alert.sourceLabel} · {kindLabel}
        </span>
        {alert.locationApproximate ? (
          <span
            data-testid="alert-approx-chip"
            title="Lokasi ditentukan dari kata kunci judul berita, bukan titik kejadian resmi."
            className="inline-flex h-6 items-center rounded-full border border-dashed border-coral/50 bg-[#fff4ee] px-2 text-[10.5px] font-bold text-[#8a2c0d]"
          >
            Lokasi perkiraan
          </span>
        ) : null}
      </div>
      <button
        type="button"
        onClick={onSelect}
        className="mt-2.5 flex items-start gap-1.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
      >
        <MapPin className="mt-0.5 size-4 shrink-0 text-moss" strokeWidth={2.3} aria-hidden="true" />
        <span className="min-w-0">
          <span className="block text-[14px] font-extrabold leading-snug tracking-[-0.015em] text-ink">
            {place}
          </span>
          {subtitle && subtitle !== place ? (
            <span className="mt-0.5 block text-[11.5px] font-medium text-muted">{subtitle}</span>
          ) : null}
        </span>
      </button>
      {alert.title ? (
        alert.url ? (
          <a
            data-testid="alert-headline"
            href={alert.url}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1.5 text-[13.5px] font-extrabold leading-snug tracking-[-0.01em] text-ink underline-offset-2 hover:text-forest hover:underline"
          >
            {alert.title}
          </a>
        ) : (
          <p className="mt-1.5 text-[13.5px] font-extrabold leading-snug tracking-[-0.01em] text-ink">
            {alert.title}
          </p>
        )
      ) : null}
      {showImage && alert.imageUrl ? (
        <img
          src={alert.imageUrl}
          alt={`Foto laporan warga di ${place}`}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImageBroken(true)}
          className="mt-2.5 aspect-[16/9] w-full rounded-[16px] border border-line object-cover"
        />
      ) : null}
      {alert.description ? (
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink/80">{alert.description}</p>
      ) : null}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-3">
        <span className="min-w-0 text-[11px] font-medium text-muted">
          {formatRelativeTime(alert.occurredAt, nowMs)} · {formatClockWib(alert.occurredAt)} ·{" "}
          {alert.sourceLabel}
        </span>
        <div className="flex items-center gap-1.5">
          {alert.url ? (
            <a
              data-testid="alert-source-link"
              href={alert.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center justify-center gap-1 rounded-full border border-line bg-card px-3 text-[11.5px] font-bold text-forest transition-colors duration-150 hover:bg-mint/50"
            >
              Baca di {alert.sourceLabel}
              <ExternalLink className="size-3" strokeWidth={2.3} aria-hidden="true" />
            </a>
          ) : null}
          <button
            type="button"
            onClick={onSelect}
            className="inline-flex h-8 items-center justify-center rounded-full bg-mint/70 px-3 text-[11.5px] font-bold text-forest transition-colors duration-150 hover:bg-mint"
          >
            Lihat di peta
          </button>
        </div>
      </div>
    </article>
  );
}
