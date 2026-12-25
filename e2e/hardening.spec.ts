import { expect, test, type Page } from "@playwright/test";

const SEARCH_URL = "/api/routes/search";

function isSearchPost(response: { url: () => string; request: () => { method: () => string } }) {
  return response.url().includes(SEARCH_URL) && response.request().method() === "POST";
}

async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

test.describe("Hardening — keyboard, errors, and mobile edge cases", () => {
  test("combobox keyboard navigation, escape, no-match, API error, and retry use current fields", async ({
    page,
  }) => {
    await page.goto("/routes");
    const origin = page.getByTestId("origin-input");
    const destination = page.getByTestId("destination-input");
    const cards = page.getByTestId("route-card");
    await expect(cards.first()).toBeVisible();

    // Escape closes the list without changing the typed value; ArrowDown reopens it.
    await origin.fill("Mon");
    await expect(page.getByRole("listbox")).toBeVisible();
    await origin.press("Escape");
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await expect(origin).toHaveValue("Mon");
    await origin.press("ArrowDown");
    await expect(page.getByRole("listbox")).toBeVisible();
    await origin.press("Enter");
    await expect(origin).toHaveValue("Monas");
    await expect(page.getByRole("listbox")).toHaveCount(0);

    // ArrowDown/ArrowUp wrap through matches; Enter picks the highlighted option.
    const lookup = page.waitForResponse((response) =>
      response.url().includes("/api/locations/search"),
    );
    await destination.fill("Bandara");
    await lookup;
    await page.waitForTimeout(200);
    const options = page.getByRole("option");
    await expect(options.first()).toBeVisible();
    const optionTexts = await options.allInnerTexts();
    expect(optionTexts.length).toBeGreaterThanOrEqual(2);
    const lastIndex = optionTexts.length - 1;
    const targetIndex = optionTexts.findIndex((text) => /Soekarno-Hatta Airport/.test(text));
    expect(targetIndex).toBeGreaterThanOrEqual(0);

    await destination.press("ArrowDown");
    await expect(destination).toHaveAttribute("aria-activedescendant", "destination-option-1");
    await destination.press("ArrowUp");
    await expect(destination).toHaveAttribute("aria-activedescendant", "destination-option-0");
    await destination.press("ArrowUp");
    await expect(destination).toHaveAttribute(
      "aria-activedescendant",
      `destination-option-${lastIndex}`,
    );

    // Walk forward (wrapping past the end) to the curated airport option and pick it.
    for (let step = 0; step <= targetIndex; step += 1) {
      await destination.press("ArrowDown");
    }
    await expect(destination).toHaveAttribute(
      "aria-activedescendant",
      `destination-option-${targetIndex}`,
    );
    await destination.press("Enter");
    await expect(destination).toHaveValue("Soekarno-Hatta Airport");
    await expect(page.getByRole("listbox")).toHaveCount(0);

    const validResponse = page.waitForResponse(isSearchPost);
    await page.getByTestId("search-button").click();
    const valid = await validResponse;
    expect(valid.status()).toBe(200);
    const validBody = valid.request().postDataJSON();
    expect(validBody).toMatchObject({ originId: "monas", destinationId: "soekarno-hatta" });
    await expect(page.getByTestId("results-count")).toContainText(/\d+/);
    const resultCount = await cards.count();
    expect(resultCount).toBeGreaterThanOrEqual(5);
    expect(resultCount).toBeLessThanOrEqual(64);

    // Escape + no-match state.
    await destination.fill("Bog");
    await expect(page.getByRole("listbox")).toBeVisible();
    await destination.press("Escape");
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await expect(destination).toHaveValue("Bog");
    await destination.fill("Zzzqqq Nowhere");
    await expect(page.getByText("Tidak ada lokasi yang cocok")).toBeVisible();
    await expect(page.getByRole("option")).toHaveCount(0);

    // Enter with no highlighted option submits the free-text query and gets a clear API error.
    const errorResponse = page.waitForResponse(isSearchPost);
    await destination.press("Enter");
    const error = await errorResponse;
    expect(error.status()).toBe(400);
    expect(error.request().postDataJSON()).toMatchObject({
      originId: "monas",
      destinationQuery: "Zzzqqq Nowhere",
    });
    await expect(page.getByTestId("search-error")).toBeVisible();
    await expect(page.getByTestId("search-error")).toContainText(/destination|tujuan/i);
    await expect(destination).toHaveAttribute("aria-invalid", "true");
    await expect(origin).not.toHaveAttribute("aria-invalid", "true");
    expect(await cards.count()).toBe(resultCount);

    // Retry must re-send the current (invalid) fields rather than a stale earlier search.
    const retryResponse = page.waitForResponse(isSearchPost);
    await page.getByTestId("search-error").getByRole("button").click();
    const retry = await retryResponse;
    expect(retry.status()).toBe(400);
    expect(retry.request().postDataJSON()).toMatchObject({ destinationQuery: "Zzzqqq Nowhere" });
    await expect(page.getByTestId("search-error")).toBeVisible();
    expect(await cards.count()).toBe(resultCount);

    // Quick sample recovers cleanly.
    const recoveryResponse = page.waitForResponse(isSearchPost);
    await page.getByTestId("sample-bekasi-sudirman").click();
    expect((await recoveryResponse).status()).toBe(200);
    await expect(page.getByTestId("search-error")).toHaveCount(0);
    await expect(origin).toHaveValue("Bekasi Barat");
    await expect(destination).toHaveValue("Sudirman");
  });

  test("client-side validation reports missing fields and never retries a stale search", async ({
    page,
  }) => {
    let postCount = 0;
    page.on("request", (request) => {
      if (request.url().includes(SEARCH_URL) && request.method() === "POST") postCount += 1;
    });

    await page.goto("/routes");
    const origin = page.getByTestId("origin-input");
    const destination = page.getByTestId("destination-input");
    const cards = page.getByTestId("route-card");
    await expect(cards.first()).toBeVisible();
    const initialCount = await cards.count();

    await origin.fill("");
    await origin.press("Escape");
    await page.getByTestId("search-button").click();
    await expect(page.getByTestId("search-error")).toBeVisible();
    await expect(page.getByTestId("search-error")).toContainText(/asal/i);
    await expect(origin).toHaveAttribute("aria-invalid", "true");
    await page.waitForTimeout(250);
    expect(postCount).toBe(0);
    expect(await cards.count()).toBe(initialCount);

    await page.getByTestId("search-error").getByRole("button").click();
    await expect(page.getByTestId("search-error")).toContainText(/asal/i);
    await page.waitForTimeout(250);
    expect(postCount).toBe(0);
    expect(await cards.count()).toBe(initialCount);

    const sampleResponse = page.waitForResponse(isSearchPost);
    await page.getByTestId("sample-bekasi-sudirman").click();
    expect((await sampleResponse).status()).toBe(200);
    await expect(page.getByTestId("search-error")).toHaveCount(0);
    expect(postCount).toBe(1);

    await destination.fill("");
    await destination.press("Escape");
    await page.getByTestId("search-button").click();
    await expect(page.getByTestId("search-error")).toContainText(/tujuan/i);
    await expect(destination).toHaveAttribute("aria-invalid", "true");
    await page.waitForTimeout(250);
    expect(postCount).toBe(1);
    expect(await cards.count()).toBe(initialCount);

    await page.getByTestId("search-error").getByRole("button").click();
    await page.waitForTimeout(250);
    expect(postCount).toBe(1);
    await expect(page.getByTestId("search-error")).toContainText(/tujuan/i);
  });

  test("same origin and destination is rejected client-side and from free text without losing results", async ({
    page,
  }) => {
    await page.goto("/routes");
    const origin = page.getByTestId("origin-input");
    const destination = page.getByTestId("destination-input");
    const cards = page.getByTestId("route-card");
    await expect(cards.first()).toBeVisible();
    const initialCount = await cards.count();

    // Free-text same query: server rejects with SAME_LOCATION.
    await origin.fill("Monas");
    await origin.press("Escape");
    await destination.fill("Monas");
    await destination.press("Escape");
    const sameResponse = page.waitForResponse(isSearchPost);
    await page.getByTestId("search-button").click();
    const same = await sameResponse;
    expect(same.status()).toBe(400);
    expect(same.request().postDataJSON()).toMatchObject({
      originQuery: "Monas",
      destinationQuery: "Monas",
    });
    await expect(page.getByTestId("search-error")).toContainText(/same|sama/i);
    await expect(destination).toHaveAttribute("aria-invalid", "true");
    expect(await cards.count()).toBe(initialCount);

    // Both fields resolve to the same selected location: client blocks the request.
    const sampleResponse = page.waitForResponse(isSearchPost);
    await page.getByTestId("sample-bekasi-sudirman").click();
    expect((await sampleResponse).status()).toBe(200);
    await expect(page.getByTestId("search-error")).toHaveCount(0);

    let extraPosts = 0;
    const countPosts = (request: { url: () => string; method: () => string }) => {
      if (request.url().includes(SEARCH_URL) && request.method() === "POST") extraPosts += 1;
    };
    page.on("request", countPosts);

    await origin.fill("Monas");
    await page.getByRole("option").filter({ hasText: /^Monas/ }).first().click();
    await destination.fill("Monas");
    await page.getByRole("option").filter({ hasText: /^Monas/ }).first().click();
    await page.getByTestId("search-button").click();
    await expect(page.getByTestId("search-error")).toContainText(/sama/i);
    await expect(destination).toHaveAttribute("aria-invalid", "true");
    await page.waitForTimeout(250);
    expect(extraPosts).toBe(0);
    expect(await cards.count()).toBe(initialCount);
    page.off("request", countPosts);
  });

  test("sorting matches API highlights, selection persists, and mobile 360px layout never overflows", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/routes");
    const cards = page.getByTestId("route-card");
    await expect(cards.first()).toBeVisible();

    const sampleResponse = page.waitForResponse(isSearchPost);
    await page.getByTestId("sample-bekasi-sudirman").click();
    const payload = await (await sampleResponse).json();
    expect(payload.options.length).toBeGreaterThanOrEqual(5);
    expect(payload.options.length).toBeLessThanOrEqual(64);
    await expect(cards).toHaveCount(payload.options.length);

    // Non-optimal selection expands its detail and syncs the map summary.
    const nonOptimal = page.locator('[data-testid="route-card"]:not([data-optimal="true"])').first();
    const selectedId = await nonOptimal.getAttribute("data-route-id");
    await nonOptimal.click();
    await expect(nonOptimal).toHaveAttribute("data-selected", "true");
    await expect(page.locator('[data-testid="route-card"][data-selected="true"]')).toHaveCount(1);
    const selectedOption = payload.options.find((option: { id: string }) => option.id === selectedId);
    expect(selectedOption).toBeTruthy();
    await expect(
      page.locator('[data-testid="route-card"][data-selected="true"] ol > li'),
    ).toHaveCount(selectedOption.legs.length);
    await expect(page.getByTestId("map-panel")).toContainText(selectedOption.title);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1);

    // Sorting order matches engine highlights and keeps the selected route marked.
    await page.getByTestId("sort-cheapest").click();
    await expect(cards.first()).toHaveAttribute("data-route-id", payload.highlights.cheapestId);
    await expect(
      page.locator(`[data-testid="route-card"][data-route-id="${selectedId}"]`),
    ).toHaveAttribute("data-selected", "true");

    await page.getByTestId("sort-fastest").click();
    await expect(cards.first()).toHaveAttribute("data-route-id", payload.highlights.fastestId);

    await page.getByTestId("sort-calmest").click();
    await expect(cards.first()).toHaveAttribute("data-route-id", payload.highlights.calmestId);

    await page.getByTestId("sort-optimal").click();
    await expect(cards.first()).toHaveAttribute("data-route-id", payload.highlights.optimalId);
    await expect(page.locator('[data-testid="route-card"][data-optimal="true"]')).toHaveCount(1);

    // Expand the top card after sorting and re-check mobile overflow.
    await cards.first().click();
    await expect(cards.first()).toHaveAttribute("data-selected", "true");
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1);

    // Map stays above results in the mobile stacking order.
    const mapPanel = page.getByTestId("map-panel");
    await expect(mapPanel).toBeVisible();
    const mapBox = await mapPanel.boundingBox();
    const cardBox = await cards.first().boundingBox();
    expect(mapBox).not.toBeNull();
    expect(cardBox).not.toBeNull();
    if (mapBox && cardBox) expect(mapBox.y).toBeLessThan(cardBox.y);
  });

  test("search endpoint rejects non-POST methods and returns no-store JSON", async ({ request }) => {
    for (const method of ["get", "put", "delete"] as const) {
      const response = await request[method](SEARCH_URL);
      expect(response.status()).toBe(405);
    }
    const ok = await request.post(SEARCH_URL, {
      data: { originId: "monas", destinationId: "scbd", departureTime: "07:30" },
    });
    expect(ok.status()).toBe(200);
    expect(ok.headers()["cache-control"]).toBe("no-store");
    const body = await ok.json();
    const weekdayWib = new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      timeZone: "Asia/Jakarta",
    }).format(new Date());
    expect(body.metrics.period).toBe(
      weekdayWib === "Sat" || weekdayWib === "Sun" ? "off-peak" : "am-peak",
    );
    expect(body.options.length).toBeGreaterThanOrEqual(5);
    expect(body.options.length).toBeLessThanOrEqual(64);
  });
});
