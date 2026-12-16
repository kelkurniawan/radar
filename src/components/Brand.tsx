import { BrandMark } from "@/components/BrandMark";

interface BrandProps {
  /** Hide the tagline (used in tight spots such as the footer). */
  compact?: boolean;
}

export function Brand({ compact = false }: BrandProps) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <BrandMark className="size-8 shrink-0 drop-shadow-[0_6px_10px_rgba(21,63,53,0.22)] sm:size-9" />
      <div className="flex min-w-0 flex-col leading-none">
        <span className="text-[18px] font-extrabold leading-none tracking-[-0.03em] text-ink">
          Rute<span className="text-forest">Kita</span>
          <span
            className="ml-[3px] inline-block size-[5px] rounded-full bg-coral"
            aria-hidden="true"
          />
        </span>
        {compact ? null : (
          <span className="mt-1.5 hidden text-[11px] font-medium leading-none text-muted sm:block">
            Jabodetabek, one route plan.
          </span>
        )}
      </div>
    </div>
  );
}
