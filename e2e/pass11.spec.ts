import { expect, test, type Page } from "@playwright/test";

async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

const MINIMAL_STYLE = JSON.stringify({
  version: 8,
  sources: {},
  layers: [{ id: "bg", type: "background", paint: { "background-color": "#F4EFE4" } }],
});

const TILE_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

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

function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  return errors;
}

test.describe("Pass 11 — TomTom live road feed", () => {
  test("stays off when TOMTOM_API_KEY is unset: honest source row, estimate legend, no tiles", async ({ page }) => {
    const errors = trackErrors(page);
    const tomtomRequests: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/api/traffic/tomtom/")) tomtomRequests.push(request.url());
    });

    await mockMapStyle(page);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/");
    await expectMapReady(page);

    await page.getByTestId("map-tab-info").click();
    const tomtomRow = page.getByTestId("monitor-source-tomtom");
    await expect(tomtomRow).toHaveAttribute("data-status", "not-configured");
    await expect(tomtomRow).toContainText("Belum dikonfigurasi");
    await expect(tomtomRow).toContainText("TOMTOM_API_KEY");
    await expect(tomtomRow).not.toContainText("© TomTom");

    await expect(page.getByTestId("monitor-legend-estimate")).toBeVisible();
    await expect(page.getByTestId("monitor-legend-tomtom")).toHaveCount(0);
    await page.getByTestId("map-tab-laporan").click();
    await expect(page.getByTestId("monitor-filter-source")).toContainText("Lalu lintas otomatis");
    await expect(page.locator('[data-testid="monitor-alert-card"][data-id^="tomtom-"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="monitor-marker"][data-id^="tomtom-"]')).toHaveCount(0);

    await page.waitForTimeout(800);
    expect(tomtomRequests).toEqual([]);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1);

    await page.setViewportSize({ width: 390, height: 844 });
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  });

  test("shows live TomTom incidents, replaces the estimate legend, and proxies tiles when active", async ({ page }) => {
    const errors = trackErrors(page);
    const now = Date.now();
    const iso = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();
    const generatedAt = iso(0);
    const tileRequests: string[] = [];
    const directUpstreamRequests: string[] = [];

    const snapshot = {
      reports: [],
      autoAlerts: [
        {
          id: "tomtom-inc-1",
          source: "tomtom",
          type: "kecelakaan",
          severity: "high",
          lat: -6.2088,
          lng: 106.8229,
          city: "",
          street: "Jl. MH Thamrin → Jl. Medan Merdeka",
          description:
            "Data lalu lintas mencatat kecelakaan di Jl. MH Thamrin → Jl. Medan Merdeka. Estimasi tundaan 10 menit.",
          sourceLabel: "TomTom Traffic",
          occurredAt: iso(5),
        },
        {
          id: "waze-alert-p11",
          source: "waze-feed",
          type: "macet",
          severity: "medium",
          lat: -6.1944,
          lng: 106.8229,
          city: "Jakarta Pusat",
          street: "Jl. Medan Merdeka Selatan",
          description: "Waze mendeteksi kemacetan di Jl. Medan Merdeka Selatan, Jakarta Pusat.",
          sourceLabel: "Waze",
          occurredAt: iso(10),
        },
      ],
      sources: {
        googleTrafficLayer: false,
        wazeEmbed: true,
        wazeFeed: {
          status: "active",
          configured: true,
          lastFetchedAt: generatedAt,
          count: 1,
          message: "Feed Waze aktif — 1 peringatan dalam area Jabodetabek.",
        },
        tomtom: {
          status: "active",
          configured: true,
          lastFetchedAt: generatedAt,
          count: 1,
          message: "Feed TomTom aktif — 1 insiden jalan di Jabodetabek.",
        },
        petabencana: {
          status: "not-configured",
          configured: false,
          lastFetchedAt: null,
          count: 0,
          message: "PetaBencana belum dikonfigurasi.",
        },
        news: {
          status: "not-configured",
          configured: false,
          lastFetchedAt: null,
          count: 0,
          message: "Feed berita belum dikonfigurasi.",
        },
      },
      generatedAt,
      refreshAfterSeconds: 30,
      disclaimer:
        "Peringatan otomatis berasal dari sumber pihak ketiga dan dapat terlambat atau tidak lengkap.",
    };

    page.on("request", (request) => {
      const url = request.url();
      if (url.includes("/api/traffic/tomtom/")) tileRequests.push(url);
      if (url.includes("api.tomtom.com")) directUpstreamRequests.push(url);
    });

    await mockMapStyle(page);
    await page.route("**/api/traffic/tomtom/**", (route) =>
      route.fulfill({ status: 200, contentType: "image/png", body: TILE_PNG }),
    );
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

    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/");
    await expectMapReady(page);
    await page.getByTestId("monitor-refresh").click();

    // 1. Source row (Info tab) reports TomTom active with attribution and fetch time.
    await page.getByTestId("map-tab-info").click();
    const tomtomRow = page.getByTestId("monitor-source-tomtom");
    await expect(tomtomRow).toHaveAttribute("data-status", "active");
    await expect(tomtomRow).toContainText("Aktif");
    await expect(tomtomRow).toContainText("1 insiden jalan");
    await expect(tomtomRow).toContainText("© TomTom");
    await expect(tomtomRow).toContainText(/terakhir diambil \d{2}:\d{2} WIB/);
    await page.getByTestId("map-tab-laporan").click();

    // 2. Legend swaps the heuristic estimate for the live TomTom flow row.
    await expect(page.getByTestId("monitor-legend-tomtom")).toBeVisible();
    await expect(page.getByTestId("monitor-legend-tomtom")).toHaveAttribute("data-live", "true");
    await expect(page.getByTestId("monitor-legend-tomtom")).toContainText("Arus lalu lintas live");
    await expect(page.getByTestId("monitor-legend-waze")).toBeVisible();
    await expect(page.getByTestId("monitor-legend-estimate")).toHaveCount(0);

    // 3. TomTom incidents render as alert cards and map markers.
    await expect(page.getByTestId("monitor-alert-card")).toHaveCount(2);
    await expect(page.getByTestId("monitor-marker")).toHaveCount(2);
    const tomtomCard = page.locator('[data-testid="monitor-alert-card"][data-id="tomtom-inc-1"]');
    await expect(tomtomCard).toContainText("Data lalu lintas · Otomatis");
    await expect(tomtomCard).toContainText("Kecelakaan");
    await expect(tomtomCard).toContainText("Jl. MH Thamrin → Jl. Medan Merdeka");
    await expect(tomtomCard).toContainText("Estimasi tundaan 10 menit.");
    await expect(tomtomCard).toContainText(/\d{2}:\d{2} WIB · Data lalu lintas/);
    const sourceFilter = page.getByTestId("monitor-filter-source");
    await expect(sourceFilter).toContainText("Lalu lintas otomatis");
    await sourceFilter.selectOption("tomtom");
    await expect(page.getByTestId("monitor-alert-card")).toHaveCount(1);
    await expect(page.getByTestId("monitor-marker")).toHaveCount(1);
    await expect(page.getByTestId("monitor-alert-card")).toContainText("Data lalu lintas · Otomatis");
    await sourceFilter.selectOption("all");
    await expect(page.getByTestId("monitor-alert-card")).toHaveCount(2);

    // 4. Flow tiles are fetched only through the local proxy, never upstream.
    await expect.poll(() => tileRequests.length, { timeout: 10000 }).toBeGreaterThan(0);
    for (const url of tileRequests) {
      expect(url).toMatch(/\/api\/traffic\/tomtom\/\d+\/\d+\/\d+$/);
    }
    expect(directUpstreamRequests).toEqual([]);

    // 5. Layout stays overflow-free on desktop and mobile.
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId("map-sheet")).toHaveAttribute("data-snap", "peek");
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1);
    // On phones the Info sheet expands from the tab row to reveal the source row.
    await page.getByTestId("map-tab-info").click();
    await expect(page.getByTestId("map-sheet")).toHaveAttribute("data-snap", "half");
    await expect(tomtomRow).toBeVisible();
    await expect(page.getByTestId("monitor-legend-tomtom")).toBeVisible();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  });
});
