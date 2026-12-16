"use client";

import { useEffect, useRef, useState } from "react";
import { ExternalLink, LoaderCircle, MessageCircle } from "lucide-react";
import type { SocialAccount } from "@/types/monitor";

const HANDLE_PATTERN = /^[A-Za-z0-9_]{1,30}$/;
const X_WIDGETS_SRC = "https://platform.twitter.com/widgets.js";
const EMBED_MIN_WIDTH = 180;
const EMBED_MAX_WIDTH = 520;
const EMBED_HEIGHT = 420;

interface XWidgets {
  load?: (element?: HTMLElement) => Promise<unknown>;
}

interface XWindow extends Window {
  twttr?: { widgets?: XWidgets };
}

let widgetsPromise: Promise<boolean> | null = null;

function loadXWidgets(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  const xWindow = window as XWindow;
  if (xWindow.twttr?.widgets?.load) return Promise.resolve(true);
  if (widgetsPromise) return widgetsPromise;

  widgetsPromise = new Promise<boolean>((resolve) => {
    const settle = (ok: boolean) => resolve(ok && Boolean((window as XWindow).twttr?.widgets?.load));
    const existing = document.getElementById("rutekita-x-widgets") as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener("load", () => settle(true), { once: true });
      existing.addEventListener("error", () => settle(false), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.id = "rutekita-x-widgets";
    script.src = X_WIDGETS_SRC;
    script.async = true;
    script.charset = "utf-8";
    script.addEventListener("load", () => settle(true), { once: true });
    script.addEventListener(
      "error",
      () => {
        widgetsPromise = null;
        script.remove();
        settle(false);
      },
      { once: true },
    );
    document.head.appendChild(script);
  });
  return widgetsPromise;
}

type EmbedState = "idle" | "loading" | "ready" | "error";

export interface SocialFeedPanelProps {
  accounts: readonly SocialAccount[];
}

/**
 * Embedded official X timelines. Nothing is requested from X until the user
 * presses the load button; the widget script then renders the account's
 * public timeline directly from platform.twitter.com.
 */
export function SocialFeedPanel({ accounts }: SocialFeedPanelProps) {
  const valid = accounts.filter(
    (account) => HANDLE_PATTERN.test(account.handle) && account.label.trim().length > 0,
  );
  const [selected, setSelected] = useState<string>(valid[0]?.handle ?? "");
  const [loadedHandle, setLoadedHandle] = useState<string | null>(null);
  const [loadSeq, setLoadSeq] = useState(0);
  const [state, setState] = useState<EmbedState>("idle");
  const embedRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!loadedHandle) return;
    const container = embedRef.current;
    if (!container) return;
    let cancelled = false;
    setState("loading");

    void loadXWidgets().then((ok) => {
      if (cancelled) return;
      const xWindow = window as XWindow;
      const widgets = xWindow.twttr?.widgets;
      if (!ok || !widgets?.load) {
        container.innerHTML = "";
        setState("error");
        return;
      }
      const available = container.clientWidth || 320;
      const width = Math.max(EMBED_MIN_WIDTH, Math.min(EMBED_MAX_WIDTH, Math.floor(available)));
      container.innerHTML = `<a class="twitter-timeline" data-theme="light" data-lang="id" data-dnt="true" data-chrome="noheader nofooter" data-height="${EMBED_HEIGHT}" data-width="${width}" href="https://x.com/${loadedHandle}">Postingan @${loadedHandle} di X</a>`;
      let rendered: Promise<unknown>;
      try {
        rendered = Promise.resolve(widgets.load(container));
      } catch {
        rendered = Promise.reject(new Error("Widget X gagal dirender."));
      }
      void rendered
        .then(() => {
          if (!cancelled) setState("ready");
        })
        .catch(() => {
          if (!cancelled) setState("error");
        });
    });

    return () => {
      cancelled = true;
    };
  }, [loadedHandle, loadSeq]);

  const chooseAccount = (handle: string) => {
    setSelected(handle);
    if (loadedHandle !== handle) {
      setLoadedHandle(null);
      setState("idle");
    }
  };

  const startLoad = () => {
    if (!selected) return;
    setLoadedHandle(selected);
    setLoadSeq((value) => value + 1);
  };

  const selectedLabel = valid.find((account) => account.handle === selected)?.label ?? "";
  const embedReady = state === "ready" && loadedHandle === selected;

  return (
    <section
      data-testid="monitor-social-panel"
      aria-labelledby="monitor-social-heading"
      className="order-3 rounded-[24px] border border-line bg-card p-4 shadow-soft sm:p-5"
    >
      <h2 id="monitor-social-heading" className="text-[15px] font-extrabold tracking-[-0.02em] text-ink">
        Sosial resmi (X)
      </h2>
      <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
        Postingan terbaru akun resmi lalu lintas &amp; transportasi. Feed dimuat langsung dari X
        setelah kamu menekan tombol — RuteKita tidak menyalin atau menyimpan postingan.
      </p>

      {valid.length === 0 ? (
        <p data-testid="social-empty" className="mt-3 rounded-[16px] bg-sand p-3 text-[12px] text-ink/75">
          Belum ada akun X yang dikonfigurasi. Isi SOCIAL_X_ACCOUNTS untuk menampilkan akun resmi.
        </p>
      ) : (
        <>
          <div role="group" aria-label="Pilih akun X" className="mt-3 flex flex-wrap gap-1.5">
            {valid.map((account) => {
              const active = account.handle === selected;
              return (
                <button
                  key={account.handle}
                  type="button"
                  data-testid={`social-account-${account.handle}`}
                  aria-pressed={active}
                  onClick={() => chooseAccount(account.handle)}
                  className={`inline-flex h-9 items-center rounded-full border px-3 text-[11.5px] font-bold transition-colors duration-150 ${
                    active
                      ? "border-forest bg-forest text-paper"
                      : "border-line bg-sand text-ink/80 hover:border-moss/40 hover:bg-mint/60 hover:text-ink"
                  }`}
                >
                  {account.label}
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="social-load"
              onClick={startLoad}
              disabled={!selected || state === "loading" || embedReady}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-forest px-4 text-[12px] font-bold text-paper transition-colors duration-150 hover:bg-forest/90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {state === "loading" ? (
                <LoaderCircle className="size-3.5 motion-safe:animate-spin" aria-hidden="true" />
              ) : (
                <MessageCircle className="size-3.5" strokeWidth={2.3} aria-hidden="true" />
              )}
              {state === "loading"
                ? "Memuat feed…"
                : embedReady
                  ? "Feed dimuat"
                  : state === "error"
                    ? "Coba muat ulang"
                    : `Muat feed @${selected}`}
            </button>
            <a
              data-testid="social-open"
              href={`https://x.com/${selected}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line bg-card px-3.5 text-[12px] font-bold text-forest transition-colors duration-150 hover:bg-mint/60"
            >
              Buka @{selected} di X
              <ExternalLink className="size-3.5" strokeWidth={2.3} aria-hidden="true" />
            </a>
          </div>

          {loadedHandle ? (
            <div className="mt-3 overflow-hidden rounded-[18px] border border-line bg-sand/40">
              <p className="sr-only">Timeline X {selectedLabel}</p>
              <div ref={embedRef} data-testid="social-embed" className="w-full min-w-0" />
              {state === "error" ? (
                <p data-testid="social-error" className="p-3 text-[12px] leading-relaxed text-ink/75">
                  Feed X tidak bisa dimuat di jaringan ini. Buka langsung akun @{loadedHandle} lewat
                  tautan di atas.
                </p>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
