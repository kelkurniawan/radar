import { describe, expect, it } from "vitest";
import { COMMUTER_LOCATIONS, QUICK_SAMPLES } from "@/lib/engine/locations";
import { searchRoutes } from "@/lib/engine/search";
import {
  HANDOFF_PROVIDERS,
  HANDOFF_SERVICES,
  LAST_MILE_GORIDE_NOTE,
  buildHandoff,
  detectHandoffDevice,
  parseHandoffParams,
  rideHandoffFor,
  selectHandoffLinks,
  type HandoffTripContext,
} from "@/lib/handoff";
import { formatRupiah } from "@/lib/format";
import type {
  HandoffProvider,
  RouteHandoff,
  RouteOption,
  RouteSearchRequest,
  RouteSearchResponse,
} from "@/types/commute";

const TUE_AM_PEAK = "2026-12-15T07:30:00+07:00";
const WED_OFFPEAK = "2026-12-16T11:30:00+07:00";
const WED_PM_PEAK = "2026-12-16T17:30:00+07:00";
const SUN_EVENING = "2026-12-20T17:30:00+07:00";
const FIXED_NOW = new Date("2026-12-15T02:00:00Z");

const ALLOWED_TAGS = new Set(["Cheapest", "Fastest", "Park & ride", "Door-to-door", "Low traffic"]);

const MYBLUEBIRD_STORE_URLS = {
  android: "https://play.google.com/store/apps/details?id=com.seatech.bluebird",
  ios: "https://itunes.apple.com/us/app/my-blue-bird-taxi/id476533261?mt=8",
};

interface DirectExpectation {
  id: string;
  provider: HandoffProvider;
  providerName: string;
  appName: string;
  service: string;
  schemePrefix: string | undefined;
  webFallbackUrl: string | undefined;
  storeUrls?: { android?: string; ios?: string };
  bookingNote?: string;
}

const DIRECT_EXPECTATIONS: DirectExpectation[] = [
  { id: "goride", provider: "gojek", providerName: "Gojek", appName: "Gojek", service: "GoRide", schemePrefix: "gojek://", webFallbackUrl: "https://www.gojek.com/en-id/" },
  { id: "gocar", provider: "gojek", providerName: "Gojek", appName: "Gojek", service: "GoCar", schemePrefix: "gojek://", webFallbackUrl: "https://www.gojek.com/en-id/" },
  { id: "grabbike", provider: "grab", providerName: "Grab", appName: "Grab", service: "GrabBike", schemePrefix: "grab://", webFallbackUrl: "https://www.grab.com/id/" },
  { id: "grabcar", provider: "grab", providerName: "Grab", appName: "Grab", service: "GrabCar", schemePrefix: "grab://", webFallbackUrl: "https://www.grab.com/id/" },
  { id: "indrive", provider: "indrive", providerName: "inDrive", appName: "inDrive", service: "inDrive Car", schemePrefix: "indrive://", webFallbackUrl: "https://indrive.com/" },
  { id: "smdrives", provider: "smdrives", providerName: "SMDrives", appName: "SMDrives", service: "SMDrives Car", schemePrefix: "smdrives://", webFallbackUrl: undefined },
  { id: "bluebird", provider: "bluebird", providerName: "Blue Bird", appName: "MyBluebird", service: "Blue Bird", schemePrefix: undefined, webFallbackUrl: "https://www.bluebirdgroup.com/product/taxi-service", storeUrls: MYBLUEBIRD_STORE_URLS },
  { id: "silverbird", provider: "silverbird", providerName: "Silver Bird", appName: "MyBluebird", service: "Silver Bird", schemePrefix: undefined, webFallbackUrl: "https://www.bluebirdgroup.com/product/taxi-service", storeUrls: MYBLUEBIRD_STORE_URLS },
  { id: "express-taxi", provider: "express", providerName: "Express Taxi", appName: "Express Taxi", service: "Express Taxi", schemePrefix: undefined, webFallbackUrl: "https://expressgroup.co.id", bookingNote: "1500122" },
  { id: "grabtaxi", provider: "grab", providerName: "Grab", appName: "Grab", service: "GrabTaxi", schemePrefix: "grab://", webFallbackUrl: "https://www.grab.com/id/" },
  { id: "greensm", provider: "greensm", providerName: "Green SM", appName: "Green SM", service: "Green SM", schemePrefix: undefined, webFallbackUrl: "https://id.greensm.com/", storeUrls: { android: "https://play.google.com/store/apps/details?id=com.gsm.customer", ios: "https://apps.apple.com/id/app/green-sm-electric-mobility/id6446425595" } },
];

