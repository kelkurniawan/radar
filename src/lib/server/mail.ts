/**
 * Minimal transactional e-mail delivery through HTTP APIs (Brevo or Resend).
 *
 * No SDK dependency: a single JSON POST via global fetch. Failures are always reported as a
 * result (never thrown) and provider response bodies are never logged because they can echo
 * recipient addresses or message contents.
 */

export interface SendEmailInput {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface SendEmailResult {
  sent: boolean;
  reason?: "unconfigured" | "provider-error";
}

export interface SendEmailOptions {
  /** Injection point for unit tests; defaults to global fetch. */
  fetchImpl?: typeof fetch;
}

type MailProvider =
  | { kind: "brevo"; apiKey: string; sender: { name?: string; email: string } }
  | { kind: "resend"; apiKey: string; from: string };

const RESEND_ENDPOINT = "https://api.resend.com/emails";
const BREVO_ENDPOINT = "https://api.brevo.com/v3/smtp/email";
const DEFAULT_RESEND_FROM = "RADAR <onboarding@resend.dev>";
const PLAIN_EMAIL_PATTERN = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

function trimmedEnv(name: string): string {
  return process.env[name]?.trim() ?? "";
}

/** Accepts `Name <user@example.com>` or a bare address; null when the address looks invalid. */
export function parseFromAddress(raw: string): { name?: string; email: string } | null {
  const value = raw.trim();
  if (!value) return null;
  const angled = /^(.*)<([^<>]+)>$/.exec(value);
  if (angled) {
    const name = angled[1].trim().replace(/^"(.*)"$/, "$1").trim();
    const email = angled[2].trim();
    if (!PLAIN_EMAIL_PATTERN.test(email)) return null;
    return name ? { name, email } : { email };
  }
  return PLAIN_EMAIL_PATTERN.test(value) ? { email: value } : null;
}

/**
 * Brevo wins when both its key and EMAIL_FROM (needed as the verified sender) are present;
 * otherwise a Resend key is used. Email is unconfigured when neither is usable.
 */
function resolveProvider(): MailProvider | null {
  const resendKey = trimmedEnv("RESEND_API_KEY");
  const brevoKey = trimmedEnv("BREVO_API_KEY");
  const from = trimmedEnv("EMAIL_FROM");
  if (brevoKey && from) {
    const sender = parseFromAddress(from);
    if (sender) return { kind: "brevo", apiKey: brevoKey, sender };
  }
  if (resendKey) return { kind: "resend", apiKey: resendKey, from: from || DEFAULT_RESEND_FROM };
  return null;
}

/** True when a provider is usable for actual delivery. */
export function isEmailConfigured(): boolean {
  return resolveProvider() !== null;
}

/**
 * Local development (or an explicit preview deploy flagged with RADAR_EMAIL_PREVIEW=1) may reveal
 * the reset link on screen when no mail provider is configured. Production without a key never
 * enables preview, so tokens are never exposed there.
 */
export function isEmailPreviewEnabled(): boolean {
  if (isEmailConfigured()) return false;
  if (process.env.NODE_ENV !== "production") return true;
  return process.env.RADAR_EMAIL_PREVIEW === "1";
}

export async function sendEmail(
  input: SendEmailInput,
  options: SendEmailOptions = {},
): Promise<SendEmailResult> {
  const provider = resolveProvider();
  if (!provider) return { sent: false, reason: "unconfigured" };

  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    if (provider.kind === "brevo") {
      const response = await fetchImpl(BREVO_ENDPOINT, {
        method: "POST",
        headers: {
          "api-key": provider.apiKey,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          sender: provider.sender,
          to: [{ email: input.to }],
          subject: input.subject,
          textContent: input.text,
          htmlContent: input.html,
        }),
      });
      return response.ok ? { sent: true } : { sent: false, reason: "provider-error" };
    }

    const response = await fetchImpl(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${provider.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: provider.from,
        to: [input.to],
        subject: input.subject,
        text: input.text,
        html: input.html,
      }),
    });
    if (!response.ok) {
      // Never log the response body or the API key; the status alone is enough for debugging.
      return { sent: false, reason: "provider-error" };
    }
    return { sent: true };
  } catch {
    return { sent: false, reason: "provider-error" };
  }
}
