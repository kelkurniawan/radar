"use client";

import { useRouter } from "next/navigation";
import type { GuideLang } from "@/types/guidebook";
import { GUIDE_LANG_COOKIE, GUIDE_LANG_MAX_AGE } from "@/lib/guidebook/langShared";

export function GuideLangToggle({ lang }: { lang: GuideLang }) {
  const router = useRouter();

  const choose = (next: GuideLang) => {
    if (next === lang) return;
    document.cookie = `${GUIDE_LANG_COOKIE}=${next}; path=/; max-age=${GUIDE_LANG_MAX_AGE}; samesite=lax`;
    document.documentElement.lang = next;
    router.refresh();
  };

  return (
    <div
      role="group"
      aria-label="Bahasa panduan / Guide language"
      data-testid="guide-lang-toggle"
      className="inline-flex shrink-0 items-center rounded-full border border-line bg-card p-1 shadow-[0_6px_16px_-14px_rgba(18,33,27,0.55)]"
    >
      {(["id", "en"] as const).map((code) => {
        const active = lang === code;
        return (
          <button
            key={code}
            type="button"
            data-testid={`guide-lang-${code}`}
            aria-pressed={active}
            onClick={() => choose(code)}
            className={[
              "inline-flex h-8 items-center rounded-full px-3 text-[11.5px] font-bold transition-colors duration-150",
              active ? "bg-forest text-paper" : "text-muted hover:text-ink",
            ].join(" ")}
          >
            {code === "id" ? "ID" : "EN"}
          </button>
        );
      })}
    </div>
  );
}
