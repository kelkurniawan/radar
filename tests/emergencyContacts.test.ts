import { describe, expect, it } from "vitest";
import {
  EMERGENCY_CATEGORY_LABELS,
  EMERGENCY_CATEGORY_ORDER,
  emergencyContacts,
  telHref,
  type EmergencyCategory,
} from "@/lib/emergency/contacts";

const REQUIRED: ReadonlyArray<{ id: string; number: string }> = [
  { id: "darurat", number: "112" },
  { id: "ambulans", number: "119" },
  { id: "polisi", number: "110" },
  { id: "damkar", number: "113" },
  { id: "basarnas", number: "115" },
];

describe("emergency contacts directory", () => {
  it("includes the required emergency numbers", () => {
    for (const expected of REQUIRED) {
      const contact = emergencyContacts.find((entry) => entry.id === expected.id);
      expect(contact, `missing contact ${expected.id}`).toBeDefined();
      expect(contact?.number).toBe(expected.number);
      expect(contact?.tel).toBe(expected.number);
    }
  });

  it("includes the transport and utility services", () => {
    const numbers = emergencyContacts.map((contact) => contact.number);
    expect(numbers).toEqual(expect.arrayContaining(["121", "1500 102", "14080", "123"]));
    const transjakarta = emergencyContacts.find((contact) => contact.id === "transjakarta");
    expect(transjakarta?.number).toBe("1500 102");
    expect(transjakarta?.tel).toBe("1500102");
    const krl = emergencyContacts.find((contact) => contact.id === "krl");
    expect(krl?.note).toContain("021-121");
  });

  it("matches every tel to the digits of its display number", () => {
    expect(emergencyContacts.length).toBeGreaterThanOrEqual(REQUIRED.length);
    for (const contact of emergencyContacts) {
      expect(contact.tel).toMatch(/^\d+$/);
      expect(contact.tel).toBe(contact.number.replace(/\D/g, ""));
      expect(telHref(contact)).toBe(`tel:${contact.tel}`);
    }
    expect(telHref({ tel: "112" })).toBe("tel:112");
  });

  it("has unique ids, valid categories, and non-empty copy", () => {
    const ids = emergencyContacts.map((contact) => contact.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const contact of emergencyContacts) {
      expect(contact.id.trim().length).toBeGreaterThan(0);
      expect(contact.name.trim().length).toBeGreaterThan(0);
      expect(contact.number.trim().length).toBeGreaterThan(0);
      expect(contact.description.trim().length).toBeGreaterThan(0);
      expect(contact.hours.trim().length).toBeGreaterThan(0);
      expect(contact.coverage.trim().length).toBeGreaterThan(0);
      expect(EMERGENCY_CATEGORY_ORDER).toContain(contact.category);
      expect(EMERGENCY_CATEGORY_LABELS[contact.category].trim().length).toBeGreaterThan(0);
    }
  });

  it("labels every category exactly once", () => {
    for (const category of EMERGENCY_CATEGORY_ORDER) {
      expect(EMERGENCY_CATEGORY_LABELS[category].trim().length).toBeGreaterThan(0);
    }
    expect(new Set(EMERGENCY_CATEGORY_ORDER).size).toBe(EMERGENCY_CATEGORY_ORDER.length);
    const labelled = Object.keys(EMERGENCY_CATEGORY_LABELS) as EmergencyCategory[];
    expect([...labelled].sort()).toEqual([...EMERGENCY_CATEGORY_ORDER].sort());
  });

  it("never uses an em dash in any visible string", () => {
    const visibleStrings: string[] = [
      ...Object.values(EMERGENCY_CATEGORY_LABELS),
      ...emergencyContacts.flatMap((contact) => [
        contact.name,
        contact.number,
        contact.description,
        contact.hours,
        contact.coverage,
        contact.note ?? "",
      ]),
    ];
    for (const value of visibleStrings) {
      expect(value.includes("\u2014")).toBe(false);
    }
  });

  it("keeps the primary 112 entry copy intact", () => {
    const darurat = emergencyContacts.find((contact) => contact.id === "darurat");
    expect(darurat).toMatchObject({
      number: "112",
      name: "Nomor Darurat Terpadu",
      category: "utama",
      coverage: "Jakarta & nasional",
      hours: "24 jam",
    });
    expect(darurat?.description).toBe(
      "Darurat kekerasan, bencana, kebakaran, medis, kecelakaan di Jakarta dan nasional. Gratis, 24 jam, terhubung ke BPBD DKI Jakarta (Jakarta Siaga 112).",
    );
    expect(darurat?.note).toContain("Bebas pulsa");
  });
});
