import { describe, expect, it } from "vitest";
import {
  ALERT_RADIUS_OPTIONS,
  base64UrlToUint8Array,
  birthDateMax,
  formatPhoneInput,
  normalizeAlertRadius,
  placeFromCommuterLocation,
  profilePlaceOrNull,
  validateEmailLoose,
} from "@/components/onboarding/personalization";

// 65 bytes (0..64), base64url encoded, the size of a real VAPID P-256 public key.
const VAPID_KEY_URLSAFE =
  "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8gISIjJCUmJygpKissLS4vMDEyMzQ1Njc4OTo7PD0-P0A";

describe("base64UrlToUint8Array", () => {
  it("decodes a URL-safe 65-byte key to the same byte length", () => {
    const bytes = base64UrlToUint8Array(VAPID_KEY_URLSAFE);
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes.length).toBe(65);
    expect(Array.from(bytes.slice(0, 4))).toEqual([0, 1, 2, 3]);
    expect(bytes[64]).toBe(64);
  });

  it("decodes standard base64 with padding", () => {
    expect(Array.from(base64UrlToUint8Array("aGVsbG8="))).toEqual([104, 101, 108, 108, 111]);
  });

  it("accepts both - and _ URL-safe characters", () => {
    expect(Array.from(base64UrlToUint8Array("-_-_"))).toEqual([251, 255, 191]);
  });

  it("rejects characters outside the base64 alphabet", () => {
    expect(() => base64UrlToUint8Array("not*valid")).toThrow(/tidak valid/);
  });
});

describe("placeFromCommuterLocation", () => {
  it("maps a CommuterLocation to a profile place without inventing coordinates", () => {
    const place = placeFromCommuterLocation({
      name: "  Monas ",
      lat: -6.1754,
      lng: 106.8272,
    });
    expect(place).toEqual({ label: "Monas", lat: -6.1754, lng: 106.8272 });
  });

  it("clips a long label to the profile limit without moving the point", () => {
    const place = placeFromCommuterLocation({
      name: "Jalan ".repeat(40),
      lat: -6.2,
      lng: 106.8,
    });
    expect(place.label.length).toBe(120);
    expect(place.lat).toBe(-6.2);
    expect(place.lng).toBe(106.8);
  });
});

describe("profilePlaceOrNull", () => {
  it("keeps a valid saved place", () => {
    expect(profilePlaceOrNull({ label: "UI Depok", lat: -6.3605, lng: 106.827 })).toEqual({
      label: "UI Depok",
      lat: -6.3605,
      lng: 106.827,
    });
  });

  it("returns null for missing or unusable places instead of fabricating one", () => {
    expect(profilePlaceOrNull(null)).toBeNull();
    expect(profilePlaceOrNull(undefined)).toBeNull();
    expect(profilePlaceOrNull({ label: "   ", lat: 0, lng: 0 })).toBeNull();
    expect(profilePlaceOrNull({ label: "Rumah", lat: Number.NaN, lng: 106.8 })).toBeNull();
    expect(profilePlaceOrNull({ label: "Rumah", lat: -6.2, lng: 200 })).toBeNull();
  });
});

describe("normalizeAlertRadius", () => {
  it("keeps the supported radius options", () => {
    for (const option of ALERT_RADIUS_OPTIONS) {
      expect(normalizeAlertRadius(option)).toBe(option);
    }
  });

  it("falls back to 5 km for missing or unsupported values", () => {
    expect(normalizeAlertRadius(undefined)).toBe(5);
    expect(normalizeAlertRadius(7)).toBe(5);
    expect(normalizeAlertRadius("10")).toBe(5);
  });
});

describe("formatPhoneInput", () => {
  it("formats stored +62 numbers as local 0812-3456-7890 input text", () => {
    expect(formatPhoneInput("+6281234567890")).toBe("0812-3456-7890");
    expect(formatPhoneInput("+62 812-3456-7890")).toBe("0812-3456-7890");
    expect(formatPhoneInput("+628123456789")).toBe("0812-3456-789");
  });

  it("returns empty text for missing values", () => {
    expect(formatPhoneInput(null)).toBe("");
    expect(formatPhoneInput(undefined)).toBe("");
    expect(formatPhoneInput("   ")).toBe("");
  });

  it("keeps already-local or unrecognised values trimmed", () => {
    expect(formatPhoneInput(" 0812-3456-7890 ")).toBe("0812-3456-7890");
    expect(formatPhoneInput("12345")).toBe("12345");
  });
});

describe("validateEmailLoose", () => {
  it("accepts plausible addresses, ignoring surrounding whitespace", () => {
    expect(validateEmailLoose("rani@contoh.com")).toBe(true);
    expect(validateEmailLoose("  rani.pratama+radar@mail.co.id ")).toBe(true);
  });

  it("rejects empty, incomplete, or spaced addresses", () => {
    expect(validateEmailLoose("")).toBe(false);
    expect(validateEmailLoose("   ")).toBe(false);
    expect(validateEmailLoose("rani@contoh")).toBe(false);
    expect(validateEmailLoose("rani@@contoh.com")).toBe(false);
    expect(validateEmailLoose("rani pratama@contoh.com")).toBe(false);
  });
});

describe("birthDateMax", () => {
  it("returns today's UTC calendar day as YYYY-MM-DD", () => {
    expect(birthDateMax(new Date("2026-12-22T23:30:00Z"))).toBe("2026-12-22");
  });

  it("pads single-digit months and days", () => {
    expect(birthDateMax(new Date("2026-01-05T00:00:00Z"))).toBe("2026-01-05");
  });
});
