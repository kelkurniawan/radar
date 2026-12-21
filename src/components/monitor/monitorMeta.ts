import type {
  MonitorAutoAlertSource,
  MonitorReportType,
  MonitorSeverity,
  MonitorSourceId,
} from "@/types/monitor";

export const TYPE_LABELS: Record<MonitorReportType, string> = {
  macet: "Macet",
  banjir: "Banjir",
  kecelakaan: "Kecelakaan",
  penutupan: "Penutupan jalan",
  "gangguan-transit": "Gangguan transit",
  lainnya: "Lainnya",
};

export const TYPE_OPTIONS: ReadonlyArray<{ value: MonitorReportType; label: string }> = [
  { value: "macet", label: TYPE_LABELS.macet },
  { value: "banjir", label: TYPE_LABELS.banjir },
  { value: "kecelakaan", label: TYPE_LABELS.kecelakaan },
  { value: "penutupan", label: TYPE_LABELS.penutupan },
  { value: "gangguan-transit", label: TYPE_LABELS["gangguan-transit"] },
  { value: "lainnya", label: TYPE_LABELS.lainnya },
];

export const SEVERITY_LABELS: Record<MonitorSeverity, string> = {
  low: "Rendah",
  medium: "Sedang",
  high: "Tinggi",
};

export const SOURCE_LABELS: Record<MonitorSourceId, string> = {
  manual: "Komunitas",
  "waze-feed": "Waze otomatis",
  tomtom: "TomTom otomatis",
  petabencana: "PetaBencana",
  news: "Berita",
};

/**
 * Provider feeds we surface in the incident list without vendor branding.
 * Required attribution stays in the Info tab, map attribution, and footer.
 */
const BRANDLESS_SOURCE_LABELS: Partial<Record<MonitorAutoAlertSource, string>> = {
  tomtom: "Data lalu lintas",
};

export function displaySourceLabel(
  source: MonitorAutoAlertSource,
  fallback: string,
): string {
  return BRANDLESS_SOURCE_LABELS[source] ?? fallback;
}

export const ALERT_KIND_LABELS: Record<MonitorAutoAlertSource, string> = {
  "waze-feed": "Otomatis",
  tomtom: "Otomatis",
  petabencana: "Laporan warga",
  news: "Berita",
};

export const TYPE_ACCENTS: Record<MonitorReportType, string> = {
  macet: "#C2410C",
  banjir: "#1D4ED8",
  kecelakaan: "#B91C1C",
  penutupan: "#7C2D12",
  "gangguan-transit": "#6D28D9",
  lainnya: "#B45309",
};

export function severityAccent(severity: MonitorSeverity): string {
  if (severity === "high") return "#D9480F";
  if (severity === "medium") return "#D97706";
  return "#2F6F5E";
}

export function markerColor(item: { type: MonitorReportType; severity: MonitorSeverity }): string {
  return item.severity === "high" ? severityAccent(item.severity) : TYPE_ACCENTS[item.type];
}

export function formatRelativeTime(iso: string, nowMs: number = Date.now()): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "waktu tidak diketahui";
  const diffMs = Math.max(0, nowMs - then);
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return "baru saja";
  if (minutes < 60) return `${minutes} menit lalu`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} jam lalu`;
  const days = Math.floor(hours / 24);
  return `${days} hari lalu`;
}

export function isReportTypeValue(value: string): value is MonitorReportType {
  return TYPE_OPTIONS.some((option) => option.value === value);
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}
