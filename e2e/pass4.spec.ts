import { expect, test, type Page } from "@playwright/test";

async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

const MINIMAL_STYLE = JSON.stringify({
  version: 8,
  sources: {},
  layers: [{ id: "bg", type: "background", paint: { "background-color": "#F4EFE4" } }],
});

async function mockMapStyle(page: Page): Promise<void> {
  await page.route("**/map/soft-style.json", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: MINIMAL_STYLE }),
  );
}

async function expectMapReady(page: Page): Promise<void> {
  const map = page.getByTestId("monitor-maplibre-map");
  await expect(map).toBeVisible();
  await expect(map).toHaveAttribute("data-status", "ready", { timeout: 15000 });
  await expect(page.getByTestId("monitor-map-3d-toggle")).toBeEnabled();
}

test.describe("Pass 4 — live monitor (soft map landing)", () => {
  test("home is the live map: gate, signup next=/, report lifecycle, marker selection, viewer privacy, resolve", async ({
    browser,
  }) => {
    const stamp = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
    const reporterName = `Sari ${stamp}`;
    const reporterEmail = `pass4-reporter-${stamp}@example.com`;
    const password = "rahasia-pass4";
    const floodDescription = `Genangan air setinggi roda di bawah flyover PASS4 ${stamp}`;
    const macetDescription = `Lalu lintas padat merayap arah Monas PASS4 ${stamp}`;

    const ownerContext = await browser.newContext();
    const viewerContext = await browser.newContext();
    const ownerPage = await ownerContext.newPage();
    const viewerPage = await viewerContext.newPage();
    await mockMapStyle(ownerPage);
    await mockMapStyle(viewerPage);

    try {
      // 1. Signed-out "/" shows the live monitor, soft map, layer bar, vehicles, gate, and honest source states.
      await ownerPage.goto("/");
      await expect(ownerPage.getByTestId("live-monitor")).toBeVisible();
      await expect(ownerPage.getByTestId("monitor-map-panel")).toBeVisible();
      await expectMapReady(ownerPage);
      await expect(ownerPage.getByTestId("monitor-schematic-map")).toHaveCount(0);
      await expect(ownerPage.getByTestId("monitor-map-3d-toggle")).toHaveAttribute("aria-pressed", "false");
      await expect(ownerPage.getByTestId("monitor-map-3d-toggle")).toContainText("Tampilan 2D");
      await expect(ownerPage.getByTestId("soft-layer-bar")).toBeVisible();
      for (const id of [
        "soft-layer-traffic",
        "soft-layer-bus",
        "soft-layer-rail",
        "soft-layer-vehicles",
      ]) {
        await expect(ownerPage.getByTestId(id)).toHaveAttribute("aria-pressed", "true");
      }
      await expect(ownerPage.getByTestId("soft-vehicle-rail")).toBeVisible();
      await expect(ownerPage.getByTestId("monitor-source-schedule")).toContainText("GTFS");
      expect(await ownerPage.getByTestId("softmap-vehicle").count()).toBeGreaterThanOrEqual(1);
      expect(await ownerPage.getByTestId("soft-vehicle-card").count()).toBeGreaterThanOrEqual(1);
      await expect(ownerPage.getByTestId("monitor-report-gate")).toBeVisible();
      await expect(ownerPage.getByTestId("monitor-report-form")).toHaveCount(0);
      await expect(ownerPage.getByTestId("monitor-signin-link")).toBeVisible();
      await expect(ownerPage.getByTestId("monitor-signup-link")).toBeVisible();
      await expect(ownerPage.getByTestId("monitor-source-waze-feed")).toHaveAttribute(
        "data-status",
        "not-configured",
      );
      await expect(ownerPage.getByTestId("monitor-source-waze-feed")).toContainText("Belum dikonfigurasi");

      // 2. Gate -> signup preserves next=/ and lands back on the live map signed in.
      await ownerPage.getByTestId("monitor-signup-link").click();
      await expect(ownerPage).toHaveURL(/\/signup\?next=(%2F|\/)$/);
      await ownerPage.getByTestId("signup-name").fill(reporterName);
      await ownerPage.getByTestId("signup-email").fill(reporterEmail);
      await ownerPage.getByTestId("signup-password").fill(password);
      await ownerPage.getByTestId("signup-home-area").fill("Jakarta Selatan");
      await ownerPage.getByTestId("signup-submit").click();
      await expect(ownerPage).toHaveURL(/\/$/);
      await expectMapReady(ownerPage);
      await expect(ownerPage.getByTestId("header-user-name")).toContainText(reporterName);
      await expect(ownerPage.getByTestId("monitor-report-gate")).toHaveCount(0);
      await expect(ownerPage.getByTestId("monitor-report-form")).toBeVisible();

      // 3. Server validation error is surfaced clearly (missing location).
      await ownerPage.getByTestId("monitor-type").selectOption("banjir");
      await ownerPage.getByTestId("monitor-severity").selectOption("high");
      await ownerPage.getByTestId("monitor-description").fill(floodDescription);
      await ownerPage.getByTestId("monitor-submit").click();
      await expect(ownerPage.getByTestId("monitor-form-error")).toBeVisible();
      await expect(ownerPage.getByTestId("monitor-form-error")).toContainText(/lokasi/i);

      // 4. Create a valid report; it appears in the list, as a soft sign on the map, and can be selected.
      await ownerPage.getByTestId("monitor-location").selectOption("sudirman");
      await ownerPage.getByTestId("monitor-landmark").fill("Dekat flyover");
      await ownerPage.getByTestId("monitor-submit").click();
      await expect(ownerPage.getByTestId("monitor-form-success")).toBeVisible();

      const floodCard = ownerPage
        .getByTestId("monitor-alert-card")
        .filter({ hasText: floodDescription });
      await expect(floodCard).toBeVisible();
      await expect(floodCard).toContainText(reporterName);
      await expect(floodCard).toContainText("Banjir");
      await expect(floodCard).toContainText("Tinggi");
      await expect(floodCard).toContainText("Patokan: Dekat flyover");
      const floodId = await floodCard.getAttribute("data-id");
      expect(floodId).toBeTruthy();
      await expect(ownerPage.locator(`[data-testid="monitor-marker"][data-id="${floodId}"]`)).toHaveCount(1);
      await expect(floodCard.getByTestId("monitor-resolve")).toBeVisible();

      await ownerPage.locator(`[data-testid="monitor-marker"][data-id="${floodId}"]`).click();
      await expect(ownerPage.getByTestId("monitor-selected-detail")).toBeVisible();
      await expect(ownerPage.getByTestId("monitor-selected-detail")).toContainText("Sudirman");
      await expect(ownerPage.getByTestId("monitor-selected-detail")).toContainText(floodDescription);

      // 5. Create a second report (different type) to verify multi-report handling.
      await ownerPage.getByTestId("monitor-type").selectOption("macet");
      await ownerPage.getByTestId("monitor-severity").selectOption("medium");
      await ownerPage.getByTestId("monitor-location").selectOption("monas");
      await ownerPage.getByTestId("monitor-description").fill(macetDescription);
      await ownerPage.getByTestId("monitor-submit").click();
      await expect(ownerPage.getByTestId("monitor-form-success")).toBeVisible();
      const macetCard = ownerPage
        .getByTestId("monitor-alert-card")
        .filter({ hasText: macetDescription });
      await expect(macetCard).toBeVisible();
      const macetId = await macetCard.getAttribute("data-id");
      expect(macetId).toBeTruthy();

      // 6. Another viewer sees the report (name only) but cannot resolve it.
      await viewerPage.goto("/");
      await expectMapReady(viewerPage);
      const viewerFloodCard = viewerPage
        .getByTestId("monitor-alert-card")
        .filter({ hasText: floodDescription });
      await expect(viewerFloodCard).toBeVisible();
      await expect(viewerFloodCard).toContainText(reporterName);
      await expect(viewerFloodCard).not.toContainText(reporterEmail);
      await expect(viewerFloodCard.getByTestId("monitor-resolve")).toHaveCount(0);
      await expect(
        viewerPage.locator(`[data-testid="monitor-marker"][data-id="${floodId}"]`),
      ).toHaveCount(1);

      // 7. Owner resolves the first report; it leaves the active list and map.
      await ownerPage
        .getByTestId("monitor-alert-card")
        .filter({ hasText: floodDescription })
        .getByTestId("monitor-resolve")
        .click();
      await expect(ownerPage.getByText(/ditandai selesai/i).first()).toBeVisible();
      await expect(
        ownerPage.getByTestId("monitor-alert-card").filter({ hasText: floodDescription }),
      ).toHaveCount(0);
      await expect(ownerPage.locator(`[data-testid="monitor-marker"][data-id="${floodId}"]`)).toHaveCount(0);

      await ownerPage.reload();
      await expectMapReady(ownerPage);
      await expect(
        ownerPage.getByTestId("monitor-alert-card").filter({ hasText: floodDescription }),
      ).toHaveCount(0);
      await expect(
        ownerPage.getByTestId("monitor-alert-card").filter({ hasText: macetDescription }),
      ).toBeVisible();

      // Clean up the second report as well.
      await ownerPage
        .getByTestId("monitor-alert-card")
        .filter({ hasText: macetDescription })
        .getByTestId("monitor-resolve")
        .click();
      await expect(
        ownerPage.getByTestId("monitor-alert-card").filter({ hasText: macetDescription }),
      ).toHaveCount(0);

      // 8. Signed-in monitor stays overflow-free at 360px and 390px with bottom navigation.
      await ownerPage.setViewportSize({ width: 360, height: 740 });
      await expect(ownerPage.getByTestId("monitor-report-form")).toBeVisible();
      await expect(ownerPage.getByTestId("primary-nav")).toBeVisible();
      expect(await horizontalOverflow(ownerPage)).toBeLessThanOrEqual(1);
      await ownerPage.setViewportSize({ width: 390, height: 844 });
      expect(await horizontalOverflow(ownerPage)).toBeLessThanOrEqual(1);
    } finally {
      await ownerContext.close();
      await viewerContext.close();
    }
  });

  test("automatic feed alerts, filters, soft layers, moving vehicles, progress detail, external Waze link, 3D toggle", async ({
    page,
  }) => {
    const generatedAt = new Date().toISOString();
    const snapshot = {
      reports: [],
      autoAlerts: [
        {
          id: "waze-alert-test-accident",
          source: "waze-feed",
          type: "kecelakaan",
          severity: "high",
          lat: -6.2088,
          lng: 106.8229,
          city: "Jakarta Pusat",
          street: "Jl. MH Thamrin",
          description: "Waze melaporkan kecelakaan di Jl. MH Thamrin, Jakarta Pusat.",
          sourceLabel: "Waze",
          occurredAt: generatedAt,
        },
        {
          id: "waze-jam-test-1",
          source: "waze-feed",
          type: "macet",
          severity: "medium",
          lat: -6.23,
          lng: 106.81,
          city: "Jakarta Selatan",
          street: "Jl. Sudirman",
          description: "Waze mendeteksi kemacetan di Jl. Sudirman, Jakarta Selatan.",
          sourceLabel: "Waze",
          occurredAt: generatedAt,
        },
      ],
      sources: {
        googleTrafficLayer: false,
        wazeEmbed: true,
        wazeFeed: {
          status: "active",
          configured: true,
          lastFetchedAt: generatedAt,
          count: 2,
          message: "Feed Waze aktif — 2 peringatan dalam area Jabodetabek.",
        },
        tomtom: {
          status: "not-configured",
          configured: false,
          lastFetchedAt: null,
          count: 0,
          message: "Feed lalu lintas TomTom belum dikonfigurasi.",
        },
      },
      generatedAt,
      refreshAfterSeconds: 30,
      disclaimer: "Peringatan otomatis berasal dari sumber pihak ketiga dan dapat terlambat.",
    };

    await mockMapStyle(page);
    await page.route("**/api/monitor", async (route) => {
      if (route.request().method() === "GET") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ snapshot }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/");
    await expectMapReady(page);
    await page.getByTestId("monitor-refresh").click();

    // 1. Feed status becomes active and both automatic alerts render as cards and soft signs.
    await expect(page.getByTestId("monitor-source-waze-feed")).toHaveAttribute("data-status", "active");
    await expect(page.getByTestId("monitor-source-waze-feed")).toContainText("Aktif");
    await expect(page.getByTestId("monitor-source-waze-feed")).toContainText("2 peringatan");
    await expect(page.getByTestId("monitor-alert-card")).toHaveCount(2);
    await expect(page.getByTestId("monitor-marker")).toHaveCount(2);
    await expect(page.getByTestId("monitor-alert-card").first()).toContainText("Waze · Otomatis");

    // 2. Marker click surfaces the selected alert detail.
    await page.locator('[data-testid="monitor-marker"][data-id="waze-alert-test-accident"]').click();
    await expect(page.getByTestId("monitor-selected-detail")).toBeVisible();
    await expect(page.getByTestId("monitor-selected-detail")).toContainText("Kecelakaan");
    await expect(page.getByTestId("monitor-selected-detail")).toContainText("Jl. MH Thamrin");
    await expect(page.getByTestId("monitor-selected-detail")).toContainText("Keparahan tinggi");

    // 3. Type filter narrows cards and map markers.
    await page.getByTestId("monitor-filter-type").selectOption("kecelakaan");
    await expect(page.getByTestId("monitor-alert-card")).toHaveCount(1);
    await expect(page.getByTestId("monitor-marker")).toHaveCount(1);
    await expect(page.getByTestId("monitor-alert-card")).toContainText("Jl. MH Thamrin");
    await page.getByTestId("monitor-filter-type").selectOption("all");
    await expect(page.getByTestId("monitor-alert-card")).toHaveCount(2);

    // 4. Source filter can isolate automatic alerts or yield an empty state.
    await page.getByTestId("monitor-filter-source").selectOption("manual");
    await expect(page.getByTestId("monitor-empty")).toBeVisible();
    await expect(page.getByTestId("monitor-alert-card")).toHaveCount(0);
    await page.getByTestId("monitor-filter-source").selectOption("waze-feed");
    await expect(page.getByTestId("monitor-alert-card")).toHaveCount(2);

    // 5. Soft map layers: schedule-based public-transport vehicles, progress detail, layer toggles.
    const railCard = page.locator('[data-testid="soft-vehicle-card"][data-line-id="mrt-jakarta"]').first();
    await expect(railCard).toBeVisible();
    const firstLabel = await railCard.getAttribute("aria-label");
    expect(firstLabel).toContain("MRT");
    expect(firstLabel).toContain("Menurut jadwal");
    const vehicleId = await railCard.getAttribute("data-id");
    expect(vehicleId).toBeTruthy();

    await railCard.click();
    const vehicleDetail = page.getByTestId("soft-vehicle-detail");
    await expect(vehicleDetail).toBeVisible();
    await expect(vehicleDetail).toContainText("MRT Jakarta");
    await expect(vehicleDetail).toContainText("Menurut jadwal");
    await expect(vehicleDetail).toContainText("bukan GPS resmi");
    await expect(page.getByTestId("soft-vehicle-detail-progress")).toBeVisible();
    await page.getByTestId("soft-vehicle-detail-close").click();
    await expect(vehicleDetail).toHaveCount(0);

    // Marker click selects a vehicle with the same detail overlay.
    await page.locator(`[data-testid="softmap-vehicle"][data-id="${vehicleId}"]`).dispatchEvent("click");
    await expect(vehicleDetail).toBeVisible();
    await expect(vehicleDetail).toContainText("MRT Jakarta");
    await page.getByTestId("soft-vehicle-detail-close").click();

    // Toggling layers hides the matching vehicle markers and restores them.
    const allVehicleMarkers = await page.getByTestId("softmap-vehicle").count();
    expect(allVehicleMarkers).toBeGreaterThanOrEqual(1);
    await page.getByTestId("soft-layer-vehicles").click();
    await expect(page.getByTestId("soft-layer-vehicles")).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("softmap-vehicle")).toHaveCount(0);
    await expect(page.getByTestId("soft-vehicle-rail-empty")).toBeVisible();
    await page.getByTestId("soft-layer-vehicles").click();
    await expect(page.getByTestId("soft-layer-vehicles")).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-testid="softmap-vehicle"]').first()).toBeVisible();

    await page.locator('[data-testid="softmap-vehicle"][data-group="bus"]').first().waitFor({ state: "visible" });
    await page.getByTestId("soft-layer-bus").click();
    await expect(page.getByTestId("soft-layer-bus")).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator('[data-testid="softmap-vehicle"][data-group="bus"]')).toHaveCount(0);
    await page.getByTestId("soft-layer-bus").click();
    await expect(page.locator('[data-testid="softmap-vehicle"][data-group="bus"]').first()).toBeVisible();

    // 6. Waze is an external link only: no second map, no iframe.
    await expect(page.getByTestId("monitor-waze-iframe")).toHaveCount(0);
    await expect(page.getByTestId("monitor-tab-waze")).toHaveCount(0);
    const wazeLink = page.getByTestId("monitor-waze-link");
    await expect(wazeLink).toBeVisible();
    await expect(wazeLink).toHaveAttribute("target", "_blank");
    await expect(wazeLink).toHaveAttribute("rel", "noopener noreferrer");
    await expect(wazeLink).toHaveAttribute("href", /^https:\/\/www\.waze\.com\/(ul\?ll=|live-map)/);
    await expectMapReady(page);
    await expect(page.getByTestId("monitor-marker")).toHaveCount(2);

    // 7. 3D view toggles between flat (default) and tilted states.
    const toggle3d = page.getByTestId("monitor-map-3d-toggle");
    await expect(toggle3d).toHaveAttribute("aria-pressed", "false");
    await expect(toggle3d).toContainText("Tampilan 2D");
    await toggle3d.click();
    await expect(toggle3d).toHaveAttribute("aria-pressed", "true");
    await expect(toggle3d).toContainText("Tampilan 3D aktif");
    await toggle3d.click();
    await expect(toggle3d).toHaveAttribute("aria-pressed", "false");
    await expect(toggle3d).toContainText("Tampilan 2D");

    // 8. Signed-out monitor fits mobile widths without horizontal overflow.
    await page.setViewportSize({ width: 360, height: 740 });
    await expect(page.getByTestId("monitor-map-panel")).toBeVisible();
    await expect(page.getByTestId("primary-nav")).toBeVisible();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1);
  });

  test("renders the offline soft schematic fallback when the map style cannot load", async ({ page }) => {
    await page.route("**/map/soft-style.json", (route) => route.abort());
    await page.goto("/");
    const fallback = page.getByTestId("monitor-schematic-map");
    await expect(fallback).toBeVisible({ timeout: 15000 });
    await expect(fallback).toHaveAttribute("data-mode", "unavailable");
    await expect(page.getByTestId("monitor-maplibre-map")).toHaveCount(0);
    await expect(page.getByTestId("monitor-map-panel")).toBeVisible();
    // The soft fallback still draws schedule-based public-transport vehicles and layer toggles.
    expect(await page.getByTestId("softmap-vehicle").count()).toBeGreaterThanOrEqual(1);
    await page.getByTestId("soft-layer-vehicles").click();
    await expect(page.getByTestId("softmap-vehicle")).toHaveCount(0);
  });

  test("mobile-first navigation: landing tab bar, routes tab, and legacy /monitor redirect", async ({ page }) => {
    await mockMapStyle(page);
    await page.setViewportSize({ width: 390, height: 844 });

    await page.goto("/monitor");
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId("live-monitor")).toBeVisible();
    await expect(page.getByTestId("primary-nav")).toBeVisible();
    const navBox = await page.getByTestId("primary-nav").boundingBox();
    const railBox = await page.getByTestId("soft-vehicle-rail").boundingBox();
    expect(navBox).not.toBeNull();
    expect(railBox).not.toBeNull();
    if (navBox && railBox) {
      expect(navBox.y).toBeGreaterThan(760);
      expect(Math.abs(navBox.y + navBox.height - 844)).toBeLessThanOrEqual(2);
      // Map + vehicle progress rail fit above the bottom tab bar on the landing screen.
      expect(railBox.y + railBox.height).toBeLessThanOrEqual(navBox.y + 2);
    }
    await expect(page.getByTestId("nav-home")).toHaveAttribute("aria-current", "page");
    await expect(page.getByTestId("nav-routes")).toBeVisible();
    await expect(page.getByTestId("nav-coride")).toBeVisible();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1);

    await page.getByTestId("nav-routes").click();
    await expect(page).toHaveURL(/\/routes$/);
    await expect(page.getByTestId("route-card").first()).toBeVisible();
    await expect(page.getByTestId("nav-routes")).toHaveAttribute("aria-current", "page");
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1);

    await page.getByTestId("nav-home").click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId("live-monitor")).toBeVisible();
  });
});
