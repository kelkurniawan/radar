import type { ServiceErrorBody } from "@/types/auth";
import { StoreCorruptError } from "@/lib/server/store";

export interface ApiFailure {
  status: number;
  code: string;
  message: string;
  field?: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly field?: string;

  constructor(failure: ApiFailure) {
    super(failure.message);
    this.name = "ApiError";
    this.status = failure.status;
    this.code = failure.code;
    this.field = failure.field;
  }
}

export function apiError(status: number, code: string, message: string, field?: string): ApiError {
  return new ApiError({ status, code, message, field });
}

/** Every API response (success or error) is JSON and must never be cached. */
export function jsonResponse(
  body: unknown,
  status = 200,
  headers?: Record<string, string>,
): Response {
  const finalHeaders = new Headers();
  finalHeaders.set("Cache-Control", "no-store");
  finalHeaders.set("Content-Type", "application/json; charset=utf-8");
  if (headers) {
    for (const [name, value] of Object.entries(headers)) finalHeaders.append(name, value);
  }
  return new Response(JSON.stringify(body), { status, headers: finalHeaders });
}

export function errorResponse(status: number, code: string, message: string, field?: string): Response {
  const body: ServiceErrorBody = { error: field ? { code, message, field } : { code, message } };
  return jsonResponse(body, status);
}

export function errorResponseFrom(failure: ApiFailure): Response {
  return errorResponse(failure.status, failure.code, failure.message, failure.field);
}

type JsonReadResult =
  | { ok: true; body: Record<string, unknown> }
  | { ok: false; error: ApiFailure };

/**
 * Parses a JSON object body. `optional` treats an empty body as `{}` (used by endpoints whose body is optional).
 */
export async function parseJsonObject(
  request: Request,
  options: { optional?: boolean } = {},
): Promise<JsonReadResult> {
  let text: string;
  try {
    text = await request.text();
  } catch {
    return {
      ok: false,
      error: { status: 400, code: "INVALID_JSON", message: "Request body must be valid JSON.", field: "request" },
    };
  }
  if (text.trim().length === 0) {
    if (options.optional) return { ok: true, body: {} };
    return {
      ok: false,
      error: { status: 400, code: "INVALID_JSON", message: "Request body must be valid JSON.", field: "request" },
    };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return {
      ok: false,
      error: { status: 400, code: "INVALID_JSON", message: "Request body must be valid JSON.", field: "request" },
    };
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      ok: false,
      error: {
        status: 400,
        code: "INVALID_REQUEST",
        message: "Request body must be a JSON object.",
        field: "request",
      },
    };
  }
  return { ok: true, body: raw as Record<string, unknown> };
}

export function handleRouteError(error: unknown, fallbackMessage: string): Response {
  if (error instanceof ApiError) {
    return errorResponse(error.status, error.code, error.message, error.field);
  }
  if (error instanceof StoreCorruptError) {
    return errorResponse(
      500,
      "STORE_UNAVAILABLE",
      "Penyimpanan data sedang bermasalah. Coba lagi beberapa saat lagi.",
    );
  }
  // Never log request bodies, cookies, or tokens; the message alone is enough to trace the failure.
  console.error("[api] unexpected error:", error instanceof Error ? error.message : "unknown");
  return errorResponse(500, "INTERNAL_ERROR", fallbackMessage);
}
