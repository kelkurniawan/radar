"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { guideStrings } from "@/lib/guidebook/ui";
import type { GuideLang, GuidePhoto } from "@/types/guidebook";

export interface GuidePhotoStoryProps {
  photos: GuidePhoto[];
  lang: GuideLang;
  className?: string;
}

export function GuidePhotoStory({ photos, lang, className }: GuidePhotoStoryProps) {
  const t = guideStrings(lang);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);

  if (photos.length === 0) return null;

  const goTo = (target: number) => {
    const node = scrollerRef.current;
    if (!node) return;
    node.scrollTo({ left: target * node.clientWidth, behavior: "smooth" });
  };

  const active = photos[Math.min(index, photos.length - 1)];

  return (
    <section
      aria-label={t.photoStoryLabel}
      data-testid="guide-photo-story"
      className={[
        "relative overflow-hidden rounded-[26px] border border-line bg-ink shadow-panel",
        className ?? "",
      ].join(" ")}
    >
      <div
        ref={scrollerRef}
        onScroll={(event) => {
          const node = event.currentTarget;
          if (node.clientWidth > 0) {
            setIndex(Math.round(node.scrollLeft / node.clientWidth));
          }
        }}
        className="rk-hscroll flex snap-x snap-mandatory overflow-x-auto"
      >
        {photos.map((photo, photoIndex) => (
          <div
            key={photo.url}
            className="relative aspect-[4/3] w-full shrink-0 snap-center sm:aspect-[16/9]"
          >
            <Image
              src={photo.url}
              alt=""
              fill
              sizes="(max-width: 1024px) 100vw, 1180px"
              priority={photoIndex === 0}
              unoptimized
              className="object-cover"
            />
          </div>
        ))}
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 bg-gradient-to-t from-ink/85 via-ink/30 to-transparent p-3">
        <a
          href={active.pageUrl}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="guide-photo-credit"
          className="pointer-events-auto max-w-[78%] truncate text-[10px] font-medium text-paper/90 underline-offset-2 hover:underline"
        >
          {active.credit ? t.photoCredit(active.credit) : t.photoCreditFallback}
          {active.license ? ` · ${active.license}` : ""} · Wikimedia Commons
        </a>
        <span className="rounded-full bg-ink/70 px-2 py-0.5 font-mono text-[10px] text-paper">
          {t.storyProgress(Math.min(index + 1, photos.length), photos.length)}
        </span>
      </div>

      {photos.length > 1 ? (
        <div className="absolute right-2.5 top-2.5 flex items-center gap-1 rounded-full bg-ink/45 px-1.5 py-1 backdrop-blur-sm">
          {photos.map((photo, photoIndex) => (
            <button
              key={photo.url}
              type="button"
              aria-label={t.storyProgress(photoIndex + 1, photos.length)}
              aria-current={photoIndex === index}
              onClick={() => goTo(photoIndex)}
              className="inline-flex size-5 items-center justify-center rounded-full"
            >
              <span
                aria-hidden="true"
                className={[
                  "block rounded-full transition-all",
                  photoIndex === index ? "size-2 bg-paper" : "size-1.5 bg-paper/50",
                ].join(" ")}
              />
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}
