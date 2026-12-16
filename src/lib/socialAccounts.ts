import type { SocialAccount } from "@/types/monitor";

const HANDLE_PATTERN = /^[A-Za-z0-9_]{1,30}$/;

/** Official Jabodetabek traffic/transit accounts verified to exist on X. */
export const DEFAULT_SOCIAL_ACCOUNTS: readonly SocialAccount[] = [
  { handle: "TMCPoldaMetro", label: "TMC Polda Metro Jaya" },
  { handle: "CommuterLine", label: "KAI Commuter (KRL)" },
  { handle: "PTJASAMARGA", label: "Jasa Marga" },
  { handle: "BPBDJakarta", label: "BPBD DKI Jakarta" },
  { handle: "dishubjakarta", label: "Dishub DKI Jakarta" },
  { handle: "PTTransjakarta", label: "TransJakarta" },
];

/**
 * Reads the optional SOCIAL_X_ACCOUNTS override (comma-separated handles, each
 * optionally followed by ": Label"). Invalid handles are skipped.
 */
export function getSocialAccounts(
  raw: string | undefined = process.env.SOCIAL_X_ACCOUNTS,
): SocialAccount[] {
  if (!raw || raw.trim() === "") return [...DEFAULT_SOCIAL_ACCOUNTS];
  const knownLabels = new Map(
    DEFAULT_SOCIAL_ACCOUNTS.map((account) => [account.handle.toLowerCase(), account.label]),
  );
  const accounts: SocialAccount[] = [];
  const seen = new Set<string>();
  for (const token of raw.split(",")) {
    const separator = token.indexOf(":");
    const handle = (separator === -1 ? token : token.slice(0, separator)).trim();
    const customLabel = separator === -1 ? "" : token.slice(separator + 1).trim();
    if (!HANDLE_PATTERN.test(handle)) continue;
    const key = handle.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const label = customLabel || knownLabels.get(key) || `@${handle}`;
    accounts.push({ handle, label: label.slice(0, 60) });
  }
  return accounts.length > 0 ? accounts : [...DEFAULT_SOCIAL_ACCOUNTS];
}
