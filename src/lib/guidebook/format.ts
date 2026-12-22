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

export function formatRelativeTime(iso: string, lang: GuideLang, now = Date.now()): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  const minutes = Math.max(0, Math.round((now - ts) / 60_000));
  if (minutes < 1) return lang === "id" ? "baru saja" : "just now";
  if (minutes < 60) return lang === "id" ? `${minutes} menit lalu` : `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return lang === "id" ? `${hours} jam lalu` : `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return lang === "id" ? `${days} hari lalu` : `${days} d ago`;
  const months = Math.round(days / 30);
  if (months < 12) return lang === "id" ? `${months} bulan lalu` : `${months} mo ago`;
  const years = Math.round(months / 12);
  return lang === "id" ? `${years} tahun lalu` : `${years} y ago`;
}
