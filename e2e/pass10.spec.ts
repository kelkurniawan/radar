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

test.describe("Pass 10 — PetaBencana, news alerts, and official X panel", () => {
  test("shows where/when/source for PetaBencana and news alerts, filters by source, and offers lazy official X feeds", async ({
    page,
  }) => {
    const now = Date.now();
    const iso = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();
    const generatedAt = iso(0);
    const tinyGif =
      "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
    const headlineUrl = "https://news.detik.com/berita/d-8801414/banjir-depok";

    const snapshot = {
      reports: [],
      autoAlerts: [
        {
          id: "waze-alert-p10",
          source: "waze-feed",
          type: "macet",
          severity: "medium",
          lat: -6.1944,
          lng: 106.8229,
          city: "Jakarta Pusat",
          street: "Jl. MH Thamrin",
          description: "Waze mendeteksi kemacetan di Jl. MH Thamrin, Jakarta Pusat.",
          sourceLabel: "Waze",
          occurredAt: iso(5),
        },
        {
          id: "pb-400240",
          source: "petabencana",
          type: "banjir",
          severity: "high",
          lat: -6.4847,
          lng: 106.8415,
          city: "Kota Tangerang",
          street: "",
          description:
            "Kedalaman air ±80 cm. Banjir setinggi lutut terjadi di kawasan Jembatan Total Persada Raya, Kecamatan Periuk.",
          sourceLabel: "PetaBencana",
          occurredAt: iso(20),
          imageUrl: tinyGif,
        },
        {
          id: "news-abc12345",
          source: "news",
          type: "banjir",
          severity: "medium",
          lat: -6.4025,
          lng: 106.7942,
          city: "Depok",
          street: "",
          title: "Banjir Rendam Permukiman di Depok",
          description: "Air merendam rumah warga sejak dini hari.",
          sourceLabel: "Detik",
          url: headlineUrl,
          occurredAt: iso(40),
          locationApproximate: true,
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
          status: "not-configured",
          configured: false,
          lastFetchedAt: null,
          count: 0,
          message: "Feed lalu lintas TomTom belum dikonfigurasi.",
        },
        petabencana: {
          status: "active",
          configured: true,
          lastFetchedAt: generatedAt,
          count: 1,
          message: "PetaBencana aktif — 1 laporan warga di Jabodetabek (6 jam terakhir).",
        },
        news: {
          status: "active",
          configured: true,
          lastFetchedAt: generatedAt,
          count: 1,
          message: "Feed berita aktif — 6/6 media, 1 peringatan Jabodetabek.",
        },
      },
      generatedAt,
      refreshAfterSeconds: 30,
      disclaimer:
        "Peringatan otomatis berasal dari sumber pihak ketiga dan dapat terlambat atau tidak lengkap.",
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

    // 1. Source rows (Info tab) report PetaBencana and news statuses.
    await page.getByTestId("map-tab-info").click();
    const petaRow = page.getByTestId("monitor-source-petabencana");
    await expect(petaRow).toHaveAttribute("data-status", "active");
    await expect(petaRow).toContainText("Aktif");
    await expect(petaRow).toContainText("PetaBencana.id");
    const newsRow = page.getByTestId("monitor-source-news");
    await expect(newsRow).toHaveAttribute("data-status", "active");
    await expect(newsRow).toContainText("Aktif");
    await expect(newsRow).toContainText("6/6 media");
    await page.getByTestId("map-tab-laporan").click();

    // 2. All three automatic alerts render as cards and map markers.
    await expect(page.getByTestId("monitor-alert-card")).toHaveCount(3);
    await expect(page.getByTestId("monitor-marker")).toHaveCount(3);

    const petaCard = page.locator('[data-testid="monitor-alert-card"][data-id="pb-400240"]');
    await expect(petaCard).toContainText("PetaBencana · Laporan warga");
    await expect(petaCard).toContainText("Kota Tangerang");
    await expect(petaCard).toContainText("Kedalaman air ±80 cm.");
    await expect(petaCard).toContainText(/\d{2}:\d{2} WIB · PetaBencana/);
    await expect(petaCard.getByTestId("alert-approx-chip")).toHaveCount(0);
    await expect(petaCard.locator("img")).toBeVisible();

    const newsCard = page.locator('[data-testid="monitor-alert-card"][data-id="news-abc12345"]');
    await expect(newsCard).toContainText("Detik · Berita");
    await expect(newsCard).toContainText("Depok");
    await expect(newsCard.getByTestId("alert-approx-chip")).toHaveText("Lokasi perkiraan");
    await expect(newsCard).toContainText("Air merendam rumah warga sejak dini hari.");
    await expect(newsCard).toContainText(/\d{2}:\d{2} WIB · Detik/);
    const headlineLink = newsCard.getByTestId("alert-headline");
    await expect(headlineLink).toHaveText("Banjir Rendam Permukiman di Depok");
    await expect(headlineLink).toHaveAttribute("href", headlineUrl);
    await expect(headlineLink).toHaveAttribute("target", "_blank");
    await expect(headlineLink).toHaveAttribute("rel", "noopener noreferrer");
    const sourceLink = newsCard.getByTestId("alert-source-link");
    await expect(sourceLink).toContainText("Baca di Detik");
    await expect(sourceLink).toHaveAttribute("href", headlineUrl);
    await expect(sourceLink).toHaveAttribute("target", "_blank");
    await expect(sourceLink).toHaveAttribute("rel", "noopener noreferrer");

    const wazeCard = page.locator('[data-testid="monitor-alert-card"][data-id="waze-alert-p10"]');
    await expect(wazeCard).toContainText("Waze · Otomatis");
    await expect(wazeCard.getByTestId("alert-source-link")).toHaveCount(0);

    // 3. Selecting a marker shows the source kind in the map detail.
    await page.locator('[data-testid="monitor-marker"][data-id="pb-400240"]').click();
    await expect(page.getByTestId("monitor-selected-detail")).toContainText("Kota Tangerang");
    await expect(page.getByTestId("monitor-selected-detail")).toContainText("PetaBencana · Laporan warga");
    await page.locator('[data-testid="monitor-marker"][data-id="news-abc12345"]').click();
    await expect(page.getByTestId("monitor-selected-detail")).toContainText("Depok");
    await expect(page.getByTestId("monitor-selected-detail")).toContainText("Detik · Berita");

    // 4. Source filter isolates each feed and restores everything.
    const sourceFilter = page.getByTestId("monitor-filter-source");
    await sourceFilter.selectOption("petabencana");
    await expect(page.getByTestId("monitor-alert-card")).toHaveCount(1);
    await expect(page.getByTestId("monitor-marker")).toHaveCount(1);
    await expect(page.getByTestId("monitor-alert-card")).toContainText("PetaBencana · Laporan warga");
    await sourceFilter.selectOption("news");
    await expect(page.getByTestId("monitor-alert-card")).toHaveCount(1);
    await expect(page.getByTestId("monitor-marker")).toHaveCount(1);
    await expect(page.getByTestId("monitor-alert-card")).toContainText("Detik · Berita");
    await sourceFilter.selectOption("waze-feed");
    await expect(page.getByTestId("monitor-alert-card")).toHaveCount(1);
    await expect(page.getByTestId("monitor-alert-card")).toContainText("Waze · Otomatis");
    await sourceFilter.selectOption("all");
    await expect(page.getByTestId("monitor-alert-card")).toHaveCount(3);
    await expect(page.getByTestId("monitor-marker")).toHaveCount(3);

    // 5. Social panel (Info tab): official accounts are listed, nothing loads from X until asked.
    await page.getByTestId("map-tab-info").click();
    const socialPanel = page.getByTestId("monitor-social-panel");
    await expect(socialPanel).toBeVisible();
    await expect(page.getByTestId("social-account-TMCPoldaMetro")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("social-account-CommuterLine")).toBeVisible();
    await expect(page.getByTestId("social-open")).toHaveAttribute("href", "https://x.com/TMCPoldaMetro");
    await expect(page.getByTestId("social-open")).toHaveAttribute("target", "_blank");
    await expect(page.getByTestId("social-open")).toHaveAttribute("rel", "noopener noreferrer");
    await expect(page.getByTestId("social-load")).toHaveText("Muat feed @TMCPoldaMetro");
    await expect(page.getByTestId("social-load")).toBeEnabled();
    await expect(page.getByTestId("social-embed")).toHaveCount(0);

    await page.getByTestId("social-account-CommuterLine").click();
    await expect(page.getByTestId("social-account-CommuterLine")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("social-open")).toHaveAttribute("href", "https://x.com/CommuterLine");
    await expect(page.getByTestId("social-load")).toHaveText("Muat feed @CommuterLine");
    await expect(page.getByTestId("social-embed")).toHaveCount(0);

    // 6. Mobile widths stay free of horizontal overflow with the Info sheet expanded.
    await page.setViewportSize({ width: 360, height: 740 });
    await expect(page.getByTestId("map-sheet")).toHaveAttribute("data-snap", "peek");
    await page.getByTestId("map-sheet-toggle").click();
    await expect(page.getByTestId("map-sheet")).toHaveAttribute("data-snap", "half");
    await expect(page.getByTestId("monitor-social-panel")).toBeVisible();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId("monitor-social-panel")).toBeVisible();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1);
  });
});
