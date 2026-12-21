export type MonitorReportType =
  | "macet"
  | "banjir"
  | "kecelakaan"
  | "penutupan"
  | "gangguan-transit"
  | "lainnya";

export type MonitorSeverity = "low" | "medium" | "high";
export type MonitorReportStatus = "active" | "resolved";
export type MonitorSourceId = "manual" | "waze-feed" | "tomtom" | "petabencana" | "news";
export type MonitorAutoAlertSource = "waze-feed" | "tomtom" | "petabencana" | "news";

/** A community report submitted by a signed-in user. */
export interface MonitorReport {
  id: string;
  type: MonitorReportType;
  severity: MonitorSeverity;
  locationId: string;
  locationName: string;
  region: string;
  lat: number;
  lng: number;
  landmark: string;
  description: string;
  status: MonitorReportStatus;
  createdAt: string;
  expiresAt: string;
  resolvedAt: string | null;
  reporterName: string;
  isOwner: boolean;
}

/**
 * An incident automatically ingested from an external source: the Waze for
 * Cities feed, TomTom Traffic incidents, PetaBencana.id citizen reports, or
 * keyword-matched news RSS.
 */
export interface MonitorAutoAlert {
  id: string;
  source: MonitorAutoAlertSource;
  type: MonitorReportType;
  severity: MonitorSeverity;
  lat: number;
  lng: number;
  city: string;
  street: string;
  description: string;
  sourceLabel: string;
  occurredAt: string;
  /** News headline; omitted for feeds whose description already reads as a sentence. */
  title?: string;
  /** Original article link (news items). */
  url?: string;
  /** Photo attached to the citizen report (PetaBencana). */
  imageUrl?: string;
  /** True when the marker position is inferred from keywords, not the source's own geodata. */
  locationApproximate?: boolean;
  /** Start of the affected road segment when the feed provides it (TomTom `from`). */
  roadFrom?: string;
  /** End of the affected road segment when the feed provides it (TomTom `to`). */
  roadTo?: string;
  /** Route or road numbers for the segment, e.g. "122" or "AH2". */
  roadNumbers?: string;
  /** Source-provided incident description, e.g. "Pekerjaan jalan". */
  eventDetail?: string;
  /** Estimated delay in minutes (traffic feeds). */
  delayMinutes?: number;
  /** Affected segment length in kilometres (traffic feeds). */
  lengthKm?: number;
  /** Polyline of the affected road segment as [lng, lat] pairs (traffic feeds). */
  path?: Array<[number, number]>;
}

export interface MonitorFeedStatus {
  status: "active" | "not-configured" | "error";
  configured: boolean;
  lastFetchedAt: string | null;
  count: number;
  message: string;
}

/** @deprecated Use MonitorFeedStatus; kept for existing imports. */
export type MonitorWazeFeedStatus = MonitorFeedStatus;

export interface MonitorSources {
  /** Whether the browser map can render the Google live traffic layer. */
  googleTrafficLayer: boolean;
  /** Waze live map embed is always available from the client. */
  wazeEmbed: boolean;
  wazeFeed: MonitorFeedStatus;
  tomtom: MonitorFeedStatus;
  petabencana: MonitorFeedStatus;
  news: MonitorFeedStatus;
}

/** An official X (Twitter) account shown in the embedded timeline panel. */
export interface SocialAccount {
  handle: string;
  label: string;
}

export interface MonitorSnapshot {
  reports: MonitorReport[];
  autoAlerts: MonitorAutoAlert[];
  sources: MonitorSources;
  generatedAt: string;
  refreshAfterSeconds: number;
  disclaimer: string;
}
