import { expect, test, type Page } from "@playwright/test";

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

async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

test.describe("Public Jabodetabek guidebook (read-only)", () => {
  test("lets signed-out visitors browse the list, detail, and basics without an account", async ({
    page,
  }) => {
    await page.goto("/guidebook");
    await expect(page).toHaveURL(/\/guidebook$/);
    await expect(page.getByTestId("guidebook-app")).toBeVisible();
    await expect(page.getByTestId("guide-cover")).toBeVisible();
    await expect(page.getByTestId("guide-deck-picks")).toBeVisible();
    await expect(page.getByTestId("nav-signin")).toBeVisible();
    await expect(page.getByTestId("nav-signup")).toBeVisible();

    await page.goto("/guidebook/monas");
    await expect(page).toHaveURL(/\/guidebook\/monas$/);
    await expect(page.getByTestId("guide-place-page")).toBeVisible();
    await expect(page.getByTestId("guide-place-page").locator("h1")).toContainText(
      "Monumen Nasional (Monas)",
    );

    await page.goto("/guidebook/panduan");
    await expect(page).toHaveURL(/\/guidebook\/panduan$/);
    await expect(page.getByTestId("guide-basics-page")).toBeVisible();
    const articleCount = await page.locator('[data-testid^="guide-basics-article-"]').count();
    expect(articleCount).toBeGreaterThanOrEqual(10);
    await expect(page.getByTestId("guide-basics-article-arriving-cgk")).toBeVisible();

    const missing = await page.goto("/guidebook/slug-tidak-ada");
    expect(missing?.status()).toBe(404);
    await expect(page.getByTestId("guide-place-page")).toHaveCount(0);
  });

  test("browses, searches, filters, toggles language, opens detail, prefills routes, and reads basics", async ({
    page,
    context,
  }) => {
    await mockMapStyle(page);

    await page.goto("/guidebook");
    await expect(page).toHaveURL(/\/guidebook$/);

    const cards = page.getByTestId("guide-card");
    await expect(page.getByTestId("guidebook-app")).toBeVisible();
    await expect(page.getByTestId("nav-guidebook")).toBeVisible();
    await expect(page.getByTestId("guide-cover")).toBeVisible();
    await expect(page.getByTestId("guide-result-count")).toContainText("50 tempat ditemukan");

    await page.getByTestId("guide-view-list").click();
    await expect(cards).toHaveCount(12);
    await expect(page.getByTestId("guide-load-more")).toBeVisible();

    await page.getByTestId("guide-search-input").fill("monas");
    await expect(cards).toHaveCount(1);
    await expect(page.locator('[data-testid="guide-card"][data-slug="monas"]')).toBeVisible();
    await page.getByTestId("guide-reset-filters").click();
    await expect(cards).toHaveCount(12);

    await page.getByTestId("guide-cat-food").click();
    await expect(page.getByTestId("guide-result-count")).toContainText("13 tempat ditemukan");
    await expect(cards).toHaveCount(12);
    await page.getByTestId("guide-load-more").click();
    await expect(cards).toHaveCount(13);
    await page.getByTestId("guide-region-jakarta").click();
    await expect(cards).toHaveCount(8);
    await page.getByTestId("guide-reset-filters").click();
    await expect(cards).toHaveCount(12);

    await page.getByTestId("guide-view-map").click();
    await expect(page.getByTestId("guide-map")).toHaveAttribute("data-status", "ready");
    await expect(page.getByTestId("guide-marker")).toHaveCount(50);
    await page.getByTestId("guide-view-list").click();

    await page.getByTestId("guide-lang-en").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect
      .poll(async () => (await context.cookies()).find((c) => c.name === "radar.guide.lang")?.value)
      .toBe("en");
    await page.getByTestId("guide-region-kepulauan-seribu").click();
    await expect(cards).toHaveCount(3);
    await expect(cards.first()).toContainText("Thousand Islands");
    await expect(cards.first()).not.toContainText("Kepulauan Seribu");
    await page.getByTestId("guide-reset-filters").click();
    await expect(cards).toHaveCount(12);

    await page.locator('[data-testid="guide-card"][data-slug="monas"]').click();
    await expect(page).toHaveURL(/\/guidebook\/monas$/);
    await expect(page.getByTestId("guide-place-page")).toBeVisible();
    await expect(page.getByTestId("guide-place-page").locator("h1")).toContainText(
      "National Monument (Monas)",
    );
    await expect(page.locator('[data-testid="guide-nearest-transit"] li').first()).toBeVisible();
    await expect(page.getByTestId("guide-arrival-steps")).toBeVisible();
    await expect(page.getByTestId("guide-stay")).toBeVisible();
    await expect(page.getByTestId("guide-nearby-card").first()).toBeVisible();
    await expect(page.getByTestId("guide-open-routes")).toHaveAttribute("href", "/routes?to=monas");

    await page.getByTestId("guide-open-routes").click();
    await expect(page).toHaveURL(/\/routes\?to=monas$/);
    await expect(page.getByTestId("destination-input")).toHaveValue("National Monument (Monas)");
    await expect(page.getByTestId("route-card").first()).toBeVisible();
    const routeCount = await page.getByTestId("route-card").count();
    expect(routeCount).toBeGreaterThanOrEqual(5);
    expect(routeCount).toBeLessThanOrEqual(64);
    await expect(page.getByTestId("route-guide-notice")).toHaveCount(0);

    await page.goto("/routes?to=slug-tidak-ada");
    await expect(page.getByTestId("route-guide-notice")).toContainText("tidak ditemukan");
    await expect(page.getByTestId("route-card").first()).toBeVisible();

    await page.goto("/guidebook/panduan");
    await expect(page.getByTestId("guide-basics-page")).toBeVisible();
    const articleCount = await page.locator('[data-testid^="guide-basics-article-"]').count();
    expect(articleCount).toBeGreaterThanOrEqual(10);
    await expect(page.getByTestId("guide-basics-article-arriving-cgk")).toBeVisible();

    await page.getByTestId("guide-lang-id").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "id");
    await expect
      .poll(async () => (await context.cookies()).find((c) => c.name === "radar.guide.lang")?.value)
      .toBe("id");
  });

  test("signed-in visitors rate a place, see their review, and update it", async ({ page }) => {
    const stamp = Date.now();
    await page.goto("/guidebook/monas");
    await expect(page.getByTestId("guide-photo-story")).toBeVisible();
    await expect(page.getByTestId("guide-photo-credit")).toHaveAttribute(
      "href",
      /commons\.wikimedia\.org/,
    );
    await expect(page.getByTestId("guide-rating-signin")).toHaveAttribute(
      "href",
      "/signin?next=%2Fguidebook%2Fmonas",
    );

    await page.goto("/signup?next=%2Fguidebook%2Fmuseum-bahari");
    await page.getByTestId("signup-name").fill("Penilai Museum");
    await page.getByTestId("signup-email").fill(`guide-${stamp}@example.com`);
    await page.getByTestId("signup-password").fill("rahasia123");
    await page.getByTestId("signup-home-area").fill("Jakarta Utara");
    await page.getByTestId("signup-submit").click();
    await expect(page).toHaveURL(/\/guidebook\/museum-bahari$/);

    const form = page.getByTestId("guide-rating-form");
    await expect(form).toBeVisible();
    await page.getByTestId("guide-star-4").click();
    await page.getByTestId("guide-review-text").fill("Koleksi maritimnya rapi dan sejuk di siang hari.");
    await page.getByTestId("guide-rating-submit").click();
    await expect(page.getByTestId("guide-rating-saved")).toBeVisible();
    await expect(page.getByTestId("guide-your-rating")).toContainText("4/5");
    await expect(page.getByTestId("guide-review-item").first()).toContainText(
      "Koleksi maritimnya rapi dan sejuk di siang hari.",
    );
    await expect(page.getByTestId("guide-rating")).toContainText("penilaian");

    await page.getByTestId("guide-star-5").click();
    await page.getByTestId("guide-review-text").fill("Pagi lebih tenang untuk foto.");
    await page.getByTestId("guide-rating-submit").click();
    await expect(page.getByTestId("guide-rating-saved")).toBeVisible();
    await expect(page.getByTestId("guide-your-rating")).toContainText("5/5");
    await expect(page.getByTestId("guide-review-item").first()).toContainText(
      "Pagi lebih tenang untuk foto.",
    );
  });

  test("keeps the guidebook, map, detail, and basics within a 390px phone viewport", async ({
    browser,
  }) => {
    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 3,
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    });
    const page = await mobileContext.newPage();
    try {
      await mockMapStyle(page);
      await page.goto("/guidebook");
      await expect(page).toHaveURL(/\/guidebook$/);

      await expect(page.getByTestId("guide-cover")).toBeVisible();
      await expect(page.getByTestId("guide-deck-picks")).toBeVisible();
      expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
      await page.getByTestId("guide-view-list").click();
      await expect(page.getByTestId("guide-card").first()).toBeVisible();
      expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
      await expect(page.getByTestId("nav-guidebook")).toBeVisible();
      const navRect = await page.getByTestId("nav-guidebook").boundingBox();
      expect(navRect).not.toBeNull();
      expect(navRect!.x).toBeGreaterThanOrEqual(0);
      expect(navRect!.x + navRect!.width).toBeLessThanOrEqual(390);

      await page.getByTestId("guide-view-map").click();
      await expect(page.getByTestId("guide-map")).toHaveAttribute("data-status", "ready");
      await expect(page.getByTestId("guide-marker")).toHaveCount(50);
      expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

      await page.goto("/guidebook/monas");
      await expect(page.getByTestId("guide-place-page")).toBeVisible();
      expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

      await page.goto("/guidebook/panduan");
      await expect(page.getByTestId("guide-basics-page")).toBeVisible();
      expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    } finally {
      await mobileContext.close();
    }
  });
});
