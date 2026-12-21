import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const manifestPath = path.join(root, "public", "manifest.webmanifest");
const swPath = path.join(root, "public", "sw.js");

function readManifest(): Record<string, unknown> {
  return JSON.parse(readFileSync(manifestPath, "utf8")) as Record<string, unknown>;
}

function readServiceWorker(): string {
  return readFileSync(swPath, "utf8");
}

function pngSize(file: string): { width: number; height: number } | null {
  const filePath = path.join(root, "public", "icons", file);
  if (!existsSync(filePath)) return null;
  const buffer = readFileSync(filePath);
  if (buffer.length < 24 || buffer.subarray(1, 4).toString() !== "PNG") return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

describe("web app manifest", () => {
  it("parses as JSON", () => {
    expect(() => readManifest()).not.toThrow();
  });

  it("declares the RADAR identity and standalone launch", () => {
    const manifest = readManifest();
    expect(manifest.name).toBe("RADAR: Peta Live Jabodetabek");
    expect(manifest.short_name).toBe("RADAR");
    expect(manifest.id).toBe("/");
    expect(manifest.start_url).toBe("/");
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(manifest.background_color).toBe("#F4EFE4");
    expect(manifest.theme_color).toBe("#153F35");
    expect(manifest.lang).toBe("id");
    expect(manifest.orientation).toBe("portrait-primary");
    expect(typeof manifest.description).toBe("string");
    expect((manifest.description as string).length).toBeGreaterThan(20);
    expect(manifest.screenshots).toBeUndefined();
  });

  it("ships any and maskable icons backed by real files", () => {
    const icons = readManifest().icons as Array<Record<string, string>>;
    expect(Array.isArray(icons)).toBe(true);
    const purposes = icons.map((icon) => icon.purpose);
    expect(purposes).toContain("any");
    expect(purposes).toContain("maskable");

    const maskable = icons.find((icon) => icon.purpose === "maskable");
    expect(maskable?.sizes).toBe("512x512");

    for (const icon of icons) {
      expect(pngSize(path.basename(icon.src))).not.toBeNull();
    }
    expect(pngSize("app-icon-192.png")).toEqual({ width: 192, height: 192 });
    expect(pngSize("app-icon-512.png")).toEqual({ width: 512, height: 512 });
    expect(pngSize("app-icon-maskable-512.png")).toEqual({ width: 512, height: 512 });
    expect(pngSize("apple-touch-icon-180.png")).toEqual({ width: 180, height: 180 });
  });
});

describe("service worker", () => {
  it("registers push and notificationclick handlers", () => {
    const sw = readServiceWorker();
    expect(sw).toContain('addEventListener("push"');
    expect(sw).toContain("showNotification");
    expect(sw).toContain('addEventListener("notificationclick"');
    expect(sw).toContain("openWindow");
    expect(sw).toContain("/icons/app-icon-192.png");
    expect(sw).toContain('"RADAR"');
  });

  it("keeps a versioned cache and an offline shell", () => {
    const sw = readServiceWorker();
    expect(sw).toMatch(/var CACHE_NAME = "radar-shell-v\d+"/);
    expect(sw).toContain("caches.delete");
    expect(sw).toContain("clients.claim");
    expect(sw).toMatch(/caches\s*\.match\(\s*["']\/["']\s*\)/);
    expect(sw).toContain("OFFLINE_HTML");
  });

  it("never handles API, Next data, or cross-origin traffic", () => {
    const sw = readServiceWorker();
    expect(sw).toContain('"/api/"');
    expect(sw).toContain('"/_next/"');
    expect(sw).toContain("url.origin !== self.location.origin");
    expect(sw).toContain('request.method !== "GET"');
    // The fetch handler must bail before any cache write for excluded paths.
    const fetchStart = sw.indexOf('addEventListener("fetch"');
    const fetchBlock = sw.slice(fetchStart, sw.indexOf('addEventListener("push"'));
    expect(fetchBlock).not.toContain("cache.put");
    expect(fetchBlock).not.toContain("caches.open");
  });
});
