import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { ForgotPasswordForm } from "@/components/auth/ForgotPasswordForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Lupa kata sandi — RADAR" };

export default function ForgotPasswordPage() {
  return (
    <div className="rk-paper flex min-h-dvh flex-col">
      <SiteHeader allowSessionFallback />
      <main className="flex flex-1 flex-col items-center px-3 py-6 sm:px-6 sm:py-14 lg:px-8">
        <section className="rk-rise w-full max-w-[460px] rounded-[22px] border border-line bg-card p-4 shadow-panel sm:rounded-[24px] sm:p-7">
          <p className="rk-eyebrow text-[10px] text-moss">Akun RADAR</p>
          <h1 className="mt-2 text-[26px] font-extrabold leading-tight tracking-[-0.03em] text-ink">
            Lupa kata sandi?
          </h1>
          <p className="mt-2 text-[13.5px] leading-relaxed text-muted">
            Masukkan email yang terdaftar di akun RADAR. Kami akan mengirim tautan untuk membuat
            kata sandi baru. Tautan berlaku 30 menit dan hanya bisa dipakai sekali.
          </p>
          <ForgotPasswordForm />
          <p className="mt-5 text-center text-[13px] leading-relaxed text-muted">
            Sudah ingat kata sandimu?{" "}
            <Link
              href="/signin"
              data-testid="forgot-page-signin-link"
              className="font-bold text-forest underline decoration-moss/40 underline-offset-2 transition-colors hover:text-moss"
            >
              Kembali ke halaman masuk
            </Link>
          </p>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
