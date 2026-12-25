"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { animate, stagger } from "animejs";
import {
  ArrowRight,
  BellRing,
  CheckCircle2,
  ExternalLink,
  Info,
  LoaderCircle,
  LocateFixed,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Siren,
} from "lucide-react";
import { AuthNav } from "@/components/AuthNav";
import { Brand } from "@/components/Brand";
import {
  errorBannerClass,
  hintClass,
  selectClass,
  successBannerClass,
} from "@/components/auth/formStyles";
import { authHrefWithNext } from "@/components/auth/safeNext";
import {
  mergeScheduledTrips,
  readLocalTrips,
  subscribeToScheduledChanges,
} from "@/lib/client/scheduled";
import { formatClockWib, formatDateWib } from "@/lib/format";
import { formatDistanceKm, nearestKm, type GeoPoint } from "@/lib/geo/distance";
import {
  formatDepartureWib,
  formatReminderLead,
  parseInstant,
} from "@/lib/scheduled/reminders";
import type { PublicUser } from "@/types/auth";
import type {
  MonitorAutoAlert,
  MonitorReport,
  MonitorReportType,
  MonitorSeverity,
  MonitorSnapshot,
  SocialAccount,
} from "@/types/monitor";
import type { ScheduledTrip, ScheduledTripView } from "@/types/scheduled";
import {
  DEFAULT_SOFT_LAYERS,
  type SoftLayerVisibility,
  type SoftTransitLine,
  type SoftVehicleSnapshot,
  type SoftmapNetworkMeta,
  type SoftmapNetworkPayload,
} from "@/lib/softmap/network";
import { SoftIncidentIcon } from "@/components/softmap/icons";
import { MapHomeSheet, type HomeTab, type SheetSnap } from "./MapHomeSheet";
import { MonitorMapPanel } from "./MonitorMapPanel";
import { ReportDialog } from "./ReportDialog";
import { SocialFeedPanel } from "./SocialFeedPanel";
import { VehicleProgressRail } from "./VehicleProgressRail";
import {
  ALERT_KIND_LABELS,
  SEVERITY_LABELS,
  SOURCE_LABELS,
  TYPE_LABELS,
  TYPE_OPTIONS,
  displaySourceLabel,
  formatRelativeTime,
  markerColor,
  prefersReducedMotion,
  severityAccent,
} from "./monitorMeta";

type SourceFilter = "all" | "manual" | "waze-feed" | "tomtom" | "petabencana" | "news";
type TypeFilter = "all" | MonitorReportType;
type LoadMode = "initial" | "refresh" | "silent";

/** Automatic alerts are shown newest first, 20 at a time, with scroll or button paging. */
const ALERT_PAGE_SIZE = 20;

async function readApiError(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as { error?: { message?: string } };
    if (typeof body.error?.message === "string" && body.error.message.trim()) return body.error.message;
  } catch {
    // ignore non-JSON error bodies
  }
  return fallback;
}

