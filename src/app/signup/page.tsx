import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { SignUpForm } from "@/components/auth/SignUpForm";
import { authHrefWithNext } from "@/components/auth/safeNext";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Daftar — RuteKita" };

interface SignUpPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function SignUpPage({ searchParams }: SignUpPageProps) {
  const params = await searchParams;
  const nextParam = typeof params.next === "string" ? params.next : "";
  const signInHref = authHrefWithNext("/signin", nextParam);

  return (
    <div className="rk-paper flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="flex flex-1 flex-col items-center px-3 py-6 sm:px-6 sm:py-14 lg:px-8">
        <section className="rk-rise w-full max-w-[480px] rounded-[22px] border border-line bg-card p-4 shadow-panel sm:rounded-[24px] sm:p-7">
          <p className="rk-eyebrow text-[10px] text-moss">Akun RuteKita</p>
          <h1 className="mt-2 text-[26px] font-extrabold leading-tight tracking-[-0.03em] text-ink">
            Buat akun baru
          </h1>
          <p className="mt-2 text-[13.5px] leading-relaxed text-muted">
            Akun diperlukan untuk membuka panduan wisata Jabodetabek serta membuat atau ikut
            co-ride. Detail alamat jemput dan antar tetap privat sampai permintaan co-ride diterima.
          </p>
          <SignUpForm nextParam={nextParam} />
          <p className="mt-5 text-center text-[13px] leading-relaxed text-muted">
            Sudah punya akun?{" "}
            <Link
              href={signInHref}
              data-testid="signup-to-signin-link"
              className="font-bold text-forest underline decoration-moss/40 underline-offset-2 transition-colors hover:text-moss"
            >
              Masuk di sini
            </Link>
          </p>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
