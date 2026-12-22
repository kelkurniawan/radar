import {
  createSessionCookieHeader,
  getSessionPayloadFromRequest,
  toFallbackPublicUser,
  toPublicUser,
  updateUserProfile,
} from "@/lib/server/auth";
import { errorResponse, handleRouteError, jsonResponse, parseJsonObject } from "@/lib/server/http";
import {
  parseAlertRadius,
  parseBirthDateInput,
  parseEmailInput,
  parsePhoneInput,
  parseProfilePlace,
} from "@/lib/server/profile";
import { readStoreData } from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UNAUTHENTICATED = "Silakan masuk untuk mengatur profil dan lokasi.";

export async function GET(request: Request): Promise<Response> {
  try {
    const payload = await getSessionPayloadFromRequest(request);
    if (!payload) return errorResponse(401, "UNAUTHENTICATED", UNAUTHENTICATED);
    try {
      const data = await readStoreData();
      const stored = data.users.find((user) => user.id === payload.sub);
      if (stored) return jsonResponse({ user: toPublicUser(stored) });
    } catch {
      // Store temporarily unreadable: fall back to the signed session profile below.
    }
    const fallback = toFallbackPublicUser(payload);
    if (!fallback) return errorResponse(401, "UNAUTHENTICATED", UNAUTHENTICATED);
    return jsonResponse({ user: fallback });
  } catch (error) {
    return handleRouteError(error, "Gagal memuat profil.");
  }
}

export async function PUT(request: Request): Promise<Response> {
  try {
    const payload = await getSessionPayloadFromRequest(request);
    if (!payload || !payload.name) return errorResponse(401, "UNAUTHENTICATED", UNAUTHENTICATED);
    const parsed = await parseJsonObject(request);
    if (!parsed.ok) {
      return errorResponse(400, "VALIDATION_ERROR", "Data profil tidak valid.");
    }

    const hasHome = "home" in parsed.body;
    const hasWork = "work" in parsed.body;
    const hasEmail = "email" in parsed.body;
    const hasPhone = "phone" in parsed.body;
    const hasBirthDate = "birthDate" in parsed.body;

    const home = hasHome ? parseProfilePlace(parsed.body.home) : ({ ok: true, value: undefined } as const);
    const work = hasWork ? parseProfilePlace(parsed.body.work) : ({ ok: true, value: undefined } as const);
    if (!home.ok || !work.ok) {
      return errorResponse(400, "VALIDATION_ERROR", "Lokasi rumah atau kantor tidak valid.");
    }
    const radius =
      parsed.body.alertRadiusKm === undefined
        ? (payload.alertRadiusKm ?? 5)
        : parseAlertRadius(parsed.body.alertRadiusKm);
    if (radius === null) {
      return errorResponse(400, "VALIDATION_ERROR", "Radius peringatan tidak valid.");
    }

    const email = hasEmail ? parseEmailInput(parsed.body.email) : ({ ok: true, value: undefined } as const);
    if (!email.ok) {
      return errorResponse(400, "VALIDATION_ERROR", "Masukkan alamat email yang valid.", "email");
    }
    const phone = hasPhone ? parsePhoneInput(parsed.body.phone) : ({ ok: true, value: undefined } as const);
    if (!phone.ok) {
      return errorResponse(
        400,
        "VALIDATION_ERROR",
        "Nomor telepon tidak valid. Contoh: 0812-3456-7890.",
        "phone",
      );
    }
    const birthDate = hasBirthDate
      ? parseBirthDateInput(parsed.body.birthDate)
      : ({ ok: true, value: undefined } as const);
    if (!birthDate.ok) {
      return errorResponse(400, "VALIDATION_ERROR", "Tanggal lahir tidak valid.", "birthDate");
    }

    const stored = await updateUserProfile(payload.sub, {
      email: hasEmail ? email.value : undefined,
      phone: hasPhone ? phone.value : undefined,
      birthDate: hasBirthDate ? birthDate.value : undefined,
      home: hasHome ? home.value : undefined,
      work: hasWork ? work.value : undefined,
      alertRadiusKm: radius,
    }).catch((error: unknown) => {
      // Email uniqueness errors are user-facing ApiErrors; let them surface.
      if (error instanceof Error && error.name === "ApiError") throw error;
      return null;
    });

    const fallbackBase = toFallbackPublicUser(payload);
    const user = stored
      ? toPublicUser(stored)
      : {
          id: payload.sub,
          userCode: payload.userCode ?? fallbackBase?.userCode,
          name: payload.name,
          email: hasEmail ? (email.value ?? "") : (payload.email ?? ""),
          phone: hasPhone ? (phone.value ?? null) : (payload.phone ?? null),
          birthDate: hasBirthDate ? (birthDate.value ?? null) : (payload.birthDate ?? null),
          homeArea: payload.homeArea ?? "",
          home: hasHome ? (home.value ?? null) : (payload.home ?? null),
          work: hasWork ? (work.value ?? null) : (payload.work ?? null),
          alertRadiusKm: radius,
          createdAt: "",
        };

    const cookie = await createSessionCookieHeader(user, request);
    return jsonResponse({ user }, 200, { "Set-Cookie": cookie });
  } catch (error) {
    return handleRouteError(error, "Gagal menyimpan profil.");
  }
}
