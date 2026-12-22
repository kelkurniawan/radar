import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  addressFromNominatim,
  addressFromPhoton,
  addressFromTomtom,
  formatAddress,
  hasAddressParts,
  parseIndonesianQuery,
  parseRtRw,
} from "@/lib/address/indonesian";
import { searchPlacesRemote, matchesQuery } from "@/lib/server/geocode";
import { searchNominatim } from "@/lib/server/nominatim";
import { resetTomtomSearchStateForTests } from "@/lib/server/tomtomSearch";
import type { IndonesianAddress } from "@/types/commute";

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** Real Nominatim payloads, trimmed to the fields the mapper reads. */
const TEUKU_UMAR_24 = {
  osm_type: "node",
  osm_id: 9697245246,
  lat: "-6.1906859",
  lon: "106.8327741",
  category: "place",
  type: "house",
  name: "",
  display_name:
    "24, Jalan Teuku Umar, RW 01, Gondangdia, Menteng, Jakarta Pusat, Daerah Khusus Ibukota Jakarta, 10350, Indonesia",
  address: {
    house_number: "24",
    road: "Jalan Teuku Umar",
    city_block: "RW 01",
    village: "Gondangdia",
    suburb: "Menteng",
    city: "Jakarta Pusat",
    postcode: "10350",
    country: "Indonesia",
  },
};

const GATOT_SUBROTO = {
  osm_type: "way",
  osm_id: 1107826782,
  lat: "-6.2339729",
  lon: "106.8225039",
  category: "highway",
  type: "trunk",
  name: "Jalan Jenderal Gatot Subroto",
  display_name:
    "Jalan Jenderal Gatot Subroto, RW 01, Kuningan Barat, Mampang Prapatan, Jakarta Selatan, Daerah Khusus Ibukota Jakarta, 12950, Indonesia",
  address: {
    road: "Jalan Jenderal Gatot Subroto",
    city_block: "RW 01",
    village: "Kuningan Barat",
    suburb: "Mampang Prapatan",
    city_district: "Jakarta Selatan",
    city: "Daerah Khusus Ibukota Jakarta",
    postcode: "12950",
    country: "Indonesia",
  },
};

const CIBINONG = {
  osm_type: "way",
  osm_id: 700691277,
  lat: "-6.4531091",
  lon: "106.8544451",
  category: "highway",
  type: "trunk",
  name: "Jalan Raya Bogor",
  display_name: "Jalan Raya Bogor, Pabuaran, Cibinong, Bogor, Jawa Barat, 16916, Indonesia",
  address: {
    road: "Jalan Raya Bogor",
    village: "Pabuaran",
    town: "Cibinong",
    county: "Bogor",
    state: "Jawa Barat",
    postcode: "16916",
    country: "Indonesia",
  },
};

const SUKAMAJU_BARU = {
  osm_type: "way",
  osm_id: 566892153,
  lat: "-6.3943790",
  lon: "106.8703588",
  category: "highway",
  type: "residential",
  name: "Jalan Gatot Subroto",
  display_name:
    "Jalan Gatot Subroto, Kelurahan Sukamaju Baru, Tapos, Depok, Jawa Barat, 16416, Indonesia",
  address: {
    road: "Jalan Gatot Subroto",
    suburb: "Kelurahan Sukamaju Baru",
    city_district: "Tapos",
    city: "Depok",
    state: "Jawa Barat",
    postcode: "16416",
    country: "Indonesia",
  },
};

function photonFeature(
  name: string,
  lat: number,
  lng: number,
  extra: Record<string, unknown> = {},
) {
  return {
    geometry: { coordinates: [lng, lat] },
    properties: { name, city: "Jakarta", countrycode: "ID", osm_id: 1, osm_type: "W", ...extra },
  };
}

interface StubOptions {
  photon?: (url: URL) => Response | Promise<Response>;
  nominatim?: (url: URL) => Response | Promise<Response>;
  tomtom?: (url: URL) => Response | Promise<Response>;
  onCall?: (url: URL, init?: RequestInit) => void;
}

