import type { CommuterLocation, QuickSample } from "@/types/commute";

export const COMMUTER_LOCATIONS: CommuterLocation[] = [
  // Jakarta
  { id: "monas", name: "Monas", area: "Gambir", region: "Jakarta", category: "landmark", lat: -6.1754, lng: 106.8272, aliases: ["Medan Merdeka", "Gambir", "National Monument"], description: "Central Jakarta landmark and civic hub." },
  { id: "sudirman", name: "Sudirman", area: "Tanah Abang / Dukuh Atas", region: "Jakarta", category: "business", lat: -6.2088, lng: 106.8217, aliases: ["Sudirman Central", "Dukuh Atas", "Jl. Jenderal Sudirman"], description: "Office and transit corridor along Jl. Jenderal Sudirman." },
  { id: "scbd", name: "SCBD", area: "Senayan / Kebayoran Baru", region: "Jakarta", category: "business", lat: -6.2253, lng: 106.809, aliases: ["Pacific Place", "Stock Exchange", "Sudirman Central Business District"], description: "Premium office and lifestyle district in South Jakarta." },
  { id: "bundaran-hi", name: "Bundaran HI", area: "Thamrin", region: "Jakarta", category: "landmark", lat: -6.1944, lng: 106.8229, aliases: ["Bundaran Hotel Indonesia", "Thamrin", "Welcome Monument"], description: "Roundabout landmark at the heart of Thamrin." },
  { id: "kota-tua", name: "Kota Tua", area: "Kota Tua", region: "Jakarta", category: "landmark", lat: -6.1376, lng: 106.8133, aliases: ["Fatahillah", "Jakarta Kota", "Old Town"], description: "Historic old town near Jakarta Kota station." },
  { id: "tanah-abang", name: "Tanah Abang", area: "Tanah Abang", region: "Jakarta", category: "transit", lat: -6.1864, lng: 106.8106, aliases: ["Stasiun Tanah Abang", "Pasar Tanah Abang"], description: "Busy market and KRL interchange station." },
  { id: "senayan", name: "Senayan", area: "Senayan", region: "Jakarta", category: "business", lat: -6.227, lng: 106.799, aliases: ["GBK", "Gelora Bung Karno", "Istora"], description: "Sports, retail, and office district around GBK." },
  { id: "semanggi", name: "Semanggi", area: "Bendungan Hilir / Karet", region: "Jakarta", category: "business", lat: -6.2185, lng: 106.8145, aliases: ["Bendungan Hilir", "Benhil", "Semanggi Interchange"], description: "South Jakarta interchange surrounded by offices and apartments." },
  { id: "kuningan", name: "Kuningan", area: "Setiabudi / Mega Kuningan", region: "Jakarta", category: "business", lat: -6.236, lng: 106.823, aliases: ["Mega Kuningan", "Rasuna Said", "Epicentrum"], description: "Embassy and corporate corridor along Rasuna Said." },
  { id: "manggarai", name: "Manggarai", area: "Manggarai", region: "Jakarta", category: "transit", lat: -6.21, lng: 106.8503, aliases: ["Stasiun Manggarai", "Bukit Duri"], description: "Main KRL hub for Bogor, Bekasi, and Airport lines." },
  { id: "tebet", name: "Tebet", area: "Tebet", region: "Jakarta", category: "residential", lat: -6.2265, lng: 106.8565, aliases: ["Tebet Eco Park", "Kampung Melayu"], description: "Leafy residential district in South Jakarta." },
  { id: "jatinegara", name: "Jatinegara", area: "Jatinegara", region: "Jakarta", category: "transit", lat: -6.215, lng: 106.8705, aliases: ["Stasiun Jatinegara", "Kampung Melayu"], description: "Eastern Jakarta KRL hub for Bekasi and Cikarang lines." },
  { id: "kelapa-gading", name: "Kelapa Gading", area: "Kelapa Gading", region: "Jakarta", category: "residential", lat: -6.1585, lng: 106.9055, aliases: ["Mall Kelapa Gading", "Gading"], description: "North Jakarta residential and retail hub." },
  { id: "pik", name: "PIK", area: "Penjaringan", region: "Jakarta", category: "residential", lat: -6.109, lng: 106.741, aliases: ["Pantai Indah Kapuk", "Golf Island"], description: "North Jakarta waterfront residential enclave." },
  { id: "tanjung-priok", name: "Tanjung Priok", area: "Tanjung Priok", region: "Jakarta", category: "transit", lat: -6.11, lng: 106.881, aliases: ["Pelabuhan Tanjung Priok", "Port"], description: "Harbour and northern transit terminal." },
  { id: "kemang", name: "Kemang", area: "Mampang / Bangka", region: "Jakarta", category: "residential", lat: -6.2607, lng: 106.8138, aliases: ["Bangka", "Mampang", "Kemang Raya"], description: "Dining and residential neighbourhood in South Jakarta." },
  { id: "blok-m", name: "Blok M", area: "Kebayoran Baru", region: "Jakarta", category: "transit", lat: -6.244, lng: 106.798, aliases: ["Terminal Blok M", "Kebayoran Baru", "Little Tokyo"], description: "South Jakarta bus terminal and MRT stop." },
  { id: "lebak-bulus", name: "Lebak Bulus", area: "Cilandak", region: "Jakarta", category: "transit", lat: -6.289, lng: 106.7745, aliases: ["Fatmawati", "Cilandak", "MRT Lebak Bulus"], description: "Southern MRT terminus and park-and-ride hub." },
  { id: "ui-salemba", name: "UI Salemba", area: "Salemba", region: "Jakarta", category: "campus", lat: -6.196, lng: 106.849, aliases: ["Universitas Indonesia Salemba", "Salemba", "RSCM"], description: "Central Jakarta campus and medical district." },
  { id: "halim", name: "Halim Airport", area: "Makasar", region: "Jakarta", category: "airport", lat: -6.266, lng: 106.891, aliases: ["Bandara Halim", "Halim Perdanakusuma", "HLP"], description: "City airport in East Jakarta." },
  { id: "pasar-minggu", name: "Pasar Minggu", area: "Pasar Minggu", region: "Jakarta", category: "residential", lat: -6.284, lng: 106.844, aliases: ["Pejaten", "Ragunan", "Pasar Minggu Station"], description: "South Jakarta residential corridor near Ragunan." },
  { id: "kalideres", name: "Kalideres", area: "Kalideres", region: "Jakarta", category: "transit", lat: -6.164, lng: 106.704, aliases: ["Terminal Kalideres", "Cengkareng"], description: "West Jakarta bus terminal and residential area." },

  // Depok
  { id: "ui-depok", name: "UI Depok", area: "Beji / Kukusan", region: "Depok", category: "campus", lat: -6.3605, lng: 106.827, aliases: ["Universitas Indonesia", "Kukusan", "UI"], description: "Universitas Indonesia main campus in Depok." },
  { id: "margonda", name: "Margonda", area: "Beji", region: "Depok", category: "business", lat: -6.376, lng: 106.832, aliases: ["Jalan Margonda", "Depok Town Square", "Detos"], description: "Depok's main commercial and student strip." },
  { id: "depok-baru", name: "Depok Baru Station", area: "Pancoran Mas", region: "Depok", category: "transit", lat: -6.3935, lng: 106.8225, aliases: ["Stasiun Depok Baru", "Depok Baru", "Pasar Depok"], description: "KRL station serving central Depok." },
  { id: "sawangan", name: "Sawangan", area: "Sawangan", region: "Depok", category: "residential", lat: -6.405, lng: 106.765, aliases: ["Sawangan Baru", "Jl. Raya Sawangan"], description: "Western Depok residential district." },
  { id: "grand-depok-city", name: "Grand Depok City", area: "Sawangan", region: "Depok", category: "residential", lat: -6.418, lng: 106.759, aliases: ["GDC", "Grand Depok City Cluster"], description: "Large residential township in west Depok." },
  { id: "cinere", name: "Cinere", area: "Cinere / Limo", region: "Depok", category: "residential", lat: -6.334, lng: 106.779, aliases: ["Limo", "Cinere Depok"], description: "Depok neighbourhood bordering South Jakarta." },

  // Bogor
  { id: "bogor-station", name: "Bogor Station", area: "Bogor Tengah", region: "Bogor", category: "transit", lat: -6.5945, lng: 106.7903, aliases: ["Stasiun Bogor", "Bogor Station", "Kota Bogor"], description: "Southern terminus of the Bogor KRL line." },
  { id: "botani-square", name: "Botani Square", area: "Bogor Tengah", region: "Bogor", category: "mall", lat: -6.601, lng: 106.806, aliases: ["Kebun Raya", "Bogor Botanical Gardens", "IPB Baranangsiang"], description: "Mall and gateway to Bogor Botanical Gardens." },
  { id: "cibinong", name: "Cibinong", area: "Cibinong", region: "Bogor", category: "residential", lat: -6.48, lng: 106.854, aliases: ["Pemda Bogor", "Cibinong City Mall"], description: "Bogor Regency government and residential centre." },
  { id: "sentul-city", name: "Sentul City", area: "Babakan Madang", region: "Bogor", category: "residential", lat: -6.561, lng: 106.889, aliases: ["Sentul", "Sentul City Bogor"], description: "Planned township north-east of Bogor." },
  { id: "ipb-dramaga", name: "IPB Dramaga", area: "Dramaga", region: "Bogor", category: "campus", lat: -6.556, lng: 106.725, aliases: ["IPB", "IPB University", "Institut Pertanian Bogor", "Dramaga"], description: "IPB University campus in west Bogor." },
  { id: "cileungsi", name: "Cileungsi", area: "Cileungsi", region: "Bogor", category: "residential", lat: -6.403, lng: 106.964, aliases: ["Cileungsi Bogor", "Gunung Putri"], description: "Eastern Bogor Regency commuter corridor." },

  // Tangerang
  { id: "tangerang-station", name: "Tangerang Station", area: "Tangerang", region: "Tangerang", category: "transit", lat: -6.1765, lng: 106.6325, aliases: ["Stasiun Tangerang", "Kota Tangerang"], description: "KRL terminus in central Tangerang." },
  { id: "alam-sutera", name: "Alam Sutera", area: "Serpong Utara", region: "Tangerang", category: "residential", lat: -6.228, lng: 106.653, aliases: ["Flavor Bliss", "Binus Alam Sutera"], description: "Mixed-use township near the Jakarta–Serpong toll road." },
  { id: "bsd", name: "BSD City", area: "Serpong", region: "Tangerang", category: "residential", lat: -6.302, lng: 106.652, aliases: ["BSD", "Tangerang Selatan", "Tangsel", "The Breeze"], description: "Large planned city in South Tangerang." },
  { id: "bintaro", name: "Bintaro", area: "Pondok Aren", region: "Tangerang", category: "residential", lat: -6.278, lng: 106.735, aliases: ["Bintaro Jaya", "Bintaro Sektor 7", "Pondok Ranji"], description: "South Tangerang residential and office hub." },
  { id: "gading-serpong", name: "Gading Serpong", area: "Serpong", region: "Tangerang", category: "residential", lat: -6.258, lng: 106.625, aliases: ["Summarecon Serpong", "UMN", "Medang"], description: "Township and campus cluster in west Serpong." },
  { id: "cikokol", name: "Cikokol", area: "Tangerang", region: "Tangerang", category: "residential", lat: -6.195, lng: 106.641, aliases: ["Terminal Cikokol", "Kota Tangerang"], description: "Central Tangerang transit and residential area." },
  { id: "soekarno-hatta", name: "Soekarno-Hatta Airport", area: "Tangerang", region: "Tangerang", category: "airport", lat: -6.1256, lng: 106.6559, aliases: ["Soetta", "CGK", "Bandara Soekarno Hatta", "Airport"], description: "Main international airport serving Jabodetabek." },
  { id: "batuceper", name: "Batuceper", area: "Batuceper", region: "Tangerang", category: "transit", lat: -6.162, lng: 106.665, aliases: ["Stasiun Batuceper", "Poris"], description: "KRL station on the Tangerang line." },
  { id: "serpong-station", name: "Serpong Station", area: "Serpong", region: "Tangerang", category: "transit", lat: -6.32, lng: 106.665, aliases: ["Stasiun Serpong", "Rawa Buntu", "Serpong"], description: "KRL station on the Rangkasbitung line." },

  // Bekasi
  { id: "bekasi-station", name: "Bekasi Station", area: "Bekasi Timur", region: "Bekasi", category: "transit", lat: -6.235, lng: 106.999, aliases: ["Stasiun Bekasi", "Kota Bekasi"], description: "Main KRL station for central Bekasi." },
  { id: "bekasi-barat", name: "Bekasi Barat", area: "Bekasi Barat", region: "Bekasi", category: "residential", lat: -6.2383, lng: 106.9896, aliases: ["Bekasi Baru", "Jl. Cut Mutia", "Bekasi Barat"], description: "Dense residential and commercial area west of Bekasi station." },
  { id: "summarecon-bekasi", name: "Summarecon Bekasi", area: "Bekasi Utara", region: "Bekasi", category: "mall", lat: -6.2253, lng: 106.998, aliases: ["Summarecon Mall Bekasi", "SMB", "Summarecon"], description: "Mall and township in north-central Bekasi." },
  { id: "bekasi-timur", name: "Bekasi Timur Station", area: "Bekasi Timur", region: "Bekasi", category: "transit", lat: -6.238, lng: 107.02, aliases: ["Stasiun Bekasi Timur", "Margahayu"], description: "KRL station serving east Bekasi." },
  { id: "grand-metropolitan", name: "Grand Metropolitan", area: "Bekasi Selatan", region: "Bekasi", category: "residential", lat: -6.269, lng: 106.986, aliases: ["Metropolitan Mall", "Grand Metropolitan Bekasi"], description: "Residential and retail cluster in south Bekasi." },
  { id: "harapan-indah", name: "Harapan Indah", area: "Medan Satria", region: "Bekasi", category: "residential", lat: -6.175, lng: 106.972, aliases: ["Kota Harapan Indah", "Pejuang"], description: "Large township in north-west Bekasi." },
  { id: "cikarang-station", name: "Cikarang Station", area: "Cikarang", region: "Bekasi", category: "transit", lat: -6.255, lng: 107.145, aliases: ["Stasiun Cikarang", "Lippo Cikarang", "Jababeka"], description: "Eastern KRL terminus and industrial corridor gateway." },
  { id: "jatiasih", name: "Jatiasih", area: "Jatiasih", region: "Bekasi", category: "residential", lat: -6.294, lng: 106.958, aliases: ["Jatibening", "Jatiasih Bekasi"], description: "Southern Bekasi residential district near the toll road." },
  { id: "metland-tambun", name: "Metland Tambun", area: "Tambun", region: "Bekasi", category: "residential", lat: -6.242, lng: 107.043, aliases: ["Metland", "Tambun", "Grand Wisata"], description: "Eastern Bekasi township near Bekasi Timur." },
];

