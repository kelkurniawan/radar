import { expect, test, type Page } from "@playwright/test";

async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

test.describe("Pass 3 — auth", () => {
  test("signup validation, safe next landing, signed-in header, sign out, and sign in", async ({
    page,
  }) => {
    const stamp = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
    const name = `Rani ${stamp}`;
    const email = `pass3-${stamp}@example.com`;
    const password = "rahasia-pass3";

    // 1. Signup form with a safe next target.
    await page.goto("/signup?next=%2Fscheduled");
    await expect(page.getByTestId("signup-submit")).toBeVisible();

    // 2. Client-side validation surfaces a clear error (no account created).
    await page.getByTestId("signup-name").fill(name);
    await page.getByTestId("signup-email").fill(email);
    await page.getByTestId("signup-password").fill("short");
    await page.getByTestId("signup-home-area").fill("Depok");
    await page.getByTestId("signup-submit").click();
    await expect(page.getByTestId("signup-error")).toBeVisible();
    await expect(page.getByTestId("signup-error")).toContainText(/8 karakter/i);
    await expect(page).toHaveURL(/\/signup/);

    // 3. Valid signup lands on the safe next path and the header shows the signed-in user.
    await page.getByTestId("signup-password").fill(password);
    await page.getByTestId("signup-submit").click();
    await expect(page).toHaveURL(/\/scheduled$/);
    await expect(page.getByTestId("header-user-name")).toContainText(name);
    await expect(page.getByTestId("signout-button")).toBeVisible();
    await expect(page.getByTestId("nav-signin")).toHaveCount(0);

    // 4. Sign out returns to the signed-out header.
    await page.getByTestId("signout-button").click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId("nav-signin")).toBeVisible();
    await expect(page.getByTestId("nav-signup")).toBeVisible();
    await expect(page.getByTestId("header-user-name")).toHaveCount(0);

    // 5. Sign in: wrong password errors, then valid credentials redirect to the safe next path.
    await page.goto("/signin?next=%2Fscheduled");
    await page.getByTestId("signin-email").fill(email);
    await page.getByTestId("signin-password").fill("wrong-password");
    await page.getByTestId("signin-submit").click();
    await expect(page.getByTestId("signin-error")).toBeVisible();
    await expect(page).toHaveURL(/\/signin/);

    await page.getByTestId("signin-password").fill(password);
    await page.getByTestId("signin-submit").click();
    await expect(page).toHaveURL(/\/scheduled$/);
    await expect(page.getByTestId("header-user-name")).toContainText(name);
  });

  test("signed-out header and bottom nav stay overflow-free at 360px, unsafe next is dropped, and /coride is gone", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });

    await page.goto("/routes");
    await expect(page.getByTestId("route-card").first()).toBeVisible();
    await expect(page.getByTestId("nav-home")).toBeVisible();
    await expect(page.getByTestId("nav-routes")).toBeVisible();
    await expect(page.getByTestId("nav-guidebook")).toBeVisible();
    await expect(page.getByTestId("nav-scheduled")).toBeVisible();
    await expect(page.getByTestId("nav-signin")).toBeVisible();
    await expect(page.getByTestId("nav-signup")).toBeVisible();
    await expect(page.getByTestId("nav-coride")).toHaveCount(0);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1);

    // The live map is the canonical landing screen.
    await page.getByTestId("nav-home").click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId("live-monitor")).toBeVisible();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1);

    // The removed Co-ride route is not reachable.
    const removed = await page.goto("/coride");
    expect(removed?.status()).toBe(404);
    await expect(page.getByTestId("nav-coride")).toHaveCount(0);

    // An unsafe `next` value is ignored by the auth links.
    await page.goto("/signin?next=//evil.example.com");
    await expect(page.getByTestId("signin-submit")).toBeVisible();
    await expect(page.getByTestId("signin-to-signup-link")).toHaveAttribute("href", "/signup");
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1);

    await page.getByTestId("signin-to-signup-link").click();
    await expect(page).toHaveURL(/\/signup$/);
    await expect(page.getByTestId("signup-submit")).toBeVisible();
    await expect(page.getByTestId("signup-to-signin-link")).toHaveAttribute("href", "/signin");
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1);
  });
});
