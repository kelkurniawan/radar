"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { LogOut, MapPin } from "lucide-react";
import type { PublicUser } from "@/types/auth";

const linkClass =
  "inline-flex h-8 items-center rounded-full px-2 text-[12px] font-bold text-ink/75 transition-colors duration-150 hover:bg-mint/70 hover:text-ink sm:px-3 sm:text-[12.5px]";

const outlineClass =
  "inline-flex h-8 items-center rounded-full border border-line bg-card px-2.5 text-[12px] font-bold text-forest transition-colors duration-150 hover:border-moss/40 hover:bg-mint/60 sm:px-3 sm:text-[12.5px]";

export function AuthNav({ user }: { user: PublicUser | null }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function handleSignOut() {
    if (pending) return;
    setPending(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.push("/");
      router.refresh();
    } catch {
      // The request never reached the server, so the session cookie is still valid.
      setPending(false);
    }
  }

  if (!user) {
    return (
      <div className="flex items-center gap-1">
        <Link href="/signin" prefetch={false} data-testid="nav-signin" className={linkClass}>
          Masuk
        </Link>
        <Link href="/signup" prefetch={false} data-testid="nav-signup" className={outlineClass}>
          Daftar
        </Link>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 items-center gap-1">
      <span
        data-testid="header-user-name"
        title={user.name}
        className="inline-flex h-8 max-w-[96px] min-w-0 items-center gap-1.5 rounded-full bg-mint/70 px-2.5 text-[12px] font-bold text-forest sm:max-w-[150px] sm:px-3 sm:text-[12.5px]"
      >
        <span className="size-1.5 shrink-0 rounded-full bg-moss" aria-hidden="true" />
        <span className="truncate">{user.name}</span>
      </span>
      <Link
        href="/onboarding"
        prefetch={false}
        data-testid="nav-personalize"
        title="Lokasi & peringatan"
        className={`${linkClass} gap-1`}
      >
        <MapPin className="size-3.5 shrink-0" strokeWidth={2.4} aria-hidden="true" />
        <span className="sr-only">Lokasi & peringatan</span>
      </Link>
      <button
        type="button"
        data-testid="signout-button"
        onClick={() => void handleSignOut()}
        disabled={pending}
        className={`${linkClass} gap-1 disabled:cursor-not-allowed disabled:opacity-60`}
        aria-label={pending ? "Keluar" : "Keluar dari akun"}
      >
        <LogOut className="size-3.5 shrink-0" strokeWidth={2.4} aria-hidden="true" />
        <span className="hidden sm:inline">{pending ? "Keluar…" : "Keluar"}</span>
      </button>
    </div>
  );
}
