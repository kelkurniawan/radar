"use client";

import { CircleAlert, LoaderCircle, LogIn } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { safeNextPath } from "@/components/auth/safeNext";
import {
  errorBannerClass,
  fieldClass,
  labelClass,
  primaryButtonClass,
} from "@/components/auth/formStyles";

interface SignInFormProps {
  nextParam: string;
}

export function SignInForm({ nextParam }: SignInFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError("Email wajib diisi.");
      return;
    }
    if (!password) {
      setError("Kata sandi wajib diisi.");
      return;
    }
    setPending(true);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: trimmedEmail, password }),
      });
      const body = (await response.json().catch(() => null)) as
        | { user?: unknown; error?: { message?: string } }
        | null;
      if (!response.ok || !body?.user) {
        setError(body?.error?.message ?? "Email atau kata sandi tidak cocok.");
        setPending(false);
        return;
      }
      const destination = safeNextPath(nextParam, "/");
      router.replace(destination);
      router.refresh();
      setPending(false);
    } catch {
      setError("Tidak dapat terhubung ke server. Coba lagi.");
      setPending(false);
    }
  }

  return (
    <>
      <form noValidate onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="signin-email" className={labelClass}>
            Email
          </label>
          <input
            id="signin-email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            data-testid="signin-email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="nama@contoh.com"
            className={fieldClass}
            aria-invalid={error ? true : undefined}
            disabled={pending}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="signin-password" className={labelClass}>
            Kata sandi
          </label>
          <input
            id="signin-password"
            name="password"
            type="password"
            autoComplete="current-password"
            data-testid="signin-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Kata sandi kamu"
            className={fieldClass}
            aria-invalid={error ? true : undefined}
            disabled={pending}
          />
        </div>
        {error ? (
          <div data-testid="signin-error" role="alert" className={errorBannerClass}>
            <CircleAlert className="mt-0.5 size-4 shrink-0 text-[#b4421c]" strokeWidth={2.25} aria-hidden="true" />
            <span className="min-w-0 break-words">{error}</span>
          </div>
        ) : null}
        <button type="submit" data-testid="signin-submit" disabled={pending} className={primaryButtonClass}>
          {pending ? (
            <LoaderCircle className="size-4 animate-spin" strokeWidth={2.4} aria-hidden="true" />
          ) : (
            <LogIn className="size-4" strokeWidth={2.4} aria-hidden="true" />
          )}
          {pending ? "Memproses…" : "Masuk"}
        </button>
      </form>
    </>
  );
}
