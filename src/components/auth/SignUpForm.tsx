"use client";

import { CircleAlert, LoaderCircle, UserPlus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { safeNextPath } from "@/components/auth/safeNext";
import {
  errorBannerClass,
  fieldClass,
  hintClass,
  labelClass,
  primaryButtonClass,
} from "@/components/auth/formStyles";

interface SignUpFormProps {
  nextParam: string;
}

export function SignUpForm({ nextParam }: SignUpFormProps) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [homeArea, setHomeArea] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError(null);
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    const trimmedHomeArea = homeArea.trim();
    if (trimmedName.length < 2) {
      setError("Nama minimal 2 karakter.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmedEmail)) {
      setError("Masukkan alamat email yang valid.");
      return;
    }
    if (password.length < 8) {
      setError("Kata sandi minimal 8 karakter.");
      return;
    }
    if (trimmedHomeArea.length < 2) {
      setError("Area rumah minimal 2 karakter, misalnya nama kecamatan atau kawasan.");
      return;
    }
    setPending(true);
    try {
      const response = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          email: trimmedEmail,
          password,
          homeArea: trimmedHomeArea,
        }),
      });
      const body = (await response.json().catch(() => null)) as
        | { user?: unknown; error?: { message?: string } }
        | null;
      if (!response.ok || !body?.user) {
        setError(body?.error?.message ?? "Pendaftaran gagal. Coba lagi.");
        setPending(false);
        return;
      }
      const destination = safeNextPath(nextParam, "/coride");
      router.replace(destination);
      router.refresh();
      setPending(false);
    } catch {
      setError("Tidak dapat terhubung ke server. Coba lagi.");
      setPending(false);
    }
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="signup-name" className={labelClass}>
          Nama lengkap
        </label>
        <input
          id="signup-name"
          name="name"
          type="text"
          autoComplete="name"
          data-testid="signup-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="mis. Rani Pratama"
          className={fieldClass}
          aria-invalid={error ? true : undefined}
          disabled={pending}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="signup-email" className={labelClass}>
          Email
        </label>
        <input
          id="signup-email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          data-testid="signup-email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="nama@contoh.com"
          className={fieldClass}
          aria-invalid={error ? true : undefined}
          disabled={pending}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="signup-password" className={labelClass}>
          Kata sandi
        </label>
        <input
          id="signup-password"
          name="password"
          type="password"
          autoComplete="new-password"
          data-testid="signup-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="Minimal 8 karakter"
          className={fieldClass}
          aria-describedby="signup-password-hint"
          aria-invalid={error ? true : undefined}
          disabled={pending}
        />
        <p id="signup-password-hint" className={hintClass}>
          Minimal 8 karakter. Gunakan kombinasi yang hanya kamu ketahui.
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="signup-home-area" className={labelClass}>
          Area rumah
        </label>
        <input
          id="signup-home-area"
          name="homeArea"
          type="text"
          autoComplete="address-level3"
          data-testid="signup-home-area"
          value={homeArea}
          onChange={(event) => setHomeArea(event.target.value)}
          placeholder="mis. Bekasi Barat, Depok, Tangerang"
          className={fieldClass}
          aria-describedby="signup-home-area-hint"
          aria-invalid={error ? true : undefined}
          disabled={pending}
        />
        <p id="signup-home-area-hint" className={hintClass}>
          Cukup area umum untuk ditampilkan ke pengguna lain. Alamat lengkap tidak pernah ditampilkan
          sebelum permintaan co-ride diterima.
        </p>
      </div>
      {error ? (
        <div data-testid="signup-error" role="alert" className={errorBannerClass}>
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-[#b4421c]" strokeWidth={2.25} aria-hidden="true" />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      ) : null}
      <button type="submit" data-testid="signup-submit" disabled={pending} className={primaryButtonClass}>
        {pending ? (
          <LoaderCircle className="size-4 animate-spin" strokeWidth={2.4} aria-hidden="true" />
        ) : (
          <UserPlus className="size-4" strokeWidth={2.4} aria-hidden="true" />
        )}
        {pending ? "Memproses…" : "Buat akun"}
      </button>
    </form>
  );
}
