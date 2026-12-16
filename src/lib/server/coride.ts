import { randomUUID } from "node:crypto";
import { COMMUTER_LOCATIONS } from "@/lib/engine/locations";
import { apiError } from "@/lib/server/http";
import {
  readStoreData,
  withStoreTransaction,
  type StoreData,
  type StoredPost,
  type StoredRequest,
  type StoredUser,
} from "@/lib/server/store";
import type {
  CoRideBrowsePost,
  CoRideIncomingRequest,
  CoRideListResponse,
  CoRideMyRequest,
  CoRideOwnerPost,
  CoRideSentRequest,
} from "@/types/coride";

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const SEATS_MIN = 1;
const SEATS_MAX = 6;
const EXACT_FIELD_MIN = 3;
const EXACT_FIELD_MAX = 200;
const NOTES_MAX = 300;
const MESSAGE_MAX = 300;

const LOCATION_BY_ID = new Map(COMMUTER_LOCATIONS.map((location) => [location.id, location]));

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1970 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

/** Local calendar date (YYYY-MM-DD) of an instant in Asia/Jakarta (UTC+7, no DST). */
export function wibDateString(date: Date): string {
  const shifted = new Date(date.getTime() + WIB_OFFSET_MS);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

export function isValidDateString(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  return isValidCalendarDate(Number(match[1]), Number(match[2]), Number(match[3]));
}

const NAIVE_DEPARTURE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const OFFSET_DEPARTURE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:?\d{2})$/;

export type DepartureParseResult =
  | { ok: true; iso: string }
  | { ok: false; message: string };

/**
 * Accepts `YYYY-MM-DDTHH:mm` (interpreted as Asia/Jakarta wall time) or a full ISO 8601 date-time with
 * an explicit offset. Calendar dates are validated by hand because Date rolls invalid days over.
 * The result must be strictly in the future.
 */
export function parseDepartureInput(raw: unknown, now: Date): DepartureParseResult {
  if (typeof raw !== "string") {
    return {
      ok: false,
      message: "Waktu keberangkatan harus berupa teks YYYY-MM-DDTHH:mm atau ISO 8601.",
    };
  }
  const value = raw.trim();
  const formatError: DepartureParseResult = {
    ok: false,
    message:
      "Format waktu keberangkatan tidak valid. Gunakan YYYY-MM-DDTHH:mm (WIB) atau ISO 8601 dengan zona waktu.",
  };

  let ms: number;
  const naive = NAIVE_DEPARTURE.exec(value);
  if (naive) {
    const year = Number(naive[1]);
    const month = Number(naive[2]);
    const day = Number(naive[3]);
    const hour = Number(naive[4]);
    const minute = Number(naive[5]);
    if (!isValidCalendarDate(year, month, day) || hour > 23 || minute > 59) return formatError;
    ms = Date.UTC(year, month - 1, day, hour, minute) - WIB_OFFSET_MS;
  } else {
    const offset = OFFSET_DEPARTURE.exec(value);
    if (!offset) return formatError;
    const year = Number(offset[1]);
    const month = Number(offset[2]);
    const day = Number(offset[3]);
    const hour = Number(offset[4]);
    const minute = Number(offset[5]);
    const second = offset[6] ? Number(offset[6]) : 0;
    const millis = offset[7] ? Number(offset[7].padEnd(3, "0")) : 0;
    if (!isValidCalendarDate(year, month, day) || hour > 23 || minute > 59 || second > 59) {
      return formatError;
    }
    const zone = offset[8];
    let offsetMinutes = 0;
    if (zone !== "Z") {
      const sign = zone.startsWith("-") ? -1 : 1;
      const digits = zone.slice(1).replace(":", "");
      const tzHours = Number(digits.slice(0, 2));
      const tzMinutes = Number(digits.slice(2, 4));
      if (tzHours > 14 || tzMinutes > 59) return formatError;
      offsetMinutes = sign * (tzHours * 60 + tzMinutes);
    }
    ms = Date.UTC(year, month - 1, day, hour, minute, second, millis) - offsetMinutes * 60 * 1000;
  }

  if (!Number.isFinite(ms)) return formatError;
  if (ms <= now.getTime()) {
    return { ok: false, message: "Waktu keberangkatan harus di masa depan." };
  }
  return { ok: true, iso: new Date(ms).toISOString() };
}

