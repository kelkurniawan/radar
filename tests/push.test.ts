import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  alertsNearPoints,
  buildAlertNotification,
  dispatchNearbyAlerts,
  getAlertWebhookSecret,
  haversineKm,
  selectAlertsToNotify,
  verifyWebhookSecret,
  type AlertPoint,
  type NearbyAlert,
} from "@/lib/server/push";
import { GET as webhookGET } from "@/app/api/hooks/alerts/route";
import {
  listPushSubscriptions,
  pruneSubscriptions,
  recordNotifications,
  removePushSubscription,
  subscriptionsForUser,
  upsertPushSubscription,
  validatePushSubscription,
} from "@/lib/server/pushStore";
import type { MonitorAutoAlert } from "@/types/monitor";

const NOW = new Date("2026-12-22T10:00:00.000Z");
const HOUR_MS = 60 * 60 * 1000;
const RENDAH_LAT = -6.2;
const RENDAH_LNG = 106.8;

function makeAlert(overrides: Partial<MonitorAutoAlert> & { id: string }): MonitorAutoAlert {
  return {
    source: "tomtom",
    type: "macet",
    severity: "medium",
    lat: RENDAH_LAT,
    lng: RENDAH_LNG,
    city: "",
    street: "Jl. Test",
    description: "Data lalu lintas mencatat kemacetan.",
    sourceLabel: "TomTom Traffic",
    occurredAt: new Date(NOW.getTime() - HOUR_MS).toISOString(),
    ...overrides,
  };
}

function nearby(id: string, km: number, type: MonitorAutoAlert["type"] = "macet"): NearbyAlert {
  return {
    alert: makeAlert({ id, type }),
    point: { label: "Rumah", lat: RENDAH_LAT, lng: RENDAH_LNG },
    distanceKm: km,
  };
}

function validSubscription(endpoint = "https://fcm.googleapis.com/fcm/send/test-endpoint-123456") {
  return {
    endpoint,
    keys: { p256dh: "B".repeat(87), auth: "C".repeat(22) },
  };
}

describe("push — haversineKm", () => {
  it("returns 0 for identical points and is symmetric", () => {
    const point = { lat: -6.2, lng: 106.8 };
    expect(haversineKm(point, point)).toBe(0);
    const a = { lat: -6.1754, lng: 106.8272 }; // Monas
    const b = { lat: -6.2255, lng: 106.809 }; // SCBD
    expect(haversineKm(a, b)).toBeCloseTo(haversineKm(b, a), 10);
    const distance = haversineKm(a, b);
    expect(distance).toBeGreaterThan(5);
    expect(distance).toBeLessThan(7);
  });

  it("measures one degree of latitude as roughly 111 km", () => {
    expect(haversineKm({ lat: -6, lng: 106 }, { lat: -7, lng: 106 })).toBeCloseTo(111.2, 0);
  });
});

describe("push — alertsNearPoints", () => {
  const rumah: AlertPoint = { label: "Rumah", lat: RENDAH_LAT, lng: RENDAH_LNG };
  const kantor: AlertPoint = { label: "Kantor", lat: -6.2255, lng: 106.809 };

  it("keeps alerts inside the radius and drops distant ones", () => {
    const near = makeAlert({ id: "near", lat: -6.21, lng: 106.81 });
    const far = makeAlert({ id: "far", lat: -6.5, lng: 106.8 });
    const result = alertsNearPoints([near, far], [rumah], 5, NOW);
    expect(result.map((item) => item.alert.id)).toEqual(["near"]);
    expect(result[0].point.label).toBe("Rumah");
    expect(result[0].distanceKm).toBeLessThan(5);
  });

  it("ignores alerts older than six hours and unparseable timestamps", () => {
    const fresh = makeAlert({ id: "fresh", occurredAt: new Date(NOW.getTime() - 5 * HOUR_MS).toISOString() });
    const stale = makeAlert({ id: "stale", occurredAt: new Date(NOW.getTime() - 6 * HOUR_MS - 1).toISOString() });
    const broken = makeAlert({ id: "broken", occurredAt: "not-a-date" });
    const result = alertsNearPoints([fresh, stale, broken], [rumah], 5, NOW);
    expect(result.map((item) => item.alert.id)).toEqual(["fresh"]);
  });

  it("pairs each alert with its closest point and sorts by distance", () => {
    const closeToOffice = makeAlert({ id: "office", lat: -6.225, lng: 106.8095 });
    const closeToHome = makeAlert({ id: "home", lat: -6.2002, lng: 106.8002 });
    const result = alertsNearPoints([closeToOffice, closeToHome], [rumah, kantor], 10, NOW);
    expect(result.map((item) => item.alert.id)).toEqual(["home", "office"]);
    expect(result[0].point.label).toBe("Rumah");
    expect(result[1].point.label).toBe("Kantor");
  });

  it("returns nothing for empty points, zero radius, or invalid input", () => {
    expect(alertsNearPoints([makeAlert({ id: "a" })], [], 5, NOW)).toEqual([]);
    expect(alertsNearPoints([makeAlert({ id: "a" })], [rumah], 0, NOW)).toEqual([]);
    expect(alertsNearPoints([], [rumah], 5, NOW)).toEqual([]);
  });

  it("caps the result at 40 nearest alerts", () => {
    const alerts = Array.from({ length: 60 }, (_, index) =>
      makeAlert({ id: `a-${index}`, lat: RENDAH_LAT + index * 0.0001 }),
    );
    const result = alertsNearPoints(alerts, [rumah], 25, NOW);
    expect(result).toHaveLength(40);
    expect(result[0].alert.id).toBe("a-0");
    expect(result[39].alert.id).toBe("a-39");
  });
});

