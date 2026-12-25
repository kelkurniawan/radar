import { expect, test } from "@playwright/test";

test.describe("Route clarity, sharing, and monitor data", () => {
  test("route cards show clock times, transfers, and restore a shared link", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("/routes?from=monas&to=scbd&time=2026-12-26T00:30:00.000Z");

    const cards = page.getByTestId("route-card");
    await expect(cards.first()).toBeVisible();
    const first = cards.first();

    const summary = first.getByTestId("route-schedule-summary");
    await expect(summary).toContainText("Berangkat");
    await expect(summary).toContainText("Tiba ±");
    await expect(first.getByTestId("route-transfer-count")).toContainText(
      /^(Tanpa transit|\d+ kali transit)$/,
    );

    const share = first.locator('[data-testid^="share-route-"]');
    await expect(share).toBeVisible();
    const sharePath = await share.getAttribute("data-share-url");
    expect(sharePath).toMatch(/^\/routes\?from=monas&to=scbd/);
    expect(sharePath).toContain("time=");
    expect(sharePath).toContain("route=");
    const routeId = await first.getAttribute("data-route-id");
    expect(routeId).toBeTruthy();

    await share.click();
    await expect(share).toContainText("Tersalin");
    const clipboard = await page.evaluate(() => navigator.clipboard.readText());
    expect(clipboard).toContain(sharePath as string);

    await page.goto(sharePath as string);
    await expect(page.getByTestId("origin-input")).toHaveValue(/Monas/i);
    await expect(page.getByTestId("destination-input")).toHaveValue(/SCBD/i);
    await expect(
      page.locator(`[data-testid="route-card"][data-route-id="${routeId}"]`),
    ).toHaveAttribute("data-selected", "true");

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId("route-schedule-summary").first()).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test("home map loads lines from the network API and sorts nearby reports", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: -6.1754, longitude: 106.8272 });

    const networkResponse = page.waitForResponse(
      (response) =>
        response.url().includes("/api/softmap/network") && response.status() === 200,
    );
    await page.goto("/");
    const network = await networkResponse;
    const payload = (await network.json()) as {
      lines?: unknown[];
      vehicles?: unknown[];
    };
    expect(payload.lines?.length ?? 0).toBeGreaterThan(0);
    expect(payload.vehicles?.length ?? 0).toBeGreaterThan(0);

    await page.getByTestId("map-tab-armada").click();
    await expect(page.getByTestId("soft-vehicle-card").first()).toBeVisible();

    await page.getByTestId("map-tab-laporan").click();
    await page.getByTestId("monitor-nearby-toggle").click();
    await expect(page.getByTestId("monitor-nearby-summary")).toContainText(
      "dari lokasimu sekarang",
    );

    const chips = page.getByTestId("alert-nearby-chip");
    const chipCount = await chips.count();
    const distances: number[] = [];
    for (let index = 0; index < chipCount; index += 1) {
      const text = (await chips.nth(index).innerText()).replace(",", ".");
      const match = /([\d.]+)\s*km/.exec(text);
      if (match) distances.push(Number(match[1]));
    }
    const sorted = [...distances].sort((a, b) => a - b);
    expect(distances).toEqual(sorted);
  });
});
