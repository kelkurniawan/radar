import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const blobMock = vi.hoisted(() => {
  class BlobPreconditionFailedError extends Error {
    constructor() {
      super("Precondition failed");
      this.name = "BlobPreconditionFailedError";
    }
  }
  return {
    BlobPreconditionFailedError,
    stored: null as { text: string; etag: string } | null,
    putCalls: [] as Array<{ pathname: string; options: Record<string, unknown> }>,
    failNextPutWithConflict: false,
    failAlwaysWithConflict: false,
    bumpEtagOnConflict: false,
    weakEtagOnGet: false,
  };
});

vi.mock("@vercel/blob", () => {
  const get = vi.fn(async (pathname: string) => {
    if (!blobMock.stored) return null;
    const etag = blobMock.weakEtagOnGet ? `W/${blobMock.stored.etag}` : blobMock.stored.etag;
    return {
      statusCode: 200,
      stream: new Response(blobMock.stored.text).body,
      headers: new Headers({ etag }),
      blob: { etag, pathname },
    };
  });
  const put = vi.fn(async (pathname: string, body: string, options: Record<string, unknown> = {}) => {
    blobMock.putCalls.push({ pathname, options });
    if (blobMock.failAlwaysWithConflict || blobMock.failNextPutWithConflict) {
      blobMock.failNextPutWithConflict = false;
      if (blobMock.bumpEtagOnConflict && blobMock.stored) {
        blobMock.stored = { ...blobMock.stored, etag: `etag-remote-${blobMock.putCalls.length}` };
      }
      throw new blobMock.BlobPreconditionFailedError();
    }
    if (typeof options.ifMatch === "string" && blobMock.stored && options.ifMatch !== blobMock.stored.etag) {
      throw new blobMock.BlobPreconditionFailedError();
    }
    const nextEtag = `etag-${blobMock.putCalls.length}`;
    blobMock.stored = { text: body, etag: nextEtag };
    return { pathname, etag: nextEtag };
  });
  return {
    BlobPreconditionFailedError: blobMock.BlobPreconditionFailedError,
    get,
    put,
  };
});

import { isBlobBackend, readDocument, writeDocument } from "@/lib/server/documentStore";
import { readStoreData, withStoreTransaction } from "@/lib/server/store";

let workDir: string;

beforeEach(async () => {
  workDir = await mkdtemp(path.join(tmpdir(), "radar-blobstore-"));
  process.env.RADAR_DATA_FILE = path.join(workDir, "store.json");
  process.env.RADAR_STORE_BLOB_PATH = "radar/test-store.json";
  blobMock.stored = null;
  blobMock.putCalls = [];
  blobMock.failNextPutWithConflict = false;
  blobMock.failAlwaysWithConflict = false;
  blobMock.bumpEtagOnConflict = false;
  blobMock.weakEtagOnGet = false;
  delete process.env.RADAR_STORE_BACKEND;
});

afterEach(async () => {
  delete process.env.RADAR_DATA_FILE;
  delete process.env.BLOB_READ_WRITE_TOKEN;
  delete process.env.RADAR_STORE_BLOB_PATH;
  delete process.env.RADAR_STORE_BACKEND;
  vi.unstubAllEnvs();
  await rm(workDir, { recursive: true, force: true });
});

describe("documentStore blob backend", () => {
  it("selects the blob backend only when a token is present and not forced to file", () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
    expect(isBlobBackend()).toBe(false);

    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_test");
    expect(isBlobBackend()).toBe(true);

    vi.stubEnv("RADAR_STORE_BACKEND", "file");
    expect(isBlobBackend()).toBe(false);
  });

  it("treats a missing blob as an empty store", async () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_test");
    const data = await readStoreData();
    expect(data.users).toEqual([]);
    expect(data.passwordResetTokens).toEqual([]);
  });

  it("writes conditionally with the ETag read from the blob", async () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_test");
    blobMock.stored = {
      text: JSON.stringify({ users: [], monitorReports: [], scheduledTrips: [] }),
      etag: "etag-0",
    };

    await withStoreTransaction((data) => {
      data.passwordResetTokens.push({
        id: "t1",
        userId: "u1",
        tokenHash: "hash",
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        usedAt: null,
      });
    });

    expect(blobMock.putCalls).toHaveLength(1);
    expect(blobMock.putCalls[0].pathname).toBe("radar/test-store.json");
    expect(blobMock.putCalls[0].options).toMatchObject({
      access: "private",
      addRandomSuffix: false,
      ifMatch: "etag-0",
    });
    const persisted = JSON.parse(blobMock.stored?.text ?? "{}");
    expect(persisted.passwordResetTokens).toHaveLength(1);
  });

  it("strips the weak prefix from a CDN ETag before conditional writes", async () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_test");
    blobMock.weakEtagOnGet = true;
    blobMock.stored = {
      text: JSON.stringify({ users: [], monitorReports: [], scheduledTrips: [] }),
      etag: '"strong-etag-0"',
    };

    await withStoreTransaction((data) => {
      data.passwordResetTokens.push({
        id: "t2",
        userId: "u1",
        tokenHash: "hash",
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        usedAt: null,
      });
    });

    expect(blobMock.putCalls[0].options).toMatchObject({ ifMatch: '"strong-etag-0"' });
    const persisted = JSON.parse(blobMock.stored?.text ?? "{}");
    expect(persisted.passwordResetTokens).toHaveLength(1);
  });

  it("retries on a blob ETag conflict and re-applies the mutation on fresh data", async () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_test");
    blobMock.stored = {
      text: JSON.stringify({ users: [], monitorReports: [], scheduledTrips: [] }),
      etag: "etag-0",
    };
    blobMock.failNextPutWithConflict = true;
    blobMock.bumpEtagOnConflict = true;

    let runs = 0;
    await withStoreTransaction((data) => {
      runs += 1;
      data.passwordResetTokens = [
        {
          id: `run-${runs}`,
          userId: "u1",
          tokenHash: "hash",
          createdAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
          usedAt: null,
        },
      ];
    });

    expect(runs).toBe(2);
    expect(blobMock.putCalls).toHaveLength(2);
    expect(blobMock.putCalls[1].options.ifMatch).toBe("etag-remote-1");
    const persisted = JSON.parse(blobMock.stored?.text ?? "{}");
    expect(persisted.passwordResetTokens[0].id).toBe("run-2");
  });

  it("propagates the conflict once retry attempts are exhausted", async () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_test");
    blobMock.stored = {
      text: JSON.stringify({ users: [], monitorReports: [], scheduledTrips: [] }),
      etag: "etag-0",
    };
    blobMock.failAlwaysWithConflict = true;
    blobMock.bumpEtagOnConflict = false;
    vi.useFakeTimers();
    try {
      const settled = withStoreTransaction(() => undefined).then(
        () => "resolved",
        (error: unknown) => (error as Error).name,
      );
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await settled).toBe("BlobPreconditionFailedError");
      expect(blobMock.putCalls).toHaveLength(6);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads and writes documents directly and returns null text for a missing blob", async () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_test");
    const location = { filePath: path.join(workDir, "x.json"), blobPathname: "radar/x.json" };
    expect(await readDocument(location)).toEqual({ text: null, etag: null });
    await writeDocument(location, '{"a":1}', null);
    expect(blobMock.putCalls[0].options.allowOverwrite).toBe(true);
    const snapshot = await readDocument(location);
    expect(snapshot.text).toBe('{"a":1}');
    expect(snapshot.etag).toBeTruthy();
  });
});
