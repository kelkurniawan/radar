"use client";

import { CheckCircle2, CircleAlert, KeyRound, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  errorBannerClass,
  fieldClass,
  hintClass,
  labelClass,
  primaryButtonClass,
  successBannerClass,
} from "@/components/auth/formStyles";

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 200;
const REDIRECT_DELAY_MS = 1500;

const INVALID_TOKEN_MESSAGE = "Tautan reset tidak valid atau sudah kedaluwarsa.";
const SUCCESS_MESSAGE = "Kata sandi berhasil diubah. Silakan masuk dengan kata sandi baru.";

interface ResetResponseBody {
  ok?: boolean;
  valid?: boolean;
  error?: { code?: string; message?: string; field?: string };
}

interface ResetPasswordFormProps {
  token: string;
}

export function ResetPasswordForm({ token }: ResetPasswordFormProps) {
  const router = useRouter();
  const [invalidToken, setInvalidToken] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [pending, setPending] = useState(false);
  const redirectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const completedRef = useRef(false);

  // Pre-check the link so an expired or already used token shows the invalid state immediately.
  useEffect(() => {
    let cancelled = false;
    async function checkToken() {
      try {
        const response = await fetch(
          `/api/auth/reset-password?token=${encodeURIComponent(token)}`,
          { cache: "no-store" },
        );
        if (!response.ok) return;
        const body = (await response.json().catch(() => null)) as ResetResponseBody | null;
        // Ignore a late status response once this form already changed the password.
        if (!cancelled && !completedRef.current && body && body.valid === false) {
          setInvalidToken(true);
        }
      } catch {
        // Best effort only: submitting the form will surface any token problem from the API.
      }
    }
    void checkToken();
    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    return () => {
      if (redirectTimer.current !== null) clearTimeout(redirectTimer.current);
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || success) return;
    setError(null);
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError("Kata sandi minimal 8 karakter.");
      return;
    }
    if (password.length > MAX_PASSWORD_LENGTH) {
      setError("Kata sandi harus 8–200 karakter.");
      return;
    }
    if (confirm !== password) {
      setError("Konfirmasi kata sandi tidak cocok.");
      return;
    }
    setPending(true);
    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const body = (await response.json().catch(() => null)) as ResetResponseBody | null;
      if (!response.ok || !body?.ok) {
        setError(body?.error?.message ?? "Atur ulang kata sandi gagal. Coba lagi.");
        setPending(false);
        return;
      }
      setSuccess(true);
      completedRef.current = true;
      setPending(false);
      redirectTimer.current = setTimeout(() => {
        router.replace("/signin?reset=success");
        router.refresh();
      }, REDIRECT_DELAY_MS);
    } catch {
      setError("Tidak dapat terhubung ke server. Coba lagi.");
      setPending(false);
    }
  }

  if (invalidToken) {
    return (
      <div className="mt-6 flex flex-col gap-4">
        <div data-testid="reset-invalid" role="alert" className={errorBannerClass}>
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-[#b4421c]" strokeWidth={2.25} aria-hidden="true" />
          <span className="min-w-0 break-words">{INVALID_TOKEN_MESSAGE}</span>
        </div>
        <p className="text-[13px] leading-relaxed text-muted">
          Tautan hanya berlaku 30 menit dan bisa dipakai sekali. Minta tautan baru untuk mengatur
          ulang kata sandi.
        </p>
        <Link
          href="/lupa-sandi"
          data-testid="reset-invalid-forgot-link"
          className={`${primaryButtonClass} w-full`}
        >
          Minta tautan baru
        </Link>
        <Link
          href="/signin"
          data-testid="reset-invalid-signin-link"
          className="text-center text-[13px] font-bold text-forest underline decoration-moss/40 underline-offset-2 transition-colors hover:text-moss"
        >
          Kembali ke halaman masuk
        </Link>
      </div>
    );
  }

  if (success) {
    return (
      <div className="mt-6 flex flex-col gap-4">
        <div data-testid="reset-success" role="status" className={successBannerClass}>
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-moss" strokeWidth={2.25} aria-hidden="true" />
          <span className="min-w-0 break-words">{SUCCESS_MESSAGE}</span>
        </div>
        <Link
          href="/signin?reset=success"
          data-testid="reset-success-signin-link"
          className={`${primaryButtonClass} w-full`}
        >
          Masuk sekarang
        </Link>
        <p className="text-center text-[12.5px] leading-relaxed text-muted">
          Mengalihkan ke halaman masuk...
        </p>
      </div>
    );
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="reset-password" className={labelClass}>
          Kata sandi baru
        </label>
        <input
          id="reset-password"
          name="password"
          type="password"
          autoComplete="new-password"
          data-testid="reset-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="Minimal 8 karakter"
          className={fieldClass}
          aria-describedby="reset-password-hint"
          aria-invalid={error ? true : undefined}
          disabled={pending}
        />
        <p id="reset-password-hint" className={hintClass}>
          Minimal 8 karakter. Gunakan kombinasi yang hanya kamu ketahui.
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="reset-password-confirm" className={labelClass}>
          Ulangi kata sandi baru
        </label>
        <input
          id="reset-password-confirm"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          data-testid="reset-password-confirm"
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          placeholder="Ketik ulang kata sandi baru"
          className={fieldClass}
          aria-invalid={error ? true : undefined}
          disabled={pending}
        />
      </div>
      {error ? (
        <div data-testid="reset-error" role="alert" className={errorBannerClass}>
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-[#b4421c]" strokeWidth={2.25} aria-hidden="true" />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      ) : null}
      <button type="submit" data-testid="reset-submit" disabled={pending} className={primaryButtonClass}>
        {pending ? (
          <LoaderCircle className="size-4 animate-spin" strokeWidth={2.4} aria-hidden="true" />
        ) : (
          <KeyRound className="size-4" strokeWidth={2.4} aria-hidden="true" />
        )}
        {pending ? "Memproses…" : "Simpan kata sandi baru"}
      </button>
    </form>
  );
}