describe("push — selectAlertsToNotify", () => {
  it("skips alerts already notified in the last 12 hours only", () => {
    const candidates = [nearby("fresh", 1), nearby("old", 2)];
    const seen = [
      { alertId: "fresh", at: new Date(NOW.getTime() - HOUR_MS).toISOString() },
      { alertId: "old", at: new Date(NOW.getTime() - 13 * HOUR_MS).toISOString() },
    ];
    const picked = selectAlertsToNotify(candidates, seen, NOW);
    expect(picked.map((item) => item.alert.id)).toEqual(["old"]);
  });

  it("limits each dispatch to three nearest unseen alerts", () => {
    const candidates = [nearby("a", 1), nearby("b", 2), nearby("c", 3), nearby("d", 4)];
    const picked = selectAlertsToNotify(candidates, [], NOW);
    expect(picked.map((item) => item.alert.id)).toEqual(["a", "b", "c"]);
  });

  it("dedupes repeated alert ids", () => {
    const candidates = [nearby("a", 1), nearby("a", 1), nearby("b", 2)];
    expect(selectAlertsToNotify(candidates, [], NOW).map((item) => item.alert.id)).toEqual(["a", "b"]);
  });
});

describe("push — notification copy", () => {
  it("builds Indonesian copy with a stable tag and per-alert url", () => {
    const payload = buildAlertNotification(nearby("alert/1", 1.84, "kecelakaan"));
    expect(payload.title).toBe("Kecelakaan 1,8 km dari Rumah");
    expect(payload.body).toContain("Jl. Test");
    expect(payload.body.length).toBeLessThanOrEqual(140);
    expect(payload.tag).toBe("radar-alerts");
    expect(payload.url).toBe(`/?alert=${encodeURIComponent("alert/1")}`);
  });

  it("marks high severity and truncates long descriptions", () => {
    const item = nearby("x", 3.2, "penutupan");
    item.alert.severity = "high";
    item.alert.description = "x".repeat(300);
    item.point.label = "Kantor";
    const payload = buildAlertNotification(item);
    expect(payload.title).toBe("Penutupan parah 3,2 km dari Kantor");
    expect(payload.body.length).toBeLessThanOrEqual(140);
  });
});

describe("push — subscription validation", () => {
  it("accepts a well-formed browser subscription", () => {
    const result = validatePushSubscription(validSubscription());
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.endpoint).toContain("fcm.googleapis.com");
  });

  it("rejects non-https, local and IP endpoints", () => {
    for (const endpoint of [
      "http://fcm.googleapis.com/fcm/send/abcdefghijklmnop",
      "https://localhost/push/abcdefghijklmnop",
      "https://127.0.0.1/push/abcdefghijklmnop",
      "https://push.local/push/abcdefghijklmnop",
      "not-a-url-at-all-but-long-enough",
    ]) {
      expect(validatePushSubscription(validSubscription(endpoint)).ok, endpoint).toBe(false);
    }
  });

  it("rejects short, missing, or malformed keys", () => {
    const base = validSubscription();
    expect(validatePushSubscription({ endpoint: base.endpoint, keys: null }).ok).toBe(false);
    expect(
      validatePushSubscription({ endpoint: base.endpoint, keys: { p256dh: "short", auth: base.keys.auth } }).ok,
    ).toBe(false);
    expect(
      validatePushSubscription({ endpoint: base.endpoint, keys: { p256dh: base.keys.p256dh, auth: "short" } }).ok,
    ).toBe(false);
    expect(
      validatePushSubscription({
        endpoint: base.endpoint,
        keys: { p256dh: base.keys.p256dh, auth: "bad key with spaces" },
      }).ok,
    ).toBe(false);
    expect(validatePushSubscription(null).ok).toBe(false);
    expect(validatePushSubscription("string").ok).toBe(false);
  });
});