function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const update = () => setIsDesktop(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return isDesktop;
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
  const [selectedLine, setSelectedLine] = useState<SoftTransitLine | null>(null);
  const [layers, setLayers] = useState<SoftLayerVisibility>(DEFAULT_SOFT_LAYERS);
  const [transitLines, setTransitLines] = useState<readonly SoftTransitLine[]>([]);
  const [transitVehicles, setTransitVehicles] = useState<readonly SoftVehicleSnapshot[]>([]);
  const [scheduleMeta, setScheduleMeta] = useState<SoftmapNetworkMeta | null>(null);
  const [networkLoaded, setNetworkLoaded] = useState(false);
  const [networkRetryToken, setNetworkRetryToken] = useState(0);
  const [clockMs, setClockMs] = useState<number>(() =>
    initialSnapshot ? new Date(initialSnapshot.generatedAt).getTime() : 0,
  );

  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [nearbyOnly, setNearbyOnly] = useState(false);
  const [locating, setLocating] = useState(false);
  const [livePosition, setLivePosition] = useState<GeoPoint | null>(null);
  const [nearbyNotice, setNearbyNotice] = useState<string | null>(null);
  const [visibleAlerts, setVisibleAlerts] = useState(ALERT_PAGE_SIZE);
  const [trips, setTrips] = useState<ScheduledTripView[]>([]);
  const [tripsReady, setTripsReady] = useState(false);

  const [tab, setTab] = useState<HomeTab>("laporan");
  const [snap, setSnap] = useState<SheetSnap>("peek");
  const [reportOpen, setReportOpen] = useState(false);
  const isDesktop = useIsDesktop();

  const seqRef = useRef(0);

  // One-second clock keeps relative times and traffic colours fresh without refetching.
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
    if (id) {
      setSelectedVehicleId(null);
      setSelectedLine(null);
    }
  }, []);

  const selectVehicle = useCallback((id: string | null) => {
    setSelectedVehicleId(id);
    if (id) {
      setSelectedId(null);
      setSelectedLine(null);
    }
  }, []);

  // On phones, picking anything on the map or in a list collapses the sheet back to the
  // tab row so the map and its detail card stay visible.
  const revealOnMap = useCallback(
    (id: string | null) => {
      if (id && !isDesktop) setSnap("peek");
    },
    [isDesktop],
  );

  const selectIncidentFromMap = useCallback(
    (id: string | null) => {
      selectIncident(id);
      revealOnMap(id);
    },
    [revealOnMap, selectIncident],
  );

  const selectVehicleFromMap = useCallback(
    (id: string | null) => {
      selectVehicle(id);
      revealOnMap(id);
    },
    [revealOnMap, selectVehicle],
  );

  const selectLineFromMap = useCallback(
    (line: SoftTransitLine | null) => {
      setSelectedLine(line);
      if (line) {
        setSelectedId(null);
        setSelectedVehicleId(null);
      }
      revealOnMap(line ? line.id : null);
    },
    [revealOnMap],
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

  // Transit lines and vehicle positions come from a cached, compact API and refresh each minute.
  const networkMinute = Math.floor(nowMs / 60_000);
  const linesLoadedRef = useRef(false);
  useEffect(() => {
    if (networkMinute <= 0) return undefined;
    const controller = new AbortController();
    let cancelled = false;
    const needLines = !linesLoadedRef.current;
    const url = `/api/softmap/network?at=${networkMinute * 60_000}${needLines ? "" : "&compact=1"}`;
    fetch(url, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("network request failed");
        return (await response.json()) as Partial<SoftmapNetworkPayload>;
      })
      .then((payload) => {
        if (cancelled) return;
        if (Array.isArray(payload.lines) && payload.lines.length > 0) {
          linesLoadedRef.current = true;
          setTransitLines(payload.lines);
        }
        if (Array.isArray(payload.vehicles)) setTransitVehicles(payload.vehicles);
        const meta = payload.meta;
        if (meta && typeof meta.generatedAt === "string") {
          setScheduleMeta({
            generatedAt: meta.generatedAt,
            note: typeof meta.note === "string" ? meta.note : "",
            sourceCount: typeof meta.sourceCount === "number" ? meta.sourceCount : 0,
          });
        }
        if (Array.isArray(payload.vehicles)) setNetworkLoaded(true);
      })
      .catch((error: unknown) => {
        if (cancelled || (error instanceof DOMException && error.name === "AbortError")) return;
        // Keep the previous minute's lines and vehicles; the next minute retries.
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [networkMinute, networkRetryToken]);

  // Clear a selected vehicle once it finishes its trip and disappears from the next minute.
  useEffect(() => {
    if (!networkLoaded || !selectedVehicleId) return;
    if (!transitVehicles.some((vehicle) => vehicle.id === selectedVehicleId)) {
      setSelectedVehicleId(null);
    }
  }, [networkLoaded, selectedVehicleId, transitVehicles]);

  const alertRadiusKm = user?.alertRadiusKm ?? 5;
  const savedPlaces = useMemo<GeoPoint[]>(() => {
    const places: GeoPoint[] = [];
    if (user?.home) places.push({ lat: user.home.lat, lng: user.home.lng });
    if (user?.work) places.push({ lat: user.work.lat, lng: user.work.lng });
    return places;
  }, [user?.home, user?.work]);
  const nearbyOrigins = useMemo<GeoPoint[]>(
    () => (livePosition ? [...savedPlaces, livePosition] : savedPlaces),
    [savedPlaces, livePosition],
  );
  const nearbyActive = nearbyOnly && nearbyOrigins.length > 0;
  const nearbyOriginLabel = livePosition
    ? "lokasimu sekarang"
    : user?.home && user?.work
      ? "rumah dan kantor"
      : user?.home
        ? "rumah"
        : user?.work
          ? "kantor"
          : "";

  const nearbyAlertDistance = useCallback(
    (alert: Pick<MonitorAutoAlert, "lat" | "lng">): number | null => {
      if (!nearbyActive) return null;
      const km = nearestKm({ lat: alert.lat, lng: alert.lng }, nearbyOrigins);
      return km !== null && km <= alertRadiusKm ? km : null;
    },
    [nearbyActive, nearbyOrigins, alertRadiusKm],
  );

  const handleNearbyToggle = useCallback(() => {
    if (nearbyOnly) {
      setNearbyOnly(false);
      setNearbyNotice(null);
      return;
    }
    setNearbyNotice(null);
    setNearbyOnly(true);
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      if (savedPlaces.length === 0) {
        setNearbyNotice("Perangkat ini tidak mendukung lokasi. Atur rumah atau kantor dulu.");
      }
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLivePosition({ lat: position.coords.latitude, lng: position.coords.longitude });
        setLocating(false);
      },
      () => {
        setLocating(false);
        if (savedPlaces.length === 0) {
          setNearbyOnly(false);
          setNearbyNotice(
            "Izin lokasi ditolak. Atur rumah atau kantor agar RADAR tetap bisa menampilkan kondisi sekitar.",
          );
        } else {
          setNearbyNotice("Izin lokasi ditolak, jadi RADAR memakai lokasi rumah dan kantor.");
        }
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 120000 },
    );
  }, [nearbyOnly, savedPlaces.length]);

  const filteredReports = useMemo(() => {
    if (!snapshot || (sourceFilter !== "all" && sourceFilter !== "manual")) return [];
    const list = snapshot.reports.filter(
      (report) =>
        (typeFilter === "all" || report.type === typeFilter) &&
        (!nearbyActive || nearbyAlertDistance(report) !== null),
    );
    if (!nearbyActive) return list;
    return [...list].sort(
      (a, b) =>
        (nearestKm(a, nearbyOrigins) ?? Number.POSITIVE_INFINITY) -
          (nearestKm(b, nearbyOrigins) ?? Number.POSITIVE_INFINITY) ||
        b.createdAt.localeCompare(a.createdAt),
    );
  }, [snapshot, sourceFilter, typeFilter, nearbyActive, nearbyAlertDistance, nearbyOrigins]);

  const filteredAlerts = useMemo(() => {
    if (!snapshot || sourceFilter === "manual") return [];
    const list = snapshot.autoAlerts.filter(
      (alert) =>
        (sourceFilter === "all" || alert.source === sourceFilter) &&
        (typeFilter === "all" || alert.type === typeFilter) &&
        (!nearbyActive || nearbyAlertDistance(alert) !== null),
    );
    if (!nearbyActive) return list;
    return [...list].sort(
      (a, b) =>
        (nearestKm(a, nearbyOrigins) ?? Number.POSITIVE_INFINITY) -
          (nearestKm(b, nearbyOrigins) ?? Number.POSITIVE_INFINITY) ||
        b.occurredAt.localeCompare(a.occurredAt),
    );
  }, [snapshot, sourceFilter, typeFilter, nearbyActive, nearbyAlertDistance, nearbyOrigins]);

  const nearestNearbyKm = useMemo(() => {
    if (!nearbyActive) return null;
    let best: number | null = null;
    for (const item of [...filteredReports, ...filteredAlerts]) {
      const km = nearestKm(item, nearbyOrigins);
      if (km !== null && (best === null || km < best)) best = km;
    }
    return best;
  }, [nearbyActive, filteredReports, filteredAlerts, nearbyOrigins]);

  useEffect(() => {
    setVisibleAlerts(ALERT_PAGE_SIZE);
  }, [tab, sourceFilter, typeFilter, nearbyOnly]);

  const pagedAlerts = filteredAlerts.slice(0, visibleAlerts);
  const remainingAlerts = Math.max(0, filteredAlerts.length - pagedAlerts.length);
  const showMoreAlerts = useCallback(() => {
    setVisibleAlerts((count) => Math.min(count + ALERT_PAGE_SIZE, filteredAlerts.length));
  }, [filteredAlerts.length]);

  // Pengingat is the personal trip list; automatic road alerts stay in Laporan.
  useEffect(() => {
    let active = true;
    const run = async () => {
      const local = readLocalTrips();
      if (active) {
        setTrips(mergeScheduledTrips(local, []));
        setTripsReady(true);
      }
      if (!user) return;
      let server: ScheduledTrip[] = [];
      try {
        const response = await fetch("/api/scheduled", {
          cache: "no-store",
          credentials: "same-origin",
        });
        if (response.ok) {
          const body = (await response.json()) as { trips?: ScheduledTrip[] };
          if (Array.isArray(body.trips)) server = body.trips;
        }
      } catch {
        // The browser copy still drives reminders while the server is unreachable.
      }
      if (!active) return;
      setTrips(mergeScheduledTrips(local, server));
    };
    void run();
    const unsubscribe = subscribeToScheduledChanges(() => {
      void run();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [user]);

  const upcomingTrips = useMemo(
    () => trips.filter((trip) => trip.status === "upcoming"),
    [trips],
  );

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

  const handleReportCreated = useCallback(
    (created: MonitorReport) => {
      setSnapshot((previous) =>
        previous
          ? { ...previous, reports: [created, ...previous.reports.filter((item) => item.id !== created.id)] }
          : previous,
      );
      void load("silent");
    },
    [load],
  );

  const totalFiltered = filteredReports.length + filteredAlerts.length;
  const wazeFeed = snapshot?.sources.wazeFeed;
  const tomtomFeed = snapshot?.sources?.tomtom;
  const petabencanaFeed = snapshot?.sources.petabencana;
  const newsFeed = snapshot?.sources.news;
  const tomtomActive = tomtomFeed?.status === "active";

  const selectedIncidentVisible = useMemo(() => {
    if (!selectedId) return false;
    return (
      filteredReports.some((report) => report.id === selectedId) ||
      filteredAlerts.some((alert) => alert.id === selectedId)
    );
  }, [filteredAlerts, filteredReports, selectedId]);
  const hideFab = selectedIncidentVisible || Boolean(selectedVehicleId) || Boolean(selectedLine);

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
  }, [filteredReports, filteredAlerts, tab]);

  /* ------------------------------ Shared UI ------------------------------ */

  const errorBanner = error ? (
    <div data-testid="monitor-error" role="alert" className={errorBannerClass}>
      <ShieldAlert className="mt-0.5 size-4 shrink-0 text-coral" strokeWidth={2.3} aria-hidden="true" />
      <span className="min-w-0 flex-1">{error}</span>
      <button
        type="button"
        data-testid="monitor-retry"
        onClick={() => void load(snapshot ? "refresh" : "initial")}
        className="inline-flex h-11 shrink-0 items-center rounded-full border border-line bg-card px-4 text-[12px] font-bold text-ink"
      >
        Coba lagi
      </button>
    </div>
  ) : null;

  const actionErrorBanner = actionError ? (
    <div role="alert" className={errorBannerClass}>
      <ShieldAlert className="mt-0.5 size-4 shrink-0 text-coral" strokeWidth={2.3} aria-hidden="true" />
      <span className="min-w-0 flex-1">{actionError}</span>
    </div>
  ) : null;

  const actionSuccessBanner = actionSuccess ? (
    <div role="status" className={successBannerClass}>
      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-moss" strokeWidth={2.3} aria-hidden="true" />
      <span className="min-w-0 flex-1">{actionSuccess}</span>
    </div>
  ) : null;

  const loadingBanner = loading && !snapshot ? (
    <div
      data-testid="monitor-loading"
      className="flex items-center gap-2 rounded-[16px] border border-line bg-card px-4 py-3 text-[13px] font-medium text-muted"
    >
      <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" />
      Memuat data live monitor…
    </div>
  ) : null;

  const hasBanners = Boolean(error || actionError || actionSuccess || (loading && !snapshot));

  const statusBanners = (
    <>
      {errorBanner}
      {actionErrorBanner}
      {actionSuccessBanner}
      {loadingBanner}
    </>
  );

  const refreshButton = (
    <button
      type="button"
      data-testid="monitor-refresh"
      aria-label={refreshing ? "Sedang memuat ulang data live" : "Muat ulang data live"}
      title="Muat ulang data live"
      onClick={() => {
        void load("refresh");
        setNetworkRetryToken((token) => token + 1);
      }}
      disabled={refreshing}
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-line bg-card text-ink transition-colors duration-150 hover:border-moss/40 hover:bg-mint/50 disabled:cursor-not-allowed disabled:opacity-55"
    >
      <RefreshCw
        className={`size-4 ${refreshing ? "motion-safe:animate-spin" : ""}`}
        strokeWidth={2.3}
        aria-hidden="true"
      />
    </button>
  );

  const filterControls = (
    <div className="grid grid-cols-2 gap-2">
      <label className="flex min-w-0 flex-col gap-1">
        <span className={hintClass}>Sumber</span>
        <select
          data-testid="monitor-filter-source"
          className={`${selectClass} h-11 min-w-0 px-2.5 text-[12.5px]`}
          value={sourceFilter}
          onChange={(event) => setSourceFilter(event.target.value as SourceFilter)}
        >
          <option value="all">Semua sumber</option>
          <option value="manual">{SOURCE_LABELS.manual}</option>
          {wazeFeed?.status === "active" ? (
            <option value="waze-feed">{SOURCE_LABELS["waze-feed"]}</option>
          ) : null}
          <option value="tomtom">Lalu lintas otomatis</option>
          <option value="petabencana">{SOURCE_LABELS.petabencana}</option>
          <option value="news">{SOURCE_LABELS.news}</option>
        </select>
      </label>
      <label className="flex min-w-0 flex-col gap-1">
        <span className={hintClass}>Jenis</span>
        <select
          data-testid="monitor-filter-type"
          className={`${selectClass} h-11 min-w-0 px-2.5 text-[12.5px]`}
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
      <div className="col-span-2 flex flex-col gap-1.5">
        <button
          type="button"
          data-testid="monitor-nearby-toggle"
          aria-pressed={nearbyActive}
          onClick={handleNearbyToggle}
          className={[
            "flex min-h-11 w-full items-center justify-between gap-2 rounded-[14px] border px-3 text-left transition-colors duration-150",
            nearbyActive
              ? "border-moss/50 bg-mint/60 text-forest"
              : "border-line bg-card text-ink hover:bg-sand/70",
          ].join(" ")}
        >
          <span className="flex min-w-0 items-center gap-2">
            {locating ? (
              <LoaderCircle className="size-4 shrink-0 motion-safe:animate-spin" strokeWidth={2.3} aria-hidden="true" />
            ) : (
              <LocateFixed className="size-4 shrink-0 text-moss" strokeWidth={2.3} aria-hidden="true" />
            )}
            <span className="min-w-0">
              <span className="block text-[12.5px] font-bold">
                {locating ? "Mencari lokasimu…" : "Sekitar saya"}
              </span>
              <span className="block truncate text-[10.5px] font-medium text-ink/60">
                {nearbyActive
                  ? `±${alertRadiusKm} km dari ${nearbyOriginLabel || "lokasimu"}`
                  : user?.home || user?.work
                    ? "Hanya tampilkan yang dekat rumah atau kantor"
                    : "Aktifkan lokasi atau atur rumah dan kantor"}
              </span>
            </span>
          </span>
          <span
            aria-hidden="true"
            className={`h-5 w-9 shrink-0 rounded-full p-0.5 transition-colors ${nearbyActive ? "bg-forest" : "bg-line"}`}
          >
            <span
              className={`block size-4 rounded-full bg-card transition-transform ${nearbyActive ? "translate-x-4" : ""}`}
            />
          </span>
        </button>
        {nearbyNotice ? (
          <p data-testid="monitor-nearby-notice" className="px-1 text-[10.5px] font-medium text-ink/65">
            {nearbyNotice}{" "}
            {nearbyOrigins.length === 0 ? (
              <Link href="/onboarding" className="font-bold text-forest underline underline-offset-2">
                Atur lokasi
              </Link>
            ) : null}
          </p>
        ) : null}
        {nearbyActive ? (
          <p
            data-testid="monitor-nearby-summary"
            className="px-1 text-[10.5px] font-medium text-ink/65"
          >
            {nearestNearbyKm !== null
              ? `Terdekat ${formatDistanceKm(nearestNearbyKm)} dari ${nearbyOriginLabel || "lokasimu"}. Urutan dimulai dari yang paling dekat.`
              : `Belum ada laporan dalam ±${alertRadiusKm} km dari ${nearbyOriginLabel || "lokasimu"}.`}
          </p>
        ) : null}
      </div>
    </div>
  );

  const emptyState = (
    <div
      data-testid="monitor-empty"
      className="rounded-[16px] border border-dashed border-line bg-sand/50 px-4 py-6 text-center"
    >
      <p className="text-[13.5px] font-bold text-ink">Belum ada kejadian untuk filter ini</p>
      <p className="mt-1 text-[12px] leading-relaxed text-muted">
        Coba ganti filter sumber atau jenis, muat ulang, atau kirim laporan baru bila melihat
        gangguan di sekitarmu.
      </p>
    </div>
  );

  const reportCards = filteredReports.map((report) => (
    <ReportCard
      key={report.id}
      report={report}
      nowMs={nowMs}
      selected={selectedId === report.id}
      resolving={resolvingId === report.id}
      nearbyKm={nearbyAlertDistance(report)}
      onSelect={() => selectIncidentFromMap(report.id)}
      onResolve={() => void handleResolve(report.id)}
    />
  ));

  const alertCards = pagedAlerts.map((alert) => (
    <AutoAlertCard
      key={alert.id}
      alert={alert}
      nowMs={nowMs}
      selected={selectedId === alert.id}
      nearbyKm={nearbyAlertDistance(alert)}
      onSelect={() => selectIncidentFromMap(alert.id)}
    />
  ));

  /* -------------------------------- Tabs --------------------------------- */

  const laporanTab = (
    <div ref={tab === "laporan" ? cardsRef : undefined} className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[15px] font-extrabold tracking-[-0.02em] text-ink">
            Kondisi jalan saat ini
          </h2>
          <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted">
            {nearbyActive
              ? `Menampilkan yang terdekat dari ${nearbyOriginLabel || "lokasimu"} dalam ±${alertRadiusKm} km.`
              : "Laporan warga lebih dulu, lalu peringatan lalu lintas otomatis dan berita terkini."}
          </p>
        </div>
        {refreshButton}
      </div>
      {filterControls}
      {snapshot && totalFiltered === 0 ? emptyState : null}
      {filteredReports.length > 0 ? (
        <section aria-label="Laporan komunitas">
          <h3 className="text-[11px] font-extrabold uppercase tracking-[0.08em] text-ink/65">
            Laporan komunitas ({filteredReports.length})
          </h3>
          <div className="mt-2 flex flex-col gap-2.5">{reportCards}</div>
        </section>
      ) : null}
      {filteredAlerts.length > 0 ? (
        <section aria-label="Peringatan otomatis">
          <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
            <h3 className="text-[11px] font-extrabold uppercase tracking-[0.08em] text-ink/65">
              Peringatan otomatis ({filteredAlerts.length})
            </h3>
            <span className="font-mono text-[9.5px] font-medium uppercase tracking-[0.06em] text-muted">
              {pagedAlerts.length} dari {filteredAlerts.length}
            </span>
          </div>
          <div className="mt-2 flex flex-col gap-2.5">{alertCards}</div>
          {remainingAlerts > 0 ? (
            <LoadMoreAlerts
              loaded={pagedAlerts.length}
              total={filteredAlerts.length}
              onMore={showMoreAlerts}
            />
          ) : filteredAlerts.length > ALERT_PAGE_SIZE ? (
            <p className="mt-2 text-center text-[10.5px] font-medium text-muted">
              Semua {filteredAlerts.length} peringatan sudah ditampilkan.
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  );

  const pengingatTab = (
    <div ref={tab === "pengingat" ? cardsRef : undefined} className="flex flex-col gap-3">
      <div className="min-w-0">
        <h2 className="text-[15px] font-extrabold tracking-[-0.02em] text-ink">
          Pengingat perjalanan
        </h2>
        <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted">
          Jadwal yang kamu simpan beserta pengingat sebelum berangkat. Peringatan kondisi jalan ada
          di tab Laporan.
        </p>
      </div>
      {!user ? (
        <p className="rounded-[12px] border border-line/80 bg-sand/60 px-3 py-2 text-[11px] leading-relaxed text-ink/70">
          Tanpa akun, jadwal hanya tersimpan di browser ini.{" "}
          <Link
            href={authHrefWithNext("/signin", "/scheduled")}
            className="font-bold text-forest underline-offset-2 hover:underline"
          >
            Masuk
          </Link>{" "}
          untuk menyinkronkan jadwal antar perangkat.
        </p>
      ) : null}
      {user && (!user.home || !user.work) ? (
        <Link
          href="/onboarding"
          data-testid="monitor-personalize-card"
          className="flex items-start gap-2.5 rounded-[16px] border border-moss/30 bg-mint/40 px-3.5 py-3 transition-colors duration-150 hover:bg-mint/60"
        >
          <BellRing className="mt-0.5 size-4 shrink-0 text-forest" strokeWidth={2.3} aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block text-[12.5px] font-extrabold text-ink">
              Peringatan 5 km dari rumah dan kantor
            </span>
            <span className="mt-0.5 block text-[11px] leading-relaxed text-ink/70">
              Atur lokasi pentingmu agar RADAR mengabari macet, kecelakaan, atau banjir yang benar-benar
              berdampak padamu.
            </span>
          </span>
          <ArrowRight className="mt-1 size-4 shrink-0 text-forest" strokeWidth={2.4} aria-hidden="true" />
        </Link>
      ) : user ? (
        <Link
          href="/onboarding"
          className="flex items-center justify-between gap-2 rounded-[12px] border border-line/80 bg-card px-3 py-2 text-[11px] font-medium text-ink/70 transition-colors hover:bg-sand/60"
        >
          <span className="min-w-0 truncate">
            <span className="font-bold text-ink">Lokasi peringatan</span>
            {" · "}
            {[user.home?.label, user.work?.label].filter(Boolean).join(" + ")} · ±{user.alertRadiusKm ?? 5} km
          </span>
          <span className="shrink-0 font-bold text-forest">Atur</span>
        </Link>
      ) : null}
      {!tripsReady ? (
        <p className="flex items-center gap-2 rounded-[16px] border border-line bg-card px-4 py-3 text-[12.5px] font-medium text-muted">
          <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" />
          Memuat jadwal tersimpan…
        </p>
      ) : upcomingTrips.length === 0 ? (
        <div
          data-testid="monitor-reminder-empty"
          className="rounded-[16px] border border-dashed border-line bg-sand/50 px-4 py-6 text-center"
        >
          <BellRing className="mx-auto size-5 text-moss" strokeWidth={2.2} aria-hidden="true" />
          <p className="mt-2 text-[13.5px] font-bold text-ink">Belum ada jadwal yang disimpan</p>
          <p className="mt-1 text-[12px] leading-relaxed text-muted">
            Simpan perjalanan dari halaman Rute, lalu RADAR mengingatkan sebelum waktu berangkat.
          </p>
          <Link
            href="/scheduled"
            className="mt-3 inline-flex h-11 items-center justify-center rounded-full bg-forest px-4 text-[12.5px] font-bold text-paper"
          >
            Buat jadwal perjalanan
          </Link>
        </div>
      ) : (
        <section aria-label="Jadwal mendatang">
          <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
            <h3 className="text-[11px] font-extrabold uppercase tracking-[0.08em] text-ink/65">
              Berikutnya ({upcomingTrips.length})
            </h3>
            <span className="font-mono text-[9.5px] font-medium uppercase tracking-[0.06em] text-muted">
              Pengingat sebelum berangkat
            </span>
          </div>
          <div className="mt-2 flex flex-col gap-2.5">
            {upcomingTrips.slice(0, 6).map((trip) => (
              <ReminderCard key={trip.id} trip={trip} nowMs={nowMs} />
            ))}
          </div>
          <Link
            href="/scheduled"
            className="mt-2 inline-flex h-11 w-full items-center justify-center rounded-full border border-line bg-card text-[12px] font-bold text-forest transition-colors duration-150 hover:bg-mint/50"
          >
            {upcomingTrips.length > 6
              ? `Lihat semua ${upcomingTrips.length} jadwal`
              : "Kelola jadwal dan pengingat"}
          </Link>
        </section>
      )}
    </div>
  );

  const armadaTab = (
    <div className="flex flex-col gap-3">
      <p className="text-[11.5px] leading-relaxed text-muted">
        Semua jalur KRL, MRT, LRT, TransJakarta, Transjabodetabek, JakLingko, Royaltrans, dan Bus
        Integrasi ada di sini. Ketuk nama jalur untuk memperbesar dan menyorotnya di peta, atau
        ketuk baris kendaraan untuk menandai posisinya. Posisi dihitung dari jadwal GTFS dan
        merupakan estimasi, bukan GPS resmi operator.
      </p>
      <VehicleProgressRail
        clockMs={nowMs}
        layers={layers}
        vehicleSnapshots={transitVehicles}
        selectedVehicleId={selectedVehicleId}
        onSelectVehicle={selectVehicleFromMap}
        selectedLineId={selectedLine?.id ?? null}
        onSelectLine={selectLineFromMap}
      />
    </div>
  );

  const infoTab = (
    <div className="flex flex-col gap-4">
      {snapshot?.disclaimer ? (
        <div className="flex items-start gap-2.5 rounded-[16px] border border-line bg-sand px-3.5 py-3">
          <Info className="mt-0.5 size-4 shrink-0 text-moss" strokeWidth={2.3} aria-hidden="true" />
          <p className="min-w-0 text-[11.5px] leading-relaxed text-ink/75">{snapshot.disclaimer}</p>
        </div>
      ) : null}
      <p className="text-[11.5px] leading-relaxed text-muted">
        Ketuk lencana insiden atau ikon armada di peta untuk detail. Posisi armada dihitung dari
        jadwal GTFS dan merupakan estimasi, bukan GPS resmi operator. Kondisi lalu lintas adalah
        estimasi berbasis jam sibuk WIB, kecuali saat lapisan arus TomTom aktif (data live ©
        TomTom). Peta dasar gratis dari OpenFreeMap (OpenMapTiles, OpenStreetMap contributors)
        dengan gaya RADAR Soft; gunakan tombol 2D/3D untuk kemiringan. Tautan Buka Waze membuka
        peta resmi Waze di tab baru.
      </p>

      <section aria-labelledby="monitor-sources-heading">
        <h2
          id="monitor-sources-heading"
          className="text-[15px] font-extrabold tracking-[-0.02em] text-ink"
        >
          Sumber pemantauan
        </h2>
        <ul className="mt-2.5 flex flex-col gap-2">
          <SourceRow
            testId="monitor-source-schedule"
            label="Jadwal transportasi umum (GTFS)"
            status="Aktif"
            tone="ok"
            description="Rute, stasiun, dan posisi armada KRL, MRT, LRT, TransJakarta, Transjabodetabek, JakLingko, Royaltrans, dan Bus Integrasi diperkirakan dari jadwal GTFS pada waktu WIB saat ini, bukan GPS langsung. Sumber: Open-KRL (CC-BY-4.0, jadwal hari kerja), GTFS TransJakarta, dan ModaHub/PetakPeta untuk MRT & LRT (tidak resmi)."
            extra={
              scheduleMeta
                ? `Jadwal diperbarui ${formatDateWib(scheduleMeta.generatedAt)} · ${scheduleMeta.sourceCount} sumber`
                : undefined
            }
          />
          <SourceRow
            label="Estimasi lalu lintas & peta halus"
            status="Aktif"
            tone="ok"
            description="Gaya peta RADAR Soft dan lapisan lalu lintas adalah estimasi berbasis jam sibuk WIB, bukan sensor lapangan atau data resmi operator. Saat TomTom aktif, garis estimasi diganti ubin arus lalu lintas TomTom langsung di peta."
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
  );

  const tabContent =
    tab === "laporan"
      ? laporanTab
      : tab === "pengingat"
        ? pengingatTab
        : tab === "armada"
          ? armadaTab
          : infoTab;

  const showFloatingBanners = !isDesktop && snap === "peek" && hasBanners;
  const showSheetBanners = isDesktop || snap !== "peek";

  return (
    <div
      data-testid="live-monitor"
      className="relative h-full min-h-0 w-full overflow-hidden bg-[#F4EFE4]"
    >
      <MonitorMapPanel
        reports={filteredReports}
        autoAlerts={filteredAlerts}
        selectedId={selectedId}
        onSelect={selectIncidentFromMap}
        nowMs={nowMs}
        selectedVehicleId={selectedVehicleId}
        onSelectVehicle={selectVehicleFromMap}
        selectedLine={selectedLine}
        onSelectLine={selectLineFromMap}
        transitLines={transitLines}
        vehicles={transitVehicles}
        layers={layers}
        onToggleLayer={toggleLayer}
        tomtomActive={tomtomActive}
      />

      {/* Floating top bar: brand, search entry, live status, and account. */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-40 flex flex-wrap items-center gap-x-2 gap-y-1.5 p-2.5 pb-1 lg:flex-nowrap lg:gap-3 lg:p-3">
        <div className="pointer-events-auto order-1 inline-flex h-11 shrink-0 items-center rounded-full border border-line bg-card px-3 shadow-soft">
          <Link href="/" aria-label="RADAR, peta live Jabodetabek" className="inline-flex h-11 items-center rounded-full">
            <Brand compact />
          </Link>
        </div>

        <div className="pointer-events-auto order-2 ml-auto inline-flex h-11 shrink-0 items-center rounded-full border border-line bg-card px-1.5 shadow-soft lg:order-4">
          <AuthNav user={user} />
        </div>

        <div className="pointer-events-auto order-3 w-full min-w-0 lg:order-2 lg:w-[320px] lg:min-w-[120px] lg:shrink">
          <Link
            href="/routes"
            data-testid="monitor-search-link"
            className="flex h-11 w-full min-w-0 items-center gap-2.5 rounded-full border border-line bg-card px-4 shadow-soft transition-colors duration-150 hover:border-moss/40 hover:bg-sand"
          >
            <Search className="size-4 shrink-0 text-moss" strokeWidth={2.4} aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate text-[13px] font-bold text-ink">
              Mau ke mana?
            </span>
            <span className="hidden shrink-0 text-[11.5px] font-semibold text-muted sm:inline">
              Cari rute
            </span>
          </Link>
        </div>

        <div
          data-testid="monitor-status-pills"
          className="rk-hscroll pointer-events-auto order-4 flex w-full min-w-0 items-center gap-1.5 overflow-x-auto lg:order-3 lg:w-auto lg:flex-1"
        >
          <Link
            href="/darurat"
            data-testid="monitor-emergency-link"
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-coral px-3 text-[11.5px] font-extrabold text-ink shadow-[0_6px_14px_-8px_rgba(11,15,13,0.6)] transition-colors duration-150 hover:bg-[#f07a4c] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink motion-reduce:transition-none"
          >
            <Siren className="size-3.5 shrink-0" strokeWidth={2.6} aria-hidden="true" />
            Darurat
          </Link>
          <span
            data-testid="monitor-status-reports"
            className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-line bg-card px-2.5 text-[10.5px] font-bold text-ink"
          >
            <span className="size-1.5 rounded-full bg-coral" aria-hidden="true" />
            {snapshot?.reports.length ?? 0} laporan aktif
          </span>
          <span
            data-testid="monitor-status-alerts"
            className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-line bg-card px-2.5 text-[10.5px] font-bold text-ink"
          >
            <span className="size-1.5 rounded-full bg-moss" aria-hidden="true" />
            {snapshot?.autoAlerts.length ?? 0} peringatan otomatis
          </span>
          {snapshot ? (
            <span
              data-testid="monitor-status-updated"
              className="inline-flex h-7 shrink-0 items-center rounded-full border border-line bg-sand px-2.5 font-mono text-[10px] font-medium uppercase tracking-[0.06em] text-ink/70"
            >
              Diperbarui {formatClockWib(snapshot.generatedAt)}
            </span>
          ) : null}
        </div>
      </header>

      {showFloatingBanners ? (
        <div className="absolute inset-x-3 bottom-[calc(var(--rk-sheet-peek)+72px)] z-30 flex flex-col gap-2">
          {statusBanners}
        </div>
      ) : null}

      {!hideFab ? (
        <button
          type="button"
          data-testid="monitor-report-fab"
          aria-haspopup="dialog"
          onClick={() => setReportOpen(true)}
          className="absolute bottom-[calc(var(--rk-sheet-peek)+12px)] left-1/2 z-30 inline-flex h-12 -translate-x-1/2 items-center gap-1.5 rounded-full border border-ink/10 bg-coral px-5 text-[13px] font-extrabold text-ink shadow-[0_10px_24px_rgba(11,15,13,0.28)] transition-[background-color,transform] duration-150 hover:bg-[#f07a4c] active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink motion-reduce:transition-none lg:bottom-4 lg:left-4 lg:translate-x-0"
        >
          <Plus className="size-4" strokeWidth={2.8} aria-hidden="true" />
          Lapor
        </button>
      ) : null}

      <MapHomeSheet
        tab={tab}
        onTabChange={setTab}
        snap={snap}
        onSnapChange={setSnap}
        isDesktop={isDesktop}
        banners={showSheetBanners && hasBanners ? statusBanners : undefined}
      >
        {tabContent}
      </MapHomeSheet>

      <ReportDialog
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        user={user}
        onCreated={handleReportCreated}
      />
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
      className="rounded-[14px] border border-line/80 bg-sand/50 px-3 py-2.5"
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
      {extra ? <p className="mt-1 break-words font-mono text-[10px] text-muted">{extra}</p> : null}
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

const CARD_CLASS = "flex min-w-0 flex-col rounded-[16px] border bg-card p-3.5";
const CARD_SELECTED_CLASS = "border-moss/60 ring-2 ring-mint";
const CARD_IDLE_CLASS = "border-line";
const CARD_LOCATION_BUTTON_CLASS =
  "flex min-h-11 items-start gap-1.5 rounded-[10px] text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest";
const CARD_GHOST_BUTTON_CLASS =
  "inline-flex h-11 items-center justify-center rounded-full border border-line bg-card px-3.5 text-[12px] font-bold transition-colors duration-150";
const CARD_PRIMARY_BUTTON_CLASS =
  "inline-flex h-11 items-center justify-center rounded-full bg-mint/70 px-3.5 text-[12px] font-bold text-forest transition-colors duration-150 hover:bg-mint";

interface ReportCardProps {
  report: MonitorReport;
  nowMs: number;
  selected: boolean;
  resolving: boolean;
  nearbyKm?: number | null;
  onSelect: () => void;
  onResolve: () => void;
}

function NearbyChip({ km }: { km: number }) {
  return (
    <span
      data-testid="alert-nearby-chip"
      className="inline-flex h-6 items-center gap-1 rounded-full border border-moss/40 bg-mint/70 px-2 text-[10.5px] font-bold text-forest"
    >
      <LocateFixed className="size-3" strokeWidth={2.6} aria-hidden="true" />
      {formatDistanceKm(km)}
    </span>
  );
}

function ReportCard({ report, nowMs, selected, resolving, nearbyKm, onSelect, onResolve }: ReportCardProps) {
  return (
    <article
      data-testid="monitor-alert-card"
      data-kind="report"
      data-id={report.id}
      data-anim="monitor-card"
      className={[CARD_CLASS, selected ? CARD_SELECTED_CLASS : CARD_IDLE_CLASS].join(" ")}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <SoftIncidentIcon type={report.type} severity={report.severity} size={30} />
        <Chip color={markerColor(report)}>{TYPE_LABELS[report.type]}</Chip>
        <SeverityChip severity={report.severity} />
        <span className="inline-flex h-6 items-center rounded-full border border-line bg-sand px-2 text-[10.5px] font-bold text-ink/70">
          Komunitas
        </span>
        {typeof nearbyKm === "number" ? <NearbyChip km={nearbyKm} /> : null}
      </div>
      <button type="button" onClick={onSelect} className={`mt-1.5 ${CARD_LOCATION_BUTTON_CLASS}`}>
        <MapPin className="mt-1 size-4 shrink-0 text-moss" strokeWidth={2.3} aria-hidden="true" />
        <span className="min-w-0 py-0.5">
          <span className="block text-[13.5px] font-extrabold leading-snug tracking-[-0.015em] text-ink">
            {report.locationName}
          </span>
          <span className="mt-0.5 block text-[11.5px] font-medium text-muted">{report.region}</span>
        </span>
      </button>
      {report.landmark ? (
        <p className="mt-1 text-[12px] font-semibold text-ink/80">Patokan: {report.landmark}</p>
      ) : null}
      <p className="mt-1 text-[12.5px] leading-relaxed text-ink/80">{report.description}</p>
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2.5">
        <span className="text-[11px] font-medium text-muted">
          {report.reporterName} · {formatRelativeTime(report.createdAt, nowMs)}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {report.isOwner ? (
            <button
              type="button"
              data-testid="monitor-resolve"
              onClick={onResolve}
              disabled={resolving}
              className={`${CARD_GHOST_BUTTON_CLASS} text-ink hover:bg-mint/50 disabled:cursor-not-allowed disabled:opacity-55`}
            >
              {resolving ? "Menandai…" : "Tandai selesai"}
            </button>
          ) : null}
          <button type="button" onClick={onSelect} className={CARD_PRIMARY_BUTTON_CLASS}>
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
  nearbyKm?: number | null;
  onSelect: () => void;
}

function formatLengthKm(value: number): string {
  return String(value).replace(".", ",");
}

function capitalizeFirst(value: string): string {
  if (!value) return "";
  return value.charAt(0).toUpperCase() + value.slice(1);
}

interface LoadMoreAlertsProps {
  loaded: number;
  total: number;
  onMore: () => void;
}

/** Button paging plus a scroll sentinel inside the sheet's own scroll container. */
function LoadMoreAlerts({ loaded, total, onMore }: LoadMoreAlertsProps) {
  const sentinelRef = useRef<HTMLDivElement>(null);
  const onMoreRef = useRef(onMore);
  onMoreRef.current = onMore;
  const remaining = Math.max(0, total - loaded);

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return undefined;
    const scrollRoot = node.closest('[data-testid="map-sheet-scroll"]');
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          onMoreRef.current();
        }
      },
      { root: scrollRoot instanceof Element ? scrollRoot : null, rootMargin: "160px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [loaded, total]);

  return (
    <div ref={sentinelRef} className="pt-2">
      <button
        type="button"
        data-testid="monitor-load-more"
        onClick={onMore}
        className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full border border-line bg-card text-[12px] font-bold text-forest transition-colors duration-150 hover:bg-mint/50"
      >
        Muat {Math.min(ALERT_PAGE_SIZE, remaining)} peringatan lagi
        <span className="font-mono text-[10px] font-medium text-muted">
          {loaded}/{total}
        </span>
      </button>
      <p className="mt-1.5 text-center text-[10.5px] font-medium text-muted">
        Atau lanjut gulir untuk memuat otomatis.
      </p>
    </div>
  );
}

function ReminderCard({ trip, nowMs }: { trip: ScheduledTripView; nowMs: number }) {
  const departure = parseInstant(trip.departureAt);
  const remindAt =
    departure === null ? null : departure - Math.max(0, trip.reminderLeadMin) * 60_000;
  let status = "Akan datang";
  let tone = "border-line bg-sand text-ink/70";
  let state = "upcoming";
  if (departure === null) {
    status = "Waktu tidak valid";
    state = "invalid";
  } else if (nowMs >= departure) {
    status = "Jadwal sudah lewat";
    tone = "border-line bg-sand text-muted";
    state = "past";
  } else if (remindAt !== null && nowMs >= remindAt) {
    status = "Pengingat aktif";
    tone = "border-coral/40 bg-[#fff4ee] text-[#8a2c0d]";
    state = "active";
  }

  return (
    <article
      data-testid="monitor-reminder-card"
      data-state={state}
      data-source={trip.source}
      className="rounded-[16px] border border-line bg-card p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate font-mono text-[9.5px] font-medium uppercase tracking-[0.06em] text-muted">
          {trip.routeTitle}
        </p>
        <span className="inline-flex h-6 shrink-0 items-center rounded-full border border-line bg-sand px-2 text-[10px] font-bold text-ink/70">
          {trip.source === "server" ? "Tersinkron" : "Perangkat ini"}
        </span>
      </div>
      <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[13.5px] font-extrabold leading-snug tracking-[-0.015em] text-ink">
        <span>{trip.originName}</span>
        <ArrowRight className="size-3.5 shrink-0 text-coral" strokeWidth={2.6} aria-hidden="true" />
        <span>{trip.destinationName}</span>
      </p>
      <dl className="mt-2 grid grid-cols-2 gap-2">
        <div className="min-w-0 rounded-[12px] border border-line/70 bg-sand px-2.5 py-2">
          <dt className="rk-eyebrow text-[9px] text-muted">Berangkat</dt>
          <dd className="mt-0.5 text-[11px] font-bold leading-snug text-ink">
            {formatDepartureWib(trip.departureAt)}
          </dd>
        </div>
        <div className="min-w-0 rounded-[12px] border border-line/70 bg-sand px-2.5 py-2">
          <dt className="rk-eyebrow text-[9px] text-muted">Pengingat</dt>
          <dd className="mt-0.5 text-[11px] font-bold leading-snug text-ink">
            {formatReminderLead(trip.reminderLeadMin)}
          </dd>
        </div>
      </dl>
      {trip.note ? (
        <p className="mt-2 rounded-[12px] border border-line/80 bg-sand px-2.5 py-2 text-[11.5px] leading-relaxed text-ink/80">
          {trip.note}
        </p>
      ) : null}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2.5">
        <span
          className={`inline-flex h-6 items-center rounded-full border px-2 text-[10.5px] font-bold ${tone}`}
        >
          {status}
        </span>
        <Link
          href="/scheduled"
          className="inline-flex h-11 items-center text-[11.5px] font-bold text-forest underline-offset-2 hover:underline"
        >
          Kelola jadwal
        </Link>
      </div>
    </article>
  );
}

function AutoAlertCard({ alert, nowMs, selected, nearbyKm, onSelect }: AutoAlertCardProps) {
  const [imageBroken, setImageBroken] = useState(false);
  const place = alert.street || alert.city || "Jabodetabek";
  const subtitle =
    alert.street && alert.city && alert.street !== alert.city ? alert.city : "";
  const kindLabel = ALERT_KIND_LABELS[alert.source] ?? "Otomatis";
  const displaySource = displaySourceLabel(alert.source, alert.sourceLabel);
  const showImage = Boolean(alert.imageUrl) && !imageBroken;

  const eventHeadline = capitalizeFirst(alert.eventDetail ?? "");
  const eventIsTypeLabel =
    eventHeadline.length > 0 &&
    eventHeadline.toLowerCase() === TYPE_LABELS[alert.type].toLowerCase();
  const headline = eventIsTypeLabel ? TYPE_LABELS[alert.type] : eventHeadline;
  const delayNote = alert.delayMinutes ? `tundaan ±${alert.delayMinutes} menit` : "";
  const whatHappened = delayNote
    ? `${headline || TYPE_LABELS[alert.type]} · ${delayNote}`
    : headline;
  const segment = [
    alert.roadFrom && alert.roadTo && alert.roadFrom !== alert.roadTo
      ? `Dari ${alert.roadFrom} ke ${alert.roadTo}`
      : alert.roadFrom
        ? `Dari arah ${alert.roadFrom}`
        : alert.roadTo
          ? `Menuju ${alert.roadTo}`
          : "",
    alert.roadNumbers ? `Rute ${alert.roadNumbers}` : "",
    alert.lengthKm ? `${formatLengthKm(alert.lengthKm)} km` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const showDescription =
    Boolean(alert.description) && !(alert.source === "tomtom" && Boolean(whatHappened || segment));

  return (
    <article
      data-testid="monitor-alert-card"
      data-kind="auto"
      data-id={alert.id}
      data-source={alert.source}
      data-anim="monitor-card"
      className={[CARD_CLASS, selected ? CARD_SELECTED_CLASS : CARD_IDLE_CLASS].join(" ")}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <SoftIncidentIcon type={alert.type} severity={alert.severity} size={30} />
        <Chip color={markerColor(alert)}>{TYPE_LABELS[alert.type]}</Chip>
        <SeverityChip severity={alert.severity} />
        <span
          data-testid="alert-source-chip"
          className="inline-flex h-6 items-center rounded-full border border-line bg-sand px-2 text-[10.5px] font-bold text-ink/70"
        >
          {displaySource} · {kindLabel}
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
        {typeof nearbyKm === "number" ? <NearbyChip km={nearbyKm} /> : null}
      </div>
      <button type="button" onClick={onSelect} className={`mt-1.5 ${CARD_LOCATION_BUTTON_CLASS}`}>
        <MapPin className="mt-1 size-4 shrink-0 text-moss" strokeWidth={2.3} aria-hidden="true" />
        <span className="min-w-0 py-0.5">
          <span className="block text-[13.5px] font-extrabold leading-snug tracking-[-0.015em] text-ink">
            {place}
          </span>
          {subtitle ? (
            <span className="mt-0.5 block text-[11.5px] font-medium text-muted">{subtitle}</span>
          ) : null}
        </span>
      </button>
      {whatHappened ? (
        <p
          data-testid="alert-what"
          className="mt-1 text-[13px] font-extrabold leading-snug tracking-[-0.01em] text-ink"
        >
          {whatHappened}
        </p>
      ) : null}
      {segment ? (
        <p data-testid="alert-segment" className="mt-0.5 text-[11.5px] font-medium leading-relaxed text-muted">
          {segment}
        </p>
      ) : null}
      {alert.title ? (
        alert.url ? (
          <a
            data-testid="alert-headline"
            href={alert.url}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 inline-flex min-h-11 items-center text-left text-[13.5px] font-extrabold leading-snug tracking-[-0.01em] text-ink underline-offset-2 hover:text-forest hover:underline"
          >
            {alert.title}
          </a>
        ) : (
          <p className="mt-1 text-[13.5px] font-extrabold leading-snug tracking-[-0.01em] text-ink">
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
          className="mt-2 aspect-[16/9] w-full rounded-[12px] border border-line object-cover"
        />
      ) : null}
      {showDescription ? (
        <p className="mt-1 text-[12.5px] leading-relaxed text-ink/80">{alert.description}</p>
      ) : null}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2.5">
        <span className="min-w-0 text-[11px] font-medium text-muted">
          {formatRelativeTime(alert.occurredAt, nowMs)} · {formatClockWib(alert.occurredAt)} ·{" "}
          {displaySource}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {alert.url ? (
            <a
              data-testid="alert-source-link"
              href={alert.url}
              target="_blank"
              rel="noopener noreferrer"
              className={`${CARD_GHOST_BUTTON_CLASS} gap-1 text-forest hover:bg-mint/50`}
            >
              Baca di {alert.sourceLabel}
              <ExternalLink className="size-3" strokeWidth={2.3} aria-hidden="true" />
            </a>
          ) : null}
          <button type="button" onClick={onSelect} className={CARD_PRIMARY_BUTTON_CLASS}>
            Lihat di peta
          </button>
        </div>
      </div>
    </article>
  );
}
