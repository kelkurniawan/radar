import { BrandMark } from "@/components/BrandMark";

export function SiteFooter() {
  return (
    <footer className="hidden border-t border-line/80 md:block">
      <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-3 px-4 py-6 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:gap-8 lg:px-8">
        <div className="flex shrink-0 items-center gap-2.5">
          <BrandMark className="size-6" />
          <span className="text-[13px] font-extrabold tracking-[-0.02em] text-ink">RuteKita</span>
          <span className="text-[12px] font-medium text-muted">Jabodetabek, one route plan.</span>
        </div>
        <p className="max-w-[82ch] text-[11.5px] leading-relaxed text-muted lg:text-right">
          Tarif dan waktu tempuh adalah estimasi heuristik. Peta live memakai gaya halus RuteKita
          Soft di atas OpenFreeMap/OpenStreetMap; posisi armada angkutan umum adalah estimasi dari
          jadwal GTFS, dan kondisi lalu lintas adalah estimasi berbasis jam sibuk — bukan GPS resmi
          operator atau sensor lapangan.
        </p>
      </div>
    </footer>
  );
}
