/**
 * Minimal transactional e-mail delivery through the Resend HTTP API.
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

const RESEND_ENDPOINT = "https://api.resend.com/emails";
const DEFAULT_FROM = "RADAR <onboarding@resend.dev>";

/** True only when a Resend API key is present. */
export function isEmailConfigured(): boolean {
  const key = process.env.RESEND_API_KEY?.trim();
  return Boolean(key);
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
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) return { sent: false, reason: "unconfigured" };

  const from = process.env.EMAIL_FROM?.trim() || DEFAULT_FROM;
  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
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
