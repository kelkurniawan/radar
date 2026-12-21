import { cookies } from "next/headers";
import type { GuideLang } from "@/types/guidebook";
import {
  GUIDE_LANG_COOKIE,
  GUIDE_LANG_MAX_AGE,
  normalizeGuideLang,
} from "@/lib/guidebook/langShared";

export { GUIDE_LANG_COOKIE, GUIDE_LANG_MAX_AGE, normalizeGuideLang };

export async function getGuideLangFromCookies(): Promise<GuideLang> {
  try {
    const store = await cookies();
    return normalizeGuideLang(store.get(GUIDE_LANG_COOKIE)?.value);
  } catch {
    return "id";
  }
}
