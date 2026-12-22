import type { Metadata } from "next";
import Link from "next/link";
import { CircleAlert } from "lucide-react";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { ResetPasswordForm } from "@/components/auth/ResetPasswordForm";
import { errorBannerClass, primaryButtonClass } from "@/components/auth/formStyles";
import { peekPasswordResetToken } from "@/lib/server/passwordReset";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Atur ulang kata sandi — RADAR" };

const INVALID_TOKEN_MESSAGE = "Tautan reset tidak valid atau sudah kedaluwarsa.";

interface ResetPasswordPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function ResetPasswordPage({ searchParams }: ResetPasswordPageProps) {
  const params = await searchParams;
  const rawToken = params.token;
  const token = typeof rawToken === "string" ? rawToken.trim() : "";

  let tokenValid = token.length > 0;
  if (tokenValid) {
    try {
      tokenValid = await peekPasswordResetToken(token);
    } catch {
      // If the pre-check cannot read the store, keep the form so submitting surfaces the real error.
      tokenValid = true;
    }
  }

  return (
    <div className="rk-paper flex min-h-dvh flex-col">
      <SiteHeader allowSessionFallback />
      <main className="flex flex-1 flex-col items-center px-3 py-6 sm:px-6 sm:py-14 lg:px-8">
        <section className="rk-rise w-full max-w-[460px] rounded-[22px] border border-line bg-card p-4 shadow-panel sm:rounded-[24px] sm:p-7">
          <p className="rk-eyebrow text-[10px] text-moss">Akun RADAR</p>
          <h1 className="mt-2 text-[26px] font-extrabold leading-tight tracking-[-0.03em] text-ink">
            Atur ulang kata sandi
          </h1>
          {tokenValid ? (
            <>
              <p className="mt-2 text-[13.5px] leading-relaxed text-muted">
                Buat kata sandi baru untuk akun RADAR kamu. Tautan ini berlaku 30 menit dan hanya
                bisa dipakai sekali. Setelah berhasil, kamu akan diarahkan ke halaman masuk.
              </p>
              <ResetPasswordForm token={token} />
            </>
          ) : (
            <>
              <div data-testid="reset-invalid" role="alert" className={`${errorBannerClass} mt-5`}>
                <CircleAlert className="mt-0.5 size-4 shrink-0 text-[#b4421c]" strokeWidth={2.25} aria-hidden="true" />
                <span className="min-w-0 break-words">{INVALID_TOKEN_MESSAGE}</span>
              </div>
              <p className="mt-4 text-[13px] leading-relaxed text-muted">
                Tautan atur ulang hanya berlaku 30 menit dan bisa dipakai sekali. Minta tautan baru
                untuk melanjutkan.
              </p>
              <Link
                href="/lupa-sandi"
                data-testid="reset-invalid-forgot-link"
                className={`${primaryButtonClass} mt-5 w-full`}
              >
                Minta tautan baru
              </Link>
              <p className="mt-4 text-center text-[13px] leading-relaxed text-muted">
                <Link
                  href="/signin"
                  data-testid="reset-invalid-signin-link"
                  className="font-bold text-forest underline decoration-moss/40 underline-offset-2 transition-colors hover:text-moss"
                >
                  Kembali ke halaman masuk
                </Link>
              </p>
            </>
          )}
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
