import type { CSSProperties, HTMLAttributes } from "react";
import type { MonitorReportType, MonitorSeverity } from "@/types/monitor";
import type { SoftVehicleKind } from "@/lib/softmap/network";

/**
 * Soft map iconography: rounded, hand-drawn-feeling glyphs inside pastel
 * badges. Glyph bodies are plain SVG strings so the exact same artwork renders
 * in React overlays (schematic map, vehicle rail, detail cards) and in MapLibre
 * DOM markers.
 */

export interface SoftBadgeTheme {
  bg: string;
  ink: string;
  ring: string;
}

export const SOFT_TYPE_THEME: Record<MonitorReportType, SoftBadgeTheme> = {
  macet: { bg: "#FDE7D8", ink: "#A2491F", ring: "#F2A57A" },
  banjir: { bg: "#DCEBF7", ink: "#2A5F8F", ring: "#8DBBDD" },
  kecelakaan: { bg: "#FBE0DC", ink: "#9B3B2E", ring: "#E79A8E" },
  penutupan: { bg: "#F1E4D8", ink: "#7A4A2A", ring: "#CBA889" },
  "gangguan-transit": { bg: "#EAE4F7", ink: "#56428F", ring: "#B4A3DD" },
  lainnya: { bg: "#FBEFD8", ink: "#8A5A16", ring: "#E2BC7A" },
};

const SEVERITY_RING: Record<MonitorSeverity, string> = {
  high: "#E8663F",
  medium: "#E7B04A",
  low: "#7FCDB5",
};

const GLYPH_ATTRS =
  'class="rk-soft-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';

const VEHICLE_GLYPHS: Record<SoftVehicleKind, string> = {
  krl: `
    <rect x="5.5" y="3.5" width="13" height="14.5" rx="4" />
    <rect x="8" y="6.6" width="8" height="4" rx="1.5" />
    <circle cx="9.1" cy="14" r="1" fill="currentColor" stroke="none" />
    <circle cx="14.9" cy="14" r="1" fill="currentColor" stroke="none" />
    <path d="M8.6 18.2 6.6 21" />
    <path d="M15.4 18.2 17.4 21" />
  `,
  mrt: `
    <path d="M4.2 20.5v-8.8a7.8 7.8 0 0 1 15.6 0v8.8" />
    <rect x="8" y="8" width="8" height="9.3" rx="2.6" />
    <path d="M9.7 11.1h4.6" />
    <circle cx="10.1" cy="14.5" r=".8" fill="currentColor" stroke="none" />
    <circle cx="13.9" cy="14.5" r=".8" fill="currentColor" stroke="none" />
    <path d="M10 17.3v2.4M14 17.3v2.4" />
  `,
  lrt: `
    <rect x="6" y="6.4" width="12" height="11.8" rx="3.5" />
    <rect x="8.5" y="8.9" width="7" height="3.2" rx="1.2" />
    <circle cx="9.6" cy="15.1" r=".9" fill="currentColor" stroke="none" />
    <circle cx="14.4" cy="15.1" r=".9" fill="currentColor" stroke="none" />
    <circle cx="9" cy="19.8" r="1.3" class="rk-hole" stroke="currentColor" />
    <circle cx="15" cy="19.8" r="1.3" class="rk-hole" stroke="currentColor" />
    <path d="M12 4.8V6.2M9.4 4.4h5.2M12 4.6 9.8 6.4M12 4.6l2.2 1.8" />
  `,
  bus: `
    <rect x="3.6" y="6.2" width="16.8" height="10.6" rx="3.6" />
    <rect x="6.2" y="8.7" width="4" height="3.3" rx="1" />
    <rect x="11.2" y="8.7" width="4" height="3.3" rx="1" />
    <path d="M17.2 9v2.8" />
    <circle cx="19.1" cy="12.4" r=".7" fill="currentColor" stroke="none" />
    <circle cx="8" cy="18.2" r="1.7" class="rk-hole" stroke="currentColor" />
    <circle cx="16" cy="18.2" r="1.7" class="rk-hole" stroke="currentColor" />
  `,
  car: `
    <path d="M4.2 15.8v-2.2c0-.9.6-1.5 1.4-1.7l2.1-4c.4-.7 1-1.1 1.8-1.1h5.2c.8 0 1.5.4 1.9 1.2l1.9 3.9c1 .2 1.6.8 1.6 1.8v2.1a1.1 1.1 0 0 1-1.1 1.1H5.3a1.1 1.1 0 0 1-1.1-1.1Z" />
    <path d="M8.2 11.9 9.5 9.1h4.9l1.3 2.8" />
    <circle cx="8.2" cy="16.9" r="1.7" class="rk-hole" stroke="currentColor" />
    <circle cx="15.8" cy="16.9" r="1.7" class="rk-hole" stroke="currentColor" />
  `,
  motorcycle: `
    <circle cx="6.3" cy="16.3" r="2.7" />
    <circle cx="17.7" cy="16.3" r="2.7" />
    <path d="M6.3 16.3h4.5l2.4-4.4h2.6l1.9 4.4" />
    <path d="M10.8 11.9h3.7" />
    <path d="M16.4 11.9 17.6 8h1.8" />
    <path d="M17.7 16.3 18.6 8.3" />
  `,
};

