import type { GuideLang } from "@/types/guidebook";

export function formatRating(value: number, lang: GuideLang): string {
  const fixed = value.toFixed(1);
  return lang === "id" ? fixed.replace(".", ",") : fixed;
}

export function formatReviewCount(count: number, lang: GuideLang): string {
  if (count < 1000) return String(count);
  const thousands = count / 1000;
  const rounded = thousands >= 100 ? Math.round(thousands) : Math.round(thousands * 10) / 10;
  const label = String(rounded).replace(".", lang === "id" ? "," : ".");
  return lang === "id" ? `${label} rb` : `${label}k`;
}

export function reviewExcerpt(text: string, max = 220): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}
