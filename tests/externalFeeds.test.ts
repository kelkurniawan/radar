import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  approximateLocation,
  classifyNewsType,
  getNewsFeed,
  newsItemToAlert,
  parseRssItems,
  resetNewsFeedCacheForTests,
  type NewsFeedSource,
  type RawRssItem,
} from "@/lib/server/newsFeeds";
import {
  getPetabencanaFeed,
  parsePetabencanaReports,
  resetPetabencanaCacheForTests,
} from "@/lib/server/petabencana";
import {
  getMonitorSnapshot,
  resetMonitorWazeCacheForTests,
} from "@/lib/server/monitor";
import { DEFAULT_SOCIAL_ACCOUNTS, getSocialAccounts } from "@/lib/socialAccounts";
import { ALERT_KIND_LABELS, SOURCE_LABELS } from "@/components/monitor/monitorMeta";

const NOW = new Date("2026-12-16T12:00:00.000Z");
const NOW_MS = NOW.getTime();

type FetchImpl = (input: string, init?: RequestInit) => Promise<Response>;

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function xmlResponse(body: string, status = 200): Response {
  return new Response(body, { status, headers: { "content-type": "application/rss+xml" } });
}

/* -------------------------------------------------------------------------- */
/*  PetaBencana fixtures                                                      */
/* -------------------------------------------------------------------------- */

function floodFeature(overrides: Record<string, unknown> = {}) {
  return {
    type: "Feature",
    geometry: { type: "Point", coordinates: [106.8415, -6.4847] },
    properties: {
      pkey: "400240",
      created_at: "2026-12-16T10:42:59.648Z",
      source: "grasp",
      status: "confirmed",
      url: "865a6d9c-3027-442b-a5fd-0dcfc52ed7a0",
      image_url: "https://images.petabencana.id/865a6d9c.jpg",
      disaster_type: "flood",
      is_training: false,
      report_data: { report_type: "flood", flood_depth: 79 },
      tags: { city: "KOTA TANGERANG" },
      title: "",
      text: "Banjir setinggi lutut terjadi di kawasan Jembatan Total Persada Raya, Kecamatan Periuk.",
      ...overrides,
    },
  };
}

function pbPayload(features: unknown[]): unknown {
  return { statusCode: 200, result: { type: "FeatureCollection", features } };
}

