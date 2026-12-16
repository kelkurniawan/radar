export function Hero() {
  return (
    <section aria-labelledby="hero-heading" className="relative">
      <div className="mx-auto w-full max-w-[1400px] px-3 pb-3 pt-4 sm:px-6 sm:pb-6 sm:pt-9 lg:px-8">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between lg:gap-10">
          <div className="min-w-0">
            <p className="rk-eyebrow flex items-center gap-2 text-[10px] text-moss sm:text-[10.5px]">
              <span className="inline-block h-px w-6 bg-moss/50" aria-hidden="true" />
              Jabodetabek commuter planner
            </p>
            <h1
              id="hero-heading"
              className="mt-2 text-[1.65rem] font-extrabold leading-[1.05] tracking-[-0.035em] text-ink min-[400px]:text-[1.9rem] sm:mt-3 sm:text-[2.75rem] lg:text-[2.85rem] xl:text-[3.2rem]"
            >
              Pulang-pergi,{" "}
              <span className="relative inline-block whitespace-nowrap text-forest">
                tanpa nebak-nebak.
                <svg
                  className="absolute -bottom-1 left-0 h-[0.3em] w-full text-coral sm:-bottom-1.5"
                  viewBox="0 0 300 12"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path
                    d="M3 8.5C58 2.8 128 2.2 180 5.8C224 8.8 268 9.4 297 4.6"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="4.5"
                    strokeLinecap="round"
                  />
                </svg>
              </span>
            </h1>
          </div>
          <div className="max-w-[48ch] lg:pb-1.5 lg:text-right">
            <p className="text-[13px] leading-relaxed text-muted sm:text-[15px]">
              Bandingkan <strong className="font-bold text-ink">5–15 opsi rute</strong> dan
              akomodasi se-Jabodetabek — estimasi tarif, waktu tempuh, dan peta dalam satu layar.
            </p>
            <p className="mt-1.5 font-mono text-[9.5px] font-medium uppercase tracking-[0.14em] text-muted sm:mt-2 sm:text-[10px]">
              Ojek online · KRL · MRT · LRT · TransJakarta · Feeder
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