function stubFetch(options: StubOptions): typeof fetch {
  const impl = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    options.onCall?.(url, init);
    if (url.hostname === "photon.komoot.io") {
      if (!options.photon) throw new Error("photon offline");
      return options.photon(url);
    }
    if (url.hostname === "nominatim.openstreetmap.org") {
      if (!options.nominatim) throw new Error("nominatim offline");
      return options.nominatim(url);
    }
    if (url.hostname === "api.tomtom.com") {
      if (!options.tomtom) throw new Error("tomtom offline");
      return options.tomtom(url);
    }
    throw new Error(`Unexpected request: ${url}`);
  };
  return impl as typeof fetch;
}

/** Both geocoders keep their cache and the Nominatim throttle on globalThis. */
function resetGeocoderState(): void {
  const globals = globalThis as {
    __radarGeocodeCache?: unknown;
    __radarNominatim?: unknown;
  };
  delete globals.__radarGeocodeCache;
  delete globals.__radarNominatim;
  resetTomtomSearchStateForTests();
}

describe("Indonesian query parsing", () => {
  it("splits the house number and normalizes the street prefix", () => {
    expect(parseIndonesianQuery("Jl. Swadaya Dalam No. 24")).toEqual({
      street: "Jalan Swadaya Dalam",
      houseNumber: "24",
      nominatimQuery: "Jalan Swadaya Dalam 24",
      variants: ["Jalan Swadaya Dalam 24", "Jalan Swadaya Dalam", "Swadaya Dalam"],
    });

    expect(parseIndonesianQuery("  jln   swadaya   dalam  no.24 ")).toEqual({
      street: "Jalan swadaya dalam",
      houseNumber: "24",
      nominatimQuery: "Jalan swadaya dalam 24",
      variants: ["Jalan swadaya dalam 24", "Jalan swadaya dalam", "swadaya dalam"],
    });

    expect(parseIndonesianQuery("Jalan Swadaya Dalam Nomor 24A").houseNumber).toBe("24A");
  });

  it("reads a trailing bare number as the house number", () => {
    const parsed = parseIndonesianQuery("Jl. Teuku Umar 24");
    expect(parsed.houseNumber).toBe("24");
    expect(parsed.street).toBe("Jalan Teuku Umar");
    expect(parsed.nominatimQuery).toBe("Jalan Teuku Umar 24");
  });

  it("keeps a plain place name untouched and does not invent variants", () => {
    expect(parseIndonesianQuery("Cibubur Junction")).toEqual({
      street: "Cibubur Junction",
      nominatimQuery: "Cibubur Junction",
      variants: ["Cibubur Junction"],
    });
    // A number inside the street name is part of the street, not a house number.
    expect(parseIndonesianQuery("Jalan Swadaya 2 Dalam").houseNumber).toBeUndefined();
  });

  it("keeps the area context around the house number", () => {
    const parsed = parseIndonesianQuery("Jl. Teuku Umar No. 24, Menteng");
    expect(parsed.street).toBe("Jalan Teuku Umar, Menteng");
    expect(parsed.nominatimQuery).toBe("Jalan Teuku Umar 24, Menteng");
  });
});

describe("RT/RW parsing", () => {
  it("normalizes every OSM spelling to two digits", () => {
    expect(parseRtRw("RW 06")).toEqual({ rt: undefined, rw: "06" });
    expect(parseRtRw("RT 03/RW 02")).toEqual({ rt: "03", rw: "02" });
    expect(parseRtRw("RT. 3 RW. 2")).toEqual({ rt: "03", rw: "02" });
    expect(parseRtRw("rt 12")).toEqual({ rt: "12", rw: undefined });
  });

  it("returns nothing for a plain neighbourhood name", () => {
    expect(parseRtRw("Pabaton")).toEqual({ rt: undefined, rw: undefined });
    expect(parseRtRw(undefined)).toEqual({});
  });
});

