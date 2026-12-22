import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { SignInForm } from "@/components/auth/SignInForm";
import { authHrefWithNext } from "@/components/auth/safeNext";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Masuk — RADAR" };

interface SignInPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function SignInPage({ searchParams }: SignInPageProps) {
  const params = await searchParams;
  const nextParam = typeof params.next === "string" ? params.next : "";
  const resetNotice = params.reset === "success";
  const signUpHref = authHrefWithNext("/signup", nextParam);

  return (
    <div className="rk-paper flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="flex flex-1 flex-col items-center px-3 py-6 sm:px-6 sm:py-14 lg:px-8">
        <section className="rk-rise w-full max-w-[460px] rounded-[22px] border border-line bg-card p-4 shadow-panel sm:rounded-[24px] sm:p-7">
          <p className="rk-eyebrow text-[10px] text-moss">Akun RADAR</p>
          <h1 className="mt-2 text-[26px] font-extrabold leading-tight tracking-[-0.03em] text-ink">
            Masuk ke akunmu
          </h1>
          <p className="mt-2 text-[13.5px] leading-relaxed text-muted">
            Panduan wisata Jabodetabek bisa dibaca langsung tanpa akun. Masuk untuk melapor kondisi
            jalan di peta live dan menyimpan jadwal perjalanan di akun, termasuk menerima
            pengingat. Tanpa akun, jadwal perjalanan hanya tersimpan di browser ini.
          </p>
          <SignInForm nextParam={nextParam} resetNotice={resetNotice} />
          <p className="mt-5 text-center text-[13px] leading-relaxed text-muted">
            Belum punya akun?{" "}
            <Link
              href={signUpHref}
              data-testid="signin-to-signup-link"
              className="font-bold text-forest underline decoration-moss/40 underline-offset-2 transition-colors hover:text-moss"
            >
              Daftar di sini
            </Link>
          </p>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
