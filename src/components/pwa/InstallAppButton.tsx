"use client";

import { useId, useState } from "react";
import { Download } from "lucide-react";
import { usePwaInstall } from "./PwaProvider";

interface InstallAppButtonProps {
  className?: string;
  label?: string;
}

const buttonClass =
  "inline-flex h-11 items-center justify-center gap-2 rounded-full bg-forest px-4 text-[12.5px] font-bold text-paper shadow-soft transition-colors duration-150 hover:bg-moss disabled:cursor-not-allowed disabled:opacity-60";

/**
 * Pill install action. Hidden inside the installed app, uses the native prompt when the
 * browser offers one, and falls back to a short expandable Safari tip on iPhone/iPad.
 */
export function InstallAppButton({ className, label = "Pasang aplikasi" }: InstallAppButtonProps) {
  const { canInstall, isStandalone, isIos, promptInstall } = usePwaInstall();
  const [showIosTip, setShowIosTip] = useState(false);
  const tipId = useId();

  if (isStandalone) return null;

  if (canInstall) {
    return (
      <button
        type="button"
        data-testid="pwa-install-button"
        onClick={() => {
          void promptInstall();
        }}
        className={[buttonClass, className].filter(Boolean).join(" ")}
      >
        <Download className="size-4" strokeWidth={2.4} aria-hidden="true" />
        {label}
      </button>
    );
  }

  if (isIos) {
    return (
      <div>
        <button
          type="button"
          data-testid="pwa-install-button"
          aria-expanded={showIosTip}
          aria-controls={tipId}
          onClick={() => setShowIosTip((open) => !open)}
          className={[buttonClass, className].filter(Boolean).join(" ")}
        >
          <Download className="size-4" strokeWidth={2.4} aria-hidden="true" />
          {label}
        </button>
        {showIosTip ? (
          <p
            id={tipId}
            className="mt-2 max-w-[280px] rounded-[12px] border border-line bg-sand px-3 py-2 text-left text-[11.5px] leading-relaxed text-muted"
          >
            Di iPhone: buka tombol Bagikan (kotak dengan panah ke atas), lalu pilih Tambahkan ke
            Layar Utama.
          </p>
        ) : null}
      </div>
    );
  }

  return null;
}
