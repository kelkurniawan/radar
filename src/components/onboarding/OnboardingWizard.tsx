"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BellRing,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  IdCard,
  LoaderCircle,
  MapPin,
  Send,
  Share,
  Smartphone,
  X,
} from "lucide-react";
import { fieldClass, hintClass, labelClass } from "@/components/auth/formStyles";
import { LocationCombobox } from "@/components/LocationCombobox";
import { InstallAppButton } from "@/components/pwa/InstallAppButton";
import { usePwaInstall } from "@/components/pwa/PwaProvider";
import {
  ALERT_RADIUS_OPTIONS,
  base64UrlToUint8Array,
  birthDateMax,
  formatPhoneInput,
  normalizeAlertRadius,
  placeFromCommuterLocation,
  profilePlaceOrNull,
  validateEmailLoose,
  type AlertRadius,
} from "@/components/onboarding/personalization";
import { COMMUTER_LOCATIONS } from "@/lib/engine/locations";
import type { CommuterLocation } from "@/types/commute";
import type { ProfilePlace, PublicUser } from "@/types/auth";

type Step = 1 | 2 | 3 | 4;
const TOTAL_STEPS = 4;

interface ProfileError {
  message: string;
  field: string | null;
}

type PushState =
  | "idle"
  | "requesting"
  | "subscribed"
  | "denied"
  | "unsupported"
  | "unavailable"
  | "error";

interface SelectedPlace {
  id: string | null;
  label: string;
  lat: number;
  lng: number;
}

const PUSH_LABELS: Record<PushState, string> = {
  idle: "Belum aktif",
  requesting: "Meminta izin",
  subscribed: "Aktif",
  denied: "Izin ditolak",
  unsupported: "Tidak didukung",
  unavailable: "Belum tersedia",
  error: "Gagal",
};

const primaryButtonClass =
  "inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-forest px-4 text-[14px] font-bold text-paper transition-colors duration-150 hover:bg-moss disabled:cursor-not-allowed disabled:opacity-60";

const secondaryButtonClass =
  "inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-line bg-card px-4 text-[13.5px] font-bold text-ink transition-colors duration-150 hover:border-moss/40 hover:bg-mint/60";

function selectedFromProfile(place: ProfilePlace | null | undefined): SelectedPlace | null {
  const clean = profilePlaceOrNull(place);
  return clean ? { id: null, label: clean.label, lat: clean.lat, lng: clean.lng } : null;
}

function toProfilePlace(place: SelectedPlace | null): ProfilePlace | null {
  if (!place) return null;
  return { label: place.label, lat: place.lat, lng: place.lng };
}

async function ensureServiceWorker(): Promise<ServiceWorkerRegistration> {
  if (!("serviceWorker" in navigator)) {
    throw new Error("Browser ini belum mendukung service worker.");
  }
  const existing = await navigator.serviceWorker.getRegistration();
  if (!existing) {
    await navigator.serviceWorker.register("/sw.js");
  }
  return navigator.serviceWorker.ready;
}

/** Keeps user-facing copy in Indonesian even when the browser throws an English DOMException. */
function pushErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    if (error.message.startsWith("Browser ini belum mendukung service worker.")) {
      return error.message;
    }
    if (error.message.startsWith("Langganan push") || error.message.startsWith("Server menolak")) {
      return error.message;
    }
    if (error.message.startsWith("Kunci notifikasi")) {
      return "Kunci notifikasi tidak valid. Coba lagi nanti.";
    }
  }
  return "Gagal mengaktifkan notifikasi. Coba lagi.";
}

