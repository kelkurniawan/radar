import type { GuideLang } from "@/types/guidebook";

export const GUIDE_LANG_COOKIE = "rutekita.guide.lang";
export const GUIDE_LANG_MAX_AGE = 60 * 60 * 24 * 365;

export function normalizeGuideLang(value: string | null | undefined): GuideLang {
  return value === "en" ? "en" : "id";
}
