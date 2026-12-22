import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { POST as signupPOST } from "@/app/api/auth/signup/route";
import { POST as ratingPOST } from "@/app/api/guide/ratings/route";
import {
  getGuideMediaSummaries,
  getGuidePlaceRatingState,
} from "@/lib/server/guideRatings";
import type { PublicUser } from "@/types/auth";

const TEST_SECRET = "guide-ratings-unit-test-secret-0123456789";

let workDir: string;
let dataFile: string;

beforeEach(async () => {
  workDir = await mkdtemp(path.join(tmpdir(), "radar-guide-ratings-"));
  dataFile = path.join(workDir, "store.json");
  process.env.RADAR_DATA_FILE = dataFile;
  process.env.AUTH_SECRET = TEST_SECRET;
});

afterEach(async () => {
  delete process.env.RADAR_DATA_FILE;
  delete process.env.AUTH_SECRET;
  await rm(workDir, { recursive: true, force: true });
});

function postJson(pathname: string, body: unknown, cookie?: string): Request {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (cookie) headers.cookie = cookie;
  return new Request(`http://localhost${pathname}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

function cookiePair(response: Response): string {
  return (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
}

let emailCounter = 0;
async function register(name: string): Promise<{ cookie: string; user: PublicUser }> {
  emailCounter += 1;
  const response = await signupPOST(
    postJson("/api/auth/signup", {
      name,
      email: `guide-rating-${emailCounter}@example.com`,
      password: "rahasia123",
      homeArea: "Bekasi Barat",
    }),
  );
  expect(response.status).toBe(201);
  const body = (await response.json()) as { user: PublicUser };
  return { cookie: cookiePair(response), user: body.user };
}

async function submitRating(cookie: string | undefined, body: unknown): Promise<Response> {
  return ratingPOST(postJson("/api/guide/ratings", body, cookie));
}

async function errorBody(
  response: Response,
): Promise<{ code?: string; field?: string; message?: string }> {
  const body = (await response.json()) as {
    error?: { code?: string; field?: string; message?: string };
  };
  return body.error ?? {};
}

describe("community guide ratings API", () => {
  it("rejects signed-out and invalid submissions", async () => {
    const anonymous = await submitRating(undefined, { slug: "monas", rating: 5 });
    expect(anonymous.status).toBe(401);
    expect((await errorBody(anonymous)).code).toBe("UNAUTHENTICATED");

    const alice = await register("Alice");
    const unknownPlace = await submitRating(alice.cookie, { slug: "slug-tidak-ada", rating: 5 });
    expect(unknownPlace.status).toBe(400);
    expect((await errorBody(unknownPlace)).field).toBe("slug");

    for (const rating of [0, 6, 4.5, "5", null]) {
      const response = await submitRating(alice.cookie, { slug: "monas", rating });
      expect(response.status).toBe(400);
      expect((await errorBody(response)).field).toBe("rating");
    }

    const tooLong = await submitRating(alice.cookie, {
      slug: "monas",
      rating: 4,
      text: "a".repeat(281),
    });
    expect(tooLong.status).toBe(400);
    expect((await errorBody(tooLong)).field).toBe("text");

    const notText = await submitRating(alice.cookie, { slug: "monas", rating: 4, text: 123 });
    expect(notText.status).toBe(400);
    expect((await errorBody(notText)).field).toBe("text");
  });

  it("saves, averages, and updates one rating per user, then exposes reviews", async () => {
    const alice = await register("Alice");
    const bob = await register("Bob");

    const first = await submitRating(alice.cookie, {
      slug: "monas",
      rating: 5,
      text: "  Indah sekali sore hari  ",
    });
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as {
      rating: { placeSlug: string; rating: number; text: string };
    };
    expect(firstBody.rating).toMatchObject({ placeSlug: "monas", rating: 5, text: "Indah sekali sore hari" });

    const second = await submitRating(bob.cookie, { slug: "monas", rating: 3, text: "" });
    expect(second.status).toBe(200);

    const afterTwo = await getGuidePlaceRatingState("monas", alice.user.id);
    expect(afterTwo.rating).toBe(4);
    expect(afterTwo.reviewCount).toBe(2);
    expect(afterTwo.reviews).toHaveLength(1);
    expect(afterTwo.reviews[0]).toMatchObject({ author: "Alice", rating: 5, text: "Indah sekali sore hari" });
    expect(afterTwo.mine).toEqual({ rating: 5, text: "Indah sekali sore hari" });

    const updated = await submitRating(alice.cookie, {
      slug: "monas",
      rating: 2,
      text: "Lebih sepi pagi hari",
    });
    expect(updated.status).toBe(200);

    const afterUpdate = await getGuidePlaceRatingState("monas", alice.user.id);
    expect(afterUpdate.rating).toBe(2.5);
    expect(afterUpdate.reviewCount).toBe(2);
    expect(afterUpdate.reviews).toHaveLength(1);
    expect(afterUpdate.reviews[0]).toMatchObject({ author: "Alice", rating: 2, text: "Lebih sepi pagi hari" });
    expect(afterUpdate.mine).toEqual({ rating: 2, text: "Lebih sepi pagi hari" });

    const bobView = await getGuidePlaceRatingState("monas", bob.user.id);
    expect(bobView.mine).toEqual({ rating: 3, text: "" });

    const empty = await getGuidePlaceRatingState("kota-tua", null);
    expect(empty).toEqual({ rating: null, reviewCount: 0, reviews: [], mine: null });

    const stored = JSON.parse(await readFile(dataFile, "utf8")) as {
      guideRatings: Array<{ placeSlug: string; userId: string; rating: number }>;
    };
    expect(stored.guideRatings).toHaveLength(2);
    expect(stored.guideRatings.every((record) => record.placeSlug === "monas")).toBe(true);

    const media = await getGuideMediaSummaries();
    expect(media.monas).toMatchObject({ rating: 2.5, reviewCount: 2 });
    expect(media.monas.photoUrl).toMatch(/^https:\/\//);
    expect(media.monas.photoLicense).toBeTruthy();
  });

  it("survives a store file that predates community ratings", async () => {
    const { writeFile } = await import("node:fs/promises");
    await writeFile(
      dataFile,
      JSON.stringify({ users: [], monitorReports: [], scheduledTrips: [] }),
      "utf8",
    );
    const state = await getGuidePlaceRatingState("monas", null);
    expect(state.rating).toBeNull();
    const media = await getGuideMediaSummaries();
    expect(media.monas?.rating).toBeNull();
    expect(media.monas?.photoUrl).toMatch(/^https:\/\//);
  });
});
