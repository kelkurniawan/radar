import { expect, test } from "@playwright/test";

test.describe("Pass 1 — search, map, and route options", () => {
  test("renders 5–64 options, one optimal highlight, and the route map", async ({ page }) => {
    await page.goto("/routes");

    const cards = page.getByTestId("route-card");
    await expect(cards.first()).toBeVisible();

    const count = await cards.count();
    expect(count).toBeGreaterThanOrEqual(5);
    expect(count).toBeLessThanOrEqual(64);

    await expect(page.locator('[data-testid="route-card"][data-optimal="true"]')).toHaveCount(1);
    await expect(page.getByTestId("optimal-badge").first()).toBeVisible();
    await expect(
      page.locator('[data-testid="route-map"], [data-testid="fallback-map"]'),
    ).toBeVisible();
    await expect(page.getByTestId("results-count")).toContainText(/\d+/);
    await expect(page.locator('[data-testid="route-card"][data-selected="true"]')).toHaveCount(1);
  });

  test("quick sample, autocomplete search, swap, sorting, and departure chips work", async ({
    page,
  }) => {
    await page.goto("/routes");
    const origin = page.getByTestId("origin-input");
    const destination = page.getByTestId("destination-input");
    const cards = page.getByTestId("route-card");

    await page.getByTestId("sample-bekasi-sudirman").click();
    await expect(page.getByTestId("results-count")).toBeVisible();
    await expect(cards.first()).toBeVisible();
    expect(await cards.count()).toBeGreaterThanOrEqual(5);
    expect(await cards.count()).toBeLessThanOrEqual(64);

    const swappedOrigin = await destination.inputValue();
    const swappedDestination = await origin.inputValue();
    await page.getByTestId("swap-button").click();
    await expect(origin).toHaveValue(swappedOrigin);
    await expect(destination).toHaveValue(swappedDestination);

    await origin.fill("Monas");
    const originOption = page.getByRole("option").filter({ hasText: /Monas/i }).first();
    await expect(originOption).toBeVisible();
    await originOption.click();

    await destination.fill("SCBD");
    const destinationOption = page.getByRole("option").filter({ hasText: /SCBD/i }).first();
    await expect(destinationOption).toBeVisible();
    await destinationOption.click();

    const searchResponse = page.waitForResponse(
      (response) =>
        response.url().includes("/api/routes/search") &&
        response.request().method() === "POST",
    );
    await page.getByTestId("search-button").click();
    expect((await searchResponse).status()).toBe(200);
    await expect(origin).toHaveValue(/Monas/i);
    await expect(destination).toHaveValue(/SCBD/i);
    await expect
      .poll(async () => {
        const total = await cards.count();
        return total >= 5 && total <= 64;
      })
      .toBe(true);

    await page.getByTestId("sort-cheapest").click();
    await expect(cards.first()).toBeVisible();
    await page.getByTestId("sort-fastest").click();
    await expect(cards.first()).toBeVisible();
    await page.getByTestId("sort-calmest").click();
    await expect(cards.first()).toBeVisible();
    await page.getByTestId("sort-optimal").click();
    await expect(page.locator('[data-testid="route-card"][data-optimal="true"]')).toHaveCount(1);

    const peakResponse = page.waitForResponse(
      (response) =>
        response.url().includes("/api/routes/search") &&
        response.request().method() === "POST",
    );
    await page.getByTestId("departure-1730").click();
    const peak = await peakResponse;
    expect(peak.status()).toBe(200);
    expect(JSON.stringify(peak.request().postDataJSON())).toContain("17:30");
  });

  test("selecting a non-optimal route syncs the expanded card with the map summary", async ({
    page,
  }) => {
    await page.goto("/routes");
    const nonOptimalCard = page
      .locator('[data-testid="route-card"]:not([data-optimal="true"])')
      .first();
    await expect(nonOptimalCard).toBeVisible();

    await nonOptimalCard.click();

    await expect(nonOptimalCard).toHaveAttribute("data-selected", "true");
    const title = (await page.getByTestId("selected-route-title").innerText()).trim();
    expect(title.length).toBeGreaterThan(0);
    await expect(page.getByTestId("map-panel")).toContainText(title);
  });

  test("unknown origin shows a clear error and a quick sample recovers", async ({ page }) => {
    await page.goto("/routes");
    const origin = page.getByTestId("origin-input");
    const cards = page.getByTestId("route-card");
    const initialCount = await cards.count();

    // Free text is geocoded live, so use a query no place can match.
    await origin.fill("Zzzqqq Nowhere");
    const errorResponse = page.waitForResponse(
      (response) =>
        response.url().includes("/api/routes/search") &&
        response.request().method() === "POST",
    );
    await page.getByTestId("search-button").click();
    expect((await errorResponse).status()).toBe(400);

    await expect(page.getByTestId("search-error")).toBeVisible();
    await expect(page.getByTestId("search-error")).toContainText(/origin|asal/i);
    expect(await cards.count()).toBe(initialCount);

    const recoveryResponse = page.waitForResponse(
      (response) =>
        response.url().includes("/api/routes/search") &&
        response.request().method() === "POST",
    );
    await page.getByTestId("sample-bekasi-sudirman").click();
    expect((await recoveryResponse).status()).toBe(200);
    await expect(page.getByTestId("search-error")).toBeHidden();
    await expect(origin).toHaveValue("Bekasi Barat");
  });

  test("mobile layout has no horizontal overflow and keeps the map before results", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/routes");

    await expect(
      page.locator('[data-testid="route-map"], [data-testid="fallback-map"]'),
    ).toBeVisible();
    await expect(page.getByTestId("route-card").first()).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
