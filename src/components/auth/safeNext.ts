/** Returns a same-origin relative path (single leading slash) or the fallback. Rejects `//host` and absolute URLs. */
export function safeNextPath(raw: string | null | undefined, fallback = "/coride"): string {
  if (typeof raw !== "string") return fallback;
  const value = raw.trim();
  if (value.length === 0 || value.length > 512) return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  // Control characters can be used to smuggle header/redirect tricks; never pass them along.
  if (/[\u0000-\u001f\u007f]/.test(value)) return fallback;
  return value;
}

/** Builds an auth link that keeps a safe `next` target, or the bare path when there is none. */
export function authHrefWithNext(base: "/signin" | "/signup", rawNext: string | null | undefined): string {
  const safe = safeNextPath(rawNext, "");
  return safe ? `${base}?next=${encodeURIComponent(safe)}` : base;
}