const INCIDENT_GLYPHS: Record<MonitorReportType, string> = {
  macet: `
    <rect x="7.5" y="3.4" width="9" height="17.2" rx="4.2" />
    <circle cx="12" cy="7.8" r="1.2" fill="currentColor" stroke="none" />
    <circle cx="12" cy="12" r="1.2" />
    <circle cx="12" cy="16.2" r="1.2" fill="currentColor" stroke="none" />
  `,
  banjir: `
    <path d="M12 3.2c2.6 3.8 4.4 6.2 4.4 8.8a4.4 4.4 0 0 1-8.8 0c0-2.6 1.8-5 4.4-8.8Z" />
    <path d="M4.4 19.6c1.3-1.1 2.6-1.1 3.9 0s2.6 1.1 3.9 0 2.6-1.1 3.9 0 2.6 1.1 3.5.2" />
  `,
  kecelakaan: `
    <path d="M12 4.2 20 18.6a1.7 1.7 0 0 1-1.5 2.5H5.5A1.7 1.7 0 0 1 4 18.6Z" />
    <path d="M12 9.4v4.5" />
    <circle cx="12" cy="17" r="1" fill="currentColor" stroke="none" />
  `,
  penutupan: `
    <rect x="3.4" y="8.2" width="17.2" height="4.4" rx="2" />
    <path d="M7.4 8.4 5.8 12.4M11.4 8.4 9.8 12.4M15.4 8.4 13.8 12.4M19.2 8.4l-1.5 3.9" />
    <path d="M7.4 12.6v6.6M16.6 12.6v6.6M5.4 19.2h4M14.6 19.2h4" />
  `,
  "gangguan-transit": `
    <rect x="5.4" y="4.2" width="13.2" height="13.4" rx="4" />
    <path d="M8.4 8h7.2" />
    <path d="M12 10.6v3.6" />
    <circle cx="12" cy="16" r="0.95" fill="currentColor" stroke="none" />
    <path d="M8.8 17.6 7.2 21M15.2 17.6 16.8 21" />
  `,
  lainnya: `
    <circle cx="12" cy="12" r="8.4" />
    <path d="M12 11v5.2" />
    <circle cx="12" cy="7.9" r="1" fill="currentColor" stroke="none" />
  `,
};

export function vehicleGlyphSvg(kind: SoftVehicleKind, extraClass = ""): string {
  const body = VEHICLE_GLYPHS[kind] ?? VEHICLE_GLYPHS.bus;
  const cls = extraClass ? `${GLYPH_ATTRS.replace('class="rk-soft-glyph"', `class="rk-soft-glyph ${extraClass}"`)}` : GLYPH_ATTRS;
  return `<svg ${cls}>${body}</svg>`;
}

export function incidentGlyphSvg(type: MonitorReportType, extraClass = ""): string {
  const body = INCIDENT_GLYPHS[type] ?? INCIDENT_GLYPHS.lainnya;
  const cls = extraClass ? `${GLYPH_ATTRS.replace('class="rk-soft-glyph"', `class="rk-soft-glyph ${extraClass}"`)}` : GLYPH_ATTRS;
  return `<svg ${cls}>${body}</svg>`;
}

