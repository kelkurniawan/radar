import { cookies } from "next/headers";
import {
  SESSION_COOKIE_NAME,
  toFallbackPublicUser,
  toPublicUser,
  verifySessionToken,
} from "@/lib/server/auth";
import { readStoreData } from "@/lib/server/store";
import type { PublicUser } from "@/types/auth";

/**
 * Resolves the signed-in user for Server Components (header, pages). Server-only: API handlers must keep
 * reading the cookie from the Request so they stay unit-testable without the Next.js request store.
 */
export interface CurrentUserOptions {
  allowSessionFallback?: boolean;
}

export async function getCurrentUserFromCookies(
  options: CurrentUserOptions = {},
): Promise<PublicUser | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!token) return null;
    const payload = await verifySessionToken(token);
    if (!payload) return null;
    try {
      const data = await readStoreData();
      const user = data.users.find((candidate) => candidate.id === payload.sub);
      if (user) return toPublicUser(user);
    } catch {
      if (!options.allowSessionFallback) return null;
    }
    return options.allowSessionFallback ? toFallbackPublicUser(payload) : null;
  } catch {
    // An unreadable store or an invalid cookie should never break page rendering; treat as signed out.
    return null;
  }
}