export const QUICK_SAMPLES: QuickSample[] = [
  { id: "bekasi-sudirman", label: "Bekasi → Sudirman", detail: "West Bekasi to the Sudirman office corridor", originId: "bekasi-barat", destinationId: "sudirman" },
  { id: "depok-monas", label: "Depok → Monas", detail: "UI Depok campus to central Jakarta", originId: "ui-depok", destinationId: "monas" },
  { id: "tangerang-scbd", label: "Tangerang → SCBD", detail: "Tangerang station to the SCBD business district", originId: "tangerang-station", destinationId: "scbd" },
  { id: "bogor-kuningan", label: "Bogor → Kuningan", detail: "Bogor station to the Kuningan embassy belt", originId: "bogor-station", destinationId: "kuningan" },
  { id: "bintaro-semanggi", label: "Bintaro → Semanggi", detail: "South Tangerang suburb to Semanggi", originId: "bintaro", destinationId: "semanggi" },
];

function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const primaryIndex = new Map<string, CommuterLocation>();
const secondaryIndex = new Map<string, CommuterLocation[]>();
const searchTerms: Array<{ term: string; location: CommuterLocation }> = [];

function addUnique(bucket: CommuterLocation[], location: CommuterLocation): void {
  if (!bucket.some((item) => item.id === location.id)) bucket.push(location);
}

