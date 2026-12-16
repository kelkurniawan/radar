import { expect, test, type Page } from "@playwright/test";

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/** `YYYY-MM-DDTHH:mm` in Asia/Jakarta, `hoursAhead` from now (what a datetime-local input expects). */
function futureWibInput(hoursAhead: number): string {
  const shifted = new Date(Date.now() + hoursAhead * 60 * 60 * 1000 + WIB_OFFSET_MS);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}T${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}`;
}

async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

test.describe("Pass 3 — auth and co-ride", () => {
  test("gate, signup validation, sign in/out, create, filter, request, accept, and privacy reveal", async ({
    browser,
  }) => {
    const stamp = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
    const authorName = `Rani ${stamp}`;
    const authorEmail = `pass3-author-${stamp}@example.com`;
    const requesterName = `Budi ${stamp}`;
    const requesterEmail = `pass3-requester-${stamp}@example.com`;
    const password = "rahasia-pass3";
    const notes = `Carpool PASS3 ${stamp}`;
    const exactPickup = `Jl. Melati No. 12, Bekasi (PICKUP-RAHASIA ${stamp})`;
    const exactDropoff = `Lobi Menara Sudirman Lt. 5 (DROPOFF-RAHASIA ${stamp})`;
    const departure = futureWibInput(48);

    const authorContext = await browser.newContext();
    const requesterContext = await browser.newContext();
    const authorPage = await authorContext.newPage();
    const requesterPage = await requesterContext.newPage();

    try {
      // 1. Signed-out /coride shows only the gate — no posts are rendered.
      await requesterPage.goto("/coride");
      await expect(requesterPage.getByTestId("coride-gate")).toBeVisible();
      await expect(requesterPage.getByTestId("coride-post")).toHaveCount(0);
      await expect(requesterPage.getByTestId("coride-my-post")).toHaveCount(0);
      await expect(requesterPage.getByTestId("coride-signin-link")).toBeVisible();
      await expect(requesterPage.getByTestId("coride-signup-link")).toBeVisible();

      // 2. Gate -> sign in -> signup, preserving next=/coride.
      await requesterPage.getByTestId("coride-signin-link").click();
      await expect(requesterPage).toHaveURL(/\/signin\?next=(%2F|\/)coride/);
      await requesterPage.getByTestId("signin-to-signup-link").click();
      await expect(requesterPage).toHaveURL(/\/signup\?next=(%2F|\/)coride/);

      // 3. Client-side signup validation surfaces a clear error (no account created).
      await requesterPage.getByTestId("signup-name").fill(requesterName);
      await requesterPage.getByTestId("signup-email").fill(requesterEmail);
      await requesterPage.getByTestId("signup-password").fill("short");
      await requesterPage.getByTestId("signup-home-area").fill("Depok");
      await requesterPage.getByTestId("signup-submit").click();
      await expect(requesterPage.getByTestId("signup-error")).toBeVisible();
      await expect(requesterPage.getByTestId("signup-error")).toContainText(/8 karakter/i);
      await expect(requesterPage).toHaveURL(/\/signup/);

      // 4. Valid signup lands on /coride and the header shows the signed-in user.
      await requesterPage.getByTestId("signup-password").fill(password);
      await requesterPage.getByTestId("signup-submit").click();
      await expect(requesterPage).toHaveURL(/\/coride$/);
      await expect(requesterPage.getByTestId("header-user-name")).toContainText(requesterName);
      await expect(requesterPage.getByTestId("coride-gate")).toHaveCount(0);
      await expect(requesterPage.getByTestId("coride-create-submit")).toBeVisible();
      await expect(requesterPage.getByTestId("coride-my-requests-empty")).toBeVisible();

      // 5. Sign out returns to the signed-out header and /coride is gated again.
      await requesterPage.getByTestId("signout-button").click();
      await expect(requesterPage).toHaveURL(/\/$/);
      await expect(requesterPage.getByTestId("nav-signin")).toBeVisible();
      await expect(requesterPage.getByTestId("nav-signup")).toBeVisible();
      await expect(requesterPage.getByTestId("header-user-name")).toHaveCount(0);
      await requesterPage.goto("/coride");
      await expect(requesterPage.getByTestId("coride-gate")).toBeVisible();

      // 6. Sign in through the gate: wrong password errors, then success redirects back to /coride.
      await requesterPage.getByTestId("coride-signin-link").click();
      await expect(requesterPage).toHaveURL(/\/signin\?next=(%2F|\/)coride/);
      await requesterPage.getByTestId("signin-email").fill(requesterEmail);
      await requesterPage.getByTestId("signin-password").fill("wrong-password");
      await requesterPage.getByTestId("signin-submit").click();
      await expect(requesterPage.getByTestId("signin-error")).toBeVisible();
      await expect(requesterPage).toHaveURL(/\/signin/);
      await requesterPage.getByTestId("signin-password").fill(password);
      await requesterPage.getByTestId("signin-submit").click();
      await expect(requesterPage).toHaveURL(/\/coride$/);
      await expect(requesterPage.getByTestId("header-user-name")).toContainText(requesterName);

      // 7. Author signs up directly and creates a post with private exact pickup/dropoff.
      await authorPage.goto("/signup");
      await authorPage.getByTestId("signup-name").fill(authorName);
      await authorPage.getByTestId("signup-email").fill(authorEmail);
      await authorPage.getByTestId("signup-password").fill(password);
      await authorPage.getByTestId("signup-home-area").fill("Bekasi Barat");
      await authorPage.getByTestId("signup-submit").click();
      await expect(authorPage).toHaveURL(/\/coride$/);
      await expect(authorPage.getByTestId("header-user-name")).toContainText(authorName);

      await authorPage.getByTestId("coride-origin").selectOption("bekasi-barat");
      await authorPage.getByTestId("coride-destination").selectOption("sudirman");
      await authorPage.getByTestId("coride-departure").fill(departure);
      await authorPage.getByTestId("coride-seats").selectOption("2");
      await authorPage.getByTestId("coride-exact-pickup").fill(exactPickup);
      await authorPage.getByTestId("coride-exact-dropoff").fill(exactDropoff);
      await authorPage.getByTestId("coride-notes").fill(notes);
      await authorPage.getByTestId("coride-create-submit").click();
      await expect(authorPage.getByTestId("coride-create-success")).toBeVisible();

      const authorPost = authorPage.getByTestId("coride-my-post").filter({ hasText: notes });
      await expect(authorPost).toBeVisible();
      await expect(authorPost).toContainText(exactPickup);
      await expect(authorPost).toContainText(exactDropoff);
      await expect(authorPost).toContainText("2 kursi tersisa");
      // The author's own post never shows up in the browse list.
      await expect(authorPage.getByTestId("coride-post").filter({ hasText: notes })).toHaveCount(0);

      // 8. Requester filters browse to origin/destination/date and finds the post.
      await requesterPage.reload();
      await expect(requesterPage.getByTestId("header-user-name")).toContainText(requesterName);
      await requesterPage.getByTestId("coride-filter-origin").selectOption("bekasi-barat");
      await requesterPage.getByTestId("coride-filter-destination").selectOption("sudirman");
      await requesterPage.getByTestId("coride-filter-date").fill(departure.slice(0, 10));
      await requesterPage.getByTestId("coride-filter-submit").click();
      await expect(requesterPage.getByTestId("coride-list-error")).toHaveCount(0);

      const browsePost = requesterPage.getByTestId("coride-post").filter({ hasText: notes });
      await expect(browsePost).toBeVisible();
      await expect(browsePost).toContainText(authorName);
      await expect(browsePost).toContainText("Bekasi Barat");
      await expect(browsePost).toContainText("Sudirman");
      await expect(browsePost).toContainText("2 kursi tersedia");
      await expect(browsePost).not.toContainText("PICKUP-RAHASIA");
      await expect(browsePost).not.toContainText("DROPOFF-RAHASIA");

      // Privacy before acceptance: exact strings are absent from the whole page.
      const requesterTextBefore = await requesterPage.locator("body").innerText();
      expect(requesterTextBefore).not.toContain(exactPickup);
      expect(requesterTextBefore).not.toContain(exactDropoff);
      expect(requesterTextBefore).not.toContain("PICKUP-RAHASIA");
      expect(requesterTextBefore).not.toContain("DROPOFF-RAHASIA");

      // 9. Requester sends a co-ride request.
      await browsePost.getByTestId("coride-request-button").click();
      await expect(requesterPage.getByTestId("coride-action-message")).toBeVisible();
      await expect(requesterPage.getByTestId("coride-action-message")).toContainText(/terkirim/i);

      const browseAfterRequest = requesterPage.getByTestId("coride-post").filter({ hasText: notes });
      await expect(browseAfterRequest.getByTestId("coride-request-button")).toBeDisabled();
      await expect(browseAfterRequest.getByTestId("coride-request-status")).toContainText(/menunggu/i);

      const myRequestPending = requesterPage
        .getByTestId("coride-my-request")
        .filter({ hasText: authorName });
      await expect(myRequestPending).toBeVisible();
      await expect(myRequestPending).toContainText("Menunggu");
      await expect(requesterPage.getByTestId("coride-exact-details")).toHaveCount(0);
      const requesterTextPending = await requesterPage.locator("body").innerText();
      expect(requesterTextPending).not.toContain(exactPickup);
      expect(requesterTextPending).not.toContain(exactDropoff);

      // 10. Author reloads, sees the incoming request, and accepts it.
      await authorPage.reload();
      const authorPostReloaded = authorPage.getByTestId("coride-my-post").filter({ hasText: notes });
      await expect(authorPostReloaded).toBeVisible();
      const incoming = authorPostReloaded
        .getByTestId("coride-incoming-request")
        .filter({ hasText: requesterName });
      await expect(incoming).toBeVisible();
      await expect(incoming).toContainText("Depok");
      await expect(incoming).toContainText("Menunggu");
      await incoming.getByTestId("coride-accept-button").click();
      await expect(authorPage.getByTestId("coride-action-message")).toContainText(/diterima/i);
      const incomingAfter = authorPostReloaded
        .getByTestId("coride-incoming-request")
        .filter({ hasText: requesterName });
      await expect(incomingAfter).toContainText("Diterima");
      await expect(authorPostReloaded.getByTestId("coride-accept-button")).toHaveCount(0);
      await expect(authorPostReloaded).toContainText("1 kursi tersisa");

      // 11. Requester reloads: request accepted, exact details now visible, browse reflects new seat count.
      await requesterPage.reload();
      const myRequestAccepted = requesterPage
        .getByTestId("coride-my-request")
        .filter({ hasText: authorName });
      await expect(myRequestAccepted).toBeVisible();
      await expect(myRequestAccepted.getByTestId("coride-my-request-status")).toContainText("Diterima");
      const exactBox = myRequestAccepted.getByTestId("coride-exact-details");
      await expect(exactBox).toBeVisible();
      await expect(exactBox).toContainText(exactPickup);
      await expect(exactBox).toContainText(exactDropoff);

      const browsePostAccepted = requesterPage.getByTestId("coride-post").filter({ hasText: notes });
      await expect(browsePostAccepted).toBeVisible();
      await expect(browsePostAccepted).toContainText("1 kursi tersedia");
      await expect(browsePostAccepted.getByTestId("coride-request-button")).toBeDisabled();
      await expect(browsePostAccepted.getByTestId("coride-request-status")).toContainText(/diterima/i);
      await expect(browsePostAccepted.getByTestId("coride-post-exact")).toContainText(exactPickup);
      await expect(browsePostAccepted.getByTestId("coride-post-exact")).toContainText(exactDropoff);

      // 12. Signed-in board never overflows horizontally at 360px / 390px.
      await requesterPage.setViewportSize({ width: 360, height: 740 });
      await expect(myRequestAccepted).toBeVisible();
      await expect(exactBox).toBeVisible();
      expect(await horizontalOverflow(requesterPage)).toBeLessThanOrEqual(1);
      await requesterPage.setViewportSize({ width: 390, height: 844 });
      expect(await horizontalOverflow(requesterPage)).toBeLessThanOrEqual(1);

      // 13. Author signs out (checked at mobile width too); header reverts and /coride is gated.
      await authorPage.setViewportSize({ width: 360, height: 740 });
      expect(await horizontalOverflow(authorPage)).toBeLessThanOrEqual(1);
      await authorPage.getByTestId("signout-button").click();
      await expect(authorPage).toHaveURL(/\/$/);
      await expect(authorPage.getByTestId("nav-signin")).toBeVisible();
      await expect(authorPage.getByTestId("header-user-name")).toHaveCount(0);
      await authorPage.goto("/coride");
      await expect(authorPage.getByTestId("coride-gate")).toBeVisible();
      await expect(authorPage.getByTestId("coride-post")).toHaveCount(0);
      expect(await horizontalOverflow(authorPage)).toBeLessThanOrEqual(1);
    } finally {
      await authorContext.close();
      await requesterContext.close();
    }
  });

  test("signed-out header and gate stay overflow-free at 360px and unsafe next targets are dropped", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });

    await page.goto("/routes");
    await expect(page.getByTestId("route-card").first()).toBeVisible();
    await expect(page.getByTestId("nav-home")).toBeVisible();
    await expect(page.getByTestId("nav-routes")).toBeVisible();
    await expect(page.getByTestId("nav-coride")).toBeVisible();
    await expect(page.getByTestId("nav-signin")).toBeVisible();
    await expect(page.getByTestId("nav-signup")).toBeVisible();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1);

    // The live map is the canonical landing screen.
    await page.getByTestId("nav-home").click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId("live-monitor")).toBeVisible();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1);

    await page.getByTestId("nav-coride").click();
    await expect(page).toHaveURL(/\/coride$/);
    await expect(page.getByTestId("coride-gate")).toBeVisible();
    await expect(page.getByTestId("coride-post")).toHaveCount(0);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1);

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