export interface CoRideFilters {
  originId: string | null;
  destinationId: string | null;
  date: string | null;
}

/** Validates raw query params; empty strings count as "no filter". Invalid ids/dates are rejected. */
export function parseCoRideFilters(params: URLSearchParams): CoRideFilters {
  const readFilter = (name: string): string | null => {
    const raw = params.get(name);
    if (raw === null) return null;
    const value = raw.trim();
    return value.length > 0 ? value : null;
  };
  const originId = readFilter("originId");
  if (originId !== null && !LOCATION_BY_ID.has(originId)) {
    throw apiError(400, "INVALID_FILTER", "Parameter originId tidak dikenal.", "originId");
  }
  const destinationId = readFilter("destinationId");
  if (destinationId !== null && !LOCATION_BY_ID.has(destinationId)) {
    throw apiError(400, "INVALID_FILTER", "Parameter destinationId tidak dikenal.", "destinationId");
  }
  const date = readFilter("date");
  if (date !== null && !isValidDateString(date)) {
    throw apiError(400, "INVALID_FILTER", "Parameter date harus berformat YYYY-MM-DD.", "date");
  }
  return { originId, destinationId, date };
}

function personSummary(
  users: Map<string, StoredUser>,
  userId: string,
): { id: string; name: string; homeArea: string } {
  const user = users.get(userId);
  return {
    id: userId,
    name: user?.name ?? "Pengguna RuteKita",
    homeArea: user?.homeArea ?? "Jabodetabek",
  };
}

function toIncomingRequest(
  request: StoredRequest,
  users: Map<string, StoredUser>,
): CoRideIncomingRequest {
  return {
    id: request.id,
    requester: personSummary(users, request.requesterId),
    status: request.status,
    message: request.message,
    createdAt: request.createdAt,
    respondedAt: request.respondedAt ?? null,
  };
}