export function OnboardingWizard({ initialUser }: { initialUser: PublicUser }) {
  const router = useRouter();
  const { canInstall, isStandalone, isIos } = usePwaInstall();

  const initialHome = selectedFromProfile(initialUser.home);
  const initialWork = selectedFromProfile(initialUser.work);
  const userCode = initialUser.userCode ?? "-";

  const [step, setStep] = useState<Step>(1);
  const [email, setEmail] = useState(initialUser.email ?? "");
  const [phone, setPhone] = useState(() => formatPhoneInput(initialUser.phone));
  const [birthDate, setBirthDate] = useState(initialUser.birthDate ?? "");
  const [maxBirthDate] = useState(() => birthDateMax());
  const [profileError, setProfileError] = useState<ProfileError | null>(null);
  const [home, setHome] = useState<SelectedPlace | null>(initialHome);
  const [work, setWork] = useState<SelectedPlace | null>(initialWork);
  const [homeQuery, setHomeQuery] = useState(initialHome?.label ?? "");
  const [workQuery, setWorkQuery] = useState(initialWork?.label ?? "");
  const [radius, setRadius] = useState<AlertRadius>(() =>
    normalizeAlertRadius(initialUser.alertRadiusKm),
  );
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [showEmptyNote, setShowEmptyNote] = useState(false);

  const [pushState, setPushState] = useState<PushState>("idle");
  const [pushMessage, setPushMessage] = useState<string | null>(null);
  const [testState, setTestState] = useState<"idle" | "sending" | "sent" | "error">("idle");

  const headingRef = useRef<HTMLHeadingElement>(null);
  const savingRef = useRef(false);
  const hasAnyPlace = Boolean(home || work);

  const showHome = (location: CommuterLocation) => {
    setHome({ id: location.id, ...placeFromCommuterLocation(location) });
    setHomeQuery(location.name);
    setShowEmptyNote(false);
  };

  const showWork = (location: CommuterLocation) => {
    setWork({ id: location.id, ...placeFromCommuterLocation(location) });
    setWorkQuery(location.name);
    setShowEmptyNote(false);
  };

  const clearHome = () => {
    setHome(null);
    setHomeQuery("");
  };

  const clearWork = () => {
    setWork(null);
    setWorkQuery("");
  };

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, [step]);

  useEffect(() => {
    if (!savedNotice) return;
    const timer = window.setTimeout(() => setSavedNotice(null), 2600);
    return () => window.clearTimeout(timer);
  }, [savedNotice]);

  // Reflect an existing push subscription or a previously denied permission on first paint.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (
      !("Notification" in window) ||
      !("serviceWorker" in navigator) ||
      !("PushManager" in window)
    ) {
      setPushState("unsupported");
      setPushMessage("Browser ini belum mendukung notifikasi push.");
      return;
    }
    if (Notification.permission === "denied") {
      setPushState("denied");
      setPushMessage(
        "Izin notifikasi diblokir. Buka pengaturan situs di browser, izinkan notifikasi untuk RADAR, lalu coba lagi.",
      );
      return;
    }
    if (Notification.permission !== "granted") return;

    let cancelled = false;
    void (async () => {
      try {
        const registration = await navigator.serviceWorker.getRegistration();
        const subscription = await registration?.pushManager.getSubscription();
        if (!cancelled && subscription) {
          setPushState((current) => (current === "idle" ? "subscribed" : current));
        }
      } catch {
        // An unreadable registration just means the user can enable push again.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Re-registers the browser's existing subscription so the server stores the
  // edited home/work points and radius; the webhook cannot read session cookies.
  const refreshSubscription = useCallback(async (): Promise<void> => {
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      if (!subscription) return;
      const serialized = subscription.toJSON();
      const endpoint = serialized.endpoint ?? subscription.endpoint;
      const p256dh = serialized.keys?.p256dh;
      const auth = serialized.keys?.auth;
      if (!endpoint || !p256dh || !auth) return;
      await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          subscription: { endpoint, keys: { p256dh, auth } },
          radiusKm: radius,
        }),
      });
    } catch {
      // Best effort: the saved profile still applies once the user re-enables push.
    }
  }, [radius]);

  // Saves only the profile fields; omitted keys (places, radius) stay untouched on the server.
  const persistProfile = useCallback(async (): Promise<boolean> => {
    if (savingRef.current) return false;
    const trimmedEmail = email.trim();
    if (!validateEmailLoose(trimmedEmail)) {
      setProfileError({ message: "Masukkan alamat email yang valid.", field: "email" });
      return false;
    }
    savingRef.current = true;
    setSaving(true);
    setProfileError(null);
    try {
      const trimmedPhone = phone.trim();
      const trimmedBirthDate = birthDate.trim();
      const response = await fetch("/api/profile", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: trimmedEmail,
          phone: trimmedPhone.length > 0 ? trimmedPhone : null,
          birthDate: trimmedBirthDate.length > 0 ? trimmedBirthDate : null,
        }),
      });
      const body = (await response.json().catch(() => null)) as
        | { error?: { message?: string; field?: string } }
        | null;
      if (!response.ok) {
        setProfileError({
          message: body?.error?.message ?? "Gagal menyimpan profil. Coba lagi.",
          field: body?.error?.field ?? null,
        });
        return false;
      }
      setSavedNotice("Tersimpan");
      return true;
    } catch {
      setProfileError({ message: "Tidak dapat terhubung ke server. Coba lagi.", field: null });
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [email, phone, birthDate]);

  const handleProfileContinue = async () => {
    if (saving) return;
    const ok = await persistProfile();
    if (ok) setStep(2);
  };

  const persistLocations = useCallback(async (includePlaces = true): Promise<boolean> => {
    if (savingRef.current) return false;
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      const response = await fetch("/api/profile", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          includePlaces
            ? {
                home: toProfilePlace(home),
                work: toProfilePlace(work),
                alertRadiusKm: radius,
              }
            : { alertRadiusKm: radius },
        ),
      });
      const body = (await response.json().catch(() => null)) as
        | { error?: { message?: string } }
        | null;
      if (!response.ok) {
        setSaveError(body?.error?.message ?? "Gagal menyimpan lokasi. Coba lagi.");
        return false;
      }
      setSavedNotice("Tersimpan");
      if (includePlaces && pushState === "subscribed") {
        void refreshSubscription();
      }
      return true;
    } catch {
      setSaveError("Tidak dapat terhubung ke server. Coba lagi.");
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [home, work, radius, pushState, refreshSubscription]);

  const handleContinue = async () => {
    if (saving) return;
    if (!hasAnyPlace) {
      setShowEmptyNote(true);
      return;
    }
    const ok = await persistLocations(true);
    if (ok) {
      setShowEmptyNote(false);
      setStep(3);
    }
  };

  const handleSkipLocations = async () => {
    if (saving) return;
    const ok = await persistLocations(false);
    if (ok) {
      setShowEmptyNote(false);
      setStep(3);
    }
  };

  const enablePush = useCallback(async () => {
    if (pushState === "requesting" || pushState === "subscribed") return;
    setPushMessage(null);
    setTestState("idle");
    if (
      typeof window === "undefined" ||
      !("Notification" in window) ||
      !("serviceWorker" in navigator) ||
      !("PushManager" in window)
    ) {
      setPushState("unsupported");
      setPushMessage("Browser ini belum mendukung notifikasi push.");
      return;
    }

    setPushState("requesting");
    try {
      let permission = Notification.permission;
      if (permission === "default") {
        permission = await Notification.requestPermission();
      }
      if (permission === "denied") {
        setPushState("denied");
        setPushMessage(
          "Izin notifikasi diblokir. Buka pengaturan situs di browser, izinkan notifikasi untuk RADAR, lalu coba lagi.",
        );
        return;
      }
      if (permission !== "granted") {
        setPushState("error");
        setPushMessage("Izin notifikasi belum diberikan. Coba lagi saat kamu siap.");
        return;
      }

      const registration = await ensureServiceWorker();
      const keyResponse = await fetch("/api/push/key", { cache: "no-store" });
      const keyBody = keyResponse.ok
        ? ((await keyResponse.json().catch(() => null)) as
            | { key?: unknown; configured?: unknown }
            | null)
        : null;
      const key =
        keyBody &&
        keyBody.configured !== false &&
        typeof keyBody.key === "string" &&
        keyBody.key.trim().length > 0
          ? keyBody.key.trim()
          : null;
      if (!key) {
        setPushState("unavailable");
        setPushMessage("Notifikasi belum tersedia di server ini. Coba lagi nanti.");
        return;
      }

      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: base64UrlToUint8Array(key),
        });
      }

      const serialized = subscription.toJSON();
      const endpoint = serialized.endpoint ?? subscription.endpoint;
      const p256dh = serialized.keys?.p256dh;
      const auth = serialized.keys?.auth;
      if (!endpoint || !p256dh || !auth) {
        throw new Error("Langganan push tidak lengkap. Coba lagi.");
      }

      const response = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          subscription: { endpoint, keys: { p256dh, auth } },
          radiusKm: radius,
        }),
      });
      if (!response.ok) {
        throw new Error("Server menolak langganan notifikasi. Coba lagi.");
      }

      setPushState("subscribed");
      setPushMessage(`Notifikasi aktif untuk radius ${radius} km di sekitar lokasi pilihanmu.`);
    } catch (error) {
      setPushState("error");
      setPushMessage(pushErrorMessage(error));
    }
  }, [pushState, radius]);

  const sendTestNotification = useCallback(async () => {
    if (testState === "sending") return;
    setTestState("sending");
    try {
      const response = await fetch("/api/push/test", { method: "POST" });
      const body = (await response.json().catch(() => null)) as { sent?: unknown } | null;
      if (!response.ok) throw new Error("failed");
      if (typeof body?.sent !== "number" || body.sent < 1) throw new Error("not sent");
      setTestState("sent");
    } catch {
      setTestState("error");
    }
  }, [testState]);

  const finish = () => {
    router.push("/");
    router.refresh();
  };

  const heading =
    step === 1
      ? "Profil kamu"
      : step === 2
        ? "Lokasi pentingmu"
        : step === 3
          ? `Peringatan ${radius} km`
          : "Pasang di layar utama";

  const intro =
    step === 1
      ? "Lengkapi data akunmu supaya peringatan darurat dan bantuan akun lebih mudah. ID unik akunmu bisa kamu sebutkan saat menghubungi bantuan."
      : step === 2
        ? "RADAR hanya mengirim peringatan di sekitar tempat yang kamu pilih. Simpan Rumah dan Kantor atau kampus, lalu tentukan radius. Koordinat tetap di RADAR, tanpa pelacakan GPS langsung."
        : step === 3
          ? "Notifikasi datang saat ada macet, kecelakaan, banjir, atau penutupan jalan di dekat Rumah atau Kantor. Koordinat tetap di RADAR, tanpa pelacakan GPS langsung."
          : "Pasang RADAR di layar utama supaya bisa dibuka langsung dan notifikasi tetap masuk.";

  const pushPillClass =
    pushState === "subscribed"
      ? "border-moss/40 bg-mint text-forest"
      : pushState === "denied" || pushState === "error"
        ? "border-coral/40 bg-[#fff4ee] text-[#b4421c]"
        : "border-line bg-sand text-muted";

  return (
    <section
      aria-labelledby="onboarding-title"
      className="rk-rise w-full min-w-0 rounded-[22px] border border-line bg-card p-4 shadow-panel sm:rounded-[24px] sm:p-6"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="rk-eyebrow text-[10px] text-moss">
          Langkah {step} dari {TOTAL_STEPS}
        </span>
        <div
          data-testid="onboarding-progress"
          className="flex items-center gap-1.5"
          aria-hidden="true"
        >
          {Array.from({ length: TOTAL_STEPS }, (_, index) => index + 1).map((item) => (
            <span
              key={item}
              className={`h-1.5 rounded-full transition-all duration-200 ${
                item === step ? "w-6 bg-forest" : item < step ? "w-1.5 bg-moss/60" : "w-1.5 bg-line"
              }`}
            />
          ))}
        </div>
      </div>

      <div aria-live="polite" className="mt-2">
        {saving ? (
          <p
            data-testid="onboarding-saving"
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-sand px-2.5 py-1 text-[11.5px] font-bold text-muted"
          >
            <LoaderCircle className="size-3.5 animate-spin" strokeWidth={2.4} aria-hidden="true" />
            Menyimpan
          </p>
        ) : savedNotice ? (
          <p
            data-testid="onboarding-saved"
            role="status"
            className="inline-flex items-center gap-1.5 rounded-full border border-moss/30 bg-mint px-2.5 py-1 text-[11.5px] font-bold text-forest"
          >
            <Check className="size-3.5" strokeWidth={2.75} aria-hidden="true" />
            {savedNotice}
          </p>
        ) : null}
      </div>

      <header className="mt-3">
        <p className="rk-eyebrow text-[10px] text-muted">Personalisasi RADAR</p>
        <h1
          ref={headingRef}
          id="onboarding-title"
          tabIndex={-1}
          className="mt-1 text-balance text-[24px] font-extrabold leading-tight tracking-[-0.03em] text-ink outline-none sm:text-[26px]"
        >
          {heading}
        </h1>
        <p className="mt-2 text-[13.5px] leading-relaxed text-muted">{intro}</p>
      </header>

      <div className="mt-5 flex min-w-0 flex-col gap-4">
        {step === 1 ? (
          <>
            <div
              data-testid="onboarding-user-code"
              className="flex items-start gap-2.5 rounded-[14px] border border-moss/30 bg-mint/60 px-3 py-2.5"
            >
              <span
                className="flex size-8 shrink-0 items-center justify-center rounded-full bg-mint text-forest"
                aria-hidden="true"
              >
                <IdCard className="size-4" strokeWidth={2.2} />
              </span>
              <div className="min-w-0">
                <p className="break-words text-[13px] font-extrabold leading-snug text-forest">
                  ID Pengguna: <span className="font-mono">{userCode}</span>
                </p>
                <p className="mt-0.5 text-[12px] leading-relaxed text-muted">
                  ID unik akunmu untuk bantuan dan onboarding.
                </p>
              </div>
            </div>

            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="onboarding-profile-email" className={labelClass}>
                Email
              </label>
              <input
                id="onboarding-profile-email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                required
                data-testid="onboarding-profile-email"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  setProfileError(null);
                }}
                placeholder="nama@contoh.com"
                className={fieldClass}
                aria-invalid={profileError?.field === "email" ? true : undefined}
                disabled={saving}
              />
            </div>

            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="onboarding-profile-phone" className={labelClass}>
                Nomor telepon / WhatsApp
              </label>
              <input
                id="onboarding-profile-phone"
                name="phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                data-testid="onboarding-profile-phone"
                value={phone}
                onChange={(event) => {
                  setPhone(event.target.value);
                  setProfileError(null);
                }}
                placeholder="0812-3456-7890"
                className={fieldClass}
                aria-describedby="onboarding-profile-phone-hint"
                aria-invalid={profileError?.field === "phone" ? true : undefined}
                disabled={saving}
              />
              <p id="onboarding-profile-phone-hint" className={hintClass}>
                Dipakai untuk peringatan darurat dan bantuan akun
              </p>
            </div>

            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="onboarding-profile-birthdate" className={labelClass}>
                Tanggal lahir
              </label>
              <input
                id="onboarding-profile-birthdate"
                name="birthDate"
                type="date"
                autoComplete="bday"
                max={maxBirthDate}
                data-testid="onboarding-profile-birthdate"
                value={birthDate}
                onChange={(event) => {
                  setBirthDate(event.target.value);
                  setProfileError(null);
                }}
                className={fieldClass}
                aria-describedby="onboarding-profile-birthdate-hint"
                aria-invalid={profileError?.field === "birthDate" ? true : undefined}
                disabled={saving}
              />
              <p id="onboarding-profile-birthdate-hint" className={hintClass}>
                Untuk menyesuaikan layanan. Boleh dikosongkan.
              </p>
            </div>

            {profileError ? (
              <div
                data-testid="onboarding-profile-error"
                role="alert"
                className="flex items-start gap-2 rounded-[14px] border border-coral/40 bg-[#fff4ee] px-3 py-2.5"
              >
                <CircleAlert
                  className="mt-0.5 size-4 shrink-0 text-[#b4421c]"
                  strokeWidth={2.25}
                  aria-hidden="true"
                />
                <span className="min-w-0 break-words text-[12.5px] leading-relaxed text-[#8f3517]">
                  {profileError.message}
                </span>
              </div>
            ) : null}
          </>
        ) : null}

        {step === 2 ? (
          <>
            <div className="flex min-w-0 flex-col gap-2.5">
              <LocationCombobox
                id="onboarding-home"
                label="Rumah"
                placeholder="Cari kawasan rumah"
                value={homeQuery}
                selectedId={home?.id ?? null}
                locations={COMMUTER_LOCATIONS}
                tone="origin"
                inputTestId="onboarding-home-input"
                onChange={(text) => {
                  setHomeQuery(text);
                  setHome((current) => (current && current.label === text ? current : null));
                }}
                onSelect={showHome}
              />
              {home ? (
                <div className="flex min-w-0">
                  <span
                    data-testid="onboarding-home-chip"
                    className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-full border border-moss/30 bg-mint/70 py-1 pl-3 pr-1 text-[12.5px] font-bold text-forest"
                  >
                    <MapPin className="size-3.5 shrink-0" strokeWidth={2.4} aria-hidden="true" />
                    <span className="min-w-0 truncate">{home.label}</span>
                    <button
                      type="button"
                      data-testid="onboarding-home-chip-remove"
                      aria-label="Hapus lokasi rumah"
                      onClick={clearHome}
                      className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-forest transition-colors duration-150 hover:bg-forest/10"
                    >
                      <X className="size-3.5" strokeWidth={2.4} aria-hidden="true" />
                    </button>
                  </span>
                </div>
              ) : null}
            </div>

            <div className="flex min-w-0 flex-col gap-2.5">
              <LocationCombobox
                id="onboarding-work"
                label="Kantor atau kampus"
                placeholder="Cari kantor atau kampus"
                value={workQuery}
                selectedId={work?.id ?? null}
                locations={COMMUTER_LOCATIONS}
                tone="destination"
                inputTestId="onboarding-work-input"
                onChange={(text) => {
                  setWorkQuery(text);
                  setWork((current) => (current && current.label === text ? current : null));
                }}
                onSelect={showWork}
              />
              {work ? (
                <div className="flex min-w-0">
                  <span
                    data-testid="onboarding-work-chip"
                    className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-full border border-coral/30 bg-[#fff1ea] py-1 pl-3 pr-1 text-[12.5px] font-bold text-[#b4421c]"
                  >
                    <MapPin className="size-3.5 shrink-0" strokeWidth={2.4} aria-hidden="true" />
                    <span className="min-w-0 truncate">{work.label}</span>
                    <button
                      type="button"
                      data-testid="onboarding-work-chip-remove"
                      aria-label="Hapus lokasi kantor"
                      onClick={clearWork}
                      className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-[#b4421c] transition-colors duration-150 hover:bg-coral/10"
                    >
                      <X className="size-3.5" strokeWidth={2.4} aria-hidden="true" />
                    </button>
                  </span>
                </div>
              ) : null}
            </div>

            <fieldset className="min-w-0">
              <legend className="text-[13px] font-bold text-ink">Radius peringatan</legend>
              <p className="mt-1 text-[12px] leading-relaxed text-muted">
                Peringatan dikirim untuk laporan di dalam radius ini.
              </p>
              <div
                role="group"
                aria-label="Radius peringatan"
                className="mt-2 flex min-w-0 flex-wrap gap-2"
              >
                {ALERT_RADIUS_OPTIONS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    data-testid={`onboarding-radius-${option}`}
                    aria-pressed={radius === option}
                    onClick={() => setRadius(option)}
                    className={`inline-flex h-10 min-w-[64px] flex-1 items-center justify-center rounded-full border px-3 text-[13px] font-bold transition-colors duration-150 ${
                      radius === option
                        ? "border-forest bg-forest text-paper"
                        : "border-line bg-card text-ink hover:bg-mint/60"
                    }`}
                  >
                    {option} km
                  </button>
                ))}
              </div>
            </fieldset>

            {showEmptyNote && !hasAnyPlace ? (
              <div
                data-testid="onboarding-location-note"
                role="status"
                className="rounded-[14px] border border-amber/50 bg-[#fff9ec] px-3 py-2.5"
              >
                <p className="text-[12.5px] leading-relaxed text-ink">
                  Pilih minimal satu lokasi agar peringatan bisa dipersonalisasi.{" "}
                  <button
                    type="button"
                    data-testid="onboarding-skip-locations"
                    onClick={() => void handleSkipLocations()}
                    disabled={saving}
                    className="font-bold text-forest underline decoration-moss/40 underline-offset-2 transition-colors hover:text-moss disabled:opacity-60"
                  >
                    Lewati
                  </button>
                </p>
              </div>
            ) : null}

            {saveError ? (
              <div
                data-testid="onboarding-save-error"
                role="alert"
                className="flex items-start gap-2 rounded-[14px] border border-coral/40 bg-[#fff4ee] px-3 py-2.5"
              >
                <CircleAlert
                  className="mt-0.5 size-4 shrink-0 text-[#b4421c]"
                  strokeWidth={2.25}
                  aria-hidden="true"
                />
                <span className="min-w-0 break-words text-[12.5px] leading-relaxed text-[#8f3517]">
                  {saveError}
                </span>
              </div>
            ) : null}
          </>
        ) : null}

        {step === 3 ? (
          <>
            <div className="flex items-center justify-between gap-2 rounded-[14px] border border-line bg-sand px-3 py-2">
              <span className="rk-eyebrow text-[10px] text-muted">Status notifikasi</span>
              <span
                data-testid="onboarding-push-state"
                data-state={pushState}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-bold ${pushPillClass}`}
              >
                <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                {PUSH_LABELS[pushState]}
              </span>
            </div>

            <p
              data-testid="onboarding-push-message"
              role="status"
              aria-live="polite"
              className="min-h-[1.25rem] text-[12.5px] leading-relaxed text-muted"
            >
              {pushMessage ?? ""}
            </p>

            {pushState === "subscribed" ? (
              <div className="flex flex-col gap-2 rounded-[14px] border border-line bg-card px-3 py-3">
                <p className="text-[12.5px] leading-relaxed text-muted">
                  Tombol contoh membantu memastikan notifikasi sampai ke perangkat ini.
                </p>
                <button
                  type="button"
                  data-testid="onboarding-push-test"
                  onClick={() => void sendTestNotification()}
                  disabled={testState === "sending"}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-line bg-sand px-3 text-[12.5px] font-bold text-forest transition-colors duration-150 hover:border-moss/40 hover:bg-mint/60 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
                >
                  {testState === "sending" ? (
                    <LoaderCircle className="size-3.5 animate-spin" strokeWidth={2.4} aria-hidden="true" />
                  ) : (
                    <Send className="size-3.5" strokeWidth={2.4} aria-hidden="true" />
                  )}
                  {testState === "sending" ? "Mengirim" : "Kirim contoh"}
                </button>
                <p
                  data-testid="onboarding-push-test-status"
                  aria-live="polite"
                  className="text-[12px] font-semibold text-forest"
                >
                  {testState === "sent"
                    ? "Contoh notifikasi dikirim."
                    : testState === "error"
                      ? "Contoh gagal dikirim. Coba lagi nanti."
                      : ""}
                </p>
              </div>
            ) : null}
          </>
        ) : null}

        {step === 4 ? (
          <>
            <ul className="flex flex-col gap-2.5">
              <li className="flex items-start gap-2.5 rounded-[14px] border border-line bg-sand p-3">
                <span
                  className="flex size-8 shrink-0 items-center justify-center rounded-full bg-mint text-forest"
                  aria-hidden="true"
                >
                  <Smartphone className="size-4" strokeWidth={2.2} />
                </span>
                <div className="min-w-0">
                  <p className="text-[13px] font-extrabold leading-snug text-ink">
                    Buka langsung dari layar utama
                  </p>
                  <p className="mt-0.5 text-[12px] leading-relaxed text-muted">
                    Satu ketuk langsung ke peta, tanpa mengetik alamat.
                  </p>
                </div>
              </li>
              <li className="flex items-start gap-2.5 rounded-[14px] border border-line bg-sand p-3">
                <span
                  className="flex size-8 shrink-0 items-center justify-center rounded-full bg-mint text-forest"
                  aria-hidden="true"
                >
                  <BellRing className="size-4" strokeWidth={2.2} />
                </span>
                <div className="min-w-0">
                  <p className="text-[13px] font-extrabold leading-snug text-ink">
                    Notifikasi tetap masuk
                  </p>
                  <p className="mt-0.5 text-[12px] leading-relaxed text-muted">
                    Peringatan jalan bisa diterima meski aplikasi tidak sedang dibuka.
                  </p>
                </div>
              </li>
            </ul>

            <div data-testid="onboarding-install" className="flex flex-col gap-2">
              {isStandalone ? (
                <div
                  data-testid="onboarding-install-done"
                  role="status"
                  className="flex items-center gap-2 rounded-[14px] border border-moss/30 bg-mint px-3 py-2.5 text-[12.5px] font-bold text-forest"
                >
                  <Check className="size-4 shrink-0" strokeWidth={2.75} aria-hidden="true" />
                  RADAR sudah terpasang di layar utama.
                </div>
              ) : (
                <>
                  <InstallAppButton className="w-full" label="Pasang RADAR" />
                  {isIos ? (
                    <p
                      data-testid="onboarding-ios-hint"
                      className="flex items-start gap-2 rounded-[14px] border border-line bg-sand px-3 py-2.5 text-[12px] leading-relaxed text-muted"
                    >
                      <Share className="mt-0.5 size-4 shrink-0 text-forest" strokeWidth={2.2} aria-hidden="true" />
                      <span>
                        Di iPhone atau iPad, buka tombol Bagikan di Safari, lalu pilih Tambahkan ke
                        Layar Utama.
                      </span>
                    </p>
                  ) : !canInstall ? (
                    <p className="text-[12px] leading-relaxed text-muted">
                      Belum bisa dipasang otomatis. Buka menu browser, lalu pilih Pasang aplikasi
                      atau Tambahkan ke Layar Utama.
                    </p>
                  ) : null}
                </>
              )}
            </div>
          </>
        ) : null}
      </div>

      <div className="mt-5 flex flex-col gap-3 border-t border-line/70 pt-4 min-[420px]:flex-row min-[420px]:items-center">
        {step > 1 ? (
          <button
            type="button"
            data-testid="onboarding-back"
            onClick={() => setStep((current) => (current > 1 ? ((current - 1) as Step) : current))}
            className="inline-flex h-11 shrink-0 items-center justify-center gap-1 self-start rounded-xl px-2 text-[13px] font-bold text-ink/75 transition-colors duration-150 hover:bg-mint/70 hover:text-ink"
          >
            <ChevronLeft className="size-4 shrink-0" strokeWidth={2.4} aria-hidden="true" />
            Kembali
          </button>
        ) : null}

        <div className="flex min-w-0 flex-1 flex-col-reverse gap-2 min-[420px]:flex-row min-[420px]:justify-end">
          {step === 1 ? (
            <button
              type="button"
              data-testid="onboarding-profile-continue"
              onClick={() => void handleProfileContinue()}
              disabled={saving}
              className={`${primaryButtonClass} min-[420px]:w-auto min-[420px]:min-w-[150px]`}
            >
              {saving ? (
                <LoaderCircle className="size-4 animate-spin" strokeWidth={2.4} aria-hidden="true" />
              ) : null}
              Lanjut
            </button>
          ) : null}

          {step === 2 ? (
            <button
              type="button"
              data-testid="onboarding-continue"
              onClick={() => void handleContinue()}
              disabled={saving}
              className={`${primaryButtonClass} min-[420px]:w-auto min-[420px]:min-w-[150px]`}
            >
              {saving ? (
                <LoaderCircle className="size-4 animate-spin" strokeWidth={2.4} aria-hidden="true" />
              ) : null}
              {saving ? "Menyimpan" : saveError ? "Coba lagi" : "Lanjut"}
            </button>
          ) : null}

          {step === 3 ? (
            <>
              <button
                type="button"
                data-testid="onboarding-push-later"
                onClick={() => setStep(4)}
                className={`${secondaryButtonClass} min-[420px]:w-auto`}
              >
                Nanti saja
              </button>
              <button
                type="button"
                data-testid={pushState === "subscribed" ? "onboarding-push-continue" : "onboarding-enable-push"}
                onClick={() => (pushState === "subscribed" ? setStep(4) : void enablePush())}
                disabled={pushState === "requesting"}
                className={`${primaryButtonClass} min-[420px]:w-auto min-[420px]:min-w-[170px]`}
              >
                {pushState === "requesting" ? (
                  <LoaderCircle className="size-4 animate-spin" strokeWidth={2.4} aria-hidden="true" />
                ) : pushState === "subscribed" ? (
                  <ChevronRight className="size-4" strokeWidth={2.4} aria-hidden="true" />
                ) : (
                  <BellRing className="size-4" strokeWidth={2.4} aria-hidden="true" />
                )}
                {pushState === "subscribed"
                  ? "Lanjut"
                  : pushState === "requesting"
                    ? "Meminta izin"
                    : "Aktifkan notifikasi"}
              </button>
            </>
          ) : null}

          {step === 4 ? (
            <>
              <button
                type="button"
                data-testid="onboarding-finish-later"
                onClick={finish}
                className={`${secondaryButtonClass} min-[420px]:w-auto`}
              >
                Atur nanti
              </button>
              <button
                type="button"
                data-testid="onboarding-finish"
                onClick={finish}
                className={`${primaryButtonClass} min-[420px]:w-auto min-[420px]:min-w-[180px]`}
              >
                Mulai pakai RADAR
              </button>
            </>
          ) : null}
        </div>
      </div>
    </section>
  );
}
