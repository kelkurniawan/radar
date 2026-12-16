"use client";

import {
  ArrowRight,
  CalendarClock,
  CarFront,
  CircleAlert,
  CircleCheck,
  Clock3,
  Filter,
  Inbox,
  LoaderCircle,
  Lock,
  RefreshCw,
  Send,
  UsersRound,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  errorBannerClass,
  labelClass,
  primaryButtonClass,
  secondaryButtonClass,
  selectClass,
  successBannerClass,
  textareaClass,
  fieldClass,
} from "@/components/auth/formStyles";
import { COMMUTER_LOCATIONS } from "@/lib/engine/locations";
import type { PublicUser } from "@/types/auth";
import type {
  CoRideBrowsePost,
  CoRideIncomingRequest,
  CoRideListResponse,
  CoRideMyRequest,
  CoRideOwnerPost,
} from "@/types/coride";
import {
  POST_STATUS_LABELS,
  REQUEST_STATUS_LABELS,
  formatDepartureWib,
  nextDefaultDeparture,
  postChipClass,
  requestChipClass,
} from "@/components/coride/corideFormat";

const CONNECTION_ERROR = "Tidak dapat terhubung ke server. Periksa koneksimu lalu coba lagi.";
const SEAT_OPTIONS = [1, 2, 3, 4, 5, 6];
const SMALL_ACTION_BUTTON =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-4 text-[12.5px] font-bold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-55";

interface ApiErrorPayload {
  error?: { code?: string; message?: string };
}

interface CreateFormState {
  originId: string;
  destinationId: string;
  departure: string;
  seats: string;
  exactPickup: string;
  exactDropoff: string;
  notes: string;
}

interface FilterState {
  originId: string;
  destinationId: string;
  date: string;
}

interface ActionMessage {
  tone: "success" | "error";
  text: string;
}

const EMPTY_CREATE_FORM: CreateFormState = {
  originId: "",
  destinationId: "",
  departure: "",
  seats: "1",
  exactPickup: "",
  exactDropoff: "",
  notes: "",
};

const EMPTY_FILTERS: FilterState = { originId: "", destinationId: "", date: "" };

function requestButtonLabel(post: CoRideBrowsePost, isBusy: boolean): string {
  if (isBusy) return "Mengirim…";
  if (post.viewerRequestStatus === "pending") return "Menunggu persetujuan";
  if (post.viewerRequestStatus === "accepted") return "Permintaan diterima";
  if (post.viewerRequestStatus === "declined") return "Permintaan ditolak";
  if (!post.canRequest) return "Tidak tersedia";
  return "Minta tumpangan";
}