describe("Nominatim address mapping", () => {
  it("maps a Jakarta house to the full hierarchy", () => {
    const address = addressFromNominatim(TEUKU_UMAR_24.address);
    expect(address).toEqual({
      street: "Jalan Teuku Umar",
      houseNumber: "24",
      rt: undefined,
      rw: "01",
      kelurahan: "Gondangdia",
      kecamatan: "Menteng",
      kabupaten: "Jakarta Pusat",
      provinsi: undefined,
      postcode: "10350",
      approximate: undefined,
      source: "nominatim",
      rtRwSource: "osm",
    });
  });

  it("reads city_district as the kota when city is the DKI province", () => {
    const address = addressFromNominatim(GATOT_SUBROTO.address);
    expect(address.kabupaten).toBe("Jakarta Selatan");
    expect(address.kecamatan).toBe("Mampang Prapatan");
    expect(address.kelurahan).toBe("Kuningan Barat");
    expect(address.provinsi).toBe("DKI Jakarta");
  });

  it("reads county as the kabupaten and town as the kecamatan", () => {
    const address = addressFromNominatim(CIBINONG.address);
    expect(address.kelurahan).toBe("Pabuaran");
    expect(address.kecamatan).toBe("Cibinong");
    expect(address.kabupaten).toBe("Kab. Bogor");
    expect(address.provinsi).toBe("Jawa Barat");
  });

  it("treats a suburb labelled " + '"Kelurahan …"' + " as the kelurahan", () => {
    const address = addressFromNominatim(SUKAMAJU_BARU.address);
    expect(address.kelurahan).toBe("Sukamaju Baru");
    expect(address.kecamatan).toBe("Tapos");
    expect(address.kabupaten).toBe("Depok");
  });

  it("flags an approximate match when the typed house number is missing", () => {
    expect(addressFromNominatim(GATOT_SUBROTO.address, "24").approximate).toBe(true);
    expect(addressFromNominatim(TEUKU_UMAR_24.address, "24").approximate).toBeUndefined();
    expect(addressFromNominatim(TEUKU_UMAR_24.address).approximate).toBeUndefined();
  });
});

describe("Photon address mapping", () => {
  it("builds a best-effort address from the Photon properties", () => {
    const address = addressFromPhoton({
      type: "house",
      name: "Gereja St. Fransiskus Asisi Tebet",
      street: "Jalan H. Ramli",
      housenumber: "No.24",
      locality: "RW 03",
      district: "Tebet",
      city: "DKI Jakarta",
      state: "Jawa",
      postcode: "10340",
    });
    expect(address).toMatchObject({
      street: "Jalan H. Ramli",
      houseNumber: "24",
      rw: "03",
      kecamatan: "Tebet",
      kabupaten: "DKI Jakarta",
      postcode: "10340",
      source: "photon",
      rtRwSource: "osm",
    });
    expect(address.approximate).toBeUndefined();
  });

  it("uses the feature name as the street for street results", () => {
    const address = addressFromPhoton({
      type: "street",
      name: "Jalan Swadaya 2 Dalam",
      district: "Jatiranggon",
      city: "Bekasi",
      state: "Jawa Barat",
      postcode: "17432",
    });
    expect(address.street).toBe("Jalan Swadaya 2 Dalam");
    expect(address.kecamatan).toBe("Jatiranggon");
    expect(address.kabupaten).toBe("Bekasi");
    expect(address.provinsi).toBe("Jawa Barat");
    expect(address.approximate).toBeUndefined();
  });

  it("marks a street-only result as approximate for a typed house number", () => {
    const address = addressFromPhoton({ type: "street", name: "Jalan Gatot Subroto" }, "24");
    expect(address.approximate).toBe(true);
  });
});

describe("TomTom address mapping", () => {
  it("maps TomTom address components into the Indonesian hierarchy", () => {
    const address = addressFromTomtom(
      {
        streetName: "Jalan Teuku Umar",
        streetNumber: "24",
        municipalitySubdivision: "Gondangdia",
        municipality: "Jakarta Pusat",
        countrySubdivision: "DKI Jakarta",
        postalCode: "10350",
      },
      "24",
    );
    expect(address).toEqual({
      street: "Jalan Teuku Umar",
      houseNumber: "24",
      kelurahan: "Gondangdia",
      kabupaten: "Jakarta Pusat",
      provinsi: "DKI Jakarta",
      postcode: "10350",
      approximate: undefined,
      source: "tomtom",
    });
    expect(addressFromTomtom({ streetName: "Jalan Gatot Subroto" }, "24").approximate).toBe(true);
  });
});

