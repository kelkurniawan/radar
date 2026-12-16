import { expect, test, type Page } from "@playwright/test";
import type { RouteOption, RouteSearchResponse } from "@/types/commute";

const SEARCH_URL = "**/api/routes/search";
const PEAK_ISO = "2026-12-16T17:30:00+07:00"; // Wednesday, 17:30 WIB
const OFFPEAK_ISO = "2026-12-16T11:30:00+07:00"; // Wednesday, 11:30 WIB

function isSearchPost(response: {
  url: () => string;
  request: () => { method: () => string };
}): boolean {
  return response.url().includes("/api/routes/search") && response.request().method() === "POST";
}

/** Rewrites the outgoing departureTime so peak/off-peak behaviour is deterministic. */
async function pinDepartureTime(page: Page, iso: string): Promise<void> {
  await page.route(SEARCH_URL, async (route) => {
    const request = route.request();
    if (request.method() !== "POST") {
      await route.continue();
      return;
    }
    let body: Record<string, unknown> = {};
    try {
      const parsed: unknown = JSON.parse(request.postData() ?? "{}");
      if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
        body = parsed as Record<string, unknown>;
      }
    } catch {
      body = {};
    }
    await route.continue({ postData: JSON.stringify({ ...body, departureTime: iso }) });
  });
}

function rupiah(value: number): string {
  const rounded = Math.round(value / 500) * 500;
  return `Rp ${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 }).format(rounded)}`;
}

function cardById(page: Page, id: string) {
  return page.locator(`[data-testid="route-card"][data-route-id="${id}"]`);
}

function resultsHeader(page: Page) {
  return page.locator('section[aria-label="Daftar rute"] header');
}

const PHONE_USER_AGENT =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";

const VIEWPORTS = [
  { name: "desktop", width: 1280, height: 900, phone: false },
  { name: "mobile", width: 360, height: 780, phone: true },
] as const;

