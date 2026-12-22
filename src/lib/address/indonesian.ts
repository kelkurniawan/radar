import type { IndonesianAddress } from "@/types/commute";

/** Bounding box that keeps every lookup inside Jabodetabek. */
export const JABODETABEK_BOUNDS = {
  minLat: -7.0,
  maxLat: -5.85,
  minLng: 106.15,
  maxLng: 107.5,
} as const;

/** Generous bounding box around the Indonesian archipelago (Sabang to Merauke). */
export const INDONESIA_BOUNDS = {
  minLat: -11.2,
  maxLat: 6.2,
  minLng: 94.8,
  maxLng: 141.2,
} as const;

const MARKED_NUMBER = /\b(?:no|nomer|nomor)\.?\s*(\d+[a-z]?)\b/i;
const TRAILING_NUMBER = /\b(\d+[a-z]?)$/i;
const STREET_PREFIX = /\b(?:jalan|jln|jl)(?:\.\s*|\s+|$)/gi;

const collapse = (value: string): string => value.replace(/\s+/g, " ").trim();

const tidy = (value: string): string =>
  collapse(value)
    .replace(/\s+([,.])/g, "$1")
    .replace(/^[\s,]+|[\s,]+$/g, "");

/** "jl." / "jl" / "jln" / "jalan" all become "Jalan", anywhere in the text. */
export const normalizeStreetPrefix = (value: string): string =>
  value.replace(STREET_PREFIX, "Jalan ");

const normalizeStreet = (value: string): string => tidy(normalizeStreetPrefix(value));

const text = (value: string | undefined): string | undefined => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
};

export interface ParsedIndonesianQuery {
  /** Typed text without the house number and with the street prefix normalized to "Jalan". */
  street: string;
  houseNumber?: string;
  /** Geocoder query with the normalized street plus a bare house number, which both Photon and Nominatim understand. */
  nominatimQuery: string;
  /** Typeahead queries, most specific first: street with number, street with "Jalan", street without it. */
  variants: string[];
}

function plainQuery(original: string): ParsedIndonesianQuery {
  return { street: original, nominatimQuery: original, variants: [original] };
}

export function parseIndonesianQuery(raw: string): ParsedIndonesianQuery {
  const original = collapse(raw);
  const match = MARKED_NUMBER.exec(original) ?? TRAILING_NUMBER.exec(original);
  const number = match?.[1];
  const head = match ? original.slice(0, match.index) : original;
  const tail = match ? original.slice(match.index + match[0].length) : "";

  const withoutNumber = tidy(head + tail);
  if (!withoutNumber) return plainQuery(original);

  const street = normalizeStreet(withoutNumber);
  const bare = street.replace(/^jalan\s+/i, "");
  const withNumber = number ? normalizeStreet(head + number + tail) : street;
  const variants = [withNumber, street, bare].filter(
    (variant, index, all) => variant.length > 0 && all.indexOf(variant) === index,
  );

  return { street, houseNumber: number, nominatimQuery: withNumber, variants };
}

/** RT/RW as zero-padded two-digit strings, e.g. "RT. 03 RW. 02" → { rt: "03", rw: "02" }. */
export function parseRtRw(value: string | undefined): { rt?: string; rw?: string } {
  if (!value) return {};
  const read = (label: "rt" | "rw"): string | undefined => {
    const match = new RegExp(`\\b${label}\\.?\\s*0*(\\d{1,3})\\b`, "i").exec(value);
    return match ? match[1].padStart(2, "0") : undefined;
  };
  return { rt: read("rt"), rw: read("rw") };
}

const stripNumberMarker = (value: string): string =>
  value.replace(/^(?:no|nomer|nomor)\.?\s*/i, "").trim();

const numberKey = (value: string | undefined): string =>
  (value ?? "").toLowerCase().replace(/[^0-9a-z]/g, "");

const PROVINCE_CITY = /^(?:dki|daerah khusus ibukota)\s*jakarta$/i;
const KELURAHAN_PREFIX = /^kel(?:urahan)?\.?\s+/i;

const houseNumberOf = (value: string | undefined): string | undefined => {
  const raw = text(value);
  return raw ? stripNumberMarker(raw) || undefined : undefined;
};

function approximateFor(
  typedHouseNumber: string | undefined,
  houseNumber: string | undefined,
): true | undefined {
  if (!typedHouseNumber) return undefined;
  return numberKey(typedHouseNumber) === numberKey(houseNumber) ? undefined : true;
}

export interface NominatimAddressFields {
  road?: string;
  house_number?: string;
  city_block?: string;
  neighbourhood?: string;
  quarter?: string;
  village?: string;
  hamlet?: string;
  suburb?: string;
  city_district?: string;
  city?: string;
  municipality?: string;
  town?: string;
  county?: string;
  regency?: string;
  state?: string;
  postcode?: string;
}