describe("push — webhook secret", () => {
  const saved = {
    alert: process.env.ALERT_WEBHOOK_SECRET,
    cron: process.env.CRON_SECRET,
  };

  afterEach(() => {
    if (saved.alert === undefined) delete process.env.ALERT_WEBHOOK_SECRET;
    else process.env.ALERT_WEBHOOK_SECRET = saved.alert;
    if (saved.cron === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = saved.cron;
  });

  it("reports unconfigured when no secret is set", () => {
    delete process.env.ALERT_WEBHOOK_SECRET;
    delete process.env.CRON_SECRET;
    expect(getAlertWebhookSecret()).toBeNull();
    expect(verifyWebhookSecret("anything")).toBe("unconfigured");
  });

  it("accepts only an exact, constant-time match", () => {
    process.env.ALERT_WEBHOOK_SECRET = "s3cret-token";
    delete process.env.CRON_SECRET;
    expect(verifyWebhookSecret("s3cret-token")).toBe("ok");
    expect(verifyWebhookSecret("  s3cret-token  ")).toBe("ok");
    expect(verifyWebhookSecret("s3cret-tokeX")).toBe("invalid");
    expect(verifyWebhookSecret("short")).toBe("invalid");
    expect(verifyWebhookSecret("")).toBe("missing");
    expect(verifyWebhookSecret(null)).toBe("missing");
    expect(verifyWebhookSecret(undefined)).toBe("missing");
  });

  it("falls back to CRON_SECRET", () => {
    delete process.env.ALERT_WEBHOOK_SECRET;
    process.env.CRON_SECRET = "cron-secret";
    expect(getAlertWebhookSecret()).toBe("cron-secret");
    expect(verifyWebhookSecret("cron-secret")).toBe("ok");
  });
});

describe("push — file store", () => {
  let tmpDir: string;
  let savedFile: string | undefined;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "radar-push-"));
    savedFile = process.env.RADAR_PUSH_FILE;
    process.env.RADAR_PUSH_FILE = path.join(tmpDir, "radar-push.json");
  });

  afterEach(async () => {
    if (savedFile === undefined) delete process.env.RADAR_PUSH_FILE;
    else process.env.RADAR_PUSH_FILE = savedFile;
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it("replaces records by endpoint and keeps the original createdAt", async () => {
    const subscription = validSubscription();
    const first = await upsertPushSubscription({
      userId: "user-1",
      subscription,
      userAgent: "ua-1",
      radiusKm: 5,
      points: [{ label: "Rumah", lat: -6.2, lng: 106.8 }],
      now: NOW,
    });
    const second = await upsertPushSubscription({
      userId: "user-1",
      subscription,
      userAgent: "ua-2",
      radiusKm: 10,
      points: [{ label: "Kantor", lat: -6.2255, lng: 106.809 }],
      now: new Date(NOW.getTime() + HOUR_MS),
    });
    expect(first.createdAt).toBe(NOW.toISOString());
    expect(second.createdAt).toBe(NOW.toISOString());
    expect(second.updatedAt).toBe(new Date(NOW.getTime() + HOUR_MS).toISOString());
    expect(second.radiusKm).toBe(10);
    expect(second.points.map((point) => point.label)).toEqual(["Kantor"]);
    expect(second.userAgent).toBe("ua-2");
    expect(await listPushSubscriptions()).toHaveLength(1);
  });

  it("records notifications with a 40-entry seen cap and marks lastNotifiedAt", async () => {
    const subscription = validSubscription();
    await upsertPushSubscription({ userId: "user-1", subscription, now: NOW });
    const entries = Array.from({ length: 45 }, (_, index) => ({
      endpoint: subscription.endpoint,
      alertIds: [`alert-${index}`],
      at: new Date(NOW.getTime() + index * 1000).toISOString(),
    }));
    await recordNotifications(entries, new Date(NOW.getTime() + 60_000));
    const [record] = await subscriptionsForUser("user-1");
    expect(record.seen).toHaveLength(40);
    expect(record.seen[0].alertId).toBe("alert-44");
    expect(record.seen.some((entry) => entry.alertId === "alert-0")).toBe(false);
    expect(record.lastNotifiedAt).toBe(new Date(NOW.getTime() + 44_000).toISOString());
  });

  it("removes subscriptions by user and endpoint", async () => {
    const subscription = validSubscription();
    await upsertPushSubscription({ userId: "user-1", subscription, now: NOW });
    expect(await removePushSubscription("user-2", subscription.endpoint)).toBe(false);
    expect(await removePushSubscription("user-1", subscription.endpoint)).toBe(true);
    expect(await subscriptionsForUser("user-1")).toEqual([]);
  });

  it("prunes subscriptions that were not refreshed within the max age", async () => {
    const old = new Date(NOW.getTime() - 61 * 24 * HOUR_MS);
    await upsertPushSubscription({
      userId: "stale-user",
      subscription: validSubscription(),
      now: old,
    });
    await upsertPushSubscription({
      userId: "fresh-user",
      subscription: validSubscription("https://updates.push.services.mozilla.com/wpush/v2/abcdefg"),
      now: NOW,
    });
    expect(await pruneSubscriptions(60, NOW)).toBe(1);
    const remaining = await listPushSubscriptions();
    expect(remaining.map((record) => record.userId)).toEqual(["fresh-user"]);
  });

  it("treats a corrupt file as empty instead of throwing", async () => {
    await fs.writeFile(process.env.RADAR_PUSH_FILE as string, "{not json", { mode: 0o600 });
    expect(await listPushSubscriptions()).toEqual([]);
    await upsertPushSubscription({ userId: "user-1", subscription: validSubscription(), now: NOW });
    expect(await listPushSubscriptions()).toHaveLength(1);
  });
});