for (const viewport of VIEWPORTS) {
  test.describe(`Pass 2 — alerts and app handoff (${viewport.name})`, () => {
    test.use(
      viewport.phone
        ? {
            viewport: { width: viewport.width, height: viewport.height },
            userAgent: PHONE_USER_AGENT,
            hasTouch: true,
          }
        : { viewport: { width: viewport.width, height: viewport.height } },
    );

    test("peak search shows high-macet and high-fare badges with reasons; off-peak shows none", async ({
      page,
    }) => {
      await pinDepartureTime(page, PEAK_ISO);
      await page.goto("/routes");
      await expect(page.getByTestId("route-card").first()).toBeVisible();

      // Peak: pin 17:30 WIB Wednesday via the intercept and re-run the default sample search.
      const peakResponse = page.waitForResponse(isSearchPost);
      await page.getByTestId("sample-bekasi-sudirman").click();
      const peak = await peakResponse;
      expect(peak.status()).toBe(200);
      const peakPayload = (await peak.json()) as RouteSearchResponse;
      expect(peakPayload.metrics.period).toBe("pm-peak");
      expect(peakPayload.metrics.departureLabel).toBe("17:30 WIB");

      const highMacet = peakPayload.options.filter((option) => option.macetStatus === "high");
      const highFare = peakPayload.options.filter((option) => option.fareAlert);
      expect(highMacet.length).toBeGreaterThan(0);
      expect(highFare.length).toBeGreaterThan(0);
      for (const option of highFare) {
        expect(["elevated", "high"]).toContain(option.fareLevel);
      }

      await expect(resultsHeader(page)).toContainText("17:30 WIB");

      // Exactly one badge per flagged option, visible without expanding any card.
      const macetBadges = page.getByTestId("high-macet-badge");
      const fareBadges = page.getByTestId("high-fare-badge");
      await expect(macetBadges).toHaveCount(highMacet.length);
      await expect(fareBadges).toHaveCount(highFare.length);
      await expect(macetBadges.first()).toBeVisible();
      await expect(macetBadges.first()).toContainText("High macet");
      await expect(fareBadges.first()).toBeVisible();
      await expect(fareBadges.first()).toContainText("High fare");

      for (const option of highMacet) {
        const card = cardById(page, option.id);
        await expect(card.getByTestId("high-macet-badge")).toBeVisible();
        await expect(card.getByTestId("high-macet-badge")).toContainText("High macet");
        const reason = card.getByTestId("macet-reason");
        await expect(reason).toBeVisible();
        await expect(reason).toHaveText(option.macetReason);
      }

      for (const option of highFare) {
        const card = cardById(page, option.id);
        const badge = card.getByTestId("high-fare-badge");
        await expect(badge).toBeVisible();
        await expect(badge).toContainText("High fare");
        await expect(badge).toHaveAttribute("data-level", option.fareLevel);
        const reason = card.getByTestId("fare-reason");
        await expect(reason).toBeVisible();
        await expect(reason).toHaveText(option.fareReason);
      }

      // Sanity: GoCar is a ride-hailing card whose alerts sit on the card, not in tags.
      const goCar = cardById(page, "gocar");
      await expect(goCar.getByTestId("high-macet-badge")).toBeVisible();
      await expect(goCar.getByTestId("high-fare-badge")).toBeVisible();

      // Off-peak: rewrite the departure time and search again through the departure chip.
      await page.unroute(SEARCH_URL);
      await pinDepartureTime(page, OFFPEAK_ISO);
      const offpeakResponse = page.waitForResponse(isSearchPost);
      await page.getByTestId("departure-1730").click();
      const offpeak = await offpeakResponse;
      expect(offpeak.status()).toBe(200);
      const offpeakPayload = (await offpeak.json()) as RouteSearchResponse;
      expect(offpeakPayload.metrics.period).toBe("off-peak");
      expect(offpeakPayload.metrics.departureLabel).toBe("11:30 WIB");
      expect(offpeakPayload.options.some((option) => option.macetStatus === "high")).toBe(false);
      expect(offpeakPayload.options.some((option) => option.fareAlert)).toBe(false);

      // Waiting for the header's departure label proves the new results have rendered.
      await expect(resultsHeader(page)).toContainText("11:30 WIB");
      await expect(page.getByTestId("results-loading")).toHaveCount(0);
      await expect(page.getByTestId("route-card")).toHaveCount(offpeakPayload.options.length);
      await expect(page.getByTestId("high-macet-badge")).toHaveCount(0);
      await expect(page.getByTestId("high-fare-badge")).toHaveCount(0);
      await expect(page.getByTestId("macet-reason")).toHaveCount(0);
      await expect(page.getByTestId("fare-reason")).toHaveCount(0);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);
    });

    test("GoCar handoff exposes the Gojek link, trip context, fare, and a copy fallback; transit has none", async ({
      page,
      context,
    }) => {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await page.goto("/routes");
      await expect(page.getByTestId("route-card").first()).toBeVisible();

      const goCar = cardById(page, "gocar");
      await expect(goCar).toBeVisible();

      // The handoff panel only renders on the selected card.
      await expect(goCar.getByTestId("handoff-panel")).toHaveCount(0);

      // Select GoCar through its selection button.
      await goCar.locator("button[aria-pressed]").click();
      await expect(goCar).toHaveAttribute("data-selected", "true");

      const panel = goCar.getByTestId("handoff-panel");
      await expect(panel).toBeVisible();
      await expect(panel).toHaveAttribute("data-provider", "gojek");
      await expect(panel).toHaveAttribute("data-scope", "direct");
      await expect(panel).toHaveAttribute("data-device", viewport.phone ? "android" : "desktop");

      // Interactive handoff controls must live outside the selection button.
      await expect(goCar.locator('button[aria-pressed] [data-testid="handoff-link"]')).toHaveCount(0);
      await expect(goCar.locator('button[aria-pressed] [data-testid="handoff-copy"]')).toHaveCount(0);
      await expect(goCar.locator('button[aria-pressed] [data-testid="handoff-panel"]')).toHaveCount(0);

      // A phone opens the app; a desktop opens the official site. The other target stays visible.
      const link = panel.getByTestId("handoff-link");
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute("data-kind", viewport.phone ? "app" : "web");
      await expect(link).toContainText(/GoCar/i);
      await expect(link).toContainText(/Gojek/i);
      await expect(link).toContainText(viewport.phone ? /Buka aplikasi/i : /Buka situs/i);
      await expect(link).toHaveAttribute("target", "_blank");
      const rel = (await link.getAttribute("rel")) ?? "";
      expect(rel).toContain("noopener");
      expect(rel).toContain("noreferrer");

      const appLink = viewport.phone ? link : panel.getByTestId("handoff-web-link");
      const siteLink = viewport.phone ? panel.getByTestId("handoff-web-link") : link;
      await expect(appLink).toBeVisible();
      await expect(appLink).toHaveAttribute("data-kind", "app");
      await expect(siteLink).toBeVisible();
      await expect(siteLink).toHaveAttribute("data-kind", "web");

      const href = (await appLink.getAttribute("href")) ?? "";
      expect(href.startsWith("gojek://")).toBe(true);
      expect(href).not.toMatch(/\s/);
      expect(href).toContain("Bekasi%20Barat");
      expect(href).toContain("Sudirman");

      const url = new URL(href);
      expect(url.protocol).toBe("gojek:");
      expect(url.searchParams.get("service")).toBe("GoCar");
      expect(url.searchParams.get("scope")).toBe("direct");
      expect(url.searchParams.get("pickup")).toBe("Bekasi Barat");
      expect(url.searchParams.get("dropoff")).toBe("Sudirman");
      for (const key of ["pickupLat", "pickupLng", "dropoffLat", "dropoffLng"]) {
        expect(url.searchParams.get(key), key).toMatch(/^-?\d+(\.\d+)?$/);
      }
      expect(url.searchParams.get("departure")).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
      expect(url.searchParams.get("source")).toBe("rutekita");
      const fareEstimate = Number(url.searchParams.get("fareEstimate"));
      expect(Number.isFinite(fareEstimate)).toBe(true);
      expect(fareEstimate).toBeGreaterThan(0);

      const fareText = rupiah(fareEstimate);
      await expect(panel).toContainText("Bekasi Barat");
      await expect(panel).toContainText("Sudirman");
      await expect(panel).toContainText(fareText);
      await expect(panel).toContainText(/Berangkat \d{2}:\d{2} WIB/);
      await expect(panel).toContainText(/tidak memesan otomatis/i);

      await expect(siteLink).toHaveAttribute("href", "https://www.gojek.com/en-id/");
      await expect(siteLink).toHaveAttribute("target", "_blank");
      expect((await siteLink.getAttribute("rel")) ?? "").toContain("noopener");

      // Copying must not toggle the card or navigate.
      const beforeUrl = page.url();
      await panel.getByTestId("handoff-copy").click();
      const copyStatus = panel.getByTestId("handoff-copy-status");
      await expect(copyStatus).toBeVisible();
      await expect(copyStatus).toContainText(/tersalin/i);

      await expect(goCar).toHaveAttribute("data-selected", "true");
      expect(page.url()).toBe(beforeUrl);

      await page.bringToFront();
      const clipboardText = await page.evaluate(() => navigator.clipboard.readText());
      expect(clipboardText).toContain("Bekasi Barat");
      expect(clipboardText).toContain("Sudirman");
      expect(clipboardText).toContain(fareText);
      expect(clipboardText).toContain("GoCar");
      expect(clipboardText).toContain("Gojek");
      expect(clipboardText.toLowerCase()).toContain("bukan tarif resmi");

      // Selecting another card hides the handoff panel again.
      const krl = cardById(page, "krl");
      await expect(krl).toBeVisible();
      await krl.locator("button[aria-pressed]").click();
      await expect(krl).toHaveAttribute("data-selected", "true");
      await expect(goCar).toHaveAttribute("data-selected", "false");
      await expect(goCar.getByTestId("handoff-panel")).toHaveCount(0);

      // Pure transit cards never render a handoff panel.
      await expect(krl.getByTestId("handoff-panel")).toHaveCount(0);
      await expect(krl.getByTestId("handoff-link")).toHaveCount(0);
      await expect(krl.getByTestId("handoff-copy")).toHaveCount(0);

      const transJakarta = cardById(page, "transjakarta");
      await expect(transJakarta).toBeVisible();
      await transJakarta.locator("button[aria-pressed]").click();
      await expect(transJakarta).toHaveAttribute("data-selected", "true");
      await expect(transJakarta.getByTestId("handoff-panel")).toHaveCount(0);
      await expect(
        page.locator('[data-testid="route-card"][data-selected="true"] [data-testid="handoff-panel"]'),
      ).toHaveCount(0);

      // Re-select GoCar (expanded, with handoff panel) and confirm the layout still fits.
      await goCar.locator("button[aria-pressed]").click();
      await expect(goCar).toHaveAttribute("data-selected", "true");
      await expect(goCar.getByTestId("handoff-panel")).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);
    });

    test("combined KRL + GoRide hands off only the last-mile GoRide leg from the station", async ({
      page,
    }) => {
      await page.goto("/routes");
      await expect(page.getByTestId("route-card").first()).toBeVisible();

      const sampleResponse = page.waitForResponse(isSearchPost);
      await page.getByTestId("sample-bekasi-sudirman").click();
      const sample = await sampleResponse;
      expect(sample.status()).toBe(200);
      const payload = (await sample.json()) as RouteSearchResponse;

      const combined = payload.options.find((option) => option.id === "krl-goride") as
        | RouteOption
        | undefined;
      expect(combined).toBeTruthy();
      if (!combined) return;
      const legs = combined.legs;
      const lastLeg = legs[legs.length - 1];
      expect(lastLeg.provider).toBe("Gojek");
      expect(lastLeg.fareIdr).toBeLessThan(combined.estimatedFareIdr);

      const card = cardById(page, "krl-goride");
      await expect(card).toBeVisible();
      await card.locator("button[aria-pressed]").click();
      await expect(card).toHaveAttribute("data-selected", "true");

      const panel = card.getByTestId("handoff-panel");
      await expect(panel).toBeVisible();
      await expect(panel).toHaveAttribute("data-provider", "gojek");
      await expect(panel).toHaveAttribute("data-scope", "last-mile");
      await expect(panel).toHaveAttribute("data-device", viewport.phone ? "android" : "desktop");

      const link = panel.getByTestId("handoff-link");
      await expect(link).toBeVisible();
      await expect(link).toContainText(/GoRide/);
      await expect(link).toContainText(/Gojek/);
      await expect(panel).toContainText(/last mile/i);
      await expect(panel).toContainText("Lanjutkan GoRide dari stasiun ke tujuan.");

      // From/to shown on the panel are the GoRide leg's station and destination.
      await expect(panel).toContainText(lastLeg.from);
      await expect(panel).toContainText(lastLeg.to);
      expect(lastLeg.from).not.toBe(payload.origin.name);

      const appLink = viewport.phone ? link : panel.getByTestId("handoff-web-link");
      await expect(appLink).toHaveAttribute("data-kind", "app");
      const href = (await appLink.getAttribute("href")) ?? "";
      expect(href.startsWith("gojek://")).toBe(true);
      expect(href).not.toMatch(/\s/);
      expect(href).toContain(encodeURIComponent(lastLeg.from));

      const url = new URL(href);
      expect(url.protocol).toBe("gojek:");
      expect(url.searchParams.get("service")).toBe("GoRide");
      expect(url.searchParams.get("scope")).toBe("last-mile");
      expect(url.searchParams.get("pickup")).toBe(lastLeg.from);
      expect(url.searchParams.get("dropoff")).toBe(lastLeg.to);
      expect(url.searchParams.get("pickup")).not.toBe(payload.origin.name);
      expect(url.searchParams.get("dropoff")).toBe(payload.destination.name);
      expect(url.searchParams.get("fareEstimate")).toBe(String(lastLeg.fareIdr));
      expect(url.searchParams.get("source")).toBe("rutekita");

      // The panel quotes the GoRide leg fare, never the whole combined trip fare.
      const legFareText = rupiah(lastLeg.fareIdr);
      const tripFareText = rupiah(combined.estimatedFareIdr);
      expect(legFareText).not.toBe(tripFareText);
      await expect(panel).toContainText(legFareText);
      await expect(panel).not.toContainText(tripFareText);
      await expect(panel).toContainText(/Berangkat \d{2}:\d{2} WIB/);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);
    });

    test("taxi options link to a verified app listing or site and never invent an app scheme", async ({
      page,
    }) => {
      await page.goto("/routes");
      await expect(page.getByTestId("route-card").first()).toBeVisible();

      // Blue Bird has no documented app scheme, so the app link is the verified store listing.
      const blueBird = cardById(page, "bluebird");
      await expect(blueBird).toBeVisible();
      await blueBird.locator("button[aria-pressed]").click();
      await expect(blueBird).toHaveAttribute("data-selected", "true");

      const panel = blueBird.getByTestId("handoff-panel");
      await expect(panel).toBeVisible();
      await expect(panel).toHaveAttribute("data-provider", "bluebird");
      await expect(panel).toHaveAttribute("data-scope", "direct");

      const primary = panel.getByTestId("handoff-link");
      const secondary = panel.getByTestId("handoff-web-link");
      const storeLink = viewport.phone ? primary : secondary;
      const siteLink = viewport.phone ? secondary : primary;
      await expect(storeLink).toHaveAttribute("data-kind", "store");
      await expect(storeLink).toHaveAttribute(
        "href",
        "https://play.google.com/store/apps/details?id=com.seatech.bluebird",
      );
      await expect(siteLink).toHaveAttribute("data-kind", "web");
      await expect(siteLink).toHaveAttribute(
        "href",
        "https://www.bluebirdgroup.com/product/taxi-service",
      );
      await expect(panel).toContainText(/tidak memesan otomatis/i);
      for (const anchor of [primary, secondary]) {
        expect((await anchor.getAttribute("href")) ?? "").not.toContain("bluebird://");
      }

      // Express Taxi has no verified app link at all: the site stays the only target and the
      // panel says so instead of faking an app button.
      const express = cardById(page, "express-taxi");
      await expect(express).toBeVisible();
      await express.locator("button[aria-pressed]").click();
      const expressPanel = express.getByTestId("handoff-panel");
      await expect(expressPanel).toBeVisible();
      await expect(expressPanel).toHaveAttribute("data-provider", "express");
      await expect(expressPanel.getByTestId("handoff-link")).toHaveAttribute("data-kind", "web");
      await expect(expressPanel.getByTestId("handoff-link")).toHaveAttribute(
        "href",
        "https://expressgroup.co.id",
      );
      await expect(expressPanel.getByTestId("handoff-web-link")).toHaveCount(0);
      await expect(expressPanel).toContainText("1500122");
      await expect(expressPanel).toContainText(/tidak menautkan aplikasi/i);

      // GrabTaxi reuses the Grab app scheme.
      const grabTaxi = cardById(page, "grabtaxi");
      await expect(grabTaxi).toBeVisible();
      await grabTaxi.locator("button[aria-pressed]").click();
      const grabPanel = grabTaxi.getByTestId("handoff-panel");
      await expect(grabPanel).toHaveAttribute("data-provider", "grab");
      const grabAppLink = viewport.phone
        ? grabPanel.getByTestId("handoff-link")
        : grabPanel.getByTestId("handoff-web-link");
      await expect(grabAppLink).toHaveAttribute("data-kind", "app");
      const grabHref = (await grabAppLink.getAttribute("href")) ?? "";
      expect(grabHref.startsWith("grab://")).toBe(true);
      expect(new URL(grabHref).searchParams.get("service")).toBe("GrabTaxi");
    });
  });
}
