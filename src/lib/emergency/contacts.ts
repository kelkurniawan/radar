/**
 * Curated emergency and essential service contacts for Jabodetabek residents.
 * Client-safe: plain data and helpers only, no Node.js imports.
 */

export type EmergencyCategory =
  | "utama"
  | "medis"
  | "keamanan"
  | "kebakaran"
  | "bencana"
  | "transportasi"
  | "utilitas";

export interface EmergencyContact {
  id: string;
  name: string;
  /** Display number, e.g. "1500 102". */
  number: string;
  /** Digits only, used to build the tel: link. */
  tel: string;
  description: string;
  hours: string;
  coverage: string;
  category: EmergencyCategory;
  note?: string;
}

export const EMERGENCY_CATEGORY_LABELS: Record<EmergencyCategory, string> = {
  utama: "Nomor utama",
  medis: "Medis dan ambulans",
  keamanan: "Keamanan",
  kebakaran: "Pemadam kebakaran",
  bencana: "SAR dan bencana",
  transportasi: "Transportasi",
  utilitas: "Utilitas",
};

/** Display order for category groups on the emergency page. */
export const EMERGENCY_CATEGORY_ORDER: readonly EmergencyCategory[] = [
  "utama",
  "medis",
  "keamanan",
  "kebakaran",
  "bencana",
  "transportasi",
  "utilitas",
];

export const emergencyContacts: readonly EmergencyContact[] = [
  {
    id: "darurat",
    number: "112",
    tel: "112",
    name: "Nomor Darurat Terpadu",
    description:
      "Darurat kekerasan, bencana, kebakaran, medis, kecelakaan di Jakarta dan nasional. Gratis, 24 jam, terhubung ke BPBD DKI Jakarta (Jakarta Siaga 112).",
    category: "utama",
    coverage: "Jakarta & nasional",
    hours: "24 jam",
    note: "Bebas pulsa.",
  },
  {
    id: "ambulans",
    number: "119",
    tel: "119",
    name: "Gawat Darurat Medis dan Ambulans",
    description:
      "Layanan gawat darurat medis dan ambulans dari Kementerian Kesehatan untuk korban sakit berat atau kecelakaan. Aktif 24 jam dan menjangkau seluruh Indonesia.",
    category: "medis",
    coverage: "Nasional",
    hours: "24 jam",
    note: "Gratis dari sebagian operator.",
  },
  {
    id: "polisi",
    number: "110",
    tel: "110",
    name: "Kepolisian",
    description:
      "Nomor darurat kepolisian untuk melaporkan kejahatan, kecelakaan, atau gangguan keamanan dan meminta bantuan petugas. Aktif 24 jam secara nasional.",
    category: "keamanan",
    coverage: "Nasional",
    hours: "24 jam",
  },
  {
    id: "damkar",
    number: "113",
    tel: "113",
    name: "Pemadam Kebakaran",
    description:
      "Layanan pemadam kebakaran untuk kebakaran, penyelamatan, dan keadaan darurat lain yang membutuhkan bantuan petugas. Aktif 24 jam secara nasional.",
    category: "kebakaran",
    coverage: "Nasional",
    hours: "24 jam",
  },
  {
    id: "basarnas",
    number: "115",
    tel: "115",
    name: "Basarnas (SAR)",
    description:
      "Kantor Pencarian dan Pertolongan (Basarnas) untuk orang hilang, bencana, dan kecelakaan di darat, laut, atau udara. Aktif 24 jam secara nasional.",
    category: "bencana",
    coverage: "Nasional",
    hours: "24 jam",
  },
  {
    id: "krl",
    number: "121",
    tel: "121",
    name: "KRL Commuter Line Contact Center",
    description:
      "Contact center KRL Commuter Line untuk informasi jadwal, gangguan perjalanan, dan layanan penumpang. Aktif 24 jam.",
    category: "transportasi",
    coverage: "Jabodetabek",
    hours: "24 jam",
    note: "Dari ponsel bisa juga 021-121.",
  },
  {
    id: "transjakarta",
    number: "1500 102",
    tel: "1500102",
    name: "TransJakarta Call Center",
    description:
      "Call center TransJakarta untuk informasi rute, jadwal, dan layanan bus TransJakarta. Aktif 24 jam.",
    category: "transportasi",
    coverage: "Jakarta",
    hours: "24 jam",
    note: "WhatsApp: 0818-0450-0102.",
  },
  {
    id: "jasa-marga",
    number: "14080",
    tel: "14080",
    name: "Jasa Marga",
    description:
      "Pusat layanan jalan tol Jasa Marga untuk bantuan darurat, kecelakaan, dan informasi kondisi jalan tol yang dikelola Jasa Marga. Aktif 24 jam.",
    category: "transportasi",
    coverage: "Jaringan tol Jasa Marga",
    hours: "24 jam",
  },
  {
    id: "pln",
    number: "123",
    tel: "123",
    name: "PLN Gangguan Listrik",
    description:
      "Layanan gangguan listrik PLN untuk melaporkan listrik padam dan gangguan kelistrikan di sekitar rumah. Aktif 24 jam.",
    category: "utilitas",
    coverage: "Nasional",
    hours: "24 jam",
  },
];

/** Build the dialer link for a contact. Tapping it opens the phone app directly. */
export function telHref(contact: Pick<EmergencyContact, "tel">): string {
  return `tel:${contact.tel}`;
}