describe("PetaBencana parsing", () => {
  it("maps a flood report into a monitor alert with depth, photo, and place", () => {
    const alerts = parsePetabencanaReports(pbPayload([floodFeature()]));
    expect(alerts).toHaveLength(1);
    const alert = alerts[0];
    expect(alert).toMatchObject({
      id: "pb-400240",
      source: "petabencana",
      type: "banjir",
      severity: "high",
      city: "Kota Tangerang",
      street: "",
      sourceLabel: "PetaBencana",
      imageUrl: "https://images.petabencana.id/865a6d9c.jpg",
      occurredAt: "2026-12-16T10:42:59.648Z",
    });
    expect(alert.lat).toBeCloseTo(-6.4847, 4);
    expect(alert.lng).toBeCloseTo(106.8415, 4);
    expect(alert.description).toContain("Kedalaman air ±79 cm.");
    expect(alert.description).toContain("Jembatan Total Persada Raya");
    expect(alert.title).toBeUndefined();
    expect(alert.locationApproximate).toBeUndefined();
  });

  it("skips training rows, out-of-bbox points, non-point geometry, and undated reports", () => {
    const alerts = parsePetabencanaReports(
      pbPayload([
        floodFeature({ pkey: "1", is_training: true }),
        { ...floodFeature({ pkey: "2" }), geometry: { type: "Point", coordinates: [110.4, -7.5] } },
        { ...floodFeature({ pkey: "3" }), geometry: { type: "LineString", coordinates: [[106.8, -6.2], [106.9, -6.3]] } },
        floodFeature({ pkey: "4", created_at: "not-a-date" }),
        floodFeature({ pkey: "5", created_at: "" }),
        "not-a-feature",
        null,
        floodFeature({ pkey: "ok" }),
      ]),
    );
    expect(alerts.map((alert) => alert.id)).toEqual(["pb-ok"]);
  });

  it("derives severity from flood depth and handles missing depth", () => {
    const depths: Array<[number | null, string]> = [
      [20, "low"],
      [30, "medium"],
      [69, "medium"],
      [70, "high"],
      [null, "medium"],
    ];
    for (const [depth, expected] of depths) {
      const [alert] = parsePetabencanaReports(
        pbPayload([
          floodFeature({
            pkey: `d-${String(depth)}`,
            report_data: depth === null ? {} : { report_type: "flood", flood_depth: depth },
          }),
        ]),
      );
      expect(alert.severity, `depth ${String(depth)}`).toBe(expected);
    }
  });

  it("maps non-flood disasters to 'lainnya' with a readable fallback description", () => {
    const [quake] = parsePetabencanaReports(
      pbPayload([
        floodFeature({
          pkey: "q1",
          disaster_type: "earthquake",
          report_data: {},
          text: "",
          image_url: "",
        }),
      ]),
    );
    expect(quake.type).toBe("lainnya");
    expect(quake.severity).toBe("high");
    expect(quake.description).toBe("Warga melaporkan gempa bumi melalui PetaBencana.id.");
    expect(quake.imageUrl).toBeUndefined();
  });

  it("accepts the TopoJSON shape and deduplicates pkeys", () => {
    const topo = {
      statusCode: 200,
      result: {
        type: "Topology",
        objects: {
          output: {
            type: "GeometryCollection",
            geometries: [
              {
                type: "Point",
                coordinates: [106.9, -6.2],
                properties: {
                  ...floodFeature().properties,
                  pkey: "777",
                  created_at: "2026-12-16T09:00:00.000Z",
                },
              },
              {
                type: "Point",
                coordinates: [106.9, -6.2],
                properties: {
                  ...floodFeature().properties,
                  pkey: "777",
                  created_at: "2026-12-16T09:00:00.000Z",
                },
              },
            ],
          },
        },
      },
    };
    const alerts = parsePetabencanaReports(topo);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].id).toBe("pb-777");
    expect(alerts[0].city).toBe("Kota Tangerang");
  });

  it("orders newest first and rejects payloads that are not PetaBencana responses", () => {
    const alerts = parsePetabencanaReports(
      pbPayload([
        floodFeature({ pkey: "old", created_at: "2026-12-16T08:00:00.000Z" }),
        floodFeature({ pkey: "new", created_at: "2026-12-16T11:00:00.000Z" }),
      ]),
    );
    expect(alerts.map((alert) => alert.id)).toEqual(["pb-new", "pb-old"]);

    expect(() => parsePetabencanaReports(null)).toThrow();
    expect(() => parsePetabencanaReports({})).toThrow();
    expect(() => parsePetabencanaReports({ result: {} })).toThrow();
    expect(() => parsePetabencanaReports({ result: { objects: { output: {} } } })).toThrow();
    // Waze-shaped payloads are not PetaBencana responses.
    expect(() => parsePetabencanaReports({ alerts: { features: [] } })).toThrow();
  });
});

