import { Map } from "lucide-react";

/** Shown in the map column only before any successful search result exists. */
export function MapPlaceholder() {
  return (
    <div className="flex h-[380px] flex-col items-center justify-center gap-3 rounded-[26px] border border-dashed border-line bg-card px-6 text-center sm:h-[420px] lg:h-[calc(100vh-112px)] lg:min-h-[560px] lg:max-h-[820px]">
      <span
        className="flex size-12 items-center justify-center rounded-[16px] bg-mint text-forest"
        aria-hidden="true"
      >
        <Map className="size-5" strokeWidth={2} />
      </span>
      <p className="text-[15px] font-extrabold tracking-[-0.01em] text-ink">Peta muncul di sini</p>
      <p className="max-w-[32ch] text-[13px] leading-relaxed text-muted">
        Cari rute dulu — pilihan rute akan tergambar dari titik asal ke tujuan.
      </p>
    </div>
  );
}