describe("address formatting", () => {
  const full: IndonesianAddress = {
    street: "Jalan Teuku Umar",
    houseNumber: "24",
    rt: "01",
    rw: "05",
    kelurahan: "Gondangdia",
    kecamatan: "Menteng",
    kabupaten: "Jakarta Pusat",
    provinsi: "DKI Jakarta",
    postcode: "10350",
    source: "nominatim",
    rtRwSource: "osm",
  };

  it("renders the whole hierarchy on one line", () => {
    expect(formatAddress(full)).toBe(
      "Jalan Teuku Umar No. 24, RT 01/RW 05, Kel. Gondangdia, Kec. Menteng, Jakarta Pusat, DKI Jakarta, 10350",
    );
  });

  it("skips the parts a source does not provide", () => {
    expect(formatAddress({ source: "manual", rt: "03" })).toBe("RT 03");
    expect(hasAddressParts({ source: "manual" })).toBe(false);
    expect(hasAddressParts(full)).toBe(true);
  });
});

describe("merged place search", () => {
  beforeEach(resetGeocoderState);

  it("sends the house-number query to Nominatim and the variants to Photon", async () => {
    const calls: Array<{ url: URL; init?: RequestInit }> = [];

    await searchPlacesRemote(
      "Jl. Teuku Umar No. 24",
      5,
      stubFetch({
        onCall: (url, init) => calls.push({ url, init }),
        photon: () => json({ features: [] }),
        nominatim: () => json([TEUKU_UMAR_24]),
      }),
    );

    const photonQueries = calls
      .filter((call) => call.url.hostname === "photon.komoot.io")
      .map((call) => call.url.searchParams.get("q"));
    expect(photonQueries).toEqual([
      "Jalan Teuku Umar 24",
      "Jalan Teuku Umar",
      "Teuku Umar",
    ]);

    const nominatim = calls.find((call) => call.url.hostname === "nominatim.openstreetmap.org");
    expect(nominatim?.url.searchParams.get("q")).toBe("Jalan Teuku Umar 24");
    expect(nominatim?.url.searchParams.get("format")).toBe("jsonv2");
    expect(nominatim?.url.searchParams.get("addressdetails")).toBe("1");
    expect(nominatim?.url.searchParams.get("namedetails")).toBe("1");
    expect(nominatim?.url.searchParams.get("countrycodes")).toBe("id");
    expect(nominatim?.url.searchParams.get("bounded")).toBe("0");
    expect(nominatim?.url.searchParams.get("viewbox")).toBe("94.8,6.2,141.2,-11.2");
    const headers = new Headers(nominatim?.init?.headers);
    expect(headers.get("user-agent")).toContain("RADAR/1.0");
    expect(headers.get("accept-language")).toBe("id");
  });

  it("merges live sources fast without Nominatim, dedupes, keeps Indonesia, and drops foreign hits", async () => {
    let nominatimCalls = 0;
    const { results, degraded } = await searchPlacesRemote(
      "Cibubur Junction",
      8,
      stubFetch({
        photon: () =>
          json({
            features: [
              photonFeature("Cibubur Junction", -6.3696045, 106.8941541, {
                osm_id: 508303805,
                osm_key: "shop",
                osm_value: "mall",
                street: "Jalan Jambore Raya",
                housenumber: "1",
                district: "Harjamukti",
                city: "Depok",
                state: "Jawa Barat",
              }),
              // Same name, ~14 m away.
              photonFeature("Cibubur Junction", -6.3696, 106.8942, { osm_id: 999 }),
              // Same name, ~2 km away.
              photonFeature("Cibubur Junction", -6.352, 106.8942, { osm_id: 998 }),
              // Outside Jabodetabek but still in Indonesia (Bandung).
              photonFeature("Cibubur Junction Bandung", -6.9175, 107.6191, {
                osm_id: 997,
                city: "Bandung",
                state: "Jawa Barat",
              }),
              // Outside Indonesia (Kuala Lumpur).
              photonFeature("Cibubur Junction KL", 3.139, 101.6869, {
                osm_id: 996,
                countrycode: "MY",
              }),
            ],
          }),
        nominatim: () => {
          nominatimCalls += 1;
          return json([]);
        },
      }),
    );

    expect(degraded).toBe(false);
    expect(nominatimCalls).toBe(0);
    expect(results).toHaveLength(3);
    expect(results.map((result) => result.name)).toEqual([
      "Cibubur Junction",
      "Cibubur Junction",
      "Cibubur Junction Bandung",
    ]);
    expect(results.every((result) => result.source === "osm")).toBe(true);
    expect(results[0].address).toMatchObject({
      source: "photon",
      street: "Jalan Jambore Raya",
      houseNumber: "1",
      kabupaten: "Depok",
    });
    expect(results[1].address?.source).toBe("photon");
    expect(results[2].province).toBe("Jawa Barat");
  });

  it("marks a street-only hit as approximate when a house number was typed", async () => {
    const { results } = await searchPlacesRemote(
      "Jl. Gatot Subroto No. 24",
      8,
      stubFetch({
        photon: () =>
          json({
            features: [
              photonFeature("Jalan Gatot Subroto", -6.394379, 106.8703588, {
                osm_id: 111,
                osm_key: "highway",
                osm_value: "residential",
                type: "street",
                district: "Tapos",
                city: "Depok",
                state: "Jawa Barat",
              }),
            ],
          }),
        nominatim: () => json([{ ...SUKAMAJU_BARU, name: "Jalan Gatot Subroto No. 24" }]),
      }),
    );

    const street = results.find((result) => result.address?.source === "photon");
    expect(street?.address?.approximate).toBe(true);
    const house = results.find((result) => result.address?.source === "nominatim");
    expect(house?.address?.approximate).toBe(true);
    expect(house?.name).toBe("Jalan Gatot Subroto No. 24");
  });

  it("answers a typed street through an OSM alternative name", async () => {
    const { results } = await searchPlacesRemote(
      "Jl. Swadaya Dalam No. 24",
      8,
      stubFetch({
        photon: () =>
          json({
            features: [
              photonFeature("Jalan Swadaya 2 Dalam", -6.3381891, 106.921941, {
                osm_id: 951932790,
                osm_key: "highway",
                osm_value: "residential",
                type: "street",
                district: "Jatiranggon",
                city: "Bekasi",
                state: "Jawa Barat",
              }),
            ],
          }),
        nominatim: () =>
          json([
            {
              osm_type: "way",
              osm_id: 487580436,
              lat: "-6.2403992",
              lon: "106.8710254",
              category: "highway",
              type: "residential",
              name: "Jalan Tanah Manisan",
              display_name:
                "Jalan Tanah Manisan, RW 06, Cipinang Cempedak, Jatinegara, Jakarta Timur, Daerah Khusus Ibukota Jakarta, 13340, Indonesia",
              namedetails: { name: "Jalan Tanah Manisan", alt_name: "Jalan Swadaya Dalam" },
              address: {
                road: "Jalan Tanah Manisan",
                city_block: "RW 06",
                village: "Cipinang Cempedak",
                suburb: "Jatinegara",
                city_district: "Jakarta Timur",
                city: "Daerah Khusus Ibukota Jakarta",
                postcode: "13340",
                country: "Indonesia",
              },
            },
          ]),
      }),
    );

    expect(results.map((result) => result.name)).toEqual([
      "Jalan Tanah Manisan",
      "Jalan Swadaya 2 Dalam",
    ]);
    expect(results[0].aliases).toContain("Jalan Swadaya Dalam");
    expect(results[0].address).toMatchObject({
      street: "Jalan Tanah Manisan",
      rw: "06",
      kelurahan: "Cipinang Cempedak",
      kecamatan: "Jatinegara",
      kabupaten: "Jakarta Timur",
      provinsi: "DKI Jakarta",
      postcode: "13340",
      approximate: true,
      source: "nominatim",
    });
    expect(matchesQuery(results[0], "Jl. Swadaya Dalam No. 24")).toBe(true);
  });

  it("puts the place that carries the typed street above a geocoder's other hit", async () => {
    const { results } = await searchPlacesRemote(
      "Jl. Gatot Subroto No. 24",
      8,
      stubFetch({
        photon: () =>
          json({
            features: [
              photonFeature("Jalan Gatot Subroto", -6.394379, 106.8703588, {
                osm_id: 111,
                osm_key: "highway",
                osm_value: "residential",
                type: "street",
                district: "Tapos",
                city: "Depok",
                state: "Jawa Barat",
              }),
            ],
          }),
        nominatim: () => json([CIBINONG]),
      }),
    );

    expect(results.map((result) => result.name)).toEqual([
      "Jalan Gatot Subroto",
      "Jalan Raya Bogor",
    ]);
  });

  it("is degraded only when neither source answers, and never throws", async () => {
    const nominatimOnly = await searchPlacesRemote(
      "Gatot Subroto",
      5,
      stubFetch({ nominatim: () => json([GATOT_SUBROTO]) }),
    );
    expect(nominatimOnly.degraded).toBe(false);
    expect(nominatimOnly.results).toHaveLength(1);

    const offline = await searchPlacesRemote("Menteng Offline", 5, stubFetch({}));
    expect(offline).toEqual({ results: [], degraded: true });

    const broken = await searchPlacesRemote(
      "Menteng Rusak",
      5,
      stubFetch({
        photon: () => json({ features: "nope" }),
        nominatim: () => json({ error: "nope" }),
      }),
    );
    expect(broken).toEqual({ results: [], degraded: false });
  });

  it("caches a merged result and does not call the geocoders again", async () => {
    let calls = 0;

    const fetchImpl = stubFetch({
      onCall: () => {
        calls += 1;
      },
      photon: () => json({ features: [photonFeature("Margonda", -6.376, 106.832)] }),
      nominatim: () => json([]),
    });

    const first = await searchPlacesRemote("Margonda", 5, fetchImpl);
    const second = await searchPlacesRemote("margonda", 5, fetchImpl);

    expect(second.results).toEqual(first.results);
    expect(calls).toBe(1);
  });
});

