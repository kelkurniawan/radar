"use client";

import { CircleAlert, Link2, LoaderCircle, MailCheck, Send } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import {
  errorBannerClass,
  fieldClass,
  hintClass,
  labelClass,
  primaryButtonClass,
  secondaryButtonClass,
  successBannerClass,
} from "@/components/auth/formStyles";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const GENERIC_SUCCESS_MESSAGE =
  "Jika email terdaftar, tautan atur ulang sudah dikirim. Cek kotak masuk dan folder spam.";

interface ForgotResponseBody {
  ok?: boolean;
  delivered?: boolean;
  emailConfigured?: boolean;
  previewUrl?: string;
  error?: { code?: string; message?: string; field?: string };
}

interface ForgotResult {
  delivered: boolean;
  emailConfigured: boolean;
  previewUrl?: string;
}

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ForgotResult | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setResult(null);
      setError("Email wajib diisi.");
      return;
    }
    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setResult(null);
      setError("Masukkan alamat email yang valid.");
      return;
    }
    setPending(true);
    try {
      const response = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: trimmedEmail }),
      });
      const body = (await response.json().catch(() => null)) as ForgotResponseBody | null;
      if (!response.ok || !body?.ok) {
        setResult(null);
        setError(body?.error?.message ?? "Permintaan gagal diproses. Coba lagi.");
        setPending(false);
        return;
      }
      const previewUrl =
        typeof body.previewUrl === "string" && body.previewUrl.length > 0
          ? body.previewUrl
          : undefined;
      setResult({
        delivered: Boolean(body.delivered),
        emailConfigured: body.emailConfigured !== false,
        previewUrl,
      });
      setPending(false);
    } catch {
      setResult(null);
      setError("Tidak dapat terhubung ke server. Coba lagi.");
      setPending(false);
    }
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="forgot-email" className={labelClass}>
          Email
        </label>
        <input
          id="forgot-email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          data-testid="forgot-email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="nama@contoh.com"
          className={fieldClass}
          aria-describedby="forgot-email-hint"
          aria-invalid={error ? true : undefined}
          disabled={pending}
        />
        <p id="forgot-email-hint" className={hintClass}>
          Gunakan email yang sama dengan saat mendaftar akun RADAR.
        </p>
      </div>
      {error ? (
        <div data-testid="forgot-error" role="alert" className={errorBannerClass}>
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-[#b4421c]" strokeWidth={2.25} aria-hidden="true" />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      ) : null}
      <button type="submit" data-testid="forgot-submit" disabled={pending} className={primaryButtonClass}>
        {pending ? (
          <LoaderCircle className="size-4 animate-spin" strokeWidth={2.4} aria-hidden="true" />
        ) : (
          <Send className="size-4" strokeWidth={2.4} aria-hidden="true" />
        )}
        {pending ? "Memproses…" : "Kirim tautan atur ulang"}
      </button>
      {result ? (
        <div data-testid="forgot-status" role="status" className="flex flex-col gap-3">
          <div className={successBannerClass}>
            <MailCheck className="mt-0.5 size-4 shrink-0 text-moss" strokeWidth={2.25} aria-hidden="true" />
            <span className="min-w-0 break-words">{GENERIC_SUCCESS_MESSAGE}</span>
          </div>
          {result.previewUrl ? (
            <div
              data-testid="forgot-preview"
              className="flex items-start gap-2.5 rounded-[16px] border border-amber/60 bg-sand px-3.5 py-3 text-[12.5px] font-medium leading-relaxed text-ink"
            >
              <Link2 className="mt-0.5 size-4 shrink-0 text-moss" strokeWidth={2.25} aria-hidden="true" />
              <span className="min-w-0 break-words">
                Mode pratinjau (email belum terkonfigurasi):{" "}
                <a
                  href={result.previewUrl}
                  data-testid="forgot-preview-link"
                  className="font-bold text-forest underline decoration-moss/40 underline-offset-2 transition-colors hover:text-moss"
                >
                  buka tautan reset
                </a>
              </span>
            </div>
          ) : !result.emailConfigured ? (
            <div
              data-testid="forgot-unconfigured"
              className="flex items-start gap-2.5 rounded-[16px] border border-line bg-sand px-3.5 py-3 text-[12.5px] font-medium leading-relaxed text-ink"
            >
              <CircleAlert className="mt-0.5 size-4 shrink-0 text-[#b4421c]" strokeWidth={2.25} aria-hidden="true" />
              <span className="min-w-0 break-words">
                Pengiriman email belum dikonfigurasi di server ini, jadi tautan atur ulang belum
                bisa dikirim. Hubungi pengelola RADAR untuk bantuan.
              </span>
            </div>
          ) : null}
          <Link
            href="/signin"
            data-testid="forgot-back-signin"
            className={`${secondaryButtonClass} self-start`}
          >
            Kembali ke halaman masuk
          </Link>
        </div>
      ) : null}
    </form>
  );
}
