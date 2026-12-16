"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Check, Copy, ExternalLink, Globe, Info, MoveRight, Smartphone } from "lucide-react";
import { providerColor } from "@/components/commuteMeta";
import {
  buildHandoffCopyText,
  detectHandoffDevice,
  selectHandoffLinks,
  type HandoffDevice,
} from "@/lib/handoff";
import { formatRupiah } from "@/lib/format";
import type { RouteHandoff } from "@/types/commute";

type CopyState = "idle" | "copied" | "error";

const COPY_RESET_MS = 2800;

/** Clipboard API first, hidden-textarea execCommand fallback for older or locked-down browsers. */
async function writeToClipboard(text: string): Promise<boolean> {
  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function"
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Permission denied or insecure context: try the legacy path below.
    }
  }
  if (typeof document === "undefined") return false;
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "0";
    textarea.style.left = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = typeof document.execCommand === "function" && document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export interface RouteHandoffPanelProps {
  handoff: RouteHandoff;
  /** Fresh departure label from the results header; falls back to the handoff's own label. */
  departureLabel?: string;
  /** Clicking non-interactive panel content selects the card, like the rest of the card body. */
  onSelect?: () => void;
}

export function RouteHandoffPanel({ handoff, departureLabel, onSelect }: RouteHandoffPanelProps) {
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const [device, setDevice] = useState<HandoffDevice>("desktop");
  const timerRef = useRef<number | null>(null);
  const isLastMile = handoff.scope === "last-mile";
  const depLabel = departureLabel?.trim() || handoff.departureLabel;

  // Detection runs after mount so the server render never touches window.
  useEffect(() => {
    const userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent;
    const coarsePointer =
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia("(pointer: coarse)").matches
        : false;
    setDevice(detectHandoffDevice(userAgent, coarsePointer));
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = async () => {
    const ok = await writeToClipboard(buildHandoffCopyText(handoff, depLabel));
    setCopyState(ok ? "copied" : "error");
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopyState("idle"), COPY_RESET_MS);
  };

  const handlePanelClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!onSelect) return;
    const target = event.target;
    // Link and button clicks are their own actions and must never toggle route selection.
    if (target instanceof Element && target.closest("a, button")) return;
    onSelect();
  };

  const statusText =
    copyState === "copied"
      ? "Tersalin — detail perjalanan siap ditempel di aplikasi."
      : copyState === "error"
        ? "Gagal menyalin otomatis. Salin manual dari rincian perjalanan."
        : "";

  const links = selectHandoffLinks(handoff, device);
  const primary = links.primary;
  const eyebrow =
    primary?.kind === "web"
      ? "Buka situs resmi"
      : primary?.kind === "store"
        ? "Unduh aplikasi"
        : primary
          ? "Pesan di aplikasi"
          : "Detail pemesanan";

  return (
    <div
      data-testid="handoff-panel"
      data-provider={handoff.provider}
      data-scope={handoff.scope}
      data-device={device}
      onClick={handlePanelClick}
      className="mx-4 mb-4 cursor-pointer rounded-[16px] border border-coral/35 bg-[linear-gradient(180deg,#fff6ee_0%,#fffdf9_100%)] px-3 py-2.5 sm:mx-5 sm:mb-5 sm:px-3.5 sm:py-3"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="rk-eyebrow text-[9.5px] text-[#9c3d17]">{eyebrow}</span>
            {isLastMile ? (
              <span className="inline-flex h-5 items-center rounded-full border border-amber/70 bg-[#fdf2da] px-2 font-mono text-[9px] font-medium uppercase tracking-[0.08em] text-[#7a4d07]">
                Last mile
              </span>
            ) : null}
          </p>

          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12.5px] font-bold leading-snug text-ink">
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <span
                className="size-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: providerColor(handoff.providerName) }}
                aria-hidden="true"
              />
              <span className="break-words">{handoff.from.name}</span>
            </span>
            <MoveRight className="size-3.5 shrink-0 text-coral" strokeWidth={2.4} aria-hidden="true" />
            <span className="min-w-0 break-words">{handoff.to.name}</span>
          </p>

          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0 text-[11.5px] font-medium leading-snug text-muted">
            <span>
              Estimasi {handoff.service}{" "}
              <span className="font-mono text-[12px] font-medium text-ink">
                {formatRupiah(handoff.fareIdr)}
              </span>
            </span>
            {depLabel ? (
              <>
                <span className="text-ink/25" aria-hidden="true">
                  ·
                </span>
                <span>Berangkat {depLabel}</span>
              </>
            ) : null}
          </p>

          <p className="mt-1 text-[11.5px] leading-snug text-ink/70">{handoff.note}</p>
          {handoff.bookingNote ? (
            <p className="mt-1 text-[11.5px] font-medium leading-snug text-ink/80">
              {handoff.bookingNote}
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 items-stretch gap-2">
          {primary ? (
            <a
              data-testid="handoff-link"
              data-kind={primary.kind}
              href={primary.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-10 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full bg-forest px-3 py-1.5 text-[12px] font-bold leading-tight text-paper shadow-[0_10px_18px_-14px_rgba(21,63,53,0.9)] transition-colors duration-150 hover:bg-moss sm:flex-none sm:px-3.5 sm:text-[12.5px]"
            >
              {primary.kind === "web" ? (
                <Globe className="size-3.5 shrink-0" strokeWidth={2.3} aria-hidden="true" />
              ) : (
                <Smartphone className="size-3.5 shrink-0" strokeWidth={2.3} aria-hidden="true" />
              )}
              <span className="min-w-0 break-words text-left">{primary.label}</span>
              <ExternalLink className="size-3 shrink-0 text-amber" strokeWidth={2.4} aria-hidden="true" />
            </a>
          ) : null}
          <button
            type="button"
            data-testid="handoff-copy"
            data-state={copyState}
            onClick={handleCopy}
            className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12px] font-bold transition-colors duration-150 sm:px-3.5 sm:text-[12.5px] ${
              copyState === "copied"
                ? "border-moss/45 bg-mint text-forest"
                : "border-line bg-card text-ink/80 hover:border-moss/45 hover:bg-mint/50 hover:text-ink"
            }`}
          >
            {copyState === "copied" ? (
              <Check className="size-3.5 shrink-0" strokeWidth={2.6} aria-hidden="true" />
            ) : (
              <Copy className="size-3.5 shrink-0" strokeWidth={2.3} aria-hidden="true" />
            )}
            <span className="whitespace-nowrap">
              {copyState === "copied" ? "Tersalin" : copyState === "error" ? "Coba lagi" : "Salin detail"}
            </span>
          </button>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-coral/15 pt-1.5">
        {links.secondary ? (
          <a
            data-testid="handoff-web-link"
            data-kind={links.secondary.kind}
            href={links.secondary.href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[11px] font-bold text-moss underline decoration-moss/40 underline-offset-2 transition-colors hover:text-forest"
          >
            {links.secondary.label}
          </a>
        ) : null}
        <span
          data-testid="handoff-copy-status"
          role="status"
          aria-live="polite"
          data-state={copyState}
          className={`text-[11px] font-semibold ${
            copyState === "error" ? "text-[#9c3d17]" : "text-forest"
          } ${copyState === "idle" ? "sr-only" : ""}`}
        >
          {statusText || "Status salin"}
        </span>
      </div>

      <p className="mt-1 flex items-start gap-1.5 text-[10.5px] leading-snug text-muted">
        <Info className="mt-px size-3 shrink-0 text-moss" strokeWidth={2.25} aria-hidden="true" />
        <span>{links.disclosure}</span>
      </p>
    </div>
  );
}
