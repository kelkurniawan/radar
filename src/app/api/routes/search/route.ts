import { NextResponse } from "next/server";
import { RouteSearchError } from "@/lib/engine/search";
import { readAddress, searchRoutesLive } from "@/lib/engine/live";
import type { ApiErrorBody, RoutePlaceInput, RouteSearchRequest } from "@/types/commute";

export const dynamic = "force-dynamic";

const FIELDS = ["originId", "destinationId", "originQuery", "destinationQuery", "departureTime"] as const;
type FieldName = (typeof FIELDS)[number];
type ErrorField = NonNullable<ApiErrorBody["error"]["field"]>;
const MAX_LENGTH = 160;
const fieldFor = (key: FieldName): ErrorField =>
  key.startsWith("origin") ? "origin" : key.startsWith("destination") ? "destination" : "departureTime";

function fail(status: number, code: string, message: string, field?: ErrorField): Response {
  const body: ApiErrorBody = { error: field ? { code, message, field } : { code, message } };
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/** Client-supplied place (a picked geocoder result): name, coordinates, and the structured address. */
function readPlace(value: unknown, field: "origin" | "destination"): RoutePlaceInput | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new RouteSearchError("INVALID_REQUEST", `Field "${field}Place" must be an object.`, field);
  }
  const raw = value as Record<string, unknown>;
  const text = (key: string): string | undefined => {
    const item = raw[key];
    if (item === undefined || item === null) return undefined;
    if (typeof item !== "string") {
      throw new RouteSearchError("INVALID_REQUEST", `Field "${field}Place.${key}" must be a string.`, field);
    }
    const trimmed = item.trim();
    if (trimmed.length > MAX_LENGTH) {
      throw new RouteSearchError(
        "INVALID_REQUEST",
        `Field "${field}Place.${key}" must be ${MAX_LENGTH} characters or fewer.`,
        field,
      );
    }
    return trimmed === "" ? undefined : trimmed;
  };
  const name = text("name");
  const lat = raw.lat;
  const lng = raw.lng;
  if (name === undefined || typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    throw new RouteSearchError(
      "INVALID_REQUEST",
      `Field "${field}Place" needs a name and numeric lat/lng.`,
      field,
    );
  }
  return {
    id: text("id"),
    name,
    area: text("area"),
    region: text("region"),
    province: text("province"),
    category: text("category"),
    lat,
    lng,
    description: text("description"),
    address: readAddress(raw.address),
  };
}

export async function POST(request: Request): Promise<Response> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return fail(400, "INVALID_JSON", "Request body must be valid JSON.", "request");
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return fail(400, "INVALID_REQUEST", "Request body must be a JSON object.", "request");
  }
  const body = raw as Record<string, unknown>;
  const input: RouteSearchRequest = {};
  try {
    for (const key of FIELDS) {
      const value = body[key];
      if (value === undefined || value === null) continue;
      if (typeof value !== "string") {
        return fail(400, "INVALID_REQUEST", `Field "${key}" must be a string.`, fieldFor(key));
      }
      const trimmed = value.trim();
      if (trimmed.length > MAX_LENGTH) {
        return fail(
          400,
          "INVALID_REQUEST",
          `Field "${key}" must be ${MAX_LENGTH} characters or fewer.`,
          fieldFor(key),
        );
      }
      if (trimmed.length > 0) input[key] = trimmed;
    }
    const originPlace = readPlace(body.originPlace, "origin");
    const destinationPlace = readPlace(body.destinationPlace, "destination");
    if (originPlace) input.originPlace = originPlace;
    if (destinationPlace) input.destinationPlace = destinationPlace;
  } catch (error: unknown) {
    if (error instanceof RouteSearchError) {
      return fail(400, error.code, error.message, error.field);
    }
    return fail(500, "INTERNAL_ERROR", "Something went wrong while planning routes.");
  }

  try {
    const result = await searchRoutesLive(input);
    return NextResponse.json(result, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (error: unknown) {
    if (error instanceof RouteSearchError) {
      return fail(400, error.code, error.message, error.field);
    }
    return fail(500, "INTERNAL_ERROR", "Something went wrong while planning routes.");
  }
}