describe("PetaBencana fetching and caching", () => {
  beforeEach(() => {
    resetPetabencanaCacheForTests();
  });

  it("fetches the public API with a user agent, then caches for two minutes", async () => {
    const fetchImpl = vi.fn<FetchImpl>(async () => jsonResponse(pbPayload([floodFeature()])));
    const first = await getPetabencanaFeed({ now: NOW, fetchImpl });
    expect(first.status).toMatchObject({ status: "active", configured: true, count: 1 });
    expect(first.status.lastFetchedAt).toBe(NOW.toISOString());
    expect(first.status.message).toContain("PetaBencana aktif");
    expect(first.alerts).toHaveLength(1);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toContain("api.petabencana.id/reports");
    expect(url).toContain("geoformat=geojson");
    expect((init?.headers as Record<string, string>)["User-Agent"]).toContain("RuteKita");

    const cached = await getPetabencanaFeed({ now: new Date(NOW_MS + 60_000), fetchImpl });
    expect(cached.status.status).toBe("active");
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    await getPetabencanaFeed({ now: new Date(NOW_MS + 125_000), fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("reports an error without stale data when the first fetch fails", async () => {
    const error = await getPetabencanaFeed({
      now: NOW,
      fetchImpl: vi.fn<FetchImpl>(async () => jsonResponse({}, 503)),
    });
    expect(error.status).toMatchObject({
      status: "error",
      configured: true,
      count: 0,
      lastFetchedAt: null,
    });
    expect(error.alerts).toEqual([]);
    expect(error.status.message).toContain("gagal dimuat");
  });

  it("keeps the last good alerts when a later refresh fails and retries after the error TTL", async () => {
    let mode: "ok" | "fail" = "ok";
    const fetchImpl = vi.fn<FetchImpl>(async () => {
      if (mode === "fail") throw new Error("offline");
      return jsonResponse(pbPayload([floodFeature()]));
    });
    await getPetabencanaFeed({ now: NOW, fetchImpl });
    mode = "fail";

    const failed = await getPetabencanaFeed({ now: new Date(NOW_MS + 150_000), fetchImpl });
    expect(failed.status).toMatchObject({ status: "error", count: 1 });
    expect(failed.status.message).toContain("data terakhir");
    expect(failed.alerts.map((alert) => alert.id)).toEqual(["pb-400240"]);
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    // Inside the 30 s error window nothing is refetched.
    await getPetabencanaFeed({ now: new Date(NOW_MS + 165_000), fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    await getPetabencanaFeed({ now: new Date(NOW_MS + 185_000), fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });
});

/* -------------------------------------------------------------------------- */
/*  News RSS fixtures                                                         */
/* -------------------------------------------------------------------------- */

const FEED_A: NewsFeedSource = { id: "a", label: "Media A", url: "https://a.test/rss" };
const FEED_B: NewsFeedSource = { id: "b", label: "Media B", url: "https://b.test/rss" };

function rssItemXml(item: {
  title: string;
  link?: string;
  pubDate?: string;
  description?: string;
  cdataTitle?: boolean;
  cdataDescription?: boolean;
}): string {
  const title = item.cdataTitle
    ? `<![CDATA[${item.title}]]>`
    : item.title;
  const description = item.cdataDescription
    ? `<![CDATA[${item.description ?? ""}]]>`
    : (item.description ?? "");
  return `<item><title>${title}</title><link>${item.link ?? ""}</link><pubDate>${item.pubDate ?? ""}</pubDate><description>${description}</description></item>`;
}

function rssXml(items: string[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Test</title>${items.join("")}</channel></rss>`;
}

function makeItem(overrides: Partial<RawRssItem> = {}): RawRssItem {
  return {
    title: "Jalan Puri Mutiara Cilandak Banjir 50 Cm, Banyak Motor Mogok",
    link: "https://jakarta.tribunnews.com/jakarta/448707/jalan-puri-mutiara-cilandak-banjir",
    pubDate: "Wed, 16 Dec 2026 18:00:00 +0700",
    description: "Genangan merendam ruas jalan dan membuat sejumlah motor mogok.",
    ...overrides,
  };
}

describe("news RSS parsing", () => {
  it("reads CDATA, strips HTML, decodes entities, and drops unusable items", () => {
    const xml = rssXml([
      rssItemXml({
        title: "Banjir &amp; Longsor Rendam Depok",
        cdataTitle: true,
        link: "https://news.example/a",
        pubDate: "Wed, 16 Dec 2026 19:00:00 +0700",
        description: `<img src="https://cdn.example/x.jpg" /> Air setinggi 50 cm merendam jalan.`,
        cdataDescription: true,
      }),
      rssItemXml({
        title: "Harga &amp; Tarif Naik &#8217;2027&#8217;",
        link: "https://news.example/b",
        pubDate: "Wed, 16 Dec 2026 18:00:00 +0700",
        description: "Isi berita",
      }),
      rssItemXml({ title: "Tautan tidak aman", link: "javascript:alert(1)", pubDate: "Wed, 16 Dec 2026 18:00:00 +0700" }),
      rssItemXml({ title: "Tanpa tautan", link: "", pubDate: "Wed, 16 Dec 2026 18:00:00 +0700" }),
    ]);
    const items = parseRssItems(xml);
    expect(items).toHaveLength(2);
    expect(items[0].title).toBe("Banjir & Longsor Rendam Depok");
    expect(items[0].description).toBe("Air setinggi 50 cm merendam jalan.");
    expect(items[1].title).toBe("Harga & Tarif Naik ’2027’");
    expect(items[1].description).toBe("Isi berita");
    expect(parseRssItems("<html>not a feed</html>")).toEqual([]);
  });
});

describe("news classification and location", () => {
  it("classifies incident types in priority order", () => {
    expect(classifyNewsType("Banjir Rendam 5 RT di Jakarta Selatan")).toBe("banjir");
    expect(classifyNewsType("Kecelakaan Lalu Lintas di Tol Jagorawi, Macet Panjang")).toBe("kecelakaan");
    expect(classifyNewsType("Jalan Ditutup Akibat Pohon Tumbang di Depok")).toBe("penutupan");
    expect(classifyNewsType("Stasiun MRT Setiabudi Sempat Gangguan Listrik")).toBe("gangguan-transit");
    expect(classifyNewsType("Arus Lalu Lintas Padat Merayap di Cawang")).toBe("macet");
    expect(classifyNewsType("Magma Indonesia Kini Bisa Deteksi Lokasi Rawan Bencana")).toBeNull();
    expect(classifyNewsType("Pemprov Jateng Usulkan Lahan Sekolah Rakyat di Salatiga")).toBeNull();
  });

  it("approximates Jabodetabek locations from hubs, sub-cities, and cities", () => {
    const cilandak = approximateLocation("Banjir di Jalan Puri Mutiara Cilandak");
    expect(cilandak).toMatchObject({ street: "Lebak Bulus", city: "Jakarta" });
    expect(cilandak?.lat).toBeCloseTo(-6.289, 3);

    const setiabudi = approximateLocation("Stasiun MRT Setiabudi Sempat Gangguan Listrik");
    expect(setiabudi).toMatchObject({ street: "", city: "Setiabudi" });
    expect(setiabudi?.lat).toBeLessThan(-6.1);
    expect(setiabudi?.lat).toBeGreaterThan(-6.3);

    expect(approximateLocation("Banjir di Kota Tangerang")).toMatchObject({ city: "Tangerang", lat: -6.1783 });
    expect(approximateLocation("Kemacetan di BSD")).toMatchObject({ city: "BSD", lat: -6.302 });
    expect(approximateLocation("Banjir di Jakarta Selatan")).toMatchObject({ city: "Jakarta Selatan", lat: -6.2615 });

    expect(approximateLocation("Berita nasional tanpa lokasi")).toBeNull();
    expect(approximateLocation("Pemprov Jateng di Salatiga dan Demak")).toBeNull();
  });

  it("converts an RSS headline into a news alert with where, when, and source", () => {
    const alert = newsItemToAlert(makeItem(), FEED_A, NOW_MS);
    expect(alert).not.toBeNull();
    expect(alert).toMatchObject({
      source: "news",
      type: "banjir",
      severity: "medium",
      city: "Jakarta",
      street: "Lebak Bulus",
      sourceLabel: "Media A",
      url: "https://jakarta.tribunnews.com/jakarta/448707/jalan-puri-mutiara-cilandak-banjir",
      locationApproximate: true,
    });
    expect(alert?.id).toMatch(/^news-[0-9a-f]{8}$/);
    expect(alert?.occurredAt).toBe(new Date("Wed, 16 Dec 2026 18:00:00 +0700").toISOString());
    expect(alert?.title).toBe("Jalan Puri Mutiara Cilandak Banjir 50 Cm, Banyak Motor Mogok");
    expect(alert?.description).toBe("Genangan merendam ruas jalan dan membuat sejumlah motor mogok.");
  });

  it("flags fatal headlines as high severity and falls back to the snippet for a missing location", () => {
    const fatal = newsItemToAlert(
      makeItem({
        title: "Kecelakaan Beruntun Tewaskan 2 Orang di Tol Jagorawi, Bogor",
        description: "Polisi masih menyelidiki penyebab kecelakaan.",
      }),
      FEED_A,
      NOW_MS,
    );
    expect(fatal).toMatchObject({ type: "kecelakaan", severity: "high", city: "Bogor", street: "" });

    const fromSnippet = newsItemToAlert(
      makeItem({
        title: "Banjir Rendam Ratusan Rumah Warga",
        description: "Banjir merendam permukiman di Depok sejak dini hari.",
      }),
      FEED_A,
      NOW_MS,
    );
    expect(fromSnippet).toMatchObject({ type: "banjir", city: "Depok", street: "" });
  });

  it("drops items that are stale, future-dated, off-topic, unrelated to Jabodetabek, or duplicated text", () => {
    expect(newsItemToAlert(makeItem({ pubDate: "Tue, 15 Dec 2026 10:00:00 +0700" }), FEED_A, NOW_MS)).toBeNull();
    expect(newsItemToAlert(makeItem({ pubDate: "Thu, 17 Dec 2026 10:00:00 +0700" }), FEED_A, NOW_MS)).toBeNull();
    expect(newsItemToAlert(makeItem({ pubDate: "" }), FEED_A, NOW_MS)).toBeNull();
    expect(newsItemToAlert(makeItem({ title: "Harga Emas Naik Tipis di Jakarta" }), FEED_A, NOW_MS)).toBeNull();
    expect(
      newsItemToAlert(
        makeItem({ title: "Banjir Rendam Ratusan Rumah di Semarang", description: "Air merendam permukiman." }),
        FEED_A,
        NOW_MS,
      ),
    ).toBeNull();

    const sameText = newsItemToAlert(
      makeItem({ description: "Jalan Puri Mutiara Cilandak Banjir 50 Cm, Banyak Motor Mogok" }),
      FEED_A,
      NOW_MS,
    );
    expect(sameText?.description).toBe("");
  });
});

describe("news feed fetching and caching", () => {
  beforeEach(() => {
    resetNewsFeedCacheForTests();
  });

  it("merges feeds, dedupes identical headlines, and reports partial failures", async () => {
    const shared = "Banjir di Depok Rendam 30 Rumah Warga";
    const feedA = rssXml([
      rssItemXml({
        title: shared,
        link: "https://a.test/1",
        pubDate: "Wed, 16 Dec 2026 18:00:00 +0700",
        description: "Air merendam permukiman.",
        cdataTitle: true,
        cdataDescription: true,
      }),
    ]);
    const fetchImpl = vi.fn<FetchImpl>(async (url) => {
      if (url === FEED_A.url) return xmlResponse(feedA);
      throw new Error("down");
    });

    const result = await getNewsFeed({ now: NOW, fetchImpl, feeds: [FEED_A, FEED_B] });
    expect(result.status).toMatchObject({ status: "active", configured: true, count: 1 });
    expect(result.status.message).toContain("1/2 media");
    expect(result.status.message).toContain("Media B gagal");
    expect(result.alerts.map((alert) => alert.sourceLabel)).toEqual(["Media A"]);

    // Second call inside the TTL does not hit the network again.
    await getNewsFeed({ now: new Date(NOW_MS + 60_000), fetchImpl, feeds: [FEED_A, FEED_B] });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("dedupes the same headline across two feeds", async () => {
    const headline = "Kecelakaan di Tol Jakarta-Cikampek, Bekasi";
    const xml = rssXml([
      rssItemXml({
        title: headline,
        link: "https://feed.test/story",
        pubDate: "Wed, 16 Dec 2026 18:00:00 +0700",
        description: "Kecelakaan melibatkan dua kendaraan.",
      }),
    ]);
    const fetchImpl = vi.fn<FetchImpl>(async () => xmlResponse(xml));
    const result = await getNewsFeed({ now: NOW, fetchImpl, feeds: [FEED_A, FEED_B] });
    expect(result.status.status).toBe("active");
    expect(result.alerts).toHaveLength(1);
    expect(result.alerts[0]).toMatchObject({ sourceLabel: "Media A", type: "kecelakaan", city: "Bekasi" });
  });

  it("returns an error status when every feed fails, then retries after the short error TTL", async () => {
    let calls = 0;
    const fetchImpl = vi.fn<FetchImpl>(async () => {
      calls += 1;
      return calls === 1 ? jsonResponse({}, 500) : xmlResponse("<html>bukan rss</html>");
    });
    const failed = await getNewsFeed({ now: NOW, fetchImpl, feeds: [FEED_A] });
    expect(failed.status).toMatchObject({ status: "error", configured: true, count: 0, lastFetchedAt: null });
    expect(failed.status.message).toContain("gagal dimuat");

    // Inside the 30 s error window the failure is cached.
    await getNewsFeed({ now: new Date(NOW_MS + 20_000), fetchImpl, feeds: [FEED_A] });
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    await getNewsFeed({ now: new Date(NOW_MS + 35_000), fetchImpl, feeds: [FEED_A] });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("keeps the last good alerts when a refresh fails", async () => {
    let mode: "ok" | "fail" = "ok";
    const xml = rssXml([
      rssItemXml({
        title: "Banjir di Bekasi Rendam Perumahan",
        link: "https://a.test/flood",
        pubDate: "Wed, 16 Dec 2026 18:00:00 +0700",
        description: "Genangan setinggi lutut.",
      }),
    ]);
    const fetchImpl = vi.fn<FetchImpl>(async () => {
      if (mode === "fail") throw new Error("offline");
      return xmlResponse(xml);
    });
    await getNewsFeed({ now: NOW, fetchImpl, feeds: [FEED_A] });
    mode = "fail";

    const stale = await getNewsFeed({ now: new Date(NOW_MS + 150_000), fetchImpl, feeds: [FEED_A] });
    expect(stale.status).toMatchObject({ status: "error", count: 1 });
    expect(stale.status.message).toContain("data terakhir");
    expect(stale.alerts).toHaveLength(1);
  });
});

/* -------------------------------------------------------------------------- */
/*  Snapshot integration                                                      */
/* -------------------------------------------------------------------------- */

describe("monitor snapshot with external feeds", () => {
  let workDir = "";

  beforeEach(async () => {
    resetMonitorWazeCacheForTests();
    resetPetabencanaCacheForTests();
    resetNewsFeedCacheForTests();
    workDir = await mkdtemp(path.join(tmpdir(), "rutekita-p10-"));
    process.env.RUTEKITA_DATA_FILE = path.join(workDir, "store.json");
    delete process.env.WAZE_FEED_URL;
    delete process.env.WAZE_FEED_TOKEN;
    resetMonitorWazeCacheForTests();
  });

  afterEach(async () => {
    delete process.env.RUTEKITA_DATA_FILE;
    resetMonitorWazeCacheForTests();
    resetPetabencanaCacheForTests();
    resetNewsFeedCacheForTests();
    await rm(workDir, { recursive: true, force: true });
  });

  it("merges PetaBencana and news alerts behind the current time and reports both sources", async () => {
    const detikRss = rssXml([
      rssItemXml({
        title: "Banjir Rendam Permukiman di Depok",
        link: "https://news.detik.com/berita/d-1/banjir-depok",
        pubDate: "Wed, 16 Dec 2026 18:00:00 +0700",
        description: "Air merendam rumah warga.",
      }),
    ]);
    const fetchImpl = vi.fn<FetchImpl>(async (url) => {
      if (url.startsWith("https://api.petabencana.id/")) {
        return jsonResponse(pbPayload([floodFeature()]));
      }
      if (url === "https://news.detik.com/rss") return xmlResponse(detikRss);
      throw new Error("feed down");
    });

    const snapshot = await getMonitorSnapshot(null, NOW, { fetchImpl });
    expect(snapshot.sources.wazeFeed).toMatchObject({ status: "not-configured" });
    expect(snapshot.sources.petabencana).toMatchObject({ status: "active", configured: true, count: 1 });
    expect(snapshot.sources.news).toMatchObject({ status: "active", configured: true, count: 1 });
    expect(snapshot.sources.news.message).toContain("1/6 media");

    // Flood report is 10:42Z, Detik item is 11:00Z -> newest first.
    expect(snapshot.autoAlerts.map((alert) => alert.source)).toEqual(["news", "petabencana"]);
    expect(snapshot.autoAlerts[0]).toMatchObject({ sourceLabel: "Detik", city: "Depok", locationApproximate: true });
    expect(snapshot.autoAlerts[1]).toMatchObject({ id: "pb-400240", sourceLabel: "PetaBencana" });
  });
});

/* -------------------------------------------------------------------------- */
/*  Social accounts + labels                                                  */
/* -------------------------------------------------------------------------- */

describe("official X account list", () => {
  it("ships the verified default handles", () => {
    expect(DEFAULT_SOCIAL_ACCOUNTS.map((account) => account.handle)).toEqual([
      "TMCPoldaMetro",
      "CommuterLine",
      "PTJASAMARGA",
      "BPBDJakarta",
      "dishubjakarta",
      "PTTransjakarta",
    ]);
    expect(getSocialAccounts("")).toEqual(DEFAULT_SOCIAL_ACCOUNTS);
  });

  it("parses the SOCIAL_X_ACCOUNTS override and skips invalid or duplicate handles", () => {
    const accounts = getSocialAccounts("TMCPoldaMetro, some_user: Kontributor, bad handle!, tmcpoldametro: dup, @nope");
    expect(accounts).toEqual([
      { handle: "TMCPoldaMetro", label: "TMC Polda Metro Jaya" },
      { handle: "some_user", label: "Kontributor" },
    ]);
    expect(getSocialAccounts("TMCPoldaMetro: TMC Resmi")).toEqual([
      { handle: "TMCPoldaMetro", label: "TMC Resmi" },
    ]);
    expect(getSocialAccounts("tidak valid, !!!")).toEqual(DEFAULT_SOCIAL_ACCOUNTS);
  });
});

describe("monitor source labels", () => {
  it("labels the new sources for filters and alert cards", () => {
    expect(SOURCE_LABELS.petabencana).toBe("PetaBencana");
    expect(SOURCE_LABELS.news).toBe("Berita");
    expect(ALERT_KIND_LABELS["waze-feed"]).toBe("Otomatis");
    expect(ALERT_KIND_LABELS.petabencana).toBe("Laporan warga");
    expect(ALERT_KIND_LABELS.news).toBe("Berita");
  });
});