export function toOwnerPost(
  post: StoredPost,
  users: Map<string, StoredUser>,
  allRequests: StoredRequest[],
): CoRideOwnerPost {
  const requests = allRequests
    .filter((request) => request.postId === post.id)
    .sort(
      (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
    )
    .map((request) => toIncomingRequest(request, users));
  return {
    id: post.id,
    originId: post.originId,
    originArea: post.originArea,
    destinationId: post.destinationId,
    destinationArea: post.destinationArea,
    departureTime: post.departureTime,
    seatsAvailable: post.seatsAvailable,
    status: post.status,
    notes: post.notes,
    createdAt: post.createdAt,
    exactPickup: post.exactPickup,
    exactDropoff: post.exactDropoff,
    isOwner: true,
    requests,
  };
}

function toSentRequest(request: StoredRequest): CoRideSentRequest {
  return {
    id: request.id,
    postId: request.postId,
    requesterId: request.requesterId,
    status: request.status,
    message: request.message,
    createdAt: request.createdAt,
    respondedAt: request.respondedAt ?? null,
  };
}

function byDeparture(a: StoredPost, b: StoredPost): number {
  return (
    a.departureTime.localeCompare(b.departureTime) ||
    a.createdAt.localeCompare(b.createdAt) ||
    a.id.localeCompare(b.id)
  );
}

/** Builds the full GET /api/coride payload for one viewer. Privacy rules live here and nowhere else. */
export function buildCoRideList(
  data: StoreData,
  viewerId: string,
  filters: CoRideFilters,
  now: Date,
): CoRideListResponse {
  const users = new Map(data.users.map((user) => [user.id, user]));
  const nowMs = now.getTime();
  const isUpcoming = (post: StoredPost): boolean => new Date(post.departureTime).getTime() > nowMs;

  const posts: CoRideBrowsePost[] = data.posts
    .filter((post) => post.authorId !== viewerId)
    .filter((post) => post.status === "open" && post.seatsAvailable > 0)
    .filter(isUpcoming)
    .filter((post) => filters.originId === null || post.originId === filters.originId)
    .filter((post) => filters.destinationId === null || post.destinationId === filters.destinationId)
    .filter(
      (post) =>
        filters.date === null ||
        wibDateString(new Date(post.departureTime)) === filters.date,
    )
    .sort(byDeparture)
    .map((post) => {
      const viewerRequest =
        data.requests.find(
          (request) => request.postId === post.id && request.requesterId === viewerId,
        ) ?? null;
      const canRequest =
        viewerRequest === null && post.status === "open" && post.seatsAvailable > 0 && isUpcoming(post);
      const base: CoRideBrowsePost = {
        id: post.id,
        author: personSummary(users, post.authorId),
        originId: post.originId,
        originArea: post.originArea,
        destinationId: post.destinationId,
        destinationArea: post.destinationArea,
        departureTime: post.departureTime,
        seatsAvailable: post.seatsAvailable,
        status: post.status,
        notes: post.notes,
        createdAt: post.createdAt,
        viewerRequestStatus: viewerRequest ? viewerRequest.status : null,
        canRequest,
        isOwner: false,
      };
      // Exact addresses are revealed only after this viewer's request was accepted.
      if (viewerRequest && viewerRequest.status === "accepted") {
        return { ...base, exactPickup: post.exactPickup, exactDropoff: post.exactDropoff };
      }
      return base;
    });

  const myPosts: CoRideOwnerPost[] = data.posts
    .filter((post) => post.authorId === viewerId && isUpcoming(post))
    .sort(byDeparture)
    .map((post) => toOwnerPost(post, users, data.requests));

  const postById = new Map(data.posts.map((post) => [post.id, post]));
  const myRequests: CoRideMyRequest[] = data.requests
    .filter((request) => request.requesterId === viewerId)
    .flatMap((request) => {
      const post = postById.get(request.postId);
      return post ? [{ request, post }] : [];
    })
    .sort(
      (a, b) =>
        a.post.departureTime.localeCompare(b.post.departureTime) ||
        a.request.createdAt.localeCompare(b.request.createdAt) ||
        a.request.id.localeCompare(b.request.id),
    )
    .map(({ request, post }) => {
      const summary: CoRideMyRequest = {
        id: request.id,
        postId: post.id,
        status: request.status,
        message: request.message,
        createdAt: request.createdAt,
        respondedAt: request.respondedAt ?? null,
        post: {
          postId: post.id,
          authorName: users.get(post.authorId)?.name ?? "Pengguna RuteKita",
          originArea: post.originArea,
          destinationArea: post.destinationArea,
          departureTime: post.departureTime,
          status: post.status,
        },
      };
      if (request.status === "accepted") {
        summary.exactPickup = post.exactPickup;
        summary.exactDropoff = post.exactDropoff;
      }
      return summary;
    });

  return { posts, myPosts, myRequests };
}

export async function listCoRide(
  viewerId: string,
  filters: CoRideFilters,
  now: Date = new Date(),
): Promise<CoRideListResponse> {
  const data = await readStoreData();
  return buildCoRideList(data, viewerId, filters, now);
}

interface CreatePostInput {
  originId: string;
  originArea: string;
  destinationId: string;
  destinationArea: string;
  departureTime: string;
  seatsAvailable: number;
  exactPickup: string;
  exactDropoff: string;
  notes: string;
}

export function parseCreatePostInput(body: Record<string, unknown>, now: Date): CreatePostInput {
  const originRaw = body.originId;
  if (typeof originRaw !== "string") {
    throw apiError(400, "INVALID_REQUEST", "Field originId harus berupa teks.", "originId");
  }
  const origin = LOCATION_BY_ID.get(originRaw.trim());
  if (!origin) {
    throw apiError(400, "INVALID_ORIGIN", "Pilih lokasi asal dari daftar yang tersedia.", "originId");
  }

  const destinationRaw = body.destinationId;
  if (typeof destinationRaw !== "string") {
    throw apiError(400, "INVALID_REQUEST", "Field destinationId harus berupa teks.", "destinationId");
  }
  const destination = LOCATION_BY_ID.get(destinationRaw.trim());
  if (!destination) {
    throw apiError(
      400,
      "INVALID_DESTINATION",
      "Pilih lokasi tujuan dari daftar yang tersedia.",
      "destinationId",
    );
  }
  if (origin.id === destination.id) {
    throw apiError(400, "SAME_LOCATION", "Lokasi asal dan tujuan tidak boleh sama.", "destinationId");
  }

  const departure = parseDepartureInput(body.departureTime, now);
  if (!departure.ok) {
    throw apiError(400, "INVALID_DEPARTURE", departure.message, "departureTime");
  }

  const seats = body.seatsAvailable;
  if (
    typeof seats !== "number" ||
    !Number.isInteger(seats) ||
    seats < SEATS_MIN ||
    seats > SEATS_MAX
  ) {
    throw apiError(
      400,
      "INVALID_SEATS",
      `Jumlah kursi harus bilangan bulat ${SEATS_MIN}–${SEATS_MAX}.`,
      "seatsAvailable",
    );
  }

  const exactPickup = parsePrivatePlace(body.exactPickup, "exactPickup", "Titik jemput");
  const exactDropoff = parsePrivatePlace(body.exactDropoff, "exactDropoff", "Titik antar");

  let notes = "";
  if (body.notes !== undefined && body.notes !== null) {
    if (typeof body.notes !== "string") {
      throw apiError(400, "INVALID_REQUEST", "Catatan harus berupa teks.", "notes");
    }
    notes = body.notes.trim();
    if (notes.length > NOTES_MAX) {
      throw apiError(400, "INVALID_NOTES", `Catatan maksimal ${NOTES_MAX} karakter.`, "notes");
    }
  }

  return {
    originId: origin.id,
    originArea: origin.name,
    destinationId: destination.id,
    destinationArea: destination.name,
    departureTime: departure.iso,
    seatsAvailable: seats,
    exactPickup,
    exactDropoff,
    notes,
  };
}

function parsePrivatePlace(raw: unknown, field: string, label: string): string {
  if (typeof raw !== "string") {
    throw apiError(
      400,
      "INVALID_REQUEST",
      `${label} wajib diisi (${EXACT_FIELD_MIN}–${EXACT_FIELD_MAX} karakter).`,
      field,
    );
  }
  const value = raw.trim();
  if (value.length < EXACT_FIELD_MIN || value.length > EXACT_FIELD_MAX) {
    throw apiError(
      400,
      "INVALID_REQUEST",
      `${label} harus ${EXACT_FIELD_MIN}–${EXACT_FIELD_MAX} karakter.`,
      field,
    );
  }
  return value;
}

export async function createCoRidePost(
  viewerId: string,
  body: Record<string, unknown>,
  now: Date = new Date(),
): Promise<CoRideOwnerPost> {
  const input = parseCreatePostInput(body, now);
  return withStoreTransaction((data) => {
    const author = data.users.find((user) => user.id === viewerId);
    if (!author) throw apiError(401, "UNAUTHENTICATED", "Sesi tidak valid. Silakan masuk kembali.");
    const post: StoredPost = {
      id: randomUUID(),
      authorId: viewerId,
      originId: input.originId,
      originArea: input.originArea,
      destinationId: input.destinationId,
      destinationArea: input.destinationArea,
      departureTime: input.departureTime,
      seatsAvailable: input.seatsAvailable,
      status: "open",
      exactPickup: input.exactPickup,
      exactDropoff: input.exactDropoff,
      notes: input.notes,
      createdAt: now.toISOString(),
    };
    data.posts.push(post);
    const users = new Map(data.users.map((user) => [user.id, user]));
    return toOwnerPost(post, users, []);
  });
}

export async function createCoRideRequest(
  viewerId: string,
  postId: string,
  body: Record<string, unknown>,
  now: Date = new Date(),
): Promise<CoRideSentRequest> {
  let message = "";
  if (body.message !== undefined && body.message !== null) {
    if (typeof body.message !== "string") {
      throw apiError(400, "INVALID_REQUEST", "Pesan harus berupa teks.", "message");
    }
    message = body.message.trim();
    if (message.length > MESSAGE_MAX) {
      throw apiError(400, "INVALID_MESSAGE", `Pesan maksimal ${MESSAGE_MAX} karakter.`, "message");
    }
  }
  return withStoreTransaction((data) => {
    const post = data.posts.find((candidate) => candidate.id === postId);
    if (!post) throw apiError(404, "POST_NOT_FOUND", "Postingan co-ride tidak ditemukan.");
    if (post.authorId === viewerId) {
      throw apiError(
        400,
        "OWN_POST",
        "Kamu tidak bisa meminta tumpangan pada postinganmu sendiri.",
      );
    }
    if (new Date(post.departureTime).getTime() <= now.getTime()) {
      throw apiError(
        409,
        "POST_EXPIRED",
        "Postingan ini sudah melewati waktu keberangkatan.",
      );
    }
    if (post.status !== "open" || post.seatsAvailable <= 0) {
      throw apiError(409, "POST_FULL", "Kursi pada postingan ini sudah penuh.");
    }
    const duplicate = data.requests.some(
      (request) => request.postId === post.id && request.requesterId === viewerId,
    );
    if (duplicate) {
      throw apiError(
        409,
        "DUPLICATE_REQUEST",
        "Kamu sudah pernah mengirim permintaan untuk postingan ini.",
      );
    }
    const request: StoredRequest = {
      id: randomUUID(),
      postId: post.id,
      requesterId: viewerId,
      status: "pending",
      message,
      createdAt: now.toISOString(),
      respondedAt: null,
    };
    data.requests.push(request);
    return toSentRequest(request);
  });
}

export async function respondToCoRideRequest(
  viewerId: string,
  postId: string,
  body: Record<string, unknown>,
  now: Date = new Date(),
): Promise<{ request: CoRideIncomingRequest; post: CoRideOwnerPost }> {
  const requestIdRaw = body.requestId;
  if (typeof requestIdRaw !== "string" || requestIdRaw.trim().length === 0) {
    throw apiError(400, "INVALID_REQUEST", "Field requestId wajib diisi.", "requestId");
  }
  const requestId = requestIdRaw.trim();
  const action = body.action;
  if (action !== "accept" && action !== "decline") {
    throw apiError(400, "INVALID_ACTION", "Aksi harus 'accept' atau 'decline'.", "action");
  }
  return withStoreTransaction((data) => {
    const post = data.posts.find((candidate) => candidate.id === postId);
    if (!post) throw apiError(404, "POST_NOT_FOUND", "Postingan co-ride tidak ditemukan.");
    if (post.authorId !== viewerId) {
      throw apiError(
        403,
        "FORBIDDEN",
        "Hanya pembuat postingan yang dapat menerima atau menolak permintaan.",
      );
    }
    const request = data.requests.find(
      (candidate) => candidate.id === requestId && candidate.postId === post.id,
    );
    if (!request) {
      throw apiError(404, "REQUEST_NOT_FOUND", "Permintaan tidak ditemukan pada postingan ini.");
    }
    if (request.status !== "pending") {
      throw apiError(409, "REQUEST_NOT_PENDING", "Permintaan ini sudah diproses sebelumnya.");
    }
    if (action === "accept") {
      // Re-checked inside the serialized transaction so two concurrent accepts can never overbook.
      if (post.status !== "open" || post.seatsAvailable <= 0) {
        throw apiError(409, "POST_FULL", "Kursi pada postingan ini sudah penuh.");
      }
      post.seatsAvailable -= 1;
      if (post.seatsAvailable <= 0) {
        post.seatsAvailable = 0;
        post.status = "full";
      }
      request.status = "accepted";
    } else {
      request.status = "declined";
    }
    request.respondedAt = now.toISOString();
    const users = new Map(data.users.map((user) => [user.id, user]));
    return {
      request: toIncomingRequest(request, users),
      post: toOwnerPost(post, users, data.requests),
    };
  });
}
