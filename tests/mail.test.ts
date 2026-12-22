import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  isEmailConfigured,
  parseFromAddress,
  sendEmail,
} from "@/lib/server/mail";

const INPUT = {
  to: "warga@example.com",
  subject: "Atur ulang kata sandi RADAR",
  text: "Buka tautan berikut",
  html: "<p>Buka tautan berikut</p>",
};

function jsonResponse(status: number): Response {
  return new Response(JSON.stringify({ ok: status < 400 }), {
    status,
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  delete process.env.BREVO_API_KEY;
  delete process.env.RESEND_API_KEY;
  delete process.env.EMAIL_FROM;
});

afterEach(() => {
  delete process.env.BREVO_API_KEY;
  delete process.env.RESEND_API_KEY;
  delete process.env.EMAIL_FROM;
  vi.unstubAllEnvs();
});

describe("parseFromAddress", () => {
  it("parses name and address pairs and bare addresses", () => {
    expect(parseFromAddress("RADAR <reset@example.com>")).toEqual({
      name: "RADAR",
      email: "reset@example.com",
    });
    expect(parseFromAddress('"RADAR Indonesia" <reset@example.com>')).toEqual({
      name: "RADAR Indonesia",
      email: "reset@example.com",
    });
    expect(parseFromAddress("reset@example.com")).toEqual({ email: "reset@example.com" });
  });

  it("rejects malformed or empty senders", () => {
    expect(parseFromAddress("")).toBeNull();
    expect(parseFromAddress("RADAR <>")).toBeNull();
    expect(parseFromAddress("bukan email")).toBeNull();
    expect(parseFromAddress("RADAR <bukan-email>")).toBeNull();
  });
});

describe("isEmailConfigured", () => {
  it("is false without credentials", () => {
    expect(isEmailConfigured()).toBe(false);
  });

  it("requires EMAIL_FROM as a usable sender for Brevo", () => {
    vi.stubEnv("BREVO_API_KEY", "xkeysib-test");
    expect(isEmailConfigured()).toBe(false);

    vi.stubEnv("EMAIL_FROM", "bukan email");
    expect(isEmailConfigured()).toBe(false);

    vi.stubEnv("EMAIL_FROM", "RADAR <reset@example.com>");
    expect(isEmailConfigured()).toBe(true);
  });

  it("is true with only a Resend key", () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    expect(isEmailConfigured()).toBe(true);
  });
});

describe("sendEmail via Brevo", () => {
  it("returns unconfigured while EMAIL_FROM is missing", async () => {
    vi.stubEnv("BREVO_API_KEY", "xkeysib-test");
    const fetchImpl = vi.fn();
    const result = await sendEmail(INPUT, { fetchImpl });
    expect(result).toEqual({ sent: false, reason: "unconfigured" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("posts the transactional payload to the Brevo API with the api-key header", async () => {
    vi.stubEnv("BREVO_API_KEY", "xkeysib-secret");
    vi.stubEnv("EMAIL_FROM", "RADAR <reset@example.com>");
    const fetchImpl = vi.fn(async () => jsonResponse(201));

    const result = await sendEmail(INPUT, { fetchImpl });

    expect(result).toEqual({ sent: true });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.brevo.com/v3/smtp/email");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({
      "api-key": "xkeysib-secret",
      "Content-Type": "application/json",
    });
    expect(JSON.parse(String(init.body))).toEqual({
      sender: { name: "RADAR", email: "reset@example.com" },
      to: [{ email: "warga@example.com" }],
      subject: INPUT.subject,
      textContent: INPUT.text,
      htmlContent: INPUT.html,
    });
  });

  it("accepts a bare sender address", async () => {
    vi.stubEnv("BREVO_API_KEY", "xkeysib-secret");
    vi.stubEnv("EMAIL_FROM", "reset@example.com");
    const fetchImpl = vi.fn(async () => jsonResponse(201));

    await sendEmail(INPUT, { fetchImpl });

    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body)).sender).toEqual({ email: "reset@example.com" });
  });

  it("reports provider-error when Brevo rejects the request", async () => {
    vi.stubEnv("BREVO_API_KEY", "xkeysib-secret");
    vi.stubEnv("EMAIL_FROM", "RADAR <reset@example.com>");
    const fetchImpl = vi.fn(async () => jsonResponse(401));

    expect(await sendEmail(INPUT, { fetchImpl })).toEqual({
      sent: false,
      reason: "provider-error",
    });
  });

  it("reports provider-error when the network call throws", async () => {
    vi.stubEnv("BREVO_API_KEY", "xkeysib-secret");
    vi.stubEnv("EMAIL_FROM", "RADAR <reset@example.com>");
    const fetchImpl = vi.fn(async () => {
      throw new Error("network down");
    });

    expect(await sendEmail(INPUT, { fetchImpl })).toEqual({
      sent: false,
      reason: "provider-error",
    });
  });

  it("prefers Brevo over Resend when both are configured", async () => {
    vi.stubEnv("BREVO_API_KEY", "xkeysib-secret");
    vi.stubEnv("EMAIL_FROM", "RADAR <reset@example.com>");
    vi.stubEnv("RESEND_API_KEY", "re_secret");
    const fetchImpl = vi.fn(async () => jsonResponse(201));

    await sendEmail(INPUT, { fetchImpl });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(String((fetchImpl.mock.calls[0] as unknown as [string])[0])).toContain("api.brevo.com");
  });

  it("still uses Resend when only RESEND_API_KEY is configured", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_secret");
    const fetchImpl = vi.fn(async () => jsonResponse(200));

    expect(await sendEmail(INPUT, { fetchImpl })).toEqual({ sent: true });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.headers).toMatchObject({ Authorization: "Bearer re_secret" });
    expect(JSON.parse(String(init.body)).from).toBe("RADAR <onboarding@resend.dev>");
  });

  it("falls back to Resend when Brevo key exists but EMAIL_FROM is missing", async () => {
    vi.stubEnv("BREVO_API_KEY", "xkeysib-secret");
    vi.stubEnv("RESEND_API_KEY", "re_secret");
    const fetchImpl = vi.fn(async () => jsonResponse(200));

    expect(await sendEmail(INPUT, { fetchImpl })).toEqual({ sent: true });
    expect(String((fetchImpl.mock.calls[0] as unknown as [string])[0])).toContain("api.resend.com");
  });
});
