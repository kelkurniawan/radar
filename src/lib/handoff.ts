import { formatRupiah } from "@/lib/format";
import type {
  HandoffPlace,
  HandoffProvider,
  HandoffScope,
  HandoffStoreUrls,
  RouteHandoff,
} from "@/types/commute";

export interface HandoffProviderMeta {
  providerName: string;
  appName: string;
  /** Real app scheme; only set when the provider documents one. Never invent a scheme. */
  scheme?: string;
  /** Verified store listings, used as the app link when there is no scheme. */
  storeUrls?: HandoffStoreUrls;
  /** Official web fallback, set only for providers whose URL is confirmed. */
  webFallbackUrl?: string;
  /** Honest booking instruction for providers with no verified app link. */
  bookingNote?: string;
}

// MyBluebird books Blue Bird and Silver Bird; no documented app scheme exists, so the
// store listings are the only app links RuteKita can honestly offer.
const MYBLUEBIRD_STORE_URLS: HandoffStoreUrls = {
  android: "https://play.google.com/store/apps/details?id=com.seatech.bluebird",
  ios: "https://itunes.apple.com/us/app/my-blue-bird-taxi/id476533261?mt=8",
};
const BLUEBIRD_TAXI_PAGE = "https://www.bluebirdgroup.com/product/taxi-service";

export const HANDOFF_PROVIDERS: Record<HandoffProvider, HandoffProviderMeta> = {
  gojek: {
    providerName: "Gojek",
    appName: "Gojek",
    scheme: "gojek://book",
    webFallbackUrl: "https://www.gojek.com/en-id/",
  },
  grab: {
    providerName: "Grab",
    appName: "Grab",
    scheme: "grab://open",
    webFallbackUrl: "https://www.grab.com/id/",
  },
  indrive: {
    providerName: "inDrive",
    appName: "inDrive",
    scheme: "indrive://book",
    webFallbackUrl: "https://indrive.com/",
  },
  // No verified public web booking URL for SMDrives, so the fallback is omitted.
  smdrives: {
    providerName: "SMDrives",
    appName: "SMDrives",
    scheme: "smdrives://book",
  },
  bluebird: {
    providerName: "Blue Bird",
    appName: "MyBluebird",
    storeUrls: MYBLUEBIRD_STORE_URLS,
    webFallbackUrl: BLUEBIRD_TAXI_PAGE,
  },
  silverbird: {
    providerName: "Silver Bird",
    appName: "MyBluebird",
    storeUrls: MYBLUEBIRD_STORE_URLS,
    webFallbackUrl: BLUEBIRD_TAXI_PAGE,
  },
  // Express Taxi takes bookings by phone and WhatsApp; there is no verified app link to offer.
  express: {
    providerName: "Express Taxi",
    appName: "Express Taxi",
    webFallbackUrl: "https://expressgroup.co.id",
    bookingNote:
      "Pemesanan via telepon 1500122 atau WhatsApp — RuteKita tidak menautkan aplikasi karena tidak ada tautan aplikasi resmi yang terverifikasi.",
  },
  greensm: {
    providerName: "Green SM",
    appName: "Green SM",
    storeUrls: {
      android: "https://play.google.com/store/apps/details?id=com.gsm.customer",
      ios: "https://apps.apple.com/id/app/green-sm-electric-mobility/id6446425595",
    },
    webFallbackUrl: "https://id.greensm.com/",
  },
};

export interface HandoffServiceMeta {
  provider: HandoffProvider;
  service: string;
}

/** Ride-hailing option id → provider + service label. Pure transit ids are intentionally absent. */
export const HANDOFF_SERVICES: Record<string, HandoffServiceMeta> = {
  goride: { provider: "gojek", service: "GoRide" },
  gocar: { provider: "gojek", service: "GoCar" },
  grabbike: { provider: "grab", service: "GrabBike" },
  grabcar: { provider: "grab", service: "GrabCar" },
  indrive: { provider: "indrive", service: "inDrive Car" },
  smdrives: { provider: "smdrives", service: "SMDrives Car" },
  bluebird: { provider: "bluebird", service: "Blue Bird" },
  silverbird: { provider: "silverbird", service: "Silver Bird" },
  "express-taxi": { provider: "express", service: "Express Taxi" },
  grabtaxi: { provider: "grab", service: "GrabTaxi" },
  greensm: { provider: "greensm", service: "Green SM" },
};

export const LAST_MILE_GORIDE_NOTE = "Lanjutkan GoRide dari stasiun ke tujuan.";

export const HANDOFF_SOURCE = "rutekita";