export function CoRideBoard({ user }: { user: PublicUser }) {
  const [data, setData] = useState<CoRideListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS);
  const [create, setCreate] = useState<CreateFormState>(EMPTY_CREATE_FORM);
  const [createPending, setCreatePending] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createSuccess, setCreateSuccess] = useState<string | null>(null);

  const [actionMessage, setActionMessage] = useState<ActionMessage | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const seqRef = useRef(0);
  const busyRef = useRef(false);

  const load = useCallback(async (nextFilters: FilterState): Promise<void> => {
    const seq = seqRef.current + 1;
    seqRef.current = seq;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (nextFilters.originId) params.set("originId", nextFilters.originId);
      if (nextFilters.destinationId) params.set("destinationId", nextFilters.destinationId);
      if (nextFilters.date) params.set("date", nextFilters.date);
      const query = params.toString();
      const response = await fetch(`/api/coride${query ? `?${query}` : ""}`, {
        cache: "no-store",
      });
      const body = (await response.json().catch(() => null)) as
        | (CoRideListResponse & ApiErrorPayload)
        | null;
      if (seqRef.current !== seq) return;
      if (!response.ok || !body || !Array.isArray(body.posts)) {
        setError(body?.error?.message ?? "Gagal memuat data co-ride.");
        return;
      }
      setData({ posts: body.posts, myPosts: body.myPosts, myRequests: body.myRequests });
    } catch {
      if (seqRef.current === seq) setError(CONNECTION_ERROR);
    } finally {
      if (seqRef.current === seq) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(filters);
  }, [filters, load]);

  useEffect(() => {
    // Computed on the client only so server-rendered HTML and the first client render always match.
    setCreate((previous) =>
      previous.departure ? previous : { ...previous, departure: nextDefaultDeparture() },
    );
  }, []);

  async function handleCreate(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (createPending) return;
    setCreateError(null);
    setCreateSuccess(null);

    const originId = create.originId;
    const destinationId = create.destinationId;
    const departure = create.departure.trim();
    const seatsNumber = Number(create.seats);
    const exactPickup = create.exactPickup.trim();
    const exactDropoff = create.exactDropoff.trim();
    const notes = create.notes.trim();

    if (!originId) {
      setCreateError("Pilih lokasi asal terlebih dahulu.");
      return;
    }
    if (!destinationId) {
      setCreateError("Pilih lokasi tujuan terlebih dahulu.");
      return;
    }
    if (originId === destinationId) {
      setCreateError("Lokasi asal dan tujuan tidak boleh sama.");
      return;
    }
    if (!departure) {
      setCreateError("Isi waktu keberangkatan.");
      return;
    }
    if (!Number.isInteger(seatsNumber) || seatsNumber < 1 || seatsNumber > 6) {
      setCreateError("Jumlah kursi harus bilangan bulat 1–6.");
      return;
    }
    if (exactPickup.length < 3 || exactPickup.length > 200) {
      setCreateError("Titik jemput harus 3–200 karakter.");
      return;
    }
    if (exactDropoff.length < 3 || exactDropoff.length > 200) {
      setCreateError("Titik antar harus 3–200 karakter.");
      return;
    }
    if (notes.length > 300) {
      setCreateError("Catatan maksimal 300 karakter.");
      return;
    }

    setCreatePending(true);
    try {
      const response = await fetch("/api/coride", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          originId,
          destinationId,
          departureTime: departure,
          seatsAvailable: seatsNumber,
          exactPickup,
          exactDropoff,
          notes,
        }),
      });
      const body = (await response.json().catch(() => null)) as ApiErrorPayload | null;
      if (!response.ok) {
        setCreateError(body?.error?.message ?? "Gagal membuat tumpangan. Coba lagi.");
        return;
      }
      setCreate((previous) => ({
        ...previous,
        exactPickup: "",
        exactDropoff: "",
        notes: "",
        departure: nextDefaultDeparture(),
      }));
      setCreateSuccess("Tumpangan berhasil dibuat dan tampil di Postingan saya.");
      await load(filters);
    } catch {
      setCreateError(CONNECTION_ERROR);
    } finally {
      setCreatePending(false);
    }
  }

  async function handleRequest(post: CoRideBrowsePost): Promise<void> {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyKey(`request:${post.id}`);
    setActionMessage(null);
    try {
      const response = await fetch(`/api/coride/${encodeURIComponent(post.id)}/request`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const body = (await response.json().catch(() => null)) as ApiErrorPayload | null;
      if (!response.ok) {
        setActionMessage({
          tone: "error",
          text: body?.error?.message ?? "Gagal mengirim permintaan co-ride.",
        });
      } else {
        setActionMessage({
          tone: "success",
          text: `Permintaan terkirim ke ${post.author.name}. Titik jemput akan terlihat setelah diterima.`,
        });
      }
      await load(filters);
    } catch {
      setActionMessage({ tone: "error", text: CONNECTION_ERROR });
    } finally {
      busyRef.current = false;
      setBusyKey(null);
    }
  }

  async function handleRespond(
    postId: string,
    requestId: string,
    action: "accept" | "decline",
  ): Promise<void> {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyKey(`respond:${requestId}`);
    setActionMessage(null);
    try {
      const response = await fetch(`/api/coride/${encodeURIComponent(postId)}/request`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ requestId, action }),
      });
      const body = (await response.json().catch(() => null)) as ApiErrorPayload | null;
      if (!response.ok) {
        setActionMessage({
          tone: "error",
          text: body?.error?.message ?? "Gagal memproses permintaan co-ride.",
        });
      } else {
        setActionMessage({
          tone: "success",
          text:
            action === "accept"
              ? "Permintaan diterima. Titik jemput dan antar kini dibagikan ke peminta."
              : "Permintaan ditolak. Detail titik jemput tetap privat.",
        });
      }
      await load(filters);
    } catch {
      setActionMessage({ tone: "error", text: CONNECTION_ERROR });
    } finally {
      busyRef.current = false;
      setBusyKey(null);
    }
  }

  const filtersBusy = loading;
  const actionBusy = busyKey !== null;

  return (
    <div className="mx-auto w-full max-w-[1400px] px-3 py-4 sm:px-6 sm:py-8 lg:px-8">
      <header className="rk-rise">
        <p className="rk-eyebrow text-[10px] text-moss">Co-ride RuteKita</p>
        <h1 className="mt-2 text-[28px] font-extrabold leading-tight tracking-[-0.03em] text-ink sm:text-[34px]">
          Berangkat bareng, lebih hemat.
        </h1>
        <p className="mt-2 max-w-[78ch] text-[13.5px] leading-relaxed text-muted">
          Masuk sebagai <span className="font-bold text-ink">{user.name}</span> · area{" "}
          {user.homeArea}. Titik jemput dan antar yang presisi hanya dibagikan setelah permintaan
          co-ride diterima.
        </p>
      </header>

      {actionMessage ? (
        <div
          data-testid="coride-action-message"
          role={actionMessage.tone === "error" ? "alert" : "status"}
          aria-live="polite"
          className={`rk-rise mt-4 ${actionMessage.tone === "error" ? errorBannerClass : successBannerClass}`}
        >
          {actionMessage.tone === "error" ? (
            <CircleAlert className="mt-0.5 size-4 shrink-0 text-[#b4421c]" strokeWidth={2.25} aria-hidden="true" />
          ) : (
            <CircleCheck className="mt-0.5 size-4 shrink-0 text-forest" strokeWidth={2.25} aria-hidden="true" />
          )}
          <span className="min-w-0 break-words">{actionMessage.text}</span>
        </div>
      ) : null}

      <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,400px)] lg:items-start">
        {/* Create co-ride */}
        <section
          aria-labelledby="coride-create-heading"
          className="rk-rise order-2 min-w-0 rounded-[24px] border border-line bg-card p-4 shadow-panel sm:p-5 lg:order-1 lg:col-start-2 lg:row-start-1"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="rk-eyebrow text-[10px] text-moss">Punya rute rutin?</p>
              <h2
                id="coride-create-heading"
                className="mt-1 text-[20px] font-extrabold tracking-[-0.02em] text-ink"
              >
                Tawarkan tumpangan
              </h2>
            </div>
            <span
              className="flex size-10 shrink-0 items-center justify-center rounded-full bg-mint text-forest"
              aria-hidden="true"
            >
              <CarFront className="size-[18px]" strokeWidth={2.2} />
            </span>
          </div>

          <form noValidate onSubmit={(event) => void handleCreate(event)} className="mt-4 flex flex-col gap-3.5">
            <div className="grid gap-3.5 sm:grid-cols-2">
              <div className="flex min-w-0 flex-col gap-1.5">
                <label htmlFor="coride-origin" className={labelClass}>
                  Asal
                </label>
                <select
                  id="coride-origin"
                  data-testid="coride-origin"
                  value={create.originId}
                  onChange={(event) =>
                    setCreate((previous) => ({ ...previous, originId: event.target.value }))
                  }
                  className={selectClass}
                  disabled={createPending}
                >
                  <option value="">Pilih asal…</option>
                  {COMMUTER_LOCATIONS.map((location) => (
                    <option key={location.id} value={location.id}>
                      {location.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex min-w-0 flex-col gap-1.5">
                <label htmlFor="coride-destination" className={labelClass}>
                  Tujuan
                </label>
                <select
                  id="coride-destination"
                  data-testid="coride-destination"
                  value={create.destinationId}
                  onChange={(event) =>
                    setCreate((previous) => ({ ...previous, destinationId: event.target.value }))
                  }
                  className={selectClass}
                  disabled={createPending}
                >
                  <option value="">Pilih tujuan…</option>
                  {COMMUTER_LOCATIONS.map((location) => (
                    <option key={location.id} value={location.id}>
                      {location.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid gap-3.5 sm:grid-cols-[minmax(0,1fr)_120px]">
              <div className="flex min-w-0 flex-col gap-1.5">
                <label htmlFor="coride-departure" className={labelClass}>
                  Berangkat (WIB)
                </label>
                <input
                  id="coride-departure"
                  type="datetime-local"
                  data-testid="coride-departure"
                  value={create.departure}
                  onChange={(event) =>
                    setCreate((previous) => ({ ...previous, departure: event.target.value }))
                  }
                  className={fieldClass}
                  disabled={createPending}
                />
              </div>
              <div className="flex min-w-0 flex-col gap-1.5">
                <label htmlFor="coride-seats" className={labelClass}>
                  Kursi tersedia
                </label>
                <select
                  id="coride-seats"
                  data-testid="coride-seats"
                  value={create.seats}
                  onChange={(event) =>
                    setCreate((previous) => ({ ...previous, seats: event.target.value }))
                  }
                  className={selectClass}
                  disabled={createPending}
                >
                  {SEAT_OPTIONS.map((count) => (
                    <option key={count} value={String(count)}>
                      {count} kursi
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="coride-exact-pickup" className={labelClass}>
                Titik jemput presisi <span className="font-medium text-muted">(privat)</span>
              </label>
              <input
                id="coride-exact-pickup"
                type="text"
                data-testid="coride-exact-pickup"
                value={create.exactPickup}
                onChange={(event) =>
                  setCreate((previous) => ({ ...previous, exactPickup: event.target.value }))
                }
                placeholder="mis. Jl. Melati No. 12, dekat pos RW 05"
                maxLength={200}
                className={fieldClass}
                disabled={createPending}
              />
            </div>

            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="coride-exact-dropoff" className={labelClass}>
                Titik antar presisi <span className="font-medium text-muted">(privat)</span>
              </label>
              <input
                id="coride-exact-dropoff"
                type="text"
                data-testid="coride-exact-dropoff"
                value={create.exactDropoff}
                onChange={(event) =>
                  setCreate((previous) => ({ ...previous, exactDropoff: event.target.value }))
                }
                placeholder="mis. Lobi Menara Sudirman, lantai 5"
                maxLength={200}
                className={fieldClass}
                disabled={createPending}
              />
            </div>

            <p className="flex items-start gap-2 rounded-[14px] bg-sand px-3 py-2.5 text-[11.5px] leading-relaxed text-muted">
              <Lock className="mt-0.5 size-3.5 shrink-0 text-moss" strokeWidth={2.3} aria-hidden="true" />
              <span className="min-w-0">
                Titik jemput dan antar hanya terlihat olehmu dan peminta yang permintaannya sudah
                kamu terima.
              </span>
            </p>

            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="coride-notes" className={labelClass}>
                Catatan <span className="font-medium text-muted">(opsional)</span>
              </label>
              <textarea
                id="coride-notes"
                data-testid="coride-notes"
                value={create.notes}
                onChange={(event) =>
                  setCreate((previous) => ({ ...previous, notes: event.target.value }))
                }
                placeholder="mis. Berangkat tepat waktu, bisa titip tas kecil"
                maxLength={300}
                rows={2}
                className={textareaClass}
                disabled={createPending}
              />
            </div>

            {createError ? (
              <div data-testid="coride-create-error" role="alert" className={errorBannerClass}>
                <CircleAlert className="mt-0.5 size-4 shrink-0 text-[#b4421c]" strokeWidth={2.25} aria-hidden="true" />
                <span className="min-w-0 break-words">{createError}</span>
              </div>
            ) : null}
            {createSuccess ? (
              <div data-testid="coride-create-success" role="status" className={successBannerClass}>
                <CircleCheck className="mt-0.5 size-4 shrink-0 text-forest" strokeWidth={2.25} aria-hidden="true" />
                <span className="min-w-0 break-words">{createSuccess}</span>
              </div>
            ) : null}

            <button
              type="submit"
              data-testid="coride-create-submit"
              disabled={createPending}
              className={primaryButtonClass}
            >
              {createPending ? (
                <LoaderCircle className="size-4 animate-spin" strokeWidth={2.4} aria-hidden="true" />
              ) : (
                <Send className="size-4" strokeWidth={2.4} aria-hidden="true" />
              )}
              {createPending ? "Menyimpan…" : "Buat tumpangan"}
            </button>
          </form>
        </section>

        {/* Browse */}
        <section
          aria-labelledby="coride-browse-heading"
          className="rk-rise order-1 min-w-0 lg:order-2 lg:col-start-1 lg:row-start-1"
        >
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div className="min-w-0">
              <p className="rk-eyebrow text-[10px] text-moss">Cari tumpangan</p>
              <h2
                id="coride-browse-heading"
                className="mt-1 text-[22px] font-extrabold tracking-[-0.02em] text-ink"
              >
                Tumpangan mendatang
              </h2>
            </div>
            <span className="rk-eyebrow inline-flex items-center gap-1.5 text-[10px] text-muted">
              <Filter className="size-3.5 text-moss" strokeWidth={2.3} aria-hidden="true" />
              {data ? `${data.posts.length} tumpangan` : "Memuat"}
            </span>
          </div>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              void load(filters);
            }}
            className="mt-3 grid gap-3 rounded-[24px] border border-line bg-card p-4 shadow-soft sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_150px_auto] lg:items-end"
          >
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="coride-filter-origin" className={labelClass}>
                Asal
              </label>
              <select
                id="coride-filter-origin"
                data-testid="coride-filter-origin"
                value={filters.originId}
                onChange={(event) =>
                  setFilters((previous) => ({ ...previous, originId: event.target.value }))
                }
                className={selectClass}
              >
                <option value="">Semua asal</option>
                {COMMUTER_LOCATIONS.map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="coride-filter-destination" className={labelClass}>
                Tujuan
              </label>
              <select
                id="coride-filter-destination"
                data-testid="coride-filter-destination"
                value={filters.destinationId}
                onChange={(event) =>
                  setFilters((previous) => ({ ...previous, destinationId: event.target.value }))
                }
                className={selectClass}
              >
                <option value="">Semua tujuan</option>
                {COMMUTER_LOCATIONS.map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="coride-filter-date" className={labelClass}>
                Tanggal (WIB)
              </label>
              <input
                id="coride-filter-date"
                type="date"
                data-testid="coride-filter-date"
                value={filters.date}
                onChange={(event) =>
                  setFilters((previous) => ({ ...previous, date: event.target.value }))
                }
                className={fieldClass}
              />
            </div>
            <button
              type="submit"
              data-testid="coride-filter-submit"
              disabled={filtersBusy}
              className={`${secondaryButtonClass} w-full lg:w-auto`}
            >
              {filtersBusy ? (
                <LoaderCircle className="size-3.5 animate-spin" strokeWidth={2.4} aria-hidden="true" />
              ) : (
                <Filter className="size-3.5" strokeWidth={2.4} aria-hidden="true" />
              )}
              Terapkan
            </button>
          </form>

          {error ? (
            <div data-testid="coride-list-error" role="alert" className={`mt-4 ${errorBannerClass}`}>
              <CircleAlert className="mt-0.5 size-4 shrink-0 text-[#b4421c]" strokeWidth={2.25} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="break-words">{error}</p>
                <button
                  type="button"
                  data-testid="coride-retry-button"
                  onClick={() => void load(filters)}
                  className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-full border border-ink/15 bg-card px-3 text-[12px] font-bold text-ink transition-colors hover:bg-white"
                >
                  <RefreshCw className="size-3.5" strokeWidth={2.4} aria-hidden="true" />
                  Coba lagi
                </button>
              </div>
            </div>
          ) : null}

          {loading && !data ? (
            <div
              data-testid="coride-loading"
              className="mt-4 flex items-center gap-2 rounded-[24px] border border-line bg-card px-4 py-5 text-[13px] font-medium text-muted"
            >
              <LoaderCircle className="size-4 animate-spin" strokeWidth={2.3} aria-hidden="true" />
              Memuat tumpangan…
            </div>
          ) : null}

          {data ? (
            data.posts.length === 0 ? (
              <div
                data-testid="coride-empty"
                className="mt-4 rounded-[24px] border border-dashed border-line bg-card/70 px-4 py-8 text-center"
              >
                <p className="text-[14px] font-bold text-ink">Belum ada tumpangan yang cocok.</p>
                <p className="mx-auto mt-1 max-w-[52ch] text-[13px] leading-relaxed text-muted">
                  Coba longgarkan filter asal, tujuan, atau tanggal — atau tawarkan tumpanganmu
                  sendiri lewat formulir.
                </p>
              </div>
            ) : (
              <div className="mt-4 flex flex-col gap-3.5">
                {data.posts.map((post) => {
                  const requestBusy = busyKey === `request:${post.id}`;
                  const requestDisabled =
                    !post.canRequest ||
                    post.viewerRequestStatus === "pending" ||
                    post.viewerRequestStatus === "accepted" ||
                    actionBusy;
                  return (
                    <article
                      key={post.id}
                      data-testid="coride-post"
                      data-post-id={post.id}
                      className="min-w-0 rounded-[24px] border border-line bg-card p-4 shadow-soft sm:p-5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="rk-eyebrow text-[10px] text-muted">Tumpangan</p>
                          <p className="mt-1 break-words text-[16px] font-extrabold leading-snug text-ink">
                            {post.originArea} <span className="text-moss">→</span>{" "}
                            {post.destinationArea}
                          </p>
                          <p className="mt-1 break-words text-[12.5px] font-medium text-muted">
                            <span className="font-bold text-ink/80">{post.author.name}</span> ·{" "}
                            {post.author.homeArea}
                          </p>
                        </div>
                        <span className={postChipClass(post.status)}>
                          {post.seatsAvailable} kursi · {POST_STATUS_LABELS[post.status]}
                        </span>
                      </div>

                      <dl className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[12.5px] font-medium text-ink/80">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <CalendarClock className="size-3.5 shrink-0 text-moss" strokeWidth={2.3} aria-hidden="true" />
                          <dt className="sr-only">Berangkat</dt>
                          <dd className="min-w-0 break-words">{formatDepartureWib(post.departureTime)}</dd>
                        </div>
                        <div className="flex min-w-0 items-center gap-1.5">
                          <UsersRound className="size-3.5 shrink-0 text-moss" strokeWidth={2.3} aria-hidden="true" />
                          <dt className="sr-only">Kursi tersedia</dt>
                          <dd>{post.seatsAvailable} kursi tersedia</dd>
                        </div>
                      </dl>

                      {post.notes ? (
                        <p className="mt-3 break-words rounded-[16px] bg-sand px-3 py-2 text-[13px] leading-relaxed text-ink/85">
                          {post.notes}
                        </p>
                      ) : null}

                      {post.exactPickup !== undefined && post.exactDropoff !== undefined ? (
                        <div
                          data-testid="coride-post-exact"
                          className="mt-3 break-words rounded-[16px] border border-moss/25 bg-mint/60 px-3 py-2.5 text-[12.5px] leading-relaxed text-ink"
                        >
                          <p className="rk-eyebrow text-[9.5px] text-forest">Detail setelah diterima</p>
                          <p className="mt-1">
                            <span className="font-bold">Jemput:</span> {post.exactPickup}
                          </p>
                          <p>
                            <span className="font-bold">Antar:</span> {post.exactDropoff}
                          </p>
                        </div>
                      ) : null}

                      <div className="mt-3.5 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          data-testid="coride-request-button"
                          onClick={() => void handleRequest(post)}
                          disabled={requestDisabled}
                          className={`${SMALL_ACTION_BUTTON} bg-forest text-paper hover:bg-moss`}
                        >
                          {requestBusy ? (
                            <LoaderCircle className="size-3.5 animate-spin" strokeWidth={2.4} aria-hidden="true" />
                          ) : (
                            <Send className="size-3.5" strokeWidth={2.4} aria-hidden="true" />
                          )}
                          {requestButtonLabel(post, requestBusy)}
                        </button>
                        {post.viewerRequestStatus ? (
                          <span
                            data-testid="coride-request-status"
                            className={requestChipClass(post.viewerRequestStatus)}
                          >
                            {post.viewerRequestStatus === "pending"
                              ? "Menunggu persetujuan pembuat"
                              : post.viewerRequestStatus === "accepted"
                                ? "Diterima — titik temu terlihat di Permintaan saya"
                                : "Permintaan ditolak"}
                          </span>
                        ) : null}
                      </div>
                    </article>
                  );
                })}
              </div>
            )
          ) : null}

          {loading && data ? (
            <p className="mt-2 inline-flex items-center gap-1.5 text-[12px] font-medium text-muted">
              <LoaderCircle className="size-3.5 animate-spin" strokeWidth={2.3} aria-hidden="true" />
              Memperbarui…
            </p>
          ) : null}
        </section>
      </div>

      {/* My posts */}
      <section aria-labelledby="coride-myposts-heading" className="mt-10 min-w-0">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="min-w-0">
            <p className="rk-eyebrow text-[10px] text-moss">Postingan saya</p>
            <h2
              id="coride-myposts-heading"
              className="mt-1 text-[22px] font-extrabold tracking-[-0.02em] text-ink"
            >
              Tumpangan yang kamu tawarkan
            </h2>
          </div>
          {data ? (
            <span className="rk-eyebrow inline-flex items-center gap-1.5 text-[10px] text-muted">
              <Inbox className="size-3.5 text-moss" strokeWidth={2.3} aria-hidden="true" />
              {data.myPosts.length} postingan
            </span>
          ) : null}
        </div>

        {!data ? (
          loading ? null : (
            <p className="mt-3 text-[13px] text-muted">Data postingan belum tersedia.</p>
          )
        ) : data.myPosts.length === 0 ? (
          <div
            data-testid="coride-my-posts-empty"
            className="mt-3 rounded-[24px] border border-dashed border-line bg-card/70 px-4 py-6 text-center text-[13px] leading-relaxed text-muted"
          >
            Kamu belum punya tumpangan mendatang. Buat lewat formulir &ldquo;Tawarkan
            tumpangan&rdquo;.
          </div>
        ) : (
          <div className="mt-4 grid gap-3.5 lg:grid-cols-2">
            {data.myPosts.map((post) => (
              <OwnerPostCard
                key={post.id}
                post={post}
                busyKey={busyKey}
                onRespond={(requestId, action) => void handleRespond(post.id, requestId, action)}
              />
            ))}
          </div>
        )}
      </section>

      {/* My requests */}
      <section aria-labelledby="coride-myrequests-heading" className="mt-10 min-w-0">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="min-w-0">
            <p className="rk-eyebrow text-[10px] text-moss">Permintaan saya</p>
            <h2
              id="coride-myrequests-heading"
              className="mt-1 text-[22px] font-extrabold tracking-[-0.02em] text-ink"
            >
              Tumpangan yang kamu minta
            </h2>
          </div>
          {data ? (
            <span className="rk-eyebrow inline-flex items-center gap-1.5 text-[10px] text-muted">
              <Send className="size-3.5 text-moss" strokeWidth={2.3} aria-hidden="true" />
              {data.myRequests.length} permintaan
            </span>
          ) : null}
        </div>

        {!data ? (
          loading ? null : <p className="mt-3 text-[13px] text-muted">Data permintaan belum tersedia.</p>
        ) : data.myRequests.length === 0 ? (
          <div
            data-testid="coride-my-requests-empty"
            className="mt-3 rounded-[24px] border border-dashed border-line bg-card/70 px-4 py-6 text-center text-[13px] leading-relaxed text-muted"
          >
            Belum ada permintaan terkirim. Pilih tumpangan di daftar lalu tekan &ldquo;Minta
            tumpangan&rdquo;.
          </div>
        ) : (
          <div className="mt-4 grid gap-3.5 lg:grid-cols-2">
            {data.myRequests.map((request) => (
              <MyRequestCard key={request.id} request={request} />
            ))}
          </div>
        )}
      </section>

      <p className="mt-8 flex items-start gap-2 text-[11.5px] leading-relaxed text-muted">
        <Lock className="mt-0.5 size-3.5 shrink-0 text-moss" strokeWidth={2.3} aria-hidden="true" />
        <span className="min-w-0">
          Co-ride hanya mempertemukan komuter dengan rute searah. Detail titik jemput dan antar
          bersifat privat dan baru dibagikan setelah permintaan diterima.
        </span>
      </p>
    </div>
  );
}

function OwnerPostCard({
  post,
  busyKey,
  onRespond,
}: {
  post: CoRideOwnerPost;
  busyKey: string | null;
  onRespond: (requestId: string, action: "accept" | "decline") => void;
}) {
  return (
    <article
      data-testid="coride-my-post"
      data-post-id={post.id}
      className="min-w-0 rounded-[24px] border border-line bg-card p-4 shadow-soft sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words text-[16px] font-extrabold leading-snug text-ink">
            {post.originArea} <span className="text-moss">→</span> {post.destinationArea}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] font-medium text-muted">
            <span className="inline-flex items-center gap-1.5">
              <Clock3 className="size-3.5 shrink-0 text-moss" strokeWidth={2.3} aria-hidden="true" />
              {formatDepartureWib(post.departureTime)}
            </span>
            <span>· {post.seatsAvailable} kursi tersisa</span>
          </p>
        </div>
        <span className={postChipClass(post.status)}>{POST_STATUS_LABELS[post.status]}</span>
      </div>

      {post.notes ? (
        <p className="mt-3 break-words rounded-[16px] bg-sand px-3 py-2 text-[13px] leading-relaxed text-ink/85">
          {post.notes}
        </p>
      ) : null}

      <div
        data-testid="coride-owner-exact"
        className="mt-3 break-words rounded-[16px] border border-moss/25 bg-mint/60 px-3 py-2.5 text-[12.5px] leading-relaxed text-ink"
      >
        <p className="rk-eyebrow text-[9.5px] text-forest">Titik privat (hanya kamu)</p>
        <p className="mt-1">
          <span className="font-bold">Jemput:</span> {post.exactPickup}
        </p>
        <p>
          <span className="font-bold">Antar:</span> {post.exactDropoff}
        </p>
      </div>

      <div className="mt-4 border-t border-line/80 pt-3">
        <h3 className="rk-eyebrow text-[10px] text-muted">Permintaan masuk</h3>
        {post.requests.length === 0 ? (
          <p className="mt-2 text-[13px] leading-relaxed text-muted">Belum ada permintaan.</p>
        ) : (
          <ul className="mt-2 flex flex-col gap-2.5">
            {post.requests.map((request) => (
              <IncomingRequestRow
                key={request.id}
                request={request}
                busyKey={busyKey}
                onRespond={onRespond}
              />
            ))}
          </ul>
        )}
      </div>
    </article>
  );
}

function IncomingRequestRow({
  request,
  busyKey,
  onRespond,
}: {
  request: CoRideIncomingRequest;
  busyKey: string | null;
  onRespond: (requestId: string, action: "accept" | "decline") => void;
}) {
  const responding = busyKey === `respond:${request.id}`;
  const disabled = busyKey !== null;
  return (
    <li
      data-testid="coride-incoming-request"
      data-request-id={request.id}
      className="min-w-0 rounded-[18px] border border-line bg-sand p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 break-words text-[13px] font-bold text-ink">
          {request.requester.name}{" "}
          <span className="font-medium text-muted">· {request.requester.homeArea}</span>
        </p>
        <span className={requestChipClass(request.status)}>
          {REQUEST_STATUS_LABELS[request.status]}
        </span>
      </div>
      {request.message ? (
        <p className="mt-1.5 break-words text-[12.5px] leading-relaxed text-ink/80">
          &ldquo;{request.message}&rdquo;
        </p>
      ) : null}
      {request.status === "pending" ? (
        <div className="mt-2.5 flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="coride-accept-button"
            onClick={() => onRespond(request.id, "accept")}
            disabled={disabled}
            className={`${SMALL_ACTION_BUTTON} bg-forest text-paper hover:bg-moss`}
          >
            {responding ? (
              <LoaderCircle className="size-3.5 animate-spin" strokeWidth={2.4} aria-hidden="true" />
            ) : (
              <CircleCheck className="size-3.5" strokeWidth={2.4} aria-hidden="true" />
            )}
            Terima
          </button>
          <button
            type="button"
            data-testid="coride-decline-button"
            onClick={() => onRespond(request.id, "decline")}
            disabled={disabled}
            className={`${SMALL_ACTION_BUTTON} border border-line bg-card text-ink hover:border-coral/50 hover:bg-[#fff4ee]`}
          >
            Tolak
          </button>
        </div>
      ) : null}
    </li>
  );
}

function MyRequestCard({ request }: { request: CoRideMyRequest }) {
  const hasExact =
    request.status === "accepted" &&
    request.exactPickup !== undefined &&
    request.exactDropoff !== undefined;
  return (
    <article
      data-testid="coride-my-request"
      data-request-id={request.id}
      className="min-w-0 rounded-[24px] border border-line bg-card p-4 shadow-soft sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words text-[16px] font-extrabold leading-snug text-ink">
            {request.post.originArea} <span className="text-moss">→</span>{" "}
            {request.post.destinationArea}
          </p>
          <p className="mt-1 break-words text-[12.5px] font-medium text-muted">
            Tumpangan <span className="font-bold text-ink/80">{request.post.authorName}</span> ·{" "}
            {formatDepartureWib(request.post.departureTime)} · {POST_STATUS_LABELS[request.post.status]}
          </p>
        </div>
        <span data-testid="coride-my-request-status" className={requestChipClass(request.status)}>
          {REQUEST_STATUS_LABELS[request.status]}
        </span>
      </div>

      {request.message ? (
        <p className="mt-2 break-words text-[12.5px] leading-relaxed text-muted">
          Pesanmu: &ldquo;{request.message}&rdquo;
        </p>
      ) : null}

      {hasExact ? (
        <div
          data-testid="coride-exact-details"
          className="mt-3 break-words rounded-[16px] border border-moss/25 bg-mint/60 px-3 py-2.5 text-[12.5px] leading-relaxed text-ink"
        >
          <p className="rk-eyebrow text-[9.5px] text-forest">Detail titik temu</p>
          <p className="mt-1">
            <span className="font-bold">Titik jemput:</span> {request.exactPickup}
          </p>
          <p>
            <span className="font-bold">Titik antar:</span> {request.exactDropoff}
          </p>
        </div>
      ) : request.status === "pending" ? (
        <p className="mt-3 flex items-start gap-2 rounded-[16px] bg-sand px-3 py-2 text-[12.5px] leading-relaxed text-muted">
          <Lock className="mt-0.5 size-3.5 shrink-0 text-moss" strokeWidth={2.3} aria-hidden="true" />
          <span className="min-w-0">
            Titik jemput dan antar akan terlihat setelah pembuat tumpangan menerima permintaanmu.
          </span>
        </p>
      ) : (
        <p className="mt-3 flex items-start gap-2 rounded-[16px] bg-sand px-3 py-2 text-[12.5px] leading-relaxed text-muted">
          <ArrowRight className="mt-0.5 size-3.5 shrink-0 text-moss" strokeWidth={2.3} aria-hidden="true" />
          <span className="min-w-0">
            Permintaan ini ditolak. Detail titik jemput tidak dibagikan.
          </span>
        </p>
      )}
    </article>
  );
}