export function addressFromNominatim(
  fields: NominatimAddressFields,
  typedHouseNumber?: string,
): IndonesianAddress {
  const city = text(fields.city);
  const district = text(fields.city_district);
  const regency = text(fields.regency) ?? text(fields.county);
  const town = text(fields.town);
  const suburb = text(fields.suburb);
  const cityIsProvince = PROVINCE_CITY.test(city ?? "");

  // In DKI Jakarta `city` is the province and `city_district` is the kota, while elsewhere
  // `city_district` is the kecamatan — so the kabupaten always comes from `city` first.
  const kabupaten = cityIsProvince ? district : city ?? text(fields.municipality) ?? regency ?? town;
  const kecamatan =
    (suburb && !KELURAHAN_PREFIX.test(suburb) ? suburb : undefined) ??
    (!cityIsProvince && district && district !== city ? district : undefined) ??
    (regency && town ? town : undefined);

  const block = text(fields.city_block) ?? text(fields.neighbourhood) ?? text(fields.quarter);
  const { rt, rw } = parseRtRw(block);
  const neighbourhood = rt || rw ? undefined : text(fields.neighbourhood);
  const kelurahan =
    text(fields.village) ??
    neighbourhood ??
    text(fields.hamlet) ??
    (suburb && KELURAHAN_PREFIX.test(suburb) ? suburb.replace(KELURAHAN_PREFIX, "") : undefined);

  const state = text(fields.state) ?? (cityIsProvince ? city : undefined);
  const houseNumber = houseNumberOf(fields.house_number);

  return {
    street: text(fields.road),
    houseNumber,
    rt,
    rw,
    kelurahan,
    kecamatan,
    kabupaten: kabupaten && regency === kabupaten && !/^kab/i.test(kabupaten)
      ? `Kab. ${kabupaten}`
      : kabupaten,
    provinsi: state && PROVINCE_CITY.test(state) ? "DKI Jakarta" : state,
    postcode: text(fields.postcode),
    approximate: approximateFor(typedHouseNumber, houseNumber),
    source: "nominatim",
    rtRwSource: rt || rw ? "osm" : undefined,
  };
}

export interface PhotonAddressFields {
  type?: string;
  name?: string;
  street?: string;
  housenumber?: string;
  locality?: string;
  district?: string;
  city?: string;
  county?: string;
  state?: string;
  postcode?: string;
}

export function addressFromPhoton(
  properties: PhotonAddressFields,
  typedHouseNumber?: string,
): IndonesianAddress {
  const street = text(properties.street) ?? (properties.type === "street" ? text(properties.name) : undefined);
  const houseNumber = houseNumberOf(properties.housenumber);
  const { rt, rw } = parseRtRw(text(properties.locality));
  const state = text(properties.state);

  return {
    street,
    houseNumber,
    rt,
    rw,
    kecamatan: text(properties.district),
    kabupaten: text(properties.city) ?? text(properties.county),
    provinsi: state && PROVINCE_CITY.test(state) ? "DKI Jakarta" : state,
    postcode: text(properties.postcode),
    approximate: approximateFor(typedHouseNumber, houseNumber),
    source: "photon",
    rtRwSource: rt || rw ? "osm" : undefined,
  };
}

export interface TomtomAddressFields {
  streetName?: string;
  streetNumber?: string;
  municipalitySubdivision?: string;
  municipality?: string;
  countrySecondarySubdivision?: string;
  countrySubdivision?: string;
  postalCode?: string;
}

export function addressFromTomtom(
  fields: TomtomAddressFields,
  typedHouseNumber?: string,
): IndonesianAddress {
  const houseNumber = houseNumberOf(fields.streetNumber);
  const provinsi = text(fields.countrySubdivision);
  return {
    street: text(fields.streetName),
    houseNumber,
    kelurahan: text(fields.municipalitySubdivision),
    kabupaten: text(fields.municipality) ?? text(fields.countrySecondarySubdivision),
    provinsi,
    postcode: text(fields.postalCode),
    approximate: approximateFor(typedHouseNumber, houseNumber),
    source: "tomtom",
  };
}

/** True when the address carries at least one field beyond its source. */
export function hasAddressParts(address: IndonesianAddress | null | undefined): boolean {
  if (!address) return false;
  return Boolean(
    address.approximate ||
      address.street ||
      address.houseNumber ||
      address.rt ||
      address.rw ||
      address.kelurahan ||
      address.kecamatan ||
      address.kabupaten ||
      address.provinsi ||
      address.postcode,
  );
}

/** One compact line: "Jalan Teuku Umar No. 24, RT 01/RW 05, Kel. Menteng, Kec. Menteng, Jakarta Pusat, DKI Jakarta, 10310". */
export function formatAddress(address: IndonesianAddress): string {
  const street = [address.street, address.houseNumber ? `No. ${address.houseNumber}` : undefined]
    .filter(Boolean)
    .join(" ");
  const rtRw = address.rt && address.rw
    ? `RT ${address.rt}/RW ${address.rw}`
    : address.rt
      ? `RT ${address.rt}`
      : address.rw
        ? `RW ${address.rw}`
        : undefined;

  return [
    street,
    rtRw,
    address.kelurahan ? `Kel. ${address.kelurahan}` : undefined,
    address.kecamatan ? `Kec. ${address.kecamatan}` : undefined,
    address.kabupaten,
    address.provinsi,
    address.postcode,
  ]
    .filter((part): part is string => Boolean(part))
    .join(", ");
}
