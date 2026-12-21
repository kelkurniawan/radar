import { BrandMark } from "@/components/BrandMark";

interface BrandProps {
  /** Hide the tagline (used in tight spots such as headers and the footer). */
  compact?: boolean;
}

export function Brand({ compact = false }: BrandProps) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <BrandMark className="size-8 shrink-0 text-ink sm:size-9" />
      <div className="flex min-w-0 flex-col leading-none">
        <span className="text-[18px] font-extrabold leading-none tracking-[-0.045em] text-ink">
          RADAR
        </span>
        {compact ? null : (
          <span className="mt-1.5 hidden text-[11px] font-medium leading-none text-muted sm:block">
            Peta live Jabodetabek
          </span>
        )}
      </div>
    </div>
  );
}