describe("TomTom place search", () => {
  const previousKey = process.env.TOMTOM_API_KEY;

  beforeEach(() => {
    resetGeocoderState();
    process.env.TOMTOM_API_KEY = "test-key";
  });

  it("queries Indonesia with Jabodetabek bias and maps cities and addresses", async () => {
    const calls: URL[] = [];
    const tomtomPayload = {
      results: [
        {
          type: "Geography",
          id: "city-bandung",
          entityType: "Municipality",
          position: { lat: -6.9175, lon: 107.6191 },
          address: {
            municipality: "Bandung",
            countrySubdivision: "Jawa Barat",
            countryCode: "ID",
            freeformAddress: "Bandung, Jawa Barat, Indonesia",
          },
        },
        {
          type: "Point Address",
          id: "addr-teuku",
          position: { lat: -6.1907, lon: 106.8328 },
          address: {
            streetName: "Jalan Teuku Umar",
            streetNumber: "24",
            municipalitySubdivision: "Gondangdia",
            municipality: "Jakarta Pusat",
            countrySubdivision: "DKI Jakarta",
            postalCode: "10350",
            countryCode: "ID",
            freeformAddress:
              "Jalan Teuku Umar 24, Gondangdia, Jakarta Pusat, DKI Jakarta, 10350, Indonesia",
          },
        },
      ],
    };
    const fetchImpl = stubFetch({
      onCall: (url) => {
        if (url.hostname === "api.tomtom.com") calls.push(url);
      },
      photon: () => json({ features: [] }),
      tomtom: () => json(tomtomPayload),
    });

    const bandung = await searchPlacesRemote("Bandung", 5, fetchImpl);
    expect(bandung.degraded).toBe(false);
    expect(bandung.results[0]).toMatchObject({
      id: "geo:ttcity-bandung",
      name: "Bandung",
      area: "Bandung",
      province: "Jawa Barat",
      source: "tomtom",
      lat: -6.9175,
      lng: 107.6191,
    });
    const tomtomCall = calls[0];
    expect(tomtomCall.searchParams.get("countrySet")).toBe("ID");
    expect(tomtomCall.searchParams.get("language")).toBe("id-ID");
    expect(tomtomCall.searchParams.get("typeahead")).toBe("true");
    expect(tomtomCall.searchParams.get("lat")).toBe("-6.3");
    expect(tomtomCall.searchParams.get("lon")).toBe("106.85");
    expect(tomtomCall.searchParams.get("key")).toBe("test-key");

    const address = await searchPlacesRemote("Jl. Teuku Umar No. 24", 5, fetchImpl);
    const house = address.results.find((result) => result.source === "tomtom");
    expect(house).toMatchObject({
      id: "geo:ttaddr-teuku",
      name: "Jalan Teuku Umar 24",
      province: "DKI Jakarta",
    });
    expect(house?.address).toMatchObject({
      source: "tomtom",
      street: "Jalan Teuku Umar",
      houseNumber: "24",
      kelurahan: "Gondangdia",
      kabupaten: "Jakarta Pusat",
      postcode: "10350",
      approximate: undefined,
    });
  });

  it("disables TomTom for a while on 403 and still answers through Photon", async () => {
    let tomtomCalls = 0;
    let index = 0;
    const fetchImpl = stubFetch({
      photon: (url) =>
        json({
          features: [
            photonFeature(url.searchParams.get("q") ?? "Margonda", -6.376, 106.832 + index++ * 0.002),
          ],
        }),
      tomtom: () => {
        tomtomCalls += 1;
        return json({ detailedError: { code: "Forbidden" } }, 403);
      },
    });

    const first = await searchPlacesRemote("Margonda", 5, fetchImpl);
    expect(first.degraded).toBe(false);
    expect(first.results[0].source).toBe("osm");

    const second = await searchPlacesRemote("Margonda Raya", 5, fetchImpl);
    expect(second.degraded).toBe(false);
    expect(second.results[0].source).toBe("osm");
    expect(tomtomCalls).toBe(1);
  });

  afterEach(() => {
    if (previousKey === undefined) delete process.env.TOMTOM_API_KEY;
    else process.env.TOMTOM_API_KEY = previousKey;
  });
});

