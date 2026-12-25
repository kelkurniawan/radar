export interface PatchNote {
  id: string;
  date: string;
  version: string;
  title: string;
  items: readonly string[];
}

/** Release notes shown on /mulai so visitors can follow what was built and fixed. */
export const PATCH_NOTES: readonly PatchNote[] = [
  {
    id: "pass-19",
    date: "26 Desember 2026",
    version: "Pembaruan 19",
    title: "Rute lebih jelas, peta lebih ringan",
    items: [
      "Kartu rute menampilkan jam berangkat, perkiraan tiba, jumlah transit, tombol jadwalkan, dan bagikan tautan rute.",
      "Tautan rute yang dibagikan membuka kembali pencarian, tempat, waktu berangkat, dan pilihan rute yang sama.",
      "Jalur dan posisi armada dimuat lewat API ringan; pembaruan tiap menit hanya mengambil posisi kendaraan.",
      "Laporan dan peringatan di sekitar bisa diurutkan dari yang terdekat dengan lokasimu.",
    ],
  },
  {
    id: "pass-18",
    date: "24 Desember 2026",
    version: "Pembaruan 18",
    title: "Halaman lebih cepat dan lebih hemat data",
    items: [
      "Pencarian alamat kini memakai cache browser dan CDN, serta berhenti memanggil server saat kolom sudah terisi atau daftar ditutup.",
      "Peta live langsung tampil tanpa menunggu pengambilan feed eksternal saat halaman pertama dibuka.",
      "Hasil rute contoh disimpan singkat di server, dan daftar 251 jalur armada diambil lewat API ringan pengganti unduhan data 2 MB.",
      "Navigasi utama tidak lagi memicu prefetch semua halaman di latar belakang.",
    ],
  },
  {
    id: "pass-17",
    date: "22 Desember 2026",
    version: "Pembaruan 17",
    title: "Jalur bisa dipilih, rute lebih lengkap, alamat se-Indonesia",
    items: [
      "Semua jalur Jabodetabek bisa dicari dan diketuk untuk memperbesar serta menyorot jalurnya di peta.",
      "Alternatif rute mencakup seluruh jaringan yang tersedia, bukan hanya beberapa operator.",
      "Pencarian alamat menjangkau seluruh Indonesia dengan OpenStreetMap dan siap memakai TomTom Search.",
    ],
  },
  {
    id: "pass-16",
    date: "22 Desember 2026",
    version: "Pembaruan 16",
    title: "Akun dan profil lebih andal",
    items: [
      "Perbaikan penyimpanan profil di penyimpanan Blob.",
      "Alur lupa kata sandi disembunyikan sampai layanan email siap.",
    ],
  },
  {
    id: "pass-15",
    date: "22 Desember 2026",
    version: "Pembaruan 15",
    title: "Akun lengkap, reset kata sandi, kontak darurat",
    items: [
      "Login dan data komunitas tersimpan permanen di Vercel Blob.",
      "Profil menambahkan nomor HP, tanggal lahir, lokasi rumah dan kantor, serta kontak darurat.",
      "Reset kata sandi lewat email dan dukungan pengiriman Brevo selain Resend.",
    ],
  },
  {
    id: "pass-14",
    date: "22 Desember 2026",
    version: "Pembaruan 14",
    title: "Bisa dipasang seperti aplikasi",
    items: [
      "PWA bisa dipasang di layar utama ponsel dan desktop.",
      "Notifikasi push untuk peringatan dalam radius 5 km.",
      "Pengingat jadwal perjalanan tersimpan.",
    ],
  },
  {
    id: "pass-13",
    date: "22 Desember 2026",
    version: "Pembaruan 13",
    title: "Tampilan RADAR dan armada lengkap",
    items: [
      "Rebrand RADAR dengan peta live mobile-first dan halaman /mulai.",
      "Peringatan jalan lebih jelas, daftar 20 per halaman, dan pengelompokan armada per operator.",
      "Dataset GTFS lengkap 251 jalur dimuat terpisah agar peta awal tetap ringan.",
    ],
  },
  {
    id: "pass-11-12",
    date: "21 Desember 2026",
    version: "Pembaruan 11-12",
    title: "TomTom Traffic dan Panduan Jabodetabek",
    items: [
      "Feed insiden TomTom Traffic live di lapisan peta.",
      "Panduan 50 tempat wisata, kuliner, penginapan, dan artikel dasar untuk pendatang.",
      "Foto Wikimedia Commons, rating komunitas, dan tautan langsung ke Cari rute.",
    ],
  },
  {
    id: "pass-1-10",
    date: "16 Desember 2026",
    version: "Pembaruan 1-10",
    title: "Fondasi RADAR",
    items: [
      "Pencarian tempat, peta MapLibre dengan OpenFreeMap, estimasi rute, dan tarif Rupiah.",
      "Serah terima ke aplikasi resmi, laporan warga, feed Waze for Cities, berita, dan PetaBencana.id.",
      "Jadwal GTFS KRL, MRT, LRT, dan TransJakarta, jadwal perjalanan, serta akun komunitas.",
    ],
  },
];
