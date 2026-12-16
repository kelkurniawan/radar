"use client";

import { CircleAlert, RotateCw } from "lucide-react";

interface ErrorBannerProps {
  message: string;
  isLoading: boolean;
  onRetry: () => void;
}

export function ErrorBanner({ message, isLoading, onRetry }: ErrorBannerProps) {
  return (
    <div
      data-testid="search-error"
      role="alert"
      className="rk-rise mt-3 flex flex-col gap-3 rounded-[20px] border border-coral/50 bg-[#fff4ee] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5"
    >
      <div className="flex items-start gap-3">
        <span
          className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-coral/20 text-[#b4421c]"
          aria-hidden="true"
        >
          <CircleAlert className="size-[18px]" strokeWidth={2.25} />
        </span>
        <div className="min-w-0">
          <p className="text-[13.5px] font-extrabold leading-snug text-ink">
            Pencarian belum berhasil.
          </p>
          <p className="mt-0.5 text-[13px] leading-relaxed text-ink/80">{message}</p>
        </div>
      </div>
      <button
        type="button"
        onClick={onRetry}
        disabled={isLoading}
        className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 self-start rounded-full border border-ink/15 bg-card px-4 text-[13px] font-bold text-ink transition-colors duration-150 hover:border-ink/30 hover:bg-white disabled:cursor-not-allowed disabled:opacity-60 sm:self-auto"
      >
        <RotateCw
          className={`size-3.5 ${isLoading ? "animate-spin" : ""}`}
          strokeWidth={2.4}
          aria-hidden="true"
        />
        Coba lagi
      </button>
    </div>
  );
}