describe("push — dispatch summary and webhook route", () => {
  const saved = {
    publicKey: process.env.VAPID_PUBLIC_KEY,
    privateKey: process.env.VAPID_PRIVATE_KEY,
    publicAlias: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
    tomtom: process.env.TOMTOM_API_KEY,
    alert: process.env.ALERT_WEBHOOK_SECRET,
    cron: process.env.CRON_SECRET,
    file: process.env.RADAR_PUSH_FILE,
  };
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "radar-push-hook-"));
    process.env.RADAR_PUSH_FILE = path.join(tmpDir, "radar-push.json");
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    delete process.env.TOMTOM_API_KEY;
    delete process.env.ALERT_WEBHOOK_SECRET;
    delete process.env.CRON_SECRET;
  });

  afterEach(async () => {
    const restore = (name: string, value: string | undefined) => {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    };
    restore("VAPID_PUBLIC_KEY", saved.publicKey);
    restore("VAPID_PRIVATE_KEY", saved.privateKey);
    restore("NEXT_PUBLIC_VAPID_PUBLIC_KEY", saved.publicAlias);
    restore("TOMTOM_API_KEY", saved.tomtom);
    restore("ALERT_WEBHOOK_SECRET", saved.alert);
    restore("CRON_SECRET", saved.cron);
    restore("RADAR_PUSH_FILE", saved.file);
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it("returns a safe summary without sending when VAPID keys are missing", async () => {
    await upsertPushSubscription({ userId: "user-1", subscription: validSubscription(), now: NOW });
    const summary = await dispatchNearbyAlerts({ now: NOW });
    expect(summary).toEqual({
      configured: false,
      subscriptions: 1,
      users: 0,
      dispatched: 0,
      sent: 0,
      removed: 0,
    });
  });

  it("rejects the webhook with 503 when no secret is configured", async () => {
    const response = await webhookGET(
      new Request("http://localhost/api/hooks/alerts", { headers: { "x-radar-webhook-secret": "x" } }),
    );
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as { error?: { code?: string } };
    expect(body.error?.code).toBe("WEBHOOK_NOT_CONFIGURED");
  });

  it("rejects a wrong secret and accepts header or query matches without leaking alerts", async () => {
    process.env.ALERT_WEBHOOK_SECRET = "hook-secret";

    const wrong = await webhookGET(
      new Request("http://localhost/api/hooks/alerts", { headers: { "x-radar-webhook-secret": "nope" } }),
    );
    expect(wrong.status).toBe(401);

    for (const url of [
      "http://localhost/api/hooks/alerts",
      "http://localhost/api/hooks/alerts?secret=hook-secret",
    ]) {
      const request =
        url.includes("secret=")
          ? new Request(url)
          : new Request(url, { headers: { "x-radar-webhook-secret": "hook-secret" } });
      const response = await webhookGET(request);
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      const body = (await response.json()) as { summary?: Record<string, number | boolean> };
      expect(Object.keys(body.summary ?? {}).sort()).toEqual([
        "configured",
        "dispatched",
        "removed",
        "sent",
        "subscriptions",
        "users",
      ]);
      expect(JSON.stringify(body)).not.toContain("Jl. Test");
    }
  });
});
