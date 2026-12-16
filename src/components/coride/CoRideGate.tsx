import Link from "next/link";
import { ArrowRight, Lock, ShieldCheck, UserPlus, UsersRound } from "lucide-react";
import { primaryButtonClass, secondaryButtonClass } from "@/components/auth/formStyles";

/** Signed-out gate for /coride. Renders no post data at all so nothing private can leak. */
export function CoRideGate() {
  return (
    <section
      data-testid="coride-gate"
      className="mx-auto flex w-full max-w-[1320px] flex-1 items-center px-4 py-10 sm:px-6 sm:py-16 lg:px-8"
    >
      <div className="rk-rise mx-auto w-full max-w-[680px] rounded-[24px] border border-line bg-card p-5 shadow-panel sm:p-8">
        <span
          className="inline-flex size-12 items-center justify-center rounded-full bg-mint text-forest"
          aria-hidden="true"
        >
          <UsersRound className="size-5" strokeWidth={2.2} />
        </span>
        <p className="rk-eyebrow mt-4 text-[10px] text-moss">Co-ride RuteKita</p>
        <h1 className="mt-2 text-[26px] font-extrabold leading-tight tracking-[-0.03em] text-ink sm:text-[32px]">
          Masuk dulu untuk cari dan bagikan tumpangan
        </h1>
        <p className="mt-3 max-w-[60ch] text-[14px] leading-relaxed text-muted">
          Co-ride menghubungkan komuter dengan rute searah. Buat akun gratis untuk menawarkan
          tumpangan, melihat tumpangan yang cocok, dan mengirim atau menerima permintaan.
        </p>
        <ul className="mt-5 flex flex-col gap-2.5">
          <li className="flex items-start gap-2.5 rounded-[16px] bg-sand px-3.5 py-3">
            <Lock className="mt-0.5 size-4 shrink-0 text-moss" strokeWidth={2.3} aria-hidden="true" />
            <span className="min-w-0 text-[13px] leading-relaxed text-ink/85">
              Alamat lengkap titik jemput dan antar tidak pernah ditampilkan sebelum permintaan
              co-ride diterima.
            </span>
          </li>
          <li className="flex items-start gap-2.5 rounded-[16px] bg-sand px-3.5 py-3">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-moss" strokeWidth={2.3} aria-hidden="true" />
            <span className="min-w-0 text-[13px] leading-relaxed text-ink/85">
              Hanya pengguna yang masuk yang dapat membuat postingan atau bergabung ke co-ride.
            </span>
          </li>
        </ul>
        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
          <Link
            href="/signin?next=/coride"
            data-testid="coride-signin-link"
            className={`${primaryButtonClass} w-full sm:w-auto`}
          >
            Masuk untuk lanjut
            <ArrowRight className="size-4" strokeWidth={2.4} aria-hidden="true" />
          </Link>
          <Link
            href="/signup?next=/coride"
            data-testid="coride-signup-link"
            className={`${secondaryButtonClass} h-11 w-full sm:w-auto`}
          >
            <UserPlus className="size-4" strokeWidth={2.4} aria-hidden="true" />
            Daftar akun baru
          </Link>
        </div>
      </div>
    </section>
  );
}