export function vehicleBadgeStyle(
  kind: SoftVehicleKind,
  color: string,
  tint: string,
  ring?: string,
): CSSProperties {
  void kind;
  return {
    "--rk-soft-bg": tint,
    "--rk-soft-accent": color,
    "--rk-soft-ring": ring ?? color,
    "--rk-glyph-hole": tint,
  } as CSSProperties;
}

/** Inner markup for a soft circular vehicle badge (used in MapLibre markers). */
export function softVehicleBadgeHtml(kind: SoftVehicleKind, color: string, tint: string): string {
  return `<span class="rk-soft-badge rk-soft-badge--vehicle" style="--rk-soft-bg:${tint};--rk-soft-accent:${color};--rk-soft-ring:${color};--rk-glyph-hole:${tint}">${vehicleGlyphSvg(kind)}</span>`;
}

/** Inner markup for a soft incident sign with a severity ring and pip. */
export function softIncidentBadgeHtml(type: MonitorReportType, severity: MonitorSeverity): string {
  const theme = SOFT_TYPE_THEME[type] ?? SOFT_TYPE_THEME.lainnya;
  const ring = SEVERITY_RING[severity] ?? SEVERITY_RING.medium;
  return `<span class="rk-soft-badge rk-soft-badge--sign" style="--rk-soft-bg:${theme.bg};--rk-soft-accent:${theme.ink};--rk-soft-ring:${ring};--rk-glyph-hole:${theme.bg}">${incidentGlyphSvg(type)}<span class="rk-soft-sev-pip" aria-hidden="true"></span></span>`;
}

export interface SoftVehicleIconProps extends Omit<HTMLAttributes<HTMLSpanElement>, "children"> {
  kind: SoftVehicleKind;
  color: string;
  tint: string;
  size?: number;
  glyphClassName?: string;
}

export function SoftVehicleIcon({
  kind,
  color,
  tint,
  size = 28,
  glyphClassName,
  className,
  style,
  ...rest
}: SoftVehicleIconProps) {
  const badgeStyle = {
    ...vehicleBadgeStyle(kind, color, tint),
    "--rk-soft-size": `${size}px`,
    ...style,
  } as CSSProperties;
  return (
    <span
      className={`rk-soft-badge rk-soft-badge--static ${className ?? ""}`.trim()}
      style={badgeStyle}
      aria-hidden="true"
      {...rest}
      // eslint-disable-next-line react/no-danger
      dangerouslySetInnerHTML={{ __html: vehicleGlyphSvg(kind, glyphClassName) }}
    />
  );
}

export interface SoftIncidentIconProps extends Omit<HTMLAttributes<HTMLSpanElement>, "children"> {
  type: MonitorReportType;
  severity: MonitorSeverity;
  size?: number;
  className?: string;
  style?: CSSProperties;
}

export function SoftIncidentIcon({
  type,
  severity,
  size = 30,
  className,
  style,
  ...rest
}: SoftIncidentIconProps) {
  const theme = SOFT_TYPE_THEME[type] ?? SOFT_TYPE_THEME.lainnya;
  const ring = SEVERITY_RING[severity] ?? SEVERITY_RING.medium;
  const badgeStyle = {
    "--rk-soft-bg": theme.bg,
    "--rk-soft-accent": theme.ink,
    "--rk-soft-ring": ring,
    "--rk-glyph-hole": theme.bg,
    "--rk-soft-size": `${size}px`,
    ...style,
  } as CSSProperties;
  return (
    <span
      className={`rk-soft-badge rk-soft-badge--sign rk-soft-badge--static ${className ?? ""}`.trim()}
      style={badgeStyle}
      aria-hidden="true"
      {...rest}
      // eslint-disable-next-line react/no-danger
      dangerouslySetInnerHTML={{ __html: incidentGlyphSvg(type) }}
    />
  );
}

export function softSeverityRing(severity: MonitorSeverity): string {
  return SEVERITY_RING[severity] ?? SEVERITY_RING.medium;
}