const SWEEP_PAIRS: Array<[string, string]> = [
  ["monas", "scbd"],
  ["ui-depok", "kuningan"],
  ["tangerang-station", "sudirman"],
  ["bogor-station", "monas"],
  ["bekasi-barat", "sudirman"],
  ["cikarang-station", "scbd"],
  ["soekarno-hatta", "halim"],
  ["pik", "pasar-minggu"],
  ["sentul-city", "bsd"],
  ["ui-depok", "margonda"],
];
const SWEEP_TIMES = [TUE_AM_PEAK, WED_OFFPEAK, WED_PM_PEAK, SUN_EVENING];

const LONG_TRIP_OPTIONS = 15;
const SHORT_TRIP_OPTIONS = 13;

function search(
  partial: Partial<RouteSearchRequest>,
  now: Date = FIXED_NOW,
): RouteSearchResponse {
  return searchRoutes(
    { originId: "bekasi-barat", destinationId: "sudirman", ...partial },
    now,
  );
}

function optionById(result: RouteSearchResponse, id: string): RouteOption {
  const option = result.options.find((item) => item.id === id);
  if (!option) throw new Error(`Expected option "${id}" to exist`);
  return option;
}

function queryPairs(url: string): Array<[string, string]> {
  const parsed = new URL(url);
  return [...parsed.searchParams.entries()];
}

function expectWellFormedHandoffUrl(url: string): void {
  expect(url).not.toMatch(/\s/);
  expect(url).not.toContain("#");
  expect(() => new URL(url)).not.toThrow();
}

function requireDeepLink(handoff: RouteHandoff): string {
  const url = handoff.deepLinkUrl;
  if (!url) throw new Error(`Expected a deep link for ${handoff.service}`);
  return url;
}

