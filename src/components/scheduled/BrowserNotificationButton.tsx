"use client";

import { BellRing, BellOff, Check } from "lucide-react";
import { useEffect, useState } from "react";
import {
  readBrowserNotificationState,
  requestBrowserNotificationPermission,
  type BrowserNotificationState,
} from "@/lib/client/scheduled";

const noteClass = "text-[12px] leading-relaxed text-muted";

/**
 * Permission control for Web Notifications. It renders nothing until mounted so the server and the
 * first client render agree, and it degrades to a plain explanation when the API is missing or blocked.
 */
export function BrowserNotificationButton({ className = "" }: { className?: string }) {
  const [state, setState] = useState<BrowserNotificationState | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    setState(readBrowserNotificationState());
  }, []);

  async function handleEnable() {
    if (pending) return;
    setPending(true);
    try {
      setState(await requestBrowserNotificationPermission());
    } finally {
      setPending(false);
    }
  }

  if (state === null) return null;

  if (state === "unsupported") {
    return (
      <p data-testid="browser-notification-unsupported" className={`${noteClass} ${className}`}>
        Browser ini tidak mendukung notifikasi. Pengingat tetap muncul di dalam aplikasi.
      </p>
    );
  }

  if (state === "granted") {
    return (
      <p
        data-testid="browser-notification-granted"
        className={`inline-flex items-center gap-1.5 text-[12px] font-bold text-forest ${className}`}
      >
        <Check className="size-3.5 shrink-0" strokeWidth={2.6} aria-hidden="true" />
        Notifikasi browser aktif.
      </p>
    );
  }

  if (state === "denied") {
    return (
      <p
        data-testid="browser-notification-denied"
        className={`inline-flex items-start gap-1.5 ${noteClass} ${className}`}
      >
        <BellOff className="mt-0.5 size-3.5 shrink-0" strokeWidth={2.3} aria-hidden="true" />
        Notifikasi browser diblokir. Izinkan dari pengaturan situs browser ini jika ingin
        pengingat di luar halaman.
      </p>
    );
  }

  return (
    <button
      type="button"
      data-testid="browser-notification-enable"
      onClick={() => void handleEnable()}
      disabled={pending}
      className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-line bg-card px-3.5 text-[12.5px] font-bold text-forest transition-colors duration-150 hover:border-moss/40 hover:bg-mint/60 disabled:cursor-not-allowed disabled:opacity-55 ${className}`}
    >
      <BellRing className="size-3.5 shrink-0" strokeWidth={2.4} aria-hidden="true" />
      {pending ? "Meminta izin…" : "Aktifkan notifikasi browser"}
    </button>
  );
}
