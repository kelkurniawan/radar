/* RADAR service worker. Plain ES5, no build step, no imports.
 * Precache is intentionally tiny: the shell, the manifest, and the icons.
 * API responses, Next data payloads, and map tiles always stay on the network.
 */
var CACHE_NAME = "radar-shell-v1";
var PRECACHE_URLS = [
  "/",
  "/manifest.webmanifest",
  "/icons/app-icon-192.png",
  "/icons/app-icon-512.png",
  "/icons/app-icon-maskable-512.png",
  "/icons/apple-touch-icon-180.png"
];

var OFFLINE_HTML =
  '<!doctype html><html lang="id"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width, initial-scale=1">' +
  '<title>RADAR: Sedang offline</title>' +
  '<style>' +
  "html,body{margin:0;padding:0;background:#F4EFE4;color:#12211B;" +
  'font-family:"Plus Jakarta Sans",system-ui,-apple-system,"Segoe UI",sans-serif;}' +
  "main{min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;}" +
  "section{max-width:340px;text-align:center;}" +
  "h1{font-size:20px;line-height:1.25;margin:0 0 8px;}" +
  "p{font-size:14px;line-height:1.6;margin:0 0 20px;color:#5F6E67;}" +
  "a{display:inline-flex;height:44px;align-items:center;justify-content:center;" +
  "padding:0 20px;border-radius:999px;background:#153F35;color:#FFFDF9;" +
  "font-size:13px;font-weight:700;text-decoration:none;}" +
  "</style></head><body><main><section>" +
  "<h1>RADAR sedang offline</h1>" +
  "<p>Peta live butuh koneksi internet. Sambungkan kembali perangkatmu, lalu muat ulang halaman.</p>" +
  '<a href="/">Coba lagi</a>' +
  "</section></main></body></html>";

function isCacheableShellRequest(url) {
  if (url.origin !== self.location.origin) return false;
  if (url.pathname.indexOf("/api/") === 0) return false;
  if (url.pathname.indexOf("/_next/") === 0) return false;
  return true;
}

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(function (cache) {
        // Tolerant precache: one failed asset must not abort the whole install.
        return Promise.all(
          PRECACHE_URLS.map(function (url) {
            return cache.add(new Request(url, { cache: "reload" })).catch(function () {
              return undefined;
            });
          })
        );
      })
      .then(function () {
        return self.skipWaiting();
      })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches
      .keys()
      .then(function (keys) {
        return Promise.all(
          keys.map(function (key) {
            if (key !== CACHE_NAME) return caches.delete(key);
            return undefined;
          })
        );
      })
      .then(function () {
        if (self.clients && self.clients.claim) {
          return self.clients.claim();
        }
        return undefined;
      })
  );
});

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (!request || request.method !== "GET") return;

  var url;
  try {
    url = new URL(request.url);
  } catch (error) {
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf("/api/") === 0) return;
  if (url.pathname.indexOf("/_next/") === 0) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(function () {
        return caches
          .match("/")
          .then(function (cached) {
            if (cached) return cached;
            return new Response(OFFLINE_HTML, {
              status: 200,
              headers: { "Content-Type": "text/html; charset=utf-8" }
            });
          })
          .catch(function () {
            return new Response(OFFLINE_HTML, {
              status: 200,
              headers: { "Content-Type": "text/html; charset=utf-8" }
            });
          });
      })
    );
  }
});

self.addEventListener("push", function (event) {
  var payload = {};
  if (event.data) {
    try {
      payload = event.data.json();
    } catch (error) {
      try {
        payload = JSON.parse(event.data.text());
      } catch (fallbackError) {
        payload = {};
      }
    }
  }
  if (!payload || typeof payload !== "object") payload = {};

  var title = typeof payload.title === "string" && payload.title ? payload.title : "RADAR";
  var icon = typeof payload.icon === "string" && payload.icon ? payload.icon : "/icons/app-icon-192.png";
  var options = {
    body: typeof payload.body === "string" ? payload.body : "",
    icon: icon,
    badge: "/icons/app-icon-192.png",
    tag: typeof payload.tag === "string" ? payload.tag : "radar",
    renotify: false,
    requireInteraction: false,
    data: { url: typeof payload.url === "string" && payload.url ? payload.url : "/" }
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();

  var origin = self.location.origin;
  var target;
  var rawUrl = event.notification && event.notification.data ? event.notification.data.url : "/";
  try {
    target = new URL(rawUrl || "/", origin);
  } catch (error) {
    target = new URL("/", origin);
  }
  if (target.origin !== origin) target = new URL("/", origin);

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then(function (clientList) {
        var i;
        var client;
        for (i = 0; i < clientList.length; i += 1) {
          client = clientList[i];
          var clientUrl;
          try {
            clientUrl = new URL(client.url);
          } catch (error) {
            continue;
          }
          if (clientUrl.origin === origin && clientUrl.pathname === target.pathname) {
            return client.focus();
          }
        }
        for (i = 0; i < clientList.length; i += 1) {
          client = clientList[i];
          try {
            if (new URL(client.url).origin !== origin) continue;
          } catch (error) {
            continue;
          }
          if (client.navigate) {
            return client.navigate(target.href).then(function () {
              return client.focus();
            });
          }
          return client.focus();
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(target.href);
        }
        return undefined;
      })
  );
});