for (const location of COMMUTER_LOCATIONS) {
  const primaryKeys = [location.id, location.name];
  const secondaryKeys = [`${location.name} ${location.area}`, location.area, location.region, ...location.aliases];

  for (const key of [...primaryKeys, ...secondaryKeys]) {
    const normalized = normalize(key);
    if (!normalized) continue;
    if (primaryKeys.includes(key)) {
      if (!primaryIndex.has(normalized)) primaryIndex.set(normalized, location);
    } else {
      const bucket = secondaryIndex.get(normalized);
      if (!bucket) secondaryIndex.set(normalized, [location]);
      else addUnique(bucket, location);
    }
    searchTerms.push({ term: normalized, location });
  }
}

export function findLocation(query: string): CommuterLocation | undefined {
  const q = normalize(query ?? "");
  if (!q) return undefined;

  // A location's own name/id wins over another location's area or alias...
  const primary = primaryIndex.get(q);
  if (primary) return primary;

  // ...but a shared alias/region that points at several locations is never guessed.
  const secondary = secondaryIndex.get(q);
  if (secondary) return secondary.length === 1 ? secondary[0] : undefined;

  if (q.length < 3) return undefined;

  const matches = new Map<string, { location: CommuterLocation; score: number }>();
  for (const { term, location } of searchTerms) {
    if (!term.includes(q)) continue;
    const score = term.startsWith(q) ? 2 : 1;
    const current = matches.get(location.id);
    if (!current || score > current.score) {
      matches.set(location.id, { location, score });
    }
  }

  const ranked = [...matches.values()].sort(
    (a, b) => b.score - a.score || a.location.name.localeCompare(b.location.name),
  );
  if (ranked.length === 0) return undefined;
  if (ranked.length === 1) return ranked[0].location;
  if (ranked[0].score > ranked[1].score) return ranked[0].location;
  return undefined;
}
