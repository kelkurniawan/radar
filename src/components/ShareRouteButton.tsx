"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Share2 } from "lucide-react";

type CopyState = "idle" | "copied" | "error";

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy path when clipboard permission is denied.
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand("copy");
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

export function ShareRouteButton({
  path,
  title,
  testId,
}: {
  path: string;
  title: string;
  testId: string;
}) {
  const [state, setState] = useState<CopyState>("idle");
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const handleClick = async () => {
    const url = new URL(path, window.location.origin).toString();
    const copied = await copyToClipboard(url);
    setState(copied ? "copied" : "error");
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setState("idle"), 2400);
  };

  const label = state === "copied" ? "Tersalin" : state === "error" ? "Gagal menyalin" : "Bagikan";

  return (
    <button
      type="button"
      data-testid={testId}
      data-share-url={path}
      aria-label={`Bagikan rute lewat tautan: ${title}`}
      onClick={(event) => {
        event.stopPropagation();
        void handleClick();
      }}
      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-card px-3 text-[12px] font-bold text-forest transition-colors duration-150 hover:border-moss/40 hover:bg-mint/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-moss"
    >
      {state === "copied" ? (
        <Check className="size-3.5 shrink-0 text-moss" strokeWidth={2.6} aria-hidden="true" />
      ) : (
        <Share2 className="size-3.5 shrink-0" strokeWidth={2.4} aria-hidden="true" />
      )}
      <span role={state === "error" ? "alert" : "status"}>{label}</span>
    </button>
  );
}