export const HANDOFF_DISCLOSURE =
  "Tautan aplikasi membuka aplikasi bila terpasang dan tidak memesan otomatis. Jika tidak terbuka, salin detail perjalanan lalu tempel di aplikasi.";

const DISCLAIMER_DIRECT =
  "Estimasi heuristik RuteKita — bukan tarif resmi operator. Cek harga final di aplikasi.";
const DISCLAIMER_LAST_MILE =
  "Estimasi heuristik RuteKita untuk leg GoRide saja — bukan tarif resmi operator dan tarif KRL dihitung terpisah.";

export interface HandoffTripContext {
  from: HandoffPlace;
  to: HandoffPlace;
  fareIdr: number;
  departureIso: string;
  departureLabel: string;
}

export interface BuildHandoffInput extends HandoffTripContext {
  provider: HandoffProvider;
  service: string;
  scope: HandoffScope;
  note?: string;
}

const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

type QueryEntry = readonly [string, string];

/** Encodes query pairs with %20 for spaces so app schemes never receive raw whitespace. */
export function encodeHandoffQuery(entries: readonly QueryEntry[]): string {
  return entries
    .filter(([, value]) => value.length > 0)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join("&");
}

/** Parses the query of a handoff URL (app scheme or https) into a plain key/value map. */
export function parseHandoffParams(url: string): Record<string, string> {
  const parsed = new URL(url);
  const params: Record<string, string> = {};
  parsed.searchParams.forEach((value, key) => {
    params[key] = value;
  });
  return params;
}

type CopyTextSource = Pick<
  RouteHandoff,
  "appName" | "service" | "scope" | "from" | "to" | "fareIdr" | "departureLabel" | "note"
>;

/** Plain-text trip summary used by the copy fallback in the handoff panel. */
export function buildHandoffCopyText(handoff: CopyTextSource, departureLabel?: string): string {
  const label = departureLabel?.trim() || handoff.departureLabel;
  const lines = [
    `RuteKita — ${handoff.service} via ${handoff.appName}${handoff.scope === "last-mile" ? " (last mile)" : ""}`,
    `Dari: ${handoff.from.name}`,
    `Ke: ${handoff.to.name}`,
    `Berangkat: ${label}`,
    `Estimasi tarif ${handoff.service}: ${formatRupiah(handoff.fareIdr)}`,
  ];
  if (handoff.scope === "last-mile") {
    lines.push(handoff.note);
    lines.push(DISCLAIMER_LAST_MILE);
  } else {
    lines.push(DISCLAIMER_DIRECT);
  }
  return lines.join("\n");
}

export function buildHandoff(input: BuildHandoffInput): RouteHandoff {
  const meta = HANDOFF_PROVIDERS[input.provider];
  const from: HandoffPlace = {
    name: input.from.name,
    lat: round6(input.from.lat),
    lng: round6(input.from.lng),
  };
  const to: HandoffPlace = {
    name: input.to.name,
    lat: round6(input.to.lat),
    lng: round6(input.to.lng),
  };
  const fareIdr = Math.max(0, Math.round(input.fareIdr));
  const note =
    input.note ??
    (input.scope === "last-mile"
      ? LAST_MILE_GORIDE_NOTE
      : `Perjalanan langsung ${input.service} dari ${from.name} ke ${to.name}.`);
  const ctaLabel =
    input.scope === "last-mile"
      ? `Lanjutkan ${input.service} via ${meta.appName}`
      : `Pesan ${input.service} via ${meta.appName}`;

  const entries: QueryEntry[] = [];
  if (input.provider === "grab") entries.push(["screenType", "BOOKING"]);
  entries.push(
    ["service", input.service],
    ["scope", input.scope],
    ["pickup", from.name],
    ["dropoff", to.name],
    ["pickupLat", String(from.lat)],
    ["pickupLng", String(from.lng)],
    ["dropoffLat", String(to.lat)],
    ["dropoffLng", String(to.lng)],
    ["fareEstimate", String(fareIdr)],
    ["departure", input.departureIso],
    ["source", HANDOFF_SOURCE],
  );
  const query = encodeHandoffQuery(entries);

  const handoff: RouteHandoff = {
    provider: input.provider,
    providerName: meta.providerName,
    appName: meta.appName,
    service: input.service,
    scope: input.scope,
    ctaLabel,
    from,
    to,
    fareIdr,
    departureIso: input.departureIso,
    departureLabel: input.departureLabel,
    note,
    copyText: "",
  };
  handoff.copyText = buildHandoffCopyText(handoff);
  if (meta.scheme) handoff.deepLinkUrl = `${meta.scheme}?${query}`;
  if (meta.storeUrls) handoff.storeUrls = { ...meta.storeUrls };
  if (meta.webFallbackUrl) handoff.webFallbackUrl = meta.webFallbackUrl;
  if (meta.bookingNote) handoff.bookingNote = meta.bookingNote;
  return handoff;
}