describe("Nominatim client", () => {
  beforeEach(resetGeocoderState);

  it("spaces concurrent requests at least a second apart", async () => {
    const started: number[] = [];
    const fetchImpl = stubFetch({
      onCall: () => started.push(Date.now()),
      nominatim: () => json([TEUKU_UMAR_24]),
    });

    await Promise.all([
      searchNominatim("Jalan Teuku Umar 24", 5, fetchImpl),
      searchNominatim("Jalan Gatot Subroto", 5, fetchImpl),
    ]);

    expect(started).toHaveLength(2);
    expect(started[1] - started[0]).toBeGreaterThanOrEqual(1000);
  });

  it("caches answers and reports a failure without throwing", async () => {
    let calls = 0;
    const fetchImpl = stubFetch({
      onCall: () => {
        calls += 1;
      },
      nominatim: () => json([TEUKU_UMAR_24]),
    });

    const first = await searchNominatim("Jalan Teuku Umar 24", 5, fetchImpl);
    const second = await searchNominatim("Jalan Teuku Umar 24", 5, fetchImpl);

    expect(first.degraded).toBe(false);
    expect(first.results[0]).toMatchObject({
      name: "Jalan Teuku Umar No. 24",
      lat: -6.1906859,
      lng: 106.8327741,
      osmType: "node",
      osmId: 9697245246,
    });
    expect(second.results).toEqual(first.results);
    expect(calls).toBe(1);

    const failed = await searchNominatim("Offline", 5, stubFetch({}));
    expect(failed).toEqual({ results: [], degraded: true });
  });
});