describe("pass 2 — ride-hailing handoff builder", () => {
  it("attaches a complete direct handoff to every ride-hailing and taxi option", () => {
    const result = search({ departureTime: WED_PM_PEAK });
    const origin = result.origin;
    const destination = result.destination;
    const departureLabel = result.metrics.departureLabel;
    const departureIso = result.metrics.departureTime;

    expect(departureLabel).toBe("17:30 WIB");
    expect(DIRECT_EXPECTATIONS).toHaveLength(11);

    for (const expected of DIRECT_EXPECTATIONS) {
      const option = optionById(result, expected.id);
      const handoff = option.handoff;
      expect(handoff, expected.id).toBeDefined();
      if (!handoff) continue;

      // Provider + service mapping
      expect(handoff.provider).toBe(expected.provider);
      expect(handoff.providerName).toBe(expected.providerName);
      expect(handoff.appName).toBe(expected.appName);
      expect(handoff.service).toBe(expected.service);
      expect(expected.service.startsWith(option.title)).toBe(true);
      expect(handoff.scope).toBe("direct");
      expect(handoff.webFallbackUrl).toBe(expected.webFallbackUrl);
      expect(handoff.storeUrls).toEqual(expected.storeUrls);

      // Trip context: full origin -> destination and the full ride fare
      expect(handoff.from).toEqual({ name: origin.name, lat: origin.lat, lng: origin.lng });
      expect(handoff.to).toEqual({
        name: destination.name,
        lat: destination.lat,
        lng: destination.lng,
      });
      expect(handoff.fareIdr).toBe(option.estimatedFareIdr);
      expect(handoff.fareIdr).toBe(option.legs[0].fareIdr);
      expect(handoff.departureIso).toBe(departureIso);
      expect(handoff.departureLabel).toBe(departureLabel);

      // CTA, note, and copy text
      expect(handoff.ctaLabel).toBe(`Pesan ${expected.service} via ${expected.appName}`);
      expect(handoff.note).toContain(origin.name);
      expect(handoff.note).toContain(destination.name);
      expect(handoff.copyText).toContain(expected.service);
      expect(handoff.copyText).toContain(expected.appName);
      expect(handoff.copyText).toContain(`Dari: ${origin.name}`);
      expect(handoff.copyText).toContain(`Ke: ${destination.name}`);
      expect(handoff.copyText).toContain(`Berangkat: ${departureLabel}`);
      expect(handoff.copyText).toContain(formatRupiah(handoff.fareIdr));
      expect(handoff.copyText).toContain("bukan tarif resmi operator");

      if (expected.bookingNote) expect(handoff.bookingNote).toContain(expected.bookingNote);
      else expect(handoff.bookingNote).toBeUndefined();

      // Round-trips through JSON unchanged (no Date, Map, or undefined holes)
      expect(JSON.parse(JSON.stringify(handoff))).toEqual(handoff);

      if (!expected.schemePrefix) {
        // No documented scheme: never invent one, offer the verified store listing or nothing.
        expect(handoff.deepLinkUrl, expected.id).toBeUndefined();
        expect(option.deepLinkUrl, expected.id).toBeUndefined();
        expect(
          handoff.storeUrls?.android ?? handoff.storeUrls?.ios ?? handoff.webFallbackUrl,
          expected.id,
        ).toBeTruthy();
        continue;
      }

      // deepLinkUrl mirrors handoff.deepLinkUrl and carries encoded trip context
      const deepLinkUrl = requireDeepLink(handoff);
      expect(option.deepLinkUrl).toBe(deepLinkUrl);
      expectWellFormedHandoffUrl(deepLinkUrl);
      expect(deepLinkUrl.startsWith(expected.schemePrefix)).toBe(true);
      expect(deepLinkUrl).toContain("Bekasi%20Barat");
      expect(deepLinkUrl).toContain(encodeURIComponent(origin.name));
      expect(deepLinkUrl).toContain(encodeURIComponent(destination.name));
      expect(deepLinkUrl).toContain(`fareEstimate=${option.estimatedFareIdr}`);

      const parsed = new URL(deepLinkUrl);
      expect(parsed.protocol).toBe(`${expected.provider}:`);
      expect(parsed.hostname).toBe(expected.provider === "grab" ? "open" : "book");
      if (expected.provider === "grab") {
        expect(parsed.searchParams.get("screenType")).toBe("BOOKING");
      }

      const params = parseHandoffParams(deepLinkUrl);
      expect(params).toEqual({
        ...(expected.provider === "grab" ? { screenType: "BOOKING" } : {}),
        service: expected.service,
        scope: "direct",
        pickup: origin.name,
        dropoff: destination.name,
        pickupLat: String(origin.lat),
        pickupLng: String(origin.lng),
        dropoffLat: String(destination.lat),
        dropoffLng: String(destination.lng),
        fareEstimate: String(handoff.fareIdr),
        departure: departureIso,
        source: "rutekita",
      });
    }
  });

  it("hands off only the last-mile GoRide leg for the combined KRL + GoRide option", () => {
    const result = search({ departureTime: WED_PM_PEAK });
    const option = optionById(result, "krl-goride");
    const handoff = option.handoff;
    expect(handoff).toBeDefined();
    if (!handoff) return;

    const legs = option.legs;
    const lastLeg = legs[legs.length - 1];
    expect(lastLeg.provider).toBe("Gojek");
    expect(lastLeg.mode).toBe("motorcycle");

    expect(handoff.provider).toBe("gojek");
    expect(handoff.providerName).toBe("Gojek");
    expect(handoff.appName).toBe("Gojek");
    expect(handoff.service).toBe("GoRide");
    expect(handoff.scope).toBe("last-mile");
    expect(handoff.ctaLabel).toBe("Lanjutkan GoRide via Gojek");
    expect(handoff.note).toBe(LAST_MILE_GORIDE_NOTE);
    expect(handoff.webFallbackUrl).toBe("https://www.gojek.com/en-id/");

    // From is the station (last leg's origin), to is the trip destination, never the trip origin.
    expect(handoff.from.name).toBe(lastLeg.from);
    expect(handoff.from.name).not.toBe(result.origin.name);
    expect(handoff.from.lat).not.toBe(result.origin.lat);
    expect(handoff.to).toEqual({
      name: result.destination.name,
      lat: result.destination.lat,
      lng: result.destination.lng,
    });
    expect(handoff.to.name).toBe(lastLeg.to);

    // Fare is the GoRide leg fare, never the whole combined trip fare.
    expect(handoff.fareIdr).toBe(lastLeg.fareIdr);
    expect(handoff.fareIdr).toBeLessThan(option.estimatedFareIdr);
    expect(handoff.fareIdr).not.toBe(option.estimatedFareIdr);

    expect(handoff.departureLabel).toBe(result.metrics.departureLabel);
    expect(handoff.departureIso).toBe(result.metrics.departureTime);

    expect(handoff.copyText).toContain("last mile");
    expect(handoff.copyText).toContain(`Dari: ${lastLeg.from}`);
    expect(handoff.copyText).toContain(`Ke: ${result.destination.name}`);
    expect(handoff.copyText).toContain(formatRupiah(lastLeg.fareIdr));
    expect(handoff.copyText).toContain(LAST_MILE_GORIDE_NOTE);
    expect(handoff.copyText).toContain("tarif KRL dihitung terpisah");
    expect(handoff.copyText).not.toContain(formatRupiah(option.estimatedFareIdr));

    const deepLinkUrl = requireDeepLink(handoff);
    expect(option.deepLinkUrl).toBe(deepLinkUrl);
    expect(deepLinkUrl.startsWith("gojek://")).toBe(true);
    expectWellFormedHandoffUrl(deepLinkUrl);

    const params = parseHandoffParams(deepLinkUrl);
    expect(params.service).toBe("GoRide");
    expect(params.scope).toBe("last-mile");
    expect(params.pickup).toBe(lastLeg.from);
    expect(params.dropoff).toBe(lastLeg.to);
    expect(params.pickupLat).toBe(String(handoff.from.lat));
    expect(params.pickupLng).toBe(String(handoff.from.lng));
    expect(params.dropoffLat).toBe(String(result.destination.lat));
    expect(params.dropoffLng).toBe(String(result.destination.lng));
    expect(params.fareEstimate).toBe(String(lastLeg.fareIdr));
    expect(params.fareEstimate).not.toBe(String(option.estimatedFareIdr));
    expect(params.departure).toBe(result.metrics.departureTime);
    expect(params.source).toBe("rutekita");
    expect(JSON.parse(JSON.stringify(handoff))).toEqual(handoff);
  });

  it("never attaches a handoff or deep link to transit and park-and-ride options", () => {
    const longTrip = search({ departureTime: WED_PM_PEAK });
    expect(longTrip.options).toHaveLength(LONG_TRIP_OPTIONS);
    for (const id of ["krl", "transjakarta", "park-ride-krl"]) {
      const option = optionById(longTrip, id);
      expect(option.handoff, id).toBeUndefined();
      expect(option.deepLinkUrl, id).toBeUndefined();
      expect(Object.prototype.hasOwnProperty.call(option, "handoff"), id).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(option, "deepLinkUrl"), id).toBe(false);
    }

    // Short trip: no combined or park-and-ride options at all, transit still has no handoff.
    const shortTrip = search({ originId: "ui-depok", destinationId: "margonda", departureTime: WED_PM_PEAK });
    expect(shortTrip.options).toHaveLength(SHORT_TRIP_OPTIONS);
    expect(shortTrip.options.some((option) => option.id === "krl-goride")).toBe(false);
    expect(shortTrip.options.some((option) => option.id === "park-ride-krl")).toBe(false);
    for (const option of shortTrip.options) {
      if (option.category === "ride-hailing") {
        expect(option.handoff, option.id).toBeDefined();
        expect(option.deepLinkUrl).toBe(option.handoff?.deepLinkUrl);
      } else {
        expect(option.handoff, option.id).toBeUndefined();
        expect(option.deepLinkUrl, option.id).toBeUndefined();
      }
    }
    for (const [originId, destinationId] of SWEEP_PAIRS) {
      const result = search({ originId, destinationId, departureTime: WED_OFFPEAK });
      for (const option of result.options) {
        const shouldHandOff =
          option.category === "ride-hailing" || option.category === "combined";
        if (shouldHandOff) {
          expect(option.handoff, `${originId}>${destinationId}:${option.id}`).toBeDefined();
          expect(option.deepLinkUrl).toBe(option.handoff?.deepLinkUrl);
        } else {
          expect(option.handoff, `${originId}>${destinationId}:${option.id}`).toBeUndefined();
          expect(option.deepLinkUrl).toBeUndefined();
        }
      }
    }
  });

  it("covers all eight providers and eleven services with well-formed links", () => {
    expect(Object.keys(HANDOFF_SERVICES).sort()).toEqual([
      "bluebird",
      "express-taxi",
      "gocar",
      "goride",
      "grabbike",
      "grabcar",
      "grabtaxi",
      "greensm",
      "indrive",
      "silverbird",
      "smdrives",
    ]);
    const providers = new Set(Object.values(HANDOFF_SERVICES).map((meta) => meta.provider));
    expect([...providers].sort()).toEqual([
      "bluebird",
      "express",
      "gojek",
      "grab",
      "greensm",
      "indrive",
      "silverbird",
      "smdrives",
    ]);
    expect(Object.keys(HANDOFF_PROVIDERS).sort()).toEqual([
      "bluebird",
      "express",
      "gojek",
      "grab",
      "greensm",
      "indrive",
      "silverbird",
      "smdrives",
    ]);

    for (const [key, meta] of Object.entries(HANDOFF_PROVIDERS)) {
      expect(meta.providerName.trim().length, key).toBeGreaterThan(0);
      expect(meta.appName.trim().length, key).toBeGreaterThan(0);
      if (meta.scheme) expect(meta.scheme, key).toMatch(/^[a-z]+:\/\/[a-z]+$/);
      for (const storeUrl of [meta.storeUrls?.android, meta.storeUrls?.ios]) {
        if (!storeUrl) continue;
        expect(storeUrl, key).toMatch(/^https:\/\//);
        expect(() => new URL(storeUrl), key).not.toThrow();
      }
      if (key === "smdrives") {
        // No verified official web fallback for SMDrives.
        expect(meta.webFallbackUrl, key).toBeUndefined();
      } else {
        expect(meta.webFallbackUrl, key).toMatch(/^https:\/\//);
        expect(() => new URL(meta.webFallbackUrl ?? ""), key).not.toThrow();
      }
    }

    // Providers without a documented scheme must ship a store listing or an honest booking note.
    expect(HANDOFF_PROVIDERS.bluebird.scheme).toBeUndefined();
    expect(HANDOFF_PROVIDERS.silverbird.scheme).toBeUndefined();
    expect(HANDOFF_PROVIDERS.express.scheme).toBeUndefined();
    expect(HANDOFF_PROVIDERS.greensm.scheme).toBeUndefined();
    expect(HANDOFF_PROVIDERS.express.storeUrls).toBeUndefined();
    expect(HANDOFF_PROVIDERS.express.bookingNote).toContain("1500122");

    const result = search({ departureTime: WED_PM_PEAK });
    const rides = result.options.filter((option) => option.category === "ride-hailing");
    expect(rides).toHaveLength(11);
    expect(new Set(rides.map((option) => option.handoff?.provider)).size).toBe(8);
    expect(rides.map((option) => option.handoff?.provider).sort()).toEqual([
      "bluebird",
      "express",
      "gojek",
      "gojek",
      "grab",
      "grab",
      "grab",
      "greensm",
      "indrive",
      "silverbird",
      "smdrives",
    ]);
    // Only SMDrives ships without a web fallback link.
    const withoutFallback = result.options
      .filter((option) => option.handoff && !option.handoff.webFallbackUrl)
      .map((option) => option.id);
    expect(withoutFallback).toEqual(["smdrives"]);
  });

  it("encodes names with spaces, slashes, ampersands, unicode, and symbols so params round-trip", () => {
    const from = { name: "Stasiun Kota / Jakarta Kota & Co", lat: -6.1376, lng: 106.8133 };
    const to = { name: "Größe Platz 100% ?#=+", lat: -6.2088, lng: 106.8217 };
    const departureIso = "2026-12-16T10:30:00.000Z";
    const handoff = buildHandoff({
      provider: "grab",
      service: "GrabCar",
      scope: "direct",
      from,
      to,
      fareIdr: 55500.4,
      departureIso,
      departureLabel: "17:30 WIB",
    });

    const deepLinkUrl = requireDeepLink(handoff);
    expect(handoff.fareIdr).toBe(55500);
    expect(handoff.ctaLabel).toBe("Pesan GrabCar via Grab");
    expect(deepLinkUrl.startsWith("grab://open?screenType=BOOKING&service=GrabCar")).toBe(true);
    expectWellFormedHandoffUrl(deepLinkUrl);
    expect(deepLinkUrl).toContain(encodeURIComponent(from.name));
    expect(deepLinkUrl).toContain(encodeURIComponent(to.name));
    expect(deepLinkUrl).toContain("Stasiun%20Kota%20%2F%20Jakarta%20Kota%20%26%20Co");
    expect(deepLinkUrl).not.toMatch(/[ {}|\\^`"<>]/);

    // Every pair appears exactly once and survives a parse round-trip.
    const pairs = queryPairs(deepLinkUrl);
    expect(new Set(pairs.map(([key]) => key)).size).toBe(pairs.length);
    const params = parseHandoffParams(deepLinkUrl);
    expect(params.screenType).toBe("BOOKING");
    expect(params.service).toBe("GrabCar");
    expect(params.scope).toBe("direct");
    expect(params.pickup).toBe(from.name);
    expect(params.dropoff).toBe(to.name);
    expect(params.pickupLat).toBe("-6.1376");
    expect(params.pickupLng).toBe("106.8133");
    expect(params.dropoffLat).toBe("-6.2088");
    expect(params.dropoffLng).toBe("106.8217");
    expect(params.fareEstimate).toBe("55500");
    expect(params.departure).toBe(departureIso);
    expect(params.source).toBe("rutekita");

    expect(handoff.copyText).toContain(`Dari: ${from.name}`);
    expect(handoff.copyText).toContain(`Ke: ${to.name}`);
    expect(handoff.copyText).toContain("Rp 55.500");
    expect(handoff.copyText).toContain("Berangkat: 17:30 WIB");
    expect(handoff.copyText).toContain("bukan tarif resmi operator");
  });

  it("builds last-mile handoffs with explicit instructions and rejects non-ride option ids", () => {
    const trip: HandoffTripContext = {
      from: { name: "Stasiun Jatinegara", lat: -6.215, lng: 106.8705 },
      to: { name: "Sudirman", lat: -6.2088, lng: 106.8217 },
      fareIdr: 13500,
      departureIso: "2026-12-16T10:30:00.000Z",
      departureLabel: "17:30 WIB",
    };
    expect(rideHandoffFor("krl", trip)).toBeUndefined();
    expect(rideHandoffFor("transjakarta", trip)).toBeUndefined();
    expect(rideHandoffFor("park-ride-krl", trip)).toBeUndefined();
    expect(rideHandoffFor("krl-goride", trip)).toBeUndefined();

    const handoff = buildHandoff({
      provider: "gojek",
      service: "GoRide",
      scope: "last-mile",
      ...trip,
    });
    expect(handoff.scope).toBe("last-mile");
    expect(handoff.note).toBe("Lanjutkan GoRide dari stasiun ke tujuan.");
    expect(handoff.ctaLabel).toBe("Lanjutkan GoRide via Gojek");
    expect(handoff.copyText).toContain("(last mile)");
    expect(handoff.copyText).toContain("Rp 13.500");
    expect(handoff.copyText).toContain("tarif KRL dihitung terpisah");
    const params = parseHandoffParams(requireDeepLink(handoff));
    expect(params.scope).toBe("last-mile");
    expect(params.fareEstimate).toBe("13500");
    expect(params.pickup).toBe("Stasiun Jatinegara");
    expect(params.dropoff).toBe("Sudirman");

    // A plain custom build with a custom note keeps that note.
    const custom = buildHandoff({
      provider: "indrive",
      service: "inDrive Car",
      scope: "last-mile",
      ...trip,
      note: "Catatan khusus.",
    });
    expect(custom.note).toBe("Catatan khusus.");
    expect(custom.ctaLabel).toBe("Lanjutkan inDrive Car via inDrive");
  });
});

describe("pass 2 — device-aware handoff links", () => {
  const trip: HandoffTripContext = {
    from: { name: "Bekasi Barat", lat: -6.2357, lng: 106.9926 },
    to: { name: "Sudirman", lat: -6.2088, lng: 106.8217 },
    fareIdr: 55000,
    departureIso: "2026-12-16T10:30:00.000Z",
    departureLabel: "17:30 WIB",
  };

  it("classifies phones from the user agent and the coarse pointer", () => {
    expect(detectHandoffDevice("Mozilla/5.0 (Linux; Android 14; Pixel 8)", false)).toBe("android");
    expect(detectHandoffDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", false)).toBe("ios");
    expect(detectHandoffDevice("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)", true)).toBe("ios");
    expect(detectHandoffDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", true)).toBe("ios");
    expect(detectHandoffDevice("Mozilla/5.0 (X11; Linux x86_64)", true)).toBe("phone");
    expect(detectHandoffDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", false)).toBe("desktop");
    expect(detectHandoffDevice("", false)).toBe("desktop");
  });

  it("opens the app on a phone and the official site on desktop", () => {
    const goCar = buildHandoff({ provider: "gojek", service: "GoCar", scope: "direct", ...trip });
    const deepLinkUrl = requireDeepLink(goCar);

    const android = selectHandoffLinks(goCar, "android");
    expect(android.primary).toEqual({
      href: deepLinkUrl,
      kind: "app",
      label: "Buka aplikasi Gojek — GoCar",
    });
    expect(android.secondary).toEqual({
      href: "https://www.gojek.com/en-id/",
      kind: "web",
      label: "Buka situs Gojek — GoCar",
    });
    expect(android.disclosure).toContain("tidak memesan otomatis");

    const desktop = selectHandoffLinks(goCar, "desktop");
    expect(desktop.primary).toEqual({
      href: "https://www.gojek.com/en-id/",
      kind: "web",
      label: "Buka situs Gojek — GoCar",
    });
    expect(desktop.secondary).toEqual({
      href: deepLinkUrl,
      kind: "app",
      label: "Buka aplikasi Gojek — GoCar",
    });
  });

  it("uses the verified store listing when the provider has no app scheme", () => {
    const blueBird = buildHandoff({ provider: "bluebird", service: "Blue Bird", scope: "direct", ...trip });
    expect(blueBird.deepLinkUrl).toBeUndefined();

    const android = selectHandoffLinks(blueBird, "android");
    expect(android.primary).toEqual({
      href: MYBLUEBIRD_STORE_URLS.android,
      kind: "store",
      label: "Unduh aplikasi MyBluebird — Blue Bird",
    });
    expect(android.secondary?.kind).toBe("web");
    expect(android.disclosure).toContain("toko aplikasi MyBluebird");

    const ios = selectHandoffLinks(blueBird, "ios");
    expect(ios.primary?.href).toBe(MYBLUEBIRD_STORE_URLS.ios);

    const desktop = selectHandoffLinks(blueBird, "desktop");
    expect(desktop.primary?.kind).toBe("web");
    expect(desktop.secondary?.href).toBe(MYBLUEBIRD_STORE_URLS.android);
  });

  it("never presents a website as the app when there is no app link", () => {
    const express = buildHandoff({ provider: "express", service: "Express Taxi", scope: "direct", ...trip });
    expect(express.bookingNote).toContain("1500122");

    for (const device of ["android", "ios", "phone", "desktop"] as const) {
      const links = selectHandoffLinks(express, device);
      expect(links.primary?.kind, device).toBe("web");
      expect(links.primary?.label, device).toContain("situs");
      expect(links.secondary, device).toBeNull();
      expect(links.disclosure, device).toContain("tidak memesan otomatis");
    }

    const bare: RouteHandoff = { ...express };
    delete bare.webFallbackUrl;
    const links = selectHandoffLinks(bare, "android");
    expect(links.primary).toBeNull();
    expect(links.secondary).toBeNull();
    expect(links.disclosure).toContain("tidak menautkan");
  });

  it("keeps the app link as the only target for providers without a website", () => {
    const smDrives = buildHandoff({ provider: "smdrives", service: "SMDrives Car", scope: "direct", ...trip });
    const desktop = selectHandoffLinks(smDrives, "desktop");
    expect(desktop.primary?.kind).toBe("app");
    expect(desktop.secondary).toBeNull();
  });
});

describe("pass 2 — handoff invariants across the engine", () => {
  it("keeps handoff presence and fare alignment consistent across pairs and times", () => {
    let combinedChecked = 0;
    let directChecked = 0;

    for (const [originId, destinationId] of SWEEP_PAIRS) {
      for (const departureTime of SWEEP_TIMES) {
        const result = search({ originId, destinationId, departureTime });
        const expectedCount = result.metrics.distanceKm >= 7 ? LONG_TRIP_OPTIONS : SHORT_TRIP_OPTIONS;
        expect(result.options, `${originId}>${destinationId}`).toHaveLength(expectedCount);

        for (const option of result.options) {
          const label = `${originId}>${destinationId}@${departureTime}:${option.id}`;
          if (option.category === "ride-hailing") {
            const handoff = option.handoff;
            expect(handoff, label).toBeDefined();
            if (!handoff) continue;
            directChecked += 1;
            expect(handoff.scope, label).toBe("direct");
            expect(handoff.provider, label).toBe(HANDOFF_SERVICES[option.id]?.provider);
            expect(handoff.service, label).toBe(HANDOFF_SERVICES[option.id]?.service);
            expect(handoff.fareIdr, label).toBe(option.estimatedFareIdr);
            expect(handoff.from.name, label).toBe(result.origin.name);
            expect(handoff.to.name, label).toBe(result.destination.name);
            expect(handoff.copyText, label).toContain(formatRupiah(option.estimatedFareIdr));
            expect(handoff.deepLinkUrl, label).toBe(option.deepLinkUrl);
            // Every ride option offers at least one verified target.
            expect(
              handoff.deepLinkUrl ?? handoff.storeUrls?.android ?? handoff.storeUrls?.ios ?? handoff.webFallbackUrl,
              label,
            ).toBeTruthy();
            if (!handoff.deepLinkUrl) continue;
            expectWellFormedHandoffUrl(handoff.deepLinkUrl);
            const params = parseHandoffParams(handoff.deepLinkUrl);
            expect(params.pickup, label).toBe(result.origin.name);
            expect(params.dropoff, label).toBe(result.destination.name);
            expect(params.fareEstimate, label).toBe(String(option.estimatedFareIdr));
            expect(params.departure, label).toBe(result.metrics.departureTime);
            expect(params.source, label).toBe("rutekita");
            expect(params.scope, label).toBe("direct");
            expect(handoff.departureLabel, label).toBe(result.metrics.departureLabel);
          } else if (option.category === "combined") {
            combinedChecked += 1;
            expect(option.id, label).toBe("krl-goride");
            const handoff = option.handoff;
            expect(handoff, label).toBeDefined();
            if (!handoff) continue;
            const lastLeg = option.legs[option.legs.length - 1];
            expect(handoff.scope, label).toBe("last-mile");
            expect(handoff.provider, label).toBe("gojek");
            expect(handoff.service, label).toBe("GoRide");
            expect(handoff.fareIdr, label).toBe(lastLeg.fareIdr);
            expect(handoff.fareIdr, label).toBeLessThan(option.estimatedFareIdr);
            expect(handoff.from.name, label).toBe(lastLeg.from);
            expect(handoff.to.name, label).toBe(lastLeg.to);
            expect(handoff.to.name, label).toBe(result.destination.name);
            expect(handoff.note, label).toBe(LAST_MILE_GORIDE_NOTE);
            const deepLinkUrl = requireDeepLink(handoff);
            expect(deepLinkUrl, label).toBe(option.deepLinkUrl);
            expectWellFormedHandoffUrl(deepLinkUrl);
            const params = parseHandoffParams(deepLinkUrl);
            expect(params.fareEstimate, label).toBe(String(lastLeg.fareIdr));
            expect(params.pickup, label).toBe(lastLeg.from);
            expect(params.dropoff, label).toBe(result.destination.name);
            expect(params.scope, label).toBe("last-mile");
            expect(params.source, label).toBe("rutekita");
          } else {
            expect(option.handoff, label).toBeUndefined();
            expect(option.deepLinkUrl, label).toBeUndefined();
          }
        }
      }
    }

    expect(directChecked).toBeGreaterThan(0);
    expect(combinedChecked).toBeGreaterThan(0);
  });

  it("keeps fares, durations, scores, ordering, and tags untouched by the handoff layer", () => {
    for (const sample of QUICK_SAMPLES) {
      for (const departureTime of [TUE_AM_PEAK, WED_OFFPEAK, WED_PM_PEAK]) {
        const first = search(
          { originId: sample.originId, destinationId: sample.destinationId, departureTime },
          FIXED_NOW,
        );
        const second = search(
          { originId: sample.originId, destinationId: sample.destinationId, departureTime },
          FIXED_NOW,
        );
        const strip = (result: RouteSearchResponse) => ({ ...result, generatedAt: "fixed" });
        expect(strip(second)).toEqual(strip(first));

        const options = first.options;
        const optimal = options.filter((option) => option.isOptimal);
        expect(optimal).toHaveLength(1);
        expect(options[0].id).toBe(first.highlights.optimalId);
        expect(options[0].isOptimal).toBe(true);

        for (let index = 1; index < options.length; index += 1) {
          expect(options[index - 1].optimalScore).toBeGreaterThanOrEqual(options[index].optimalScore);
        }

        const cheapest = optionById(first, first.highlights.cheapestId);
        const fastest = optionById(first, first.highlights.fastestId);
        expect(cheapest.estimatedFareIdr).toBe(Math.min(...options.map((o) => o.estimatedFareIdr)));
        expect(fastest.durationMin).toBe(Math.min(...options.map((o) => o.durationMin)));

        for (const option of options) {
          expect(option.optimalScore).toBeGreaterThanOrEqual(0);
          expect(option.optimalScore).toBeLessThanOrEqual(100);
          expect(option.estimatedFareIdr % 500).toBe(0);
          expect(option.legs.reduce((sum, leg) => sum + leg.fareIdr, 0)).toBe(option.estimatedFareIdr);
          expect(option.legs.reduce((sum, leg) => sum + leg.durationMin, 0)).toBe(option.durationMin);
          expect(option.fareAlert).toBe(option.fareLevel !== "normal");

          // Badges never leak into tags.
          expect(option.tags.length).toBeLessThanOrEqual(3);
          expect(new Set(option.tags).size).toBe(option.tags.length);
          for (const tag of option.tags) {
            expect(ALLOWED_TAGS.has(tag), `${sample.id}:${option.id}:${tag}`).toBe(true);
            expect(tag).not.toMatch(/high|macet|fare|best overall/i);
          }
          expect(option.tags).not.toContain("Best overall");
        }
      }
    }
  });

  it("feeds the peak badges at PM peak and shows none off-peak", () => {
    const pairs: Array<[string, string]> = [
      ["bekasi-barat", "sudirman"],
      ["monas", "scbd"],
      ["ui-depok", "kuningan"],
      ["tangerang-station", "sudirman"],
      ["bogor-station", "monas"],
    ];

    for (const [originId, destinationId] of pairs) {
      const peak = search({ originId, destinationId, departureTime: WED_PM_PEAK });
      expect(peak.metrics.period).toBe("pm-peak");
      const highMacet = peak.options.filter((option) => option.macetStatus === "high");
      const fareAlerts = peak.options.filter((option) => option.fareAlert);
      expect(highMacet.length, `${originId}>${destinationId}`).toBeGreaterThan(0);
      expect(fareAlerts.length, `${originId}>${destinationId}`).toBeGreaterThan(0);
      for (const option of highMacet) {
        expect(option.macetReason.trim().length).toBeGreaterThan(3);
      }
      for (const option of fareAlerts) {
        expect(["elevated", "high"]).toContain(option.fareLevel);
        expect(option.fareReason.trim().length).toBeGreaterThan(3);
      }

      const offpeak = search({ originId, destinationId, departureTime: WED_OFFPEAK });
      expect(offpeak.metrics.period).toBe("off-peak");
      expect(offpeak.options.some((option) => option.macetStatus === "high")).toBe(false);
      expect(offpeak.options.some((option) => option.fareAlert)).toBe(false);
      expect(offpeak.options.every((option) => option.fareLevel === "normal")).toBe(true);
      // Handoffs exist in both periods; only the alert badges differ.
      expect(offpeak.options.filter((option) => option.handoff).length).toBe(
        peak.options.filter((option) => option.handoff).length,
      );
    }
  });

  it("sanity-checks location fixtures used by the sweep", () => {
    expect(COMMUTER_LOCATIONS.length).toBeGreaterThanOrEqual(40);
    expect(search({ originId: "bekasi-barat", destinationId: "sudirman" }).options).toHaveLength(
      LONG_TRIP_OPTIONS,
    );
  });
});
