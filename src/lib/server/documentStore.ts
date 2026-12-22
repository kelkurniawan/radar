import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { BlobPreconditionFailedError, get, put } from "@vercel/blob";

/**
 * Shared persistence for JSON documents (main store + push store).
 *
 * When Vercel Blob is connected (`BLOB_READ_WRITE_TOKEN` present) documents
 * live in a private Blob store so every serverless instance sees the same
 * data. Otherwise they are atomic JSON files, which keeps local dev and unit
 * tests self-contained. `RADAR_STORE_BACKEND=file` forces the file backend.
 */

export interface DocumentSnapshot {
  text: string | null;
  /** Blob ETag used for conditional writes; null for files or missing blobs. */
  etag: string | null;
}

export interface DocumentLocation {
  /** Absolute file path for the file backend. */
  filePath: string;
  /** Pathname inside the Blob store for the blob backend. */
  blobPathname: string;
}

function blobToken(): string | null {
  const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
  return token && token.length > 0 ? token : null;
}

export function isBlobBackend(): boolean {
  if (process.env.RADAR_STORE_BACKEND?.trim().toLowerCase() === "file") return false;
  return blobToken() !== null;
}

export function isBlobConflict(error: unknown): boolean {
  return error instanceof BlobPreconditionFailedError;
}

// Blob GET through the CDN returns a weak validator (W/"...") while conditional writes
// require the strong ETag from metadata; strip the weak prefix before using it for ifMatch.
function normalizeEtag(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed.startsWith("W/") ? trimmed.slice(2) : trimmed;
}

export async function readDocument(location: DocumentLocation): Promise<DocumentSnapshot> {
  if (isBlobBackend()) {
    const result = await get(location.blobPathname, {
      access: "private",
      token: blobToken() ?? undefined,
      useCache: false,
    });
    if (!result) return { text: null, etag: null };
    const text = await new Response(result.stream).text();
    const etag = normalizeEtag(result.headers.get("etag")) ?? normalizeEtag(result.blob.etag);
    return { text, etag };
  }

  try {
    const text = await fs.readFile(/* turbopackIgnore: true */ location.filePath, "utf8");
    return { text, etag: null };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { text: null, etag: null };
    throw error;
  }
}

/** Writes the document. With a known ETag the Blob write is conditional and may conflict. */
export async function writeDocument(
  location: DocumentLocation,
  text: string,
  etag: string | null,
): Promise<void> {
  if (isBlobBackend()) {
    const token = blobToken() ?? undefined;
    const base = {
      access: "private" as const,
      addRandomSuffix: false,
      contentType: "application/json; charset=utf-8",
      cacheControlMaxAge: 60,
      token,
    };
    if (etag) {
      await put(location.blobPathname, text, { ...base, ifMatch: etag });
    } else {
      await put(location.blobPathname, text, { ...base, allowOverwrite: true });
    }
    return;
  }

  const file = location.filePath;
  const dir = path.dirname(file);
  await fs.mkdir(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(file)}.${process.pid}.${randomUUID()}.tmp`);
  try {
    await fs.writeFile(tmp, text, { encoding: "utf8", mode: 0o600 });
    await fs.rename(tmp, file);
  } catch (error) {
    await fs.unlink(tmp).catch(() => undefined);
    throw error;
  }
}

export const MAX_TRANSACTION_ATTEMPTS = 6;

export function retryDelayMs(attempt: number): number {
  return 15 + attempt * 25 + Math.floor(Math.random() * 35);
}

export function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