/** Handoff for a door-to-door ride-hailing option; undefined for non-ride options. */
export function rideHandoffFor(
  optionId: string,
  trip: HandoffTripContext,
): RouteHandoff | undefined {
  const meta = HANDOFF_SERVICES[optionId];
  if (!meta) return undefined;
  return buildHandoff({ ...meta, scope: "direct", ...trip });
}

/** Handoff for the GoRide leg that finishes a KRL trip; fare is the leg fare, not the trip total. */
export function lastMileGoRideHandoff(trip: HandoffTripContext): RouteHandoff {
  return buildHandoff({
    provider: "gojek",
    service: "GoRide",
    scope: "last-mile",
    ...trip,
    note: LAST_MILE_GORIDE_NOTE,
  });
}

export type HandoffDevice = "desktop" | "android" | "ios" | "phone";

const ANDROID_UA = /Android/i;
const IOS_UA = /iPhone|iPad|iPod/i;
const MAC_UA = /Macintosh|Mac OS X/i;

/**
 * Classifies the device from a user agent plus the coarse-pointer media query.
 * iPadOS 13+ reports a desktop Safari user agent, so a coarse pointer on a Mac UA is still an iPad.
 */
export function detectHandoffDevice(userAgent: string, coarsePointer: boolean): HandoffDevice {
  if (ANDROID_UA.test(userAgent)) return "android";
  if (IOS_UA.test(userAgent)) return "ios";
  if (!coarsePointer) return "desktop";
  return MAC_UA.test(userAgent) ? "ios" : "phone";
}

export interface HandoffLink {
  href: string;
  kind: "app" | "store" | "web";
  label: string;
}

export interface HandoffLinks {
  primary: HandoffLink | null;
  secondary: HandoffLink | null;
  disclosure: string;
}

function storeHrefFor(handoff: RouteHandoff, device: HandoffDevice): string | undefined {
  const { android, ios } = handoff.storeUrls ?? {};
  if (device === "ios") return ios ?? android;
  return android ?? ios;
}

function appLinkFor(handoff: RouteHandoff, device: HandoffDevice): HandoffLink | null {
  if (handoff.deepLinkUrl) {
    return {
      href: handoff.deepLinkUrl,
      kind: "app",
      label: `Buka aplikasi ${handoff.appName} — ${handoff.service}`,
    };
  }
  const storeHref = storeHrefFor(handoff, device);
  if (!storeHref) return null;
  return {
    href: storeHref,
    kind: "store",
    label: `Unduh aplikasi ${handoff.appName} — ${handoff.service}`,
  };
}

function webLinkFor(handoff: RouteHandoff): HandoffLink | null {
  if (!handoff.webFallbackUrl) return null;
  return {
    href: handoff.webFallbackUrl,
    kind: "web",
    label: `Buka situs ${handoff.providerName} — ${handoff.service}`,
  };
}

function disclosureFor(handoff: RouteHandoff, primary: HandoffLink | null): string {
  if (primary?.kind === "app") return HANDOFF_DISCLOSURE;
  if (primary?.kind === "store") {
    return `Tautan membuka halaman toko aplikasi ${handoff.appName} dan tidak memesan otomatis. Setelah aplikasi terpasang, salin detail perjalanan lalu tempel di aplikasi.`;
  }
  if (primary?.kind === "web") {
    return `Tautan membuka situs resmi ${handoff.providerName} dan tidak memesan otomatis. Salin detail perjalanan sebagai cadangan.`;
  }
  return `RuteKita tidak menautkan aplikasi atau situs untuk ${handoff.providerName}. Salin detail perjalanan lalu pesan langsung ke operator.`;
}

/**
 * Picks the booking targets for the device: a phone opens the app (scheme, else the verified
 * store listing), a desktop opens the official website. The other target stays visible so a
 * user without the app installed is never stuck.
 */
export function selectHandoffLinks(handoff: RouteHandoff, device: HandoffDevice): HandoffLinks {
  const app = appLinkFor(handoff, device);
  const web = webLinkFor(handoff);
  const ordered = (device === "desktop" ? [web, app] : [app, web]).filter(
    (link): link is HandoffLink => link !== null,
  );
  const primary = ordered[0] ?? null;
  const secondary = ordered.length > 1 && ordered[1].href !== ordered[0].href ? ordered[1] : null;
  return { primary, secondary, disclosure: disclosureFor(handoff, primary) };
}
